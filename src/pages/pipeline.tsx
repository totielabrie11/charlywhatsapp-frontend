import { useState } from "react";
import { useListOpportunities, useUpdateOpportunity, useDeleteOpportunity, useCreateOpportunity, OpportunityStage } from "@workspace/api-client-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  ChevronLeft, ChevronRight, Trash2, Pencil, Plus, Trophy, XCircle,
  RotateCcw, TrendingUp, TrendingDown, CalendarDays, Target, Loader2, CalendarPlus,
} from "lucide-react";
import { CalendarEventModal } from "@/components/CalendarEventModal";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { useToast } from "@/hooks/use-toast";

import { apiFetch } from "@/lib/api";
// ── Stage definitions ─────────────────────────────────────────────────────────
const stages: { id: OpportunityStage; label: string; color: string; dot: string }[] = [
  { id: "prospect",         label: "Prospecto",       color: "bg-slate-50 border-slate-200",   dot: "bg-slate-400" },
  { id: "first_contact",   label: "1er contacto",    color: "bg-blue-50 border-blue-200",     dot: "bg-blue-400" },
  { id: "quote",           label: "Cotización",      color: "bg-indigo-50 border-indigo-200", dot: "bg-indigo-400" },
  { id: "negotiation",     label: "Negociación",     color: "bg-purple-50 border-purple-200", dot: "bg-purple-400" },
  { id: "waiting_decision",label: "En espera",       color: "bg-yellow-50 border-yellow-200", dot: "bg-yellow-500" },
  { id: "sale",            label: "Venta",           color: "bg-green-50 border-green-200",   dot: "bg-green-500" },
  { id: "delivery",        label: "Entrega",         color: "bg-teal-50 border-teal-200",     dot: "bg-teal-500" },
];

const TERMINAL = new Set<OpportunityStage>(["delivery"]);
const flowStages = stages; // all are flow stages — lost is a separate outcome

const stageLabel = (id: string) => stages.find(s => s.id === id)?.label ?? id.replace("_", " ");

// ── Edit / Create form ────────────────────────────────────────────────────────
interface OppForm {
  title: string;
  value: string;
  probability: string;
  product: string;
  description: string;
  expectedCloseAt: string;
  source: string;
}

const emptyForm = (): OppForm => ({
  title: "", value: "0", probability: "50", product: "",
  description: "", expectedCloseAt: "", source: "manual",
});

function oppToForm(opp: any): OppForm {
  return {
    title: opp.title ?? "",
    value: String(opp.value ?? 0),
    probability: String(opp.probability ?? 50),
    product: opp.product ?? "",
    description: opp.description ?? "",
    expectedCloseAt: opp.expectedCloseAt ? opp.expectedCloseAt.substring(0, 10) : "",
    source: opp.source ?? "manual",
  };
}

interface EditDialogProps {
  opp?: any;          // undefined = create mode
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  clients?: { id: number; name: string }[];
}

function OppDialog({ opp, open, onClose, onSaved }: EditDialogProps) {
  const [form, setForm] = useState<OppForm>(() => opp ? oppToForm(opp) : emptyForm());
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();
  const createOpp = useCreateOpportunity();
  const updateOpp = useUpdateOpportunity();

  // sync form when opp changes (re-opening dialog)
  const isCreate = !opp;

  const set = (k: keyof OppForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }));

  const handleSave = async () => {
    if (!form.title.trim()) { toast({ title: "El título es obligatorio", variant: "destructive" }); return; }
    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        value: parseFloat(form.value) || 0,
        probability: parseInt(form.probability) || 50,
        product: form.product.trim() || undefined,
        description: form.description.trim() || undefined,
        expectedCloseAt: form.expectedCloseAt || undefined,
        source: form.source,
      };

      if (isCreate) {
        await new Promise<void>((res, rej) => {
          createOpp.mutate({ data: payload as any }, { onSuccess: () => res(), onError: rej });
        });
        toast({ title: "Oportunidad creada ✓" });
      } else {
        await new Promise<void>((res, rej) => {
          updateOpp.mutate({ id: opp.id, data: payload as any }, { onSuccess: () => res(), onError: rej });
        });
        toast({ title: "Oportunidad actualizada ✓" });
      }
      onSaved();
      onClose();
    } catch {
      toast({ title: "Error al guardar", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isCreate ? "Nueva oportunidad" : "Editar oportunidad"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div>
            <Label className="text-xs font-medium mb-1.5 block">Título *</Label>
            <Input value={form.title} onChange={set("title")} placeholder="Ej: Bandeja 300mm — 6 tramos" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs font-medium mb-1.5 block">Valor estimado ($)</Label>
              <Input type="number" min={0} step={1000} value={form.value} onChange={set("value")} />
            </div>
            <div>
              <Label className="text-xs font-medium mb-1.5 block">Probabilidad (%)</Label>
              <Input type="number" min={0} max={100} value={form.probability} onChange={set("probability")} />
            </div>
          </div>
          <div>
            <Label className="text-xs font-medium mb-1.5 block">Producto / Servicio</Label>
            <Input value={form.product} onChange={set("product")} placeholder="Ej: Bandejas eléctricas" />
          </div>
          <div>
            <Label className="text-xs font-medium mb-1.5 block">Fecha estimada de cierre</Label>
            <Input type="date" value={form.expectedCloseAt} onChange={set("expectedCloseAt")} />
          </div>
          <div>
            <Label className="text-xs font-medium mb-1.5 block">Origen</Label>
            <select
              value={form.source}
              onChange={set("source")}
              className="w-full h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm"
            >
              <option value="manual">Manual</option>
              <option value="ai_auto">Detectada por IA</option>
              <option value="referral">Referido</option>
              <option value="inbound">Inbound</option>
              <option value="outbound">Outbound</option>
            </select>
          </div>
          <div>
            <Label className="text-xs font-medium mb-1.5 block">Descripción / Notas</Label>
            <Textarea
              value={form.description}
              onChange={set("description")}
              placeholder="Detalles adicionales, condiciones, seguimiento…"
              rows={3}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            {isCreate ? "Crear" : "Guardar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Close dialog (won / lost) ─────────────────────────────────────────────────
function CloseDialog({
  opp, outcome, open, onClose, onClosed,
}: {
  opp: any; outcome: "won" | "lost"; open: boolean;
  onClose: () => void; onClosed: () => void;
}) {
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();

  const isWon = outcome === "won";

  const handleClose = async () => {
    setSaving(true);
    try {
      await apiFetch(`/pipeline/${opp.id}/close`, {
        method: "POST",
        body: JSON.stringify({ outcome, notes: notes.trim() || undefined }),
      });
      toast({ title: isWon ? "¡Oportunidad ganada! 🏆" : "Oportunidad marcada como perdida" });
      onClosed();
      onClose();
    } catch {
      toast({ title: "Error al cerrar la oportunidad", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className={`flex items-center gap-2 ${isWon ? "text-green-700" : "text-destructive"}`}>
            {isWon ? <Trophy className="w-5 h-5" /> : <XCircle className="w-5 h-5" />}
            {isWon ? "Marcar como Ganada" : "Marcar como Perdida"}
          </DialogTitle>
        </DialogHeader>
        <div className="py-2 space-y-3">
          <p className="text-sm text-muted-foreground">
            {isWon
              ? `¡Excelente! La oportunidad "${opp.title}" quedará registrada como venta cerrada en el historial del cliente.`
              : `La oportunidad "${opp.title}" se registrará como perdida. Este historial permanece en el cliente para futuras acciones.`}
          </p>
          <div>
            <Label className="text-xs font-medium mb-1.5 block">
              {isWon ? "Notas del cierre (opcional)" : "Motivo de la pérdida (opcional)"}
            </Label>
            <Textarea
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder={isWon ? "Condiciones acordadas, próximo paso…" : "Precio, competencia, timing, otro…"}
              rows={3}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button
            onClick={handleClose}
            disabled={saving}
            className={isWon ? "bg-green-600 hover:bg-green-700 text-white" : "bg-destructive hover:bg-destructive/90 text-white"}
          >
            {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            {isWon ? "Confirmar venta" : "Confirmar pérdida"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Main component ────────────────────────────────────────────────────────────
export default function Pipeline() {
  const { data: opportunities, refetch } = useListOpportunities();
  const updateOpportunity = useUpdateOpportunity();
  const deleteOpportunity = useDeleteOpportunity();
  const { toast } = useToast();

  const [editOpp, setEditOpp] = useState<any | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [closeDialog, setCloseDialog] = useState<{ opp: any; outcome: "won" | "lost" } | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [schedulingOpp, setSchedulingOpp] = useState<any | null>(null);

  // Split open vs closed
  const open = (opportunities ?? []).filter(o => !o.outcome || o.outcome === "open");
  const closed = (opportunities ?? []).filter(o => o.outcome === "won" || o.outcome === "lost");

  const handleMoveStage = (id: number, currentStage: OpportunityStage) => {
    const idx = flowStages.findIndex(s => s.id === currentStage);
    if (idx >= 0 && idx < flowStages.length - 1) {
      updateOpportunity.mutate({ id, data: { stage: flowStages[idx + 1].id } }, { onSuccess: () => refetch() });
    }
  };

  const handleMoveBack = (id: number, currentStage: OpportunityStage) => {
    const idx = flowStages.findIndex(s => s.id === currentStage);
    if (idx > 0) {
      updateOpportunity.mutate({ id, data: { stage: flowStages[idx - 1].id } }, { onSuccess: () => refetch() });
    }
  };

  const handleDelete = (id: number, title: string) => {
    if (!confirm(`¿Eliminar "${title}"? Esta acción no se puede deshacer.`)) return;
    deleteOpportunity.mutate({ id }, {
      onSuccess: () => { refetch(); toast({ title: "Oportunidad eliminada" }); },
      onError: (e: any) => {
        const msg = e?.response?.data?.error ?? "No se puede eliminar una oportunidad cerrada";
        toast({ title: msg, variant: "destructive" });
      },
    });
  };

  const handleReopen = async (oppId: number) => {
    const res = await apiFetch(`/pipeline/${oppId}/reopen`, { method: "POST", body: "{}" });
    if (res.ok) { refetch(); toast({ title: "Oportunidad reabierta" }); }
  };

  // Stats
  const totalOpen  = open.reduce((s, o) => s + (o.value || 0), 0);
  const totalWon   = closed.filter(o => o.outcome === "won").reduce((s, o) => s + (o.value || 0), 0);
  const totalLost  = closed.filter(o => o.outcome === "lost").reduce((s, o) => s + (o.value || 0), 0);
  const winRate    = closed.length ? Math.round((closed.filter(o => o.outcome === "won").length / closed.length) * 100) : null;

  const fmt = (n: number) => `$${n.toLocaleString("es-AR")}`;

  return (
    <div className="h-[calc(100vh-6rem)] flex flex-col">
      {/* ── Header ── */}
      <div className="mb-5 flex justify-between items-start flex-shrink-0 gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">Pipeline Comercial</h1>
          <p className="text-muted-foreground text-sm">Seguimiento de oportunidades de venta.</p>
        </div>
        <div className="flex items-center gap-3">
          {/* Stats chips */}
          <div className="hidden md:flex items-center gap-2">
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/8 border border-primary/20">
              <Target className="w-3.5 h-3.5 text-primary" />
              <span className="text-xs font-semibold text-primary">{fmt(totalOpen)}</span>
              <span className="text-[10px] text-muted-foreground">en juego</span>
            </div>
            {totalWon > 0 && (
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-green-50 border border-green-200">
                <TrendingUp className="w-3.5 h-3.5 text-green-600" />
                <span className="text-xs font-semibold text-green-700">{fmt(totalWon)}</span>
                <span className="text-[10px] text-green-600/70">ganado</span>
              </div>
            )}
            {winRate !== null && (
              <div className="px-3 py-1.5 rounded-lg bg-muted border border-border">
                <span className="text-xs font-semibold">{winRate}%</span>
                <span className="text-[10px] text-muted-foreground ml-1">cierre</span>
              </div>
            )}
          </div>
          <Button size="sm" className="gap-1.5" onClick={() => setShowCreate(true)}>
            <Plus className="w-4 h-4" />
            Nueva oportunidad
          </Button>
        </div>
      </div>

      {/* ── Kanban ── */}
      <div className="flex-1 overflow-x-auto pb-4 flex gap-4 snap-x min-h-0">
        {stages.map((stage) => {
          const cards = open.filter(o => o.stage === stage.id);
          const stageTotal = cards.reduce((s, o) => s + (o.value || 0), 0);
          return (
            <div key={stage.id} className="w-72 flex-shrink-0 snap-start flex flex-col bg-muted/30 rounded-xl p-3 border border-border">
              <div className="flex justify-between items-center mb-3 px-1">
                <div className="flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full ${stage.dot}`} />
                  <h3 className="font-semibold text-xs uppercase tracking-wider text-muted-foreground">{stage.label}</h3>
                  <span className="text-[10px] text-muted-foreground/60 bg-muted rounded-full px-1.5 py-0.5">{cards.length}</span>
                </div>
                <Badge variant="secondary" className="font-mono text-[10px]">
                  {fmt(stageTotal)}
                </Badge>
              </div>

              <div className="flex-1 overflow-y-auto space-y-3 pr-0.5">
                {cards.map(opp => (
                  <Card key={opp.id} className={`p-4 border shadow-sm ${stage.color} group`}>
                    {/* Title row */}
                    <div className="flex justify-between items-start mb-1 gap-2">
                      <h4 className="font-semibold text-sm leading-tight flex-1">{opp.title}</h4>
                      <button
                        onClick={() => { setEditOpp(opp); }}
                        className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-foreground flex-shrink-0"
                        title="Editar"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                    </div>

                    {/* Value */}
                    <span className="text-base font-bold text-primary">{fmt(opp.value || 0)}</span>

                    {/* Meta */}
                    {opp.clientName && (
                      <p className="text-xs text-muted-foreground mt-1">{opp.clientName}</p>
                    )}
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {opp.product && (
                        <Badge variant="outline" className="text-[10px] font-normal">{opp.product}</Badge>
                      )}
                      {opp.expectedCloseAt && (
                        <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                          <CalendarDays className="w-2.5 h-2.5" />
                          {format(new Date(opp.expectedCloseAt), "MMM yy", { locale: es })}
                        </span>
                      )}
                      {opp.source === "ai_auto" && (
                        <Badge variant="outline" className="text-[10px] border-emerald-400 text-emerald-700 bg-emerald-50">IA</Badge>
                      )}
                    </div>

                    {/* Probability bar */}
                    <div className="mt-3 mb-2">
                      <div className="flex justify-between text-[10px] text-muted-foreground mb-1">
                        <span>Probabilidad</span>
                        <span>{opp.probability ?? 50}%</span>
                      </div>
                      <div className="h-1 bg-muted rounded-full overflow-hidden">
                        <div
                          className="h-full bg-primary rounded-full transition-all"
                          style={{ width: `${opp.probability ?? 50}%` }}
                        />
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center justify-between gap-1 flex-wrap mt-2 pt-2 border-t border-border/50">
                      <div className="flex items-center gap-0.5">
                        {/* Back */}
                        {flowStages.findIndex(s => s.id === stage.id) > 0 && (
                          <Button size="sm" variant="ghost" className="h-6 w-6 p-0 text-muted-foreground"
                            onClick={() => handleMoveBack(opp.id, stage.id)} title="Etapa anterior">
                            <ChevronLeft className="w-3 h-3" />
                          </Button>
                        )}
                        {/* Lost */}
                        {!TERMINAL.has(stage.id) && (
                          <Button size="sm" variant="ghost"
                            className="h-6 px-2 text-[10px] text-muted-foreground hover:bg-red-50 hover:text-red-600"
                            onClick={() => setCloseDialog({ opp, outcome: "lost" })}>
                            <XCircle className="w-3 h-3 mr-0.5" /> Perdida
                          </Button>
                        )}
                        {/* Won */}
                        <Button size="sm" variant="ghost"
                          className="h-6 px-2 text-[10px] text-muted-foreground hover:bg-green-50 hover:text-green-700"
                          onClick={() => setCloseDialog({ opp, outcome: "won" })}>
                          <Trophy className="w-3 h-3 mr-0.5" /> Ganada
                        </Button>
                      </div>
                      <div className="flex items-center gap-0.5">
                        {/* Schedule */}
                        <Button size="sm" variant="ghost"
                          className="h-6 w-6 p-0 text-muted-foreground hover:bg-emerald-50 hover:text-emerald-600 opacity-0 group-hover:opacity-100 transition-opacity"
                          onClick={() => setSchedulingOpp(opp)} title="Agendar">
                          <CalendarPlus className="w-3 h-3" />
                        </Button>
                        {/* Advance */}
                        {!TERMINAL.has(stage.id) && (
                          <Button size="sm" variant="ghost"
                            className="h-6 px-2 text-[10px] hover:bg-primary/10 hover:text-primary"
                            onClick={() => handleMoveStage(opp.id, stage.id)}>
                            Avanzar <ChevronRight className="w-3 h-3" />
                          </Button>
                        )}
                        {/* Delete (only open) */}
                        <Button size="sm" variant="ghost"
                          className="h-6 w-6 p-0 text-muted-foreground hover:bg-red-50 hover:text-red-600 opacity-0 group-hover:opacity-100 transition-opacity"
                          onClick={() => handleDelete(opp.id, opp.title)} title="Eliminar">
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </div>
                    </div>
                  </Card>
                ))}

                {cards.length === 0 && (
                  <div className="text-center text-xs text-muted-foreground py-8 border-2 border-dashed border-border/40 rounded-lg">
                    Sin oportunidades
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* ── Closed section ── */}
      <div className="flex-shrink-0 mt-4 border-t border-border pt-4">
        <button
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors mb-3"
          onClick={() => setShowClosed(v => !v)}
        >
          <span className="text-xs uppercase tracking-wider">Cerradas ({closed.length})</span>
          {totalWon > 0 && (
            <span className="text-[10px] text-green-600 font-semibold">{fmt(totalWon)} ganado</span>
          )}
          {totalLost > 0 && (
            <span className="text-[10px] text-muted-foreground">{fmt(totalLost)} perdido</span>
          )}
          <ChevronRight className={`w-3.5 h-3.5 transition-transform ${showClosed ? "rotate-90" : ""}`} />
        </button>

        {showClosed && closed.length > 0 && (
          <div className="flex gap-3 overflow-x-auto pb-3 flex-wrap max-h-60 overflow-y-auto">
            {closed.map(opp => {
              const isWon = opp.outcome === "won";
              return (
                <Card key={opp.id} className={`p-3 border w-72 flex-shrink-0 ${isWon ? "bg-green-50 border-green-200" : "bg-red-50/50 border-red-200"}`}>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 mb-0.5">
                        {isWon
                          ? <Trophy className="w-3.5 h-3.5 text-green-600 flex-shrink-0" />
                          : <XCircle className="w-3.5 h-3.5 text-red-500 flex-shrink-0" />}
                        <Badge className={`text-[10px] px-1.5 py-0 ${isWon ? "bg-green-600 text-white" : "bg-red-500 text-white"}`}>
                          {isWon ? "Ganada" : "Perdida"}
                        </Badge>
                      </div>
                      <h4 className="font-semibold text-sm truncate">{opp.title}</h4>
                      {opp.clientName && <p className="text-[10px] text-muted-foreground truncate">{opp.clientName}</p>}
                    </div>
                    <span className={`font-bold text-sm whitespace-nowrap ${isWon ? "text-green-700" : "text-muted-foreground line-through"}`}>
                      {fmt(opp.value || 0)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                    <div className="flex items-center gap-2 flex-wrap">
                      {opp.product && <span>{opp.product}</span>}
                      {opp.closedAt && (
                        <span className="flex items-center gap-0.5">
                          <CalendarDays className="w-2.5 h-2.5" />
                          {format(new Date(opp.closedAt), "d MMM yyyy", { locale: es })}
                        </span>
                      )}
                      <span className="text-muted-foreground/60">{stageLabel(opp.stage)}</span>
                    </div>
                    <Button size="sm" variant="ghost"
                      className="h-5 px-1.5 text-[10px] text-muted-foreground hover:text-foreground flex-shrink-0"
                      onClick={() => handleReopen(opp.id)} title="Reabrir">
                      <RotateCcw className="w-2.5 h-2.5 mr-0.5" /> Reabrir
                    </Button>
                  </div>
                  {opp.outcomeNotes && (
                    <p className="text-[10px] text-muted-foreground mt-2 border-t border-border/40 pt-2 italic leading-relaxed">
                      {opp.outcomeNotes}
                    </p>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Dialogs ── */}
      {(showCreate || editOpp) && (
        <OppDialog
          opp={editOpp ?? undefined}
          open={true}
          onClose={() => { setShowCreate(false); setEditOpp(null); }}
          onSaved={() => refetch()}
        />
      )}

      {closeDialog && (
        <CloseDialog
          opp={closeDialog.opp}
          outcome={closeDialog.outcome}
          open={true}
          onClose={() => setCloseDialog(null)}
          onClosed={() => refetch()}
        />
      )}

      {/* ── Calendar Event Modal ─────────────────────────────────────────── */}
      <CalendarEventModal
        open={!!schedulingOpp}
        onClose={() => setSchedulingOpp(null)}
        prefill={schedulingOpp ? {
          clientId: schedulingOpp.clientId ?? null,
          clientName: schedulingOpp.clientName ?? schedulingOpp.contactName ?? null,
          company: schedulingOpp.clientCompany ?? null,
          opportunityTitle: schedulingOpp.title,
        } : undefined}
      />
    </div>
  );
}
