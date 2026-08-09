/**
 * CalendarEventModal — shared "Agendar" modal used from Conversations,
 * Clients, Client Detail, Pipeline, and CommitmentDetectedCard.
 *
 * Creates a CRM task with the selected type/date, then syncs it to Google
 * Calendar if connected. Auto-checks availability with a debounced call to
 * /calendar/availability whenever date or time changes.
 *
 * Features:
 *  - Prefill from CommitmentDetectedCard (prefillDate, prefillTime, timeUncertain)
 *  - Expand/compact toggle (Maximize2 / Minimize2)
 *  - Real-time availability with conflict card + up to 3 free-slot suggestions
 *  - Sends dueAt with explicit Argentina offset (-03:00) for correct Calendar sync
 *  - Passes skipCalendarBanner: true so the CalendarSyncBanner doesn't also pop
 */

import { useState, useEffect } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  Loader2, CalendarDays, AlertCircle, CheckCircle2,
  User, Building2, Phone, Mail, Info, Maximize2, Minimize2,
} from "lucide-react";

import { API_BASE, authHeaders } from "@/lib/api";

// ── Event type catalogue ──────────────────────────────────────────────────────
const EVENT_TYPES = [
  { value: "llamada",      label: "Llamada",       icon: "📞", taskType: "call" },
  { value: "visita",       label: "Visita",        icon: "🏭", taskType: "visit" },
  { value: "seguimiento",  label: "Seguimiento",   icon: "🔄", taskType: "follow_up" },
  { value: "cotización",   label: "Cotización",    icon: "📋", taskType: "quote" },
  { value: "reunión",      label: "Reunión",       icon: "🤝", taskType: "meeting" },
  { value: "entrega",      label: "Entrega",       icon: "📦", taskType: "delivery" },
  { value: "presentación", label: "Presentación",  icon: "🎯", taskType: "presentation" },
];

// ── Helpers ───────────────────────────────────────────────────────────────────
function pad(n: number) { return String(n).padStart(2, "0"); }
function localDateStr(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
/** Add minutes to a "HH:MM" string, wrapping past 23:59 → "00:MM" next-day style */
function addMinutes(time: string, mins: number): string {
  const [h, m] = time.split(":").map(Number);
  const total = h * 60 + m + mins;
  return `${pad(Math.floor(total / 60) % 24)}:${pad(total % 60)}`;
}
/** Return true if a "HH:MM" time is after another */
function timeAfter(a: string, b: string) { return a > b; }
/** Format an ISO UTC string as "HH:MM" in Argentina local time */
function argTime(isoStr: string) {
  return new Date(isoStr).toLocaleTimeString("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    hour: "2-digit", minute: "2-digit", hour12: false,
  });
}

// ── Types ─────────────────────────────────────────────────────────────────────
type AvailState = "idle" | "loading" | "available" | "conflict";

interface ConflictResult {
  summary: string;
  start: string;
  end: string;
  durationMin: number;
}

interface Suggestion {
  start: string;
  end: string;
}

export interface CalendarEventPrefill {
  clientId?: number | null;
  clientName?: string | null;
  company?: string | null;
  phone?: string | null;
  email?: string | null;
  conversationId?: number | null;
  description?: string | null;
  eventType?: string | null;
  opportunityTitle?: string | null;
  /** YYYY-MM-DD — pre-selected date from AI commitment detection */
  prefillDate?: string | null;
  /** HH:MM — pre-selected start time from AI commitment detection */
  prefillTime?: string | null;
  /** true when AI detected a date but couldn't determine the exact time */
  timeUncertain?: boolean | null;
}

interface CalendarEventModalProps {
  open: boolean;
  onClose: () => void;
  prefill?: CalendarEventPrefill;
  onCreated?: (result: { taskId: number; calendarSynced: boolean }) => void;
}

// ── Component ─────────────────────────────────────────────────────────────────
export function CalendarEventModal({ open, onClose, prefill, onCreated }: CalendarEventModalProps) {
  const { toast } = useToast();

  // Calendar connection (null = loading)
  const [calConnected, setCalConnected] = useState<boolean | null>(null);

  // Form
  const [eventType, setEventType]   = useState("llamada");
  const [title, setTitle]           = useState("");
  const [date, setDate]             = useState(localDateStr(new Date()));
  const [startTime, setStartTime]   = useState("09:00");
  const [endTime, setEndTime]       = useState("10:00");
  const [description, setDescription] = useState("");
  const [saving, setSaving]         = useState(false);

  // Expand/compact
  const [expanded, setExpanded] = useState(false);

  // Availability
  const [availState, setAvailState] = useState<AvailState>("idle");
  const [conflicts, setConflicts]   = useState<ConflictResult[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);

  // ── Seed form when modal opens ────────────────────────────────────────────
  useEffect(() => {
    if (!open) return;
    setExpanded(false);
    const et = prefill?.eventType ?? "llamada";
    setEventType(et);
    setDescription(prefill?.description ?? "");
    updateTitle(et, prefill?.clientName ?? null, prefill?.opportunityTitle ?? null);
    setConflicts([]);
    setSuggestions([]);
    setAvailState("idle");

    if (prefill?.prefillDate) {
      setDate(prefill.prefillDate);
    } else {
      setDate(localDateStr(new Date()));
    }

    if (prefill?.prefillTime) {
      setStartTime(prefill.prefillTime);
      setEndTime(addMinutes(prefill.prefillTime, 30));
    } else {
      const h = new Date().getHours() + 1;
      const st = `${pad(Math.min(h, 23))}:00`;
      setStartTime(st);
      setEndTime(addMinutes(st, 30));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // ── Check calendar connection once per open ───────────────────────────────
  useEffect(() => {
    if (!open || calConnected !== null) return;
    authHeaders().then(headers =>
      fetch(`${API_BASE}/api/calendar/status`, { headers })
        .then(r => r.json())
        .then(d => setCalConnected(!!d.connected))
        .catch(() => setCalConnected(false))
    );
  }, [open, calConnected]);

  // ── Debounced availability check (auto, 800ms after changes) ─────────────
  useEffect(() => {
    // Don't check if the slot has zero (or negative) duration — that's always bogus
    if (!calConnected || !date || !startTime || !endTime || endTime <= startTime) {
      if (endTime <= startTime) setAvailState("idle");
      return;
    }
    setAvailState("loading");
    const currentDate = date;
    const currentStart = startTime;
    const currentEnd = endTime;
    const timer = setTimeout(async () => {
      try {
        const r = await fetch(
          `${API_BASE}/api/calendar/availability` +
          `?date=${encodeURIComponent(currentDate)}` +
          `&startTime=${encodeURIComponent(currentStart)}` +
          `&endTime=${encodeURIComponent(currentEnd)}`,
          { headers: await authHeaders() },
        );
        if (!r.ok) { setAvailState("idle"); return; }
        const data = await r.json();
        setConflicts(data.conflicts ?? []);
        setSuggestions(data.suggestions ?? []);
        setAvailState(data.available ? "available" : "conflict");
      } catch {
        setAvailState("idle");
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [calConnected, date, startTime, endTime]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Title auto-generation ─────────────────────────────────────────────────
  function updateTitle(et: string, clientName?: string | null, oppTitle?: string | null) {
    const label = EVENT_TYPES.find(t => t.value === et)?.label ?? et;
    if (oppTitle)    setTitle(`${label} — ${oppTitle}`);
    else if (clientName) setTitle(`${label} — ${clientName}`);
    else             setTitle(label);
  }

  const handleEventTypeChange = (val: string) => {
    setEventType(val);
    updateTitle(val, prefill?.clientName, prefill?.opportunityTitle);
  };

  // ── Save ──────────────────────────────────────────────────────────────────
  async function handleSave() {
    if (!title.trim()) {
      toast({ title: "El título es obligatorio", variant: "destructive" }); return;
    }
    if (!timeAfter(endTime, startTime)) {
      toast({ title: "El horario de fin debe ser posterior al inicio", variant: "destructive" }); return;
    }
    setSaving(true);
    try {
      const taskType = EVENT_TYPES.find(t => t.value === eventType)?.taskType ?? "follow_up";

      // ── Resolve the REAL calendar-connected state before deciding whether
      // to sync — `calConnected` can still be `null` here (not yet known)
      // if the modal was just mounted fresh (this is always the case for
      // the AI "commitment detected" flow, which renders a brand-new
      // CalendarEventModal instance per detected commitment). Treating
      // "not yet known" the same as "not connected" was exactly what let
      // the task save locally while silently skipping the real Google
      // Calendar sync below.
      let effectiveCalConnected = calConnected;
      if (effectiveCalConnected === null) {
        try {
          const statusRes = await fetch(`${API_BASE}/api/calendar/status`, { headers: await authHeaders() });
          const statusData = statusRes.ok ? await statusRes.json() : null;
          effectiveCalConnected = !!statusData?.connected;
          setCalConnected(effectiveCalConnected);
        } catch {
          effectiveCalConnected = false;
        }
      }

      // ── Always do a fresh availability check right before saving ─────────
      // This prevents saving at a conflicting slot even when the user clicks
      // "Agendar" before the debounced UI check completes.
      let effectiveStart = startTime;
      let effectiveEnd   = endTime;
      let wasShifted     = false;

      if (effectiveCalConnected) {
        try {
          const ar = await fetch(
            `${API_BASE}/api/calendar/availability` +
            `?date=${encodeURIComponent(date)}` +
            `&startTime=${encodeURIComponent(startTime)}` +
            `&endTime=${encodeURIComponent(endTime)}`,
            { headers: await authHeaders() },
          );
          if (ar.ok) {
            const avData = await ar.json();
            // Update UI state so the conflict indicator stays in sync
            setConflicts(avData.conflicts ?? []);
            setSuggestions(avData.suggestions ?? []);
            setAvailState(avData.available ? "available" : "conflict");

            if (!avData.available) {
              // Use first free suggestion, or fall back to start+30 min
              if (avData.suggestions?.length > 0) {
                effectiveStart = avData.suggestions[0].start;
                effectiveEnd   = avData.suggestions[0].end;
              } else {
                // No suggestions (whole remaining day is busy) — shift +30 min
                effectiveStart = addMinutes(startTime, 30);
                effectiveEnd   = addMinutes(endTime,   30);
              }
              wasShifted = true;
            }
          }
        } catch {
          // Availability check failed — proceed with original time (non-fatal)
        }
      }

      // Explicit Argentina offset so backend stores the correct UTC timestamp
      // and the Calendar sync can convert back to local time correctly.
      const dueAt = `${date}T${effectiveStart}:00-03:00`;

      // 1. Create CRM task — skipCalendarBanner prevents the sync banner from
      //    firing (we handle the sync step ourselves right below).
      const taskRes = await fetch(`${API_BASE}/api/tasks`, {
        method: "POST",
        headers: await authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          title: title.trim(),
          type: taskType,
          priority: "medium",
          dueAt,
          calendarEventType: eventType,
          clientId: prefill?.clientId ?? undefined,
          conversationId: prefill?.conversationId ?? undefined,
          description: description.trim() || undefined,
          skipCalendarBanner: true,
        }),
      });
      if (!taskRes.ok) {
        const err = await taskRes.json().catch(() => ({}));
        throw new Error((err as any).error ?? "Error al crear la tarea");
      }
      const task = await taskRes.json();

      // 2. Sync to Google Calendar (if connected)
      let calendarSynced = false;
      let syncErrorMessage: string | null = null;
      if (effectiveCalConnected && task?.id) {
        const syncRes = await fetch(`${API_BASE}/api/calendar/tasks/${task.id}/sync`, {
          method: "POST",
          headers: await authHeaders(),
        });
        calendarSynced = syncRes.ok;
        if (!syncRes.ok) {
          // Surface the REAL reason instead of collapsing every failure into
          // "Calendar no conectado" — the backend already distinguishes
          // "not_connected" (401) from a genuine sync failure (404/422/502
          // with the actual error message, e.g. an expired Google token or
          // an API rejection), and swallowing that here was exactly what
          // made a real, connected-but-failed sync look identical to
          // "Calendar was never connected" in the UI.
          const errBody = await syncRes.json().catch(() => ({}) as { error?: string });
          syncErrorMessage =
            errBody.error === "not_connected"
              ? null // genuinely not connected — falls through to the "no conectado" case below
              : (errBody.error ?? `Error ${syncRes.status}`);
        }
      }

      const localLabel = new Date(dueAt).toLocaleDateString("es-AR", {
        timeZone: "America/Argentina/Buenos_Aires",
        weekday: "short", day: "numeric", month: "short",
        hour: "2-digit", minute: "2-digit",
      });

      // CASO 1: tarea creada + Calendar sincronizado → éxito completo.
      // CASO 2: tarea creada + Calendar realmente desconectado.
      // CASO 3: tarea creada + Calendar conectado pero la sincronización
      //         falló → mostrar el error real, nunca "no conectado".
      const toastConfig = calendarSynced
        ? {
            title: "📅 Evento agendado",
            description: wasShifted
              ? `Horario movido a las ${effectiveStart} por agenda ocupada — sincronizado con Google Calendar`
              : `Sincronizado con Google Calendar — ${localLabel}`,
          }
        : syncErrorMessage
          ? {
              title: "⚠️ Tarea creada — Google Calendar no pudo sincronizarse",
              description: `${localLabel}. Motivo: ${syncErrorMessage}`,
            }
          : {
              title: "✅ Tarea creada",
              description: wasShifted
                ? `Horario movido a las ${effectiveStart} por agenda ocupada — guardado en tareas (Calendar no conectado)`
                : "Evento guardado en tareas (Calendar no conectado)",
            };

      toast({
        ...toastConfig,
        duration: 6000,
      });

      onCreated?.({ taskId: task.id, calendarSynced });
      onClose();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <Dialog open={open} onOpenChange={o => !saving && !o && onClose()}>
      <DialogContent
        className={`max-h-[90vh] overflow-y-auto transition-all duration-200 ${
          expanded ? "max-w-[min(70vw,900px)] w-[70vw]" : "max-w-md"
        }`}
      >
        <DialogHeader>
          <div className="flex items-center justify-between">
            <DialogTitle className="flex items-center gap-2 text-base">
              <CalendarDays className="w-4 h-4 text-primary" />
              Nuevo evento de agenda
            </DialogTitle>
            <button
              type="button"
              onClick={() => setExpanded(e => !e)}
              className="text-muted-foreground hover:text-foreground transition-colors p-1 rounded-md hover:bg-muted"
              title={expanded ? "Compactar" : "Expandir"}
            >
              {expanded
                ? <Minimize2 className="w-4 h-4" />
                : <Maximize2 className="w-4 h-4" />
              }
            </button>
          </div>
        </DialogHeader>

        <div className="space-y-4 py-1">
          {/* Client context chips */}
          {(prefill?.clientName || prefill?.company || prefill?.phone || prefill?.email) && (
            <div className="rounded-lg bg-muted/50 px-3 py-2.5 space-y-1.5">
              {prefill.clientName && (
                <div className="flex items-center gap-2 text-sm font-medium">
                  <User className="w-3.5 h-3.5 text-muted-foreground" />
                  {prefill.clientName}
                  {prefill.company && (
                    <span className="text-xs text-muted-foreground font-normal flex items-center gap-1">
                      <Building2 className="w-3 h-3" /> {prefill.company}
                    </span>
                  )}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {prefill?.phone && (
                  <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Phone className="w-3 h-3" />{prefill.phone}
                  </span>
                )}
                {prefill?.email && (
                  <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Mail className="w-3 h-3" />{prefill.email}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Time uncertain hint */}
          {prefill?.timeUncertain && (
            <div className="flex items-start gap-2 text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              La IA detectó la fecha pero no el horario exacto. Por favor confirmá la hora.
            </div>
          )}

          {/* Event type */}
          <div className="space-y-1.5">
            <Label className="text-xs font-medium">Tipo de evento</Label>
            <Select value={eventType} onValueChange={handleEventTypeChange}>
              <SelectTrigger className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EVENT_TYPES.map(t => (
                  <SelectItem key={t.value} value={t.value}>
                    <span className="flex items-center gap-2">
                      <span>{t.icon}</span>
                      <span>{t.label}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Title */}
          <div className="space-y-1.5">
            <Label className="text-xs font-medium">Título *</Label>
            <Input
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="Título del evento"
              className="h-9"
            />
          </div>

          {/* Date + Time row */}
          <div className={`grid gap-3 ${expanded ? "grid-cols-3" : "grid-cols-1"}`}>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Fecha</Label>
              <Input
                type="date"
                value={date}
                onChange={e => setDate(e.target.value)}
                className="h-9"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Hora inicio</Label>
              <Input
                type="time"
                value={startTime}
                onChange={e => {
                  const ns = e.target.value;
                  setStartTime(ns);
                  // Always keep end ≥ start + 30 min
                  if (!timeAfter(endTime, ns)) {
                    setEndTime(addMinutes(ns, 30));
                  }
                }}
                className="h-9"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Hora fin</Label>
              <Input
                type="time"
                value={endTime}
                onChange={e => {
                  const ne = e.target.value;
                  setEndTime(ne);
                }}
                className={`h-9 ${!timeAfter(endTime, startTime) ? "border-destructive focus-visible:ring-destructive" : ""}`}
              />
              {!timeAfter(endTime, startTime) && (
                <p className="text-[11px] text-destructive">La hora de fin debe ser posterior al inicio</p>
              )}
            </div>
          </div>

          {/* Availability section — auto-checked via debounced effect */}
          {calConnected && (
            <div className="space-y-1.5">
              {availState === "loading" && (
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>Verificando disponibilidad…</span>
                </div>
              )}
              {availState === "available" && (
                <div className="flex items-center gap-2 text-xs text-emerald-600 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  Horario disponible
                </div>
              )}
              {availState === "conflict" && (
                <>
                  {conflicts.map((c, i) => (
                    <div key={i} className="flex items-center gap-2 text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <span className="font-semibold">Conflicto</span>
                        {c.summary && (
                          <span className="ml-1 text-amber-700 truncate">— {c.summary}</span>
                        )}
                      </div>
                      <span className="shrink-0 text-[11px] text-amber-600/80 font-mono">
                        {argTime(c.start)}–{argTime(c.end)}
                        {c.durationMin > 0 && ` (${c.durationMin}min)`}
                      </span>
                    </div>
                  ))}
                  {suggestions.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-[11px] text-muted-foreground font-medium px-0.5">
                        Brechas disponibles:
                      </p>
                      {suggestions.map((s, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => { setStartTime(s.start); setEndTime(s.end); }}
                          className="w-full text-left text-xs px-2.5 py-1.5 rounded-lg border border-primary/30 bg-primary/5 hover:bg-primary/10 transition-colors flex items-center justify-between"
                        >
                          <span className="font-medium text-primary font-mono">{s.start} – {s.end}</span>
                          <span className="text-primary/70 text-[11px]">Usar →</span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Calendar not connected notice */}
          {calConnected === false && (
            <div className="flex items-start gap-2 text-xs text-muted-foreground bg-muted/30 rounded-lg px-3 py-2 border border-border">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>Google Calendar no está conectado. Se creará la tarea en el CRM sin sincronización automática.</span>
            </div>
          )}

          {/* Description */}
          <div className="space-y-1.5">
            <Label className="text-xs font-medium">Descripción / Contexto</Label>
            <Textarea
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Detalles del evento, contexto de la conversación…"
              rows={expanded ? 4 : 2}
              className="resize-none text-sm"
            />
          </div>
        </div>

        <DialogFooter className="gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={() => void handleSave()} disabled={saving} className="gap-1.5">
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            {calConnected ? "Agendar" : "Guardar tarea"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
