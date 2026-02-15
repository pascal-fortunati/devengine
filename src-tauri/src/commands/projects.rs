use crate::types::{ActionRunResult, ProjectItem, ProjectWriteFileInput};

#[tauri::command]
pub(crate) fn projects_scan(root_path: String) -> Result<Vec<ProjectItem>, String> {
  crate::projects::projects_scan(root_path)
}

#[tauri::command]
pub(crate) fn project_create_dir(root_path: String, name: String) -> Result<ProjectItem, String> {
  crate::projects::project_create_dir(root_path, name)
}

#[tauri::command]
pub(crate) fn project_write_compose(root_path: String, project_path: String, content: String) -> Result<(), String> {
  crate::projects::project_write_compose(root_path, project_path, content)
}

#[tauri::command]
pub(crate) fn project_write_files(root_path: String, project_path: String, files: Vec<ProjectWriteFileInput>) -> Result<(), String> {
  crate::projects::project_write_files(root_path, project_path, files)
}

#[tauri::command]
pub(crate) fn project_read_text_file(
  root_path: String,
  project_path: String,
  relative_path: String,
  max_bytes: Option<u64>,
) -> Result<String, String> {
  crate::projects::project_read_text_file(root_path, project_path, relative_path, max_bytes)
}

#[tauri::command]
pub(crate) async fn project_disk_usage(root_path: String, project_path: String) -> Result<u64, String> {
  crate::projects::project_disk_usage(root_path, project_path).await
}

#[tauri::command]
pub(crate) async fn project_compose_up(root_path: String, project_path: String) -> ActionRunResult {
  crate::projects::project_compose_up(root_path, project_path).await
}

#[tauri::command]
pub(crate) async fn project_compose_down(root_path: String, project_path: String) -> ActionRunResult {
  crate::projects::project_compose_down(root_path, project_path).await
}