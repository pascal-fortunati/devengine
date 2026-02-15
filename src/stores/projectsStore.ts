import type { DockerContainerItem } from "@/lib/docker";
import type { ProjectItem } from "@/lib/projects";
import type { ProjectComposeConfig } from "@/lib/projectCompose";
import { create } from "zustand";

export type ProjectTab = "overview" | "resources" | "logs" | "advanced";

type ContainerStats = { cpu_percent: number; mem_usage: number; mem_limit: number };

type ProjectsStore = {
  rootPath: string;
  setRootPath: (path: string) => void;

  scanLoading: boolean;
  scanError: string | null;
  setScanLoading: (loading: boolean) => void;
  setScanError: (error: string | null) => void;

  projects: ProjectItem[];
  setProjects: (projects: ProjectItem[]) => void;
  markProjectHasCompose: (projectPath: string, hasCompose: boolean) => void;

  selectedPath: string | null;
  setSelectedPath: (path: string | null) => void;

  tab: ProjectTab;
  setTab: (tab: ProjectTab) => void;

  containers: DockerContainerItem[];
  containersError: string | null;
  setContainers: (containers: DockerContainerItem[]) => void;
  setContainersError: (error: string | null) => void;

  diskBytesByPath: Record<string, number>;
  diskBusyPath: string | null;
  setDiskBusyPath: (path: string | null) => void;
  setDiskBytesForPath: (projectPath: string, bytes: number) => void;

  statsBusy: boolean;
  statsError: string | null;
  statsById: Record<string, ContainerStats>;
  setStatsBusy: (busy: boolean) => void;
  setStatsError: (error: string | null) => void;
  setStatsById: (statsById: Record<string, ContainerStats>) => void;

  logsContainerId: string | null;
  logsTextById: Record<string, string>;
  logsError: string | null;
  logsModalOpen: boolean;
  setLogsContainerId: (id: string | null) => void;
  setLogsError: (error: string | null) => void;
  setLogsModalOpen: (open: boolean) => void;
  setLogsText: (containerId: string, text: string) => void;
  appendLogsText: (containerId: string, chunk: string) => void;
  clearLogsText: (containerId: string) => void;

  cfgByPath: Record<string, ProjectComposeConfig>;
  setCfgForPath: (projectPath: string, cfg: ProjectComposeConfig) => void;
  patchCfgForPath: (projectPath: string, patch: Partial<ProjectComposeConfig>) => void;
  ensureDefaultCfg: (projectPath: string, cfg: ProjectComposeConfig) => void;

  composeCurrentByPath: Record<string, string>;
  composeBusyPath: string | null;
  composeFileErrorByPath: Record<string, string | null>;
  setComposeBusyPath: (path: string | null) => void;
  setComposeCurrentForPath: (projectPath: string, text: string) => void;
  setComposeFileErrorForPath: (projectPath: string, error: string | null) => void;

  composeViewOpen: boolean;
  composeViewMode: "current" | "generated";
  setComposeViewOpen: (open: boolean) => void;
  setComposeViewMode: (mode: "current" | "generated") => void;
};

function getInitialRootPath() {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem("devengine.workspaceRoot") ?? "";
}

function persistRootPath(path: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem("devengine.workspaceRoot", path);
  } catch {
    window.localStorage.removeItem("devengine.workspaceRoot");
  }
}

export const useProjectsStore = create<ProjectsStore>((set) => ({
  rootPath: getInitialRootPath(),
  setRootPath: (rootPath) => {
    persistRootPath(rootPath);
    set({ rootPath });
  },

  scanLoading: false,
  scanError: null,
  setScanLoading: (scanLoading) => set({ scanLoading }),
  setScanError: (scanError) => set({ scanError }),

  projects: [],
  setProjects: (projects) => set({ projects }),
  markProjectHasCompose: (projectPath, hasCompose) =>
    set((cur) => ({
      projects: cur.projects.map((p) => (p.path === projectPath ? { ...p, has_compose: hasCompose } : p)),
    })),

  selectedPath: null,
  setSelectedPath: (selectedPath) => set({ selectedPath }),

  tab: "overview",
  setTab: (tab) => set({ tab }),

  containers: [],
  containersError: null,
  setContainers: (containers) => set({ containers }),
  setContainersError: (containersError) => set({ containersError }),

  diskBytesByPath: {},
  diskBusyPath: null,
  setDiskBusyPath: (diskBusyPath) => set({ diskBusyPath }),
  setDiskBytesForPath: (projectPath, bytes) =>
    set((cur) => ({ diskBytesByPath: { ...cur.diskBytesByPath, [projectPath]: bytes } })),

  statsBusy: false,
  statsError: null,
  statsById: {},
  setStatsBusy: (statsBusy) => set({ statsBusy }),
  setStatsError: (statsError) => set({ statsError }),
  setStatsById: (statsById) => set({ statsById }),

  logsContainerId: null,
  logsTextById: {},
  logsError: null,
  logsModalOpen: false,
  setLogsContainerId: (logsContainerId) => set({ logsContainerId }),
  setLogsError: (logsError) => set({ logsError }),
  setLogsModalOpen: (logsModalOpen) => set({ logsModalOpen }),
  setLogsText: (containerId, text) =>
    set((cur) => ({ logsTextById: { ...cur.logsTextById, [containerId]: text } })),
  appendLogsText: (containerId, chunk) =>
    set((cur) => {
      const prevText = cur.logsTextById[containerId] ?? "";
      const merged = (prevText + chunk).slice(-200_000);
      return { logsTextById: { ...cur.logsTextById, [containerId]: merged } };
    }),
  clearLogsText: (containerId) =>
    set((cur) => ({ logsTextById: { ...cur.logsTextById, [containerId]: "" } })),

  cfgByPath: {},
  setCfgForPath: (projectPath, cfg) => set((cur) => ({ cfgByPath: { ...cur.cfgByPath, [projectPath]: cfg } })),
  patchCfgForPath: (projectPath, patch) =>
    set((cur) => {
      const prev = cur.cfgByPath[projectPath];
      if (!prev) return cur;
      return { cfgByPath: { ...cur.cfgByPath, [projectPath]: { ...prev, ...patch } } };
    }),
  ensureDefaultCfg: (projectPath, cfg) =>
    set((cur) => {
      if (cur.cfgByPath[projectPath]) return cur;
      return { cfgByPath: { ...cur.cfgByPath, [projectPath]: cfg } };
    }),

  composeCurrentByPath: {},
  composeBusyPath: null,
  composeFileErrorByPath: {},
  setComposeBusyPath: (composeBusyPath) => set({ composeBusyPath }),
  setComposeCurrentForPath: (projectPath, text) =>
    set((cur) => ({ composeCurrentByPath: { ...cur.composeCurrentByPath, [projectPath]: text } })),
  setComposeFileErrorForPath: (projectPath, error) =>
    set((cur) => ({ composeFileErrorByPath: { ...cur.composeFileErrorByPath, [projectPath]: error } })),

  composeViewOpen: false,
  composeViewMode: "current",
  setComposeViewOpen: (composeViewOpen) => set({ composeViewOpen }),
  setComposeViewMode: (composeViewMode) => set({ composeViewMode }),
}));
