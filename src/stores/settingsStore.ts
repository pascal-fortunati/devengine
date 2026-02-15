import type { MkcertDiagnostics, ProxyStatus } from "@/lib/docker";
import { create } from "zustand";

export type SettingsBusy =
  | null
  | "refresh"
  | "proxy_up"
  | "proxy_down"
  | "proxy_restart"
  | "mkcert_setup"
  | "hosts_test";

type SettingsStore = {
  proxy: ProxyStatus | null;
  mkcert: MkcertDiagnostics | null;
  busy: SettingsBusy;

  setProxy: (proxy: ProxyStatus | null) => void;
  setMkcert: (mkcert: MkcertDiagnostics | null) => void;
  setBusy: (busy: SettingsBusy) => void;
};

export const useSettingsStore = create<SettingsStore>((set) => ({
  proxy: null,
  mkcert: null,
  busy: null,

  setProxy: (proxy) => set({ proxy }),
  setMkcert: (mkcert) => set({ mkcert }),
  setBusy: (busy) => set({ busy }),
}));