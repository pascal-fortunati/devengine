use std::collections::VecDeque;
use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};

use crate::types::*;
use crate::util::{ensure_docker_network, run_docker_compose};

fn is_ignored_dir_name(name: &str) -> bool {
  matches!(
    name,
    ".git"
      | ".idea"
      | ".vscode"
      | "node_modules"
      | "vendor"
      | "dist"
      | "build"
      | "target"
      | ".next"
      | ".turbo"
      | ".output"
      | ".pnpm-store"
  )
}

fn read_small_text_file(path: &Path, max_bytes: usize) -> Option<String> {
  let meta = fs::metadata(path).ok()?;
  if !meta.is_file() || meta.len() as usize > max_bytes {
    return None;
  }
  fs::read_to_string(path).ok()
}

fn detect_project_kind(dir: &Path) -> Option<String> {
  let composer = dir.join("composer.json");
  let package = dir.join("package.json");
  let artisan = dir.join("artisan");
  let symfony_lock = dir.join("symfony.lock");
  let wp_config = dir.join("wp-config.php");
  let wp_content = dir.join("wp-content");
  let index_php = dir.join("index.php");
  let public_index_php = dir.join("public").join("index.php");

  if composer.exists() {
    if artisan.exists() {
      return Some("laravel".to_string());
    }
    if symfony_lock.exists() {
      return Some("symfony".to_string());
    }
    return Some("php".to_string());
  }

  if wp_config.exists() || wp_content.is_dir() {
    return Some("wordpress".to_string());
  }

  if package.exists() {
    if let Some(text) = read_small_text_file(&package, 1_000_000) {
      let t = text.to_lowercase();
      if t.contains("\"next\"") || t.contains("\"next:") || t.contains("next dev") {
        return Some("nextjs".to_string());
      }
      if t.contains("\"@vitejs") || t.contains("\"vite\"") || t.contains("vite") {
        return Some("vite".to_string());
      }
      if t.contains("\"react\"") {
        return Some("react".to_string());
      }
    }
    return Some("node".to_string());
  }

  if index_php.exists() || public_index_php.exists() {
    return Some("php".to_string());
  }

  None
}

fn validate_relative_path(rel: &str) -> Result<PathBuf, String> {
  if rel.is_empty() {
    return Err("Chemin vide.".to_string());
  }
  let p = PathBuf::from(rel);
  if p.is_absolute() {
    return Err("Chemin absolu refusé.".to_string());
  }
  for c in p.components() {
    if matches!(c, std::path::Component::ParentDir) {
      return Err("Chemin invalide (..).".to_string());
    }
  }
  Ok(p)
}

fn canonicalize_root_and_project(root_path: String, project_path: String) -> Result<(PathBuf, PathBuf), String> {
  let root = fs::canonicalize(PathBuf::from(root_path)).map_err(|e| e.to_string())?;
  let project = fs::canonicalize(PathBuf::from(project_path)).map_err(|e| e.to_string())?;

  if !project.is_dir() {
    return Err("Le chemin projet n’est pas un dossier.".to_string());
  }
  if !project.starts_with(&root) {
    return Err("Opération refusée en dehors du workspace.".to_string());
  }

  Ok((root, project))
}

fn sanitize_project_dir_name(name: &str) -> Result<String, String> {
  let trimmed = name.trim();
  if trimmed.is_empty() {
    return Err("Nom de dossier vide.".to_string());
  }
  if trimmed.len() > 80 {
    return Err("Nom de dossier trop long.".to_string());
  }
  let mut out = String::new();
  for ch in trimmed.chars() {
    if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' || ch == '.' || ch == ' ' {
      out.push(ch);
    } else {
      return Err("Nom de dossier invalide.".to_string());
    }
  }
  let out = out
    .split_whitespace()
    .filter(|s| !s.is_empty())
    .collect::<Vec<_>>()
    .join("-");
  if out == "." || out == ".." || out.is_empty() {
    return Err("Nom de dossier invalide.".to_string());
  }
  Ok(out)
}

pub(crate) fn project_create_dir(root_path: String, name: String) -> Result<ProjectItem, String> {
  let root = fs::canonicalize(PathBuf::from(root_path)).map_err(|e| e.to_string())?;
  if !root.is_dir() {
    return Err("Le chemin workspace n’est pas un dossier.".to_string());
  }
  let safe = sanitize_project_dir_name(&name)?;
  let target = root.join(&safe);
  if target.exists() {
    return Err("Le dossier existe déjà.".to_string());
  }
  fs::create_dir_all(&target).map_err(|e| e.to_string())?;
  Ok(ProjectItem {
    name: safe,
    path: target.to_string_lossy().to_string(),
    kind: "unknown".to_string(),
    has_compose: false,
  })
}

pub(crate) fn projects_scan(root_path: String) -> Result<Vec<ProjectItem>, String> {
  let root = PathBuf::from(root_path);
  let root = fs::canonicalize(&root).map_err(|e| e.to_string())?;
  if !root.is_dir() {
    return Err("Le chemin workspace n’est pas un dossier.".to_string());
  }

  let mut out: Vec<ProjectItem> = Vec::new();
  let mut queue: VecDeque<(PathBuf, usize)> = VecDeque::new();
  queue.push_back((root.clone(), 0));

  while let Some((dir, depth)) = queue.pop_front() {
    if out.len() >= 200 {
      break;
    }
    if depth > 6 {
      continue;
    }

    if let Some(kind) = detect_project_kind(&dir) {
      let name = dir
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("project")
        .to_string();
      let has_compose = dir.join("docker-compose.yml").exists() || dir.join("docker-compose.devengine.yml").exists();
      out.push(ProjectItem {
        name,
        path: dir.to_string_lossy().to_string(),
        kind,
        has_compose,
      });
    }

    let entries = match fs::read_dir(&dir) {
      Ok(e) => e,
      Err(_) => continue,
    };
    for entry in entries.flatten() {
      let path = entry.path();
      if !path.is_dir() {
        continue;
      }
      let name = match path.file_name().and_then(|s| s.to_str()) {
        Some(n) => n,
        None => continue,
      };
      if name.starts_with('.') || is_ignored_dir_name(name) {
        continue;
      }
      queue.push_back((path, depth + 1));
    }
  }

  if out.is_empty() {
    let entries = fs::read_dir(&root).map_err(|e| e.to_string())?;
    for entry in entries.flatten() {
      if out.len() >= 200 {
        break;
      }
      let path = entry.path();
      if !path.is_dir() {
        continue;
      }
      let name = match path.file_name().and_then(|s| s.to_str()) {
        Some(n) => n,
        None => continue,
      };
      if name.starts_with('.') || is_ignored_dir_name(name) {
        continue;
      }
      let has_compose = path.join("docker-compose.yml").exists() || path.join("docker-compose.devengine.yml").exists();
      out.push(ProjectItem {
        name: name.to_string(),
        path: path.to_string_lossy().to_string(),
        kind: "unknown".to_string(),
        has_compose,
      });
    }
  }

  out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
  Ok(out)
}

pub(crate) fn project_write_compose(root_path: String, project_path: String, content: String) -> Result<(), String> {
  let (_root, project) = canonicalize_root_and_project(root_path, project_path)?;

  if content.len() > 2_000_000 {
    return Err("Fichier trop gros.".to_string());
  }

  let target = project.join("docker-compose.devengine.yml");
  fs::write(target, content).map_err(|e| e.to_string())?;
  Ok(())
}

pub(crate) fn project_write_files(
  root_path: String,
  project_path: String,
  files: Vec<ProjectWriteFileInput>,
) -> Result<(), String> {
  let (_root, project) = canonicalize_root_and_project(root_path, project_path)?;

  if files.len() > 30 {
    return Err("Trop de fichiers.".to_string());
  }

  for f in files {
    if f.content.len() > 2_000_000 {
      return Err("Fichier trop gros.".to_string());
    }
    let rel = validate_relative_path(&f.relative_path)?;
    let target = project.join(rel);
    if let Some(parent) = target.parent() {
      fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(target, f.content).map_err(|e| e.to_string())?;
  }

  Ok(())
}

pub(crate) fn project_read_text_file(
  root_path: String,
  project_path: String,
  relative_path: String,
  max_bytes: Option<u64>,
) -> Result<String, String> {
  let (_root, project) = canonicalize_root_and_project(root_path, project_path)?;
  let rel = validate_relative_path(&relative_path)?;
  let target = project.join(rel);
  let limit = max_bytes.unwrap_or(2_000_000).min(5_000_000);
  let meta = fs::metadata(&target).map_err(|e| e.to_string())?;
  if !meta.is_file() {
    return Err("Ce chemin n’est pas un fichier.".to_string());
  }
  if meta.len() > limit {
    return Err("Fichier trop gros.".to_string());
  }
  fs::read_to_string(&target).map_err(|e| e.to_string())
}

fn dir_size_bytes(path: &Path) -> u64 {
  let mut total: u64 = 0;
  let entries = match fs::read_dir(path) {
    Ok(e) => e,
    Err(_) => return 0,
  };
  for entry in entries.flatten() {
    let p = entry.path();
    let meta = match entry.metadata() {
      Ok(m) => m,
      Err(_) => continue,
    };
    if meta.is_file() {
      total = total.saturating_add(meta.len());
    } else if meta.is_dir() {
      total = total.saturating_add(dir_size_bytes(&p));
    }
  }
  total
}

pub(crate) async fn project_disk_usage(root_path: String, project_path: String) -> Result<u64, String> {
  let (_root, project) = canonicalize_root_and_project(root_path, project_path)?;
  let project_clone = project.clone();
  tokio::task::spawn_blocking(move || dir_size_bytes(&project_clone))
    .await
    .map_err(|e| e.to_string())
}

pub(crate) async fn project_compose_up(root_path: String, project_path: String) -> ActionRunResult {
  let (_root, project) = match canonicalize_root_and_project(root_path, project_path) {
    Ok(v) => v,
    Err(e) => return ActionRunResult { ok: false, message: e },
  };

  if let Err(e) = ensure_docker_network("devengine_proxy").await {
    return ActionRunResult { ok: false, message: e };
  }

  let compose_file = project.join("docker-compose.devengine.yml");
  if !compose_file.exists() {
    return ActionRunResult {
      ok: false,
      message: "docker-compose.devengine.yml introuvable (génère-le depuis DevEngine).".to_string(),
    };
  }

  let args = vec![
    OsString::from("-f"),
    OsString::from("docker-compose.devengine.yml"),
    OsString::from("up"),
    OsString::from("-d"),
  ];
  match run_docker_compose(&project, args, 10 * 60 * 1000).await {
    Ok((code, text)) if code == 0 => ActionRunResult {
      ok: true,
      message: if text.is_empty() { "Stack démarrée.".to_string() } else { text },
    },
    Ok((_code, text)) => ActionRunResult {
      ok: false,
      message: if text.is_empty() { "Échec docker compose up.".to_string() } else { text },
    },
    Err(e) => ActionRunResult { ok: false, message: e },
  }
}

pub(crate) async fn project_compose_down(root_path: String, project_path: String) -> ActionRunResult {
  let (_root, project) = match canonicalize_root_and_project(root_path, project_path) {
    Ok(v) => v,
    Err(e) => return ActionRunResult { ok: false, message: e },
  };

  let compose_file = project.join("docker-compose.devengine.yml");
  if !compose_file.exists() {
    return ActionRunResult {
      ok: false,
      message: "docker-compose.devengine.yml introuvable (génère-le depuis DevEngine).".to_string(),
    };
  }

  let args = vec![
    OsString::from("-f"),
    OsString::from("docker-compose.devengine.yml"),
    OsString::from("down"),
  ];
  match run_docker_compose(&project, args, 10 * 60 * 1000).await {
    Ok((code, text)) if code == 0 => ActionRunResult {
      ok: true,
      message: if text.is_empty() { "Stack arrêtée.".to_string() } else { text },
    },
    Ok((_code, text)) => ActionRunResult {
      ok: false,
      message: if text.is_empty() { "Échec docker compose down.".to_string() } else { text },
    },
    Err(e) => ActionRunResult { ok: false, message: e },
  }
}
