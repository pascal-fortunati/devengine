import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { DockerContainerItem } from "@/lib/docker";
import { Clock, FileText, Loader2 } from "lucide-react";

export type LogsDialogProps = {
  open: boolean;
  container: DockerContainerItem | null;
  loading: boolean;
  content: string;
  onOpenChange: (open: boolean) => void;
};

export function LogsDialog({ open, container, loading, content, onOpenChange }: LogsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[80vh]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5" />
            Logs - {container?.name || (container?.id ? container.id.slice(0, 12) : "")}
          </DialogTitle>
          <DialogDescription>
            {container ? (
              <div className="flex items-center gap-3 mt-2">
                <Badge variant="secondary" className="font-mono text-xs">
                  {container.image}
                </Badge>
                <span className="text-xs text-muted-foreground flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  Dernières 500 lignes
                </span>
              </div>
            ) : null}
          </DialogDescription>
        </DialogHeader>
        <div className="mt-4 min-w-0">
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <pre className="scrollbar-devengine min-w-0 max-h-[60vh] overflow-auto rounded-lg border bg-black/95 dark:bg-black p-4 text-xs leading-relaxed font-mono text-primary">
              {content || <span className="text-muted-foreground">Aucun log disponible</span>}
            </pre>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}