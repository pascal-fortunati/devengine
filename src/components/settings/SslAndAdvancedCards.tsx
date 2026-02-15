import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { AlertCircle, FileText, Info, Loader2, Settings2, ShieldCheck } from "lucide-react";

export type SslAndAdvancedCardsProps = {
  dockerReady: boolean;
  busy: string | null;
  baseDomainNormalized: string;
  mkcert: { mkcert_version?: string | null; caroot?: string | null } | null;
  settings: { manageHosts: boolean; exposeDbPorts: boolean };
  onPatchSettings: (patch: Partial<SslAndAdvancedCardsProps["settings"]>) => void;
  onMkcertSetup: () => void;
  onHostsTest: () => void;
};

export function SslAndAdvancedCards({
  dockerReady,
  busy,
  baseDomainNormalized,
  mkcert,
  settings,
  onPatchSettings,
  onMkcertSetup,
  onHostsTest,
}: SslAndAdvancedCardsProps) {
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5" />
            Certificats SSL (mkcert)
          </CardTitle>
          <CardDescription>Certificat wildcard pour *.{baseDomainNormalized || "devengine.dev"}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {mkcert?.mkcert_version ? (
            <div className="rounded-lg border bg-blue-500/5 p-3">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Info className="h-4 w-4 text-blue-500" />
                Informations
              </div>
              <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                <p>
                  Version: <code className="font-mono">{mkcert.mkcert_version}</code>
                </p>
                {mkcert.caroot ? (
                  <p>
                    CAROOT: <code className="font-mono">{mkcert.caroot}</code>
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="rounded-lg border border-orange-500/50 bg-orange-500/5 p-3">
            <div className="flex items-start gap-2">
              <AlertCircle className="h-4 w-4 text-orange-500 mt-0.5 shrink-0" />
              <div className="text-xs text-muted-foreground">
                <p className="font-medium text-foreground">Fallback automatique</p>
                <p className="mt-1">
                  Si l'activation SSL échoue, DevEngine repasse automatiquement en <code className="font-mono">http://localhost:port</code>
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <Button disabled={busy !== null || !dockerReady || !baseDomainNormalized} onClick={onMkcertSetup} className="w-full gap-2">
              {busy === "mkcert_setup" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Settings2 className="h-4 w-4" />}
              Installer CA + Générer Certificat
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Settings2 className="h-5 w-5" />
            Options avancées
          </CardTitle>
          <CardDescription>Gestion réseau et exposition des services</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
              <div>
                <div className="text-sm font-medium">Gérer le fichier hosts</div>
                <div className="text-xs text-muted-foreground">Requis pour résoudre les domaines locaux</div>
              </div>
              <Switch checked={settings.manageHosts} onCheckedChange={(v) => onPatchSettings({ manageHosts: v })} />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
              <div>
                <div className="text-sm font-medium">Exposer ports DB/Redis</div>
                <div className="text-xs text-muted-foreground">Accessible depuis l'hôte</div>
              </div>
              <Switch checked={settings.exposeDbPorts} onCheckedChange={(v) => onPatchSettings({ exposeDbPorts: v })} />
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-4">
            <Info className="h-5 w-5 text-muted-foreground mt-0.5 shrink-0" />
            <div className="flex-1">
              <p className="text-sm font-medium">Test d'écriture du fichier hosts</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Vérifie si DevEngine peut modifier le fichier hosts système. Nécessite des droits administrateur.
              </p>
              <Button
                size="sm"
                variant="outline"
                disabled={busy !== null || !dockerReady || !settings.manageHosts}
                onClick={onHostsTest}
                className="mt-3 gap-2"
              >
                {busy === "hosts_test" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
                Tester l'accès hosts
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </>
  );
}