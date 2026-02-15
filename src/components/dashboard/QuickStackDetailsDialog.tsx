import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { DockerContainerItem } from "@/lib/docker";
import { Play, RotateCw, Square } from "lucide-react";

export type QuickStackId = "lamp" | "lemp" | "node_postgres";

export type QuickStackDetailsDialogProps = {
  open: boolean;
  dockerReady: boolean;
  quickStackBusy: boolean;
  quickStackDetailsId: QuickStackId | null;
  stackInfo: Record<QuickStackId, { any: number; running: number }>;
  quickStackContainers: DockerContainerItem[];
  containerBusy: string | null;
  onOpenChange: (open: boolean) => void;
  onStop: (id: QuickStackId) => void;
  onStart: (id: QuickStackId) => void;
  onContainerAction: (containerId: string, action: "start" | "stop" | "restart") => void;
};

export function QuickStackDetailsDialog({
  open,
  dockerReady,
  quickStackBusy,
  quickStackDetailsId,
  stackInfo,
  quickStackContainers,
  containerBusy,
  onOpenChange,
  onStop,
  onStart,
  onContainerAction,
}: QuickStackDetailsDialogProps) {
  const info = quickStackDetailsId ? stackInfo[quickStackDetailsId] : null;
  const running = info?.running ?? 0;
  const any = info?.any ?? 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="scrollbar-devengine w-[720px] max-w-[calc(100vw-2rem)] max-h-[85vh] overflow-auto">
        <DialogHeader>
          <DialogTitle>Stack {quickStackDetailsId ? quickStackDetailsId.toUpperCase() : ""}</DialogTitle>
          <DialogDescription>
            {quickStackDetailsId && running > 0 ? `Active (${running} en cours d’exécution)` : "Inactive"}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <Badge variant={quickStackDetailsId && running > 0 ? "default" : "secondary"}>
            {quickStackDetailsId ? `${running}/${any} running` : "—"}
          </Badge>
          <div className="flex gap-2">
            <Button
              variant="destructive"
              disabled={!quickStackDetailsId || !dockerReady || quickStackBusy || any === 0}
              onClick={() => {
                if (!quickStackDetailsId) return;
                onStop(quickStackDetailsId);
                onOpenChange(false);
              }}
              className="gap-2"
            >
              <Square className="h-4 w-4" />
              Stop
            </Button>
            <Button
              disabled={!quickStackDetailsId || !dockerReady || quickStackBusy || running > 0}
              onClick={() => {
                if (!quickStackDetailsId) return;
                onStart(quickStackDetailsId);
              }}
              className="gap-2"
            >
              <Play className="h-4 w-4" />
              Démarrer
            </Button>
          </div>
        </div>

        <div className="mt-6 space-y-2">
          <div className="text-sm font-medium">Conteneurs</div>
          {quickStackDetailsId && quickStackContainers.length === 0 ? (
            <div className="rounded-lg border bg-muted/20 p-4 text-sm text-muted-foreground">Aucun conteneur.</div>
          ) : (
            <div className="space-y-2">
              {quickStackContainers.map((c) => {
                const state = (c.state ?? "").toLowerCase();
                const isRunning = state === "running";
                const busy = containerBusy === c.id;
                return (
                  <div key={c.id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{c.name || c.id.slice(0, 12)}</span>
                        <Badge
                          variant={isRunning ? "default" : "secondary"}
                          className={isRunning ? "bg-green-500 hover:bg-green-600" : ""}
                        >
                          {isRunning ? "Running" : c.state ?? "N/A"}
                        </Badge>
                      </div>
                      <div className="mt-1 truncate text-xs text-muted-foreground">{c.image}</div>
                    </div>
                    <div className="flex gap-2">
                      {isRunning ? (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => onContainerAction(c.id, "restart")}
                            className="gap-2"
                          >
                            <RotateCw className="h-4 w-4" />
                            Restart
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={busy}
                            onClick={() => onContainerAction(c.id, "stop")}
                            className="gap-2"
                          >
                            <Square className="h-4 w-4" />
                            Stop
                          </Button>
                        </>
                      ) : (
                        <Button size="sm" disabled={busy} onClick={() => onContainerAction(c.id, "start")} className="gap-2">
                          <Play className="h-4 w-4" />
                          Start
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}