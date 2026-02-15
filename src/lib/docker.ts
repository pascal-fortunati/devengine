type DockerPingOk = { type: "ok"; version?: string | null };
type DockerPingUnavailable = { type: "unavailable"; message: string; hint?: string | null };
export type DockerPingResponse = DockerPingOk | DockerPingUnavailable;

export type DockerAction = { id: string; title: string; description: string; requires_admin: boolean };
export type DockerDiagnostics = {
  engine_ok: boolean;
  engine_message?: string | null;
  engine_hint?: string | null;
  docker_cli_ok: boolean;
  docker_cli_version?: string | null;
  docker_cli_error?: string | null;
  wsl_installed: boolean;
  wsl_ubuntu_installed: boolean;
  actions: DockerAction[];
};

export type DockerContainerPort = {
  ip?: string | null;
  private_port?: number | null;
  public_port?: number | null;
  type?: string | null;
};

export type DockerContainerItem = {
  id: string;
  name: string;
  image: string;
  state?: string | null;
  status?: string | null;
  ports: DockerContainerPort[];
  labels: Record<string, string>;
};

export type DockerContainerStat = {
  id: string;
  cpu_percent: number;
  mem_usage: number;
  mem_limit: number;
};

export type DockerImageItem = {
  id: string;
  repo_tags: string[];
  size?: number | null;
  created?: number | null;
};

export type ProxyStatus = {
  running: boolean;
  message?: string | null;
};

export type MkcertDiagnostics = {
  mkcert_ok: boolean;
  mkcert_version?: string | null;
  caroot?: string | null;
  cert_ready: boolean;
  cert_path?: string | null;
  key_path?: string | null;
  message?: string | null;
};

export type HostsEntry = { ip: "127.0.0.1" | "::1"; host: string };
export type HostsApplyResult = { ok: boolean; requires_admin: boolean; message: string };
export type ActionRunResult = { ok: boolean; message: string };

export function isTauriRuntime() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function assertTauri() {
  if (!isTauriRuntime()) throw new Error("DevEngine tourne en mode navigateur (Tauri non lancé).");
}

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  assertTauri();
  const { invoke } = await import("@tauri-apps/api/core");
  return (await invoke(command, args)) as T;
}

export function dockerPing(force?: boolean) {
  return invoke<DockerPingResponse>("docker_ping", force ? { force: true } : undefined);
}

export function dockerDiagnose(force?: boolean) {
  return invoke<DockerDiagnostics>("docker_diagnose", force ? { force: true } : undefined);
}

export function dockerActionRun(actionId: string) {
  return invoke<{ ok: boolean; message: string }>("docker_action_run", { actionId });
}

export function dockerListContainers() {
  return invoke<DockerContainerItem[]>("docker_list_containers");
}

export function dockerListImages() {
  return invoke<DockerImageItem[]>("docker_list_images");
}

export function dockerContainerAction(id: string, action: "start" | "stop" | "restart") {
  return invoke<void>("docker_container_action", { id, action });
}

export function dockerContainerDelete(id: string, cleanupProjectFiles = true) {
  return invoke<ActionRunResult>("docker_container_delete", { id, cleanupProjectFiles });
}

export function dockerContainerLogs(id: string, tail = 200) {
  return invoke<string>("docker_container_logs", { id, tail });
}

export function dockerContainerLogsSince(id: string, since: number) {
  return invoke<string>("docker_container_logs_since", { id, since });
}

export function dockerContainerStats(ids: string[]) {
  return invoke<DockerContainerStat[]>("docker_container_stats", { ids });
}

export function quickStackUp(stackId: "lamp" | "lemp" | "node_postgres") {
  return invoke<{ ok: boolean; message: string }>("quick_stack_up", { stackId });
}

export function quickStackDown(stackId: "lamp" | "lemp" | "node_postgres") {
  return invoke<{ ok: boolean; message: string }>("quick_stack_down", { stackId });
}

export type CustomQuickStackConfig = {
  web: "nginx" | "apache";
  php_version?: string | null;
  db: "mysql" | "mariadb" | "postgres" | "none";
  include_redis: boolean;
  include_mailpit: boolean;
  use_standard_ports: boolean;
};

export function quickStackCustomUp(config: CustomQuickStackConfig) {
  return invoke<{ ok: boolean; message: string }>("quick_stack_custom_up", { config });
}

export function quickStackCustomDown() {
  return invoke<{ ok: boolean; message: string }>("quick_stack_custom_down");
}

export function proxyStatus() {
  return invoke<ProxyStatus>("proxy_status");
}

export function proxyUp(baseDomain: string, sslEnabled: boolean) {
  return invoke<{ ok: boolean; message: string }>("proxy_up", { baseDomain, sslEnabled });
}

export function proxyDown() {
  return invoke<{ ok: boolean; message: string }>("proxy_down");
}

export function sslMkcertDiagnose() {
  return invoke<MkcertDiagnostics>("ssl_mkcert_diagnose");
}

export function sslMkcertOpenInstall() {
  return invoke<void>("ssl_mkcert_open_install");
}

export function sslMkcertSetup(baseDomain: string) {
  return invoke<{ ok: boolean; message: string }>("ssl_mkcert_setup", { baseDomain });
}

export function hostsApply(entries: HostsEntry[]) {
  return invoke<HostsApplyResult>("hosts_apply", { entries });
}

export function openExternalUrl(url: string) {
  return invoke<void>("open_external_url", { url });
}
