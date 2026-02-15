import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, Trash2 } from "lucide-react";

export type DeleteStackDialogProps = {
  open: boolean;
  targetTitle: string | null;
  targetProject: string | null;
  targetCount: number | null;
  busy: boolean;
  canConfirm: boolean;
  onOpenChange: (open: boolean) => void;
  onCancel: () => void;
  onConfirm: () => void;
};

export function DeleteStackDialog({
  open,
  targetTitle,
  targetProject,
  targetCount,
  busy,
  canConfirm,
  onOpenChange,
  onCancel,
  onConfirm,
}: DeleteStackDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[620px] max-w-[calc(100vw-2rem)]">
        <DialogHeader>
          <DialogTitle>Supprimer la stack ?</DialogTitle>
          <DialogDescription>
            {targetTitle && targetProject && typeof targetCount === "number" ? (
              <div className="mt-2 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary" className="text-xs">
                    {targetTitle}
                  </Badge>
                  <Badge variant="outline" className="font-mono text-xs">
                    {targetProject}
                  </Badge>
                  <Badge variant="outline" className="text-xs">
                    {targetCount} conteneur{targetCount > 1 ? "s" : ""}
                  </Badge>
                </div>
                <div className="text-sm text-muted-foreground">
                  Cette action arrête et supprime la stack. DevEngine supprime aussi{" "}
                  <span className="font-mono">docker-compose.devengine.yml</span> et le dossier <span className="font-mono">stack/</span> dans le dossier du
                  projet.
                </div>
              </div>
            ) : null}
          </DialogDescription>
        </DialogHeader>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" onClick={onCancel}>
            Annuler
          </Button>
          <Button variant="destructive" disabled={!canConfirm || busy} onClick={onConfirm} className="gap-2">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
            Supprimer
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}