/**
 * Motor Comercial — Settings Tab
 *
 * Lets the workspace admin manage:
 * 1. Keyword catalog with weights
 * 2. Priority thresholds (score → A/B/C/D/E)
 * 3. Stage thresholds  (score → stage name)
 */
import { useState, useEffect } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  Tabs, TabsContent, TabsList, TabsTrigger,
} from "@/components/ui/tabs";
import {
  Plus, Trash2, Pencil, Loader2, RotateCcw, Zap, Tag, GitBranch, Users,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import SyncAllPanel from "./SyncAllPanel";

import { apiFetch } from "@/lib/api";
// ─── Types ────────────────────────────────────────────────────────────────────

interface Keyword {
  id: number;
  keyword: string;
  weight: number;
  category: string;
}

interface Rule {
  id?: number;
  minScore: number;
  maxScore: number;
  value: string;
}

interface RulesData {
  custom: boolean;
  priority: Rule[];
  stage: Rule[];
}

// ─── Keyword table ────────────────────────────────────────────────────────────

function KeywordRow({
  kw,
  onEdit,
  onDelete,
}: {
  kw: Keyword;
  onEdit: (kw: Keyword) => void;
  onDelete: (id: number) => void;
}) {
  return (
    <div className="flex items-center gap-2 py-2 border-b border-border last:border-0 text-sm">
      <span className="flex-1 font-mono text-xs">{kw.keyword}</span>
      <Badge variant="outline" className="text-[10px]">{kw.category}</Badge>
      <span
        className={`w-14 text-right font-semibold text-sm ${kw.weight > 0 ? "text-emerald-600" : kw.weight < 0 ? "text-destructive" : "text-muted-foreground"}`}
      >
        {kw.weight > 0 ? "+" : ""}{kw.weight}
      </span>
      <button onClick={() => onEdit(kw)} className="p-1 text-muted-foreground hover:text-foreground transition-colors">
        <Pencil className="w-3.5 h-3.5" />
      </button>
      <button onClick={() => onDelete(kw.id)} className="p-1 text-muted-foreground hover:text-destructive transition-colors">
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

function KeywordModal({
  kw,
  open,
  onClose,
  onSaved,
}: {
  kw: Keyword | null;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [keyword, setKeyword] = useState("");
  const [weight,  setWeight]  = useState(5);
  const [category, setCategory] = useState("general");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (kw) { setKeyword(kw.keyword); setWeight(kw.weight); setCategory(kw.category); }
    else { setKeyword(""); setWeight(5); setCategory("general"); }
  }, [kw, open]);

  const save = async () => {
    if (!keyword.trim()) return;
    setSaving(true);
    try {
      if (kw) {
        await apiFetch(`/commercial/keywords/${kw.id}`, {
          method: "PATCH",
          body: JSON.stringify({ keyword, weight, category }),
        });
      } else {
        await apiFetch("/commercial/keywords", {
          method: "POST",
          body: JSON.stringify({ keyword, weight, category }),
        });
      }
      toast({ title: kw ? "Palabra clave actualizada" : "Palabra clave agregada" });
      onSaved();
      onClose();
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally { setSaving(false); }
  };

  const COMMON_CATEGORIES = [
    "Cotización / Precio", "Motores Eléctricos", "Bombas y Fluidos",
    "Variadores", "Repuestos", "Intención de Compra", "Servicio",
    "Consulta", "Cierre / Negativo", "general",
  ];

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{kw ? "Editar palabra clave" : "Nueva palabra clave"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <Label className="mb-1.5 block">Palabra clave</Label>
            <Input
              value={keyword}
              onChange={e => setKeyword(e.target.value)}
              placeholder="ej: cotización"
              className="font-mono text-sm"
              autoFocus
            />
          </div>
          <div>
            <Label className="mb-1.5 block">Peso comercial</Label>
            <div className="flex items-center gap-2">
              <Input
                type="number"
                value={weight}
                onChange={e => setWeight(parseInt(e.target.value) || 0)}
                className="w-24 text-center font-semibold"
                min={-50} max={50}
              />
              <span className="text-xs text-muted-foreground">
                {weight > 0 ? `+${weight} puntos al detectarse` : weight < 0 ? `${weight} puntos al detectarse` : "neutro"}
              </span>
            </div>
          </div>
          <div>
            <Label className="mb-1.5 block">Categoría</Label>
            <select
              value={category}
              onChange={e => setCategory(e.target.value)}
              className="w-full border border-input rounded-md px-3 py-2 text-sm bg-background"
            >
              {COMMON_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button onClick={save} disabled={!keyword.trim() || saving} className="gap-2">
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Guardar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Threshold table ──────────────────────────────────────────────────────────

const PRIORITY_LABELS: Record<string, string> = {
  A: "Pri A — Muy alto",
  B: "Pri B — Alto",
  C: "Pri C — Medio",
  D: "Pri D — Bajo",
  E: "Pri E — Muy bajo",
};

const STAGE_LABELS: Record<string, string> = {
  cliente_frecuente: "Cliente Frecuente",
  cliente_activo:    "Cliente Activo",
  negociacion:       "Negociación",
  cotizacion:        "Cotización",
  consulta:          "Consulta",
  contacto:          "Contacto",
  prospecto:         "Prospecto",
  cliente_perdido:   "Cliente Perdido",
};

function ThresholdRow({ rule, label }: { rule: Rule; label: string }) {
  return (
    <div className="flex items-center gap-3 py-2 border-b border-border last:border-0 text-sm">
      <div className="flex items-center gap-1 text-xs text-muted-foreground w-28">
        <span className="font-semibold text-foreground">{rule.minScore}</span>
        <span>—</span>
        <span className="font-semibold text-foreground">{rule.maxScore}</span>
        <span>pts</span>
      </div>
      <span className="flex-1">{label || rule.value}</span>
      <Badge variant="secondary" className="text-[10px] font-mono">{rule.value}</Badge>
    </div>
  );
}

// ─── Keywords Tab ─────────────────────────────────────────────────────────────

function KeywordsPanel() {
  const { toast } = useToast();
  const [keywords, setKeywords] = useState<Keyword[]>([]);
  const [loading,  setLoading]  = useState(true);
  const [seeding,  setSeeding]  = useState(false);
  const [editKw,   setEditKw]   = useState<Keyword | null>(null);
  const [showNew,  setShowNew]  = useState(false);
  const [search,   setSearch]   = useState("");

  const load = async () => {
    setLoading(true);
    try { setKeywords(await apiFetch("/commercial/keywords")); }
    catch { /* ignore */ }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const seed = async () => {
    setSeeding(true);
    try {
      await apiFetch("/commercial/keywords/seed", { method: "POST" });
      toast({ title: "Palabras predeterminadas agregadas" });
      load();
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally { setSeeding(false); }
  };

  const del = async (id: number) => {
    try {
      await apiFetch(`/commercial/keywords/${id}`, { method: "DELETE" });
      setKeywords(prev => prev.filter(k => k.id !== id));
    } catch (e: any) {
      toast({ title: "Error al eliminar", description: e.message, variant: "destructive" });
    }
  };

  // Group by category
  const filtered = keywords.filter(k =>
    !search || k.keyword.toLowerCase().includes(search.toLowerCase()) || k.category.toLowerCase().includes(search.toLowerCase())
  );
  const groups = filtered.reduce<Record<string, Keyword[]>>((acc, kw) => {
    (acc[kw.category] ||= []).push(kw);
    return acc;
  }, {});

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <Input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Buscar palabra clave…"
          className="h-8 w-56 text-sm"
        />
        <div className="flex gap-2">
          {keywords.length === 0 && (
            <Button size="sm" variant="outline" onClick={seed} disabled={seeding} className="h-8 gap-1.5 text-xs">
              {seeding ? <Loader2 className="w-3 h-3 animate-spin" /> : <Zap className="w-3 h-3" />}
              Cargar predeterminadas ({">"}35)
            </Button>
          )}
          <Button size="sm" onClick={() => setShowNew(true)} className="h-8 gap-1.5 text-xs">
            <Plus className="w-3 h-3" />
            Nueva
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="py-8 text-center text-muted-foreground text-sm flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Cargando…
        </div>
      ) : keywords.length === 0 ? (
        <div className="py-8 text-center space-y-2">
          <Tag className="w-8 h-8 mx-auto text-muted-foreground opacity-40" />
          <p className="text-sm text-muted-foreground">No hay palabras clave configuradas.</p>
          <p className="text-xs text-muted-foreground">Agregá las tuyas o cargá las predeterminadas del rubro.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {Object.entries(groups).sort(([a], [b]) => a.localeCompare(b)).map(([cat, kws]) => (
            <Card key={cat} className="p-3">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">{cat}</p>
              {kws.map(kw => (
                <KeywordRow key={kw.id} kw={kw} onEdit={setEditKw} onDelete={del} />
              ))}
            </Card>
          ))}
        </div>
      )}

      <KeywordModal
        kw={null}
        open={showNew}
        onClose={() => setShowNew(false)}
        onSaved={load}
      />
      <KeywordModal
        kw={editKw}
        open={!!editKw}
        onClose={() => setEditKw(null)}
        onSaved={load}
      />
    </div>
  );
}

// ─── Thresholds Panel ─────────────────────────────────────────────────────────

function ThresholdsPanel() {
  const { toast } = useToast();
  const [data,     setData]     = useState<RulesData | null>(null);
  const [loading,  setLoading]  = useState(true);
  const [resetting, setResetting] = useState(false);

  const load = async () => {
    setLoading(true);
    try { setData(await apiFetch("/commercial/rules")); }
    catch { /* ignore */ }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const reset = async () => {
    setResetting(true);
    try {
      const res = await apiFetch("/commercial/rules/reset-defaults", { method: "POST" });
      setData({ custom: false, priority: res.priority, stage: res.stage });
      toast({ title: "Reglas restablecidas a los valores predeterminados" });
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally { setResetting(false); }
  };

  if (loading) return (
    <div className="py-8 text-center text-muted-foreground text-sm flex items-center justify-center gap-2">
      <Loader2 className="w-4 h-4 animate-spin" /> Cargando…
    </div>
  );

  return (
    <div className="space-y-6">
      {data?.custom && (
        <Button size="sm" variant="outline" onClick={reset} disabled={resetting} className="h-8 gap-1.5 text-xs">
          {resetting ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />}
          Restablecer predeterminados
        </Button>
      )}
      {!data?.custom && (
        <p className="text-xs text-muted-foreground bg-muted/50 px-3 py-2 rounded-lg">
          Usando umbrales predeterminados del sistema. La personalización de umbrales estará disponible en una próxima versión.
        </p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Priority thresholds */}
        <Card className="p-4">
          <h4 className="text-sm font-semibold mb-3 flex items-center gap-1.5">
            <GitBranch className="w-3.5 h-3.5 text-primary" />
            Umbrales de Prioridad
          </h4>
          {(data?.priority ?? []).map((r, i) => (
            <ThresholdRow
              key={i}
              rule={r}
              label={PRIORITY_LABELS[r.value] ?? r.value}
            />
          ))}
        </Card>

        {/* Stage thresholds */}
        <Card className="p-4">
          <h4 className="text-sm font-semibold mb-3 flex items-center gap-1.5">
            <GitBranch className="w-3.5 h-3.5 text-amber-500" />
            Umbrales de Etapa
          </h4>
          {(data?.stage ?? []).map((r, i) => (
            <ThresholdRow
              key={i}
              rule={r}
              label={STAGE_LABELS[r.value] ?? r.value}
            />
          ))}
        </Card>
      </div>
    </div>
  );
}

// ─── Main export ──────────────────────────────────────────────────────────────

export default function CommercialEngineTab() {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Motor Comercial</h2>
        <p className="text-sm text-muted-foreground mt-0.5">
          Configurá las palabras clave que aumentan o reducen el atractivo comercial de cada cliente,
          y los umbrales que determinan la prioridad y etapa automáticamente.
        </p>
      </div>

      <Tabs defaultValue="sync">
        <TabsList className="h-9">
          <TabsTrigger value="sync" className="text-xs gap-1.5">
            <Users className="w-3 h-3" />
            Sincronización
          </TabsTrigger>
          <TabsTrigger value="keywords" className="text-xs gap-1.5">
            <Tag className="w-3 h-3" />
            Palabras clave
          </TabsTrigger>
          <TabsTrigger value="thresholds" className="text-xs gap-1.5">
            <GitBranch className="w-3 h-3" />
            Umbrales
          </TabsTrigger>
        </TabsList>

        <TabsContent value="sync" className="mt-4">
          <SyncAllPanel />
        </TabsContent>
        <TabsContent value="keywords" className="mt-4">
          <KeywordsPanel />
        </TabsContent>
        <TabsContent value="thresholds" className="mt-4">
          <ThresholdsPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}
