import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { CustomQuickStackConfig } from "@/lib/docker";
import type { ProjectItem } from "@/lib/projects";
import { FolderOpen, Play, Search, Square } from "lucide-react";

export type CustomStackDialogProps = {
  open: boolean;
  dockerReady: boolean;
  quickStackBusy: boolean;
  stackProjectBusy: boolean;
  runningCount: number;
  customConfig: CustomQuickStackConfig;
  workspaceRoot: string;
  stackProjectError: string | null;
  stackProjectFilter: string;
  stackProjectSelected: string | null;
  stackProjectCreateName: string;
  filteredStackProjects: ProjectItem[];
  displayPath: (p: string) => string;
  onOpenChange: (open: boolean) => void;
  onConfigChange: (next: CustomQuickStackConfig) => void;
  onBrowseWorkspace: () => void;
  onFilterChange: (value: string) => void;
  onSelectProject: (path: string) => void;
  onCreateNameChange: (value: string) => void;
  onCreateProject: () => void;
  onStop: () => void;
  onStart: () => void;
};

export function CustomStackDialog({
  open,
  dockerReady,
  quickStackBusy,
  stackProjectBusy,
  runningCount,
  customConfig,
  workspaceRoot,
  stackProjectError,
  stackProjectFilter,
  stackProjectSelected,
  stackProjectCreateName,
  filteredStackProjects,
  displayPath,
  onOpenChange,
  onConfigChange,
  onBrowseWorkspace,
  onFilterChange,
  onSelectProject,
  onCreateNameChange,
  onCreateProject,
  onStop,
  onStart,
}: CustomStackDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="scrollbar-devengine w-[720px] max-w-[calc(100vw-2rem)] max-h-[85vh] overflow-auto">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-base font-semibold">Stack personnalisée</div>
            <div className="mt-1 text-sm text-muted-foreground">Choisis tes services, puis démarre.</div>
          </div>
          <Badge variant={runningCount > 0 ? "default" : "secondary"}>{runningCount > 0 ? `Actif (${runningCount})` : "Inactif"}</Badge>
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <div>
            <Label className="text-sm">Web</Label>
            <Combobox
              value={customConfig.web}
              onValueChange={(v) => onConfigChange({ ...customConfig, web: v as "nginx" | "apache" })}
              options={[
                { value: "nginx", label: "Nginx + PHP-FPM" },
                { value: "apache", label: "Apache + PHP" },
              ]}
              placeholder="Choisir un serveur web…"
              searchPlaceholder="Rechercher…"
              triggerClassName="mt-2 h-10"
            />
          </div>

          <div>
            <Label className="text-sm">PHP</Label>
            <Combobox
              value={customConfig.php_version ?? "8.3"}
              onValueChange={(v) => onConfigChange({ ...customConfig, php_version: v })}
              options={["7.4", "8.0", "8.1", "8.2", "8.3"].map((v) => ({ value: v, label: v }))}
              placeholder="Choisir une version…"
              searchPlaceholder="Rechercher une version…"
              triggerClassName="mt-2 h-10"
            />
          </div>

          <div>
            <Label className="text-sm">Base de données</Label>
            <Combobox
              value={customConfig.db}
              onValueChange={(v) => onConfigChange({ ...customConfig, db: v as typeof customConfig.db })}
              options={[
                { value: "mysql", label: "MySQL" },
                { value: "mariadb", label: "MariaDB" },
                { value: "postgres", label: "PostgreSQL" },
                { value: "none", label: "Aucune" },
              ]}
              placeholder="Choisir une base…"
              searchPlaceholder="Rechercher…"
              triggerClassName="mt-2 h-10"
            />
          </div>

          <div className="space-y-2">
            <Label className="text-sm">Options</Label>
            <div className="mt-2 flex items-center justify-between gap-4 rounded-lg border p-3 text-sm">
              <span>Redis</span>
              <Switch
                checked={customConfig.include_redis}
                onCheckedChange={(v) => onConfigChange({ ...customConfig, include_redis: v })}
              />
            </div>
            <div className="flex items-center justify-between gap-4 rounded-lg border p-3 text-sm">
              <span>Mailpit</span>
              <Switch
                checked={customConfig.include_mailpit}
                onCheckedChange={(v) => onConfigChange({ ...customConfig, include_mailpit: v })}
              />
            </div>
            <div className="flex items-center justify-between gap-4 rounded-lg border p-3 text-sm">
              <span>Essayer ports standards (80/3306/5432…)</span>
              <Switch
                checked={customConfig.use_standard_ports}
                onCheckedChange={(v) => onConfigChange({ ...customConfig, use_standard_ports: v })}
              />
            </div>
          </div>
        </div>

        <div className="mt-6 rounded-lg border bg-muted/20 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs text-muted-foreground">Workspace</div>
              <div className="mt-1 truncate text-sm font-medium">{displayPath(workspaceRoot.trim() || "Non défini")}</div>
            </div>
            <Button type="button" variant="outline" className="gap-2" disabled={stackProjectBusy} onClick={onBrowseWorkspace}>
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

          <div className="mt-3 max-h-[260px] space-y-2 overflow-auto">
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

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <Button variant="outline" disabled={quickStackBusy} onClick={() => onOpenChange(false)}>
            Fermer
          </Button>

          <div className="flex gap-2">
            <Button
              variant="destructive"
              disabled={!dockerReady || quickStackBusy || (!stackProjectSelected && runningCount === 0)}
              onClick={onStop}
              className="gap-2"
            >
              <Square className="h-4 w-4" />
              Stop
            </Button>
            <Button disabled={!dockerReady || quickStackBusy || !stackProjectSelected} onClick={onStart} className="gap-2">
              <Play className="h-4 w-4" />
              Démarrer
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}