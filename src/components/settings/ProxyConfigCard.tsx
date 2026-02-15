import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Combobox } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Globe, Loader2, Play, RotateCw, ShieldCheck, Square } from "lucide-react";

export type ProxyConfigCardProps = {
  dockerReady: boolean;
  busy: string | null;
  baseDomainNormalized: string;
  proxyRunning: boolean;
  settings: { baseDomain: string; proxyMode: "auto" | "force" | "off"; sslEnabled: boolean };
  onPatchSettings: (patch: Partial<ProxyConfigCardProps["settings"]>) => void;
  onProxyUp: () => void;
  onProxyDown: () => void;
  onProxyRestart: () => void;
};

export function ProxyConfigCard({
  dockerReady,
  busy,
  baseDomainNormalized,
  proxyRunning,
  settings,
  onPatchSettings,
  onProxyUp,
  onProxyDown,
  onProxyRestart,
}: ProxyConfigCardProps) {
  const startLabel = proxyRunning ? "Restart Proxy" : "Démarrer Proxy";
  const startBusy = busy === "proxy_up" || busy === "proxy_restart";

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Globe className="h-5 w-5" />
          Configuration Proxy
        </CardTitle>
        <CardDescription>Accédez à vos projets via des domaines locaux</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div>
          <Label className="mb-2 block">Domaine de base</Label>
          <Input value={settings.baseDomain} onChange={(e) => onPatchSettings({ baseDomain: e.target.value })} placeholder="devengine.dev" />
          <p className="mt-1.5 text-xs text-muted-foreground">
            Vos projets seront accessibles sur :{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono">nom-projet.{baseDomainNormalized || "devengine.dev"}</code>
          </p>
        </div>

        <div>
          <Label className="mb-2 block">Mode proxy</Label>
          <Combobox
            value={settings.proxyMode}
            onValueChange={(v) => onPatchSettings({ proxyMode: v as ProxyConfigCardProps["settings"]["proxyMode"] })}
            options={[
              { value: "auto", label: "Automatique (fallback sur ports si erreur)", keywords: ["auto", "fallback", "ports"] },
              { value: "force", label: "Forcé (pas de fallback)", keywords: ["force", "strict"] },
              { value: "off", label: "Désactivé", keywords: ["off", "disable"] },
            ]}
            placeholder="Choisir un mode…"
            searchPlaceholder="Rechercher…"
            triggerClassName="h-10"
          />
        </div>

        <div className="flex items-center justify-between rounded-lg border p-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4" />
            <Label>Activer HTTPS/TLS</Label>
          </div>
          <Switch checked={settings.sslEnabled} onCheckedChange={(v) => onPatchSettings({ sslEnabled: v })} />
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            disabled={busy !== null || !dockerReady || settings.proxyMode === "off"}
            onClick={() => (proxyRunning ? onProxyRestart() : onProxyUp())}
            className="flex-1 gap-2"
          >
            {startBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : proxyRunning ? <RotateCw className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            {startLabel}
          </Button>
          <Button
            variant="destructive"
            disabled={busy !== null || !dockerReady}
            onClick={onProxyDown}
            className="flex-1 gap-2"
          >
            {busy === "proxy_down" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Square className="h-4 w-4" />}
            Arrêter Proxy
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}