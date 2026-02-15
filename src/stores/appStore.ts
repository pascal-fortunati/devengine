import { create } from "zustand";

type DockerStatus = "checking" | "ready" | "unavailable";
type ThemePreference = "system" | "light" | "dark";
export type ProxyMode = "auto" | "force" | "off";

type DockerState = {
  status: DockerStatus;
  version: string | null;
  error: string | null;
};

export type AppSettings = {
  baseDomain: string;
  proxyMode: ProxyMode;
  sslEnabled: boolean;
  manageHosts: boolean;
  exposeDbPorts: boolean;
};

function getInitialOnboardingComplete() {
  if (typeof window === "undefined") return false;
  const raw = window.localStorage.getItem("devengine.onboarding_complete");
  return raw === "1";
}

function getInitialThemePreference(): ThemePreference {
  if (typeof window === "undefined") return "system";
  const raw = window.localStorage.getItem("devengine.theme");
  if (raw === "light" || raw === "dark" || raw === "system") return raw;
  return "system";
}

function getInitialSettings(): AppSettings {
  const defaults: AppSettings = {
    baseDomain: "devengine.dev",
    proxyMode: "auto",
    sslEnabled: true,
    manageHosts: true,
    exposeDbPorts: true,
  };
  if (typeof window === "undefined") return defaults;
  try {
    const raw = window.localStorage.getItem("devengine.settings");
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const baseDomain = typeof parsed.baseDomain === "string" && parsed.baseDomain.trim() ? parsed.baseDomain.trim() : defaults.baseDomain;
    const proxyMode = parsed.proxyMode === "auto" || parsed.proxyMode === "force" || parsed.proxyMode === "off" ? parsed.proxyMode : defaults.proxyMode;
    const sslEnabled = typeof parsed.sslEnabled === "boolean" ? parsed.sslEnabled : defaults.sslEnabled;
    const manageHosts = typeof parsed.manageHosts === "boolean" ? parsed.manageHosts : defaults.manageHosts;
    const exposeDbPorts = typeof parsed.exposeDbPorts === "boolean" ? parsed.exposeDbPorts : defaults.exposeDbPorts;
    return { baseDomain, proxyMode, sslEnabled, manageHosts, exposeDbPorts };
  } catch {
    return defaults;
  }
}

type AppState = {
  docker: DockerState;
  setDocker: (docker: DockerState) => void;
  themePreference: ThemePreference;
  setThemePreference: (pref: ThemePreference) => void;
  settings: AppSettings;
  setSettings: (next: AppSettings) => void;
  patchSettings: (patch: Partial<AppSettings>) => void;
  onboardingComplete: boolean;
  setOnboardingComplete: (done: boolean) => void;
};

export const useAppStore = create<AppState>((set) => ({
  docker: { status: "checking", version: null, error: null },
  setDocker: (docker) => set({ docker }),
  themePreference: getInitialThemePreference(),
  setThemePreference: (themePreference) => {
    if (typeof window !== "undefined") window.localStorage.setItem("devengine.theme", themePreference);
    set({ themePreference });
  },
  settings: getInitialSettings(),
  setSettings: (settings) => {
    if (typeof window !== "undefined") window.localStorage.setItem("devengine.settings", JSON.stringify(settings));
    set({ settings });
  },
  patchSettings: (patch) =>
    set((cur) => {
      const settings = { ...cur.settings, ...patch };
      if (typeof window !== "undefined") window.localStorage.setItem("devengine.settings", JSON.stringify(settings));
      return { settings };
    }),
  onboardingComplete: getInitialOnboardingComplete(),
  setOnboardingComplete: (onboardingComplete) => {
    if (typeof window !== "undefined") window.localStorage.setItem("devengine.onboarding_complete", onboardingComplete ? "1" : "0");
    set({ onboardingComplete });
  },
}));