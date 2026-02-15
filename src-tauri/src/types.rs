use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub(crate) enum DockerPingResult {
  Ok { version: Option<String> },
  Unavailable { message: String, hint: Option<String> },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) struct DockerAction {
  pub(crate) id: String,
  pub(crate) title: String,
  pub(crate) description: String,
  pub(crate) requires_admin: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) struct DockerDiagnostics {
  pub(crate) engine_ok: bool,
  pub(crate) engine_message: Option<String>,
  pub(crate) engine_hint: Option<String>,
  pub(crate) docker_cli_ok: bool,
  pub(crate) docker_cli_version: Option<String>,
  pub(crate) docker_cli_error: Option<String>,
  pub(crate) wsl_installed: bool,
  pub(crate) wsl_ubuntu_installed: bool,
  pub(crate) actions: Vec<DockerAction>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) struct ActionRunResult {
  pub(crate) ok: bool,
  pub(crate) message: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) struct ProxyStatus {
  pub(crate) running: bool,
  pub(crate) message: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) struct MkcertDiagnostics {
  pub(crate) mkcert_ok: bool,
  pub(crate) mkcert_version: Option<String>,
  pub(crate) caroot: Option<String>,
  pub(crate) cert_ready: bool,
  pub(crate) cert_path: Option<String>,
  pub(crate) key_path: Option<String>,
  pub(crate) message: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) struct HostsEntry {
  pub(crate) ip: String,
  pub(crate) host: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) struct HostsApplyResult {
  pub(crate) ok: bool,
  pub(crate) requires_admin: bool,
  pub(crate) message: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) struct DockerContainerPort {
  pub(crate) ip: Option<String>,
  pub(crate) private_port: Option<u16>,
  pub(crate) public_port: Option<u16>,
  pub(crate) r#type: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) struct DockerContainerItem {
  pub(crate) id: String,
  pub(crate) name: String,
  pub(crate) image: String,
  pub(crate) state: Option<String>,
  pub(crate) status: Option<String>,
  pub(crate) ports: Vec<DockerContainerPort>,
  pub(crate) labels: BTreeMap<String, String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) struct DockerContainerStat {
  pub(crate) id: String,
  pub(crate) cpu_percent: f64,
  pub(crate) mem_usage: u64,
  pub(crate) mem_limit: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) struct DockerImageItem {
  pub(crate) id: String,
  pub(crate) repo_tags: Vec<String>,
  pub(crate) size: Option<u64>,
  pub(crate) created: Option<i64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) struct ProjectItem {
  pub(crate) name: String,
  pub(crate) path: String,
  pub(crate) kind: String,
  pub(crate) has_compose: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) struct ProjectWriteFileInput {
  pub(crate) relative_path: String,
  pub(crate) content: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) struct CustomQuickStackConfig {
  pub(crate) web: String,
  pub(crate) php_version: Option<String>,
  pub(crate) db: String,
  pub(crate) include_redis: bool,
  pub(crate) include_mailpit: bool,
  pub(crate) use_standard_ports: bool,
}