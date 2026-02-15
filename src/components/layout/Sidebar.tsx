import { Database, Globe, Server, Terminal, FileText, Settings, Circle, AlertCircle, CheckCircle2 } from "lucide-react";
import type React from "react";

import logoTopUrl from "../../assets/img/logo_top.png";

export type AppPage = "dashboard" | "projects" | "services" | "logs" | "terminal" | "settings";

type SidebarProps = {
  page: AppPage;
  onNavigate: (page: AppPage) => void;
  dockerLabel: string;
  dockerBadgeVariant: "default" | "secondary" | "destructive";
  dockerError?: string | null;
  proxyRunning: boolean | null;
  mkcertOk: boolean | null;
  certReady: boolean | null;
};

export function Sidebar({ page, onNavigate, dockerLabel, dockerBadgeVariant, dockerError, proxyRunning, mkcertOk, certReady }: SidebarProps) {
  const navItems = [
    { id: "dashboard" as AppPage, label: "Dashboard", icon: Server },
    { id: "projects" as AppPage, label: "Projets", icon: Globe },
    { id: "services" as AppPage, label: "Services", icon: Database },
    { id: "logs" as AppPage, label: "Logs", icon: FileText },
    { id: "terminal" as AppPage, label: "Terminal", icon: Terminal },
  ];

  const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

  const onTitlebarMouseDown: React.MouseEventHandler<HTMLElement> = (e) => {
    if (!isTauri) return;
    if (e.button !== 0) return;
    e.preventDefault();
    void (async () => {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().startDragging();
    })();
  };

  const getDockerStatusIcon = () => {
    if (dockerBadgeVariant === "default") {
      return <CheckCircle2 className="h-4 w-4 text-green-500" />;
    }
    if (dockerBadgeVariant === "destructive") {
      return <AlertCircle className="h-4 w-4 text-destructive" />;
    }
    return <Circle className="h-4 w-4 text-muted-foreground" />;
  };

  const getMiniStatusIcon = (state: boolean | null, { warnOnFalse }: { warnOnFalse: boolean }) => {
    if (state === true) return <CheckCircle2 className="h-3 w-3 text-green-500" />;
    if (state === false && warnOnFalse) return <AlertCircle className="h-3 w-3 text-destructive" />;
    return <Circle className="h-3 w-3 text-muted-foreground" />;
  };

  return (
    <aside className="fixed left-0 top-0 hidden h-screen w-[200px] flex-col border-r bg-gradient-to-b from-muted/30 to-muted/10 md:flex">
      <div className="border-b px-4 py-4" onMouseDown={onTitlebarMouseDown}>
        <div className="flex w-full items-center justify-center gap-3">
          <img src={logoTopUrl} alt="DevEngine" className="h-12 w-12 select-none object-contain" draggable={false} />
          <div className="leading-none">
            <div className="text-[18px] font-semibold tracking-tight">
              <span className="text-foreground">Dev</span>
              <span className="text-sky-600 dark:text-sky-400">Engine</span>
            </div>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-1 overflow-y-auto p-4">
        {navItems.map((item) => {
          const isActive = page === item.id;
          const Icon = item.icon;

          return (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className={`group relative w-full rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-all ${
                isActive
                  ? "bg-primary text-primary-foreground shadow-md"
                  : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
              }`}
            >
              <div className="flex items-center gap-3">
                <Icon className={`h-4 w-4 transition-transform group-hover:scale-110 ${isActive ? "" : ""}`} />
                <span>{item.label}</span>
              </div>
              {isActive && (
                <div className="absolute left-0 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-primary-foreground" />
              )}
            </button>
          );
        })}
      </nav>

      <div className="px-4 pb-4">
        <button
          type="button"
          onClick={() => onNavigate("settings")}
          className={`group relative w-full rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-all ${
            page === "settings"
              ? "bg-primary text-primary-foreground shadow-md"
              : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
          }`}
        >
          <div className="flex items-center gap-3">
            <Settings className="h-4 w-4 transition-transform group-hover:scale-110" />
            <span>Paramètres</span>
          </div>
          {page === "settings" && (
            <div className="absolute left-0 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-primary-foreground" />
          )}
        </button>
      </div>

      <div className="border-t p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {getDockerStatusIcon()}
            <span className="text-sm font-medium">Docker</span>
          </div>
          <span className="text-xs text-muted-foreground">{dockerLabel}</span>
        </div>
        {dockerError ? (
          <div className="mt-2 max-h-20 overflow-hidden text-xs text-muted-foreground">
            {dockerError}
          </div>
        ) : null}

        <div className="mt-3 space-y-1">
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              {getMiniStatusIcon(proxyRunning, { warnOnFalse: false })}
              <span className="text-muted-foreground">Proxy</span>
            </div>
            <span className="text-muted-foreground">{proxyRunning === null ? "—" : proxyRunning ? "Activé" : "Inactif"}</span>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              {getMiniStatusIcon(mkcertOk, { warnOnFalse: true })}
              <span className="text-muted-foreground">Mkcert</span>
            </div>
            <span className={mkcertOk === false ? "text-destructive" : "text-muted-foreground"}>
              {mkcertOk === null ? "—" : mkcertOk ? "OK" : "KO"}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              {getMiniStatusIcon(certReady, { warnOnFalse: true })}
              <span className="text-muted-foreground">Cert</span>
            </div>
            <span className={certReady === false ? "text-destructive" : "text-muted-foreground"}>
              {certReady === null ? "—" : certReady ? "Prêt" : "Manquant"}
            </span>
          </div>
        </div>
      </div>
    </aside>
  );
}
