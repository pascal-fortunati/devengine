import { create } from "zustand";

export type ToastVariant = "default" | "destructive" | "secondary";

export type ToastInput = {
  title: string;
  description?: string;
  variant?: ToastVariant;
  durationMs?: number;
};

export type ToastItem = {
  id: string;
  open: boolean;
  title: string;
  description?: string;
  variant: ToastVariant;
  durationMs: number;
};

type ToastStore = {
  toasts: ToastItem[];
  pushToast: (toast: ToastInput) => string;
  dismissToast: (id: string) => void;
  clearToasts: () => void;
};

const TOAST_LIMIT = 4;
const DEFAULT_DURATION_MS = 6000;
const REMOVE_DELAY_MS = 250;

const timers = new Map<string, number>();

function genId() {
  return `${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

export const useToastStore = create<ToastStore>((set, get) => ({
  toasts: [],
  pushToast: (toast) => {
    const id = genId();
    const item: ToastItem = {
      id,
      open: true,
      title: toast.title,
      description: toast.description,
      variant: toast.variant ?? "default",
      durationMs: toast.durationMs ?? DEFAULT_DURATION_MS,
    };

    set((state) => ({ toasts: [item, ...state.toasts].slice(0, TOAST_LIMIT) }));

    const handle = window.setTimeout(() => {
      get().dismissToast(id);
    }, item.durationMs);
    timers.set(id, handle);

    return id;
  },
  dismissToast: (id) => {
    const handle = timers.get(id);
    if (handle) {
      window.clearTimeout(handle);
      timers.delete(id);
    }

    set((state) => ({
      toasts: state.toasts.map((t) => (t.id === id ? { ...t, open: false } : t)),
    }));

    window.setTimeout(() => {
      set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
    }, REMOVE_DELAY_MS);
  },
  clearToasts: () => {
    for (const handle of timers.values()) window.clearTimeout(handle);
    timers.clear();
    set({ toasts: [] });
  },
}));