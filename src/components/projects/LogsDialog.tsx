import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { DockerContainerItem } from "@/lib/docker";
import { FileText } from "lucide-react";
import { useMemo } from "react";

export type LogsDialogProps = {
  open: boolean;
  containers: DockerContainerItem[];
  logsContainerId: string | null;
  logsError: string | null;
  activeLogText: string | null;
  onOpenChange: (open: boolean) => void;
  onSelectContainer: (containerId: string) => void;
  onClear: (containerId: string) => void;
};

export function LogsDialog({
  open,
  containers,
  logsContainerId,
  logsError,
  activeLogText,
  onOpenChange,
  onSelectContainer,
  onClear,
}: LogsDialogProps) {
  const logsContainer = useMemo(() => {
    if (!logsContainerId) return null;
    return containers.find((c) => c.id === logsContainerId) ?? null;
  }, [containers, logsContainerId]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[80vh]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5" />
            Logs{logsContainer ? ` - ${logsContainer.name}` : logsContainerId ? ` - ${logsContainerId.slice(0, 12)}` : ""}
          </DialogTitle>
          <DialogDescription>
            {logsContainer ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Badge variant="secondary" className="font-mono text-xs">
                  {logsContainer.image}
                </Badge>
                <span className="text-xs text-muted-foreground">Dernières 500 lignes + streaming</span>
              </div>
            ) : null}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {containers.map((c) => (
              <Button
                key={c.id}
                size="sm"
                variant={logsContainerId === c.id ? "default" : "outline"}
                onClick={() => onSelectContainer(c.id)}
              >
                {c.name}
              </Button>
            ))}
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={!logsContainerId}
            onClick={() => {
              if (!logsContainerId) return;
              onClear(logsContainerId);
            }}
          >
            Clear
          </Button>
        </div>

        {logsError ? (
          <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm text-muted-foreground">{logsError}</div>
        ) : null}

        <pre className="scrollbar-devengine min-w-0 max-h-[60vh] overflow-auto rounded-lg border bg-black/95 dark:bg-black p-4 text-xs leading-relaxed font-mono text-primary">
          {logsContainerId ? (activeLogText ? activeLogText : "Aucun log pour le moment.") : "Sélectionne un conteneur…"}
        </pre>
      </DialogContent>
    </Dialog>
  );
}
