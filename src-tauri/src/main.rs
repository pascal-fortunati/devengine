// Prevents additional console window on Windows in release builds
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod docker;
mod projects;
mod stacks;
mod types;
mod util;
mod commands;

use tauri::Manager;

fn main() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .setup(|app| {
      if let Some(window) = app.get_webview_window("main") {
        let _ = window.center();
      }
      Ok(())
    })
    .invoke_handler(tauri::generate_handler![
      commands::docker::docker_ping,
      commands::docker::docker_list_containers,
      commands::docker::docker_list_images,
      commands::docker::docker_container_action,
      commands::docker::docker_container_delete,
      commands::docker::docker_container_logs,
      commands::docker::docker_container_logs_since,
      commands::docker::docker_container_stats,
      commands::docker::docker_diagnose,
      commands::docker::docker_action_run,
      commands::projects::projects_scan,
      commands::projects::project_create_dir,
      commands::projects::project_write_compose,
      commands::projects::project_write_files,
      commands::projects::project_read_text_file,
      commands::projects::project_disk_usage,
      commands::projects::project_compose_up,
      commands::projects::project_compose_down,
      commands::stacks::quick_stack_up,
      commands::stacks::quick_stack_down,
      commands::stacks::quick_stack_custom_up,
      commands::stacks::quick_stack_custom_down,
      commands::stacks::proxy_status,
      commands::stacks::proxy_up,
      commands::stacks::proxy_down,
      commands::stacks::ssl_mkcert_diagnose,
      commands::stacks::ssl_mkcert_open_install,
      commands::stacks::ssl_mkcert_setup,
      commands::stacks::hosts_apply,
      commands::util::open_external_url,
      commands::util::docker_host_get,
      commands::util::docker_host_set
    ])
    .run(tauri::generate_context!())
    .expect("erreur lors de l'exécution de l'application Tauri");
}
