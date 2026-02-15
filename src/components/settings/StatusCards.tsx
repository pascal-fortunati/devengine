import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { AlertCircle, CheckCircle2, FileText, Network, ShieldCheck } from "lucide-react";

export type SettingsStatusCardsProps = {
  baseDomainNormalized: string;
  proxyRunning: boolean;
  proxyMessage: string | null;
  mkcertOk: boolean;
  mkcertVersion: string | null;
  certReady: boolean;
};

export function StatusCards({
  baseDomainNormalized,
  proxyRunning,
  proxyMessage,
  mkcertOk,
  mkcertVersion,
  certReady,
}: SettingsStatusCardsProps) {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <Card className="relative overflow-hidden">
        <div className={`absolute right-0 top-0 h-20 w-20 translate-x-8 -translate-y-8 rounded-full ${proxyRunning ? "bg-green-500/10" : "bg-muted/30"}`} />
        <CardHeader className="pb-2">
          <CardDescription className="flex items-center gap-2">
            <Network className="h-4 w-4" />
            Proxy Traefik
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className={cn("text-3xl font-bold", proxyRunning ? "text-green-500" : "text-muted-foreground")}>{proxyRunning ? "Actif" : "Inactif"}</div>
          <div className="mt-2 flex items-center gap-2">
            {proxyRunning ? <CheckCircle2 className="h-3 w-3 text-green-500" /> : <AlertCircle className="h-3 w-3 text-muted-foreground" />}
            <span className="text-xs text-muted-foreground">{proxyMessage ?? (proxyRunning ? "Prêt" : "Non démarré")}</span>
          </div>
        </CardContent>
      </Card>

      <Card className="relative overflow-hidden">
        <div className={`absolute right-0 top-0 h-20 w-20 translate-x-8 -translate-y-8 rounded-full ${mkcertOk ? "bg-blue-500/10" : "bg-muted/30"}`} />
        <CardHeader className="pb-2">
          <CardDescription className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4" />
            mkcert
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className={cn("text-3xl font-bold", mkcertOk ? "text-blue-500" : "text-muted-foreground")}>{mkcertOk ? "Installé" : "Absent"}</div>
          <div className="mt-2 flex items-center gap-2">
            {mkcertOk ? <CheckCircle2 className="h-3 w-3 text-blue-500" /> : <AlertCircle className="h-3 w-3 text-muted-foreground" />}
            <span className="text-xs text-muted-foreground">{mkcertVersion ?? "Non détecté"}</span>
          </div>
        </CardContent>
      </Card>

      <Card className="relative overflow-hidden">
        <div className={`absolute right-0 top-0 h-20 w-20 translate-x-8 -translate-y-8 rounded-full ${certReady ? "bg-green-500/10" : "bg-muted/30"}`} />
        <CardHeader className="pb-2">
          <CardDescription className="flex items-center gap-2">
            <FileText className="h-4 w-4" />
            Certificat SSL
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className={cn("text-3xl font-bold", certReady ? "text-green-500" : "text-muted-foreground")}>{certReady ? "Prêt" : "Manquant"}</div>
          <div className="mt-2 flex items-center gap-2">
            {certReady ? <CheckCircle2 className="h-3 w-3 text-green-500" /> : <AlertCircle className="h-3 w-3 text-muted-foreground" />}
            <span className="text-xs text-muted-foreground">{baseDomainNormalized ? `*.${baseDomainNormalized}` : "Domaine non défini"}</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}