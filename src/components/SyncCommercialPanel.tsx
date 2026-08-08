/**
 * SyncCommercialPanel — shown inside the Perfil Comercial section of client-detail.
 *
 * Renders:
 *  - "Sincronizar Estado Comercial" button
 *  - Fecha último análisis
 *  - Prioridad y Etapa calculadas por el motor
 *  - Panel de explicabilidad: lista de reglas que se aplicaron con su delta
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2, RefreshCw, TrendingUp, TrendingDown, Minus, ChevronDown, ChevronUp } from "lucide-react";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { useToast } from "@/hooks/use-toast";

import { apiFetch } from "@/lib/api";
// ─── Types ────────────────────────────────────────────────────────────────────

export interface AppliedRule {
  label: string;
  keyword: string;
  occurrences: number;
  delta: number;
  category: string;
  reason: string;
}

export interface SyncResult {
  commercialScore: number;
  keywordScore: number;
  enginePriority: string;
  engineStage: string;
  appliedRules: AppliedRule[];
  computedAt: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const PRIORITY_LABELS: Record<string, { label: string; color: string }> = {
  A: { label: "Pri A",  color: "bg-emerald-500 text-white" },
  B: { label: "Pri B",  color: "bg-primary text-primary-foreground" },
  C: { label: "Pri C",  color: "bg-amber-500 text-white" },
  D: { label: "Pri D",  color: "bg-orange-500 text-white" },
  E: { label: "Pri E",  color: "bg-muted-foreground text-white" },
};

const STAGE_LABELS: Record<string, string> = {
  cliente_frecuente: "Cliente Frecuente",
  cliente_activo:    "Cliente Activo",
  cliente_estrategico: "Cliente Estratégico",
  negociacion:       "Negociación",
  cotizacion:        "Cotización",
  consulta:          "Consulta",
  contacto:          "Contacto",
  prospecto:         "Prospecto",
  cliente_perdido:   "Cliente Perdido",
};

// ─── Applied-rules list ───────────────────────────────────────────────────────

function RuleRow({ rule }: { rule: AppliedRule }) {
  const positive = rule.delta > 0;
  const neutral  = rule.delta === 0;
  const Icon = neutral ? Minus : positive ? TrendingUp : TrendingDown;

  return (
    <div className="flex items-start gap-2 py-1.5 border-b border-border/60 last:border-0 text-xs">
      <Icon
        className={`w-3 h-3 mt-0.5 flex-shrink-0 ${positive ? "text-emerald-500" : neutral ? "text-muted-foreground" : "text-destructive"}`}
      />
      <span className="flex-1 text-foreground leading-snug">{rule.reason}</span>
      <span
        className={`font-semibold w-12 text-right flex-shrink-0 ${positive ? "text-emerald-600" : rule.delta < 0 ? "text-destructive" : "text-muted-foreground"}`}
      >
        {rule.delta > 0 ? "+" : ""}{rule.delta}
      </span>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function SyncCommercialPanel({
  clientId,
  profile,
  onSynced,
}: {
  clientId: number;
  profile: SyncResult | null;
  onSynced: (result: SyncResult) => void;
}) {
  const { toast } = useToast();
  const [syncing,   setSyncing]   = useState(false);
  const [showRules, setShowRules] = useState(false);

  const sync = async () => {
    setSyncing(true);
    try {
      const result = await apiFetch(`/clients/${clientId}/sync-commercial`, { method: "POST" });
      onSynced(result as SyncResult);
      toast({
        title: "Estado comercial sincronizado",
        description: `Prioridad: ${result.enginePriority} · Etapa: ${STAGE_LABELS[result.engineStage] ?? result.engineStage}`,
      });
    } catch (e: any) {
      toast({ title: "Error al sincronizar", description: e.message, variant: "destructive" });
    } finally { setSyncing(false); }
  };

  const pri = profile?.enginePriority ? PRIORITY_LABELS[profile.enginePriority] : null;
  const stageLabel = profile?.engineStage ? (STAGE_LABELS[profile.engineStage] ?? profile.engineStage) : null;
  const rules = profile?.appliedRules ?? [];
  const hasRules = rules.length > 0;

  return (
    <div className="space-y-3">
      {/* Primary sync button */}
      <Button
        size="sm"
        variant="outline"
        onClick={sync}
        disabled={syncing}
        className="w-full h-8 text-xs gap-1.5 border-primary/40 text-primary hover:bg-primary/5"
      >
        {syncing
          ? <Loader2 className="w-3 h-3 animate-spin" />
          : <RefreshCw className="w-3 h-3" />}
        Sincronizar Estado Comercial
      </Button>

      {/* Results (shown after at least one sync) */}
      {profile?.enginePriority && (
        <div className="space-y-2">
          {/* Priority + Stage badges */}
          <div className="flex gap-2 flex-wrap">
            {pri && (
              <Badge className={`text-[10px] px-2 ${pri.color}`}>
                {pri.label}
              </Badge>
            )}
            {stageLabel && (
              <Badge variant="outline" className="text-[10px]">
                {stageLabel}
              </Badge>
            )}
            {typeof profile.keywordScore === "number" && profile.keywordScore !== 0 && (
              <Badge
                variant="outline"
                className={`text-[10px] ${profile.keywordScore > 0 ? "border-emerald-400 text-emerald-700 bg-emerald-50" : "border-destructive/40 text-destructive bg-destructive/5"}`}
              >
                Palabras clave: {profile.keywordScore > 0 ? "+" : ""}{profile.keywordScore} pts
              </Badge>
            )}
          </div>

          {/* Last sync date */}
          {profile.computedAt && (
            <p className="text-[10px] text-muted-foreground">
              Último análisis: {format(new Date(profile.computedAt), "d MMM yyyy, HH:mm", { locale: es })}
            </p>
          )}

          {/* Explainability accordion */}
          {hasRules && (
            <div className="border border-border rounded-lg overflow-hidden">
              <button
                type="button"
                onClick={() => setShowRules(v => !v)}
                className="w-full flex items-center justify-between px-3 py-2 text-[11px] font-medium text-muted-foreground hover:bg-muted/50 transition-colors"
              >
                <span>Factores que influyeron ({rules.length})</span>
                {showRules ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
              {showRules && (
                <div className="px-3 pb-2 pt-1 bg-muted/20">
                  {rules.map((r, i) => <RuleRow key={i} rule={r} />)}
                </div>
              )}
            </div>
          )}

          {!hasRules && !syncing && (
            <p className="text-[10px] text-muted-foreground italic">
              Sin palabras clave configuradas. Agregá keywords en Configuración → Motor Comercial.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
