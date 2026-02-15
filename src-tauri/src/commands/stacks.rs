use crate::types::{ActionRunResult, CustomQuickStackConfig, HostsApplyResult, HostsEntry, MkcertDiagnostics, ProxyStatus};

#[tauri::command]
pub(crate) async fn quick_stack_up(stack_id: String) -> ActionRunResult {
  crate::stacks::quick_stack_up(stack_id).await
}

#[tauri::command]
pub(crate) async fn quick_stack_down(stack_id: String) -> ActionRunResult {
  crate::stacks::quick_stack_down(stack_id).await
}

#[tauri::command]
pub(crate) async fn quick_stack_custom_up(config: CustomQuickStackConfig) -> ActionRunResult {
  crate::stacks::quick_stack_custom_up(config).await
}

#[tauri::command]
pub(crate) async fn quick_stack_custom_down() -> ActionRunResult {
  crate::stacks::quick_stack_custom_down().await
}

#[tauri::command]
pub(crate) async fn proxy_status() -> Result<ProxyStatus, String> {
  crate::stacks::proxy_status().await
}

#[tauri::command]
pub(crate) async fn proxy_up(base_domain: String, ssl_enabled: bool) -> ActionRunResult {
  crate::stacks::proxy_up(base_domain, ssl_enabled).await
}

#[tauri::command]
pub(crate) async fn proxy_down() -> ActionRunResult {
  crate::stacks::proxy_down().await
}

#[tauri::command]
pub(crate) async fn ssl_mkcert_diagnose() -> Result<MkcertDiagnostics, String> {
  crate::stacks::ssl_mkcert_diagnose().await
}

#[tauri::command]
pub(crate) async fn ssl_mkcert_open_install() -> Result<(), String> {
  crate::stacks::ssl_mkcert_open_install().await
}

#[tauri::command]
pub(crate) async fn ssl_mkcert_setup(base_domain: String) -> ActionRunResult {
  crate::stacks::ssl_mkcert_setup(base_domain).await
}

#[tauri::command]
pub(crate) fn hosts_apply(entries: Vec<HostsEntry>) -> HostsApplyResult {
  crate::stacks::hosts_apply(entries)
}
