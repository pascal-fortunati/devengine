use std::fs;
use std::ffi::OsString;
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::{env, ffi::OsStr};
use std::io::Write;
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::io::AsyncWriteExt;
use tokio::process::Command;
use tokio::time::{timeout, Duration};

#[cfg(target_os = "windows")]
static WSL_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

#[cfg(target_os = "windows")]
fn is_wsl_program(p: &OsStr) -> bool {
  let s = p.to_string_lossy().to_ascii_lowercase();
  s == "wsl.exe" || s.ends_with("\\wsl.exe")
}

#[cfg(target_os = "windows")]
fn decode_cp1252(bytes: &[u8]) -> String {
  let mut out = String::with_capacity(bytes.len());
  for &b in bytes {
    let ch = match b {
      0x80 => '\u{20AC}',
      0x82 => '\u{201A}',
      0x83 => '\u{0192}',
      0x84 => '\u{201E}',
      0x85 => '\u{2026}',
      0x86 => '\u{2020}',
      0x87 => '\u{2021}',
      0x88 => '\u{02C6}',
      0x89 => '\u{2030}',
      0x8A => '\u{0160}',
      0x8B => '\u{2039}',
      0x8C => '\u{0152}',
      0x8E => '\u{017D}',
      0x91 => '\u{2018}',
      0x92 => '\u{2019}',
      0x93 => '\u{201C}',
      0x94 => '\u{201D}',
      0x95 => '\u{2022}',
      0x96 => '\u{2013}',
      0x97 => '\u{2014}',
      0x98 => '\u{02DC}',
      0x99 => '\u{2122}',
      0x9A => '\u{0161}',
      0x9B => '\u{203A}',
      0x9C => '\u{0153}',
      0x9E => '\u{017E}',
      0x9F => '\u{0178}',
      0x81 | 0x8D | 0x8F | 0x90 | 0x9D => '\u{FFFD}',
      _ => char::from(b),
    };
    out.push(ch);
  }
  out
}

#[cfg(target_os = "windows")]
fn decode_cp850(bytes: &[u8]) -> String {
  const MAP: [u16; 128] = [
    0x00C7, 0x00FC, 0x00E9, 0x00E2, 0x00E4, 0x00E0, 0x00E5, 0x00E7, 0x00EA, 0x00EB, 0x00E8, 0x00EF, 0x00EE,
    0x00EC, 0x00C4, 0x00C5, 0x00C9, 0x00E6, 0x00C6, 0x00F4, 0x00F6, 0x00F2, 0x00FB, 0x00F9, 0x00FF, 0x00D6,
    0x00DC, 0x00A2, 0x00A3, 0x00A5, 0x20A7, 0x0192, 0x00E1, 0x00ED, 0x00F3, 0x00FA, 0x00F1, 0x00D1, 0x00AA,
    0x00BA, 0x00BF, 0x2310, 0x00AC, 0x00BD, 0x00BC, 0x00A1, 0x00AB, 0x00BB, 0x2591, 0x2592, 0x2593, 0x2502,
    0x2524, 0x00C1, 0x00C2, 0x00C0, 0x00A9, 0x2563, 0x2551, 0x2557, 0x255D, 0x00A2, 0x00A5, 0x2510, 0x2514,
    0x2534, 0x252C, 0x251C, 0x2500, 0x253C, 0x00E3, 0x00C3, 0x255A, 0x2554, 0x2569, 0x2566, 0x2560, 0x2550,
    0x256C, 0x00A4, 0x00F0, 0x00D0, 0x00CA, 0x00CB, 0x00C8, 0x0131, 0x00CD, 0x00CE, 0x00CF, 0x2518, 0x250C,
    0x2588, 0x2584, 0x00A6, 0x00CC, 0x2580, 0x00D3, 0x00DF, 0x00D4, 0x00D2, 0x00F5, 0x00D5, 0x00B5, 0x00FE,
    0x00DE, 0x00DA, 0x00DB, 0x00D9, 0x00FD, 0x00DD, 0x00AF, 0x00B4, 0x00AD, 0x00B1, 0x2017, 0x00BE, 0x00B6,
    0x00A7, 0x00F7, 0x00B8, 0x00B0, 0x00A8, 0x00B7, 0x00B9, 0x00B3, 0x00B2, 0x25A0, 0x00A0,
  ];

  let mut out = String::with_capacity(bytes.len());
  for &b in bytes {
    let ch = if b < 0x80 {
      char::from(b)
    } else {
      char::from_u32(MAP[(b - 0x80) as usize] as u32).unwrap_or('\u{FFFD}')
    };
    out.push(ch);
  }
  out
}

#[cfg(target_os = "windows")]
fn decode_windows_output(bytes: &[u8]) -> String {
  if bytes.is_empty() {
    return String::new();
  }
  if bytes.len() >= 2 && bytes[0] == 0xFF && bytes[1] == 0xFE {
    let mut u16s = Vec::with_capacity(bytes.len() / 2);
    for chunk in bytes[2..].chunks_exact(2) {
      u16s.push(u16::from_le_bytes([chunk[0], chunk[1]]));
    }
    return String::from_utf16_lossy(&u16s).trim_matches('\u{0}').to_string();
  }
  if bytes.len() >= 4 {
    let mut zeros_even = 0usize;
    let mut zeros_odd = 0usize;
    for (i, &b) in bytes.iter().take(256).enumerate() {
      if b == 0 {
        if i % 2 == 0 { zeros_even += 1 } else { zeros_odd += 1 }
      }
    }
    if zeros_odd > 4 && zeros_odd * 2 > zeros_even.saturating_add(1) {
      let mut u16s = Vec::with_capacity(bytes.len() / 2);
      for chunk in bytes.chunks_exact(2) {
        u16s.push(u16::from_le_bytes([chunk[0], chunk[1]]));
      }
      let s = String::from_utf16_lossy(&u16s).trim_matches('\u{0}').to_string();
      if !s.trim().is_empty() {
        return s;
      }
    }
  }
  if let Ok(s) = std::str::from_utf8(bytes) {
    return s.to_string();
  }
  let a = decode_cp1252(bytes);
  let b = decode_cp850(bytes);

  let score = |s: &str| -> i32 {
    let mut score = 0i32;
    for ch in s.chars() {
      if ch == '\u{FFFD}' {
        score += 10;
        continue;
      }
      let u = ch as u32;
      if (0x2500..=0x257F).contains(&u) {
        score += 6;
      }
      if matches!(
        u,
        0x201A | 0x0192 | 0x201E | 0x2026 | 0x2020 | 0x2021 | 0x02C6 | 0x2030 | 0x0160 | 0x2039 | 0x0152
          | 0x017D | 0x2018 | 0x2019 | 0x201C | 0x201D | 0x2022 | 0x2013 | 0x2014 | 0x02DC | 0x2122
          | 0x0161 | 0x203A | 0x0153 | 0x017E | 0x0178
      ) {
        score += 4;
      }
    }
    score
  };

  if score(&b) < score(&a) { b } else { a }
}

fn docker_embedded_path() -> Option<PathBuf> {
  let mut candidates: Vec<PathBuf> = Vec::new();

  if let Ok(v) = std::env::var("DEVENGINE_DOCKER_PATH") {
    let p = PathBuf::from(v);
    if p.exists() {
      candidates.push(p);
    }
  }

  #[cfg(target_os = "windows")]
  {
    if let Ok(cwd) = std::env::current_dir() {
      candidates.push(cwd.join("bin").join("docker.exe"));
      candidates.push(cwd.join("..").join("bin").join("docker.exe"));
      candidates.push(cwd.join("..").join("..").join("bin").join("docker.exe"));
    }

    if let Ok(exe) = std::env::current_exe() {
      let mut cur = exe.parent().map(PathBuf::from);
      for _ in 0..10 {
        let Some(dir) = cur.clone() else { break };
        candidates.push(dir.join("docker.exe"));
        candidates.push(dir.join("bin").join("docker.exe"));
        cur = dir.parent().map(PathBuf::from);
      }
    }
  }

  #[cfg(not(target_os = "windows"))]
  {
    if let Ok(cwd) = std::env::current_dir() {
      candidates.push(cwd.join("bin").join("docker"));
      candidates.push(cwd.join("..").join("bin").join("docker"));
      candidates.push(cwd.join("..").join("..").join("bin").join("docker"));
    }

    if let Ok(exe) = std::env::current_exe() {
      let mut cur = exe.parent().map(PathBuf::from);
      for _ in 0..10 {
        let Some(dir) = cur.clone() else { break };
        candidates.push(dir.join("docker"));
        candidates.push(dir.join("bin").join("docker"));
        cur = dir.parent().map(PathBuf::from);
      }
    }
  }

  for p in candidates {
    if p.exists() {
      return Some(p);
    }
  }
  None
}

fn docker_host_override_raw() -> Option<String> {
  if let Ok(v) = std::env::var("DEVENGINE_DOCKER_HOST") {
    let s = v.trim().to_string();
    if !s.is_empty() {
      return Some(s);
    }
  }

  let Ok(base) = devengine_data_dir() else {
    return None;
  };
  let p = base.join("docker_host.txt");
  let Ok(text) = fs::read_to_string(p) else {
    return None;
  };
  let s = text.trim().to_string();
  if s.is_empty() {
    None
  } else {
    Some(s)
  }
}

pub(crate) fn docker_host_override() -> Option<String> {
  docker_host_override_raw()
}

pub(crate) fn docker_host_override_set(host: Option<String>) -> Result<(), String> {
  let base = devengine_data_dir()?;
  fs::create_dir_all(&base).map_err(|e| e.to_string())?;
  let p = base.join("docker_host.txt");
  match host {
    Some(v) if !v.trim().is_empty() => fs::write(p, v.trim()).map_err(|e| e.to_string())?,
    _ => {
      let _ = fs::remove_file(p);
    }
  }
  Ok(())
}

pub(crate) fn docker_host_get() -> Option<String> {
  docker_host_override()
}

pub(crate) fn docker_host_set(host: Option<String>) -> Result<(), String> {
  docker_host_override_set(host)
}

#[cfg(target_os = "windows")]
fn wsl_pick_ubuntu_distro_name() -> Option<String> {
  let output = std::process::Command::new("wsl.exe").args(["-l", "-q"]).output();
  let Ok(out) = output else { return None };
  if !out.status.success() {
    return None;
  }
  let text = decode_windows_output(&out.stdout);
  text
    .lines()
    .map(|l| l.trim())
    .find(|l| l.to_ascii_lowercase().starts_with("ubuntu"))
    .map(|l| l.to_string())
}

#[cfg(target_os = "windows")]
fn wsl_exists() -> bool {
  if find_in_path("wsl.exe").is_some() {
    return true;
  }
  let system32 = PathBuf::from(r"C:\Windows\System32\wsl.exe");
  system32.is_file()
}

pub(crate) fn docker_cmd() -> Command {
  let docker_host = docker_host_override_raw();
  if let Some(p) = docker_embedded_path() {
    let mut cmd = Command::new(&p);
    if let Some(h) = docker_host {
      cmd.env("DOCKER_HOST", h);
    }
    if let Some(base) = p.parent() {
      let plugin_dir = base.join("cli-plugins");
      if plugin_dir.exists() {
        cmd.env("DOCKER_CLI_PLUGIN_EXTRA_DIRS", plugin_dir);
      }
    }
    return cmd;
  }

  #[cfg(target_os = "windows")]
  {
    if has_system_docker_cli() {
      let mut cmd = Command::new("docker");
      if let Some(h) = docker_host {
        cmd.env("DOCKER_HOST", h);
      }
      return cmd;
    }

    if wsl_exists() {
      if let Some(distro) = wsl_pick_ubuntu_distro_name() {
        let mut cmd = Command::new("wsl.exe");
        cmd.arg("-d");
        cmd.arg(distro);
        if let Some(h) = docker_host.clone() {
          cmd.args(["--", "env", &format!("DOCKER_HOST={h}"), "docker"]);
        } else {
          cmd.args(["--", "docker"]);
        }
        return cmd;
      }
    }
    if wsl_exists() && !has_system_docker_cli() {
      let mut cmd = Command::new("wsl.exe");
      if let Some(distro) = wsl_pick_ubuntu_distro_name() {
        cmd.arg("-d");
        cmd.arg(distro);
        if let Some(h) = docker_host.clone() {
          cmd.args(["--", "env", &format!("DOCKER_HOST={h}"), "docker"]);
        } else {
          cmd.args(["--", "docker"]);
        }
      } else {
        if let Some(h) = docker_host.clone() {
          cmd.args(["--", "env", &format!("DOCKER_HOST={h}"), "docker"]);
        } else {
          cmd.args(["--", "docker"]);
        }
      }
      return cmd;
    }

    let mut cmd = Command::new("docker");
    if let Some(h) = docker_host {
      cmd.env("DOCKER_HOST", h);
    }
    cmd
  }

  #[cfg(not(target_os = "windows"))]
  {
    let mut cmd = Command::new("docker");
    if let Some(h) = docker_host {
      cmd.env("DOCKER_HOST", h);
    }
    cmd
  }
}

fn should_fallback_to_docker_compose(text: &str) -> bool {
  let t = text.to_ascii_lowercase();
  if t.contains("unknown shorthand flag") && (t.contains(" in -p") || t.contains(" in -f")) {
    return true;
  }
  if t.contains("is not a docker command") && t.contains("compose") {
    return true;
  }
  if t.contains("unknown command") && t.contains("compose") {
    return true;
  }
  false
}

pub(crate) async fn run_docker_compose(current_dir: &Path, args: Vec<OsString>, timeout_ms: u64) -> Result<(i32, String), String> {
  let mut cmd = docker_cmd();
  cmd.current_dir(current_dir);
  cmd.arg("compose");
  cmd.args(args.clone());
  let res = run_with_timeout(cmd, timeout_ms).await;

  let fallback = match &res {
    Ok((code, text)) => *code != 0 && should_fallback_to_docker_compose(text),
    Err(e) => should_fallback_to_docker_compose(e),
  };
  if !fallback {
    return res;
  }

  #[cfg(target_os = "windows")]
  {
    let docker_host = docker_host_override_raw();
    if wsl_exists() {
      if let Some(distro) = wsl_pick_ubuntu_distro_name() {
        let mut cmd = Command::new("wsl.exe");
        cmd.arg("-d");
        cmd.arg(distro);
        if let Some(h) = docker_host.clone() {
          cmd.args(["--", "env", &format!("DOCKER_HOST={h}"), "docker-compose"]);
        } else {
          cmd.args(["--", "docker-compose"]);
        }
        cmd.current_dir(current_dir);
        cmd.args(args);
        return run_with_timeout(cmd, timeout_ms).await;
      }
    }
    if wsl_exists() && !has_system_docker_cli() {
      let mut cmd = Command::new("wsl.exe");
      if let Some(distro) = wsl_pick_ubuntu_distro_name() {
        cmd.arg("-d");
        cmd.arg(distro);
        if let Some(h) = docker_host.clone() {
          cmd.args(["--", "env", &format!("DOCKER_HOST={h}"), "docker-compose"]);
        } else {
          cmd.args(["--", "docker-compose"]);
        }
      } else {
        if let Some(h) = docker_host.clone() {
          cmd.args(["--", "env", &format!("DOCKER_HOST={h}"), "docker-compose"]);
        } else {
          cmd.args(["--", "docker-compose"]);
        }
      }
      cmd.current_dir(current_dir);
      cmd.args(args);
      return run_with_timeout(cmd, timeout_ms).await;
    }

    let mut cmd = Command::new("docker-compose");
    cmd.current_dir(current_dir);
    cmd.args(args);
    return run_with_timeout(cmd, timeout_ms).await;
  }

  #[cfg(not(target_os = "windows"))]
  {
    let mut cmd = Command::new("docker-compose");
    cmd.current_dir(current_dir);
    cmd.args(args);
    return run_with_timeout(cmd, timeout_ms).await;
  }
}

fn find_in_path(file_name: &str) -> Option<PathBuf> {
  let paths = env::var_os("PATH")?;
  env::split_paths(&paths).find_map(|dir| {
    let cand = dir.join(file_name);
    if cand.is_file() {
      Some(cand)
    } else {
      None
    }
  })
}

#[cfg(target_os = "windows")]
fn has_system_docker_cli() -> bool {
  if find_in_path("docker.exe").is_some() {
    return true;
  }
  if find_in_path("docker.cmd").is_some() {
    return true;
  }
  if find_in_path("docker.bat").is_some() {
    return true;
  }
  false
}

pub(crate) fn devengine_data_dir() -> Result<PathBuf, String> {
  #[cfg(target_os = "windows")]
  {
    let base = std::env::var("LOCALAPPDATA")
      .or_else(|_| std::env::var("APPDATA"))
      .map(PathBuf::from)
      .map_err(|_| "LOCALAPPDATA/APPDATA introuvable.".to_string())?;
    return Ok(base.join("DevEngine"));
  }

  #[cfg(target_os = "macos")]
  {
    let home = std::env::var("HOME").map(PathBuf::from).map_err(|_| "HOME introuvable.".to_string())?;
    return Ok(home.join("Library").join("Application Support").join("DevEngine"));
  }

  #[cfg(all(unix, not(target_os = "macos")))]
  {
    let base = std::env::var("XDG_DATA_HOME")
      .map(PathBuf::from)
      .or_else(|_| std::env::var("HOME").map(|h| PathBuf::from(h).join(".local").join("share")))
      .map_err(|_| "XDG_DATA_HOME/HOME introuvable.".to_string())?;
    return Ok(base.join("devengine"));
  }
}

pub(crate) fn append_devengine_log(file_name: &str, section: &str, content: &str) -> Result<PathBuf, String> {
  let base = devengine_data_dir()?;
  let dir = base.join("logs");
  fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  let path = dir.join(file_name);
  let mut f = fs::OpenOptions::new()
    .create(true)
    .append(true)
    .open(&path)
    .map_err(|e| e.to_string())?;

  let ts = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
  writeln!(f, "\n===== {section} @ {ts} =====").map_err(|e| e.to_string())?;
  f.write_all(content.as_bytes()).map_err(|e| e.to_string())?;
  if !content.ends_with('\n') {
    writeln!(f).map_err(|e| e.to_string())?;
  }
  Ok(path)
}

pub(crate) async fn run_with_timeout(mut cmd: Command, timeout_ms: u64) -> Result<(i32, String), String> {
  #[cfg(target_os = "windows")]
  let output = if is_wsl_program(cmd.as_std().get_program()) {
    let _guard = WSL_LOCK.lock().await;
    timeout(Duration::from_millis(timeout_ms), cmd.output())
      .await
      .map_err(|_| "Timeout".to_string())?
      .map_err(|e| e.to_string())?
  } else {
    timeout(Duration::from_millis(timeout_ms), cmd.output())
      .await
      .map_err(|_| "Timeout".to_string())?
      .map_err(|e| e.to_string())?
  };

  #[cfg(not(target_os = "windows"))]
  let output = timeout(Duration::from_millis(timeout_ms), cmd.output())
    .await
    .map_err(|_| "Timeout".to_string())?
    .map_err(|e| e.to_string())?;

  let code = output.status.code().unwrap_or(-1);
  let mut text = String::new();
  #[cfg(target_os = "windows")]
  {
    text.push_str(&decode_windows_output(&output.stdout));
  }
  #[cfg(not(target_os = "windows"))]
  {
    text.push_str(&String::from_utf8_lossy(&output.stdout));
  }
  if !output.stderr.is_empty() {
    if !text.is_empty() && !text.ends_with('\n') {
      text.push('\n');
    }
    #[cfg(target_os = "windows")]
    {
      text.push_str(&decode_windows_output(&output.stderr));
    }
    #[cfg(not(target_os = "windows"))]
    {
      text.push_str(&String::from_utf8_lossy(&output.stderr));
    }
  }
  let text = text.trim().to_string();
  let text = truncate_text_tail(&text, 20_000);
  Ok((code, text))
}

pub(crate) async fn run_with_timeout_input(mut cmd: Command, timeout_ms: u64, input: String) -> Result<(i32, String), String> {
  cmd.stdin(Stdio::piped());
  cmd.stdout(Stdio::piped());
  cmd.stderr(Stdio::piped());

  #[cfg(target_os = "windows")]
  let output = if is_wsl_program(cmd.as_std().get_program()) {
    let _guard = WSL_LOCK.lock().await;
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    if let Some(mut stdin) = child.stdin.take() {
      stdin.write_all(input.as_bytes()).await.map_err(|e| e.to_string())?;
    }
    timeout(Duration::from_millis(timeout_ms), child.wait_with_output())
      .await
      .map_err(|_| "Timeout".to_string())?
      .map_err(|e| e.to_string())?
  } else {
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    if let Some(mut stdin) = child.stdin.take() {
      stdin.write_all(input.as_bytes()).await.map_err(|e| e.to_string())?;
    }
    timeout(Duration::from_millis(timeout_ms), child.wait_with_output())
      .await
      .map_err(|_| "Timeout".to_string())?
      .map_err(|e| e.to_string())?
  };

  #[cfg(not(target_os = "windows"))]
  let output = {
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    if let Some(mut stdin) = child.stdin.take() {
      stdin.write_all(input.as_bytes()).await.map_err(|e| e.to_string())?;
    }
    timeout(Duration::from_millis(timeout_ms), child.wait_with_output())
      .await
      .map_err(|_| "Timeout".to_string())?
      .map_err(|e| e.to_string())?
  };

  let code = output.status.code().unwrap_or(-1);
  let mut text = String::new();
  #[cfg(target_os = "windows")]
  {
    text.push_str(&decode_windows_output(&output.stdout));
  }
  #[cfg(not(target_os = "windows"))]
  {
    text.push_str(&String::from_utf8_lossy(&output.stdout));
  }
  if !output.stderr.is_empty() {
    if !text.is_empty() && !text.ends_with('\n') {
      text.push('\n');
    }
    #[cfg(target_os = "windows")]
    {
      text.push_str(&decode_windows_output(&output.stderr));
    }
    #[cfg(not(target_os = "windows"))]
    {
      text.push_str(&String::from_utf8_lossy(&output.stderr));
    }
  }
  let text = text.trim().to_string();
  let text = truncate_text_tail(&text, 20_000);
  Ok((code, text))
}

pub(crate) async fn ensure_docker_network(name: &str) -> Result<(), String> {
  let mut inspect = docker_cmd();
  inspect.args(["network", "inspect", name]);
  let (code, _text) = run_with_timeout(inspect, 5000).await?;
  if code == 0 {
    return Ok(());
  }

  let mut create = docker_cmd();
  create.args(["network", "create", name]);
  let (code, text) = run_with_timeout(create, 10_000).await?;
  if code == 0 {
    return Ok(());
  }
  Err(if text.is_empty() {
    "Impossible de créer le réseau Docker.".to_string()
  } else {
    text
  })
}

pub(crate) fn truncate_text_tail(s: &str, max_chars: usize) -> String {
  if s.chars().count() <= max_chars {
    return s.to_string();
  }
  let tail = s.chars().rev().take(max_chars).collect::<String>();
  format!("(sortie tronquée)\n{}", tail.chars().rev().collect::<String>())
}

fn is_port_free(port: u16) -> bool {
  TcpListener::bind(("0.0.0.0", port)).is_ok()
}

pub(crate) fn pick_port(preferred: u16, fallback: u16) -> u16 {
  if is_port_free(preferred) {
    preferred
  } else {
    fallback
  }
}

pub(crate) async fn open_url(url: &str) -> Result<(), String> {
  #[cfg(target_os = "windows")]
  {
    let mut cmd = Command::new("cmd");
    cmd.args(["/c", "start", "", url]);
    let _ = cmd.spawn().map_err(|e| e.to_string())?;
    return Ok(());
  }

  #[cfg(target_os = "macos")]
  {
    let mut cmd = Command::new("open");
    cmd.arg(url);
    let _ = cmd.spawn().map_err(|e| e.to_string())?;
    return Ok(());
  }

  #[cfg(all(unix, not(target_os = "macos")))]
  {
    let mut cmd = Command::new("xdg-open");
    cmd.arg(url);
    let _ = cmd.spawn().map_err(|e| e.to_string())?;
    return Ok(());
  }
}

pub(crate) async fn open_external_url(url: String) -> Result<(), String> {
  let u = url.trim();
  if !(u.starts_with("http://") || u.starts_with("https://")) {
    return Err("URL refusée (seules http/https sont autorisées).".to_string());
  }
  open_url(u).await
}
