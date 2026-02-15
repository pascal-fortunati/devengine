use std::fs;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::collections::HashMap;
use tokio::process::Command;

use bollard::container::ListContainersOptions;

use crate::docker::docker_connect_checked;
use crate::types::*;
use crate::util::{
  devengine_data_dir, ensure_docker_network, open_url, pick_port, run_docker_compose, run_with_timeout, truncate_text_tail,
};

fn stacks_base_dir() -> Result<PathBuf, String> {
  let dir = devengine_data_dir()?.join("stacks");
  fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  Ok(dir)
}

fn write_if_missing(path: &Path, content: &str) -> Result<(), String> {
  if path.exists() {
    return Ok(());
  }
  if let Some(parent) = path.parent() {
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
  }
  fs::write(path, content).map_err(|e| e.to_string())?;
  Ok(())
}

fn stack_project_name(stack_id: &str) -> String {
  let safe = stack_id
    .chars()
    .map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '_' })
    .collect::<String>();
  format!("devengine_{safe}")
}

fn url_for_port(port: u16) -> String {
  if port == 80 {
    "http://localhost".to_string()
  } else {
    format!("http://localhost:{port}")
  }
}

fn quick_stack_compose(
  stack_id: &str,
) -> Result<(String, Vec<(String, u16)>, Vec<(String, u16)>, Vec<(String, u16)>), String> {
  match stack_id {
    "lamp" => {
      let web_port = pick_port(80, 18080);
      let mysql_port = pick_port(3306, 13306);
      let pma_port = pick_port(8080, 18027);
      let mailpit_http = pick_port(8025, 18025);
      let mailpit_smtp = pick_port(1025, 11025);
      let mut y = Vec::<String>::new();
      y.push("services:".to_string());
      y.push("  web:".to_string());
      y.push("    image: \"php:8.3-apache\"".to_string());
      y.push("    ports:".to_string());
      y.push(format!("      - \"{web_port}:80\""));
      y.push("    volumes:".to_string());
      y.push("      - \"./www:/var/www/html\"".to_string());
      y.push("    restart: unless-stopped".to_string());
      y.push("    labels:".to_string());
      y.push("      com.devengine.stack: \"lamp\"".to_string());
      y.push("  db:".to_string());
      y.push("    image: \"mysql:8.0\"".to_string());
      y.push("    environment:".to_string());
      y.push("      MYSQL_ROOT_PASSWORD: \"devengine\"".to_string());
      y.push("      MYSQL_DATABASE: \"app\"".to_string());
      y.push("    ports:".to_string());
      y.push(format!("      - \"{mysql_port}:3306\""));
      y.push("    volumes:".to_string());
      y.push("      - mysql_data:/var/lib/mysql".to_string());
      y.push("    restart: unless-stopped".to_string());
      y.push("    labels:".to_string());
      y.push("      com.devengine.stack: \"lamp\"".to_string());
      y.push("  phpmyadmin:".to_string());
      y.push("    image: \"phpmyadmin:5.2-apache\"".to_string());
      y.push("    environment:".to_string());
      y.push("      PMA_HOST: \"db\"".to_string());
      y.push("    depends_on:".to_string());
      y.push("      - db".to_string());
      y.push("    ports:".to_string());
      y.push(format!("      - \"{pma_port}:80\""));
      y.push("    restart: unless-stopped".to_string());
      y.push("    labels:".to_string());
      y.push("      com.devengine.stack: \"lamp\"".to_string());
      y.push("  mailpit:".to_string());
      y.push("    image: \"axllent/mailpit:latest\"".to_string());
      y.push("    ports:".to_string());
      y.push(format!("      - \"{mailpit_http}:8025\""));
      y.push(format!("      - \"{mailpit_smtp}:1025\""));
      y.push("    restart: unless-stopped".to_string());
      y.push("    labels:".to_string());
      y.push("      com.devengine.stack: \"lamp\"".to_string());
      y.push("volumes:".to_string());
      y.push("  mysql_data: {}".to_string());
      Ok((
        y.join("\n"),
        vec![("Apache".to_string(), web_port)],
        vec![("MySQL".to_string(), mysql_port)],
        vec![("phpMyAdmin".to_string(), pma_port), ("Mailpit".to_string(), mailpit_http)],
      ))
    }
    "lemp" => {
      let web_port = pick_port(80, 18081);
      let mariadb_port = pick_port(3306, 13307);
      let pma_port = pick_port(8080, 18028);
      let mut y = Vec::<String>::new();
      y.push("services:".to_string());
      y.push("  nginx:".to_string());
      y.push("    image: \"nginx:1.27-alpine\"".to_string());
      y.push("    ports:".to_string());
      y.push(format!("      - \"{web_port}:80\""));
      y.push("    volumes:".to_string());
      y.push("      - \"./www:/var/www/html\"".to_string());
      y.push("      - \"./nginx/default.conf:/etc/nginx/conf.d/default.conf:ro\"".to_string());
      y.push("    depends_on:".to_string());
      y.push("      - php".to_string());
      y.push("    restart: unless-stopped".to_string());
      y.push("    labels:".to_string());
      y.push("      com.devengine.stack: \"lemp\"".to_string());
      y.push("  php:".to_string());
      y.push("    image: \"php:8.3-fpm-alpine\"".to_string());
      y.push("    volumes:".to_string());
      y.push("      - \"./www:/var/www/html\"".to_string());
      y.push("    restart: unless-stopped".to_string());
      y.push("    labels:".to_string());
      y.push("      com.devengine.stack: \"lemp\"".to_string());
      y.push("  db:".to_string());
      y.push("    image: \"mariadb:11.4\"".to_string());
      y.push("    environment:".to_string());
      y.push("      MARIADB_ROOT_PASSWORD: \"devengine\"".to_string());
      y.push("      MARIADB_DATABASE: \"app\"".to_string());
      y.push("    ports:".to_string());
      y.push(format!("      - \"{mariadb_port}:3306\""));
      y.push("    volumes:".to_string());
      y.push("      - mariadb_data:/var/lib/mysql".to_string());
      y.push("    restart: unless-stopped".to_string());
      y.push("    labels:".to_string());
      y.push("      com.devengine.stack: \"lemp\"".to_string());
      y.push("  phpmyadmin:".to_string());
      y.push("    image: \"phpmyadmin:5.2-apache\"".to_string());
      y.push("    environment:".to_string());
      y.push("      PMA_HOST: \"db\"".to_string());
      y.push("    depends_on:".to_string());
      y.push("      - db".to_string());
      y.push("    ports:".to_string());
      y.push(format!("      - \"{pma_port}:80\""));
      y.push("    restart: unless-stopped".to_string());
      y.push("    labels:".to_string());
      y.push("      com.devengine.stack: \"lemp\"".to_string());
      y.push("volumes:".to_string());
      y.push("  mariadb_data: {}".to_string());
      Ok((
        y.join("\n"),
        vec![("Nginx".to_string(), web_port)],
        vec![("MariaDB".to_string(), mariadb_port)],
        vec![("phpMyAdmin".to_string(), pma_port)],
      ))
    }
    "node_postgres" => {
      let node_port = pick_port(3000, 15173);
      let pg_port = pick_port(5432, 15432);
      let redis_port = pick_port(6379, 16379);
      let mut y = Vec::<String>::new();
      y.push("services:".to_string());
      y.push("  node:".to_string());
      y.push("    image: \"node:20-alpine\"".to_string());
      y.push("    working_dir: /app".to_string());
      y.push("    volumes:".to_string());
      y.push("      - ./app:/app".to_string());
      y.push("    command: node server.js".to_string());
      y.push("    ports:".to_string());
      y.push(format!("      - \"{node_port}:3000\""));
      y.push("    restart: unless-stopped".to_string());
      y.push("    labels:".to_string());
      y.push("      com.devengine.stack: \"node_postgres\"".to_string());
      y.push("  db:".to_string());
      y.push("    image: \"postgres:16-alpine\"".to_string());
      y.push("    environment:".to_string());
      y.push("      POSTGRES_PASSWORD: \"devengine\"".to_string());
      y.push("      POSTGRES_DB: \"app\"".to_string());
      y.push("    ports:".to_string());
      y.push(format!("      - \"{pg_port}:5432\""));
      y.push("    volumes:".to_string());
      y.push("      - pg_data:/var/lib/postgresql/data".to_string());
      y.push("    restart: unless-stopped".to_string());
      y.push("    labels:".to_string());
      y.push("      com.devengine.stack: \"node_postgres\"".to_string());
      y.push("  redis:".to_string());
      y.push("    image: \"redis:7-alpine\"".to_string());
      y.push("    ports:".to_string());
      y.push(format!("      - \"{redis_port}:6379\""));
      y.push("    restart: unless-stopped".to_string());
      y.push("    labels:".to_string());
      y.push("      com.devengine.stack: \"node_postgres\"".to_string());
      y.push("volumes:".to_string());
      y.push("  pg_data: {}".to_string());
      Ok((
        y.join("\n"),
        vec![("Node".to_string(), node_port)],
        vec![("PostgreSQL".to_string(), pg_port), ("Redis".to_string(), redis_port)],
        vec![],
      ))
    }
    _ => Err("Stack inconnue.".to_string()),
  }
}

fn custom_quick_stack_compose(
  cfg: &CustomQuickStackConfig,
) -> Result<(String, Vec<(String, u16)>, Vec<(String, u16)>, Vec<(String, u16)>), String> {
  let php = cfg
    .php_version
    .as_deref()
    .unwrap_or("8.3")
    .trim()
    .to_string();

  let web_port = if cfg.use_standard_ports {
    pick_port(80, 18082)
  } else {
    18082
  };

  let (db_kind, db_port, db_service) = match cfg.db.as_str() {
    "mysql" => {
      let port = if cfg.use_standard_ports { pick_port(3306, 13308) } else { 13308 };
      ("MySQL".to_string(), port, "mysql".to_string())
    }
    "mariadb" => {
      let port = if cfg.use_standard_ports { pick_port(3306, 13309) } else { 13309 };
      ("MariaDB".to_string(), port, "mariadb".to_string())
    }
    "postgres" => {
      let port = if cfg.use_standard_ports { pick_port(5432, 15433) } else { 15433 };
      ("PostgreSQL".to_string(), port, "postgres".to_string())
    }
    "none" => ("".to_string(), 0, "".to_string()),
    _ => return Err("DB inconnue.".to_string()),
  };

  let phpmyadmin_port = if cfg.db == "mysql" || cfg.db == "mariadb" {
    Some(if cfg.use_standard_ports { pick_port(8080, 18083) } else { 18083 })
  } else {
    None
  };

  let redis_port = if cfg.include_redis {
    Some(if cfg.use_standard_ports { pick_port(6379, 16380) } else { 16380 })
  } else {
    None
  };
  let mailpit_http_port = if cfg.include_mailpit {
    Some(if cfg.use_standard_ports { pick_port(8025, 18026) } else { 18026 })
  } else {
    None
  };
  let mailpit_smtp_port = if cfg.include_mailpit {
    Some(if cfg.use_standard_ports { pick_port(1025, 11026) } else { 11026 })
  } else {
    None
  };

  let mut y = Vec::<String>::new();
  y.push("services:".to_string());

  match cfg.web.as_str() {
    "apache" => {
      y.push("  web:".to_string());
      y.push(format!("    image: \"php:{php}-apache\""));
      y.push("    ports:".to_string());
      y.push(format!("      - \"{web_port}:80\""));
      y.push("    volumes:".to_string());
      y.push("      - \"./www:/var/www/html\"".to_string());
      y.push("    restart: unless-stopped".to_string());
      y.push("    labels:".to_string());
      y.push("      com.devengine.stack: \"custom\"".to_string());
    }
    "nginx" => {
      y.push("  nginx:".to_string());
      y.push("    image: \"nginx:1.27-alpine\"".to_string());
      y.push("    ports:".to_string());
      y.push(format!("      - \"{web_port}:80\""));
      y.push("    volumes:".to_string());
      y.push("      - \"./www:/var/www/html\"".to_string());
      y.push("      - \"./nginx/default.conf:/etc/nginx/conf.d/default.conf:ro\"".to_string());
      y.push("    depends_on:".to_string());
      y.push("      - php".to_string());
      y.push("    restart: unless-stopped".to_string());
      y.push("    labels:".to_string());
      y.push("      com.devengine.stack: \"custom\"".to_string());
      y.push("  php:".to_string());
      y.push(format!("    image: \"php:{php}-fpm-alpine\""));
      y.push("    volumes:".to_string());
      y.push("      - \"./www:/var/www/html\"".to_string());
      y.push("    restart: unless-stopped".to_string());
      y.push("    labels:".to_string());
      y.push("      com.devengine.stack: \"custom\"".to_string());
    }
    _ => return Err("Web inconnu.".to_string()),
  }

  if cfg.db != "none" {
    y.push("  db:".to_string());
    if cfg.db == "mysql" {
      y.push("    image: \"mysql:8.0\"".to_string());
      y.push("    environment:".to_string());
      y.push("      MYSQL_ROOT_PASSWORD: \"devengine\"".to_string());
      y.push("      MYSQL_DATABASE: \"app\"".to_string());
    } else if cfg.db == "mariadb" {
      y.push("    image: \"mariadb:11.4\"".to_string());
      y.push("    environment:".to_string());
      y.push("      MARIADB_ROOT_PASSWORD: \"devengine\"".to_string());
      y.push("      MARIADB_DATABASE: \"app\"".to_string());
    } else {
      y.push("    image: \"postgres:16-alpine\"".to_string());
      y.push("    environment:".to_string());
      y.push("      POSTGRES_PASSWORD: \"devengine\"".to_string());
      y.push("      POSTGRES_DB: \"app\"".to_string());
    }
    y.push("    ports:".to_string());
    y.push(format!(
      "      - \"{db_port}:{}\"",
      if cfg.db == "postgres" { 5432 } else { 3306 }
    ));
    y.push("    volumes:".to_string());
    y.push(format!(
      "      - {}_data:/var/lib/{}",
      db_service,
      if cfg.db == "postgres" { "postgresql/data" } else { "mysql" }
    ));
    y.push("    restart: unless-stopped".to_string());
    y.push("    labels:".to_string());
    y.push("      com.devengine.stack: \"custom\"".to_string());
  }

  if let Some(port) = phpmyadmin_port {
    y.push("  phpmyadmin:".to_string());
    y.push("    image: \"phpmyadmin:5.2-apache\"".to_string());
    y.push("    environment:".to_string());
    y.push("      PMA_HOST: \"db\"".to_string());
    y.push("    depends_on:".to_string());
    y.push("      - db".to_string());
    y.push("    ports:".to_string());
    y.push(format!("      - \"{port}:80\""));
    y.push("    restart: unless-stopped".to_string());
    y.push("    labels:".to_string());
    y.push("      com.devengine.stack: \"custom\"".to_string());
  }

  if let Some(port) = redis_port {
    y.push("  redis:".to_string());
    y.push("    image: \"redis:7-alpine\"".to_string());
    y.push("    ports:".to_string());
    y.push(format!("      - \"{port}:6379\""));
    y.push("    restart: unless-stopped".to_string());
    y.push("    labels:".to_string());
    y.push("      com.devengine.stack: \"custom\"".to_string());
  }

  if let (Some(http), Some(smtp)) = (mailpit_http_port, mailpit_smtp_port) {
    y.push("  mailpit:".to_string());
    y.push("    image: \"axllent/mailpit:latest\"".to_string());
    y.push("    ports:".to_string());
    y.push(format!("      - \"{http}:8025\""));
    y.push(format!("      - \"{smtp}:1025\""));
    y.push("    restart: unless-stopped".to_string());
    y.push("    labels:".to_string());
    y.push("      com.devengine.stack: \"custom\"".to_string());
  }

  if cfg.db != "none" {
    y.push("volumes:".to_string());
    y.push(format!("  {}_data: {{}}", db_service));
  }

  let web_ports = vec![(
    match cfg.web.as_str() {
      "apache" => "Apache".to_string(),
      _ => "Nginx".to_string(),
    },
    web_port,
  )];

  let mut db_ports = Vec::<(String, u16)>::new();
  if cfg.db != "none" {
    db_ports.push((db_kind, db_port));
  }
  if let Some(p) = redis_port {
    db_ports.push(("Redis".to_string(), p));
  }
  let mut extra_ports = Vec::<(String, u16)>::new();
  if let Some(p) = phpmyadmin_port {
    extra_ports.push(("phpMyAdmin".to_string(), p));
  }
  if let Some(p) = mailpit_http_port {
    extra_ports.push(("Mailpit".to_string(), p));
  }

  Ok((y.join("\n"), web_ports, db_ports, extra_ports))
}

pub(crate) async fn quick_stack_up(stack_id: String) -> ActionRunResult {
  let base = match stacks_base_dir() {
    Ok(v) => v,
    Err(e) => return ActionRunResult { ok: false, message: e },
  };
  let stack_dir = base.join(&stack_id);
  if let Err(e) = fs::create_dir_all(&stack_dir) {
    return ActionRunResult { ok: false, message: e.to_string() };
  }

  let (compose, web_ports, db_ports, extra_ports) = match quick_stack_compose(&stack_id) {
    Ok(v) => v,
    Err(e) => return ActionRunResult { ok: false, message: e },
  };

  let compose_file = stack_dir.join("docker-compose.yml");
  if let Err(e) = fs::write(&compose_file, compose) {
    return ActionRunResult { ok: false, message: e.to_string() };
  }

  if stack_id == "lamp" {
    let index = r#"<?php
echo "DevEngine LAMP OK\n";
phpinfo();
"#;
    if let Err(e) = write_if_missing(&stack_dir.join("www").join("index.php"), index) {
      return ActionRunResult { ok: false, message: e };
    }
  }

  if stack_id == "lemp" {
    let index = r#"<?php
echo "DevEngine LEMP OK\n";
phpinfo();
"#;
    let nginx_conf = r#"server {
  listen 80;
  server_name _;
  root /var/www/html;
  index index.php index.html;

  location / {
    try_files $uri $uri/ /index.php?$query_string;
  }

  location ~ \.php$ {
    include fastcgi_params;
    fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
    fastcgi_pass php:9000;
  }
}"#;
    if let Err(e) = write_if_missing(&stack_dir.join("www").join("index.php"), index) {
      return ActionRunResult { ok: false, message: e };
    }
    if let Err(e) = write_if_missing(&stack_dir.join("nginx").join("default.conf"), nginx_conf) {
      return ActionRunResult { ok: false, message: e };
    }
  }

  if stack_id == "node_postgres" {
    let server_js = r#"const http = require('http');
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>DevEngine Node Stack</title>
  <style>
    body { font-family: system-ui; max-width: 800px; margin: 50px auto; padding: 20px; }
    h1 { color: #0284c7; }
    .status { background: #f0f9ff; padding: 15px; border-radius: 8px; border-left: 4px solid #0284c7; }
  </style>
</head>
<body>
  <h1>✓ DevEngine Node Stack OK</h1>
  <div class="status">
    <p><strong>Stack:</strong> Node.js + PostgreSQL + Redis</p>
    <p><strong>Node version:</strong> ${process.version}</p>
    <p><strong>Status:</strong> Running</p>
  </div>
</body>
</html>
  `);
});

server.listen(3000, '0.0.0.0', () => {
  console.log('DevEngine Node server running on port 3000');
});"#;
    if let Err(e) = write_if_missing(&stack_dir.join("app").join("server.js"), server_js) {
      return ActionRunResult { ok: false, message: e };
    }
  }

  let project = stack_project_name(&stack_id);
  let args = vec![
    OsString::from("-p"),
    OsString::from(project),
    OsString::from("-f"),
    OsString::from("docker-compose.yml"),
    OsString::from("up"),
    OsString::from("-d"),
  ];
  match run_docker_compose(&stack_dir, args, 10 * 60 * 1000).await {
    Ok((code, text)) if code == 0 => {
      let mut lines = Vec::<String>::new();
      lines.push("Stack démarrée.".to_string());
      if !web_ports.is_empty() {
        lines.push(format!(
          "Web: {}",
          web_ports
            .into_iter()
            .map(|(n, p)| format!("{n} {}", url_for_port(p)))
            .collect::<Vec<_>>()
            .join(" · ")
        ));
      }
      if !db_ports.is_empty() {
        lines.push(format!(
          "DB: {}",
          db_ports
            .into_iter()
            .map(|(n, p)| format!("{n} localhost:{p}"))
            .collect::<Vec<_>>()
            .join(" · ")
        ));
      }
      if !extra_ports.is_empty() {
        lines.push(format!(
          "Extra: {}",
          extra_ports
            .into_iter()
            .map(|(n, p)| format!("{n} {}", url_for_port(p)))
            .collect::<Vec<_>>()
            .join(" · ")
        ));
      }
      ActionRunResult { ok: true, message: lines.join("\n") }
    }
    Ok((_code, text)) => ActionRunResult {
      ok: false,
      message: if text.is_empty() { "Échec docker compose up.".to_string() } else { truncate_text_tail(&text, 6000) },
    },
    Err(e) => ActionRunResult { ok: false, message: e },
  }
}

pub(crate) async fn quick_stack_down(stack_id: String) -> ActionRunResult {
  let base = match stacks_base_dir() {
    Ok(v) => v,
    Err(e) => return ActionRunResult { ok: false, message: e },
  };
  let stack_dir = base.join(&stack_id);
  let compose_file = stack_dir.join("docker-compose.yml");
  if !compose_file.exists() {
    return ActionRunResult { ok: false, message: "Stack non initialisée.".to_string() };
  }

  let project = stack_project_name(&stack_id);
  let args = vec![
    OsString::from("-p"),
    OsString::from(project),
    OsString::from("-f"),
    OsString::from("docker-compose.yml"),
    OsString::from("down"),
  ];
  match run_docker_compose(&stack_dir, args, 10 * 60 * 1000).await {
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

pub(crate) async fn quick_stack_custom_up(config: CustomQuickStackConfig) -> ActionRunResult {
  let base = match stacks_base_dir() {
    Ok(v) => v,
    Err(e) => return ActionRunResult { ok: false, message: e },
  };
  let stack_id = "custom".to_string();
  let stack_dir = base.join(&stack_id);
  if let Err(e) = fs::create_dir_all(&stack_dir) {
    return ActionRunResult { ok: false, message: e.to_string() };
  }

  let (compose, web_ports, db_ports, extra_ports) = match custom_quick_stack_compose(&config) {
    Ok(v) => v,
    Err(e) => return ActionRunResult { ok: false, message: e },
  };

  let compose_file = stack_dir.join("docker-compose.yml");
  if let Err(e) = fs::write(&compose_file, compose) {
    return ActionRunResult { ok: false, message: e.to_string() };
  }

  let index = r#"<?php
echo "DevEngine CUSTOM OK\n";
phpinfo();
"#;
  if let Err(e) = write_if_missing(&stack_dir.join("www").join("index.php"), index) {
    return ActionRunResult { ok: false, message: e };
  }

  if config.web == "nginx" {
    let nginx_conf = r#"server {
  listen 80;
  server_name _;
  root /var/www/html;
  index index.php index.html;

  location / {
    try_files $uri $uri/ /index.php?$query_string;
  }

  location ~ \.php$ {
    include fastcgi_params;
    fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
    fastcgi_pass php:9000;
  }
}"#;
    if let Err(e) = write_if_missing(&stack_dir.join("nginx").join("default.conf"), nginx_conf) {
      return ActionRunResult { ok: false, message: e };
    }
  }

  let project = stack_project_name(&stack_id);
  let args = vec![
    OsString::from("-p"),
    OsString::from(project),
    OsString::from("-f"),
    OsString::from("docker-compose.yml"),
    OsString::from("up"),
    OsString::from("-d"),
  ];
  match run_docker_compose(&stack_dir, args, 10 * 60 * 1000).await {
    Ok((code, text)) if code == 0 => {
      let mut lines = Vec::<String>::new();
      lines.push("Stack démarrée.".to_string());
      if !web_ports.is_empty() {
        lines.push(format!(
          "Web: {}",
          web_ports
            .into_iter()
            .map(|(n, p)| format!("{n} {}", url_for_port(p)))
            .collect::<Vec<_>>()
            .join(" · ")
        ));
      }
      if !db_ports.is_empty() {
        lines.push(format!(
          "DB: {}",
          db_ports
            .into_iter()
            .map(|(n, p)| format!("{n} localhost:{p}"))
            .collect::<Vec<_>>()
            .join(" · ")
        ));
      }
      if !extra_ports.is_empty() {
        lines.push(format!(
          "Extra: {}",
          extra_ports
            .into_iter()
            .map(|(n, p)| format!("{n} {}", url_for_port(p)))
            .collect::<Vec<_>>()
            .join(" · ")
        ));
      }
      ActionRunResult { ok: true, message: lines.join("\n") }
    }
    Ok((_code, text)) => ActionRunResult {
      ok: false,
      message: if text.is_empty() { "Échec docker compose up.".to_string() } else { truncate_text_tail(&text, 6000) },
    },
    Err(e) => ActionRunResult { ok: false, message: e },
  }
}

pub(crate) async fn quick_stack_custom_down() -> ActionRunResult {
  let base = match stacks_base_dir() {
    Ok(v) => v,
    Err(e) => return ActionRunResult { ok: false, message: e },
  };
  let stack_id = "custom".to_string();
  let stack_dir = base.join(&stack_id);
  let compose_file = stack_dir.join("docker-compose.yml");
  if !compose_file.exists() {
    return ActionRunResult { ok: false, message: "Stack non initialisée.".to_string() };
  }

  let project = stack_project_name(&stack_id);
  let args = vec![
    OsString::from("-p"),
    OsString::from(project),
    OsString::from("-f"),
    OsString::from("docker-compose.yml"),
    OsString::from("down"),
  ];
  match run_docker_compose(&stack_dir, args, 10 * 60 * 1000).await {
    Ok((code, text)) if code == 0 => ActionRunResult {
      ok: true,
      message: if text.is_empty() { "Stack arrêtée.".to_string() } else { text },
    },
    Ok((_code, text)) => ActionRunResult {
      ok: false,
      message: if text.is_empty() { "Échec docker compose down.".to_string() } else { truncate_text_tail(&text, 6000) },
    },
    Err(e) => ActionRunResult { ok: false, message: e },
  }
}

fn proxy_stack_dir() -> Result<PathBuf, String> {
  let base = stacks_base_dir()?;
  let dir = base.join("proxy");
  fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  Ok(dir)
}

fn proxy_project_name() -> String {
  stack_project_name("proxy")
}

fn normalize_base_domain(input: &str) -> Result<String, String> {
  let v = input.trim().trim_start_matches('.').to_lowercase();
  if v.is_empty() {
    return Err("Domaine de base vide.".to_string());
  }
  if v.len() > 253 {
    return Err("Domaine trop long.".to_string());
  }
  if !v.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-') {
    return Err("Domaine invalide (caractères autorisés: a-z, 0-9, '.', '-').".to_string());
  }
  if !v.contains('.') {
    return Err("Domaine invalide (ex: devengine.dev).".to_string());
  }
  if v.starts_with('-') || v.ends_with('-') || v.starts_with('.') || v.ends_with('.') || v.contains("..") {
    return Err("Domaine invalide.".to_string());
  }
  Ok(v)
}

pub(crate) async fn proxy_status() -> Result<ProxyStatus, String> {
  let docker = match docker_connect_checked().await {
    Ok(d) => d,
    Err(e) => {
      return Ok(ProxyStatus {
        running: false,
        message: Some(e),
      })
    }
  };

  let mut filters: HashMap<String, Vec<String>> = HashMap::new();
  filters.insert(
    "label".to_string(),
    vec![format!("com.docker.compose.project={}", proxy_project_name())],
  );

  let items = docker
    .list_containers(Some(ListContainersOptions::<String> {
      all: true,
      filters,
      ..Default::default()
    }))
    .await
    .map_err(|e| e.to_string())?;

  let running = !items.is_empty();
  let mut message = String::new();
  for c in items {
    let name = c
      .names
      .as_ref()
      .and_then(|v| v.get(0))
      .map(|s| s.trim_start_matches('/').to_string())
      .unwrap_or_else(|| c.id.unwrap_or_default().chars().take(12).collect());
    let status = c.status.unwrap_or_default();
    if !message.is_empty() {
      message.push('\n');
    }
    message.push_str(&format!("{name}|{status}"));
  }

  Ok(ProxyStatus {
    running,
    message: if message.trim().is_empty() { None } else { Some(message) },
  })
}

pub(crate) async fn proxy_up(base_domain: String, ssl_enabled: bool) -> ActionRunResult {
  let base_domain = match normalize_base_domain(&base_domain) {
    Ok(v) => v,
    Err(e) => return ActionRunResult { ok: false, message: e },
  };

  let stack_dir = match proxy_stack_dir() {
    Ok(v) => v,
    Err(e) => return ActionRunResult { ok: false, message: e },
  };

  if let Err(e) = ensure_docker_network("devengine_proxy").await {
    return ActionRunResult { ok: false, message: e };
  }

  let dynamic_dir = stack_dir.join("dynamic");
  let certs_dir = stack_dir.join("certs");
  if let Err(e) = fs::create_dir_all(&dynamic_dir) {
    return ActionRunResult { ok: false, message: e.to_string() };
  }
  if let Err(e) = fs::create_dir_all(&certs_dir) {
    return ActionRunResult { ok: false, message: e.to_string() };
  }

  let mut dynamic = Vec::<String>::new();
  if ssl_enabled {
    dynamic.push("tls:".to_string());
    dynamic.push("  stores:".to_string());
    dynamic.push("    default:".to_string());
    dynamic.push("      defaultCertificate:".to_string());
    dynamic.push("        certFile: /certs/devengine.pem".to_string());
    dynamic.push("        keyFile: /certs/devengine-key.pem".to_string());
    dynamic.push("  certificates:".to_string());
    dynamic.push("    - certFile: /certs/devengine.pem".to_string());
    dynamic.push("      keyFile: /certs/devengine-key.pem".to_string());
  }

  let dynamic_file = dynamic_dir.join("tls.yml");
  if let Err(e) = fs::write(&dynamic_file, dynamic.join("\n")) {
    return ActionRunResult { ok: false, message: e.to_string() };
  }

  let mut y = Vec::<String>::new();
  let pma_host = format!("pma.{base_domain}");
  let pma_rule = format!("Host(`{pma_host}`)");
  y.push("services:".to_string());
  y.push("  traefik:".to_string());
  y.push("    image: \"traefik:v3.6.8\"".to_string());
  y.push("    command:".to_string());
  y.push("      - \"--providers.docker=true\"".to_string());
  y.push("      - \"--providers.docker.exposedbydefault=false\"".to_string());
  y.push("      - \"--providers.file.directory=/etc/traefik/dynamic\"".to_string());
  y.push("      - \"--entrypoints.web.address=:80\"".to_string());
  y.push("      - \"--entrypoints.websecure.address=:443\"".to_string());
  y.push("      - \"--api.dashboard=true\"".to_string());
  y.push("    ports:".to_string());
  y.push("      - \"80:80\"".to_string());
  y.push("      - \"443:443\"".to_string());
  y.push("      - \"8081:8080\"".to_string());
  y.push("    volumes:".to_string());
  y.push("      - \"/var/run/docker.sock:/var/run/docker.sock\"".to_string());
  y.push("      - \"./dynamic:/etc/traefik/dynamic:ro\"".to_string());
  y.push("      - \"./certs:/certs:ro\"".to_string());
  y.push("    restart: unless-stopped".to_string());
  y.push("    networks:".to_string());
  y.push("      - devengine_proxy".to_string());
  y.push("  phpmyadmin:".to_string());
  y.push("    image: \"phpmyadmin:5.2-apache\"".to_string());
  y.push("    environment:".to_string());
  y.push("      - \"PMA_ARBITRARY=1\"".to_string());
  y.push("    restart: unless-stopped".to_string());
  y.push("    networks:".to_string());
  y.push("      - devengine_proxy".to_string());
  y.push("    labels:".to_string());
  y.push("      - \"traefik.enable=true\"".to_string());
  y.push("      - \"traefik.docker.network=devengine_proxy\"".to_string());
  y.push("      - \"traefik.http.services.devengine_pma.loadbalancer.server.port=80\"".to_string());
  if ssl_enabled {
    y.push("      - \"traefik.http.middlewares.devengine_pma_redirect.redirectscheme.scheme=https\"".to_string());
    y.push(format!("      - \"traefik.http.routers.devengine_pma_http.rule={pma_rule}\""));
    y.push("      - \"traefik.http.routers.devengine_pma_http.entrypoints=web\"".to_string());
    y.push("      - \"traefik.http.routers.devengine_pma_http.middlewares=devengine_pma_redirect\"".to_string());
    y.push(format!("      - \"traefik.http.routers.devengine_pma.rule={pma_rule}\""));
    y.push("      - \"traefik.http.routers.devengine_pma.entrypoints=websecure\"".to_string());
    y.push("      - \"traefik.http.routers.devengine_pma.tls=true\"".to_string());
  } else {
    y.push(format!("      - \"traefik.http.routers.devengine_pma.rule={pma_rule}\""));
    y.push("      - \"traefik.http.routers.devengine_pma.entrypoints=web\"".to_string());
  }
  y.push("networks:".to_string());
  y.push("  devengine_proxy:".to_string());
  y.push("    external: true".to_string());

  let compose_file = stack_dir.join("docker-compose.yml");
  if let Err(e) = fs::write(&compose_file, y.join("\n")) {
    return ActionRunResult { ok: false, message: e.to_string() };
  }

  let project = proxy_project_name();
  let args = vec![
    OsString::from("-p"),
    OsString::from(project),
    OsString::from("-f"),
    OsString::from("docker-compose.yml"),
    OsString::from("up"),
    OsString::from("-d"),
    OsString::from("--force-recreate"),
    OsString::from("--remove-orphans"),
  ];
  match run_docker_compose(&stack_dir, args, 10 * 60 * 1000).await {
    Ok((code, text)) if code == 0 => ActionRunResult {
      ok: true,
      message: if text.is_empty() { "Proxy démarré.".to_string() } else { text },
    },
    Ok((_code, text)) => ActionRunResult {
      ok: false,
      message: if text.is_empty() { "Échec démarrage proxy.".to_string() } else { truncate_text_tail(&text, 6000) },
    },
    Err(e) => ActionRunResult { ok: false, message: e },
  }
}

pub(crate) async fn proxy_down() -> ActionRunResult {
  let stack_dir = match proxy_stack_dir() {
    Ok(v) => v,
    Err(e) => return ActionRunResult { ok: false, message: e },
  };
  let compose_file = stack_dir.join("docker-compose.yml");
  if !compose_file.exists() {
    return ActionRunResult { ok: true, message: "Proxy non initialisé.".to_string() };
  }

  let project = proxy_project_name();
  let args = vec![
    OsString::from("-p"),
    OsString::from(project),
    OsString::from("-f"),
    OsString::from("docker-compose.yml"),
    OsString::from("down"),
  ];
  match run_docker_compose(&stack_dir, args, 10 * 60 * 1000).await {
    Ok((code, text)) if code == 0 => ActionRunResult {
      ok: true,
      message: if text.is_empty() { "Proxy arrêté.".to_string() } else { text },
    },
    Ok((_code, text)) => ActionRunResult {
      ok: false,
      message: if text.is_empty() { "Échec arrêt proxy.".to_string() } else { truncate_text_tail(&text, 6000) },
    },
    Err(e) => ActionRunResult { ok: false, message: e },
  }
}

fn mkcert_embedded_path() -> Option<PathBuf> {
  let mut candidates: Vec<PathBuf> = Vec::new();

  if let Ok(v) = std::env::var("DEVENGINE_MKCERT_PATH") {
    let p = PathBuf::from(v);
    if p.exists() {
      candidates.push(p);
    }
  }

  #[cfg(target_os = "windows")]
  {
    if let Ok(cwd) = std::env::current_dir() {
      candidates.push(cwd.join("bin").join("mkcert.exe"));
      candidates.push(cwd.join("..").join("bin").join("mkcert.exe"));
      candidates.push(cwd.join("..").join("..").join("bin").join("mkcert.exe"));
    }

    if let Ok(exe) = std::env::current_exe() {
      let mut cur = exe.parent().map(PathBuf::from);
      for _ in 0..10 {
        let Some(dir) = cur.clone() else { break };
        candidates.push(dir.join("mkcert.exe"));
        candidates.push(dir.join("bin").join("mkcert.exe"));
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

fn mkcert_cmd() -> Command {
  if let Some(p) = mkcert_embedded_path() {
    return Command::new(p);
  }
  Command::new("mkcert")
}

async fn mkcert_version() -> Result<String, String> {
  let mut cmd = mkcert_cmd();
  cmd.arg("-version");
  let (code, text) = run_with_timeout(cmd, 2500).await?;
  if code == 0 && !text.trim().is_empty() {
    return Ok(text);
  }
  Err(if text.trim().is_empty() { "mkcert introuvable.".to_string() } else { text })
}

async fn mkcert_caroot() -> Result<String, String> {
  let mut cmd = mkcert_cmd();
  cmd.arg("-CAROOT");
  let (code, text) = run_with_timeout(cmd, 2500).await?;
  if code == 0 && !text.trim().is_empty() {
    return Ok(text.trim().to_string());
  }
  Err(if text.trim().is_empty() { "mkcert -CAROOT a échoué.".to_string() } else { text })
}

pub(crate) async fn ssl_mkcert_diagnose() -> Result<MkcertDiagnostics, String> {
  let embedded = mkcert_embedded_path();
  let version = match mkcert_version().await {
    Ok(v) => Some(v),
    Err(_) => None,
  };
  let caroot = match mkcert_caroot().await {
    Ok(v) => Some(v),
    Err(_) => None,
  };
  let stack_dir = proxy_stack_dir().ok();
  let cert_path = stack_dir.as_ref().map(|d| d.join("certs").join("devengine.pem"));
  let key_path = stack_dir.as_ref().map(|d| d.join("certs").join("devengine-key.pem"));
  let cert_ready = cert_path.as_ref().is_some_and(|p| p.exists()) && key_path.as_ref().is_some_and(|p| p.exists());

  Ok(MkcertDiagnostics {
    mkcert_ok: version.is_some(),
    mkcert_version: version,
    caroot,
    cert_ready,
    cert_path: cert_path.and_then(|p| p.to_str().map(|s| s.to_string())),
    key_path: key_path.and_then(|p| p.to_str().map(|s| s.to_string())),
    message: embedded.and_then(|p| p.to_str().map(|s| format!("mkcert embarqué: {s}"))),
  })
}

pub(crate) async fn ssl_mkcert_open_install() -> Result<(), String> {
  if let Some(p) = mkcert_embedded_path() {
    #[cfg(target_os = "windows")]
    {
      let mut cmd = Command::new("explorer");
      cmd.args(["/select,", p.to_string_lossy().as_ref()]);
      let _ = cmd.spawn().map_err(|e| e.to_string())?;
      return Ok(());
    }
    #[cfg(not(target_os = "windows"))]
    {
      let _ = p;
    }
  }
  open_url("https://github.com/FiloSottile/mkcert").await
}

pub(crate) async fn ssl_mkcert_setup(base_domain: String) -> ActionRunResult {
  let base_domain = match normalize_base_domain(&base_domain) {
    Ok(v) => v,
    Err(e) => return ActionRunResult { ok: false, message: e },
  };

  let stack_dir = match proxy_stack_dir() {
    Ok(v) => v,
    Err(e) => return ActionRunResult { ok: false, message: e },
  };
  let certs_dir = stack_dir.join("certs");
  if let Err(e) = fs::create_dir_all(&certs_dir) {
    return ActionRunResult { ok: false, message: e.to_string() };
  }

  let mut install = mkcert_cmd();
  install.arg("-install");
  match run_with_timeout(install, 60_000).await {
    Ok((code, text)) if code == 0 => {
      let cert_file = certs_dir.join("devengine.pem");
      let key_file = certs_dir.join("devengine-key.pem");
      let wildcard = format!("*.{base_domain}");
      let mut gen = mkcert_cmd();
      gen.args([
        "-cert-file",
        cert_file.to_string_lossy().as_ref(),
        "-key-file",
        key_file.to_string_lossy().as_ref(),
        &base_domain,
        &wildcard,
      ]);
      match run_with_timeout(gen, 60_000).await {
        Ok((code, gen_text)) if code == 0 => ActionRunResult {
          ok: true,
          message: if gen_text.is_empty() { "Certificats générés.".to_string() } else { gen_text },
        },
        Ok((_code, gen_text)) => ActionRunResult {
          ok: false,
          message: if gen_text.is_empty() { "Échec génération certificats.".to_string() } else { truncate_text_tail(&gen_text, 6000) },
        },
        Err(e) => ActionRunResult { ok: false, message: e },
      }
    }
    Ok((_code, text)) => ActionRunResult {
      ok: false,
      message: if text.is_empty() { "Échec mkcert -install.".to_string() } else { truncate_text_tail(&text, 6000) },
    },
    Err(e) => ActionRunResult { ok: false, message: e },
  }
}

fn is_valid_host_label(s: &str) -> bool {
  !s.is_empty() && s.len() <= 63 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

fn is_valid_hostname(host: &str) -> bool {
  let h = host.trim().trim_end_matches('.').to_lowercase();
  if h.is_empty() || h.len() > 253 {
    return false;
  }
  if h.contains("..") {
    return false;
  }
  let parts = h.split('.').collect::<Vec<_>>();
  if parts.len() < 2 {
    return false;
  }
  parts.iter().all(|p| is_valid_host_label(p) && !p.starts_with('-') && !p.ends_with('-'))
}

fn hosts_file_path() -> Result<PathBuf, String> {
  #[cfg(target_os = "windows")]
  {
    let system_root =
      std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".to_string());
    return Ok(PathBuf::from(system_root).join("System32").join("drivers").join("etc").join("hosts"));
  }

  #[cfg(not(target_os = "windows"))]
  {
    Ok(PathBuf::from("/etc/hosts"))
  }
}

pub(crate) fn hosts_apply(entries: Vec<HostsEntry>) -> HostsApplyResult {
  let path = match hosts_file_path() {
    Ok(v) => v,
    Err(e) => {
      return HostsApplyResult {
        ok: false,
        requires_admin: false,
        message: e,
      }
    }
  };

  let mut filtered = Vec::<HostsEntry>::new();
  for e in entries {
    let ip = e.ip.trim().to_string();
    let host = e.host.trim().trim_end_matches('.').to_lowercase();
    if ip.is_empty() || host.is_empty() {
      continue;
    }
    if !(ip == "127.0.0.1" || ip == "::1") {
      continue;
    }
    if !is_valid_hostname(&host) {
      continue;
    }
    filtered.push(HostsEntry { ip, host });
  }

  filtered.sort_by(|a, b| a.host.cmp(&b.host));
  filtered.dedup_by(|a, b| a.ip == b.ip && a.host == b.host);

  let original = fs::read_to_string(&path).unwrap_or_default();
  let mut out_lines = Vec::<String>::new();
  let mut in_block = false;
  for line in original.lines() {
    let t = line.trim_end();
    if t.trim() == "# DevEngine BEGIN" {
      in_block = true;
      continue;
    }
    if t.trim() == "# DevEngine END" {
      in_block = false;
      continue;
    }
    if in_block {
      continue;
    }
    out_lines.push(t.to_string());
  }

  if !out_lines.is_empty() && !out_lines.last().unwrap_or(&"".to_string()).is_empty() {
    out_lines.push("".to_string());
  }
  out_lines.push("# DevEngine BEGIN".to_string());
  if filtered.is_empty() {
    out_lines.push("# (aucune entrée gérée)".to_string());
  } else {
    for e in filtered {
      out_lines.push(format!("{} {}", e.ip, e.host));
    }
  }
  out_lines.push("# DevEngine END".to_string());
  out_lines.push("".to_string());

  let updated = out_lines.join("\n");
  match fs::write(&path, updated) {
    Ok(_) => HostsApplyResult {
      ok: true,
      requires_admin: false,
      message: format!("hosts mis à jour: {}", path.to_string_lossy()),
    },
    Err(err) => {
      let requires_admin = err.kind() == std::io::ErrorKind::PermissionDenied;
      HostsApplyResult {
        ok: false,
        requires_admin,
        message: err.to_string(),
      }
    }
  }
}
