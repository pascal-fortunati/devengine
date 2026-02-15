import { Button } from "@/components/ui/button";
import {
  hostsApply,
  proxyDown,
  proxyStatus,
  proxyUp,
  sslMkcertDiagnose,
  sslMkcertSetup,
  type HostsEntry,
} from "@/lib/docker";
import { ProxyConfigCard } from "@/components/settings/ProxyConfigCard";
import { SslAndAdvancedCards } from "@/components/settings/SslAndAdvancedCards";
import { StatusCards } from "@/components/settings/StatusCards";
import { useAppStore } from "@/stores/appStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useToastStore } from "@/stores/toastStore";
import { 
  Loader2, 
  RefreshCw, 
} from "lucide-react";
import { useCallback, useEffect, useMemo } from "react";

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

export function SettingsPage() {
  const docker = useAppStore((s) => s.docker);
  const settings = useAppStore((s) => s.settings);
  const patchSettings = useAppStore((s) => s.patchSettings);
  const pushToast = useToastStore((s) => s.pushToast);

  const proxy = useSettingsStore((s) => s.proxy);
  const mkcert = useSettingsStore((s) => s.mkcert);
  const busy = useSettingsStore((s) => s.busy);
  const setProxy = useSettingsStore((s) => s.setProxy);
  const setMkcert = useSettingsStore((s) => s.setMkcert);
  const setBusy = useSettingsStore((s) => s.setBusy);

  const baseDomainNormalized = useMemo(() => normalizeBaseDomain(settings.baseDomain), [settings.baseDomain]);

  const refresh = useCallback(async (opts?: { showBusy?: boolean }) => {
    if (docker.status !== "ready") return;
    const showBusy = opts?.showBusy ?? false;
    const curBusy = useSettingsStore.getState().busy;
    if (!showBusy && curBusy !== null) return;
    if (showBusy) setBusy("refresh");
    try {
      const [p, m] = await Promise.all([proxyStatus(), sslMkcertDiagnose()]);
      setProxy(p);
      setMkcert(m);
    } catch (e) {
      pushToast({ title: "Erreur", description: String(e), variant: "destructive" });
    } finally {
      if (showBusy) setBusy(null);
    }
  }, [docker.status, pushToast, setBusy, setMkcert, setProxy]);

  useEffect(() => {
    if (docker.status !== "ready") return;
    void refresh({ showBusy: false });
    const t = window.setInterval(() => void refresh({ showBusy: false }), 8000);
    return () => window.clearInterval(t);
  }, [docker.status, refresh]);

  const doMkcertSetup = useCallback(async () => {
    if (docker.status !== "ready") return;
    const domain = baseDomainNormalized;
    if (!domain) {
      pushToast({ title: "Domaine invalide", description: "Renseigne un domaine de base.", variant: "destructive" });
      return;
    }
    setBusy("mkcert_setup");
    try {
      const res = await sslMkcertSetup(domain);
      pushToast({ title: "SSL mkcert", description: res.message, variant: res.ok ? "default" : "destructive" });
      await refresh({ showBusy: false });
    } catch (e) {
      pushToast({ title: "Erreur", description: String(e), variant: "destructive" });
    } finally {
      setBusy(null);
    }
  }, [baseDomainNormalized, docker.status, pushToast, refresh, setBusy]);

  const doProxyUp = useCallback(async () => {
    if (docker.status !== "ready") return;
    const domain = baseDomainNormalized;
    if (!domain) {
      pushToast({ title: "Domaine invalide", description: "Renseigne un domaine de base.", variant: "destructive" });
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
      pushToast({ title: "Proxy", description: res.message, variant: res.ok ? "default" : "destructive" });
      await refresh({ showBusy: false });
    } catch (e) {
      pushToast({ title: "Erreur", description: String(e), variant: "destructive" });
    } finally {
      setBusy(null);
    }
  }, [baseDomainNormalized, docker.status, pushToast, refresh, setBusy, setMkcert, settings.sslEnabled]);

  const doProxyRestart = useCallback(async () => {
    if (docker.status !== "ready") return;
    const domain = baseDomainNormalized;
    if (!domain) {
      pushToast({ title: "Domaine invalide", description: "Renseigne un domaine de base.", variant: "destructive" });
      return;
    }
    setBusy("proxy_restart");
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
      await proxyDown();
      const res = await proxyUp(domain, settings.sslEnabled);
      pushToast({ title: "Proxy", description: res.message, variant: res.ok ? "default" : "destructive" });
      await refresh({ showBusy: false });
    } catch (e) {
      pushToast({ title: "Erreur", description: String(e), variant: "destructive" });
    } finally {
      setBusy(null);
    }
  }, [baseDomainNormalized, docker.status, pushToast, refresh, setBusy, setMkcert, settings.sslEnabled]);

  const doProxyDown = useCallback(async () => {
    if (docker.status !== "ready") return;
    setBusy("proxy_down");
    try {
      const res = await proxyDown();
      pushToast({ title: "Proxy", description: res.message, variant: res.ok ? "default" : "destructive" });
      await refresh({ showBusy: false });
    } catch (e) {
      pushToast({ title: "Erreur", description: String(e), variant: "destructive" });
    } finally {
      setBusy(null);
    }
  }, [docker.status, pushToast, refresh, setBusy]);

  const doHostsTest = useCallback(async () => {
    if (docker.status !== "ready") return;
    setBusy("hosts_test");
    try {
      const res = await hostsApply(loadManagedHostsEntries());
      pushToast({ 
        title: "Fichier hosts", 
        description: res.ok ? res.message : (res.requires_admin ? "Accès admin requis" : res.message),
        variant: res.ok ? "default" : "destructive" 
      });
    } catch (e) {
      pushToast({ title: "Erreur", description: String(e), variant: "destructive" });
    } finally {
      setBusy(null);
    }
  }, [docker.status, pushToast, setBusy]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Paramètres</h1>
          <p className="text-muted-foreground mt-1">Configuration proxy, domaines et SSL</p>
        </div>
        <Button 
          variant="outline" 
          disabled={busy !== null || docker.status !== "ready"} 
          onClick={() => void refresh({ showBusy: true })} 
          className="gap-2"
        >
          {busy === "refresh" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Actualiser
        </Button>
      </div>

      <StatusCards
        baseDomainNormalized={baseDomainNormalized}
        proxyRunning={proxy?.running ?? false}
        proxyMessage={proxy?.message ?? null}
        mkcertOk={mkcert?.mkcert_ok ?? false}
        mkcertVersion={mkcert?.mkcert_version ?? null}
        certReady={mkcert?.cert_ready ?? false}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <ProxyConfigCard
          dockerReady={docker.status === "ready"}
          busy={busy}
          baseDomainNormalized={baseDomainNormalized}
          proxyRunning={proxy?.running ?? false}
          settings={{ baseDomain: settings.baseDomain, proxyMode: settings.proxyMode, sslEnabled: settings.sslEnabled }}
          onPatchSettings={(patch) => patchSettings(patch)}
          onProxyUp={() => void doProxyUp()}
          onProxyRestart={() => void doProxyRestart()}
          onProxyDown={() => void doProxyDown()}
        />

        <SslAndAdvancedCards
          dockerReady={docker.status === "ready"}
          busy={busy}
          baseDomainNormalized={baseDomainNormalized}
          mkcert={mkcert}
          settings={{ manageHosts: settings.manageHosts, exposeDbPorts: settings.exposeDbPorts }}
          onPatchSettings={(patch) => patchSettings(patch)}
          onMkcertSetup={() => void doMkcertSetup()}
          onHostsTest={() => void doHostsTest()}
        />
      </div>
    </div>
  );
}