import { create } from "zustand";

export type SetupWizardStepId = "wsl2" | "ubuntu" | "docker_wsl" | "proxy" | "ssl_hosts";

function getInitialActiveStepId(): SetupWizardStepId {
  if (typeof window === "undefined") return "wsl2";
  const raw = window.localStorage.getItem("devengine.setupWizard.activeStepId");
  if (raw === "wsl2" || raw === "ubuntu" || raw === "docker_wsl" || raw === "proxy" || raw === "ssl_hosts") return raw;
  return "wsl2";
}

function persistActiveStepId(id: SetupWizardStepId) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem("devengine.setupWizard.activeStepId", id);
  } catch {
    window.localStorage.removeItem("devengine.setupWizard.activeStepId");
  }
}

type SetupWizardState = {
  activeStepId: SetupWizardStepId;
  actionBusyId: string | null;
  setActiveStepId: (id: SetupWizardStepId) => void;
  setActionBusyId: (id: string | null) => void;
};

export const useSetupWizardStore = create<SetupWizardState>((set) => ({
  activeStepId: getInitialActiveStepId(),
  actionBusyId: null,
  setActiveStepId: (activeStepId) => {
    persistActiveStepId(activeStepId);
    set({ activeStepId });
  },
  setActionBusyId: (actionBusyId) => set({ actionBusyId }),
}));
