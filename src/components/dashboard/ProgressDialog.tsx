import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type ProgressDialogProps = {
  open: boolean;
  title: string;
  detail: string;
  onClose: () => void;
};

export function ProgressDialog({ open, title, detail, onClose }: ProgressDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="w-[520px] max-w-[calc(100vw-2rem)]">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{detail}</DialogDescription>
        </DialogHeader>
        <div className="mt-2 h-2 w-full overflow-hidden rounded bg-muted">
          <div className="h-full w-full animate-pulse bg-gradient-to-r from-primary/20 via-primary to-primary/20" />
        </div>
        <div className="text-xs text-muted-foreground">Si Docker télécharge des images, ça peut prendre un moment.</div>
      </DialogContent>
    </Dialog>
  );
}