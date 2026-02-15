import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type ComposeViewMode = "current" | "generated";

export type ComposeViewDialogProps = {
  open: boolean;
  mode: ComposeViewMode;
  currentText: string | null;
  generatedText: string | null;
  onOpenChange: (open: boolean) => void;
};

export function ComposeViewDialog({ open, mode, currentText, generatedText, onOpenChange }: ComposeViewDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="scrollbar-devengine w-[900px] max-w-[calc(100vw-2rem)] max-h-[85vh] overflow-auto">
        <DialogHeader>
          <DialogTitle>{mode === "current" ? "docker-compose.devengine.yml (actuel)" : "Compose (généré)"}</DialogTitle>
          <DialogDescription>
            {mode === "current" ? "Fichier présent dans le projet." : "Configuration calculée à partir du preset et des options."}
          </DialogDescription>
        </DialogHeader>
        <pre className="scrollbar-devengine min-w-0 max-h-[70vh] overflow-auto rounded-lg border bg-black/95 dark:bg-black p-4 text-xs leading-relaxed font-mono text-primary">
          {mode === "current" ? currentText || "—" : generatedText || "—"}
        </pre>
      </DialogContent>
    </Dialog>
  );
}
