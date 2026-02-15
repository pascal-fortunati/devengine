use crate::types::{ActionRunResult, DockerContainerItem, DockerContainerStat, DockerDiagnostics, DockerImageItem, DockerPingResult};

#[tauri::command]
pub(crate) async fn docker_ping(force: Option<bool>) -> DockerPingResult {
  crate::docker::docker_ping(force).await
}

#[tauri::command]
pub(crate) async fn docker_diagnose(force: Option<bool>) -> DockerDiagnostics {
  crate::docker::docker_diagnose(force).await
}

#[tauri::command]
pub(crate) async fn docker_action_run(action_id: String) -> ActionRunResult {
  crate::docker::docker_action_run(action_id).await
}

#[tauri::command]
pub(crate) async fn docker_list_containers() -> Result<Vec<DockerContainerItem>, String> {
  crate::docker::docker_list_containers().await
}

#[tauri::command]
pub(crate) async fn docker_list_images() -> Result<Vec<DockerImageItem>, String> {
  crate::docker::docker_list_images().await
}

#[tauri::command]
pub(crate) async fn docker_container_action(id: String, action: String) -> Result<(), String> {
  crate::docker::docker_container_action(id, action).await
}

#[tauri::command]
pub(crate) async fn docker_container_delete(id: String, cleanup_project_files: Option<bool>) -> ActionRunResult {
  crate::docker::docker_container_delete(id, cleanup_project_files).await
}

#[tauri::command]
pub(crate) async fn docker_container_logs(id: String, tail: Option<u32>) -> Result<String, String> {
  crate::docker::docker_container_logs(id, tail).await
}

#[tauri::command]
pub(crate) async fn docker_container_logs_since(id: String, since: i64) -> Result<String, String> {
  crate::docker::docker_container_logs_since(id, since).await
}

#[tauri::command]
pub(crate) async fn docker_container_stats(ids: Vec<String>) -> Result<Vec<DockerContainerStat>, String> {
  crate::docker::docker_container_stats(ids).await
}
