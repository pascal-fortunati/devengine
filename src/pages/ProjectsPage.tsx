import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Combobox } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ComposeViewDialog } from "@/components/projects/ComposeViewDialog";
import { LogsDialog } from "@/components/projects/LogsDialog";
import {
  dockerContainerLogs,
  dockerContainerLogsSince,
  dockerContainerStats,
  dockerListContainers,
  hostsApply,
  openExternalUrl,
  proxyStatus,
  sslMkcertDiagnose,
  type HostsEntry,
} from "@/lib/docker";
import {
  projectComposeDown,
  projectComposeUp,
  projectDiskUsage,
  projectReadTextFile,
  projectWriteFiles,
  projectsScan,
  type ProjectItem,
} from "@/lib/projects";
import { composeForProject, suggestedPort, type ProjectComposeConfig, type StackPreset } from "@/lib/projectCompose";
import { useAppStore } from "@/stores/appStore";
import { useProjectsStore } from "@/stores/projectsStore";
import { useToastStore } from "@/stores/toastStore";
import { open } from "@tauri-apps/plugin-dialog";
import { Activity, AlertCircle, ExternalLink, FileText, FolderOpen, Loader2, Play, RotateCcw, Settings2, Square } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef } from "react";

function basename(p: string) {
  const normalized = p.replace(/\\/g, "/").replace(/\/+$/g, "");
  const i = normalized.lastIndexOf("/");
  return i >= 0 ? normalized.slice(i + 1) : normalized;
}

function displayPath(p: string) {
  if (!p) return p;
  if (p.startsWith("\\\\?\\UNC\\")) return "\\\\" + p.slice("\\\\?\\UNC\\".length);
  if (p.startsWith("\\\\?\\")) return p.slice("\\\\?\\".length);
  return p;
}

function normalizeBaseDomain(v: string) {
  return v.trim().replace(/^\.+/, "").replace(/\.+$/, "").toLowerCase();
}

function slugifyForHost(input: string) {
  const s = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return s || "project";
}

function loadManagedHostsEntries(): HostsEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem("devengine.hosts_entries");
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: HostsEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const ip = rec["ip"];
      const host = rec["host"];
      if ((ip === "127.0.0.1" || ip === "::1") && typeof host === "string" && host.trim()) {
        out.push({ ip, host: host.trim().replace(/\.$/, "").toLowerCase() } as HostsEntry);
      }
    }
    return out;
  } catch {
    return [];
  }
}

function saveManagedHostsEntries(entries: HostsEntry[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem("devengine.hosts_entries", JSON.stringify(entries));
}

function composeProjectNameCandidates(projectPath: string) {
  const base = basename(projectPath);
  const lower = base.toLowerCase();
  const normalized = lower.replace(/[^a-z0-9_-]+/g, "");
  const dash = lower.replace(/[^a-z0-9]+/g, "");
  const out = new Set<string>();
  if (base) out.add(base);
  if (lower) out.add(lower);
  if (normalized) out.add(normalized);
  if (dash) out.add(dash);
  return Array.from(out);
}

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let u = 0;
  let v = bytes;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u += 1;
  }
  const digits = u === 0 ? 0 : v < 10 ? 2 : v < 100 ? 1 : 0;
  return `${v.toFixed(digits)} ${units[u]}`;
}

function kindLabel(kind: string) {
  const labels: Record<string, string> = {
    laravel: "Laravel",
    symfony: "Symfony",
    wordpress: "WordPress",
    nextjs: "Next.js",
    vite: "Vite",
    react: "React",
    node: "Node",
    php: "PHP",
    unknown: "Non détecté",
  };
  return labels[kind] || kind || "Unknown";
}

function defaultConfig(p: ProjectItem): ProjectComposeConfig {
  const key = p.path;
  const phpLike = ["laravel", "symfony", "wordpress", "php"].includes(p.kind);
  const nodeLike = ["nextjs", "vite", "react", "node"].includes(p.kind);

  const preset: StackPreset = phpLike ? "lemp" : nodeLike ? "node_postgres" : "lamp";
  return {
    stackPreset: preset,
    phpVersion: "8.3",
    nodeVersion: "20",
    includeMysql: false,
    includeMariaDb: phpLike,
    includePostgres: nodeLike,
    includeRedis: p.kind === "laravel" || p.kind === "symfony",
    includeMailpit: p.kind === "laravel" || p.kind === "symfony",
    webPort: suggestedPort(key, 8000, 8999),
    dbPort: suggestedPort(key + ":db", 33060, 33999),
    phpmyadminPort: suggestedPort(key + ":phpmyadmin", 8080, 8999),
    redisPort: suggestedPort(key + ":redis", 63790, 63999),
    mailpitHttpPort: suggestedPort(key + ":mailpit:http", 8025, 8999),
    mailpitSmtpPort: suggestedPort(key + ":mailpit:smtp", 1025, 1999),
  };
}

function guessPresetFromComposeText(text: string): StackPreset | null {
  const t = text.toLowerCase();
  if (t.includes("\n  nginx:") && t.includes("\n  php:")) return "lemp";
  if (t.includes("apache") || t.includes("\n  web:") || t.includes("php:8") || t.includes("php:7")) return "lamp";
  if (t.includes("\n  node:") || t.includes("5173")) return "node_postgres";
  return null;
}

export function ProjectsPage() {
  const pushToast = useToastStore((s) => s.pushToast);
  const settings = useAppStore((s) => s.settings);

  const rootPath = useProjectsStore((s) => s.rootPath);
  const setRootPath = useProjectsStore((s) => s.setRootPath);

  const scanLoading = useProjectsStore((s) => s.scanLoading);
  const scanError = useProjectsStore((s) => s.scanError);
  const setScanLoading = useProjectsStore((s) => s.setScanLoading);
  const setScanError = useProjectsStore((s) => s.setScanError);

  const projects = useProjectsStore((s) => s.projects);
  const setProjects = useProjectsStore((s) => s.setProjects);
  const markProjectHasCompose = useProjectsStore((s) => s.markProjectHasCompose);

  const selectedPath = useProjectsStore((s) => s.selectedPath);
  const setSelectedPath = useProjectsStore((s) => s.setSelectedPath);

  const tab = useProjectsStore((s) => s.tab);
  const setTab = useProjectsStore((s) => s.setTab);

  const containers = useProjectsStore((s) => s.containers);
  const containersError = useProjectsStore((s) => s.containersError);
  const setContainers = useProjectsStore((s) => s.setContainers);
  const setContainersError = useProjectsStore((s) => s.setContainersError);

  const diskBytesByPath = useProjectsStore((s) => s.diskBytesByPath);
  const diskBusyPath = useProjectsStore((s) => s.diskBusyPath);
  const setDiskBusyPath = useProjectsStore((s) => s.setDiskBusyPath);
  const setDiskBytesForPath = useProjectsStore((s) => s.setDiskBytesForPath);

  const statsBusy = useProjectsStore((s) => s.statsBusy);
  const statsError = useProjectsStore((s) => s.statsError);
  const statsById = useProjectsStore((s) => s.statsById);
  const setStatsBusy = useProjectsStore((s) => s.setStatsBusy);
  const setStatsError = useProjectsStore((s) => s.setStatsError);
  const setStatsById = useProjectsStore((s) => s.setStatsById);

  const logsContainerId = useProjectsStore((s) => s.logsContainerId);
  const logsTextById = useProjectsStore((s) => s.logsTextById);
  const logsError = useProjectsStore((s) => s.logsError);
  const logsSinceByIdRef = useRef<Record<string, number>>({});
  const logsBusyRef = useRef(false);
  const logsModalOpen = useProjectsStore((s) => s.logsModalOpen);
  const setLogsContainerId = useProjectsStore((s) => s.setLogsContainerId);
  const setLogsError = useProjectsStore((s) => s.setLogsError);
  const setLogsModalOpen = useProjectsStore((s) => s.setLogsModalOpen);
  const setLogsText = useProjectsStore((s) => s.setLogsText);
  const appendLogsText = useProjectsStore((s) => s.appendLogsText);
  const clearLogsText = useProjectsStore((s) => s.clearLogsText);

  const cfgByPath = useProjectsStore((s) => s.cfgByPath);
  const setCfgForPath = useProjectsStore((s) => s.setCfgForPath);
  const patchCfgForPath = useProjectsStore((s) => s.patchCfgForPath);
  const ensureDefaultCfg = useProjectsStore((s) => s.ensureDefaultCfg);

  const composeCurrentByPath = useProjectsStore((s) => s.composeCurrentByPath);
  const composeBusyPath = useProjectsStore((s) => s.composeBusyPath);
  const composeFileErrorByPath = useProjectsStore((s) => s.composeFileErrorByPath);
  const setComposeBusyPath = useProjectsStore((s) => s.setComposeBusyPath);
  const setComposeCurrentForPath = useProjectsStore((s) => s.setComposeCurrentForPath);
  const setComposeFileErrorForPath = useProjectsStore((s) => s.setComposeFileErrorForPath);
  const autoScannedRootRef = useRef<string | null>(null);
  const composeViewOpen = useProjectsStore((s) => s.composeViewOpen);
  const composeViewMode = useProjectsStore((s) => s.composeViewMode);
  const setComposeViewOpen = useProjectsStore((s) => s.setComposeViewOpen);
  const setComposeViewMode = useProjectsStore((s) => s.setComposeViewMode);

  const selectedProject = useMemo(
    () => (selectedPath ? projects.find((p) => p.path === selectedPath) ?? null : null),
    [projects, selectedPath],
  );

  const selectedProjectContainers = useMemo(() => {
    if (!selectedProject) return [];
    const candidates = composeProjectNameCandidates(selectedProject.path);
    return containers.filter((c) => {
      const label = c.labels?.["com.docker.compose.project"] ?? "";
      return candidates.includes(label) || candidates.includes(label.toLowerCase());
    });
  }, [containers, selectedProject]);

  const selectedProjectRunningCount = useMemo(() => {
    let running = 0;
    for (const c of selectedProjectContainers) {
      if ((c.state ?? "").toLowerCase() === "running") running += 1;
    }
    return running;
  }, [selectedProjectContainers]);

  const defaultedConfig = useMemo(() => {
    if (!selectedProject) return null;
    return cfgByPath[selectedProject.path] ?? defaultConfig(selectedProject);
  }, [cfgByPath, selectedProject]);

  const generatedBundle = useMemo(() => {
    if (!selectedProject || !defaultedConfig) return null;
    const baseDomain = normalizeBaseDomain(settings.baseDomain);
    const proxyEnabled = settings.proxyMode === "force" && !!baseDomain;
    return composeForProject(
      selectedProject,
      defaultedConfig,
      proxyEnabled
        ? {
            enabled: true,
            baseDomain: settings.baseDomain,
            sslEnabled: settings.sslEnabled,
            exposeDbPorts: settings.exposeDbPorts,
          }
        : undefined,
    );
  }, [defaultedConfig, selectedProject, settings.baseDomain, settings.exposeDbPorts, settings.proxyMode, settings.sslEnabled]);

  const doScan = useCallback(async (overrideRoot?: string) => {
    const root = (overrideRoot ?? rootPath).trim();
    if (!root) return;
    setScanError(null);
    setScanLoading(true);
    try {
      const list = await projectsScan(root);
      setProjects(list);
      const first = list[0] ?? null;
      const prevSelected = useProjectsStore.getState().selectedPath;
      setSelectedPath(prevSelected ?? first?.path ?? null);
      for (const p of list) ensureDefaultCfg(p.path, defaultConfig(p));
    } catch (e) {
      setScanError(String(e));
      setProjects([]);
    } finally {
      setScanLoading(false);
    }
  }, [ensureDefaultCfg, rootPath, setProjects, setScanError, setScanLoading, setSelectedPath]);

  const pickWorkspaceFolder = useCallback(async () => {
    try {
      const res = await open({ directory: true, multiple: false, title: "Choisir un workspace" });
      if (!res) return;
      const path = Array.isArray(res) ? res[0] : res;
      if (!path) return;
      setRootPath(path);
      setSelectedPath(null);
      setProjects([]);
      setScanError(null);
      autoScannedRootRef.current = path.trim();
      void doScan(path);
    } catch (e) {
      setScanError(String(e));
    }
  }, [doScan, setProjects, setRootPath, setScanError, setSelectedPath]);

  useEffect(() => {
    const root = rootPath.trim();
    if (!root) return;
    if (autoScannedRootRef.current === root) return;
    autoScannedRootRef.current = root;
    void doScan(root);
  }, [doScan, rootPath]);

  const refreshContainers = useCallback(async () => {
    try {
      setContainersError(null);
      const list = await dockerListContainers();
      setContainers(list);
    } catch (e) {
      setContainersError(String(e));
      setContainers([]);
    }
  }, [setContainers, setContainersError]);

  useEffect(() => {
    void refreshContainers();
    const t = window.setInterval(() => void refreshContainers(), 4000);
    return () => window.clearInterval(t);
  }, [refreshContainers]);

  const loadCurrentCompose = useCallback(
    async (p: ProjectItem) => {
      const root = rootPath.trim();
      if (!root) return;
      setComposeFileErrorForPath(p.path, null);
      try {
        const text = await projectReadTextFile(root, p.path, "docker-compose.devengine.yml", 2_000_000);
        setComposeCurrentForPath(p.path, text);
        const guessed = guessPresetFromComposeText(text);
        if (guessed) {
          ensureDefaultCfg(p.path, defaultConfig(p));
          patchCfgForPath(p.path, { stackPreset: guessed });
        }
      } catch (e) {
        setComposeCurrentForPath(p.path, "");
        setComposeFileErrorForPath(p.path, String(e));
      }
    },
    [
      ensureDefaultCfg,
      patchCfgForPath,
      rootPath,
      setComposeCurrentForPath,
      setComposeFileErrorForPath,
    ],
  );

  useEffect(() => {
    if (!selectedProject) return;
    if (selectedProject.has_compose) void loadCurrentCompose(selectedProject);
  }, [loadCurrentCompose, selectedProject]);

  const refreshDiskUsage = useCallback(
    async (p: ProjectItem) => {
      const root = rootPath.trim();
      if (!root) return;
      setDiskBusyPath(p.path);
      try {
        const bytes = await projectDiskUsage(root, p.path);
        setDiskBytesForPath(p.path, bytes);
      } catch (e) {
        pushToast({ title: "Erreur disque", description: String(e), variant: "destructive" });
      } finally {
        setDiskBusyPath(null);
      }
    },
    [pushToast, rootPath, setDiskBusyPath, setDiskBytesForPath],
  );

  const runCompose = useCallback(
    async (p: ProjectItem, action: "up" | "down" | "restart") => {
      const root = rootPath.trim();
      if (!root) return;
      setComposeBusyPath(p.path);
      try {
        if (!p.has_compose) {
          pushToast({ title: "Non configuré", description: "Ouvre Avancé pour générer le compose.", variant: "destructive" });
          setTab("advanced");
          return;
        }

        const cfg = cfgByPath[p.path] ?? defaultConfig(p);
        const baseDomain = normalizeBaseDomain(settings.baseDomain);
        const proxyAllowed = settings.proxyMode !== "off" && !!baseDomain;
        let proxyEnabled = false;
        let effectiveSslEnabled = settings.sslEnabled;

        if (proxyAllowed) {
          let running = false;
          try {
            const st = await proxyStatus();
            running = !!st.running;
          } catch {
            running = false;
          }

          if (settings.proxyMode === "force") {
            if (!running) {
              pushToast({ title: "Proxy forcé", description: "Le proxy est inactif. Démarre-le dans Paramètres.", variant: "destructive" });
              return;
            }
            proxyEnabled = true;
          } else {
            proxyEnabled = running;
          }
        }

        if (proxyEnabled && settings.sslEnabled) {
          try {
            const diag = await sslMkcertDiagnose();
            if (!diag.mkcert_ok || !diag.cert_ready) {
              if (settings.proxyMode === "auto") {
                proxyEnabled = false;
                effectiveSslEnabled = false;
                pushToast({ title: "SSL indisponible", description: "mkcert/cert manquant. Fallback sur localhost.", variant: "secondary" });
              } else {
                pushToast({ title: "SSL requis", description: "mkcert/cert manquant. Lance “Installer CA + Cert” dans Paramètres.", variant: "destructive" });
                return;
              }
            }
          } catch (e) {
            if (settings.proxyMode === "auto") {
              proxyEnabled = false;
              effectiveSslEnabled = false;
              pushToast({ title: "SSL indisponible", description: "Diagnostic mkcert impossible. Fallback sur localhost.", variant: "secondary" });
            } else {
              pushToast({ title: "SSL requis", description: String(e), variant: "destructive" });
              return;
            }
          }
        }

        if (proxyEnabled && settings.manageHosts) {
          const slug = slugifyForHost(p.name || p.path);
          const next: HostsEntry[] = [
            { ip: "127.0.0.1", host: `${slug}.${baseDomain}` },
            ...(cfg.includeMysql || cfg.includeMariaDb ? ([{ ip: "127.0.0.1", host: `pma.${baseDomain}` }] as HostsEntry[]) : []),
            ...(cfg.includeMailpit ? ([{ ip: "127.0.0.1", host: `mail.${slug}.${baseDomain}` }] as HostsEntry[]) : []),
          ];
          const existing = loadManagedHostsEntries();
          const map = new Map<string, HostsEntry>();
          for (const e of existing) map.set(e.host, e);
          for (const e of next) map.set(e.host, e);
          const merged = Array.from(map.values()).sort((a, b) => a.host.localeCompare(b.host));

          const r = await hostsApply(merged);
          if (!r.ok) {
            if (settings.proxyMode === "auto") {
              proxyEnabled = false;
              effectiveSslEnabled = false;
              pushToast({
                title: "Hosts",
                description: r.requires_admin ? `Admin requis.\n${r.message}\nFallback sur localhost.` : `${r.message}\nFallback sur localhost.`,
                variant: "secondary",
              });
            } else {
              pushToast({
                title: "Hosts",
                description: r.requires_admin ? `Admin requis.\n${r.message}` : r.message,
                variant: "destructive",
              });
              return;
            }
          } else {
            saveManagedHostsEntries(merged);
          }
        }

        if (action !== "down") {
          const bundle = composeForProject(p, cfg, {
            enabled: proxyEnabled,
            baseDomain: settings.baseDomain,
            sslEnabled: effectiveSslEnabled,
            exposeDbPorts: settings.exposeDbPorts,
          });

          await projectWriteFiles(root, p.path, [{ relative_path: "docker-compose.devengine.yml", content: bundle.content }, ...bundle.files]);
          setComposeCurrentForPath(p.path, bundle.content);
        }

        if (action === "restart") {
          await projectComposeDown(root, p.path);
          const res = await projectComposeUp(root, p.path);
          pushToast({ title: "Restart", description: res.ok ? "Stack redémarrée." : res.message, variant: res.ok ? "default" : "destructive" });
        } else if (action === "up") {
          const res = await projectComposeUp(root, p.path);
          pushToast({ title: "Démarrage", description: res.ok ? "Stack démarrée." : res.message, variant: res.ok ? "default" : "destructive" });
        } else {
          const res = await projectComposeDown(root, p.path);
          pushToast({ title: "Arrêt", description: res.ok ? "Stack arrêtée." : res.message, variant: res.ok ? "default" : "destructive" });
        }
        await refreshContainers();
      } catch (e) {
        pushToast({ title: "Erreur compose", description: String(e), variant: "destructive" });
      } finally {
        setComposeBusyPath(null);
      }
    },
    [
      cfgByPath,
      pushToast,
      refreshContainers,
      rootPath,
      setComposeBusyPath,
      setComposeCurrentForPath,
      setTab,
      settings,
    ],
  );

  const refreshStats = useCallback(async () => {
    if (!selectedProject) return;
    const ids = selectedProjectContainers.map((c) => c.id).filter(Boolean);
    if (!ids.length) {
      setStatsById({});
      return;
    }
    setStatsBusy(true);
    setStatsError(null);
    try {
      const rows = await dockerContainerStats(ids);
      const next: Record<string, { cpu_percent: number; mem_usage: number; mem_limit: number }> = {};
      for (const r of rows) {
        next[r.id] = { cpu_percent: r.cpu_percent, mem_usage: r.mem_usage, mem_limit: r.mem_limit };
      }
      setStatsById(next);
    } catch (e) {
      setStatsError(String(e));
    } finally {
      setStatsBusy(false);
    }
  }, [selectedProject, selectedProjectContainers, setStatsBusy, setStatsById, setStatsError]);

  useEffect(() => {
    if (tab !== "resources") return;
    void refreshStats();
    const t = window.setInterval(() => void refreshStats(), 1500);
    return () => window.clearInterval(t);
  }, [refreshStats, tab]);

  useEffect(() => {
    if (!selectedProject) return;
    if (tab !== "resources") return;
    if (diskBytesByPath[selectedProject.path] != null) return;
    void refreshDiskUsage(selectedProject);
  }, [diskBytesByPath, refreshDiskUsage, selectedProject, tab]);

  useEffect(() => {
    setLogsModalOpen(false);
    setLogsContainerId(null);
  }, [selectedProject?.path, setLogsContainerId, setLogsModalOpen]);

  useEffect(() => {
    if (!logsModalOpen) return;
    if (!logsContainerId) return;
    let cancelled = false;

    const boot = async () => {
      if (logsBusyRef.current) return;
      logsBusyRef.current = true;
      try {
        setLogsError(null);
        const base = await dockerContainerLogs(logsContainerId, 500);
        if (cancelled) return;
        setLogsText(logsContainerId, base ?? "");
        logsSinceByIdRef.current[logsContainerId] = Math.floor(Date.now() / 1000);
      } catch (e) {
        if (!cancelled) setLogsError(String(e));
      } finally {
        logsBusyRef.current = false;
      }
    };

    const tick = async () => {
      if (logsBusyRef.current) return;
      logsBusyRef.current = true;
      try {
        const since = logsSinceByIdRef.current[logsContainerId] ?? Math.floor(Date.now() / 1000);
        const chunk = await dockerContainerLogsSince(logsContainerId, since);
        if (cancelled) return;
        setLogsError(null);
        logsSinceByIdRef.current[logsContainerId] = Math.floor(Date.now() / 1000);
        if (chunk) {
          appendLogsText(logsContainerId, chunk);
        }
      } catch (e) {
        if (!cancelled) setLogsError(String(e));
      } finally {
        logsBusyRef.current = false;
      }
    };

    void boot();
    const t = window.setInterval(() => void tick(), 1200);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, [appendLogsText, logsContainerId, logsModalOpen, setLogsError, setLogsText]);

  const activeLogText = logsContainerId ? logsTextById[logsContainerId] ?? "" : "";

  const resourcesTotals = useMemo(() => {
    let cpu = 0;
    let mem = 0;
    let memLimit = 0;
    for (const c of selectedProjectContainers) {
      const st = statsById[c.id];
      if (!st) continue;
      cpu += st.cpu_percent;
      mem += st.mem_usage;
      memLimit = Math.max(memLimit, st.mem_limit);
    }
    return { cpu, mem, memLimit };
  }, [selectedProjectContainers, statsById]);

  const projectPorts = useMemo(() => {
    const out: { label: string; value: string }[] = [];
    const baseDomain = normalizeBaseDomain(settings.baseDomain);
    if (selectedProject && baseDomain && settings.proxyMode !== "off") {
      const slug = slugifyForHost(selectedProject.name || selectedProject.path);
      const scheme = settings.sslEnabled ? "https" : "http";
      out.push({ label: "URL (proxy)", value: `${scheme}://${slug}.${baseDomain}` });
      if (defaultedConfig?.includeMysql || defaultedConfig?.includeMariaDb) {
        out.push({ label: "phpMyAdmin (proxy)", value: `${scheme}://pma.${baseDomain}` });
      }
      if (defaultedConfig?.includeMailpit) {
        out.push({ label: "Mailpit (proxy)", value: `${scheme}://mail.${slug}.${baseDomain}` });
      }
    }
    for (const c of selectedProjectContainers) {
      for (const p of c.ports ?? []) {
        if (!p.public_port || !p.private_port) continue;
        const type = p.type ? `/${p.type}` : "";
        out.push({ label: `${c.name} ${p.public_port}→${p.private_port}${type}`, value: `localhost:${p.public_port}` });
      }
    }
    const uniq = new Map<string, { label: string; value: string }>();
    for (const item of out) uniq.set(item.value + "|" + item.label, item);
    return Array.from(uniq.values()).slice(0, 12);
  }, [defaultedConfig, selectedProject, selectedProjectContainers, settings.baseDomain, settings.proxyMode, settings.sslEnabled]);

  const saveGeneratedCompose = useCallback(
    async (p: ProjectItem, mode: "write" | "write_restart") => {
      const root = rootPath.trim();
      if (!root) return;
      const cfg = cfgByPath[p.path] ?? defaultConfig(p);
      setComposeBusyPath(p.path);
      try {
        const baseDomain = normalizeBaseDomain(settings.baseDomain);
        const proxyAllowed = settings.proxyMode !== "off" && !!baseDomain;
        let proxyEnabled = false;
        if (proxyAllowed) {
          if (settings.proxyMode === "force") {
            proxyEnabled = true;
          } else {
            try {
              const st = await proxyStatus();
              proxyEnabled = !!st.running;
            } catch {
              proxyEnabled = false;
            }
          }
        }

        let effectiveSslEnabled = settings.sslEnabled;
        if (proxyEnabled && settings.sslEnabled) {
          try {
            const diag = await sslMkcertDiagnose();
            if (!diag.mkcert_ok || !diag.cert_ready) {
              if (settings.proxyMode === "auto") {
                effectiveSslEnabled = false;
              } else {
                pushToast({ title: "SSL requis", description: "mkcert/cert manquant. Lance “Installer CA + Cert” dans Paramètres.", variant: "destructive" });
                return;
              }
            }
          } catch (e) {
            if (settings.proxyMode === "auto") {
              effectiveSslEnabled = false;
            } else {
              pushToast({ title: "SSL requis", description: String(e), variant: "destructive" });
              return;
            }
          }
        }

        const bundle = composeForProject(p, cfg, {
          enabled: proxyEnabled,
          baseDomain: settings.baseDomain,
          sslEnabled: effectiveSslEnabled,
          exposeDbPorts: settings.exposeDbPorts,
        });
        await projectWriteFiles(root, p.path, [{ relative_path: "docker-compose.devengine.yml", content: bundle.content }, ...bundle.files]);
        markProjectHasCompose(p.path, true);
        setComposeCurrentForPath(p.path, bundle.content);
        pushToast({ title: "Compose généré", description: "docker-compose.devengine.yml mis à jour.", variant: "default" });
        if (mode === "write_restart") {
          await runCompose({ ...p, has_compose: true }, "restart");
        }
      } catch (e) {
        pushToast({ title: "Erreur génération", description: String(e), variant: "destructive" });
      } finally {
        setComposeBusyPath(null);
      }
    },
    [
      cfgByPath,
      markProjectHasCompose,
      pushToast,
      rootPath,
      runCompose,
      setComposeBusyPath,
      setComposeCurrentForPath,
      settings,
    ],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-3xl font-bold tracking-tight">Projets</div>
          <div className="mt-1 text-sm text-muted-foreground">Vue par projet: stack, ressources, logs, avancé</div>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="secondary">{projects.length} projet(s)</Badge>
          <Button variant="outline" size="sm" disabled={scanLoading || !rootPath.trim()} onClick={() => void doScan()}>
            {scanLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <FolderOpen className="h-4 w-4" />
                Workspace
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex gap-2">
                <Input
                  value={rootPath}
                  onChange={(e) => setRootPath(e.target.value)}
                  placeholder="Chemin du workspace"
                  className="flex-1"
                />
                <Button size="sm" variant="outline" onClick={() => void pickWorkspaceFolder()}>
                  <FolderOpen className="h-4 w-4" />
                </Button>
              </div>

              {scanError ? (
                <div className="flex items-start gap-2 rounded-lg border border-destructive/50 bg-destructive/10 p-2.5">
                  <AlertCircle className="h-4 w-4 shrink-0 text-destructive mt-0.5" />
                  <p className="text-xs text-muted-foreground">{scanError}</p>
                </div>
              ) : null}
              {containersError ? (
                <div className="flex items-start gap-2 rounded-lg border border-destructive/50 bg-destructive/10 p-2.5">
                  <AlertCircle className="h-4 w-4 shrink-0 text-destructive mt-0.5" />
                  <p className="text-xs text-muted-foreground">{containersError}</p>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Projets ({projects.length})</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="max-h-[620px] space-y-2 overflow-auto">
                {projects.length ? (
                  projects.map((p) => {
                    const active = p.path === selectedPath;
                    const running = (() => {
                      const candidates = composeProjectNameCandidates(p.path);
                      let r = 0;
                      let any = 0;
                      for (const c of containers) {
                        const label = c.labels?.["com.docker.compose.project"] ?? "";
                        if (!candidates.includes(label) && !candidates.includes(label.toLowerCase())) continue;
                        any += 1;
                        if ((c.state ?? "").toLowerCase() === "running") r += 1;
                      }
                      return { any, r };
                    })();
                    return (
                      <button
                        key={p.path}
                        type="button"
                        className={`w-full rounded-lg border p-3 text-left transition-all ${
                          active ? "border-primary bg-primary/5" : "hover:border-primary/30 hover:bg-muted/30"
                        }`}
                        onClick={() => {
                          setSelectedPath(p.path);
                          setTab("overview");
                        }}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-semibold">{p.name}</span>
                              {p.kind !== "unknown" ? <Badge variant="secondary">{kindLabel(p.kind)}</Badge> : null}
                            </div>
                            <div className="mt-1 truncate text-xs text-muted-foreground">{displayPath(p.path)}</div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <Badge variant={running.r > 0 ? "default" : "secondary"}>
                              {running.r}/{running.any || 0}
                            </Badge>
                          </div>
                        </div>
                      </button>
                    );
                  })
                ) : (
                  <div className="rounded-lg border bg-muted/20 p-4 text-sm text-muted-foreground">
                    Aucun projet détecté (ou tous “unknown”).
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          {!selectedProject ? (
            <Card>
              <CardHeader>
                <CardTitle>Sélectionne un projet</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">Le panneau de droite affiche la stack, les ressources et les logs.</CardContent>
            </Card>
          ) : (
            <>
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate">{selectedProject.name}</div>
                      <div className="mt-1 truncate text-xs text-muted-foreground">{displayPath(selectedProject.path)}</div>
                    </div>
                    <div className="flex gap-2">
                      {!selectedProject.has_compose ? (
                        <Button size="sm" variant="outline" onClick={() => setTab("advanced")} className="gap-2">
                          <Settings2 className="h-4 w-4" />
                          Configurer
                        </Button>
                      ) : null}
                      {selectedProject.has_compose ? (
                        <>
                          {selectedProjectRunningCount > 0 ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={composeBusyPath === selectedProject.path}
                              onClick={() => void runCompose(selectedProject, "restart")}
                              className="gap-2"
                            >
                              <RotateCcw className="h-4 w-4" />
                              Restart
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              disabled={composeBusyPath === selectedProject.path}
                              onClick={() => void runCompose(selectedProject, "up")}
                              className="gap-2"
                            >
                              <Play className="h-4 w-4" />
                              Start
                            </Button>
                          )}

                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={composeBusyPath === selectedProject.path || selectedProjectRunningCount === 0}
                            onClick={() => void runCompose(selectedProject, "down")}
                            className="gap-2"
                          >
                            <Square className="h-4 w-4" />
                            Stop
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={selectedProjectRunningCount > 0 ? "default" : "secondary"}>
                      {selectedProjectRunningCount}/{selectedProjectContainers.length} running
                    </Badge>
                    {selectedProject.kind !== "unknown" ? (
                      <Badge variant="secondary">Type: {kindLabel(selectedProject.kind)}</Badge>
                    ) : null}
                    {selectedProject.has_compose ? <Badge variant="secondary">Compose</Badge> : <Badge variant="destructive">Non configuré</Badge>}
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    {(["overview", "resources", "logs", "advanced"] as const).map((id) => (
                      <Button
                        key={id}
                        variant={tab === id ? "default" : "outline"}
                        size="sm"
                        onClick={() => setTab(id)}
                        className="gap-2"
                      >
                        {id === "overview" ? <Activity className="h-4 w-4" /> : null}
                        {id === "resources" ? <Activity className="h-4 w-4" /> : null}
                        {id === "logs" ? <FileText className="h-4 w-4" /> : null}
                        {id === "advanced" ? <Settings2 className="h-4 w-4" /> : null}
                        {id === "overview" ? "Aperçu" : id === "resources" ? "Ressources" : id === "logs" ? "Logs" : "Avancé"}
                      </Button>
                    ))}
                  </div>
                </CardContent>
              </Card>

              {tab === "overview" ? (
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">Stack en cours</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {!selectedProject.has_compose ? (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/20 p-4">
                        <div className="text-sm text-muted-foreground">Non configuré. Génère le compose dans Avancé.</div>
                        <Button size="sm" onClick={() => setTab("advanced")} className="gap-2">
                          <Settings2 className="h-4 w-4" />
                          Configurer
                        </Button>
                      </div>
                    ) : null}

                    {projectPorts.length ? (
                      <div className="grid gap-2">
                        <div className="text-xs font-medium text-muted-foreground">Ports exposés</div>
                        <div className="space-y-2">
                          {projectPorts.map((p) => {
                            const raw = (p.value ?? "").trim();
                            const isHttp = raw.startsWith("http://") || raw.startsWith("https://");
                            const isLocalhost = /^localhost:\d+$/.test(raw);
                            const port = isLocalhost ? Number(raw.split(":")[1]) : null;
                            const lowerLabel = (p.label ?? "").toLowerCase();
                            const isDbLike =
                              lowerLabel.includes("mysql") ||
                              lowerLabel.includes("mariadb") ||
                              lowerLabel.includes("postgres") ||
                              lowerLabel.includes("redis") ||
                              lowerLabel.includes("mongo") ||
                              lowerLabel.includes("mongodb") ||
                              port === 3306 ||
                              port === 33060 ||
                              port === 5432 ||
                              port === 6379 ||
                              port === 27017 ||
                              port === 1025;

                            const isLikelyWebPort =
                              typeof port === "number" &&
                              Number.isFinite(port) &&
                              (port === 80 ||
                                port === 443 ||
                                port === 8080 ||
                                port === 9000 ||
                                port === 9001 ||
                                port === 5173 ||
                                port === 3000 ||
                                port === 3001 ||
                                (port >= 8000 && port <= 8999));

                            const openable = isHttp || (isLocalhost && !isDbLike && isLikelyWebPort);
                            const url = openable
                              ? isHttp
                                ? raw
                                : isLocalhost
                                  ? `http://${raw}`
                                  : null
                              : null;

                            return openable ? (
                              <button
                                key={p.label}
                                type="button"
                                className="flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left transition-colors hover:bg-muted/30"
                                onClick={() => {
                                  if (!url) return;
                                  void openExternalUrl(url);
                                }}
                              >
                                <div className="min-w-0">
                                  <div className="truncate text-sm font-medium">{p.value}</div>
                                  <div className="mt-1 truncate text-xs text-muted-foreground">{p.label}</div>
                                </div>
                                <div className="flex items-center gap-2">
                                  <Badge variant="secondary">Local</Badge>
                                  <ExternalLink className="h-4 w-4 text-muted-foreground" />
                                </div>
                              </button>
                            ) : (
                              <div key={p.label} className="flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left">
                                <div className="min-w-0">
                                  <div className="truncate text-sm font-medium">{p.value}</div>
                                  <div className="mt-1 truncate text-xs text-muted-foreground">{p.label}</div>
                                </div>
                                <div className="flex items-center gap-2">
                                  <Badge variant="secondary">Service</Badge>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-lg border bg-muted/20 p-4 text-sm text-muted-foreground">Aucun port détecté.</div>
                    )}
                  </CardContent>
                </Card>
              ) : null}

              {tab === "resources" ? (
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="flex flex-wrap items-center justify-between gap-3 text-base">
                      <span>Ressources</span>
                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" disabled={statsBusy} onClick={() => void refreshStats()} className="gap-2">
                          {statsBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
                          Stats
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={diskBusyPath === selectedProject.path}
                          onClick={() => void refreshDiskUsage(selectedProject)}
                          className="gap-2"
                        >
                          {diskBusyPath === selectedProject.path ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
                          Disque
                        </Button>
                      </div>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {statsError ? (
                      <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm text-muted-foreground">{statsError}</div>
                    ) : null}

                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="rounded-lg border p-3">
                        <div className="text-xs text-muted-foreground">CPU (somme)</div>
                        <div className="mt-1 text-lg font-semibold">{resourcesTotals.cpu.toFixed(2)}%</div>
                      </div>
                      <div className="rounded-lg border p-3">
                        <div className="text-xs text-muted-foreground">RAM</div>
                        <div className="mt-1 text-lg font-semibold">
                          {formatBytes(resourcesTotals.mem)}
                          {resourcesTotals.memLimit ? <span className="text-xs text-muted-foreground"> / {formatBytes(resourcesTotals.memLimit)}</span> : null}
                        </div>
                      </div>
                      <div className="rounded-lg border p-3">
                        <div className="text-xs text-muted-foreground">Disque (dossier)</div>
                        <div className="mt-1 text-lg font-semibold">
                          {diskBytesByPath[selectedProject.path] != null ? formatBytes(diskBytesByPath[selectedProject.path]!) : "—"}
                        </div>
                      </div>
                    </div>

                    <div className="rounded-lg border">
                      <div className="flex items-center justify-between gap-3 border-b px-3 py-2 text-xs text-muted-foreground">
                        <div>Conteneur</div>
                        <div className="flex gap-6">
                          <div className="w-20 text-right">CPU</div>
                          <div className="w-32 text-right">RAM</div>
                        </div>
                      </div>
                      <div className="divide-y">
                        {selectedProjectContainers.length ? (
                          selectedProjectContainers.map((c) => {
                            const st = statsById[c.id];
                            return (
                              <div key={c.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                                <div className="min-w-0">
                                  <div className="truncate font-medium">{c.name}</div>
                                  <div className="mt-0.5 truncate text-xs text-muted-foreground">{c.image}</div>
                                </div>
                                <div className="flex gap-6">
                                  <div className="w-20 text-right tabular-nums">{st ? `${st.cpu_percent.toFixed(2)}%` : "—"}</div>
                                  <div className="w-32 text-right tabular-nums">{st ? formatBytes(st.mem_usage) : "—"}</div>
                                </div>
                              </div>
                            );
                          })
                        ) : (
                          <div className="px-3 py-3 text-sm text-muted-foreground">Aucun conteneur pour ce projet.</div>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ) : null}

              {tab === "logs" ? (
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="flex flex-wrap items-center justify-between gap-3 text-base">
                      <span>Logs</span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="rounded-lg border bg-muted/20 p-3 text-xs text-muted-foreground">
                      Clique sur un conteneur pour ouvrir les logs dans une modale.
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {selectedProjectContainers.map((c) => (
                        <Button
                          key={c.id}
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setLogsContainerId(c.id);
                            setLogsModalOpen(true);
                          }}
                        >
                          {c.name}
                        </Button>
                      ))}
                      {!selectedProjectContainers.length ? (
                        <div className="text-sm text-muted-foreground">Aucun conteneur.</div>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              ) : null}

              <LogsDialog
                open={logsModalOpen}
                onOpenChange={setLogsModalOpen}
                containers={selectedProjectContainers}
                logsContainerId={logsContainerId}
                logsError={logsError}
                activeLogText={activeLogText}
                onSelectContainer={setLogsContainerId}
                onClear={(containerId) => {
                  clearLogsText(containerId);
                  logsSinceByIdRef.current[containerId] = Math.floor(Date.now() / 1000);
                }}
              />

              {tab === "advanced" ? (
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">Avancé</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="rounded-lg border bg-muted/20 p-3">
                      <div className="text-sm font-medium">Générer / Régénérer docker-compose.devengine.yml</div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        Si le projet est “Non configuré”, génère le fichier. Sinon, régénère et optionnellement restart la stack.
                      </div>
                    </div>

                    {composeFileErrorByPath[selectedProject.path] ? (
                      <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm text-muted-foreground">
                        {composeFileErrorByPath[selectedProject.path]}
                      </div>
                    ) : null}

                    {defaultedConfig ? (
                      <div className="grid gap-4 md:grid-cols-2">
                        <div>
                          <Label className="text-sm">Preset</Label>
                          <Combobox
                            value={defaultedConfig.stackPreset}
                            onValueChange={(v) =>
                              setCfgForPath(selectedProject.path, {
                                ...defaultedConfig,
                                stackPreset: v as StackPreset,
                              })
                            }
                            options={[
                              { value: "lamp", label: "LAMP (Apache + PHP)", keywords: ["apache", "php", "lamp"] },
                              { value: "lemp", label: "LEMP (Nginx + PHP-FPM)", keywords: ["nginx", "php", "lemp", "fpm"] },
                              { value: "node_postgres", label: "Node + Postgres", keywords: ["node", "postgres", "js", "ts"] },
                            ]}
                            placeholder="Choisir un preset…"
                            searchPlaceholder="Rechercher…"
                            searchable={false}
                            triggerClassName="mt-2 h-10"
                          />
                        </div>

                        <div>
                          <Label className="text-sm">PHP</Label>
                          <Combobox
                            value={defaultedConfig.phpVersion}
                            onValueChange={(v) =>
                              setCfgForPath(selectedProject.path, {
                                ...defaultedConfig,
                                phpVersion: v as ProjectComposeConfig["phpVersion"],
                              })
                            }
                            options={["7.4", "8.0", "8.1", "8.2", "8.3"].map((v) => ({ value: v, label: v }))}
                            placeholder="Choisir une version…"
                            searchPlaceholder="Rechercher une version…"
                            searchable={false}
                            triggerClassName="mt-2 h-10"
                          />
                        </div>

                        <div>
                          <Label className="text-sm">Node</Label>
                          <Combobox
                            value={defaultedConfig.nodeVersion}
                            onValueChange={(v) =>
                              setCfgForPath(selectedProject.path, {
                                ...defaultedConfig,
                                nodeVersion: v as ProjectComposeConfig["nodeVersion"],
                              })
                            }
                            options={["18", "20", "22"].map((v) => ({ value: v, label: v }))}
                            placeholder="Choisir une version…"
                            searchPlaceholder="Rechercher une version…"
                            searchable={false}
                            triggerClassName="mt-2 h-10"
                          />
                        </div>

                        <div className="space-y-2 md:col-span-2">
                          <Label className="text-sm">Services</Label>
                          <div className="grid gap-2 sm:grid-cols-2">
                            <div className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2 text-sm">
                              <span>MySQL</span>
                              <Switch
                                checked={defaultedConfig.includeMysql}
                                onCheckedChange={(v) =>
                                  setCfgForPath(selectedProject.path, {
                                    ...defaultedConfig,
                                    includeMysql: v,
                                    includeMariaDb: false,
                                    includePostgres: false,
                                  })
                                }
                              />
                            </div>
                            <div className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2 text-sm">
                              <span>MariaDB</span>
                              <Switch
                                checked={defaultedConfig.includeMariaDb}
                                onCheckedChange={(v) =>
                                  setCfgForPath(selectedProject.path, {
                                    ...defaultedConfig,
                                    includeMariaDb: v,
                                    includeMysql: false,
                                    includePostgres: false,
                                  })
                                }
                              />
                            </div>
                            <div className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2 text-sm">
                              <span>PostgreSQL</span>
                              <Switch
                                checked={defaultedConfig.includePostgres}
                                onCheckedChange={(v) =>
                                  setCfgForPath(selectedProject.path, {
                                    ...defaultedConfig,
                                    includePostgres: v,
                                    includeMysql: false,
                                    includeMariaDb: false,
                                  })
                                }
                              />
                            </div>
                            <div className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2 text-sm">
                              <span>Redis</span>
                              <Switch
                                checked={defaultedConfig.includeRedis}
                                onCheckedChange={(v) =>
                                  setCfgForPath(selectedProject.path, { ...defaultedConfig, includeRedis: v })
                                }
                              />
                            </div>
                            <div className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2 text-sm sm:col-span-2">
                              <span>Mailpit</span>
                              <Switch
                                checked={defaultedConfig.includeMailpit}
                                onCheckedChange={(v) =>
                                  setCfgForPath(selectedProject.path, { ...defaultedConfig, includeMailpit: v })
                                }
                              />
                            </div>
                          </div>
                        </div>

                        <div>
                          <Label className="text-sm">Web port</Label>
                          <Input
                            type="number"
                            className="mt-2 h-10"
                            value={defaultedConfig.webPort}
                            onChange={(e) =>
                              setCfgForPath(selectedProject.path, {
                                ...defaultedConfig,
                                webPort: Number(e.target.value) || defaultedConfig.webPort,
                              })
                            }
                          />
                        </div>

                        <div>
                          <Label className="text-sm">DB port</Label>
                          <Input
                            type="number"
                            className="mt-2 h-10"
                            value={defaultedConfig.dbPort}
                            onChange={(e) =>
                              setCfgForPath(selectedProject.path, {
                                ...defaultedConfig,
                                dbPort: Number(e.target.value) || defaultedConfig.dbPort,
                              })
                            }
                          />
                        </div>
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs text-muted-foreground">
                        {selectedProject.has_compose ? "Compose existant: régénération possible" : "Aucun compose: génération requise"}
                      </div>
                      <div className="flex gap-2">
                        <Button
                          variant="outline"
                          disabled={!selectedProject || !generatedBundle || composeBusyPath === selectedProject.path}
                          onClick={() => void saveGeneratedCompose(selectedProject, "write")}
                        >
                          {composeBusyPath === selectedProject.path ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                          Générer
                        </Button>
                        <Button
                          disabled={!selectedProject || !generatedBundle || composeBusyPath === selectedProject.path}
                          onClick={() => void saveGeneratedCompose(selectedProject, "write_restart")}
                        >
                          {composeBusyPath === selectedProject.path ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                          Générer + Restart
                        </Button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 p-3">
                      <div className="text-xs text-muted-foreground">Vues YAML</div>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setComposeViewMode("current");
                            setComposeViewOpen(true);
                          }}
                        >
                          Actuel
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setComposeViewMode("generated");
                            setComposeViewOpen(true);
                          }}
                          disabled={!generatedBundle?.content}
                        >
                          Généré
                        </Button>
                      </div>
                    </div>

                    <ComposeViewDialog
                      open={composeViewOpen}
                      onOpenChange={setComposeViewOpen}
                      mode={composeViewMode}
                      currentText={composeCurrentByPath[selectedProject.path] ?? null}
                      generatedText={generatedBundle?.content ?? null}
                    />
                  </CardContent>
                </Card>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
