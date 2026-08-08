import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Tabs, TabsList, TabsTrigger, TabsContent,
} from "@/components/ui/tabs";
import {
  Megaphone, Plus, Pencil, Trash2, ChevronLeft, Loader2,
  CalendarClock, SendHorizonal, Archive, FileText, Circle,
  Play, AlertCircle, Users,
} from "lucide-react";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { CampaignProgress } from "@/components/marketing/CampaignProgress";
import { ProgramadasTab } from "@/components/marketing/ProgramadasTab";

import { apiFetch } from "@/lib/api";
type CampaignStatus =
  | "draft" | "ready" | "scheduled"
  | "sending" | "paused" | "sent" | "archived";

interface Template { id: number; name: string; bodyText: string; version: number; }
interface Segment { id: number; name: string; description: string | null; filters: any[]; }
interface Campaign {
  id: number; name: string; description: string | null;
  status: CampaignStatus; templateId: number | null; segmentId: number | null;
  templateSnapshot: {
    name: string; bodyText: string;
    attachmentIds: number[]; version: number; capturedAt: string;
  } | null;
  scheduledAt: string | null; scheduledTimezone: string | null; sentAt: string | null;
  sentCount: number | null; failedCount: number | null; recipientCount: number | null;
  color: string | null; objective: string | null;
  createdAt: string; updatedAt: string;
}

const STATUS_META: Record<CampaignStatus, { label: string; color: string; icon: any }> = {
  draft:     { label: "Borrador",   color: "border-slate-300 text-slate-600 bg-slate-50",       icon: Circle },
  ready:     { label: "Lista",      color: "border-blue-300 text-blue-700 bg-blue-50",           icon: FileText },
  scheduled: { label: "Programada", color: "border-amber-300 text-amber-700 bg-amber-50",        icon: CalendarClock },
  sending:   { label: "Enviando",   color: "border-violet-300 text-violet-700 bg-violet-50",     icon: SendHorizonal },
  paused:    { label: "En pausa",   color: "border-amber-400 text-amber-700 bg-amber-50",        icon: CalendarClock },
  sent:      { label: "Enviada",    color: "border-emerald-300 text-emerald-700 bg-emerald-50",  icon: SendHorizonal },
  archived:  { label: "Archivada",  color: "border-gray-200 text-gray-400 bg-gray-50",           icon: Archive },
};

interface SendDialog {
  campaignId: number;
  campaignName: string;
  step: "validating" | "confirm" | "sending";
  validation: { total: number; valid: number; issues: string[] } | null;
}

export default function MarketingCampaigns() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [loading, setLoading] = useState(true);
  const [showDialog, setShowDialog] = useState(false);
  const [editing, setEditing] = useState<Campaign | null>(null);
  const [preview, setPreview] = useState<Campaign | null>(null);
  const [saving, setSaving] = useState(false);
  const [segmentPreview, setSegmentPreview] = useState<{ total: number; valid: number } | null>(null);
  const [form, setForm] = useState({
    name: "", description: "", status: "draft" as CampaignStatus,
    templateId: "", segmentId: "",
  });
  const [sendDialog, setSendDialog] = useState<SendDialog | null>(null);
  // IDs currently showing the live progress panel
  const [liveIds, setLiveIds] = useState<Set<number>>(() => new Set());

  const load = () =>
    Promise.all([
      apiFetch("/marketing/campaigns"),
      apiFetch("/marketing/templates"),
      apiFetch("/marketing/segments"),
    ]).then(([c, t, s]) => {
      setCampaigns(c);
      setTemplates(t);
      setSegments(s);
      // Auto-expand progress for any campaign already in-flight
      const active = new Set<number>(
        (c as Campaign[])
          .filter(camp => camp.status === "sending" || camp.status === "paused")
          .map(camp => camp.id),
      );
      setLiveIds(active);
    }).finally(() => setLoading(false));

  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (!form.segmentId) { setSegmentPreview(null); return; }
    apiFetch(`/marketing/segments/${form.segmentId}/preview`)
      .then((r) => setSegmentPreview({ total: r.total, valid: r.valid }))
      .catch(() => setSegmentPreview(null));
  }, [form.segmentId]);

  const openNew = () => {
    setEditing(null);
    setForm({ name: "", description: "", status: "draft", templateId: "", segmentId: "" });
    setSegmentPreview(null);
    setShowDialog(true);
  };

  const openEdit = (c: Campaign) => {
    setEditing(c);
    setForm({
      name: c.name,
      description: c.description ?? "",
      status: c.status,
      templateId: c.templateId?.toString() ?? "",
      segmentId: c.segmentId?.toString() ?? "",
    });
    setSegmentPreview(null);
    setShowDialog(true);
  };

  const handleSave = async () => {
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      const body: any = {
        name: form.name.trim(),
        description: form.description,
        status: form.status,
      };
      if (form.templateId) body.templateId = parseInt(form.templateId, 10);
      if (form.segmentId) body.segmentId = parseInt(form.segmentId, 10);
      if (editing) {
        await apiFetch(`/marketing/campaigns/${editing.id}`, {
          method: "PATCH", body: JSON.stringify(body),
        });
      } else {
        await apiFetch("/marketing/campaigns", {
          method: "POST", body: JSON.stringify(body),
        });
      }
      setShowDialog(false);
      load();
    } catch (e) { console.error(e); } finally { setSaving(false); }
  };

  const handleDelete = async (id: number) => {
    if (!confirm("¿Eliminar esta campaña? Esta acción no se puede deshacer.")) return;
    await apiFetch(`/marketing/campaigns/${id}`, { method: "DELETE" });
    load();
  };

  // Open send confirmation: expand recipients → validate → show dialog
  const openSend = async (c: Campaign) => {
    setSendDialog({ campaignId: c.id, campaignName: c.name, step: "validating", validation: null });
    try {
      await apiFetch(`/marketing/campaigns/${c.id}/expand`, { method: "POST" });
      const v = await apiFetch(`/marketing/campaigns/${c.id}/validate`);
      // Map backend response { valid: bool, issues: [{severity, message}], recipientStats: {total, pending} }
      // into the frontend interface { total: number, valid: number, issues: string[] }
      setSendDialog(d => d ? {
        ...d,
        step: "confirm",
        validation: {
          total: v.recipientStats?.total ?? 0,
          valid: v.recipientStats?.pending ?? 0,
          issues: (v.issues ?? [])
            .filter((i: any) => i.severity === "error")
            .map((i: any) => i.message ?? String(i)),
        },
      } : d);
    } catch (e: any) {
      alert("Error al preparar el envío: " + (e?.message ?? "desconocido"));
      setSendDialog(null);
    }
  };

  // Confirmed → call /send → show progress inline
  const confirmSend = async () => {
    if (!sendDialog) return;
    const id = sendDialog.campaignId;
    setSendDialog(d => d ? { ...d, step: "sending" } : d);
    try {
      await apiFetch(`/marketing/campaigns/${id}/send`, { method: "POST" });
      setSendDialog(null);
      setLiveIds(prev => new Set([...prev, id]));
      load();
    } catch (e: any) {
      alert("Error al iniciar el envío: " + (e?.message ?? "desconocido"));
      setSendDialog(null);
    }
  };

  const canSend = (c: Campaign) =>
    c.templateSnapshot != null &&
    !["sent", "archived", "sending", "paused", "scheduled"].includes(c.status);

  // Campaigns tab: only those without a scheduledAt (typical manual send flow)
  // Programadas tab: campaigns with scheduledAt set (handled by ProgramadasTab)
  const campaignsList = campaigns.filter(c => c.scheduledAt === null && c.status !== "scheduled");

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4 flex-wrap">
        <Link href="/marketing">
          <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground">
            <ChevronLeft className="w-4 h-4" /> Marketing
          </Button>
        </Link>
        <div className="flex-1">
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Megaphone className="w-6 h-6 text-violet-600" /> Campañas
          </h1>
          <p className="text-sm text-muted-foreground">Creá y gestioná tus campañas de WhatsApp.</p>
        </div>
      </div>

      {/* Tabs */}
      <Tabs defaultValue="campanas">
        <TabsList className="mb-2">
          <TabsTrigger value="campanas" className="gap-2">
            <Megaphone className="w-3.5 h-3.5" /> Campañas
          </TabsTrigger>
          <TabsTrigger value="programadas" className="gap-2">
            <CalendarClock className="w-3.5 h-3.5" /> Programadas
            {campaigns.filter(c => c.status === "scheduled").length > 0 && (
              <span className="ml-1 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-semibold px-1.5">
                {campaigns.filter(c => c.status === "scheduled").length}
              </span>
            )}
          </TabsTrigger>
        </TabsList>

        {/* ── Campañas tab ─────────────────────────────────────────────────────── */}
        <TabsContent value="campanas" className="space-y-4">
          <div className="flex justify-end">
            <Button onClick={openNew} className="gap-2">
              <Plus className="w-4 h-4" /> Nueva campaña
            </Button>
          </div>

          {loading ? (
            <div className="flex justify-center py-16">
              <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
          ) : campaignsList.length === 0 ? (
            <div className="text-center py-20 text-muted-foreground border-2 border-dashed rounded-xl">
              <Megaphone className="w-10 h-10 mx-auto mb-3 opacity-30" />
              <p className="font-medium">Todavía no hay campañas</p>
              <p className="text-sm mt-1">Creá la primera para empezar.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {campaignsList.map(c => {
                const meta = STATUS_META[c.status] ?? STATUS_META.draft;
                const snap = c.templateSnapshot;
                const showProgress =
                  liveIds.has(c.id) || c.status === "sending" || c.status === "paused";
                return (
                  <Card key={c.id} className="hover:shadow-sm transition-shadow">
                    <CardContent className="p-4 space-y-3">
                      {/* Row: info + buttons */}
                      <div className="flex items-start gap-4">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap mb-1">
                            <span className="font-semibold text-sm truncate">{c.name}</span>
                            <Badge
                              variant="outline"
                              className={`text-[10px] h-5 px-1.5 gap-1 ${meta.color}`}
                            >
                              <meta.icon className="w-2.5 h-2.5" />
                              {meta.label}
                            </Badge>
                            {snap && (
                              <Badge variant="outline" className="text-[10px] h-5 px-1.5 text-muted-foreground">
                                Plantilla v{snap.version}
                              </Badge>
                            )}
                            {c.status === "sent" && c.sentCount != null && (
                              <Badge variant="outline" className="text-[10px] h-5 px-1.5 gap-1 text-emerald-700">
                                <Users className="w-2.5 h-2.5" />
                                {c.sentCount} enviados
                                {c.failedCount ? ` · ${c.failedCount} fallidos` : ""}
                              </Badge>
                            )}
                          </div>
                          {c.description && (
                            <p className="text-xs text-muted-foreground truncate">{c.description}</p>
                          )}
                          <p className="text-[10px] text-muted-foreground mt-1">
                            Creada {format(new Date(c.createdAt), "d MMM yyyy", { locale: es })}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          {snap && (
                            <Button
                              size="sm" variant="ghost"
                              className="h-7 px-2 text-xs"
                              onClick={() => setPreview(c)}
                            >
                              Vista previa
                            </Button>
                          )}
                          {canSend(c) && (
                            <Button
                              size="sm" variant="default"
                              className="h-7 px-2.5 text-xs gap-1.5 bg-violet-600 hover:bg-violet-700"
                              onClick={() => openSend(c)}
                            >
                              <Play className="w-3 h-3" /> Enviar
                            </Button>
                          )}
                          {!showProgress && (c.status === "sending" || c.status === "paused") && (
                            <Button
                              size="sm" variant="outline"
                              className="h-7 px-2 text-xs"
                              onClick={() => setLiveIds(prev => new Set([...prev, c.id]))}
                            >
                              Ver progreso
                            </Button>
                          )}
                          <Button
                            size="sm" variant="ghost"
                            className="h-7 w-7 p-0"
                            onClick={() => openEdit(c)}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            size="sm" variant="ghost"
                            className="h-7 w-7 p-0 hover:text-destructive"
                            onClick={() => handleDelete(c.id)}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>

                      {/* Live progress panel */}
                      {showProgress && (
                        <CampaignProgress
                          campaignId={c.id}
                          onDone={() => {
                            setLiveIds(prev => {
                              const n = new Set(prev);
                              n.delete(c.id);
                              return n;
                            });
                            load();
                          }}
                        />
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        {/* ── Programadas tab ───────────────────────────────────────────────────── */}
        <TabsContent value="programadas">
          {loading ? (
            <div className="flex justify-center py-16">
              <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <ProgramadasTab
              allCampaigns={campaigns}
              segments={segments}
              onRefresh={load}
            />
          )}
        </TabsContent>
      </Tabs>

      {/* ── Create / Edit dialog ─────────────────────────────────────────────── */}
      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent className="max-w-md w-full flex flex-col max-h-[90dvh]">
          <DialogHeader className="flex-shrink-0">
            <DialogTitle>{editing ? "Editar campaña" : "Nueva campaña"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 overflow-y-auto flex-1 pr-1">
            <div className="space-y-1.5">
              <Label>Nombre *</Label>
              <Input
                placeholder="Ej: Promo Agosto 2026"
                value={form.name}
                onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Descripción</Label>
              <Textarea
                placeholder="Descripción opcional..."
                rows={2}
                value={form.description}
                onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Estado</Label>
              <Select
                value={form.status}
                onValueChange={v => setForm(f => ({ ...f, status: v as CampaignStatus }))}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="draft">Borrador</SelectItem>
                  <SelectItem value="ready">Lista para enviar</SelectItem>
                  <SelectItem value="archived">Archivada</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Plantilla de mensaje</Label>
              <Select
                value={form.templateId}
                onValueChange={v => setForm(f => ({ ...f, templateId: v }))}
              >
                <SelectTrigger><SelectValue placeholder="Sin plantilla" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="">Sin plantilla</SelectItem>
                  {templates.map(t => (
                    <SelectItem key={t.id} value={t.id.toString()}>
                      {t.name} (v{t.version})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!templates.length && (
                <p className="text-xs text-muted-foreground">
                  Creá plantillas en{" "}
                  <Link href="/marketing/templates" className="underline text-primary">
                    Marketing → Plantillas
                  </Link>
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Segmento de destinatarios (opcional)</Label>
              <Select
                value={form.segmentId}
                onValueChange={v => setForm(f => ({ ...f, segmentId: v }))}
              >
                <SelectTrigger><SelectValue placeholder="Sin segmento" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="">Sin segmento</SelectItem>
                  {segments.map(s => (
                    <SelectItem key={s.id} value={s.id.toString()}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {segmentPreview && (
                <div className="flex gap-3 text-xs">
                  <span className="text-blue-600 font-medium">{segmentPreview.total} encontrados</span>
                  <span className="text-emerald-600 font-medium">{segmentPreview.valid} válidos</span>
                </div>
              )}
              {!segments.length && (
                <p className="text-xs text-muted-foreground">
                  Creá segmentos en{" "}
                  <Link href="/marketing/segments" className="underline text-primary">
                    Marketing → Segmentos
                  </Link>
                </p>
              )}
            </div>
          </div>
          <DialogFooter className="flex-shrink-0">
            <Button variant="outline" onClick={() => setShowDialog(false)}>Cancelar</Button>
            <Button onClick={handleSave} disabled={saving || !form.name.trim()}>
              {saving && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
              {editing ? "Guardar cambios" : "Crear campaña"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Preview dialog ───────────────────────────────────────────────────── */}
      <Dialog open={!!preview} onOpenChange={() => setPreview(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Vista previa — {preview?.name}</DialogTitle>
          </DialogHeader>
          {preview?.templateSnapshot && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>Plantilla: <strong>{preview.templateSnapshot.name}</strong></span>
                <Badge variant="outline" className="text-[10px]">
                  v{preview.templateSnapshot.version}
                </Badge>
              </div>
              <div className="bg-[#dcf8c6] rounded-2xl rounded-tl-sm px-4 py-3 shadow-sm max-w-xs">
                <p className="text-sm text-gray-800 whitespace-pre-wrap leading-relaxed">
                  {preview.templateSnapshot.bodyText || (
                    <span className="text-gray-400 italic">Sin texto</span>
                  )}
                </p>
                <p className="text-[10px] text-gray-500 text-right mt-1">
                  {format(new Date(), "HH:mm")}
                </p>
              </div>
              {preview.templateSnapshot.attachmentIds.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  {preview.templateSnapshot.attachmentIds.length} archivo(s) adjunto(s)
                </p>
              )}
              <p className="text-[10px] text-muted-foreground">
                Snapshot capturado{" "}
                {format(
                  new Date(preview.templateSnapshot.capturedAt),
                  "d MMM yyyy HH:mm",
                  { locale: es },
                )}
              </p>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPreview(null)}>Cerrar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Send confirmation dialog ─────────────────────────────────────────── */}
      <Dialog
        open={!!sendDialog}
        onOpenChange={() => sendDialog?.step !== "sending" && setSendDialog(null)}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <SendHorizonal className="w-4 h-4 text-violet-600" />
              Enviar campaña
            </DialogTitle>
          </DialogHeader>

          {sendDialog?.step === "validating" && (
            <div className="flex flex-col items-center gap-3 py-6">
              <Loader2 className="w-6 h-6 animate-spin text-violet-600" />
              <p className="text-sm text-muted-foreground">Preparando destinatarios...</p>
            </div>
          )}

          {sendDialog?.step === "confirm" && sendDialog.validation && (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Revisá los destinatarios antes de iniciar el envío de{" "}
                <strong>{sendDialog.campaignName}</strong>.
              </p>
              <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Total encontrados</span>
                  <span className="font-medium">{sendDialog.validation.total}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Con número válido</span>
                  <span className="font-medium text-emerald-600">
                    {sendDialog.validation.valid}
                  </span>
                </div>
                {sendDialog.validation.total - sendDialog.validation.valid > 0 && (
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Sin número / excluidos</span>
                    <span className="font-medium text-amber-600">
                      {sendDialog.validation.total - sendDialog.validation.valid}
                    </span>
                  </div>
                )}
              </div>
              {sendDialog.validation.issues?.length > 0 && (
                <div className="flex items-start gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-3">
                  <AlertCircle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                  <ul className="space-y-0.5">
                    {sendDialog.validation.issues.map((issue: string, i: number) => (
                      <li key={i}>{issue}</li>
                    ))}
                  </ul>
                </div>
              )}
              {sendDialog.validation.valid === 0 && (
                <p className="text-xs text-destructive font-medium">
                  No hay destinatarios válidos para enviar.
                </p>
              )}
            </div>
          )}

          {sendDialog?.step === "sending" && (
            <div className="flex flex-col items-center gap-3 py-6">
              <Loader2 className="w-6 h-6 animate-spin text-violet-600" />
              <p className="text-sm text-muted-foreground">Iniciando envío...</p>
            </div>
          )}

          <DialogFooter>
            {sendDialog?.step === "confirm" && (
              <>
                <Button variant="outline" onClick={() => setSendDialog(null)}>
                  Cancelar
                </Button>
                <Button
                  className="bg-violet-600 hover:bg-violet-700"
                  disabled={(sendDialog.validation?.valid ?? 0) === 0}
                  onClick={confirmSend}
                >
                  <SendHorizonal className="w-3.5 h-3.5 mr-1.5" />
                  Enviar a {sendDialog.validation?.valid ?? 0} contacto
                  {(sendDialog.validation?.valid ?? 0) !== 1 ? "s" : ""}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
