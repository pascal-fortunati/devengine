import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Minus, Moon, Monitor, Square, Sun, X } from "lucide-react";
import type React from "react";

type ThemePreference = "system" | "light" | "dark";

type TopBarProps = {
  title: string;
  themePreference: ThemePreference;
  onThemeChange: (pref: ThemePreference) => void;
  rightSlot?: React.ReactNode;
  sidebarOffset?: boolean;
};

function nextThemePreference(pref: ThemePreference): ThemePreference {
  if (pref === "system") return "dark";
  if (pref === "dark") return "light";
  return "system";
}

export function TopBar({
  title,
  themePreference,
  onThemeChange,
  rightSlot,
  sidebarOffset = false,
}: TopBarProps) {
  const ThemeIcon = themePreference === "dark" ? Moon : themePreference === "light" ? Sun : Monitor;
  const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  
  const getThemeLabel = () => {
    if (themePreference === "dark") return "Sombre";
    if (themePreference === "light") return "Clair";
    return "Système";
  };

  const onTitlebarMouseDown: React.MouseEventHandler<HTMLElement> = (e) => {
    if (!isTauri) return;
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest?.('[data-no-drag="true"]')) return;
    e.preventDefault();
    void (async () => {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().startDragging();
    })();
  };

  const onWindowMinimize = () => {
    if (!isTauri) return;
    void (async () => {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().minimize();
    })();
  };

  const onWindowToggleMaximize = () => {
    if (!isTauri) return;
    void (async () => {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().toggleMaximize();
    })();
  };

  const onWindowClose = () => {
    if (!isTauri) return;
    void (async () => {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().close();
    })();
  };

  return (
    <header
      className="h-[81px] border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60"
      onMouseDown={onTitlebarMouseDown}
    >
      <div className={cn("flex h-full items-center justify-between px-6", sidebarOffset ? "md:pl-[224px]" : null)}>
        <div className="flex flex-1 items-center gap-3">
          <div className="text-sm font-medium">{title}</div>
        </div>

        <div className="flex items-center gap-2" data-no-drag="true">
          {rightSlot}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onThemeChange(nextThemePreference(themePreference))}
            className="gap-2"
            title={`Thème actuel: ${getThemeLabel()}`}
            data-no-drag="true"
          >
            <ThemeIcon className="h-4 w-4" />
            <span className="hidden sm:inline text-xs">{getThemeLabel()}</span>
          </Button>

          {isTauri ? (
            <div className="flex items-center gap-1" data-no-drag="true">
              <Button
                variant="ghost"
                size="icon"
                onClick={onWindowMinimize}
                title="Réduire"
                data-no-drag="true"
              >
                <Minus className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={onWindowToggleMaximize}
                title="Maximiser / Restaurer"
                data-no-drag="true"
              >
                <Square className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={onWindowClose}
                className="hover:bg-primary/10 hover:text-primary"
                title="Fermer"
                data-no-drag="true"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
