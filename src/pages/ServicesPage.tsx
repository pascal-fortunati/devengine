import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { DeleteStackDialog } from "@/components/services/DeleteStackDialog";
import { LogsDialog } from "@/components/services/LogsDialog";
import {
  dockerContainerAction,
  dockerContainerDelete,
  dockerContainerLogs,
  dockerDiagnose,
  dockerListContainers,
  dockerPing,
  type DockerContainerItem,
} from "@/lib/docker";
import { useServicesStore } from "@/stores/servicesStore";
import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  Play,
  RotateCw,
  Square,
  FileText,
  Search,
  RefreshCw,
  Circle,
  Activity,
  Container,
  AlertCircle,
  Loader2,
  ExternalLink,
  ChevronDown,
  ChevronRight,
  Trash2,
} from "lucide-react";

export function ServicesPage() {
  const containers = useServicesStore((s) => s.containers);
  const containersLoading = useServicesStore((s) => s.containersLoading);
  const containersError = useServicesStore((s) => s.containersError);
  const dockerReady = useServicesStore((s) => s.dockerReady);
  const containerBusy = useServicesStore((s) => s.containerBusy);
  const containerSearch = useServicesStore((s) => s.containerSearch);
  const servicesExpanded = useServicesStore((s) => s.servicesExpanded);
  const logs = useServicesStore((s) => s.logs);
  const del = useServicesStore((s) => s.del);

  const setContainers = useServicesStore((s) => s.setContainers);
  const setContainersLoading = useServicesStore((s) => s.setContainersLoading);
  const setContainersError = useServicesStore((s) => s.setContainersError);
  const setDockerReady = useServicesStore((s) => s.setDockerReady);
  const setContainerBusy = useServicesStore((s) => s.setContainerBusy);
  const setContainerSearch = useServicesStore((s) => s.setContainerSearch);
  const setServiceExpanded = useServicesStore((s) => s.setServiceExpanded);

  const openLogsModal = useServicesStore((s) => s.openLogs);
  const closeLogsModal = useServicesStore((s) => s.closeLogs);
  const setLogsContent = useServicesStore((s) => s.setLogsContent);
  const setLogsLoading = useServicesStore((s) => s.setLogsLoading);

  const openDeleteModal = useServicesStore((s) => s.openDelete);
  const closeDeleteModal = useServicesStore((s) => s.closeDelete);

  const retryRef = useRef<{ timer: number | null; attempts: number }>({ timer: null, attempts: 0 });

  const loadContainers = useCallback(async (isRetry?: boolean) => {
    const scheduleRetry = () => {
      if (retryRef.current.timer !== null) {
        window.clearTimeout(retryRef.current.timer);
      }
      if (retryRef.current.attempts >= 3) return;
      retryRef.current.attempts += 1;
      retryRef.current.timer = window.setTimeout(() => {
        void loadContainers(true);
      }, 1750);
    };

    if (!isRetry) {
      retryRef.current.attempts = 0;
      if (retryRef.current.timer !== null) {
        window.clearTimeout(retryRef.current.timer);
        retryRef.current.timer = null;
      }
    }
    setContainersError(null);
    setContainersLoading(true);
    try {
      const ping = await dockerPing(!!isRetry);
      if (ping.type === "unavailable") {
        setDockerReady(false);
        let text = ping.message;
        if (ping.hint) text += `\n\n${ping.hint}`;
        try {
          const diag = await dockerDiagnose(!!isRetry);
          const bits: string[] = [];
          if (diag.engine_message) bits.push(diag.engine_message);
          if (diag.engine_hint) bits.push(diag.engine_hint);
          if (diag.docker_cli_error) bits.push(diag.docker_cli_error);
          if (bits.length) text = bits.join("\n\n");
        } catch (e) {
          void e;
        }
        setContainersError(text);
        setContainers([]);
        const retryable =
          text.toLowerCase().includes("timeout")
          || text.toLowerCase().includes("connection refused")
          || text.toLowerCase().includes("docker indisponible")
          || text.includes("DOCKER_HOST:")
          || text.includes(":2375");
        if (retryable) scheduleRetry();
        return;
      }
      setDockerReady(true);
      try {
        const list = await dockerListContainers();
        setContainers(list);
      } catch (e) {
        const text = String(e);
        const retryable =
          text.toLowerCase().includes("timeout")
          || text.toLowerCase().includes("connection refused")
          || text.toLowerCase().includes("docker indisponible")
          || text.includes("DOCKER_HOST:")
          || text.includes(":2375");
        if (retryable) {
          setContainersError(text);
          setContainers([]);
          scheduleRetry();
          return;
        }
        throw e;
      }
    } catch (e) {
      setDockerReady(false);
      setContainersError(String(e));
      setContainers([]);
    } finally {
      setContainersLoading(false);
    }
  }, [setContainers, setContainersError, setContainersLoading, setDockerReady]);

  useEffect(() => {
    void loadContainers();
    const retryState = retryRef.current;
    return () => {
      const timer = retryState.timer;
      if (timer !== null) {
        window.clearTimeout(timer);
      }
    };
  }, [loadContainers]);

  const filteredContainers = useMemo(() => {
    const q = containerSearch.trim().toLowerCase();
    const list = q
      ? containers.filter((c) => {
          const name = (c.name ?? "").toLowerCase();
          const image = (c.image ?? "").toLowerCase();
          return name.includes(q) || image.includes(q) || c.id.toLowerCase().includes(q);
        })
      : containers;
    return [...list].sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id));
  }, [containerSearch, containers]);

  const runContainerAction = (id: string, action: "start" | "stop" | "restart") => {
    if (!dockerReady) {
      setContainersError("Docker indisponible.");
      return;
    }
    setContainersError(null);
    setContainerBusy(id);
    void (async () => {
      try {
        await dockerContainerAction(id, action);
        await loadContainers();
      } catch (e) {
        setContainersError(String(e));
      } finally {
        setContainerBusy(null);
      }
    })();
  };

  const openLogs = (id: string) => {
    if (!dockerReady) {
      setContainersError("Docker indisponible.");
      return;
    }
    openLogsModal(id);
    void (async () => {
      try {
        const logs = await dockerContainerLogs(id, 500);
        setLogsContent(logs);
      } catch (e) {
        setLogsContent(`Erreur lors de la récupération des logs:\n${String(e)}`);
      } finally {
        setLogsLoading(false);
      }
    })();
  };

  const openDelete = (id: string, title: string, project: string, count: number) => {
    openDeleteModal(id, title, project, count);
  };

  const runDelete = (id: string) => {
    if (!dockerReady) {
      setContainersError("Docker indisponible.");
      return;
    }
    setContainersError(null);
    setContainerBusy(id);
    void (async () => {
      try {
        const res = await dockerContainerDelete(id, true);
        if (!res.ok) {
          setContainersError(res.message);
          return;
        }
        closeDeleteModal();
        await loadContainers();
      } catch (e) {
        setContainersError(String(e));
      } finally {
        setContainerBusy(null);
      }
    })();
  };

  // Stats calculées
  const stats = useMemo(() => {
    const running = containers.filter((c) => c.state?.toLowerCase() === "running").length;
    const stopped = containers.filter((c) => c.state?.toLowerCase() !== "running").length;
    return { total: containers.length, running, stopped };
  }, [containers]);

  const logsContainer = useMemo(() => {
    if (!logs.containerId) return null;
    return containers.find((c) => c.id === logs.containerId) ?? null;
  }, [containers, logs.containerId]);
  const composeLabelToName = (p: string) => {
    if (p === "devengine_lamp") return "LAMP Stack";
    if (p === "devengine_lemp") return "LEMP Stack";
    if (p === "devengine_node_postgres") return "Node + Postgres";
    if (p === "devengine_custom") return "Stack personnalisée";
    return p;
  };

  const serviceGroups = useMemo(() => {
    const groups = new Map<string, DockerContainerItem[]>();
    for (const c of filteredContainers) {
      const project = c.labels?.["com.docker.compose.project"] || "standalone";
      const list = groups.get(project) ?? [];
      list.push(c);
      groups.set(project, list);
    }

    const items = [...groups.entries()]
      .map(([project, list]) => {
        const sorted = [...list].sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id));
        const running = sorted.filter((c) => (c.state ?? "").toLowerCase() === "running").length;
        const any = sorted.length;
        const isDevengine = project.startsWith("devengine_");
        return {
          project,
          title: project === "standalone" ? "Autres conteneurs" : composeLabelToName(project),
          containers: sorted,
          running,
          any,
          isDevengine,
        };
      })
      .filter((g) => g.any > 0);

    const rank = (p: string) => {
      if (p.startsWith("devengine_")) return 0;
      if (p === "standalone") return 2;
      return 1;
    };

    items.sort((a, b) => {
      const ra = rank(a.project);
      const rb = rank(b.project);
      if (ra !== rb) return ra - rb;
      if (a.isDevengine !== b.isDevengine) return a.isDevengine ? -1 : 1;
      return a.title.localeCompare(b.title);
    });

    return items;
  }, [filteredContainers]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Services Docker</h1>
          <p className="text-muted-foreground mt-1">Gérez vos conteneurs et services actifs</p>
        </div>
      </div>

      {/* Stats rapides */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="relative overflow-hidden">
          <div className="absolute right-0 top-0 h-20 w-20 translate-x-8 -translate-y-8 rounded-full bg-blue-500/10" />
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2">
              <Container className="h-4 w-4" />
              Total conteneurs
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{stats.total}</div>
          </CardContent>
        </Card>

        <Card className="relative overflow-hidden">
          <div className="absolute right-0 top-0 h-20 w-20 translate-x-8 -translate-y-8 rounded-full bg-green-500/10" />
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2">
              <Activity className="h-4 w-4" />
              En cours d'exécution
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-green-500">{stats.running}</div>
          </CardContent>
        </Card>

        <Card className="relative overflow-hidden">
          <div className="absolute right-0 top-0 h-20 w-20 translate-x-8 -translate-y-8 rounded-full bg-orange-500/10" />
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2">
              <Circle className="h-4 w-4" />
              Arrêtés
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-muted-foreground">{stats.stopped}</div>
          </CardContent>
        </Card>
      </div>

      {/* Barre de recherche et actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={containerSearch}
            onChange={(e) => setContainerSearch(e.target.value)}
            placeholder="Rechercher un conteneur (nom, image, id)..."
            className="pl-10"
          />
        </div>
        <Button variant="outline" disabled={containersLoading} onClick={() => void loadContainers()} className="gap-2">
          <RefreshCw className={`h-4 w-4 ${containersLoading ? "animate-spin" : ""}`} />
          Rafraîchir
        </Button>
      </div>

      {/* Erreur Docker */}
      {containersError && (
        <div className="relative overflow-hidden rounded-lg border border-destructive/50 bg-destructive/10 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-destructive/20">
              <AlertCircle className="h-5 w-5 text-destructive" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-destructive">Erreur Docker</h3>
              <pre className="mt-2 whitespace-pre-wrap break-words text-sm text-muted-foreground font-mono">{containersError}</pre>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button variant="outline" size="sm" disabled={containersLoading} onClick={() => void loadContainers()} className="gap-2">
                <RefreshCw className={`h-4 w-4 ${containersLoading ? "animate-spin" : ""}`} />
                Réessayer
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Loading state */}
      {containersLoading && !filteredContainers.length && (
        <Card>
          <CardContent className="flex items-center justify-center py-12">
            <div className="text-center">
              <Loader2 className="mx-auto h-12 w-12 animate-spin text-muted-foreground" />
              <p className="mt-4 text-sm text-muted-foreground">Récupération des conteneurs Docker...</p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Empty state */}
      {!containersLoading && !filteredContainers.length && !containerSearch && (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Container className="h-16 w-16 text-muted-foreground" />
            <h3 className="mt-4 text-lg font-semibold">Aucun conteneur détecté</h3>
            <p className="mt-2 text-center text-sm text-muted-foreground">
              Créez une stack via DevEngine ou démarrez vos services avec docker-compose
            </p>
            <Button variant="outline" onClick={() => void loadContainers()} className="mt-4 gap-2">
              <RefreshCw className="h-4 w-4" />
              Recharger
            </Button>
          </CardContent>
        </Card>
      )}

      {/* No search results */}
      {!containersLoading && !filteredContainers.length && containerSearch && (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Search className="h-16 w-16 text-muted-foreground" />
            <h3 className="mt-4 text-lg font-semibold">Aucun résultat</h3>
            <p className="mt-2 text-center text-sm text-muted-foreground">
              Aucun conteneur ne correspond à "{containerSearch}"
            </p>
          </CardContent>
        </Card>
      )}

      {filteredContainers.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Conteneurs</CardTitle>
            <CardDescription>Groupés par projet docker-compose</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {serviceGroups.map((g) => {
                const open = servicesExpanded[g.project] ?? (g.project.startsWith("devengine_") && g.running > 0);
                const deleteContainerId = g.containers[0]?.id ?? null;
                const canDeleteGroup = g.project !== "standalone" && !!deleteContainerId;
                return (
                  <div key={g.project} className="rounded-lg border">
                    <div className="flex w-full items-center justify-between gap-3 px-4 py-3 hover:bg-muted/40">
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        onClick={() => setServiceExpanded(g.project, !open)}
                      >
                        {open ? <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
                        <div className="min-w-0">
                          <div className="truncate font-semibold">{g.title}</div>
                          <div className="truncate text-xs text-muted-foreground">{g.project === "standalone" ? "Sans docker-compose" : g.project}</div>
                        </div>
                      </button>
                      <div className="flex shrink-0 items-center gap-2">
                        <Badge
                          variant={g.running > 0 ? "default" : "secondary"}
                          className={g.running > 0 ? "bg-green-500 hover:bg-green-600" : ""}
                        >
                          {g.running}/{g.any}
                        </Badge>
                        {canDeleteGroup ? (
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={!deleteContainerId || containerBusy === deleteContainerId}
                            onClick={() => {
                              if (!deleteContainerId) return;
                              openDelete(deleteContainerId, g.title, g.project, g.any);
                            }}
                            className="gap-2"
                          >
                            <Trash2 className="h-4 w-4" />
                            Supprimer
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    {open ? (
                      <div className="border-t p-4">
                        <div className="space-y-2">
                          {g.containers.map((c) => {
                            const state = (c.state ?? "").toLowerCase();
                            const isRunning = state === "running";
                            const busy = containerBusy === c.id;
                            const title = c.name || c.id.slice(0, 12);
                            const ports = (c.ports ?? [])
                              .map((p) => {
                                const pub = p.public_port ? String(p.public_port) : null;
                                const priv = p.private_port ? String(p.private_port) : null;
                                const proto = p.type ? `/${p.type}` : "";
                                if (pub && priv) return `${pub}→${priv}${proto}`;
                                if (priv) return `${priv}${proto}`;
                                return null;
                              })
                              .filter(Boolean)
                              .join(", ");

                            return (
                              <div key={c.id} className="rounded-lg border p-3">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-2">
                                      <Circle className={`h-2.5 w-2.5 fill-current ${isRunning ? "text-green-500 animate-pulse" : "text-gray-400"}`} />
                                      <div className="truncate font-medium">{title}</div>
                                      <Badge variant="secondary" className="font-mono text-xs">
                                        {c.image}
                                      </Badge>
                                    </div>
                                    {ports ? (
                                      <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                                        <ExternalLink className="h-3 w-3" />
                                        <span className="font-mono">{ports}</span>
                                      </div>
                                    ) : (
                                      <div className="mt-1 text-xs text-muted-foreground">{c.status ? c.status : c.state ?? "—"}</div>
                                    )}
                                  </div>

                                  <div className="flex shrink-0 items-center gap-2">
                                    {isRunning ? (
                                      <>
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          disabled={busy}
                                          onClick={() => runContainerAction(c.id, "restart")}
                                          className="gap-2"
                                        >
                                          <RotateCw className="h-4 w-4" />
                                          Restart
                                        </Button>
                                        <Button
                                          size="sm"
                                          variant="destructive"
                                          disabled={busy}
                                          onClick={() => runContainerAction(c.id, "stop")}
                                          className="gap-2"
                                        >
                                          <Square className="h-4 w-4" />
                                          Stop
                                        </Button>
                                      </>
                                    ) : (
                                      <Button size="sm" disabled={busy} onClick={() => runContainerAction(c.id, "start")} className="gap-2">
                                        <Play className="h-4 w-4" />
                                        Start
                                      </Button>
                                    )}
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      disabled={busy}
                                      onClick={() => openLogs(c.id)}
                                      className="gap-2"
                                    >
                                      <FileText className="h-4 w-4" />
                                      Logs
                                    </Button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      ) : null}

      <LogsDialog
        open={logs.open}
        onOpenChange={(open) => {
          if (!open) closeLogsModal();
        }}
        container={logsContainer}
        loading={logs.loading}
        content={logs.content}
      />

      <DeleteStackDialog
        open={del.open}
        onOpenChange={(open) => {
          if (!open) closeDeleteModal();
        }}
        targetTitle={del.title}
        targetProject={del.project}
        targetCount={del.count}
        busy={!!del.containerId && containerBusy === del.containerId}
        canConfirm={!!del.containerId}
        onCancel={closeDeleteModal}
        onConfirm={() => {
          if (!del.containerId) return;
          runDelete(del.containerId);
        }}
      />

    </div>
  );
}
