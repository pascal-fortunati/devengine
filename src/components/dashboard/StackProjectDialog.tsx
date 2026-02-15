import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { ProjectItem } from "@/lib/projects";
import { Circle, FolderOpen, Search } from "lucide-react";

export type StackId = "lamp" | "lemp" | "node_postgres" | "custom";

export type StackProjectDialogProps = {
  open: boolean;
  dockerReady: boolean;
  stackProjectBusy: boolean;
  stackProjectId: StackId | null;
  stackProjectError: string | null;
  stackProjectFilter: string;
  stackProjectSelected: string | null;
  stackProjectCreateName: string;
  workspaceRoot: string;
  filteredStackProjects: ProjectItem[];
  displayPath: (p: string) => string;
  onOpenChange: (open: boolean) => void;
  onFilterChange: (value: string) => void;
  onSelectProject: (path: string) => void;
  onCreateNameChange: (value: string) => void;
  onBrowseWorkspace: () => void;
  onCreateProject: () => void;
  onCancel: () => void;
  onStart: () => void;
};

export function StackProjectDialog({
  open,
  dockerReady,
  stackProjectBusy,
  stackProjectId,
  stackProjectError,
  stackProjectFilter,
  stackProjectSelected,
  stackProjectCreateName,
  workspaceRoot,
  filteredStackProjects,
  displayPath,
  onOpenChange,
  onFilterChange,
  onSelectProject,
  onCreateNameChange,
  onBrowseWorkspace,
  onCreateProject,
  onCancel,
  onStart,
}: StackProjectDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="scrollbar-devengine w-[720px] max-w-[calc(100vw-2rem)] max-h-[85vh] overflow-auto">
        <DialogHeader>
          <DialogTitle>{stackProjectId ? `Stack ${stackProjectId.toUpperCase()} → Projet` : "Choisir un projet"}</DialogTitle>
          <DialogDescription>
            Sélectionne ou crée un projet. DevEngine génère docker-compose.devengine.yml dans le projet puis démarre.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 rounded-lg border bg-muted/20 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs text-muted-foreground">Workspace</div>
              <div className="mt-1 truncate text-sm font-medium">{displayPath(workspaceRoot.trim() || "Non défini")}</div>
            </div>
            <Button
              type="button"
              variant="outline"
              className="gap-2"
              disabled={stackProjectBusy}
              onClick={onBrowseWorkspace}
            >
              <FolderOpen className="h-4 w-4" />
              Parcourir
            </Button>
          </div>
        </div>

        {stackProjectError ? (
          <div className="mt-4 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm">
            <div className="font-medium text-destructive">Erreur</div>
            <div className="mt-2 whitespace-pre-wrap break-words text-muted-foreground">{stackProjectError}</div>
          </div>
        ) : null}

        <div className="mt-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={stackProjectFilter}
              onChange={(e) => onFilterChange(e.target.value)}
              placeholder="Rechercher un projet..."
              className="h-10 pl-10 pr-3"
            />
          </div>

          <div className="mt-3 max-h-[320px] space-y-2 overflow-auto">
            {filteredStackProjects.length ? (
              filteredStackProjects.map((p) => {
                const selected = stackProjectSelected === p.path;
                return (
                  <button
                    key={p.path}
                    type="button"
                    className={`w-full rounded-lg border p-3 text-left transition-all ${
                      selected ? "border-primary bg-primary/5" : "hover:border-primary/30 hover:bg-muted/30"
                    }`}
                    onClick={() => onSelectProject(p.path)}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{p.name}</div>
                        <div className="mt-1 truncate text-xs text-muted-foreground">{displayPath(p.path)}</div>
                      </div>
                      <Badge variant={p.has_compose ? "default" : "secondary"}>{p.has_compose ? "Compose" : "—"}</Badge>
                    </div>
                  </button>
                );
              })
            ) : (
              <div className="rounded-lg border bg-muted/20 p-4 text-sm text-muted-foreground">Aucun projet dans ce workspace.</div>
            )}
          </div>
        </div>

        <div className="mt-5 rounded-lg border bg-muted/20 p-4">
          <div className="text-sm font-medium">Créer un projet</div>
          <div className="mt-3 flex gap-2">
            <Input
              value={stackProjectCreateName}
              onChange={(e) => onCreateNameChange(e.target.value)}
              placeholder="mon-projet"
              className="h-10 flex-1"
            />
            <Button type="button" variant="outline" disabled={stackProjectBusy} onClick={onCreateProject}>
              Créer
            </Button>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Circle className="h-3 w-3" />
            Auto-start activé
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={stackProjectBusy} onClick={onCancel}>
              Annuler
            </Button>
            <Button
              type="button"
              disabled={!dockerReady || stackProjectBusy || !stackProjectSelected || !stackProjectId}
              onClick={onStart}
            >
              Démarrer
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}