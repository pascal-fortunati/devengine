import type { DockerContainerItem } from "@/lib/docker";
import { create } from "zustand";

type LogsState = {
  open: boolean;
  containerId: string | null;
  content: string;
  loading: boolean;
};

type DeleteState = {
  open: boolean;
  containerId: string | null;
  title: string | null;
  project: string | null;
  count: number | null;
};

type ServicesStore = {
  containers: DockerContainerItem[];
  containersLoading: boolean;
  containersError: string | null;
  dockerReady: boolean;
  containerBusy: string | null;
  containerSearch: string;
  servicesExpanded: Record<string, boolean>;
  logs: LogsState;
  del: DeleteState;

  setContainers: (next: DockerContainerItem[]) => void;
  setContainersLoading: (loading: boolean) => void;
  setContainersError: (error: string | null) => void;
  setDockerReady: (ready: boolean) => void;
  setContainerBusy: (id: string | null) => void;
  setContainerSearch: (value: string) => void;

  setServiceExpanded: (project: string, expanded: boolean) => void;
  toggleServiceExpanded: (project: string) => void;

  openLogs: (containerId: string) => void;
  closeLogs: () => void;
  setLogsContent: (content: string) => void;
  setLogsLoading: (loading: boolean) => void;

  openDelete: (containerId: string, title: string, project: string, count: number) => void;
  closeDelete: () => void;
};

export const useServicesStore = create<ServicesStore>((set) => ({
  containers: [],
  containersLoading: false,
  containersError: null,
  dockerReady: true,
  containerBusy: null,
  containerSearch: "",
  servicesExpanded: {},
  logs: { open: false, containerId: null, content: "", loading: false },
  del: { open: false, containerId: null, title: null, project: null, count: null },

  setContainers: (containers) => set({ containers }),
  setContainersLoading: (containersLoading) => set({ containersLoading }),
  setContainersError: (containersError) => set({ containersError }),
  setDockerReady: (dockerReady) => set({ dockerReady }),
  setContainerBusy: (containerBusy) => set({ containerBusy }),
  setContainerSearch: (containerSearch) => set({ containerSearch }),

  setServiceExpanded: (project, expanded) => set((cur) => ({ servicesExpanded: { ...cur.servicesExpanded, [project]: expanded } })),
  toggleServiceExpanded: (project) =>
    set((cur) => ({ servicesExpanded: { ...cur.servicesExpanded, [project]: !cur.servicesExpanded[project] } })),

  openLogs: (containerId) => set({ logs: { open: true, containerId, content: "", loading: true } }),
  closeLogs: () => set({ logs: { open: false, containerId: null, content: "", loading: false } }),
  setLogsContent: (content) => set((cur) => ({ logs: { ...cur.logs, content } })),
  setLogsLoading: (loading) => set((cur) => ({ logs: { ...cur.logs, loading } })),

  openDelete: (containerId, title, project, count) => set({ del: { open: true, containerId, title, project, count } }),
  closeDelete: () => set({ del: { open: false, containerId: null, title: null, project: null, count: null } }),
}));