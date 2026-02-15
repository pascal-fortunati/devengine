import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { TopBar } from "@/components/layout/TopBar";
import {
  hostsApply,
  proxyStatus,
  proxyUp,
  sslMkcertDiagnose,
  sslMkcertOpenInstall,
  sslMkcertSetup,
  type DockerDiagnostics,
  type HostsEntry,
  type HostsApplyResult,
  type MkcertDiagnostics,
  type ProxyStatus,
} from "@/lib/docker";
import { useAppStore } from "@/stores/appStore";
import { useSetupWizardStore } from "@/stores/setupWizardStore";
import { useToastStore } from "@/stores/toastStore";
import logoTopUrl from "@/assets/img/logo_top.png";
import { 
  CheckCircle2, 
  Loader2, 
  Play, 
  AlertCircle, 
  RefreshCw, 
  FolderOpen, 
  ShieldCheck, 
  Globe,
  ChevronRight,
  Terminal,
  Server,
  Lock,
  FileText,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

type SetupWizardPageProps = {
  dockerDiag: DockerDiagnostics | null;
  dockerError: string | null;
  onRefresh: () => Promise<void>;
  onRunAction: (actionId: string) => Promise<{ ok: boolean; message: string }>;
  onComplete: () => void;
};

type StepStatus = "complete" | "active" | "pending" | "error";

type StepItem = {
  id: string;
  title: string;
  description: string;
  status: StepStatus;
  actions: { id: string; title: string; requires_admin: boolean }[];
  info: string | null;
  icon: typeof Terminal;
  customActions?: ReactNode;
};

function normalizeBaseDomain(v: string) {
  return v.trim().replace(/^\.+/, "").replace(/\.+$/, "").toLowerCase();
}

function loadManagedHostsEntries(): HostsEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem("devengine.hosts_entries");
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: HostsEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const ip = rec["ip"];
      const host = rec["host"];
      if ((ip === "127.0.0.1" || ip === "::1") && typeof host === "string" && host.trim()) {
        out.push({ ip, host: host.trim().replace(/\.$/, "").toLowerCase() } as HostsEntry);
      }
    }
    return out;
  } catch {
    return [];
  }
}

function saveManagedHostsEntries(entries: HostsEntry[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem("devengine.hosts_entries", JSON.stringify(entries));
}

export function SetupWizardPage({ dockerDiag, dockerError, onRefresh, onRunAction, onComplete }: SetupWizardPageProps) {
  const dockerActions = dockerDiag?.actions ?? [];
  const settings = useAppStore((s) => s.settings);
  const patchSettings = useAppStore((s) => s.patchSettings);
  const themePreference = useAppStore((s) => s.themePreference);
  const setThemePreference = useAppStore((s) => s.setThemePreference);
  const pushToast = useToastStore((s) => s.pushToast);
  const activeStepId = useSetupWizardStore((s) => s.activeStepId);
  const setActiveStepId = useSetupWizardStore((s) => s.setActiveStepId);
  const actionBusyId = useSetupWizardStore((s) => s.actionBusyId);
  const setActionBusyId = useSetupWizardStore((s) => s.setActionBusyId);

  const [proxy, setProxy] = useState<ProxyStatus | null>(null);
  const [mkcert, setMkcert] = useState<MkcertDiagnostics | null>(null);
  const [hostsRes, setHostsRes] = useState<HostsApplyResult | null>(null);
  const [busy, setBusy] = useState<null | "refresh" | "proxy_up" | "mkcert_setup" | "hosts_apply">(null);

  const stepWslInstalled = dockerDiag?.wsl_installed ?? false;
  const stepUbuntuInstalled = dockerDiag?.wsl_ubuntu_installed ?? false;
  const stepDockerInstalled = dockerDiag?.docker_cli_ok ?? false;
  const stepEngineRunning = dockerDiag?.engine_ok ?? false;

  const wslActions = dockerActions.filter((a) => a.id === "install_wsl2");
  const wslUbuntuActions = dockerActions.filter((a) => a.id === "wsl_install_ubuntu");
  const wslDockerSetupActions = dockerActions.filter((a) => a.id === "wsl_docker_setup");
  const wslUseEngineActions = dockerActions.filter((a) => a.id === "wsl_use_engine");
  const dockerHostResetActions = dockerActions.filter((a) => a.id === "docker_host_reset");

  const runAction = async (actionId: string) => {
    if (actionBusyId) return;
    setActionBusyId(actionId);
    try {
      const action = dockerActions.find((a) => a.id === actionId);
      pushToast({
        title: "En cours…",
        description: action?.title ?? "Action en cours d'exécution.",
        variant: "secondary",
      });
      const res = await onRunAction(actionId);
      if (!res.ok) {
        pushToast({ title: "Setup", description: res.message, variant: "destructive" });
        return;
      }
      pushToast({ title: "✓ Succès", description: res.message, variant: "default" });
      await onRefresh();
    } catch (e) {
      pushToast({ title: "Erreur", description: String(e), variant: "destructive" });
    } finally {
      setActionBusyId(null);
    }
  };

  const baseDomainNormalized = useMemo(() => normalizeBaseDomain(settings.baseDomain), [settings.baseDomain]);

  const refreshProxySsl = useCallback(
    async (opts?: { showBusy?: boolean }) => {
      if (!stepEngineRunning) return;
      const showBusy = opts?.showBusy ?? false;
      if (showBusy) setBusy("refresh");
      try {
        const [pRes, mRes] = await Promise.allSettled([proxyStatus(), sslMkcertDiagnose()]);
        if (pRes.status === "fulfilled") {
          setProxy(pRes.value);
        } else {
          setProxy({ running: false, message: String(pRes.reason) });
        }
        if (mRes.status === "fulfilled") {
          setMkcert(mRes.value);
        } else {
          setMkcert({
            mkcert_ok: false,
            mkcert_version: null,
            caroot: null,
            cert_ready: false,
            cert_path: null,
            key_path: null,
            message: String(mRes.reason),
          });
        }
      } finally {
        if (showBusy) setBusy(null);
      }
    },
    [stepEngineRunning],
  );

  useEffect(() => {
    if (!stepEngineRunning) return;
    void refreshProxySsl({ showBusy: false });
    const t = window.setInterval(() => void refreshProxySsl({ showBusy: false }), 8000);
    return () => window.clearInterval(t);
  }, [refreshProxySsl, stepEngineRunning]);

  useEffect(() => {
    if (!dockerDiag) return;
    const proxyOk = proxy?.running ?? false;
    const sslOk = settings.sslEnabled ? !!mkcert?.cert_ready : true;
    const hostsOk = settings.manageHosts ? !!hostsRes?.ok : true;

    const desired =
      stepEngineRunning
        ? !proxyOk
          ? "proxy"
          : !sslOk || !hostsOk
            ? "ssl_hosts"
            : "ssl_hosts"
        : !stepWslInstalled
          ? "wsl2"
          : !stepUbuntuInstalled
            ? "ubuntu"
            : "docker_wsl";

    if (activeStepId !== desired) setActiveStepId(desired);
  }, [
    activeStepId,
    mkcert?.cert_ready,
    proxy?.running,
    hostsRes?.ok,
    setActiveStepId,
    settings.manageHosts,
    settings.sslEnabled,
    stepEngineRunning,
    stepUbuntuInstalled,
    stepWslInstalled,
    dockerDiag,
  ]);

  const doMkcertSetup = useCallback(async () => {
    if (!stepEngineRunning) return;
    const domain = baseDomainNormalized;
    if (!domain) {
      pushToast({ title: "Domaine invalide", description: "Renseigne un domaine de base.", variant: "destructive" });
      return;
    }
    setBusy("mkcert_setup");
    try {
      const res = await sslMkcertSetup(domain);
      pushToast({ title: res.ok ? "✓ SSL" : "Erreur SSL", description: res.message, variant: res.ok ? "default" : "destructive" });
      await refreshProxySsl({ showBusy: false });
    } catch (e) {
      pushToast({ title: "Erreur", description: String(e), variant: "destructive" });
    } finally {
      setBusy(null);
    }
  }, [baseDomainNormalized, pushToast, refreshProxySsl, stepEngineRunning]);

  const doHostsApply = useCallback(async () => {
    if (!stepEngineRunning) return;
    const domain = baseDomainNormalized;
    if (!domain) return;
    setBusy("hosts_apply");
    try {
      const existing = loadManagedHostsEntries();
      const testHost = { ip: "127.0.0.1", host: `devengine-test.${domain}` } as HostsEntry;
      const map = new Map<string, HostsEntry>();
      for (const e of existing) map.set(e.host, e);
      map.set(testHost.host, testHost);
      const merged = Array.from(map.values()).sort((a, b) => a.host.localeCompare(b.host));
      const res = await hostsApply(merged);
      setHostsRes(res);
      if (res.ok) {
        saveManagedHostsEntries(merged);
        pushToast({ title: "✓ Hosts", description: res.message, variant: "default" });
      } else {
        pushToast({
          title: "Erreur hosts",
          description: res.requires_admin ? "Admin requis" : res.message,
          variant: "destructive",
        });
      }
    } catch (e) {
      pushToast({ title: "Erreur", description: String(e), variant: "destructive" });
    } finally {
      setBusy(null);
    }
  }, [baseDomainNormalized, pushToast, stepEngineRunning]);

  const doProxyUp = useCallback(async () => {
    if (!stepEngineRunning) return;
    const domain = baseDomainNormalized;
    if (!domain) {
      pushToast({ title: "Proxy", description: "Domaine requis.", variant: "destructive" });
      return;
    }
    setBusy("proxy_up");
    try {
      if (settings.sslEnabled) {
        const diag = await sslMkcertDiagnose();
        setMkcert(diag);
        if (!diag.mkcert_ok || !diag.cert_ready) {
          const r = await sslMkcertSetup(domain);
          if (!r.ok) {
            pushToast({ title: "Erreur SSL", description: r.message, variant: "destructive" });
            return;
          }
        }
      }
      const res = await proxyUp(domain, settings.sslEnabled);
      pushToast({ title: res.ok ? "✓ Proxy" : "Erreur", description: res.message, variant: res.ok ? "default" : "destructive" });
      await refreshProxySsl({ showBusy: false });
    } catch (e) {
      pushToast({ title: "Erreur", description: String(e), variant: "destructive" });
    } finally {
      setBusy(null);
    }
  }, [baseDomainNormalized, pushToast, refreshProxySsl, settings.sslEnabled, stepEngineRunning]);

  const steps: StepItem[] = [];

  const wizardStatusFor = (id: "wsl2" | "ubuntu" | "docker_wsl" | "proxy" | "ssl_hosts"): StepStatus => {
    if (id === "wsl2" && stepWslInstalled) return activeStepId === "wsl2" ? "active" : "complete";
    if (id === "ubuntu" && stepUbuntuInstalled) return activeStepId === "ubuntu" ? "active" : "complete";
    if (stepEngineRunning && (id === "wsl2" || id === "ubuntu" || id === "docker_wsl")) return "complete";
    return activeStepId === id ? "active" : "pending";
  };

  steps.push({
    id: "wsl2",
    title: "Activer WSL2",
    description: "Windows Subsystem for Linux",
    status: wizardStatusFor("wsl2"),
    actions: wslActions,
    info: stepWslInstalled ? "WSL2 détecté." : null,
    icon: Terminal,
    customActions: stepWslInstalled ? (
      <Button variant="outline" onClick={() => setActiveStepId("ubuntu")} className="w-full">
        Continuer
      </Button>
    ) : null,
  });

  steps.push({
    id: "ubuntu",
    title: "Installer Ubuntu",
    description: "Distribution Linux pour Docker",
    status: wizardStatusFor("ubuntu"),
    actions: wslUbuntuActions,
    info: stepUbuntuInstalled ? "Ubuntu détecté." : null,
    icon: Server,
    customActions: stepUbuntuInstalled ? (
      <Button variant="outline" onClick={() => setActiveStepId("docker_wsl")} className="w-full">
        Continuer
      </Button>
    ) : null,
  });

  steps.push({
    id: "docker_wsl",
    title: "Docker Engine",
    description: "Moteur Docker dans WSL",
    status: wizardStatusFor("docker_wsl"),
    actions: [...wslDockerSetupActions, ...wslUseEngineActions, ...dockerHostResetActions],
    info: [
      stepDockerInstalled ? `✓ Docker CLI: ${dockerDiag?.docker_cli_version || "OK"}` : "⚠ Docker CLI manquant",
      stepEngineRunning ? "✓ Engine connecté" : "Engine non connecté",
    ]
      .filter(Boolean)
      .join(" · "),
    icon: Server,
  });

  if (stepEngineRunning) {
    const proxyOk = proxy?.running ?? false;
    const sslOk = settings.sslEnabled ? !!mkcert?.cert_ready : true;
    const hostsOk = settings.manageHosts ? !!hostsRes?.ok : true;

    steps.push({
      id: "proxy",
      title: "Proxy & Domaines",
      description: "Traefik avec zéro configuration",
      status: proxyOk ? "complete" : wizardStatusFor("proxy"),
      actions: [],
      info: proxyOk ? "✓ Actif (80/443)" : "Inactif",
      icon: Globe,
      customActions: (
        <div className="mt-4 space-y-4">
          <div className="rounded-lg border bg-muted/30 p-4">
            <Label className="text-sm font-medium">Domaine de base</Label>
            <Input
              value={settings.baseDomain}
              onChange={(e) => patchSettings({ baseDomain: e.target.value })}
              placeholder="devengine.dev"
              className="mt-2"
            />
            <p className="mt-1.5 text-xs text-muted-foreground">
              Exemple: <code className="rounded bg-muted px-1.5 py-0.5 font-mono">mon-projet.{baseDomainNormalized || "devengine.dev"}</code>
            </p>
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-lg border p-3 transition-all hover:bg-muted/30">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4" />
              <span className="text-sm font-medium">HTTPS (mkcert)</span>
            </div>
            <Switch checked={settings.sslEnabled} onCheckedChange={(v) => patchSettings({ sslEnabled: v })} />
          </label>

          <div className="flex gap-2">
            <Button onClick={() => void doProxyUp()} disabled={busy !== null} className="flex-1 gap-2">
              {busy === "proxy_up" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
              Démarrer
            </Button>
            <Button variant="outline" onClick={() => void refreshProxySsl({ showBusy: true })} disabled={busy !== null}>
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
        </div>
      ),
    });

    steps.push({
      id: "ssl_hosts",
      title: "SSL & Hosts",
      description: "Certificats et résolution DNS",
      status: sslOk && hostsOk ? "complete" : proxyOk ? wizardStatusFor("ssl_hosts") : "pending",
      actions: [],
      info: [
        `mkcert: ${mkcert?.mkcert_ok ? "✓" : "✗"}`,
        `cert: ${mkcert?.cert_ready ? "✓" : "✗"}`,
        `hosts: ${hostsRes?.ok ? "✓" : settings.manageHosts ? "?" : "off"}`,
      ].join(" · "),
      icon: ShieldCheck,
      customActions: (
        <div className="mt-4 space-y-4">
          <label className="flex cursor-pointer items-center justify-between rounded-lg border p-3 transition-all hover:bg-muted/30">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4" />
              <span className="text-sm font-medium">Gérer hosts</span>
            </div>
            <Switch checked={settings.manageHosts} onCheckedChange={(v) => patchSettings({ manageHosts: v })} />
          </label>

          <div className="grid gap-2 sm:grid-cols-2">
            <Button variant="outline" onClick={() => void sslMkcertOpenInstall()} disabled={busy !== null} className="gap-2">
              <FolderOpen className="h-4 w-4" />
              Télécharger
            </Button>
            <Button onClick={() => void doMkcertSetup()} disabled={busy !== null} className="gap-2">
              {busy === "mkcert_setup" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
              Installer CA
            </Button>
          </div>

          <Button
            variant="outline"
            onClick={() => void doHostsApply()}
            disabled={busy !== null || !settings.manageHosts}
            className="w-full gap-2"
          >
            {busy === "hosts_apply" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
            Tester hosts
          </Button>
        </div>
      ),
    });
  }

  const completedSteps = steps.filter((s) => s.status === "complete").length;
  const progress = (completedSteps / steps.length) * 100;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="fixed left-0 right-0 top-0 z-50">
        <TopBar
          title="Assistant d'installation"
          themePreference={themePreference}
          onThemeChange={setThemePreference}
          rightSlot={
            <Button variant="ghost" size="sm" onClick={onRefresh} disabled={busy !== null} className="gap-2">
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          }
        />
      </div>

      <div className="mx-auto max-w-4xl px-6 pb-12 pt-24">
        {/* Hero */}
        <div className="mb-12 text-center">
          <div className="mx-auto mb-4 flex items-center justify-center">
            <img src={logoTopUrl} alt="DevEngine" className="h-16 w-16 select-none object-contain" draggable={false} />
          </div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            <span className="text-foreground">Configuration </span>
            <span className="text-foreground">Dev</span>
            <span className="text-sky-600 dark:text-sky-400">Engine</span>
          </h1>
          <p className="mt-3 text-sm text-muted-foreground sm:text-base">Docker via WSL2 en quelques clics</p>
        </div>

        {/* Progress */}
        <Card className="mb-8">
          <CardContent className="p-6">
            <div className="mb-3 flex items-center justify-between text-sm">
              <span className="font-medium">Progression</span>
              <span className="text-muted-foreground">
                {completedSteps}/{steps.length} étapes
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-all duration-700"
                style={{ width: `${progress}%` }}
              />
            </div>
          </CardContent>
        </Card>

        <div className="mb-8 flex flex-wrap gap-2">
          <Button variant="outline" onClick={onRefresh} disabled={busy !== null || actionBusyId !== null} className="gap-2">
            {busy === "refresh" || actionBusyId ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Re-tester
          </Button>
          <Button
            variant="outline"
            onClick={() => setActiveStepId("wsl2")}
            disabled={busy !== null || actionBusyId !== null}
          >
            Retour étape 1
          </Button>
        </div>

        {/* Steps */}
        <div className="space-y-4">
          {steps.map((step, idx) => {
            const Icon = step.icon;
            const isComplete = step.status === "complete";
            const isActive = step.status === "active";

            return (
              <Card
                key={step.id}
                className={`overflow-hidden transition-all ${
                  isActive
                    ? "border-primary shadow-lg ring-1 ring-primary/20"
                    : isComplete
                      ? "border-green-500/30 bg-green-500/5"
                      : "border-muted/60 hover:border-muted"
                }`}
              >
                <CardContent className="p-6">
                  <div className="flex items-start gap-4">
                    {/* Step Number + Icon */}
                    <div className="flex shrink-0 flex-col items-center gap-2">
                      <div
                        className={`flex h-12 w-12 items-center justify-center rounded-full ${
                          isComplete
                            ? "bg-green-500"
                            : isActive
                              ? "bg-primary"
                              : "bg-muted"
                        }`}
                      >
                        {isComplete ? (
                          <CheckCircle2 className="h-6 w-6 text-white" />
                        ) : (
                          <Icon className={`h-6 w-6 ${isActive ? "text-primary-foreground" : "text-muted-foreground"}`} />
                        )}
                      </div>
                      {idx < steps.length - 1 && (
                        <div className={`h-8 w-0.5 ${isComplete ? "bg-green-500/30" : "bg-muted"}`} />
                      )}
                    </div>

                    {/* Content */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <h3 className="font-semibold text-lg">{step.title}</h3>
                          <p className="mt-0.5 text-sm text-muted-foreground">{step.description}</p>
                        </div>
                        <Badge
                          variant={isComplete ? "default" : isActive ? "secondary" : "outline"}
                          className={isComplete ? "bg-green-500 hover:bg-green-600" : ""}
                        >
                          {isComplete ? "✓ OK" : isActive ? "En cours" : "En attente"}
                        </Badge>
                      </div>

                      {/* Info */}
                      {step.info && (isActive || isComplete) && (
                        <div className="mt-3 rounded-lg bg-muted/50 px-3 py-2 text-sm text-muted-foreground whitespace-pre-wrap break-words">
                          {step.info}
                        </div>
                      )}

                      {/* Actions */}
                      {step.actions.length > 0 && !isComplete && isActive && (
                        <div className="mt-4 flex flex-wrap gap-2">
                          {step.actions.map((action) => (
                            <Button
                              key={action.id}
                              onClick={() => void runAction(action.id)}
                              variant={action.requires_admin ? "default" : "outline"}
                              disabled={busy !== null || actionBusyId !== null}
                              className="gap-2"
                            >
                              {actionBusyId === action.id && <Loader2 className="h-4 w-4 animate-spin" />}
                              {action.title}
                            </Button>
                          ))}
                        </div>
                      )}

                      {/* Custom Actions */}
                      {step.customActions && isActive && (
                        <div className="mt-4">
                          {step.customActions}
                        </div>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        {/* Error */}
        {dockerError && (
          <Card className="mt-6 border-destructive/50 bg-destructive/5">
            <CardContent className="flex items-start gap-3 p-4">
              <AlertCircle className="h-5 w-5 shrink-0 text-destructive" />
              <div className="min-w-0">
                <p className="font-medium text-destructive">Erreur détectée</p>
                <pre className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">{dockerError}</pre>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Continue Button */}
        <Card className="mt-8 border-2 border-dashed">
          <CardContent className="p-8 text-center">
            <h3 className="text-xl font-bold">Prêt à continuer ?</h3>
            <p className="mt-2 text-sm text-muted-foreground">
              {stepEngineRunning
                ? "Docker Engine est opérationnel. Configure le proxy/SSL puis lance DevEngine !"
                : "Termine l'installation Docker (WSL2) pour débloquer l'accès au Dashboard."}
            </p>
            <Button
              onClick={onComplete}
              disabled={!stepEngineRunning}
              size="lg"
              className="mt-6 gap-2"
            >
              Accéder au Dashboard
              <ChevronRight className="h-4 w-4" />
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
