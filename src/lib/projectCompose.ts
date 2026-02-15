import type { ProjectItem } from "./projects";

export type StackPreset = "lamp" | "lemp" | "node_postgres";

export type ProjectComposeConfig = {
  stackPreset: StackPreset;
  phpVersion: "7.4" | "8.0" | "8.1" | "8.2" | "8.3";
  nodeVersion: "18" | "20" | "22";
  includeMysql: boolean;
  includeMariaDb: boolean;
  includePostgres: boolean;
  includeRedis: boolean;
  includeMailpit: boolean;
  webPort: number;
  dbPort: number;
  phpmyadminPort: number;
  mailpitHttpPort: number;
  mailpitSmtpPort: number;
  redisPort: number;
};

export type ComposeBundle = { content: string; files: { relative_path: string; content: string }[] };

export type ProxyComposeOptions = {
  enabled: boolean;
  baseDomain: string;
  sslEnabled: boolean;
  exposeDbPorts: boolean;
};

function hashString(input: string) {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function suggestedPort(key: string, min: number, max: number) {
  const span = Math.max(1, max - min + 1);
  return min + (hashString(key) % span);
}

function yamlQuote(v: string) {
  if (/^[a-zA-Z0-9._/-]+$/.test(v)) return v;
  return JSON.stringify(v);
}

function nginxDefaultConf(docRoot: string) {
  return `server {
  listen 80;
  server_name _;
  root ${docRoot};
  index index.php index.html;

  location / {
    try_files $uri $uri/ /index.php?$query_string;
  }

  location ~ \\\\.php$ {
    include /etc/nginx/fastcgi_params;
    fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
    fastcgi_pass php:9000;
  }
}
`;
}

function slugifyForHost(input: string) {
  const s = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return s || "project";
}

function normalizeBaseDomain(input: string) {
  return input.trim().replace(/^\.+/, "").replace(/\.+$/, "").toLowerCase();
}

function traefikLabels(opts: { host: string; routerId: string; port: number; sslEnabled: boolean }) {
  const id = opts.routerId;
  const host = opts.host.trim().replace(/`/g, "");
  const hostRule = `Host(\`${host}\`)`;
  const labels: string[] = [];
  labels.push(`traefik.enable=true`);
  labels.push(`traefik.docker.network=devengine_proxy`);
  labels.push(`traefik.http.services.${id}.loadbalancer.server.port=${opts.port}`);
  if (opts.sslEnabled) {
    labels.push(`traefik.http.middlewares.${id}_redirect.redirectscheme.scheme=https`);
    labels.push(`traefik.http.routers.${id}_http.rule=${hostRule}`);
    labels.push(`traefik.http.routers.${id}_http.entrypoints=web`);
    labels.push(`traefik.http.routers.${id}_http.middlewares=${id}_redirect`);
    labels.push(`traefik.http.routers.${id}.rule=${hostRule}`);
    labels.push(`traefik.http.routers.${id}.entrypoints=websecure`);
    labels.push(`traefik.http.routers.${id}.tls=true`);
  } else {
    labels.push(`traefik.http.routers.${id}.rule=${hostRule}`);
    labels.push(`traefik.http.routers.${id}.entrypoints=web`);
  }
  return labels;
}

export function composeForProject(p: ProjectItem, cfg: ProjectComposeConfig, proxy?: ProxyComposeOptions): ComposeBundle {
  const docRoot = p.kind === "laravel" || p.kind === "symfony" ? "/var/www/html/public" : "/var/www/html";
  const includeMariaDb = cfg.includeMariaDb;
  const includeMysql = cfg.includeMysql && !includeMariaDb;
  const proxyEnabled = proxy?.enabled ?? false;
  const baseDomain = normalizeBaseDomain(proxy?.baseDomain ?? "");
  const projectSlug = slugifyForHost(p.name || p.path);
  const projectHost = proxyEnabled && baseDomain ? `${projectSlug}.${baseDomain}` : "";

  const compose: string[] = [];
  const files: { relative_path: string; content: string }[] = [];
  compose.push('version: "3.9"');
  compose.push("services:");

  if (cfg.stackPreset === "lamp") {
    compose.push("  web:");
    compose.push(`    image: ${yamlQuote(`php:${cfg.phpVersion}-apache`)}`);
    compose.push("    restart: unless-stopped");
    compose.push("    working_dir: /var/www/html");
    if (!proxyEnabled) {
      compose.push("    ports:");
      compose.push(`      - ${yamlQuote(`${cfg.webPort}:80`)}`);
    }
    compose.push("    volumes:");
    compose.push("      - type: bind");
    compose.push("        source: .");
    compose.push("        target: /var/www/html");
    compose.push("    environment:");
    compose.push(`      - ${yamlQuote(`DEVENGINE_DOCROOT=${docRoot}`)}`);
    compose.push("    command:");
    compose.push(`      - ${yamlQuote("bash")}`);
    compose.push(`      - ${yamlQuote("-lc")}`);
    compose.push(
      `      - ${yamlQuote(
        `a2enmod rewrite >/dev/null 2>&1 || true; sed -ri -e "s!/var/www/html!${docRoot}!g" /etc/apache2/sites-available/000-default.conf /etc/apache2/sites-enabled/000-default.conf /etc/apache2/apache2.conf /etc/apache2/conf-available/*.conf 2>/dev/null || true; apache2-foreground`,
      )}`,
    );
    if (proxyEnabled && projectHost) {
      compose.push("    networks:");
      compose.push(`      - ${yamlQuote("default")}`);
      compose.push(`      - ${yamlQuote("devengine_proxy")}`);
      compose.push("    labels:");
      for (const l of traefikLabels({
        host: projectHost,
        routerId: `devengine_${projectSlug}_web`,
        port: 80,
        sslEnabled: proxy?.sslEnabled ?? true,
      })) {
        compose.push(`      - ${yamlQuote(l)}`);
      }
    }
  }

  if (cfg.stackPreset === "lemp") {
    files.push({
      relative_path: "stack/nginx/default.conf",
      content: nginxDefaultConf(docRoot),
    });
    compose.push("  nginx:");
    compose.push(`    image: ${yamlQuote("nginx:alpine")}`);
    compose.push("    restart: unless-stopped");
    if (!proxyEnabled) {
      compose.push("    ports:");
      compose.push(`      - ${yamlQuote(`${cfg.webPort}:80`)}`);
    }
    compose.push("    depends_on:");
    compose.push("      - php");
    compose.push("    volumes:");
    compose.push("      - type: bind");
    compose.push("        source: .");
    compose.push("        target: /var/www/html");
    compose.push("      - type: bind");
    compose.push("        source: ./stack/nginx/default.conf");
    compose.push("        target: /etc/nginx/conf.d/default.conf");
    compose.push("        read_only: true");
    if (proxyEnabled && projectHost) {
      compose.push("    networks:");
      compose.push(`      - ${yamlQuote("default")}`);
      compose.push(`      - ${yamlQuote("devengine_proxy")}`);
      compose.push("    labels:");
      for (const l of traefikLabels({
        host: projectHost,
        routerId: `devengine_${projectSlug}_web`,
        port: 80,
        sslEnabled: proxy?.sslEnabled ?? true,
      })) {
        compose.push(`      - ${yamlQuote(l)}`);
      }
    }
    compose.push("  php:");
    compose.push(`    image: ${yamlQuote(`php:${cfg.phpVersion}-fpm-alpine`)}`);
    compose.push("    restart: unless-stopped");
    compose.push("    working_dir: /var/www/html");
    compose.push("    volumes:");
    compose.push("      - type: bind");
    compose.push("        source: .");
    compose.push("        target: /var/www/html");
  }

  if (cfg.stackPreset === "node_postgres") {
    compose.push("  node:");
    compose.push(`    image: ${yamlQuote(`node:${cfg.nodeVersion}-alpine`)}`);
    compose.push("    restart: unless-stopped");
    compose.push("    working_dir: /app");
    compose.push("    volumes:");
    compose.push("      - type: bind");
    compose.push("        source: .");
    compose.push("        target: /app");
    if (!proxyEnabled) {
      compose.push("    ports:");
      compose.push(`      - ${yamlQuote(`${cfg.webPort}:5173`)}`);
    }
    compose.push("    environment:");
    compose.push("      - NODE_ENV=development");
    compose.push("    command:");
    compose.push(`      - ${yamlQuote("sh")}`);
    compose.push(`      - ${yamlQuote("-lc")}`);
    compose.push(
      `      - ${yamlQuote(
        "if [ -f bun.lockb ] || [ -f bun.lock ]; then echo \"Bun détecté\"; fi; if [ -f package.json ]; then npm install --silent && npm run dev -- --host 0.0.0.0 --port 5173; else echo \"package.json manquant\"; sleep 3600; fi",
      )}`,
    );
    if (proxyEnabled && projectHost) {
      compose.push("    networks:");
      compose.push(`      - ${yamlQuote("default")}`);
      compose.push(`      - ${yamlQuote("devengine_proxy")}`);
      compose.push("    labels:");
      for (const l of traefikLabels({
        host: projectHost,
        routerId: `devengine_${projectSlug}_web`,
        port: 5173,
        sslEnabled: proxy?.sslEnabled ?? true,
      })) {
        compose.push(`      - ${yamlQuote(l)}`);
      }
    }
  }

  if (includeMysql) {
    compose.push("  db:");
    compose.push(`    image: ${yamlQuote("mysql:8.0")}`);
    compose.push("    restart: unless-stopped");
    if (proxy?.exposeDbPorts ?? true) {
      compose.push("    ports:");
      compose.push(`      - ${yamlQuote(`${cfg.dbPort}:3306`)}`);
    }
    compose.push("    environment:");
    compose.push(`      - ${yamlQuote("MYSQL_ROOT_PASSWORD=devengine")}`);
    compose.push(`      - ${yamlQuote("MYSQL_DATABASE=app")}`);
    compose.push("    volumes:");
    compose.push("      - mysql_data:/var/lib/mysql");
    if (proxyEnabled) {
      compose.push("    networks:");
      compose.push("      default: {}");
      compose.push("      devengine_proxy:");
      compose.push("        aliases:");
      compose.push(`          - ${yamlQuote(`devengine_${projectSlug}_db`)}`);
    }
  }

  if (includeMariaDb) {
    compose.push("  db:");
    compose.push(`    image: ${yamlQuote("mariadb:11.4")}`);
    compose.push("    restart: unless-stopped");
    if (proxy?.exposeDbPorts ?? true) {
      compose.push("    ports:");
      compose.push(`      - ${yamlQuote(`${cfg.dbPort}:3306`)}`);
    }
    compose.push("    environment:");
    compose.push(`      - ${yamlQuote("MARIADB_ROOT_PASSWORD=devengine")}`);
    compose.push(`      - ${yamlQuote("MARIADB_DATABASE=app")}`);
    compose.push("    volumes:");
    compose.push("      - mariadb_data:/var/lib/mysql");
    if (proxyEnabled) {
      compose.push("    networks:");
      compose.push("      default: {}");
      compose.push("      devengine_proxy:");
      compose.push("        aliases:");
      compose.push(`          - ${yamlQuote(`devengine_${projectSlug}_db`)}`);
    }
  }

  if ((includeMysql || includeMariaDb) && !proxyEnabled) {
    compose.push("  phpmyadmin:");
    compose.push(`    image: ${yamlQuote("phpmyadmin:5.2-apache")}`);
    compose.push("    restart: unless-stopped");
    compose.push("    depends_on:");
    compose.push("      - db");
    compose.push("    ports:");
    compose.push(`      - ${yamlQuote(`${cfg.phpmyadminPort}:80`)}`);
    compose.push("    environment:");
    compose.push(`      - ${yamlQuote("PMA_HOST=db")}`);
  }

  if (cfg.includePostgres) {
    compose.push("  pg:");
    compose.push(`    image: ${yamlQuote("postgres:16-alpine")}`);
    compose.push("    restart: unless-stopped");
    if (proxy?.exposeDbPorts ?? true) {
      compose.push("    ports:");
      compose.push(`      - ${yamlQuote(`${cfg.dbPort}:5432`)}`);
    }
    compose.push("    environment:");
    compose.push(`      - ${yamlQuote("POSTGRES_PASSWORD=devengine")}`);
    compose.push(`      - ${yamlQuote("POSTGRES_DB=app")}`);
    compose.push("    volumes:");
    compose.push("      - pg_data:/var/lib/postgresql/data");
  }

  if (cfg.includeRedis) {
    compose.push("  redis:");
    compose.push(`    image: ${yamlQuote("redis:7-alpine")}`);
    compose.push("    restart: unless-stopped");
    if (proxy?.exposeDbPorts ?? true) {
      compose.push("    ports:");
      compose.push(`      - ${yamlQuote(`${cfg.redisPort}:6379`)}`);
    }
  }

  if (cfg.includeMailpit) {
    compose.push("  mailpit:");
    compose.push(`    image: ${yamlQuote("axllent/mailpit:latest")}`);
    compose.push("    restart: unless-stopped");
    if (!proxyEnabled) {
      compose.push("    ports:");
      compose.push(`      - ${yamlQuote(`${cfg.mailpitHttpPort}:8025`)}`);
      compose.push(`      - ${yamlQuote(`${cfg.mailpitSmtpPort}:1025`)}`);
    } else {
      if (proxy?.exposeDbPorts ?? true) {
        compose.push("    ports:");
        compose.push(`      - ${yamlQuote(`${cfg.mailpitSmtpPort}:1025`)}`);
      }
    }
    if (proxyEnabled && projectHost) {
      compose.push("    networks:");
      compose.push(`      - ${yamlQuote("default")}`);
      compose.push(`      - ${yamlQuote("devengine_proxy")}`);
      compose.push("    labels:");
      for (const l of traefikLabels({
        host: `mail.${projectHost}`,
        routerId: `devengine_${projectSlug}_mail`,
        port: 8025,
        sslEnabled: proxy?.sslEnabled ?? true,
      })) {
        compose.push(`      - ${yamlQuote(l)}`);
      }
    }
  }

  if (includeMysql || includeMariaDb || cfg.includePostgres) {
    compose.push("volumes:");
    if (includeMysql) compose.push("  mysql_data:");
    if (includeMariaDb) compose.push("  mariadb_data:");
    if (cfg.includePostgres) compose.push("  pg_data:");
  }

  if (proxyEnabled) {
    compose.push("networks:");
    compose.push("  devengine_proxy:");
    compose.push("    external: true");
  }

  compose.push("");
  return { content: compose.join("\n"), files };
}

function urlForPort(port: number) {
  return port === 80 ? "http://localhost" : `http://localhost:${port}`;
}

export function stackStartedToastSummary(cfg: ProjectComposeConfig) {
  const includeMariaDb = cfg.includeMariaDb;
  const includeMysql = cfg.includeMysql && !includeMariaDb;
  const lines: string[] = [];
  if (cfg.stackPreset === "node_postgres") {
    lines.push(`Web: ${urlForPort(cfg.webPort)} (Vite)`);
  } else {
    lines.push(`Web: ${urlForPort(cfg.webPort)}`);
  }
  if (includeMysql) lines.push(`MySQL: localhost:${cfg.dbPort}`);
  if (includeMariaDb) lines.push(`MariaDB: localhost:${cfg.dbPort}`);
  if (includeMysql || includeMariaDb) lines.push(`phpMyAdmin: ${urlForPort(cfg.phpmyadminPort)}`);
  if (cfg.includePostgres) lines.push(`PostgreSQL: localhost:${cfg.dbPort}`);
  if (cfg.includeRedis) lines.push(`Redis: localhost:${cfg.redisPort}`);
  if (cfg.includeMailpit) lines.push(`Mailpit: ${urlForPort(cfg.mailpitHttpPort)}`);
  return lines.join("\n");
}