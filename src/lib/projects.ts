export type ProjectKind = "laravel" | "symfony" | "wordpress" | "nextjs" | "vite" | "react" | "node" | "php" | "unknown";

export type ProjectItem = {
  name: string;
  path: string;
  kind: string;
  has_compose: boolean;
};

type ProjectWriteFileInput = { relative_path: string; content: string };

function assertTauri() {
  const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  if (!isTauri) throw new Error("DevEngine tourne en mode navigateur (Tauri non lancé).");
}

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  assertTauri();
  const { invoke } = await import("@tauri-apps/api/core");
  return (await invoke(command, args)) as T;
}

export function projectsScan(rootPath: string) {
  return invoke<ProjectItem[]>("projects_scan", { rootPath });
}

export function projectCreateDir(rootPath: string, name: string) {
  return invoke<ProjectItem>("project_create_dir", { rootPath, name });
}

export function projectWriteCompose(rootPath: string, projectPath: string, content: string) {
  return invoke<void>("project_write_compose", { rootPath, projectPath, content });
}

export function projectWriteFiles(rootPath: string, projectPath: string, files: ProjectWriteFileInput[]) {
  return invoke<void>("project_write_files", { rootPath, projectPath, files });
}

export function projectReadTextFile(rootPath: string, projectPath: string, relativePath: string, maxBytes?: number) {
  return invoke<string>("project_read_text_file", {
    rootPath,
    projectPath,
    relativePath,
    maxBytes,
  });
}

export function projectDiskUsage(rootPath: string, projectPath: string) {
  return invoke<number>("project_disk_usage", { rootPath, projectPath });
}

export function projectComposeUp(rootPath: string, projectPath: string) {
  return invoke<{ ok: boolean; message: string }>("project_compose_up", { rootPath, projectPath });
}

export function projectComposeDown(rootPath: string, projectPath: string) {
  return invoke<{ ok: boolean; message: string }>("project_compose_down", { rootPath, projectPath });
}
