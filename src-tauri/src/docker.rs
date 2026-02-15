use bollard::container::{
  InspectContainerOptions, ListContainersOptions, LogOutput, LogsOptions, RemoveContainerOptions,
  RestartContainerOptions, StartContainerOptions, StopContainerOptions,
};
use bollard::image::ListImagesOptions;
use bollard::Docker;
use futures_util::TryStreamExt;
use serde::Deserialize;
use std::collections::BTreeMap;
use std::ffi::OsString;
use std::path::PathBuf;
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use tokio::process::Command;
use tokio::sync::Mutex;
use tokio::time::timeout;

use crate::types::*;
use crate::util::{
  append_devengine_log,
  docker_cmd, docker_host_override, docker_host_override_set, run_docker_compose, run_with_timeout, run_with_timeout_input,
  truncate_text_tail,
};

struct CacheEntry<T> {
  at: Instant,
  value: T,
}

static PING_CACHE: OnceLock<Mutex<Option<CacheEntry<DockerPingResult>>>> = OnceLock::new();
static DIAG_CACHE: OnceLock<Mutex<Option<CacheEntry<DockerDiagnostics>>>> = OnceLock::new();

fn ping_cache() -> &'static Mutex<Option<CacheEntry<DockerPingResult>>> {
  PING_CACHE.get_or_init(|| Mutex::new(None))
}

fn diag_cache() -> &'static Mutex<Option<CacheEntry<DockerDiagnostics>>> {
  DIAG_CACHE.get_or_init(|| Mutex::new(None))
}

async fn cache_clear_all() {
  *ping_cache().lock().await = None;
  *diag_cache().lock().await = None;
}

fn docker_error_to_user_message(err: &str) -> (String, Option<String>) {
  let e = err.to_lowercase();

  if e.contains("timeout ping docker engine") {
    if let Some(h) = docker_host_override() {
      if h.contains("127.0.0.1:2375") || h.contains("localhost:2375") || h.contains("0.0.0.0:2375") {
        return (
          "Docker indisponible.".to_string(),
          Some(
            "Timeout sur localhost:2375.\nDans certains cas, WSL2 peut désactiver le \"localhost forwarding\"; essaye l'action \"Utiliser Docker via WSL\" (elle choisit automatiquement localhost ou l'IP WSL)."
              .to_string(),
          ),
        );
      }
    }
  }

  if e.contains("socket not found") && (e.contains("pipe") || e.contains("docker_engine")) {
    return (
      "Docker Engine non accessible.".to_string(),
      Some(
        "Sur Windows, DevEngine utilise Docker dans WSL2 (Ubuntu). Lance les étapes WSL2 + Docker, puis clique \"Re-tester\"."
          .to_string(),
      ),
    );
  }

  if e.contains("os error 2")
    || e.contains("the system cannot find the file specified")
    || e.contains("no such file or directory")
  {
    return (
      "Docker Engine introuvable ou non démarré.".to_string(),
      Some(
        "Sur Windows, la méthode DevEngine est: WSL2 + Ubuntu + Docker Engine dans WSL. Lance l'assistant d'installation, puis re-teste."
          .to_string(),
      ),
    );
  }

  if e.contains("os error 5") || e.contains("access is denied") || e.contains("permission denied") {
    return (
      "Accès refusé au Docker Engine.".to_string(),
      Some(
        "Sous Windows: ajoute ton utilisateur au groupe `docker-users` (ou lance DevEngine en admin), puis redémarre ta session."
          .to_string(),
      ),
    );
  }

  ("Docker indisponible.".to_string(), Some(err.to_string()))
}

fn docker_error_to_string(err: &str) -> String {
  let (message, hint) = docker_error_to_user_message(err);
  match hint {
    Some(h) if !h.is_empty() => format!("{message}\n{h}"),
    _ => message,
  }
}

#[cfg(target_os = "windows")]
async fn wsl_pick_ubuntu_distro_name() -> Option<String> {
  let mut cmd = Command::new("wsl.exe");
  cmd.args(["-l", "-q"]);
  let (code, text) = run_with_timeout(cmd, 5000).await.ok()?;
  if code != 0 {
    return None;
  }
  text
    .lines()
    .map(|l| l.trim())
    .find(|l| l.to_ascii_lowercase().starts_with("ubuntu"))
    .map(|l| l.to_string())
}

#[cfg(target_os = "windows")]
async fn wsl_debug_snapshot(distro: Option<&str>) -> String {
  let mut out = String::new();

  let mut list_cmd = Command::new("wsl.exe");
  list_cmd.args(["-l", "-v"]);
  if let Ok((code, text)) = run_with_timeout(list_cmd, 5000).await {
    if code == 0 && !text.trim().is_empty() {
      out.push_str("wsl -l -v:\n");
      out.push_str(&text);
      out.push('\n');
    }
  }

  let Some(distro) = distro else {
    return out.trim().to_string();
  };

  let script = r#"set -e
echo "distro: $(lsb_release -ds 2>/dev/null || cat /etc/os-release 2>/dev/null | head -n1 || echo unknown)"
echo "kernel: $(uname -a 2>/dev/null || true)"
echo "ip:"
ip -o -4 addr show eth0 2>/dev/null || true
echo "ports:"
if command -v ss >/dev/null 2>&1; then ss -lntp 2>/dev/null | grep -E '(:2375\b|dockerd)' || true; fi
echo "process:"
pgrep -af dockerd 2>/dev/null || true
echo "docker version:"
timeout 6 docker version 2>&1 || true
echo "docker info:"
timeout 6 docker info 2>&1 || true
echo "logs dockerd:"
tail -n 40 /var/log/dockerd.log 2>/dev/null || true
"#;

  let mut cmd = Command::new("wsl.exe");
  cmd.arg("-d");
  cmd.arg(distro);
  cmd.args(["-u", "root"]);
  cmd.args(["--", "bash", "-lc"]);
  cmd.arg(script.replace('\r', ""));
  if let Ok((code, text)) = run_with_timeout(cmd, 12_000).await {
    if code == 0 && !text.trim().is_empty() {
      if !out.is_empty() {
        out.push('\n');
      }
      out.push_str("wsl debug:\n");
      out.push_str(&text);
    }
  }

  out.trim().to_string()
}

#[cfg(target_os = "windows")]
async fn wsl_ubuntu_ipv4() -> Option<String> {
  let distro = wsl_pick_ubuntu_distro_name().await?;

  let script = r#"set -e
IP="$(ip -o -4 addr show eth0 2>/dev/null | awk '{print $4}' | cut -d/ -f1 | head -n1)"
if [ -z "$IP" ]; then
  IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
fi
echo "$IP"
"#;

  let mut cmd = Command::new("wsl.exe");
  cmd.arg("-d");
  cmd.arg(distro);
  cmd.args(["-u", "root", "--", "bash", "-s"]);
  let input = script.replace('\r', "");
  let (code, text) = run_with_timeout_input(cmd, 12_000, input).await.ok()?;
  if code != 0 {
    return None;
  }
  let ip = text
    .lines()
    .map(|l| l.trim())
    .find(|l| !l.is_empty())
    .unwrap_or("")
    .to_string();
  if ip.split('.').count() == 4 {
    Some(ip)
  } else {
    None
  }
}

#[cfg(target_os = "windows")]
async fn wsl_ensure_docker_tcp2375(distro: &str, timeout_ms: u64) -> Result<String, String> {
  let script = r#"set -e
export DEBIAN_FRONTEND=noninteractive
APT_LOCK='-o Dpkg::Lock::Timeout=60'

http_ping() {
  timeout 2 bash -c 'exec 3<>/dev/tcp/127.0.0.1/2375 2>/dev/null && printf "GET /_ping HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n" >&3 && read -t 2 -r response <&3 && exec 3<&- 3>&-' 2>/dev/null && return 0 || return 1
}

if http_ping; then
  exit 0
fi

if ! dpkg -l docker.io 2>/dev/null | grep -q ^ii; then
  apt-get $APT_LOCK update -qq 2>&1 | grep -v "^Get:" || true
  apt-get $APT_LOCK install -y -qq docker.io docker-compose-plugin 2>&1 | grep -E "Err:|E:" || true
fi

mkdir -p /etc/docker
if [ -f /etc/docker/daemon.json ] && grep -q "\"hosts\"" /etc/docker/daemon.json 2>/dev/null; then
  cp /etc/docker/daemon.json /etc/docker/daemon.json.devengine.bak 2>/dev/null || true
  echo '{}' > /etc/docker/daemon.json
fi

SYSTEMD=false
if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  SYSTEMD=true
fi

if [ "$SYSTEMD" = true ]; then
  mkdir -p /etc/systemd/system/docker.service.d
  printf '%s\n' \
    '[Service]' \
    'ExecStart=' \
    'ExecStart=/usr/bin/dockerd -H unix:///var/run/docker.sock -H tcp://0.0.0.0:2375 --tls=false --containerd=/run/containerd/containerd.sock' \
    > /etc/systemd/system/docker.service.d/devengine-tcp2375.conf

  systemctl stop docker.socket >/dev/null 2>&1 || true
  systemctl stop docker >/dev/null 2>&1 || true
  systemctl reset-failed docker >/dev/null 2>&1 || true
  systemctl daemon-reload >/dev/null 2>&1 || true
  systemctl start docker >/dev/null 2>&1 || true
else
  pkill -9 dockerd >/dev/null 2>&1 || true
  sleep 0.5
  nohup dockerd -H unix:///var/run/docker.sock -H tcp://0.0.0.0:2375 --tls=false --containerd=/run/containerd/containerd.sock --iptables=false --ip-masq=false >/var/log/dockerd.log 2>&1 &
fi

for i in {1..20}; do
  http_ping && exit 0
  sleep 1
done

echo "Timeout"
pgrep -af dockerd 2>/dev/null || true
ss -lntp 2>/dev/null | grep -E "2375|dockerd" || true
tail -n 30 /var/log/dockerd.log 2>/dev/null || true
exit 1
"#;

  let mut cmd = Command::new("wsl.exe");
  cmd.arg("-d");
  cmd.arg(distro);
  cmd.args(["-u", "root", "--", "bash", "-s"]);
  let input = script.replace('\r', "");
  let (code, text) = run_with_timeout_input(cmd, timeout_ms, input).await?;
  let text = text.replace('\0', "");
  if code == 0 {
    Ok(text)
  } else {
    Err(truncate_text_tail(&text, 2000))
  }
}

#[cfg(target_os = "windows")]
async fn windows_http_ping(host: &str, port: u16) -> bool {
  use tokio::io::{AsyncReadExt, AsyncWriteExt};
  use tokio::net::TcpStream;

  let addr = format!("{host}:{port}");
  let Ok(Ok(mut stream)) = timeout(Duration::from_millis(2500), TcpStream::connect(addr)).await else {
    return false;
  };

  let req = format!(
    "GET /_ping HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\nAccept: */*\r\n\r\n"
  );
  if timeout(Duration::from_millis(2500), stream.write_all(req.as_bytes())).await.is_err() {
    return false;
  }
  let mut buf = [0u8; 128];
  let Ok(Ok(n)) = timeout(Duration::from_millis(2500), stream.read(&mut buf)).await else {
    return false;
  };
  if n == 0 {
    return false;
  }
  let s = String::from_utf8_lossy(&buf[..n]).to_ascii_lowercase();
  s.contains("ok")
}

#[cfg(target_os = "windows")]
async fn pick_wsl_docker_host() -> Option<String> {
  if windows_http_ping("127.0.0.1", 2375).await {
    return Some("tcp://127.0.0.1:2375".to_string());
  }
  if windows_http_ping("localhost", 2375).await {
    return Some("tcp://127.0.0.1:2375".to_string());
  }
  let ip = wsl_ubuntu_ipv4().await?;
  if windows_http_ping(&ip, 2375).await {
    return Some(format!("tcp://{ip}:2375"));
  }
  None
}

async fn docker_cli_version() -> Result<String, String> {
  let mut cmd = docker_cmd();
  cmd.arg("--version");
  let (code, text) = run_with_timeout(cmd, 2500).await?;
  if code == 0 {
    return Ok(text);
  }
  Err(text)
}

#[derive(Debug, Deserialize)]
struct DockerPsRow {
  #[serde(rename = "ID")]
  id: String,
  #[serde(rename = "Names")]
  names: String,
  #[serde(rename = "Image")]
  image: String,
  #[serde(rename = "State")]
  state: String,
  #[serde(rename = "Status")]
  status: String,
  #[serde(rename = "Ports")]
  ports: String,
  #[serde(rename = "Labels")]
  labels: String,
}

#[derive(Debug, Deserialize)]
struct DockerImagesRow {
  #[serde(rename = "ID")]
  id: String,
  #[serde(rename = "Repository")]
  repository: String,
  #[serde(rename = "Tag")]
  tag: String,
}

fn parse_docker_ps_ports(ports: &str) -> Vec<DockerContainerPort> {
  let mut out: Vec<DockerContainerPort> = Vec::new();
  let s = ports.trim();
  if s.is_empty() {
    return out;
  }
  for raw in s.split(',') {
    let p = raw.trim();
    if p.is_empty() {
      continue;
    }
    if let Some((left, right)) = p.split_once("->") {
      let left = left.trim();
      let right = right.trim();
      let (private_port, r#type) = match right.rsplit_once('/') {
        Some((port, proto)) => (port.parse::<u16>().ok(), Some(proto.to_string())),
        None => (right.parse::<u16>().ok(), None),
      };
      let mut ip: Option<String> = None;
      let mut public_port: Option<u16> = None;
      if let Some((maybe_ip, maybe_port)) = left.rsplit_once(':') {
        let port = maybe_port.parse::<u16>().ok();
        if port.is_some() {
          public_port = port;
          let host_ip = maybe_ip.trim();
          if !host_ip.is_empty() {
            ip = Some(host_ip.to_string());
          }
        }
      }
      out.push(DockerContainerPort {
        ip,
        private_port,
        public_port,
        r#type,
      });
      continue;
    }

    let (private_port, r#type) = match p.rsplit_once('/') {
      Some((port, proto)) => (port.parse::<u16>().ok(), Some(proto.to_string())),
      None => (p.parse::<u16>().ok(), None),
    };
    out.push(DockerContainerPort {
      ip: None,
      private_port,
      public_port: None,
      r#type,
    });
  }
  out
}

fn parse_docker_ps_labels(labels: &str) -> BTreeMap<String, String> {
  let mut out = BTreeMap::new();
  let s = labels.trim();
  if s.is_empty() {
    return out;
  }
  for raw in s.split(',') {
    let p = raw.trim();
    if p.is_empty() {
      continue;
    }
    let (k, v) = match p.split_once('=') {
      Some((k, v)) => (k.trim(), v.trim()),
      None => (p, ""),
    };
    if !k.is_empty() {
      out.insert(k.to_string(), v.to_string());
    }
  }
  out
}

async fn docker_cli_list_containers() -> Result<Vec<DockerContainerItem>, String> {
  let mut cmd = docker_cmd();
  cmd.args(["ps", "-a", "--no-trunc", "--format", "{{json .}}"]);
  let (code, text) = run_with_timeout(cmd, 8000).await?;
  if code != 0 {
    return Err(if text.trim().is_empty() {
      "docker ps a échoué.".to_string()
    } else {
      text
    });
  }

  let mut out: Vec<DockerContainerItem> = Vec::new();
  for line in text.lines() {
    let row = match serde_json::from_str::<DockerPsRow>(line) {
      Ok(v) => v,
      Err(_) => continue,
    };
    out.push(DockerContainerItem {
      id: row.id,
      name: row.names,
      image: row.image,
      state: Some(row.state),
      status: Some(row.status),
      ports: parse_docker_ps_ports(&row.ports),
      labels: parse_docker_ps_labels(&row.labels),
    });
  }
  Ok(out)
}

async fn docker_cli_list_images() -> Result<Vec<DockerImageItem>, String> {
  let mut cmd = docker_cmd();
  cmd.args(["images", "-a", "--no-trunc", "--format", "{{json .}}"]);
  let (code, text) = run_with_timeout(cmd, 8000).await?;
  if code != 0 {
    return Err(if text.trim().is_empty() {
      "docker images a échoué.".to_string()
    } else {
      text
    });
  }

  let mut out: Vec<DockerImageItem> = Vec::new();
  for line in text.lines() {
    let row = match serde_json::from_str::<DockerImagesRow>(line) {
      Ok(v) => v,
      Err(_) => continue,
    };

    let repo_tags = if row.repository == "<none>" || row.tag == "<none>" {
      Vec::new()
    } else {
      vec![format!("{}:{}", row.repository, row.tag)]
    };

    out.push(DockerImageItem {
      id: row.id,
      repo_tags,
      size: None,
      created: None,
    });
  }
  Ok(out)
}

pub(crate) async fn docker_connect_checked() -> Result<Docker, String> {
  let mut last_err: Option<String> = None;

  let saved_env_docker_host = std::env::var("DOCKER_HOST").ok();
  struct DockerHostEnvGuard(Option<String>);
  impl Drop for DockerHostEnvGuard {
    fn drop(&mut self) {
      match self.0.as_deref() {
        Some(v) => std::env::set_var("DOCKER_HOST", v),
        None => std::env::remove_var("DOCKER_HOST"),
      }
    }
  }
  let _docker_host_env_guard = DockerHostEnvGuard(saved_env_docker_host);

  let mut current_override = docker_host_override();
  if let Some(h) = current_override.as_deref() {
    if h.to_ascii_lowercase().contains("0.0.0.0:2375") {
      let fixed = "tcp://127.0.0.1:2375".to_string();
      current_override = Some(fixed.clone());
      let _ = docker_host_override_set(Some(fixed));
    }
  }
  let mut effective_override = current_override.clone();
  #[cfg(target_os = "windows")]
  {
    if let Some(h) = current_override.as_deref() {
      let s = h.to_ascii_lowercase();
      if s.starts_with("tcp://") && s.contains(":2375") && !s.contains("127.0.0.1:2375") && !s.contains("localhost:2375") {
        let wsl_ip = wsl_ubuntu_ipv4().await;
        let allowed = wsl_ip
          .as_deref()
          .map(|ip| s.contains(&format!("{ip}:2375")))
          .unwrap_or(false);
        if !allowed {
          effective_override = None;
          let _ = docker_host_override_set(None);
        }
      }
    }
  }

  match effective_override.clone() {
    Some(h) => std::env::set_var("DOCKER_HOST", h),
    None => std::env::remove_var("DOCKER_HOST"),
  }

  let candidates: Vec<Result<Docker, String>> = {
    let mut v = Vec::new();
    #[cfg(target_os = "windows")]
    {
      if effective_override.is_some() {
        v.push(Docker::connect_with_defaults().map_err(|e| e.to_string()));
        v.push(Docker::connect_with_socket_defaults().map_err(|e| e.to_string()));
      } else {
        v.push(Docker::connect_with_named_pipe_defaults().map_err(|e| e.to_string()));
        v.push(Docker::connect_with_defaults().map_err(|e| e.to_string()));
        v.push(Docker::connect_with_socket_defaults().map_err(|e| e.to_string()));
      }
    }
    #[cfg(not(target_os = "windows"))]
    {
      v.push(Docker::connect_with_socket_defaults().map_err(|e| e.to_string()));
      v.push(Docker::connect_with_defaults().map_err(|e| e.to_string()));
    }
    v
  };

  for candidate in candidates {
    match candidate {
      Ok(d) => {
        let ms = match effective_override.as_deref() {
          Some(h) if h.contains(":2375") => 4500,
          _ => 1500,
        };
        match tokio::time::timeout(std::time::Duration::from_millis(ms), d.ping()).await {
          Ok(Ok(_)) => return Ok(d),
          Ok(Err(e)) => last_err = Some(e.to_string()),
          Err(_) => last_err = Some("Timeout ping Docker Engine.".to_string()),
        }
      }
      Err(e) => last_err = Some(e),
    }
  }

  #[cfg(target_os = "windows")]
  {
    use std::collections::BTreeSet;

    if let Some(distro) = wsl_pick_ubuntu_distro_name().await {
      let _ = wsl_ensure_docker_tcp2375(&distro, 30_000).await;
    }

    let mut fallback_hosts: BTreeSet<String> = BTreeSet::new();
    let localhost = "tcp://127.0.0.1:2375".to_string();
    let wsl_host = wsl_ubuntu_ipv4().await.map(|ip| format!("tcp://{ip}:2375"));

    let current_is_localhost_2375 = effective_override
      .as_deref()
      .map(|h| h.contains("127.0.0.1:2375") || h.contains("localhost:2375"))
      .unwrap_or(false);
    let current_is_tcp_2375 = effective_override.as_deref().map(|h| h.contains(":2375")).unwrap_or(false);

    if current_is_localhost_2375 {
      fallback_hosts.insert(localhost);
      if let Some(h) = wsl_host {
        if h != "tcp://127.0.0.1:2375" {
          fallback_hosts.insert(h);
        }
      }
    } else if current_is_tcp_2375 {
      fallback_hosts.insert(localhost);
      if let Some(h) = wsl_host {
        if Some(&h) != effective_override.as_ref() {
          fallback_hosts.insert(h);
        }
      }
    } else {
      fallback_hosts.insert(localhost);
      if let Some(h) = wsl_host {
        fallback_hosts.insert(h);
      }
    }

    for host in fallback_hosts {
      std::env::set_var("DOCKER_HOST", &host);
      let candidate = Docker::connect_with_defaults().map_err(|e| e.to_string());
      match candidate {
        Ok(d) => match tokio::time::timeout(std::time::Duration::from_millis(4500), d.ping()).await {
          Ok(Ok(_)) => {
            if host.contains("127.0.0.1:2375") || host.contains("localhost:2375") {
              let _ = docker_host_override_set(Some(host));
            }
            return Ok(d);
          }
          Ok(Err(e)) => last_err = Some(e.to_string()),
          Err(_) => last_err = Some("Timeout ping Docker Engine.".to_string()),
        },
        Err(e) => last_err = Some(e),
      }
    }
  }

  Err(last_err.unwrap_or_else(|| "Docker indisponible.".to_string()))
}

async fn docker_connect_checked_quick() -> Result<Docker, String> {
  let mut last_err: Option<String> = None;

  let saved_env_docker_host = std::env::var("DOCKER_HOST").ok();
  struct DockerHostEnvGuard(Option<String>);
  impl Drop for DockerHostEnvGuard {
    fn drop(&mut self) {
      match self.0.as_deref() {
        Some(v) => std::env::set_var("DOCKER_HOST", v),
        None => std::env::remove_var("DOCKER_HOST"),
      }
    }
  }
  let _docker_host_env_guard = DockerHostEnvGuard(saved_env_docker_host);

  let mut current_override = docker_host_override();
  if let Some(h) = current_override.as_deref() {
    if h.to_ascii_lowercase().contains("0.0.0.0:2375") {
      current_override = Some("tcp://127.0.0.1:2375".to_string());
    }
  }
  let mut effective_override = current_override.clone();
  #[cfg(target_os = "windows")]
  {
    if let Some(h) = current_override.as_deref() {
      let s = h.to_ascii_lowercase();
      if s.starts_with("tcp://") && s.contains(":2375") && !s.contains("127.0.0.1:2375") && !s.contains("localhost:2375") {
        let wsl_ip = wsl_ubuntu_ipv4().await;
        let allowed = wsl_ip
          .as_deref()
          .map(|ip| s.contains(&format!("{ip}:2375")))
          .unwrap_or(false);
        if !allowed {
          effective_override = None;
        }
      }
    }
  }

  match effective_override.clone() {
    Some(h) => std::env::set_var("DOCKER_HOST", h),
    None => std::env::remove_var("DOCKER_HOST"),
  }

  let candidates: Vec<Result<Docker, String>> = {
    let mut v = Vec::new();
    #[cfg(target_os = "windows")]
    {
      if effective_override.is_some() {
        v.push(Docker::connect_with_defaults().map_err(|e| e.to_string()));
        v.push(Docker::connect_with_socket_defaults().map_err(|e| e.to_string()));
      } else {
        v.push(Docker::connect_with_named_pipe_defaults().map_err(|e| e.to_string()));
        v.push(Docker::connect_with_defaults().map_err(|e| e.to_string()));
        v.push(Docker::connect_with_socket_defaults().map_err(|e| e.to_string()));
      }
    }
    #[cfg(not(target_os = "windows"))]
    {
      v.push(Docker::connect_with_socket_defaults().map_err(|e| e.to_string()));
      v.push(Docker::connect_with_defaults().map_err(|e| e.to_string()));
    }
    v
  };

  for candidate in candidates {
    match candidate {
      Ok(d) => {
        let ms = match effective_override.as_deref() {
          Some(h) if h.contains(":2375") => 3500,
          _ => 1500,
        };
        match tokio::time::timeout(std::time::Duration::from_millis(ms), d.ping()).await {
          Ok(Ok(_)) => return Ok(d),
          Ok(Err(e)) => last_err = Some(e.to_string()),
          Err(_) => last_err = Some("Timeout ping Docker Engine.".to_string()),
        }
      }
      Err(e) => last_err = Some(e),
    }
  }

  Err(last_err.unwrap_or_else(|| "Docker indisponible.".to_string()))
}

pub(crate) async fn docker_ping(force: Option<bool>) -> DockerPingResult {
  let force = force.unwrap_or(false);
  let ttl = Duration::from_millis(1500);
  if !force {
    if let Some(v) = ping_cache()
      .lock()
      .await
      .as_ref()
      .filter(|c| c.at.elapsed() < ttl)
      .map(|c| c.value.clone())
    {
      return v;
    }
  }

  let res = match docker_connect_checked_quick().await {
    Ok(docker) => {
      let version = docker.version().await.ok().and_then(|v| v.version);
      DockerPingResult::Ok { version }
    }
    Err(e) => {
      let (message, hint) = docker_error_to_user_message(&e);
      DockerPingResult::Unavailable { message, hint }
    }
  };

  *ping_cache().lock().await = Some(CacheEntry { at: Instant::now(), value: res.clone() });
  res
}

pub(crate) async fn docker_list_containers() -> Result<Vec<DockerContainerItem>, String> {
  const PROXY_PROJECT_NAME: &str = "devengine_proxy";

  match docker_connect_checked().await {
    Ok(docker) => {
      let containers = docker
        .list_containers(Some(ListContainersOptions::<String> {
          all: true,
          ..Default::default()
        }))
        .await
        .map_err(|e| docker_error_to_string(&e.to_string()))?;

      let mapped = containers
        .into_iter()
        .map(|c| {
          let id = c.id.unwrap_or_default();
          let name = c
            .names
            .as_ref()
            .and_then(|n| n.first())
            .cloned()
            .unwrap_or_default()
            .trim_start_matches('/')
            .to_string();
          let image = c.image.unwrap_or_default();
          let state = c.state;
          let status = c.status;
          let ports = c
            .ports
            .unwrap_or_default()
            .into_iter()
            .map(|p| DockerContainerPort {
              ip: p.ip,
              private_port: Some(p.private_port),
              public_port: p.public_port,
              r#type: p.typ.map(|t| format!("{t:?}").to_lowercase()),
            })
            .collect::<Vec<_>>();
          let labels = c.labels.unwrap_or_default().into_iter().collect::<BTreeMap<_, _>>();

          DockerContainerItem {
            id,
            name,
            image,
            state,
            status,
            ports,
            labels,
          }
        })
        .filter(|c| {
          if c.name.starts_with(PROXY_PROJECT_NAME) {
            return false;
          }
          c.labels
            .get("com.docker.compose.project")
            .map(|p| p != PROXY_PROJECT_NAME)
            .unwrap_or(true)
        })
        .collect::<Vec<_>>();

      Ok(mapped)
    }
    Err(_) => docker_cli_list_containers()
      .await
      .map(|items| {
        items
          .into_iter()
          .filter(|c| {
            if c.name.starts_with(PROXY_PROJECT_NAME) {
              return false;
            }
            c.labels
              .get("com.docker.compose.project")
              .map(|p| p != PROXY_PROJECT_NAME)
              .unwrap_or(true)
          })
          .collect::<Vec<_>>()
      })
      .map_err(|e| docker_error_to_string(&e)),
  }
}

pub(crate) async fn docker_list_images() -> Result<Vec<DockerImageItem>, String> {
  match docker_connect_checked().await {
    Ok(docker) => {
      let images = docker
        .list_images(Some(ListImagesOptions::<String> {
          all: true,
          ..Default::default()
        }))
        .await
        .map_err(|e| docker_error_to_string(&e.to_string()))?;

      let mapped = images
        .into_iter()
        .map(|img| DockerImageItem {
          id: img.id,
          repo_tags: img.repo_tags,
          size: if img.size >= 0 { Some(img.size as u64) } else { None },
          created: Some(img.created),
        })
        .collect::<Vec<_>>();

      Ok(mapped)
    }
    Err(_) => docker_cli_list_images()
      .await
      .map_err(|e| docker_error_to_string(&e)),
  }
}

pub(crate) async fn docker_container_action(id: String, action: String) -> Result<(), String> {
  let docker = docker_connect_checked().await.map_err(|e| docker_error_to_string(&e))?;

  match action.as_str() {
    "start" => docker
      .start_container::<String>(&id, None::<StartContainerOptions<String>>)
      .await
      .map_err(|e| docker_error_to_string(&e.to_string()))?,
    "stop" => docker
      .stop_container(&id, Some(StopContainerOptions { t: 10 }))
      .await
      .map_err(|e| docker_error_to_string(&e.to_string()))?,
    "restart" => docker
      .restart_container(&id, Some(RestartContainerOptions { t: 10 }))
      .await
      .map_err(|e| docker_error_to_string(&e.to_string()))?,
    _ => return Err("Action inconnue.".to_string()),
  };

  Ok(())
}

fn derive_project_dir_from_compose_labels(labels: &BTreeMap<String, String>) -> Option<PathBuf> {
  let working_dir = labels
    .get("com.docker.compose.project.working_dir")
    .map(|s| s.trim())
    .filter(|s| !s.is_empty())
    .map(PathBuf::from);
  if let Some(dir) = working_dir {
    return Some(dir);
  }

  let config_files = labels
    .get("com.docker.compose.project.config_files")
    .map(|s| s.trim())
    .filter(|s| !s.is_empty())?;

  for token in config_files.split([',', ';']) {
    let path = token.trim();
    if path.is_empty() {
      continue;
    }
    let p = PathBuf::from(path);
    if let Some(parent) = p.parent() {
      return Some(parent.to_path_buf());
    }
  }
  None
}

fn parse_compose_config_files(labels: &BTreeMap<String, String>) -> Vec<PathBuf> {
  let config_files = labels
    .get("com.docker.compose.project.config_files")
    .map(|s| s.trim())
    .filter(|s| !s.is_empty());
  let Some(config_files) = config_files else { return Vec::new() };

  config_files
    .split([',', ';'])
    .map(|t| t.trim())
    .filter(|t| !t.is_empty())
    .map(PathBuf::from)
    .collect()
}

pub(crate) async fn docker_container_delete(id: String, cleanup_project_files: Option<bool>) -> ActionRunResult {
  let cleanup = cleanup_project_files.unwrap_or(true);
  let docker = match docker_connect_checked().await {
    Ok(d) => d,
    Err(e) => return ActionRunResult { ok: false, message: docker_error_to_string(&e) },
  };

  let inspect = match docker
    .inspect_container(&id, None::<InspectContainerOptions>)
    .await
    .map_err(|e| docker_error_to_string(&e.to_string()))
  {
    Ok(v) => v,
    Err(e) => return ActionRunResult { ok: false, message: e },
  };

  let labels = inspect
    .config
    .and_then(|c| c.labels)
    .unwrap_or_default()
    .into_iter()
    .collect::<BTreeMap<_, _>>();

  let is_devengine_compose = labels
    .get("com.docker.compose.project.config_files")
    .map(|s| s.contains("docker-compose.devengine.yml"))
    .unwrap_or(false);

  let mut did_project_cleanup = false;
  let config_files = parse_compose_config_files(&labels);
  let working_dir = derive_project_dir_from_compose_labels(&labels).and_then(|d| std::fs::canonicalize(d).ok());

  if !config_files.is_empty() {
    let base_dir = working_dir
      .clone()
      .or_else(|| config_files.get(0).and_then(|p| p.parent().map(|d| d.to_path_buf())).and_then(|d| std::fs::canonicalize(d).ok()));

    if let Some(base_dir) = base_dir {
      let mut args: Vec<OsString> = Vec::new();
      for f in &config_files {
        args.push(OsString::from("-f"));
        args.push(OsString::from(f));
      }
      args.push(OsString::from("down"));
      match run_docker_compose(&base_dir, args, 10 * 60 * 1000).await {
        Ok((code, text)) if code == 0 => {
          let _ = text;
        }
        Ok((_code, text)) => {
          return ActionRunResult {
            ok: false,
            message: if text.trim().is_empty() { "Échec docker compose down.".to_string() } else { text },
          };
        }
        Err(e) => return ActionRunResult { ok: false, message: e },
      }
    }
  }

  if cleanup && is_devengine_compose {
    let devengine_yml = config_files
      .iter()
      .find(|p| p.file_name().and_then(|s| s.to_str()).is_some_and(|n| n.eq_ignore_ascii_case("docker-compose.devengine.yml")))
      .cloned();
    if let Some(yml_path) = devengine_yml {
      if let Some(project_dir) = yml_path.parent().map(|p| p.to_path_buf()).and_then(|d| std::fs::canonicalize(d).ok()) {
        if yml_path.exists() {
          if let Err(e) = std::fs::remove_file(&yml_path) {
            return ActionRunResult { ok: false, message: e.to_string() };
          }
        }
        let stack_dir = project_dir.join("stack");
        if stack_dir.exists() {
          if let Err(e) = std::fs::remove_dir_all(&stack_dir) {
            return ActionRunResult { ok: false, message: e.to_string() };
          }
        }
        did_project_cleanup = true;
      }
    }
  }

  let _ = docker.stop_container(&id, Some(StopContainerOptions { t: 10 })).await;
  match docker
    .remove_container(
      &id,
      Some(RemoveContainerOptions {
        force: true,
        v: true,
        link: false,
      }),
    )
    .await
    .map_err(|e| docker_error_to_string(&e.to_string()))
  {
    Ok(_) => ActionRunResult {
      ok: true,
      message: if did_project_cleanup {
        "Conteneur supprimé + fichiers DevEngine nettoyés.".to_string()
      } else {
        "Conteneur supprimé.".to_string()
      },
    },
    Err(e) => {
      let t = e.to_lowercase();
      if t.contains("no such container") || t.contains("404") {
        return ActionRunResult {
          ok: true,
          message: if did_project_cleanup {
            "Conteneur supprimé + fichiers DevEngine nettoyés.".to_string()
          } else {
            "Conteneur supprimé.".to_string()
          },
        };
      }
      ActionRunResult { ok: false, message: e }
    }
  }
}

pub(crate) async fn docker_container_logs(id: String, tail: Option<u32>) -> Result<String, String> {
  let docker = docker_connect_checked().await.map_err(|e| docker_error_to_string(&e))?;
  let tail_value = tail.unwrap_or(200).to_string();

  let mut stream = docker.logs::<String>(
    &id,
    Some(LogsOptions {
      follow: false,
      stdout: true,
      stderr: true,
      timestamps: false,
      tail: tail_value,
      ..Default::default()
    }),
  );

  let mut out = String::new();
  while let Some(chunk) = stream
    .try_next()
    .await
    .map_err(|e| docker_error_to_string(&e.to_string()))?
  {
    match chunk {
      LogOutput::StdOut { message }
      | LogOutput::StdErr { message }
      | LogOutput::Console { message } => out.push_str(&String::from_utf8_lossy(&message)),
      LogOutput::StdIn { message } => out.push_str(&String::from_utf8_lossy(&message)),
    }
  }

  Ok(out)
}

pub(crate) async fn docker_container_logs_since(id: String, since: i64) -> Result<String, String> {
  let docker = docker_connect_checked().await.map_err(|e| docker_error_to_string(&e))?;

  let mut stream = docker.logs::<String>(
    &id,
    Some(LogsOptions {
      follow: false,
      stdout: true,
      stderr: true,
      timestamps: false,
      since,
      tail: "all".to_string(),
      ..Default::default()
    }),
  );

  let mut out = String::new();
  while let Some(chunk) = stream
    .try_next()
    .await
    .map_err(|e| docker_error_to_string(&e.to_string()))?
  {
    match chunk {
      LogOutput::StdOut { message }
      | LogOutput::StdErr { message }
      | LogOutput::Console { message } => out.push_str(&String::from_utf8_lossy(&message)),
      LogOutput::StdIn { message } => out.push_str(&String::from_utf8_lossy(&message)),
    }
  }

  Ok(out)
}

fn parse_docker_human_bytes(s: &str) -> Option<u64> {
  let t = s.trim();
  if t.is_empty() {
    return None;
  }

  let mut i = 0usize;
  let chars: Vec<char> = t.chars().collect();
  while i < chars.len() {
    let c = chars[i];
    if c.is_ascii_digit() || c == '.' || c == ',' {
      i += 1;
      continue;
    }
    break;
  }

  let num_str = chars[..i].iter().collect::<String>().replace(',', ".");
  let unit = chars[i..].iter().collect::<String>().trim().to_string();
  let val: f64 = num_str.parse().ok()?;

  let mul: f64 = match unit.as_str() {
    "B" => 1.0,
    "kB" | "KB" => 1_000.0,
    "MB" => 1_000_000.0,
    "GB" => 1_000_000_000.0,
    "TB" => 1_000_000_000_000.0,
    "KiB" => 1024.0,
    "MiB" => 1024.0 * 1024.0,
    "GiB" => 1024.0 * 1024.0 * 1024.0,
    "TiB" => 1024.0 * 1024.0 * 1024.0 * 1024.0,
    _ => return None,
  };

  Some((val * mul).round().max(0.0) as u64)
}

pub(crate) async fn docker_container_stats(ids: Vec<String>) -> Result<Vec<DockerContainerStat>, String> {
  if ids.is_empty() {
    return Ok(Vec::new());
  }

  let mut cmd = docker_cmd();
  cmd.arg("stats");
  cmd.arg("--no-stream");
  cmd.args(["--format", "{{.Container}}\t{{.CPUPerc}}\t{{.MemUsage}}"]);
  for id in &ids {
    cmd.arg(id);
  }

  let (code, text) = run_with_timeout(cmd, 8000).await.map_err(|e| e)?;
  if code != 0 {
    return Err(if text.trim().is_empty() {
      "docker stats a échoué.".to_string()
    } else {
      text
    });
  }

  let mut out: Vec<DockerContainerStat> = Vec::new();
  for line in text.lines() {
    let parts = line.split('\t').collect::<Vec<_>>();
    if parts.len() < 3 {
      continue;
    }
    let id = parts[0].trim().to_string();
    let cpu = parts[1].trim().trim_end_matches('%').replace(',', ".");
    let cpu_percent = cpu.parse::<f64>().unwrap_or(0.0);
    let mem_parts = parts[2].split('/').map(|s| s.trim()).collect::<Vec<_>>();
    let (mem_usage, mem_limit) = if mem_parts.len() == 2 {
      (
        parse_docker_human_bytes(mem_parts[0]).unwrap_or(0),
        parse_docker_human_bytes(mem_parts[1]).unwrap_or(0),
      )
    } else {
      (0, 0)
    };

    out.push(DockerContainerStat {
      id,
      cpu_percent,
      mem_usage,
      mem_limit,
    });
  }

  Ok(out)
}

pub(crate) async fn docker_diagnose(force: Option<bool>) -> DockerDiagnostics {
  let force = force.unwrap_or(false);
  let ttl = Duration::from_millis(2500);
  if !force {
    if let Some(v) = diag_cache()
      .lock()
      .await
      .as_ref()
      .filter(|c| c.at.elapsed() < ttl)
      .map(|c| c.value.clone())
    {
      return v;
    }
  }

  let mut actions: Vec<DockerAction> = Vec::new();
  let docker_host = docker_host_override();

  let (wsl_installed, wsl_ubuntu_installed) = {
    #[cfg(target_os = "windows")]
    {
      let mut status_cmd = Command::new("wsl.exe");
      status_cmd.arg("--status");
      let wsl_ok = matches!(run_with_timeout(status_cmd, 5000).await, Ok((code, _)) if code == 0);
      if !wsl_ok {
        (false, false)
      } else {
        let parse_names = |text: String| -> Vec<String> {
          let t = text.replace('\0', "");
          t.lines()
            .map(|l| l.trim())
            .filter(|l| !l.is_empty())
            .filter(|l| !l.to_ascii_lowercase().contains("distributions"))
            .map(|l| l.trim_start_matches('*').trim())
            .map(|l| l.split(" (").next().unwrap_or(l).trim())
            .filter(|l| !l.is_empty())
            .map(|l| l.to_string())
            .collect::<Vec<_>>()
        };

        let mut list_cmd = Command::new("wsl.exe");
        list_cmd.args(["-l", "-q"]);
        let names = match run_with_timeout(list_cmd, 15_000).await {
          Ok((code, text)) if code == 0 => parse_names(text),
          _ => {
            let mut list_cmd2 = Command::new("wsl.exe");
            list_cmd2.arg("-l");
            match run_with_timeout(list_cmd2, 15_000).await {
              Ok((code, text)) if code == 0 => parse_names(text),
              _ => Vec::new(),
            }
          }
        };

        let ubuntu = names.iter().any(|v| v.eq_ignore_ascii_case("ubuntu") || v.to_ascii_lowercase().starts_with("ubuntu"));
        (true, ubuntu)
      }
    }
    #[cfg(not(target_os = "windows"))]
    {
      (false, false)
    }
  };

  let (docker_cli_ok, docker_cli_version, docker_cli_error) = match docker_cli_version().await {
    Ok(v) => (true, Some(v), None),
    Err(e) => (false, None, Some(e)),
  };

  let (engine_ok, engine_message, mut engine_hint) = match docker_connect_checked_quick().await {
    Ok(_) => (true, None, None),
    Err(e) => {
      let (m, h) = docker_error_to_user_message(&e);
      (false, Some(m), h)
    }
  };

  if let Some(h) = docker_host.clone() {
    let suffix = format!("DOCKER_HOST: {h}");
    engine_hint = Some(match engine_hint {
      Some(prev) if !prev.trim().is_empty() => format!("{prev}\n{suffix}"),
      _ => suffix,
    });
    actions.push(DockerAction {
      id: "docker_host_reset".to_string(),
      title: "Revenir au moteur système".to_string(),
      description: "Supprime la configuration DOCKER_HOST forcée (DevEngine utilisera le moteur par défaut).".to_string(),
      requires_admin: false,
    });
  }

  #[cfg(target_os = "windows")]
  {
    if !engine_ok {
      if !wsl_installed {
        actions.push(DockerAction {
          id: "install_wsl2".to_string(),
          title: "Activer/installer WSL2".to_string(),
          description: "Active WSL2 (peut demander un redémarrage).".to_string(),
          requires_admin: true,
        });
      }
      if !wsl_ubuntu_installed {
        actions.push(DockerAction {
          id: "wsl_install_ubuntu".to_string(),
          title: "Installer Ubuntu (WSL)".to_string(),
          description: "Installe la distro Ubuntu. À la fin, ouvre Ubuntu une première fois si demandé.".to_string(),
          requires_admin: true,
        });
      }
      if wsl_ubuntu_installed {
        actions.push(DockerAction {
          id: "wsl_docker_setup".to_string(),
          title: "Installer Docker dans Ubuntu".to_string(),
          description: "Installe Docker Engine dans WSL puis configure automatiquement l'accès Windows (localhost ou IP WSL).".to_string(),
          requires_admin: false,
        });
        actions.push(DockerAction {
          id: "wsl_use_engine".to_string(),
          title: "Utiliser Docker via WSL".to_string(),
          description: "Configure DevEngine pour se connecter au Docker Engine WSL (choisit automatiquement localhost ou IP WSL).".to_string(),
          requires_admin: false,
        });
      }
    }
  }

  let out = DockerDiagnostics {
    engine_ok,
    engine_message,
    engine_hint,
    docker_cli_ok,
    docker_cli_version,
    docker_cli_error,
    wsl_installed,
    wsl_ubuntu_installed,
    actions,
  };
  *diag_cache().lock().await = Some(CacheEntry { at: Instant::now(), value: out.clone() });
  out
}

pub(crate) async fn docker_action_run(action_id: String) -> ActionRunResult {
  fn sanitize_cmd_output(text: String) -> String {
    text.replace('\0', "")
  }

  fn is_wsl_already_exists(text: &str) -> bool {
    let t = text.to_ascii_lowercase();
    t.contains("error_already_exists") || t.contains("already exists")
  }

  cache_clear_all().await;

  match action_id.as_str() {
    "docker_host_reset" => match docker_host_override_set(None) {
      Ok(()) => ActionRunResult { ok: true, message: "Configuration Docker réinitialisée (moteur système).".to_string() },
      Err(e) => ActionRunResult { ok: false, message: e },
    },
    "install_wsl2" => {
      #[cfg(target_os = "windows")]
      {
        let mut status_cmd = Command::new("wsl.exe");
        status_cmd.arg("--status");
        if let Ok((code, _)) = run_with_timeout(status_cmd, 5000).await {
          if code == 0 {
            return ActionRunResult { ok: true, message: "WSL2 déjà actif. Passe à l'étape Ubuntu.".to_string() };
          }
        }

        let mut cmd = Command::new("wsl.exe");
        cmd.arg("--install");
        match run_with_timeout(cmd, 15 * 60 * 1000).await {
          Ok((code, text)) if code == 0 => {
            let text = sanitize_cmd_output(text);
            let _ = append_devengine_log("setup.log", "install_wsl2", &text);
            ActionRunResult { ok: true, message: if text.trim().is_empty() { "WSL2 installé (ou déjà présent).".to_string() } else { text } }
          }
          Ok((_code, text)) => {
            let text = sanitize_cmd_output(text);
            let _ = append_devengine_log("setup.log", "install_wsl2", &text);
            if is_wsl_already_exists(&text) {
              ActionRunResult { ok: true, message: "WSL2 déjà installé. Passe à l'étape Ubuntu.".to_string() }
            } else {
              ActionRunResult { ok: false, message: if text.trim().is_empty() { "Échec installation WSL2.".to_string() } else { text } }
            }
          }
          Err(e) => ActionRunResult { ok: false, message: e },
        }
      }
      #[cfg(not(target_os = "windows"))]
      {
        ActionRunResult { ok: false, message: "Action non supportée sur cette plateforme.".to_string() }
      }
    }
    "wsl_install_ubuntu" => {
      #[cfg(target_os = "windows")]
      {
        let parse_names = |text: String| -> Vec<String> {
          let t = sanitize_cmd_output(text);
          t.lines()
            .map(|l| l.trim())
            .filter(|l| !l.is_empty())
            .filter(|l| !l.to_ascii_lowercase().contains("distributions"))
            .map(|l| l.trim_start_matches('*').trim())
            .map(|l| l.split(" (").next().unwrap_or(l).trim())
            .filter(|l| !l.is_empty())
            .map(|l| l.to_string())
            .collect::<Vec<_>>()
        };

        let wsl_list_names = || async {
          let mut list_cmd = Command::new("wsl.exe");
          list_cmd.args(["-l", "-q"]);
          match run_with_timeout(list_cmd, 15_000).await {
            Ok((code, text)) if code == 0 => Ok(parse_names(text)),
            _ => {
              let mut list_cmd2 = Command::new("wsl.exe");
              list_cmd2.arg("-l");
              match run_with_timeout(list_cmd2, 15_000).await {
                Ok((code, text)) if code == 0 => Ok(parse_names(text)),
                _ => Err("Impossible de lister les distributions WSL.".to_string()),
              }
            }
          }
        };

        let is_ubuntu_name = |v: &str| v.eq_ignore_ascii_case("ubuntu") || v.to_ascii_lowercase().starts_with("ubuntu");
        let ubuntu_in = |names: &[String]| names.iter().any(|v| is_ubuntu_name(v));
        let wait_for_ubuntu = || async {
          for _ in 0..20 {
            if let Ok(names) = wsl_list_names().await {
              if ubuntu_in(&names) {
                return true;
              }
            }
            tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
          }
          false
        };

        let mut status_cmd = Command::new("wsl.exe");
        status_cmd.arg("--status");
        let mut wsl_ok = matches!(run_with_timeout(status_cmd, 5000).await, Ok((code, _)) if code == 0);
        if !wsl_ok {
          wsl_ok = wsl_list_names().await.is_ok();
        }

        if wsl_ok {
          if let Ok(names) = wsl_list_names().await {
            if ubuntu_in(&names) {
              return ActionRunResult { ok: true, message: "Ubuntu est déjà installé dans WSL. Lance Ubuntu une fois si nécessaire, puis continue.".to_string() };
            }
          }
        }

        let run_install = |no_launch: bool| async move {
          let mut cmd = Command::new("wsl.exe");
          if no_launch {
            cmd.args(["--install", "-d", "Ubuntu", "--no-launch"]);
          } else {
            cmd.args(["--install", "-d", "Ubuntu"]);
          }
          run_with_timeout(cmd, 15 * 60 * 1000).await
        };

        let is_no_launch_unknown = |s: &str| {
          let t = s.to_ascii_lowercase();
          t.contains("no-launch") && (t.contains("unknown") || t.contains("unrecognized"))
        };

        let first = run_install(true).await;
        let res = match first {
          Ok((code, text)) if code != 0 && is_no_launch_unknown(&text) => run_install(false).await,
          Err(e) if is_no_launch_unknown(&e) => run_install(false).await,
          other => other,
        };

        let out = match res {
          Ok((code, text)) if code == 0 => {
            let text = sanitize_cmd_output(text);
            let _ = append_devengine_log("setup.log", "wsl_install_ubuntu", &text);
            let ubuntu_ok = wait_for_ubuntu().await;
            ActionRunResult {
              ok: true,
              message: if ubuntu_ok {
                if text.trim().is_empty() {
                  "Ubuntu installé. Si Ubuntu n'a jamais été lancé, ouvre-le une fois pour finaliser la création de l'utilisateur.".to_string()
                } else {
                  text
                }
              } else if text.trim().is_empty() {
                "Installation Ubuntu lancée, mais Ubuntu n'est pas encore listé dans WSL.\nSi Windows demande un redémarrage, redémarre puis re-teste. Sinon, ouvre Ubuntu une première fois pour finaliser l'initialisation.".to_string()
              } else {
                format!("{text}\n\nUbuntu n'est pas encore listé dans WSL. Si Windows demande un redémarrage, redémarre puis re-teste. Sinon, ouvre Ubuntu une première fois pour finaliser l'initialisation.")
              },
            }
          }
          Ok((_code, text)) => {
            let text = sanitize_cmd_output(text);
            let _ = append_devengine_log("setup.log", "wsl_install_ubuntu", &text);
            if is_wsl_already_exists(&text) {
              ActionRunResult {
                ok: true,
                message: "Ubuntu est déjà installé dans WSL. Lance Ubuntu une fois si nécessaire, puis continue.".to_string(),
              }
            } else if text.to_ascii_lowercase().contains("restart") || text.to_ascii_lowercase().contains("redémarr") {
              ActionRunResult { ok: true, message: text }
            } else {
              ActionRunResult { ok: false, message: if text.trim().is_empty() { "Échec installation Ubuntu (WSL).".to_string() } else { text } }
            }
          }
          Err(e) => ActionRunResult { ok: false, message: e },
        };

        out
      }
      #[cfg(not(target_os = "windows"))]
      {
        ActionRunResult { ok: false, message: "Action non supportée sur cette plateforme.".to_string() }
      }
    }

    "wsl_docker_setup" => {
          #[cfg(target_os = "windows")]
          {
            let script = r#"set -e
    export DEBIAN_FRONTEND=noninteractive
    APT_LOCK='-o Dpkg::Lock::Timeout=60'

    http_ping() {
      timeout 2 bash -c 'exec 3<>/dev/tcp/127.0.0.1/2375 2>/dev/null && printf "GET /_ping HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n" >&3 && read -t 2 -r response <&3 && exec 3<&- 3>&-' 2>/dev/null && return 0 || return 1
    }

    if command -v docker >/dev/null 2>&1 && http_ping; then
      echo "Docker actif"
      exit 0
    fi

    apt-get $APT_LOCK update -qq 2>&1 | grep -v "^Get:" || true

    if ! dpkg -l docker.io 2>/dev/null | grep -q ^ii; then
      apt-get $APT_LOCK install -y -qq docker.io 2>&1 | grep -E "Err:|E:" || true
    fi

    apt-get $APT_LOCK install -y -qq docker-compose-plugin >/dev/null 2>&1 &
    apt-get $APT_LOCK install -y -qq docker-compose >/dev/null 2>&1 &

    mkdir -p /etc/docker
    echo '{}' > /etc/docker/daemon.json

    USING_SYSTEMD=false
    if command -v systemctl >/dev/null 2>&1 && systemctl is-system-running >/dev/null 2>&1; then
      USING_SYSTEMD=true
    fi

    if [ "$USING_SYSTEMD" = true ]; then
      mkdir -p /etc/systemd/system/docker.service.d
      printf '%s\n' '[Service]' 'ExecStart=' 'ExecStart=/usr/bin/dockerd -H unix:///var/run/docker.sock -H tcp://127.0.0.1:2375 --tls=false' > /etc/systemd/system/docker.service.d/override.conf

      systemctl stop docker.socket 2>/dev/null || true
      systemctl stop docker 2>/dev/null || true
      systemctl reset-failed docker 2>/dev/null || true
      systemctl daemon-reload
      systemctl start docker &
      DOCKER_PID=$!
      
      for i in {1..15}; do
        http_ping && exit 0
        sleep 1
      done
      
      wait $DOCKER_PID 2>/dev/null || true
      http_ping || USING_SYSTEMD=false
    fi

    if [ "$USING_SYSTEMD" = false ]; then
      pkill -9 dockerd 2>/dev/null || true
      sleep 0.5
      nohup dockerd -H unix:///var/run/docker.sock -H tcp://127.0.0.1:2375 --tls=false --iptables=false --ip-masq=false >/var/log/dockerd.log 2>&1 &
    fi

    for i in {1..30}; do
      http_ping && exit 0
      sleep 1
    done

    echo "Timeout"
    pgrep -af docker || echo "No process"
    ss -lntp 2>/dev/null | grep -E "2375|docker" || echo "No port"
    tail -n 30 /var/log/dockerd.log 2>/dev/null || true
    exit 1
    "#;

        let mut cmd = Command::new("wsl.exe");
        cmd.args(["-d", "Ubuntu", "-u", "root", "--", "bash", "-s"]);
        let input = script.replace('\r', "");
        
        match run_with_timeout_input(cmd, 3 * 60 * 1000, input).await {
          Ok((code, text)) if code == 0 => {
            let _ = append_devengine_log("setup.log", "wsl_docker_setup", &text.replace('\0', ""));
            let picked = pick_wsl_docker_host().await;
            match picked {
              Some(host) => {
                let _ = docker_host_override_set(Some(host.clone()));
                ActionRunResult {
                  ok: true,
                  message: format!("✓ Docker prêt ({host})"),
                }
              }
              None => ActionRunResult {
                ok: false,
                message: "Docker installé mais inaccessible depuis Windows.".to_string(),
              },
            }
          }
          Ok((_code, text)) => {
            let _ = append_devengine_log("setup.log", "wsl_docker_setup_error", &text.replace('\0', ""));
            ActionRunResult {
              ok: false,
              message: truncate_text_tail(&text.replace('\0', ""), 2000),
            }
          }
          Err(e) => ActionRunResult { ok: false, message: e },
        }
      }
      #[cfg(not(target_os = "windows"))]
      {
        ActionRunResult { ok: false, message: "Non supporté.".to_string() }
      }
    }

    "wsl_use_engine" => {
      #[cfg(target_os = "windows")]
      {
        let Some(distro) = wsl_pick_ubuntu_distro_name().await else {
          let mut cmd = Command::new("wsl.exe");
          cmd.args(["-l", "-v"]);
          let listing = run_with_timeout(cmd, 5000).await.ok().map(|(_, t)| t).unwrap_or_default();
          let extra = if listing.trim().is_empty() { String::new() } else { format!("\n\nWSL: {listing}") };
          return ActionRunResult {
            ok: false,
            message: format!(
              "Aucune distribution Ubuntu WSL détectée.\nInstalle Ubuntu puis ouvre Ubuntu une première fois pour finaliser l'initialisation.{extra}"
            ),
          };
        };
        let _ = wsl_ensure_docker_tcp2375(&distro, 45_000).await;
        let picked = pick_wsl_docker_host().await;
        match picked {
          Some(host) => match docker_host_override_set(Some(host.clone())) {
            Ok(()) => {
              let log_path = append_devengine_log("setup.log", "wsl_use_engine", &host).ok();
              ActionRunResult {
                ok: true,
                message: match log_path {
                  Some(p) => format!("DevEngine configuré pour utiliser Docker via WSL ({host}).\nLog: {}", p.display()),
                  None => format!("DevEngine configuré pour utiliser Docker via WSL ({host})."),
                },
              }
            }
            Err(e) => ActionRunResult { ok: false, message: e },
          },
          None => ActionRunResult {
            ok: false,
            message: {
              let debug = wsl_debug_snapshot(Some(&distro)).await;
              let _ = append_devengine_log("setup.log", "wsl_use_engine_unreachable_debug", &debug);
              if debug.trim().is_empty() {
                "Impossible de joindre Docker WSL depuis Windows (port 2375).\nOuvre Ubuntu et lance `sudo service docker start`, puis re-teste."
                  .to_string()
              } else {
                format!(
                  "Impossible de joindre Docker WSL depuis Windows (port 2375).\nOuvre Ubuntu et lance `sudo service docker start`, puis re-teste.\n\nDiagnostic:\n{debug}"
                )
              }
            },
          },
        }
      }
      #[cfg(not(target_os = "windows"))]
      {
        ActionRunResult { ok: false, message: "Action non supportée sur cette plateforme.".to_string() }
      }
    }
    _ => ActionRunResult { ok: false, message: "Action inconnue.".to_string() },
  }
}