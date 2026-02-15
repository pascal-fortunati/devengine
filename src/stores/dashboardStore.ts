import type { CustomQuickStackConfig, DockerContainerItem } from "@/lib/docker";
import type { ProjectItem } from "@/lib/projects";
import { create } from "zustand";

export type QuickStackId = "lamp" | "lemp" | "node_postgres";
export type StackId = QuickStackId | "custom";

type ProgressState = {
  open: boolean;
  title: string;
  detail: string;
};

type StackProjectState = {
  open: boolean;
  id: StackId | null;
  busy: boolean;
  error: string | null;
  filter: string;
  selected: string | null;
  createName: string;
};

type QuickStackDetailsState = {
  open: boolean;
  id: QuickStackId | null;
};

type DashboardStore = {
  containers: DockerContainerItem[];
  containersLoading: boolean;
  containersError: string | null;
  containerBusy: string | null;
  setContainers: (next: DockerContainerItem[]) => void;
  setContainersLoading: (loading: boolean) => void;
  setContainersError: (error: string | null) => void;
  setContainerBusy: (id: string | null) => void;

  projects: ProjectItem[];
  projectsLoading: boolean;
  projectsError: string | null;
  setProjects: (next: ProjectItem[]) => void;
  setProjectsLoading: (loading: boolean) => void;
  setProjectsError: (error: string | null) => void;

  workspaceRoot: string;
  setWorkspaceRoot: (path: string) => void;

  customConfig: CustomQuickStackConfig;
  setCustomConfig: (next: CustomQuickStackConfig) => void;
  patchCustomConfig: (patch: Partial<CustomQuickStackConfig>) => void;

  progress: ProgressState;
  openProgress: (title: string, detail: string) => void;
  closeProgress: () => void;

  stackProject: StackProjectState;
  openStackProject: (id: StackId) => void;
  closeStackProject: () => void;
  setStackProjectId: (id: StackId | null) => void;
  setStackProjectBusy: (busy: boolean) => void;
  setStackProjectError: (error: string | null) => void;
  setStackProjectFilter: (value: string) => void;
  setStackProjectSelected: (path: string | null) => void;
  setStackProjectCreateName: (value: string) => void;

  customOpen: boolean;
  setCustomOpen: (open: boolean) => void;

  quickStackDetails: QuickStackDetailsState;
  openQuickStackDetails: (id: QuickStackId) => void;
  closeQuickStackDetails: () => void;

  quickStackBusy: StackId | null;
  setQuickStackBusy: (id: StackId | null) => void;

  servicesExpanded: Record<string, boolean>;
  setServiceExpanded: (project: string, expanded: boolean) => void;
};

function getInitialWorkspaceRoot() {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem("devengine.workspaceRoot") ?? "";
}

function getInitialCustomConfig(): CustomQuickStackConfig {
  const defaults: CustomQuickStackConfig = {
    web: "nginx",
    php_version: "8.3",
    db: "mysql",
    include_redis: false,
    include_mailpit: false,
    use_standard_ports: true,
  };
  if (typeof window === "undefined") return defaults;
  try {
    const raw = window.localStorage.getItem("devengine.quickStacks.custom");
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<CustomQuickStackConfig>;
    return { ...defaults, ...parsed };
  } catch {
    return defaults;
  }
}

function persistWorkspaceRoot(path: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem("devengine.workspaceRoot", path);
  } catch {
    window.localStorage.removeItem("devengine.workspaceRoot");
  }
}

function persistCustomConfig(cfg: CustomQuickStackConfig) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem("devengine.quickStacks.custom", JSON.stringify(cfg));
  } catch {
    window.localStorage.removeItem("devengine.quickStacks.custom");
  }
}

export const useDashboardStore = create<DashboardStore>((set, get) => ({
  containers: [],
  containersLoading: false,
  containersError: null,
  containerBusy: null,
  setContainers: (containers) => set({ containers }),
  setContainersLoading: (containersLoading) => set({ containersLoading }),
  setContainersError: (containersError) => set({ containersError }),
  setContainerBusy: (containerBusy) => set({ containerBusy }),

  projects: [],
  projectsLoading: false,
  projectsError: null,
  setProjects: (projects) => set({ projects }),
  setProjectsLoading: (projectsLoading) => set({ projectsLoading }),
  setProjectsError: (projectsError) => set({ projectsError }),

  workspaceRoot: getInitialWorkspaceRoot(),
  setWorkspaceRoot: (workspaceRoot) => {
    persistWorkspaceRoot(workspaceRoot);
    set({ workspaceRoot });
  },

  customConfig: getInitialCustomConfig(),
  setCustomConfig: (customConfig) => {
    persistCustomConfig(customConfig);
    set({ customConfig });
  },
  patchCustomConfig: (patch) => {
    const next = { ...get().customConfig, ...patch };
    persistCustomConfig(next);
    set({ customConfig: next });
  },

  progress: { open: false, title: "", detail: "" },
  openProgress: (title, detail) => set({ progress: { open: true, title, detail } }),
  closeProgress: () => set({ progress: { open: false, title: "", detail: "" } }),

  stackProject: {
    open: false,
    id: null,
    busy: false,
    error: null,
    filter: "",
    selected: null,
    createName: "mon-projet",
  },
  openStackProject: (id) =>
    set((cur) => ({
      stackProject: {
        ...cur.stackProject,
        open: true,
        id,
        busy: false,
        error: null,
        filter: "",
        selected: null,
      },
    })),
  closeStackProject: () =>
    set((cur) => ({
      stackProject: {
        ...cur.stackProject,
        open: false,
        id: null,
        busy: false,
        error: null,
        filter: "",
        selected: null,
      },
    })),
  setStackProjectId: (id) => set((cur) => ({ stackProject: { ...cur.stackProject, id } })),
  setStackProjectBusy: (busy) => set((cur) => ({ stackProject: { ...cur.stackProject, busy } })),
  setStackProjectError: (error) => set((cur) => ({ stackProject: { ...cur.stackProject, error } })),
  setStackProjectFilter: (filter) => set((cur) => ({ stackProject: { ...cur.stackProject, filter } })),
  setStackProjectSelected: (selected) => set((cur) => ({ stackProject: { ...cur.stackProject, selected } })),
  setStackProjectCreateName: (createName) => set((cur) => ({ stackProject: { ...cur.stackProject, createName } })),

  customOpen: false,
  setCustomOpen: (customOpen) => set({ customOpen }),

  quickStackDetails: { open: false, id: null },
  openQuickStackDetails: (id) => set({ quickStackDetails: { open: true, id } }),
  closeQuickStackDetails: () => set({ quickStackDetails: { open: false, id: null } }),

  quickStackBusy: null,
  setQuickStackBusy: (quickStackBusy) => set({ quickStackBusy }),

  servicesExpanded: {},
  setServiceExpanded: (project, expanded) =>
    set((cur) => ({ servicesExpanded: { ...cur.servicesExpanded, [project]: expanded } })),
}));