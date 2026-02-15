import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Sidebar, type AppPage } from "@/components/layout/Sidebar";
import { TopBar } from "@/components/layout/TopBar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/toaster";
import { dockerActionRun, dockerDiagnose, dockerPing, isTauriRuntime, proxyStatus, sslMkcertDiagnose, type DockerDiagnostics, type MkcertDiagnostics, type ProxyStatus } from "@/lib/docker";
import { PlaceholderPage } from "@/pages/PlaceholderPage";
import { useAppStore } from "@/stores/appStore";

const DashboardPage = lazy(() => import("@/pages/DashboardPage").then((m) => ({ default: m.DashboardPage })));
const ProjectsPage = lazy(() => import("@/pages/ProjectsPage").then((m) => ({ default: m.ProjectsPage })));
const ServicesPage = lazy(() => import("@/pages/ServicesPage").then((m) => ({ default: m.ServicesPage })));
const SettingsPage = lazy(() => import("@/pages/SettingsPage").then((m) => ({ default: m.SettingsPage })));
const SetupWizardPage = lazy(() => import("@/pages/SetupWizardPage").then((m) => ({ default: m.SetupWizardPage })));

type ThemePreference = "system" | "light" | "dark";

function resolveTheme(pref: ThemePreference) {
  if (pref === "light" || pref === "dark") return pref;
  if (typeof window === "undefined") return "light";
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyTheme(pref: ThemePreference) {
  const theme = resolveTheme(pref);
  const el = document.documentElement;
  el.classList.toggle("dark", theme === "dark");
}

export default function App() {
  const docker = useAppStore((s) => s.docker);
  const setDocker = useAppStore((s) => s.setDocker);
  const themePreference = useAppStore((s) => s.themePreference);
  const setThemePreference = useAppStore((s) => s.setThemePreference);

  const [page, setPage] = useState<AppPage>("dashboard");
  const [bootDone, setBootDone] = useState(false);
  const [setupVisible, setSetupVisible] = useState(false);
  const [dockerDiag, setDockerDiag] = useState<DockerDiagnostics | null>(null);
  const [proxy, setProxy] = useState<ProxyStatus | null>(null);
  const [mkcert, setMkcert] = useState<MkcertDiagnostics | null>(null);
  const bootDoneRef = useRef(false);
  const refreshSeqRef = useRef(0);

  useEffect(() => {
    if (typeof document === "undefined") return;
    applyTheme(themePreference);

    if (themePreference !== "system") return;
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;

    const handler = () => applyTheme("system");
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, [themePreference]);

  useEffect(() => {
    if (!bootDone) return;
    const el = document.getElementById("boot-splash");
    if (!el) return;
    el.remove();
  }, [bootDone]);

  const withTimeout = useCallback(async <T,>(promise: Promise<T>, ms: number): Promise<T> => {
    const timeoutPromise = new Promise<T>((_resolve, reject) => {
      const t = window.setTimeout(() => reject(new Error("Timeout")), ms);
      promise.finally(() => window.clearTimeout(t)).catch(() => {});
    });
    return await Promise.race([promise, timeoutPromise]);
  }, []);

  const refreshDockerState = useCallback(async (force?: boolean) => {
    const seq = (refreshSeqRef.current += 1);
    const isLatest = () => refreshSeqRef.current === seq;

    try {
      if (!isTauriRuntime()) {
        if (isLatest()) {
          setDocker({
            status: "unavailable",
            version: null,
            error: "Mode navigateur détecté.\nLance `bun run tauri dev` pour activer Docker/proxy/SSL.",
          });
          setDockerDiag(null);
        }
        return;
      }

      const res = await withTimeout(dockerPing(force), 12_000);
      if (res.type === "ok") {
        if (isLatest()) setDocker({ status: "ready", version: res.version ?? null, error: null });
        try {
          const diag = await withTimeout(dockerDiagnose(force), 12_000);
          if (isLatest()) setDockerDiag(diag);
        } catch {
          if (isLatest()) {
            setDockerDiag((cur) =>
              cur ?? {
                engine_ok: true,
                engine_message: null,
                engine_hint: null,
                docker_cli_ok: true,
                docker_cli_version: res.version ?? null,
                docker_cli_error: null,
                wsl_installed: false,
                wsl_ubuntu_installed: false,
                actions: [],
              },
            );
          }
        }
        return;
      }

      if (isLatest()) {
        setDocker({
          status: "unavailable",
          version: null,
          error: res.hint ? `${res.message}\n${res.hint}` : res.message,
        });
      }
      try {
        const diag = await withTimeout(dockerDiagnose(force), 12_000);
        if (isLatest()) setDockerDiag(diag);
      } catch {
        if (isLatest()) {
          setDockerDiag((cur) =>
            cur ?? {
              engine_ok: false,
              engine_message: res.message,
              engine_hint: res.hint ?? null,
              docker_cli_ok: false,
              docker_cli_version: null,
              docker_cli_error: null,
              wsl_installed: false,
              wsl_ubuntu_installed: false,
              actions: [],
            },
          );
        }
      }
    } catch (err) {
      if (isLatest()) {
        const msg = String(err);
        setDocker({
          status: "unavailable",
          version: null,
          error: msg === "Error: Timeout" || msg === "Timeout" ? "Docker: vérification trop longue (timeout)." : msg,
        });
        setDockerDiag((cur) =>
          cur ?? {
            engine_ok: false,
            engine_message: null,
            engine_hint: null,
            docker_cli_ok: false,
            docker_cli_version: null,
            docker_cli_error: null,
            wsl_installed: false,
            wsl_ubuntu_installed: false,
            actions: [],
          },
        );
      }
    } finally {
      if (!bootDoneRef.current) {
        bootDoneRef.current = true;
        setBootDone(true);
      }
    }
  }, [setDocker, withTimeout]);

  useEffect(() => {
    void refreshDockerState(false);
  }, [refreshDockerState]);

  const refreshProxySsl = useCallback(async () => {
    if (!isTauriRuntime()) return;
    if (docker.status !== "ready") return;
    try {
      const [p, m] = await Promise.all([proxyStatus(), sslMkcertDiagnose()]);
      setProxy(p);
      setMkcert(m);
    } catch (e) {
      setProxy({ running: false, message: String(e) });
      setMkcert(null);
    }
  }, [docker.status]);

  useEffect(() => {
    if (docker.status !== "ready") {
      setProxy(null);
      setMkcert(null);
      return;
    }
    void refreshProxySsl();
    const t = window.setInterval(() => void refreshProxySsl(), 8000);
    return () => window.clearInterval(t);
  }, [docker.status, refreshProxySsl]);

  const onRetestDocker = useCallback(async () => {
    setDocker({ status: "checking", version: null, error: null });
    await refreshDockerState(true);
  }, [refreshDockerState, setDocker]);

  const dockerLabel =
    docker.status === "ready"
      ? `OK${docker.version ? ` (${docker.version})` : ""}`
      : docker.status === "checking"
        ? "Vérification..."
        : "Indisponible";

  const dockerBadgeVariant =
    docker.status === "ready" ? "default" : docker.status === "checking" ? "secondary" : "destructive";

  const onboardingComplete = useAppStore((s) => s.onboardingComplete);
  const setOnboardingComplete = useAppStore((s) => s.setOnboardingComplete);

  useEffect(() => {
    if (!isTauriRuntime() || !bootDone) return;
    if (onboardingComplete && docker.status === "ready") {
      setSetupVisible(false);
      return;
    }
    if (!onboardingComplete || docker.status === "unavailable") {
      setSetupVisible(true);
    }
  }, [bootDone, docker.status, onboardingComplete]);

  const needsSetup = isTauriRuntime() && bootDone && (setupVisible || !onboardingComplete || docker.status === "unavailable");

  const headerTitle =
    page === "dashboard"
      ? "Dashboard"
      : page === "services"
        ? "Services"
        : page === "projects"
          ? "Projets"
          : page === "logs"
            ? "Logs"
            : page === "terminal"
              ? "Terminal"
              : "Paramètres";

  const placeholderDescription = useMemo(() => {
    if (page === "logs") return "Logs: agrégation par service + par projet, streaming temps réel.";
    return "Terminal: multi-onglets + contexte projet + raccourcis.";
  }, [page]);

  if (isTauriRuntime() && !bootDone) {
    return <Toaster />;
  }

  if (needsSetup) {
    return (
      <>
        <Toaster />
        <Suspense fallback={null}>
          <SetupWizardPage
            dockerDiag={dockerDiag}
            dockerError={docker.error}
            onRefresh={onRetestDocker}
            onRunAction={async (actionId) => dockerActionRun(actionId)}
            onComplete={() => setOnboardingComplete(true)}
          />
        </Suspense>
      </>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Toaster />
      <div className="flex min-h-screen">
        <Sidebar
          page={page}
          onNavigate={setPage}
          dockerLabel={dockerLabel}
          dockerBadgeVariant={dockerBadgeVariant}
          dockerError={docker.error}
          proxyRunning={docker.status === "ready" ? (proxy?.running ?? null) : null}
          mkcertOk={docker.status === "ready" ? (mkcert?.mkcert_ok ?? null) : null}
          certReady={docker.status === "ready" ? (mkcert?.cert_ready ?? null) : null}
        />

        <main className="flex-1 md:pl-[200px]">
          <div className="fixed left-0 right-0 top-0 z-50 md:left-[200px]">
            <TopBar
              title={headerTitle}
              themePreference={themePreference}
              onThemeChange={setThemePreference}
              rightSlot={
                docker.status === "ready" ? null : (
                  <div className="flex items-center gap-2">
                    <Badge variant={dockerBadgeVariant as never}>Docker: {dockerLabel}</Badge>
                    <Button variant="outline" size="sm" onClick={onRetestDocker} disabled={docker.status === "checking"}>
                      Re-tester
                    </Button>
                  </div>
                )
              }
            />
          </div>

          <div className="w-full px-6 pb-6 pt-[109px]">
            <Suspense fallback={<div className="h-[60vh]" />}>
              {page === "dashboard" ? <DashboardPage dockerReady={docker.status === "ready"} onOpenServices={() => setPage("services")} /> : null}
              {page === "projects" ? <ProjectsPage /> : null}
              {page === "services" ? <ServicesPage /> : null}
              {page === "settings" ? <SettingsPage /> : null}
              {page !== "dashboard" && page !== "services" && page !== "projects" && page !== "settings" ? (
                <PlaceholderPage title={headerTitle} description={placeholderDescription} />
              ) : null}
            </Suspense>
          </div>
        </main>
      </div>
    </div>
  );
}
