/**
 * task-shared.tsx
 * Componentes y helpers compartidos entre tasks.tsx y work-center.tsx.
 * Cualquier edición aquí se refleja en ambas vistas automáticamente.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  ChevronDown, ChevronUp, Edit2, Trash2, Copy, Pin, ExternalLink,
  User, Clock, MessageCircle, CheckCheck, Bell,
  History, Loader2, Timer, AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

// ─── API helper ───────────────────────────────────────────────────────────────

import { apiFetch } from "@/lib/api";
export { apiFetch };
// ─── Query key compartida ────────────────────────────────────────────────────

export const TASKS_QUERY_KEY = ["/api/tasks"] as const;

// ─── Types ────────────────────────────────────────────────────────────────────

export interface FullTask {
  id: number;
  title: string;
  description?: string | null;
  status: string;
  priority: string;
  type: string;
  dueAt?: string | null;
  followUpAt?: string | null;
  completedAt?: string | null;
  clientId?: number | null;
  clientName?: string | null;
  conversationId?: number | null;
  assignee?: string | null;
  tags?: string | null;
  isPinned?: boolean | null;
  createdAt: string;
}

export interface TaskHistoryEntry {
  id: number;
  event: string;
  detail: string;
  actor?: string | null;
  createdAt: string;
}

// ─── Constants ────────────────────────────────────────────────────────────────

export const STATUS_CONFIG: Record<string, { label: string; cls: string; dot: string }> = {
  pending:        { label: "Pendiente",         cls: "bg-blue-100 text-blue-700 border-blue-200",       dot: "bg-blue-500" },
  in_progress:    { label: "En proceso",        cls: "bg-amber-100 text-amber-700 border-amber-200",    dot: "bg-amber-500" },
  waiting_client: { label: "Esperando cliente", cls: "bg-orange-100 text-orange-700 border-orange-200", dot: "bg-orange-500" },
  scheduled:      { label: "Programada",        cls: "bg-purple-100 text-purple-700 border-purple-200", dot: "bg-purple-500" },
  postponed:      { label: "Postergada",        cls: "bg-gray-100 text-gray-600 border-gray-200",       dot: "bg-gray-400" },
  delegated:      { label: "Delegada",          cls: "bg-teal-100 text-teal-700 border-teal-200",       dot: "bg-teal-500" },
  completed:      { label: "Completada",        cls: "bg-green-100 text-green-700 border-green-200",    dot: "bg-green-500" },
  cancelled:      { label: "Cancelada",         cls: "bg-red-100 text-red-600 border-red-200",          dot: "bg-red-400" },
};

export const PRIORITY_CONFIG: Record<string, { emoji: string; label: string }> = {
  urgent: { emoji: "🔴", label: "Urgente" },
  high:   { emoji: "🟠", label: "Alta" },
  medium: { emoji: "🟡", label: "Media" },
  low:    { emoji: "🟢", label: "Baja" },
};

export const TYPE_LABELS: Record<string, string> = {
  send_quote:      "Cotización",
  send_catalog:    "Catálogo",
  call_client:     "Llamar",
  consult_factory: "Fábrica",
  wait_response:   "En espera",
  send_invoice:    "Factura",
  consult_stock:   "Stock",
  other:           "Seguimiento",
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function parseTags(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try { return JSON.parse(raw); } catch { return []; }
}

export function fmtDate(iso: string | null | undefined) {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString("es-AR", {
    day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
  });
}

export function isTodayDate(iso: string) {
  const d = new Date(iso), n = new Date();
  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
}

export function isOverdueTask(iso: string | null | undefined, status: string) {
  if (!iso || status === "completed" || status === "cancelled") return false;
  return new Date(iso) < new Date();
}

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `hace ${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `hace ${hrs}h`;
  return new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "short" });
}

// ─── EditTaskModal ────────────────────────────────────────────────────────────

interface EditModalProps {
  task: FullTask;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export function EditTaskModal({ task, open, onClose, onSaved }: EditModalProps) {
  const [form, setForm] = useState({
    title:       task.title,
    description: task.description ?? "",
    status:      task.status,
    priority:    task.priority,
    type:        task.type,
    dueAt:       task.dueAt       ? task.dueAt.slice(0, 16)       : "",
    followUpAt:  task.followUpAt  ? task.followUpAt.slice(0, 16)  : "",
    assignee:    task.assignee ?? "",
    tagsRaw:     parseTags(task.tags).join(", "),
  });
  const [saving, setSaving] = useState(false);

  const set = (k: keyof typeof form) => (v: string) => setForm(f => ({ ...f, [k]: v }));

  const handleSave = async () => {
    setSaving(true);
    try {
      const tags = form.tagsRaw.split(",").map(t => t.trim()).filter(Boolean);
      await apiFetch(`/tasks/${task.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          title:       form.title,
          description: form.description || null,
          status:      form.status,
          priority:    form.priority,
          type:        form.type,
          dueAt:       form.dueAt      || null,
          followUpAt:  form.followUpAt || null,
          assignee:    form.assignee   || null,
          tags:        tags.length ? JSON.stringify(tags) : null,
        }),
      });
      onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base font-bold">Editar tarea</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div>
            <Label className="text-xs font-medium">Título</Label>
            <Input value={form.title} onChange={e => set("title")(e.target.value)} className="mt-1" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs font-medium">Estado</Label>
              <Select value={form.status} onValueChange={set("status")}>
                <SelectTrigger className="mt-1 h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(STATUS_CONFIG).map(([v, c]) => (
                    <SelectItem key={v} value={v}>{c.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs font-medium">Prioridad</Label>
              <Select value={form.priority} onValueChange={set("priority")}>
                <SelectTrigger className="mt-1 h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(PRIORITY_CONFIG).map(([v, c]) => (
                    <SelectItem key={v} value={v}>{c.emoji} {c.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <Label className="text-xs font-medium">Tipo</Label>
            <Select value={form.type} onValueChange={set("type")}>
              <SelectTrigger className="mt-1 h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(TYPE_LABELS).map(([v, l]) => (
                  <SelectItem key={v} value={v}>{l}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs font-medium">Vence</Label>
              <Input type="datetime-local" value={form.dueAt} onChange={e => set("dueAt")(e.target.value)} className="mt-1 h-9 text-xs" />
            </div>
            <div>
              <Label className="text-xs font-medium">Seguimiento</Label>
              <Input type="datetime-local" value={form.followUpAt} onChange={e => set("followUpAt")(e.target.value)} className="mt-1 h-9 text-xs" />
            </div>
          </div>

          <div>
            <Label className="text-xs font-medium">Responsable</Label>
            <Input value={form.assignee} onChange={e => set("assignee")(e.target.value)} placeholder="Nombre del responsable" className="mt-1" />
          </div>

          <div>
            <Label className="text-xs font-medium">
              Etiquetas <span className="text-muted-foreground font-normal">(separadas por coma)</span>
            </Label>
            <Input value={form.tagsRaw} onChange={e => set("tagsRaw")(e.target.value)} placeholder="ej: urgente, venta, cotización" className="mt-1" />
          </div>

          <div>
            <Label className="text-xs font-medium">Descripción</Label>
            <Textarea value={form.description} onChange={e => set("description")(e.target.value)} rows={3} className="mt-1 resize-none text-sm" />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={onClose}>Cancelar</Button>
          <Button size="sm" onClick={handleSave} disabled={saving || !form.title.trim()}>
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />}
            Guardar cambios
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── TaskCard (compartido, adaptable a panel y página completa) ───────────────

interface TaskCardProps {
  task: FullTask;
  /** "panel" = compacto (Work Center), "page" = ancho completo (Tasks page) */
  variant?: "panel" | "page";
  onUpdated: () => void;
}

export function TaskCard({ task, variant = "panel", onUpdated }: TaskCardProps) {
  const [, navigate]   = useLocation();
  const [open, setOpen]            = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [editOpen, setEditOpen]    = useState(false);
  const [busy, setBusy]            = useState(false);
  const qc = useQueryClient();

  const { data: history } = useQuery<TaskHistoryEntry[]>({
    queryKey: [`/api/tasks/${task.id}/history`],
    queryFn: () => apiFetch(`/tasks/${task.id}/history`),
    enabled: showHistory,
  });

  const sc      = STATUS_CONFIG[task.status]   ?? STATUS_CONFIG.pending;
  const pc      = PRIORITY_CONFIG[task.priority] ?? PRIORITY_CONFIG.medium;
  const tags    = parseTags(task.tags);
  const overdue = isOverdueTask(task.dueAt, task.status);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
    qc.invalidateQueries({ queryKey: ["/api/dashboard/action-items"] });
  };

  const mutate = async (body: Record<string, unknown>) => {
    setBusy(true);
    try { await apiFetch(`/tasks/${task.id}`, { method: "PATCH", body: JSON.stringify(body) }); invalidate(); }
    finally { setBusy(false); }
  };

  const handleDelete = async () => {
    if (!confirm(`¿Eliminar "${task.title}"?`)) return;
    setBusy(true);
    await apiFetch(`/tasks/${task.id}`, { method: "DELETE" });
    invalidate();
  };

  const handleDuplicate = async () => {
    setBusy(true);
    try { await apiFetch(`/tasks/${task.id}/duplicate`, { method: "POST" }); invalidate(); }
    finally { setBusy(false); }
  };

  const handleOpenChat = () => {
    if (!task.conversationId) return;
    sessionStorage.setItem("cw_open_conv", String(task.conversationId));
    navigate("/conversations");
  };

  const isPage = variant === "page";

  return (
    <>
      {editOpen && (
        <EditTaskModal task={task} open={editOpen} onClose={() => setEditOpen(false)} onSaved={invalidate} />
      )}

      <div className={`rounded-xl border transition-all duration-150 bg-card ${
        task.isPinned ? "border-accent/40 shadow-sm shadow-accent/10" : "border-border"
      } ${task.status === "completed" || task.status === "cancelled" ? "opacity-55" : ""}`}>

        {/* ── Header (siempre visible) ── */}
        <div
          className={`flex items-start gap-3 cursor-pointer select-none group ${isPage ? "p-4" : "p-3"}`}
          onClick={() => setOpen(v => !v)}
        >
          {/* Complete toggle */}
          <button
            onClick={e => { e.stopPropagation(); mutate({ status: task.status === "completed" ? "pending" : "completed" }); }}
            disabled={busy}
            className={`mt-0.5 flex-shrink-0 rounded-full border-2 flex items-center justify-center transition-colors ${
              isPage ? "w-6 h-6" : "w-5 h-5"
            } ${task.status === "completed"
              ? "bg-green-500 border-green-500 text-white"
              : "border-muted-foreground/30 hover:border-green-500 hover:bg-green-50"
            }`}
            title={task.status === "completed" ? "Marcar pendiente" : "Completar"}
          >
            {task.status === "completed" && <CheckCheck className={isPage ? "w-3.5 h-3.5" : "w-3 h-3"} />}
          </button>

          <div className="flex-1 min-w-0">
            {/* Title row */}
            <div className="flex items-start justify-between gap-2">
              <p className={`font-semibold leading-snug ${
                task.status === "completed" || task.status === "cancelled" ? "line-through text-muted-foreground" : "text-foreground"
              } ${isPage ? "text-base" : "text-sm line-clamp-1"}`}>
                {task.isPinned && <Pin className="w-3 h-3 inline mr-1 text-accent" />}
                {pc.emoji} {task.title}
              </p>

              <div className="flex items-center gap-1.5 flex-shrink-0">
                <span className={`text-[10px] px-1.5 py-0.5 rounded border font-medium whitespace-nowrap ${sc.cls}`}>
                  {sc.label}
                </span>
                {open
                  ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground/60" />
                  : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground/60" />
                }
              </div>
            </div>

            {/* Meta row */}
            <div className={`flex items-center flex-wrap gap-x-3 gap-y-0.5 ${isPage ? "mt-1.5" : "mt-1"}`}>
              {task.clientName && (
                <span className="text-xs text-primary font-medium">{task.clientName}</span>
              )}
              {task.dueAt && (
                <span className={`text-[11px] flex items-center gap-1 ${overdue ? "text-destructive font-semibold" : "text-muted-foreground"}`}>
                  {overdue ? <AlertTriangle className="w-3 h-3" /> : <Timer className="w-3 h-3" />}
                  {overdue ? "Vencida · " : ""}{fmtDate(task.dueAt)}
                </span>
              )}
              <span className="text-[11px] text-muted-foreground/60">{TYPE_LABELS[task.type] ?? task.type}</span>
              {task.assignee && (
                <span className="text-[11px] text-muted-foreground flex items-center gap-0.5">
                  <User className="w-3 h-3" />{task.assignee}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* ── Expanded detail ── */}
        {open && (
          <div className={`border-t border-border/60 space-y-3 ${isPage ? "px-4 pb-4 pt-3" : "px-3 pb-3 pt-2.5"}`}>

            {task.description && (
              <p className="text-xs text-muted-foreground leading-relaxed">{task.description}</p>
            )}

            {/* Info grid */}
            <div className={`grid gap-x-4 gap-y-1.5 text-xs ${isPage ? "grid-cols-3" : "grid-cols-2"}`}>
              {task.followUpAt && (
                <div className="flex items-center gap-1.5 text-muted-foreground">
                  <Bell className="w-3 h-3 flex-shrink-0" />
                  <span>Seguim.: {fmtDate(task.followUpAt)}</span>
                </div>
              )}
              <div className="flex items-center gap-1.5 text-muted-foreground">
                <Clock className="w-3 h-3 flex-shrink-0" />
                <span>Creada: {new Date(task.createdAt).toLocaleDateString("es-AR", { day: "2-digit", month: "short" })}</span>
              </div>
              {task.conversationId && (
                <div className="flex items-center gap-1.5 text-muted-foreground">
                  <MessageCircle className="w-3 h-3 flex-shrink-0" />
                  <span>Conv. #{task.conversationId}</span>
                </div>
              )}
            </div>

            {/* Tags */}
            {tags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {tags.map(t => (
                  <span key={t} className="text-[10px] px-1.5 py-0.5 bg-muted rounded-full text-muted-foreground border border-border">
                    #{t}
                  </span>
                ))}
              </div>
            )}

            {/* Actions */}
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              <button
                onClick={() => setEditOpen(true)}
                className="text-[11px] flex items-center gap-1 px-2 py-1 rounded-md bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100 transition-colors font-medium"
              >
                <Edit2 className="w-3 h-3" /> Editar
              </button>

              {/* Status quick-select */}
              <select
                value={task.status}
                onClick={e => e.stopPropagation()}
                onChange={e => mutate({ status: e.target.value })}
                className="text-[11px] px-2 py-1 rounded-md bg-muted text-muted-foreground border border-border cursor-pointer"
              >
                {Object.entries(STATUS_CONFIG).map(([v, c]) => (
                  <option key={v} value={v}>{c.label}</option>
                ))}
              </select>

              {/* Priority quick-select */}
              <select
                value={task.priority}
                onClick={e => e.stopPropagation()}
                onChange={e => mutate({ priority: e.target.value })}
                className="text-[11px] px-2 py-1 rounded-md bg-muted text-muted-foreground border border-border cursor-pointer"
              >
                {Object.entries(PRIORITY_CONFIG).map(([v, c]) => (
                  <option key={v} value={v}>{c.emoji} {c.label}</option>
                ))}
              </select>

              <button
                onClick={handleDuplicate}
                disabled={busy}
                className="text-[11px] flex items-center gap-1 px-2 py-1 rounded-md bg-muted text-muted-foreground border border-border hover:bg-muted/80 transition-colors"
              >
                <Copy className="w-3 h-3" /> Duplicar
              </button>

              <button
                onClick={() => mutate({ isPinned: !task.isPinned })}
                disabled={busy}
                className={`text-[11px] flex items-center gap-1 px-2 py-1 rounded-md border transition-colors ${
                  task.isPinned ? "bg-accent/20 text-accent border-accent/30" : "bg-muted text-muted-foreground border-border hover:bg-muted/80"
                }`}
              >
                <Pin className="w-3 h-3" /> {task.isPinned ? "Desfijar" : "Fijar"}
              </button>
            </div>

            {/* Link actions + delete */}
            <div className="flex flex-wrap gap-3 items-center">
              {task.conversationId && (
                <button onClick={handleOpenChat} className="text-[11px] flex items-center gap-1 text-primary hover:underline">
                  <MessageCircle className="w-3 h-3" /> Abrir chat
                </button>
              )}
              {task.clientId && (
                <button onClick={() => navigate(`/clients/${task.clientId}`)} className="text-[11px] flex items-center gap-1 text-primary hover:underline">
                  <ExternalLink className="w-3 h-3" /> Ver cliente
                </button>
              )}
              <button
                onClick={handleDelete}
                disabled={busy}
                className="text-[11px] flex items-center gap-1 text-destructive hover:underline ml-auto"
              >
                <Trash2 className="w-3 h-3" /> Eliminar
              </button>
            </div>

            {/* History */}
            <div>
              <button
                onClick={() => setShowHistory(v => !v)}
                className="text-[11px] flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors"
              >
                <History className="w-3 h-3" />
                {showHistory ? "Ocultar historial" : "Ver historial"}
              </button>

              {showHistory && (
                <div className="mt-2 space-y-1.5 pl-3 border-l-2 border-border">
                  {!history && <p className="text-[10px] text-muted-foreground">Cargando…</p>}
                  {history?.length === 0 && <p className="text-[10px] text-muted-foreground">Sin historial.</p>}
                  {history?.map(h => (
                    <div key={h.id} className="text-[10px] text-muted-foreground leading-relaxed">
                      <span className="text-foreground/60 font-medium">{timeAgo(h.createdAt)}</span>
                      {" · "}{h.detail}
                      {h.actor && <span className="text-muted-foreground/50"> ({h.actor})</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
