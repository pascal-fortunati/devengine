import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CustomStackDialog } from "@/components/dashboard/CustomStackDialog";
import { ProgressDialog } from "@/components/dashboard/ProgressDialog";
import { QuickStackDetailsDialog } from "@/components/dashboard/QuickStackDetailsDialog";
import { StackProjectDialog } from "@/components/dashboard/StackProjectDialog";
import {
  dockerContainerAction,
  dockerListContainers,
  hostsApply,
  quickStackCustomDown,
  quickStackDown,
  quickStackUp,
  proxyStatus,
  sslMkcertDiagnose,
  type DockerContainerItem,
  type HostsEntry,
} from "@/lib/docker";
import {
  projectComposeDown,
  projectComposeUp,
  projectCreateDir,
  projectWriteFiles,
  projectsScan,
} from "@/lib/projects";
import {
  composeForProject,
  suggestedPort,
  stackStartedToastSummary,
  type ProjectComposeConfig,
} from "@/lib/projectCompose";
import { useAppStore } from "@/stores/appStore";
import { useDashboardStore, type QuickStackId, type StackId } from "@/stores/dashboardStore";
import { useToastStore } from "@/stores/toastStore";
import {
  Activity,
  Box,
  ChevronDown,
  ChevronRight,
  Circle,
  Database,
  Plus,
  Play,
  RotateCw,
  Square,
  Terminal,
  TrendingUp,
  Waves,
  Zap,
} from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useMemo } from "react";

type DashboardPageProps = {
  dockerReady: boolean;
  onOpenServices: () => void;
};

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

export function DashboardPage({ dockerReady, onOpenServices }: DashboardPageProps) {
  const containers = useDashboardStore((s) => s.containers);
  const containersLoading = useDashboardStore((s) => s.containersLoading);
  const containersError = useDashboardStore((s) => s.containersError);
  const containerBusy = useDashboardStore((s) => s.containerBusy);
  const setContainers = useDashboardStore((s) => s.setContainers);
  const setContainersLoading = useDashboardStore((s) => s.setContainersLoading);
  const setContainersError = useDashboardStore((s) => s.setContainersError);
  const setContainerBusy = useDashboardStore((s) => s.setContainerBusy);

  const projects = useDashboardStore((s) => s.projects);
  const projectsLoading = useDashboardStore((s) => s.projectsLoading);
  const projectsError = useDashboardStore((s) => s.projectsError);
  const setProjects = useDashboardStore((s) => s.setProjects);
  const setProjectsLoading = useDashboardStore((s) => s.setProjectsLoading);
  const setProjectsError = useDashboardStore((s) => s.setProjectsError);

  const workspaceRoot = useDashboardStore((s) => s.workspaceRoot);
  const setWorkspaceRoot = useDashboardStore((s) => s.setWorkspaceRoot);

  const customConfig = useDashboardStore((s) => s.customConfig);
  const setCustomConfig = useDashboardStore((s) => s.setCustomConfig);

  const progress = useDashboardStore((s) => s.progress);
  const openProgress = useDashboardStore((s) => s.openProgress);
  const closeProgress = useDashboardStore((s) => s.closeProgress);

  const stackProject = useDashboardStore((s) => s.stackProject);
  const openStackProject = useDashboardStore((s) => s.openStackProject);
  const closeStackProject = useDashboardStore((s) => s.closeStackProject);
  const setStackProjectId = useDashboardStore((s) => s.setStackProjectId);
  const setStackProjectBusy = useDashboardStore((s) => s.setStackProjectBusy);
  const setStackProjectError = useDashboardStore((s) => s.setStackProjectError);
  const setStackProjectFilter = useDashboardStore((s) => s.setStackProjectFilter);
  const setStackProjectSelected = useDashboardStore((s) => s.setStackProjectSelected);
  const setStackProjectCreateName = useDashboardStore((s) => s.setStackProjectCreateName);

  const customOpen = useDashboardStore((s) => s.customOpen);
  const setCustomOpen = useDashboardStore((s) => s.setCustomOpen);

  const quickStackDetails = useDashboardStore((s) => s.quickStackDetails);
  const openQuickStackDetails = useDashboardStore((s) => s.openQuickStackDetails);
  const closeQuickStackDetails = useDashboardStore((s) => s.closeQuickStackDetails);

  const quickStackBusy = useDashboardStore((s) => s.quickStackBusy);
  const setQuickStackBusy = useDashboardStore((s) => s.setQuickStackBusy);

  const servicesExpanded = useDashboardStore((s) => s.servicesExpanded);
  const setServiceExpanded = useDashboardStore((s) => s.setServiceExpanded);
  const pushToast = useToastStore((s) => s.pushToast);
  const settings = useAppStore((s) => s.settings);
  const baseDomainNormalized = useMemo(() => normalizeBaseDomain(settings.baseDomain), [settings.baseDomain]);

  const refreshContainers = useCallback(async () => {
    if (!dockerReady) return;
    setContainersError(null);
    setContainersLoading(true);
    try {
      const list = await dockerListContainers();
      setContainers(list);
    } catch (e) {
      setContainersError(String(e));
      setContainers([]);
    } finally {
      setContainersLoading(false);
    }
  }, [dockerReady, setContainers, setContainersError, setContainersLoading]);

  const refreshProjects = useCallback(async () => {
    const root = workspaceRoot.trim();
    if (!root) {
      setProjects([]);
      setProjectsError(null);
      return;
    }
    setProjectsError(null);
    setProjectsLoading(true);
    try {
      const list = await projectsScan(root);
      setProjects(list);
    } catch (e) {
      setProjectsError(String(e));
      setProjects([]);
    } finally {
      setProjectsLoading(false);
    }
  }, [setProjects, setProjectsError, setProjectsLoading, workspaceRoot]);

  const pickWorkspaceFolder = useCallback(async () => {
    try {
      const picked = await open({
        directory: true,
        multiple: false,
        title: "Choisir le workspace DevEngine",
      });
      const path = typeof picked === "string" ? picked : Array.isArray(picked) ? picked[0] : null;
      if (!path) return null;
      setWorkspaceRoot(path);
      return path;
    } catch (e) {
      pushToast({ title: "Erreur", description: String(e), variant: "destructive" });
      return null;
    }
  }, [pushToast, setWorkspaceRoot]);

  const openStackProjectModal = useCallback(
    (id: StackId) => {
      if (!dockerReady) return;
      openStackProject(id);
      void (async () => {
        const root = workspaceRoot.trim() || (await pickWorkspaceFolder()) || "";
        if (!root) {
          setStackProjectError("Workspace manquant.");
          return;
        }
        try {
          const list = await projectsScan(root);
          setProjects(list);
        } catch (e) {
          setStackProjectError(String(e));
        }
      })();
    },
    [
      dockerReady,
      openStackProject,
      pickWorkspaceFolder,
      setProjects,
      setStackProjectError,
      workspaceRoot,
    ],
  );

  const browseWorkspaceAndRefreshProjects = useCallback(() => {
    void (async () => {
      const root = (await pickWorkspaceFolder()) || "";
      if (!root) return;
      try {
        const list = await projectsScan(root);
        setProjects(list);
      } catch (e) {
        setStackProjectError(String(e));
      }
    })();
  }, [pickWorkspaceFolder, setProjects, setStackProjectError]);

  const openCustomModal = useCallback(() => {
    setStackProjectId("custom");
    setStackProjectError(null);
    setStackProjectFilter("");
    setStackProjectSelected(null);
    setCustomOpen(true);
  }, [
    setCustomOpen,
    setStackProjectError,
    setStackProjectFilter,
    setStackProjectId,
    setStackProjectSelected,
  ]);

  const filteredStackProjects = useMemo(() => {
    const q = stackProject.filter.trim().toLowerCase();
    const base = projects;
    if (!q) return base;
    return base.filter((p) => (p.name || "").toLowerCase().includes(q) || (p.path || "").toLowerCase().includes(q));
  }, [projects, stackProject.filter]);

  const createProjectFromDashboard = useCallback(async () => {
    const root = workspaceRoot.trim() || (await pickWorkspaceFolder()) || "";
    if (!root) {
      setStackProjectError("Workspace manquant.");
      return;
    }
    setStackProjectError(null);
    setStackProjectBusy(true);
    try {
      const created = await projectCreateDir(root, stackProject.createName);
      setProjects([created, ...projects]);
      setStackProjectSelected(created.path);
      setStackProjectFilter("");
    } catch (e) {
      setStackProjectError(String(e));
    } finally {
      setStackProjectBusy(false);
    }
  }, [
    pickWorkspaceFolder,
    projects,
    setProjects,
    setStackProjectBusy,
    setStackProjectError,
    setStackProjectFilter,
    setStackProjectSelected,
    stackProject.createName,
    workspaceRoot,
  ]);

  const startStackInProject = useCallback(async () => {
    const sp = useDashboardStore.getState().stackProject;
    if (!sp.id) return;
    const stackId = sp.id;
    const root = workspaceRoot.trim() || (await pickWorkspaceFolder()) || "";
    if (!root) {
      setStackProjectError("Workspace manquant.");
      return;
    }
    const target = projects.find((p) => p.path === sp.selected) ?? null;
    if (!target) {
      setStackProjectError("Sélectionne un projet.");
      return;
    }

    const key = target.path;
    const phpVersion = ((): ProjectComposeConfig["phpVersion"] => {
      const v = (customConfig.php_version ?? "8.3").trim();
      if (v === "7.4" || v === "8.0" || v === "8.1" || v === "8.2" || v === "8.3") return v;
      return "8.3";
    })();

    const usingStandardPorts = stackId === "custom" ? customConfig.use_standard_ports : false;

    const cfg: ProjectComposeConfig = {
      stackPreset:
        stackId === "custom"
          ? customConfig.web === "apache"
            ? "lamp"
            : "lemp"
          : stackId,
      phpVersion: stackId === "custom" ? phpVersion : "8.3",
      nodeVersion: "20",
      includeMysql:
        stackId === "custom"
          ? customConfig.db === "mysql"
          : stackId === "lamp",
      includeMariaDb: stackId === "custom" ? customConfig.db === "mariadb" : stackId === "lemp",
      includePostgres: stackId === "custom" ? customConfig.db === "postgres" : stackId === "node_postgres",
      includeRedis: stackId === "custom" ? customConfig.include_redis : stackId === "node_postgres",
      includeMailpit: stackId === "custom" ? customConfig.include_mailpit : false,
      webPort: usingStandardPorts ? 80 : suggestedPort(key, 8000, 8999),
      dbPort: usingStandardPorts ? (customConfig.db === "postgres" ? 5432 : 3306) : suggestedPort(key + ":db", 33060, 33999),
      phpmyadminPort: usingStandardPorts ? 8080 : suggestedPort(key + ":phpmyadmin", 8080, 8999),
      redisPort: usingStandardPorts ? 6379 : suggestedPort(key + ":redis", 63790, 63999),
      mailpitHttpPort: usingStandardPorts ? 8025 : suggestedPort(key + ":mailpit:http", 8025, 8999),
      mailpitSmtpPort: usingStandardPorts ? 1025 : suggestedPort(key + ":mailpit:smtp", 1025, 1999),
    };

    const proxyAllowed = settings.proxyMode !== "off" && !!baseDomainNormalized;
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
          setStackProjectError("Proxy forcé: démarre le proxy dans Paramètres.");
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
            setStackProjectError("SSL requis: lance “Installer CA + Cert” dans Paramètres.");
            return;
          }
        }
      } catch (e) {
        if (settings.proxyMode === "auto") {
          proxyEnabled = false;
          effectiveSslEnabled = false;
          pushToast({ title: "SSL indisponible", description: "Diagnostic mkcert impossible. Fallback sur localhost.", variant: "secondary" });
        } else {
          setStackProjectError(String(e));
          return;
        }
      }
    }

    if (proxyEnabled && settings.manageHosts) {
      const slug = slugifyForHost(target.name || target.path);
      const next: HostsEntry[] = [
        { ip: "127.0.0.1", host: `${slug}.${baseDomainNormalized}` },
        ...(cfg.includeMysql || cfg.includeMariaDb ? ([{ ip: "127.0.0.1", host: `pma.${baseDomainNormalized}` }] as HostsEntry[]) : []),
        ...(cfg.includeMailpit ? ([{ ip: "127.0.0.1", host: `mail.${slug}.${baseDomainNormalized}` }] as HostsEntry[]) : []),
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
          setStackProjectError(r.requires_admin ? `Admin requis.\n${r.message}` : r.message);
          return;
        }
      } else {
        saveManagedHostsEntries(merged);
      }
    }

    const bundle = composeForProject(
      target,
      cfg,
      proxyEnabled
        ? {
            enabled: true,
            baseDomain: settings.baseDomain,
            sslEnabled: effectiveSslEnabled,
            exposeDbPorts: settings.exposeDbPorts,
          }
        : undefined,
    );
    setStackProjectError(null);
    setStackProjectBusy(true);
    openProgress(
      `Stack ${stackId.toUpperCase()} → ${target.name}`,
      "Génération du compose et démarrage… Docker peut télécharger des images la première fois.",
    );
    try {
      await projectWriteFiles(root, target.path, [
        { relative_path: "docker-compose.devengine.yml", content: bundle.content },
        ...bundle.files,
      ]);
      const res = await projectComposeUp(root, target.path);
      await refreshContainers();
      await refreshProjects();
      closeStackProject();
      if (stackId === "custom") setCustomOpen(false);
      pushToast({
        title: "Stack démarrée",
        description: stackStartedToastSummary(cfg),
        variant: res.ok ? "default" : "destructive",
      });
    } catch (e) {
      const msg = String(e);
      setStackProjectError(msg);
      pushToast({ title: "Erreur stack", description: msg, variant: "destructive" });
    } finally {
      setStackProjectBusy(false);
      closeProgress();
    }
  }, [
    closeStackProject,
    closeProgress,
    customConfig.db,
    customConfig.include_mailpit,
    customConfig.include_redis,
    customConfig.php_version,
    customConfig.use_standard_ports,
    customConfig.web,
    baseDomainNormalized,
    openProgress,
    pickWorkspaceFolder,
    projects,
    pushToast,
    refreshContainers,
    refreshProjects,
    setStackProjectBusy,
    setStackProjectError,
    settings.baseDomain,
    settings.exposeDbPorts,
    settings.manageHosts,
    settings.proxyMode,
    settings.sslEnabled,
    setCustomOpen,
    workspaceRoot,
  ]);

  useEffect(() => {
    void refreshContainers();
  }, [refreshContainers]);

  useEffect(() => {
    void refreshProjects();
  }, [refreshProjects]);

  const runningContainers = useMemo(
    () => containers.filter((c) => (c.state ?? "").toLowerCase() === "running"),
    [containers],
  );
  const stoppedContainers = useMemo(() => containers.length - runningContainers.length, [containers.length, runningContainers.length]);
  const totalProjects = projects.length;
  const projectsWithCompose = useMemo(() => projects.filter((p) => p.has_compose).length, [projects]);

  const composeLabelToName = (p: string) => {
    if (p === "devengine_lamp") return "LAMP Stack";
    if (p === "devengine_lemp") return "LEMP Stack";
    if (p === "devengine_node_postgres") return "Node + Postgres";
    if (p === "devengine_custom") return "Stack personnalisée";
    return p;
  };

  const serviceGroups = useMemo(() => {
    const groups = new Map<string, DockerContainerItem[]>();
    for (const c of containers) {
      const project = c.labels?.["com.docker.compose.project"] || "standalone";
      const list = groups.get(project) ?? [];
      list.push(c);
      groups.set(project, list);
    }

    const items = [...groups.entries()]
      .map(([project, list]) => {
        const sorted = [...list].sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id));
        const running = sorted.filter((c) => (c.state ?? "").toLowerCase() === "running").length;
        const any = sorted.length;
        const isDevengine = project.startsWith("devengine_");
        return {
          project,
          title: project === "standalone" ? "Autres conteneurs" : composeLabelToName(project),
          containers: sorted,
          running,
          any,
          isDevengine,
        };
      })
      .filter((g) => g.any > 0);

    const rank = (project: string) => {
      if (project === "devengine_lamp") return 0;
      if (project === "devengine_lemp") return 1;
      if (project === "devengine_node_postgres") return 2;
      if (project === "devengine_custom") return 3;
      if (project === "standalone") return 999;
      return 100;
    };

    items.sort((a, b) => {
      const ra = rank(a.project);
      const rb = rank(b.project);
      if (ra !== rb) return ra - rb;
      if (a.isDevengine !== b.isDevengine) return a.isDevengine ? -1 : 1;
      return a.title.localeCompare(b.title);
    });

    return items;
  }, [containers]);

  const runAction = (id: string, action: "start" | "stop" | "restart") => {
    setContainersError(null);
    setContainerBusy(id);
    void (async () => {
      try {
        const title = containers.find((c) => c.id === id)?.name || id.slice(0, 12);
        await dockerContainerAction(id, action);
        await refreshContainers();
        pushToast({
          title: `Service: ${action}`,
          description: title,
          variant: "default",
        });
      } catch (e) {
        setContainersError(String(e));
        pushToast({
          title: "Erreur service",
          description: String(e),
          variant: "destructive",
        });
      } finally {
        setContainerBusy(null);
      }
    })();
  };

  const stackInfo = useMemo(() => {
    const projectName = (id: StackId) => `devengine_${id}`;
    const byId: Record<StackId, { any: number; running: number }> = {
      lamp: { any: 0, running: 0 },
      lemp: { any: 0, running: 0 },
      node_postgres: { any: 0, running: 0 },
      custom: { any: 0, running: 0 },
    };
    for (const c of containers) {
      const p = c.labels?.["com.docker.compose.project"];
      const state = (c.state ?? "").toLowerCase();
      if (p === projectName("lamp")) {
        byId.lamp.any += 1;
        if (state === "running") byId.lamp.running += 1;
      } else if (p === projectName("lemp")) {
        byId.lemp.any += 1;
        if (state === "running") byId.lemp.running += 1;
      } else if (p === projectName("node_postgres")) {
        byId.node_postgres.any += 1;
        if (state === "running") byId.node_postgres.running += 1;
      } else if (p === projectName("custom")) {
        byId.custom.any += 1;
        if (state === "running") byId.custom.running += 1;
      }
    }
    return byId;
  }, [containers]);

  const quickStackInfo = useMemo(
    () => ({
      lamp: stackInfo.lamp,
      lemp: stackInfo.lemp,
      node_postgres: stackInfo.node_postgres,
    }),
    [stackInfo.lamp, stackInfo.lemp, stackInfo.node_postgres],
  );

  const startQuickStack = (id: QuickStackId) => {
    if (!dockerReady) return;
    openProgress(
      `Stack ${id.toUpperCase()}`,
      "Démarrage en cours… Docker peut télécharger des images la première fois.",
    );
    setQuickStackBusy(id);
    void (async () => {
      try {
        const res = await quickStackUp(id);
        await refreshContainers();
        pushToast({
          title: "Stack démarrée",
          description: res.message,
          variant: "default",
        });
      } catch (e) {
        pushToast({
          title: "Erreur stack",
          description: String(e),
          variant: "destructive",
        });
      } finally {
        setQuickStackBusy(null);
        closeProgress();
      }
    })();
  };

  const stopQuickStack = (id: QuickStackId) => {
    if (!dockerReady) return;
    openProgress(`Stack ${id.toUpperCase()}`, "Arrêt en cours…");
    setQuickStackBusy(id);
    void (async () => {
      try {
        const res = await quickStackDown(id);
        await refreshContainers();
        pushToast({ title: "Stack arrêtée", description: res.message, variant: "default" });
      } catch (e) {
        pushToast({ title: "Erreur stack", description: String(e), variant: "destructive" });
      } finally {
        setQuickStackBusy(null);
        closeProgress();
      }
    })();
  };

  const quickStackContainers = useMemo(() => {
    if (!quickStackDetails.id) return [];
    const project = `devengine_${quickStackDetails.id}`;
    return containers
      .filter((c) => c.labels?.["com.docker.compose.project"] === project)
      .sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id));
  }, [containers, quickStackDetails.id]);

  const startCustomStack = () => {
    if (!dockerReady) return;
    if (stackProject.id !== "custom") setStackProjectId("custom");
    void startStackInProject();
  };

  const stopCustomStack = () => {
    if (!dockerReady) return;
    setQuickStackBusy("custom");
    openProgress("Stack personnalisée", "Arrêt en cours…");
    void (async () => {
      try {
        const root = workspaceRoot.trim() || (await pickWorkspaceFolder()) || "";
        if (root && stackProject.selected) {
          const target = projects.find((p) => p.path === stackProject.selected) ?? null;
          if (!target) {
            setStackProjectError("Sélectionne un projet.");
            return;
          }
          const res = await projectComposeDown(root, target.path);
          await refreshContainers();
          await refreshProjects();
          setCustomOpen(false);
          pushToast({ title: "Stack arrêtée", description: res.message, variant: res.ok ? "default" : "destructive" });
          return;
        }
        const res = await quickStackCustomDown();
        await refreshContainers();
        pushToast({ title: "Stack arrêtée", description: res.message, variant: "default" });
      } catch (e) {
        pushToast({ title: "Erreur arrêt stack", description: String(e), variant: "destructive" });
      } finally {
        setQuickStackBusy(null);
        closeProgress();
      }
    })();
  };

  return (
    <div className="space-y-6">
      {/* Header avec Quick Stats */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-muted-foreground mt-1">
            Gérez vos environnements de développement local
          </p>
        </div>
        <div className="flex gap-3">
          <Button size="lg" className="gap-2" onClick={openCustomModal}>
            <Plus className="h-4 w-4" />
            Nouveau projet
          </Button>
        </div>
      </div>

      {/* Docker Status Banner */}
      {!dockerReady && (
        <div className="relative overflow-hidden rounded-lg border border-destructive/50 bg-destructive/10 p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-destructive/20">
              <Zap className="h-5 w-5 text-destructive" />
            </div>
            <div className="flex-1">
              <h3 className="font-semibold text-destructive">Docker n'est pas détecté</h3>
              <p className="text-sm text-muted-foreground">
                Activez Docker via WSL2 pour démarrer vos services et projets
              </p>
            </div>
            <Button variant="destructive">Installer Docker</Button>
          </div>
        </div>
      )}

      {containersError ? (
        <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm">
          <div className="font-medium">Erreur Docker</div>
          <div className="mt-2 whitespace-pre-wrap break-words text-muted-foreground">{containersError}</div>
        </div>
      ) : null}

      {projectsError ? (
        <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm">
          <div className="font-medium">Erreur projets</div>
          <div className="mt-2 whitespace-pre-wrap break-words text-muted-foreground">{projectsError}</div>
        </div>
      ) : null}

      {/* Stats Cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card className="relative overflow-hidden">
          <div className="absolute right-0 top-0 h-20 w-20 translate-x-8 -translate-y-8 rounded-full bg-blue-500/10" />
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2">
              <Activity className="h-4 w-4" />
              Projets actifs
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">
              {projectsWithCompose}
              <span className="text-lg text-muted-foreground">/{totalProjects}</span>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <TrendingUp className="h-3 w-3 text-muted-foreground" />
              <span className="text-xs text-muted-foreground">
                {projectsLoading ? "Scan..." : workspaceRoot.trim() ? "Basé sur le workspace" : "Workspace non défini"}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card className="relative overflow-hidden">
          <div className="absolute right-0 top-0 h-20 w-20 translate-x-8 -translate-y-8 rounded-full bg-green-500/10" />
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2">
              <Zap className="h-4 w-4" />
              Services actifs
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{runningContainers.length}</div>
            <div className="mt-2">
              <Badge variant="outline" className="text-xs">
                {containersLoading ? "Chargement..." : `${containers.length} conteneurs détectés`}
              </Badge>
            </div>
          </CardContent>
        </Card>

        <Card className="relative overflow-hidden">
          <div className="absolute right-0 top-0 h-20 w-20 translate-x-8 -translate-y-8 rounded-full bg-orange-500/10" />
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2">
              <Activity className="h-4 w-4" />
              Conteneurs arrêtés
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{stoppedContainers}</div>
            <div className="mt-2 text-xs text-muted-foreground">{dockerReady ? "Basé sur Docker" : "Docker requis"}</div>
          </CardContent>
        </Card>

        <Card className="relative overflow-hidden">
          <div className="absolute right-0 top-0 h-20 w-20 translate-x-8 -translate-y-8 rounded-full bg-purple-500/10" />
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2">
              <Box className="h-4 w-4" />
              Compose prêts
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{projectsWithCompose}</div>
            <div className="mt-2 text-xs text-muted-foreground">Projets avec docker-compose.devengine.yml</div>
          </CardContent>
        </Card>
      </div>

      {/* Services Grid */}
      <div className="grid gap-4 lg:grid-cols-3">
        {/* Services actifs */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <div className="flex items-center justify-between gap-3">
              <div>
                <CardTitle>Services</CardTitle>
                <CardDescription className="mt-1">Vue conteneurs par stack/projet</CardDescription>
              </div>
              <Button variant="outline" size="sm" onClick={onOpenServices}>
                Ouvrir Services
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {serviceGroups.length ? (
              <div className="space-y-3">
                {serviceGroups.map((g) => {
                  const open = servicesExpanded[g.project] ?? (g.project.startsWith("devengine_") && g.running > 0);
                  return (
                    <div key={g.project} className="rounded-lg border">
                      <button
                        type="button"
                        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-muted/40"
                        onClick={() => setServiceExpanded(g.project, !open)}
                      >
                        <div className="flex items-center gap-3">
                          {open ? (
                            <ChevronDown className="h-4 w-4 text-muted-foreground" />
                          ) : (
                            <ChevronRight className="h-4 w-4 text-muted-foreground" />
                          )}
                          <div>
                            <div className="font-semibold">{g.title}</div>
                            <div className="text-xs text-muted-foreground">{g.project === "standalone" ? "Sans docker-compose" : g.project}</div>
                          </div>
                        </div>
                        <Badge
                          variant={g.running > 0 ? "default" : "secondary"}
                          className={g.running > 0 ? "bg-green-500 hover:bg-green-600" : ""}
                        >
                          {g.running}/{g.any}
                        </Badge>
                      </button>

                      {open ? (
                        <div className="border-t px-4 py-3">
                          <div className="space-y-2">
                            {g.containers.map((c) => {
                              const state = (c.state ?? "").toLowerCase();
                              const isRunning = state === "running";
                              const title = c.name || c.id.slice(0, 12);
                              const busy = containerBusy === c.id;
                              return (
                                <div key={c.id} className="flex items-center justify-between gap-3 rounded-lg border bg-card p-3">
                                  <div className="flex min-w-0 items-center gap-3">
                                    <div
                                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                                        isRunning ? "bg-green-500/10" : "bg-secondary"
                                      }`}
                                    >
                                      <Database className={`h-4 w-4 ${isRunning ? "text-green-500" : "text-muted-foreground"}`} />
                                    </div>
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-2">
                                        <span className="truncate font-medium">{title}</span>
                                        <div className="flex items-center gap-1">
                                          <Circle className={`h-2 w-2 fill-current ${isRunning ? "text-green-500" : "text-gray-400"}`} />
                                          <span className={`text-xs ${isRunning ? "text-green-500" : "text-muted-foreground"}`}>
                                            {isRunning ? "Actif" : c.state ?? "Arrêté"}
                                          </span>
                                        </div>
                                      </div>
                                      <div className="mt-1 truncate text-xs text-muted-foreground">{c.image}</div>
                                    </div>
                                  </div>

                                  <div className="flex gap-2">
                                    {isRunning ? (
                                      <>
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          disabled={!dockerReady || busy}
                                          onClick={() => runAction(c.id, "restart")}
                                          className="gap-2"
                                        >
                                          <RotateCw className="h-4 w-4" />
                                          Restart
                                        </Button>
                                        <Button
                                          size="sm"
                                          variant="destructive"
                                          disabled={!dockerReady || busy}
                                          onClick={() => runAction(c.id, "stop")}
                                          className="gap-2"
                                        >
                                          <Square className="h-4 w-4" />
                                          Stop
                                        </Button>
                                      </>
                                    ) : (
                                      <Button size="sm" disabled={!dockerReady || busy} onClick={() => runAction(c.id, "start")} className="gap-2">
                                        <Play className="h-4 w-4" />
                                        Start
                                      </Button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-lg border bg-muted/20 p-3 text-sm text-muted-foreground">Aucun conteneur détecté.</div>
            )}
          </CardContent>
        </Card>

        {/* Stacks rapides */}
        <Card>
          <CardHeader>
            <CardTitle>Stacks rapides</CardTitle>
            <CardDescription>Démarrez des environnements préconfigurés</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <button
              disabled={!dockerReady || quickStackBusy !== null}
              className={`group w-full rounded-lg border bg-gradient-to-br from-blue-500/10 to-blue-600/5 p-4 text-left transition-all hover:border-blue-500/50 hover:shadow-md disabled:opacity-50 ${
                stackInfo.lamp.running > 0 ? "border-blue-500/40 ring-1 ring-blue-500/20" : ""
              }`}
              onClick={() => {
                if (stackInfo.lamp.running > 0) {
                  openQuickStackDetails("lamp");
                } else {
                  openStackProjectModal("lamp");
                }
              }}
            >
              <div className="flex items-center gap-3">
                <Database className="h-8 w-8 text-blue-500" />
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <h4 className="font-semibold">LAMP Stack</h4>
                    <Badge variant={stackInfo.lamp.running > 0 ? "default" : "secondary"}>
                      {quickStackBusy === "lamp"
                        ? "..."
                        : stackInfo.lamp.running > 0
                          ? `Actif (${stackInfo.lamp.running})`
                          : "Inactif"}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Apache + MySQL + PHP
                  </p>
                </div>
              </div>
            </button>

            <button
              disabled={!dockerReady || quickStackBusy !== null}
              className={`group w-full rounded-lg border bg-gradient-to-br from-green-500/10 to-green-600/5 p-4 text-left transition-all hover:border-green-500/50 hover:shadow-md disabled:opacity-50 ${
                stackInfo.lemp.running > 0 ? "border-green-500/40 ring-1 ring-green-500/20" : ""
              }`}
              onClick={() => {
                if (stackInfo.lemp.running > 0) {
                  openQuickStackDetails("lemp");
                } else {
                  openStackProjectModal("lemp");
                }
              }}
            >
              <div className="flex items-center gap-3">
                <Waves className="h-8 w-8 text-green-500" />
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <h4 className="font-semibold">LEMP Stack</h4>
                    <Badge variant={stackInfo.lemp.running > 0 ? "default" : "secondary"}>
                      {quickStackBusy === "lemp"
                        ? "..."
                        : stackInfo.lemp.running > 0
                          ? `Actif (${stackInfo.lemp.running})`
                          : "Inactif"}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Nginx + MariaDB + PHP
                  </p>
                </div>
              </div>
            </button>

            <button
              disabled={!dockerReady || quickStackBusy !== null}
              className={`group w-full rounded-lg border bg-gradient-to-br from-purple-500/10 to-purple-600/5 p-4 text-left transition-all hover:border-purple-500/50 hover:shadow-md disabled:opacity-50 ${
                stackInfo.node_postgres.running > 0 ? "border-purple-500/40 ring-1 ring-purple-500/20" : ""
              }`}
              onClick={() => {
                if (stackInfo.node_postgres.running > 0) {
                  openQuickStackDetails("node_postgres");
                } else {
                  openStackProjectModal("node_postgres");
                }
              }}
            >
              <div className="flex items-center gap-3">
                <Terminal className="h-8 w-8 text-purple-500" />
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <h4 className="font-semibold">Node + Postgres</h4>
                    <Badge variant={stackInfo.node_postgres.running > 0 ? "default" : "secondary"}>
                      {quickStackBusy === "node_postgres"
                        ? "..."
                        : stackInfo.node_postgres.running > 0
                          ? `Actif (${stackInfo.node_postgres.running})`
                          : "Inactif"}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Node.js + PostgreSQL + Redis
                  </p>
                </div>
              </div>
            </button>

            <button
              disabled={!dockerReady || quickStackBusy !== null}
              className="group w-full rounded-lg border bg-gradient-to-br from-muted/40 to-muted/10 p-4 text-left transition-all hover:border-primary/30 hover:shadow-md disabled:opacity-50"
              onClick={() => {
                setStackProjectId("custom");
                setStackProjectError(null);
                setStackProjectFilter("");
                setStackProjectSelected(null);
                setCustomOpen(true);
              }}
            >
              <div className="flex items-center gap-3">
                <Plus className="h-8 w-8 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-3">
                    <h4 className="font-semibold">Stack personnalisée</h4>
                    <Badge variant={stackInfo.custom.running > 0 ? "default" : "secondary"}>
                      {quickStackBusy === "custom"
                        ? "..."
                        : stackInfo.custom.running > 0
                          ? `Actif (${stackInfo.custom.running})`
                          : "Inactif"}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Choisissez web, DB, Redis, Mailpit…
                  </p>
                </div>
              </div>
            </button>
          </CardContent>
        </Card>
      </div>

      <ProgressDialog open={progress.open} title={progress.title} detail={progress.detail} onClose={closeProgress} />

      <StackProjectDialog
        open={stackProject.open}
        dockerReady={dockerReady}
        stackProjectBusy={stackProject.busy}
        stackProjectId={stackProject.id}
        stackProjectError={stackProject.error}
        stackProjectFilter={stackProject.filter}
        stackProjectSelected={stackProject.selected}
        stackProjectCreateName={stackProject.createName}
        workspaceRoot={workspaceRoot}
        filteredStackProjects={filteredStackProjects}
        displayPath={displayPath}
        onOpenChange={(open) => {
          if (!open) closeStackProject();
        }}
        onFilterChange={setStackProjectFilter}
        onSelectProject={setStackProjectSelected}
        onCreateNameChange={setStackProjectCreateName}
        onBrowseWorkspace={browseWorkspaceAndRefreshProjects}
        onCreateProject={() => void createProjectFromDashboard()}
        onCancel={closeStackProject}
        onStart={() => void startStackInProject()}
      />

      <CustomStackDialog
        open={customOpen}
        dockerReady={dockerReady}
        quickStackBusy={quickStackBusy !== null}
        stackProjectBusy={stackProject.busy}
        runningCount={stackInfo.custom.running}
        customConfig={customConfig}
        workspaceRoot={workspaceRoot}
        stackProjectError={stackProject.error}
        stackProjectFilter={stackProject.filter}
        stackProjectSelected={stackProject.selected}
        stackProjectCreateName={stackProject.createName}
        filteredStackProjects={filteredStackProjects}
        displayPath={displayPath}
        onOpenChange={setCustomOpen}
        onConfigChange={(next) => setCustomConfig(next)}
        onBrowseWorkspace={browseWorkspaceAndRefreshProjects}
        onFilterChange={setStackProjectFilter}
        onSelectProject={setStackProjectSelected}
        onCreateNameChange={setStackProjectCreateName}
        onCreateProject={() => void createProjectFromDashboard()}
        onStop={stopCustomStack}
        onStart={startCustomStack}
      />

      <QuickStackDetailsDialog
        open={quickStackDetails.open}
        dockerReady={dockerReady}
        quickStackBusy={quickStackBusy !== null}
        quickStackDetailsId={quickStackDetails.id}
        stackInfo={quickStackInfo}
        quickStackContainers={quickStackContainers}
        containerBusy={containerBusy}
        onOpenChange={(open) => {
          if (!open) closeQuickStackDetails();
        }}
        onStop={stopQuickStack}
        onStart={startQuickStack}
        onContainerAction={runAction}
      />
    </div>
  );
}
