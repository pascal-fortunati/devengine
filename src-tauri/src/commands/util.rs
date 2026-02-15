#[tauri::command]
pub(crate) async fn open_external_url(url: String) -> Result<(), String> {
  crate::util::open_external_url(url).await
}

#[tauri::command]
pub(crate) fn docker_host_get() -> Option<String> {
  crate::util::docker_host_get()
}

#[tauri::command]
pub(crate) fn docker_host_set(host: Option<String>) -> Result<(), String> {
  crate::util::docker_host_set(host)
}
