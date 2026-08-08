/**
 * ProgramadasTab — Fase 4
 *
 * Manages campaigns that are scheduled for future delivery.
 * Shows live countdowns, schedule dialog, send-now modal,
 * recipient manager, progress panel, and event history.
 */

import { useEffect, useRef, useState, useCallback } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  CalendarClock, SendHorizonal, Play, Pause, X, CheckCircle,
  Loader2, Trash2, Clock, Users, FileText, ImageIcon, Film,
  AlertCircle, History, ChevronDown, ChevronUp, Plus, Search,
  Edit2, Ban,
} from "lucide-react";
import { format, formatDistanceToNow } from "date-fns";
import { es } from "date-fns/locale";
import { CampaignProgress } from "./CampaignProgress";

import { apiFetch } from "@/lib/api";
// ─── Types ─────────────────────────────────────────────────────────────────────

interface Campaign {
  id: number; name: string; description: string | null;
  status: string; templateId: number | null; segmentId: number | null;
  templateSnapshot: {
    name: string; bodyText: string;
    attachmentIds: number[]; version: number; capturedAt: string;
  } | null;
  scheduledAt: string | null; scheduledTimezone: string | null; sentAt: string | null;
  sentCount: number | null; failedCount: number | null; recipientCount: number | null;
  color: string | null; objective: string | null;
  createdAt: string; updatedAt: string;
}

interface Segment { id: number; name: string; }

interface Recipient {
  id: number; clientId: number | null; clientName: string;
  phoneNumber: string; status: string; createdAt: string;
}

interface CampaignEventRow {
  id: number; eventType: string; description: string | null;
  actor: string | null; createdAt: string;
}

interface ClientSearch { id: number; name: string; phone: string | null; company: string | null; }

// ─── Common timezones ──────────────────────────────────────────────────────────

const TIMEZONES = [
  { value: "America/Argentina/Buenos_Aires", label: "Buenos Aires (ART)" },
  { value: "America/Bogota",                 label: "Bogotá (COT)" },
  { value: "America/Santiago",               label: "Santiago (CLT)" },
  { value: "America/Lima",                   label: "Lima (PET)" },
  { value: "America/Mexico_City",            label: "Ciudad de México (CST)" },
  { value: "America/Sao_Paulo",              label: "São Paulo (BRT)" },
  { value: "America/Caracas",               label: "Caracas (VET)" },
  { value: "America/New_York",              label: "Nueva York (ET)" },
  { value: "Europe/Madrid",                 label: "Madrid (CET)" },
  { value: "UTC",                           label: "UTC" },
];

// ─── Event type labels ─────────────────────────────────────────────────────────

const EVENT_LABELS: Record<string, { label: string; icon: any; color: string }> = {
  created:           { label: "Creada",              icon: Plus,          color: "text-slate-500" },
  scheduled:         { label: "Programada",           icon: CalendarClock, color: "text-emerald-600" },
  schedule_changed:  { label: "Horario modificado",   icon: Edit2,         color: "text-amber-600" },
  schedule_cancelled:{ label: "Programación cancelada",icon: Ban,          color: "text-red-500" },
  send_started:      { label: "Envío iniciado",       icon: Play,          color: "text-violet-600" },
  paused:            { label: "Pausado",              icon: Pause,         color: "text-amber-600" },
  resumed:           { label: "Reanudado",            icon: Play,          color: "text-emerald-600" },
  cancelled:         { label: "Cancelado",            icon: X,             color: "text-red-500" },
  finished:          { label: "Finalizado",           icon: CheckCircle,   color: "text-emerald-600" },
  forced:            { label: "Enviado manualmente",  icon: SendHorizonal, color: "text-violet-600" },
  error:             { label: "Error",                icon: AlertCircle,   color: "text-red-500" },
};

// ─── Countdown hook ────────────────────────────────────────────────────────────

function useCountdown(scheduledAt: string | null) {
  const [diff, setDiff] = useState<number | null>(null);

  useEffect(() => {
    if (!scheduledAt) { setDiff(null); return; }
    const update = () => setDiff(new Date(scheduledAt).getTime() - Date.now());
    update();
    const t = setInterval(update, 1000);
    return () => clearInterval(t);
  }, [scheduledAt]);

  if (diff === null) return null;
  if (diff <= 0) return { days: 0, hours: 0, minutes: 0, seconds: 0, ms: diff };

  const seconds = Math.floor(diff / 1000) % 60;
  const minutes = Math.floor(diff / 60_000) % 60;
  const hours   = Math.floor(diff / 3_600_000) % 24;
  const days    = Math.floor(diff / 86_400_000);
  return { days, hours, minutes, seconds, ms: diff };
}

// ─── Countdown display ─────────────────────────────────────────────────────────

function Countdown({ scheduledAt }: { scheduledAt: string }) {
  const cd = useCountdown(scheduledAt);
  if (!cd) return null;

  if (cd.ms <= 0) return (
    <span className="text-xs font-mono text-red-600 font-semibold">Iniciando...</span>
  );

  const colorClass =
    cd.ms < 10 * 60 * 1000 ? "text-red-600" :
    cd.ms < 60 * 60 * 1000 ? "text-amber-600" :
    "text-emerald-700";

  const parts = cd.days > 0
    ? `${cd.days}d ${cd.hours}h ${cd.minutes}m`
    : cd.hours > 0
    ? `${cd.hours}h ${cd.minutes}m ${cd.seconds}s`
    : `${cd.minutes}m ${cd.seconds}s`;

  return (
    <span className={`text-xs font-mono font-semibold ${colorClass}`}>
      <Clock className="w-3 h-3 inline mr-0.5 -mt-0.5" />
      {parts}
    </span>
  );
}

// ─── Status badge for Programadas tab ─────────────────────────────────────────

function ScheduledBadge({ campaign }: { campaign: Campaign }) {
  if (campaign.status === "sending") {
    return (
      <Badge variant="outline" className="border-blue-300 text-blue-700 bg-blue-50 text-[10px] h-5 px-1.5 gap-1">
        <SendHorizonal className="w-2.5 h-2.5" /> Enviándose
      </Badge>
    );
  }
  if (campaign.status === "paused") {
    return (
      <Badge variant="outline" className="border-amber-300 text-amber-700 bg-amber-50 text-[10px] h-5 px-1.5 gap-1">
        <Pause className="w-2.5 h-2.5" /> En pausa
      </Badge>
    );
  }
  if (campaign.status === "finished" || campaign.status === "with_errors") {
    return (
      <Badge variant="outline" className="border-emerald-300 text-emerald-700 bg-emerald-50 text-[10px] h-5 px-1.5 gap-1">
        <CheckCircle className="w-2.5 h-2.5" /> Finalizada
      </Badge>
    );
  }
  if (campaign.status === "cancelled") {
    return (
      <Badge variant="outline" className="border-red-300 text-red-600 bg-red-50 text-[10px] h-5 px-1.5 gap-1">
        <X className="w-2.5 h-2.5" /> Cancelada
      </Badge>
    );
  }
  // scheduled — check countdown for color
  const ms = campaign.scheduledAt ? new Date(campaign.scheduledAt).getTime() - Date.now() : Infinity;
  const isImminent = ms < 60 * 60 * 1000;
  return (
    <Badge
      variant="outline"
      className={`text-[10px] h-5 px-1.5 gap-1 ${isImminent
        ? "border-amber-300 text-amber-700 bg-amber-50"
        : "border-emerald-300 text-emerald-700 bg-emerald-50"}`}
    >
      <CalendarClock className="w-2.5 h-2.5" />
      {isImminent ? "En espera" : "Programada"}
    </Badge>
  );
}

// ─── Asset counts helper ───────────────────────────────────────────────────────

function SnapMeta({ snap }: { snap: NonNullable<Campaign["templateSnapshot"]> }) {
  // We don't have asset types on the frontend easily, just count attachments
  const count = snap.attachmentIds.length;
  return (
    <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
      {snap.bodyText && (
        <span className="flex items-center gap-0.5">
          <FileText className="w-3 h-3" /> Texto
        </span>
      )}
      {count > 0 && (
        <span className="flex items-center gap-0.5">
          <ImageIcon className="w-3 h-3" /> {count} archivo{count !== 1 ? "s" : ""}
        </span>
      )}
    </div>
  );
}

// ─── Schedule Dialog ───────────────────────────────────────────────────────────

interface ScheduleDialogProps {
  campaign: Campaign | null;
  onClose: () => void;
  onScheduled: () => void;
}

function ScheduleDialog({ campaign, onClose, onScheduled }: ScheduleDialogProps) {
  const [date, setDate] = useState("");
  const [time, setTime] = useState("10:00");
  const [tz, setTz] = useState("America/Argentina/Buenos_Aires");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Pre-fill when editing existing schedule — convert UTC scheduledAt to the stored timezone
  useEffect(() => {
    if (!campaign) return;
    if (!campaign.scheduledAt) {
      // Default to tomorrow at 10:00
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      setDate(tomorrow.toISOString().slice(0, 10));
      setTime("10:00");
      setTz("America/Argentina/Buenos_Aires");
    } else {
      // Restore the saved timezone so round-tripping is stable
      const savedTz = campaign.scheduledTimezone ?? "America/Argentina/Buenos_Aires";
      setTz(savedTz);

      // Convert UTC scheduledAt → local date+time in that timezone using Intl
      const utcDate = new Date(campaign.scheduledAt);
      const dateFormatter = new Intl.DateTimeFormat("en-CA", {
        timeZone: savedTz,
        year: "numeric", month: "2-digit", day: "2-digit",
      });
      const timeFormatter = new Intl.DateTimeFormat("en-US", {
        timeZone: savedTz,
        hour: "2-digit", minute: "2-digit", hour12: false,
      });
      const localDate = dateFormatter.format(utcDate); // "YYYY-MM-DD"
      const localTime = timeFormatter.format(utcDate).replace(/^24:/, "00:"); // "HH:mm"
      setDate(localDate);
      setTime(localTime);
    }
    setError(null);
  }, [campaign]);

  const handleSchedule = async () => {
    if (!campaign || !date || !time) return;
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/marketing/campaigns/${campaign.id}/schedule`, {
        method: "POST",
        body: JSON.stringify({ scheduledDate: date, scheduledTime: time, timezone: tz }),
      });
      onScheduled();
      onClose();
    } catch (e: any) {
      setError(e?.message ?? "Error al programar");
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async () => {
    if (!campaign) return;
    if (!confirm("¿Cancelar la programación de esta campaña?")) return;
    setSaving(true);
    try {
      await apiFetch(`/marketing/campaigns/${campaign.id}/schedule`, { method: "DELETE" });
      onScheduled();
      onClose();
    } catch (e: any) {
      setError(e?.message ?? "Error al cancelar");
    } finally {
      setSaving(false);
    }
  };

  const isEditing = campaign?.status === "scheduled";

  return (
    <Dialog open={!!campaign} onOpenChange={() => !saving && onClose()}>
      <DialogContent className="max-w-sm w-full flex flex-col max-h-[90dvh]">
        <DialogHeader className="flex-shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-emerald-600" />
            {isEditing ? "Editar programación" : "Programar envío"}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4 overflow-y-auto flex-1">
          {campaign && (
            <p className="text-sm text-muted-foreground">
              Campaña: <strong>{campaign.name}</strong>
            </p>
          )}
          <div className="space-y-1.5">
            <Label>Fecha</Label>
            <Input
              type="date"
              value={date}
              onChange={e => setDate(e.target.value)}
              min={new Date().toISOString().slice(0, 10)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Hora</Label>
            <Input
              type="time"
              value={time}
              onChange={e => setTime(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Zona horaria</Label>
            <Select value={tz} onValueChange={setTz}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {TIMEZONES.map(t => (
                  <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {error && (
            <div className="flex items-center gap-2 text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5">
              <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
              {error}
            </div>
          )}
        </div>
        {/* Footer: Cancel (left) / Cerrar+Guardar (right). justify-between prevents
            overflow on narrow dialogs; buttons wrap to their own rows on xs screens. */}
        <div className="flex-shrink-0 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between pt-2 border-t">
          {isEditing ? (
            <Button
              variant="outline"
              size="sm"
              className="text-red-600 border-red-200 hover:bg-red-50 w-full sm:w-auto"
              onClick={handleCancel}
              disabled={saving}
            >
              Cancelar programación
            </Button>
          ) : <span />}
          <div className="flex gap-2 justify-end">
            <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>Cerrar</Button>
            <Button
              size="sm"
              className="bg-emerald-600 hover:bg-emerald-700"
              onClick={handleSchedule}
              disabled={saving || !date || !time}
            >
              {saving && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
              {isEditing ? "Guardar cambios" : "Programar envío"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── "Add campaign to schedule" dialog ────────────────────────────────────────

interface AddScheduleDialogProps {
  open: boolean;
  campaigns: Campaign[]; // all unscheduled campaigns
  onClose: () => void;
  onScheduled: () => void;
}

function AddScheduleDialog({ open, campaigns, onClose, onScheduled }: AddScheduleDialogProps) {
  const [selectedId, setSelectedId] = useState<string>("");
  const [date, setDate] = useState(() => {
    const d = new Date(); d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  });
  const [time, setTime] = useState("10:00");
  const [tz, setTz] = useState("America/Argentina/Buenos_Aires");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const schedulable = campaigns.filter(c =>
    ["draft", "configuring", "ready", "paused", "finished"].includes(c.status) &&
    c.status !== "scheduled"
  );

  useEffect(() => {
    if (!open) { setSelectedId(""); setError(null); }
  }, [open]);

  const handleSchedule = async () => {
    if (!selectedId || !date || !time) return;
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/marketing/campaigns/${selectedId}/schedule`, {
        method: "POST",
        body: JSON.stringify({ scheduledDate: date, scheduledTime: time, timezone: tz }),
      });
      onScheduled();
      onClose();
    } catch (e: any) {
      setError(e?.message ?? "Error al programar");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={() => !saving && onClose()}>
      <DialogContent className="max-w-sm w-full flex flex-col max-h-[90dvh]">
        <DialogHeader className="flex-shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-emerald-600" /> Nueva programación
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4 overflow-y-auto flex-1">
          <div className="space-y-1.5">
            <Label>Campaña</Label>
            <Select value={selectedId} onValueChange={setSelectedId}>
              <SelectTrigger><SelectValue placeholder="Seleccioná una campaña" /></SelectTrigger>
              <SelectContent>
                {schedulable.map(c => (
                  <SelectItem key={c.id} value={c.id.toString()}>
                    {c.name}
                    <span className="text-muted-foreground text-xs ml-1">({c.status})</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {schedulable.length === 0 && (
              <p className="text-xs text-muted-foreground">
                No hay campañas disponibles para programar. Creá una desde el tab Campañas.
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label>Fecha</Label>
            <Input type="date" value={date}
              onChange={e => setDate(e.target.value)}
              min={new Date().toISOString().slice(0, 10)} />
          </div>
          <div className="space-y-1.5">
            <Label>Hora</Label>
            <Input type="time" value={time} onChange={e => setTime(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Zona horaria</Label>
            <Select value={tz} onValueChange={setTz}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {TIMEZONES.map(t => (
                  <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {error && (
            <div className="flex items-center gap-2 text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5">
              <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
              {error}
            </div>
          )}
        </div>
        <DialogFooter className="flex-shrink-0">
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button
            className="bg-emerald-600 hover:bg-emerald-700"
            onClick={handleSchedule}
            disabled={saving || !selectedId || !date || !time}
          >
            {saving && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
            Programar envío
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Send-now confirmation modal ───────────────────────────────────────────────

interface SendNowDialogProps {
  campaign: Campaign | null;
  onClose: () => void;
  onSent: () => void;
}

function SendNowDialog({ campaign, onClose, onSent }: SendNowDialogProps) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (!campaign) setError(null); }, [campaign]);

  const handleSend = async () => {
    if (!campaign) return;
    setSending(true);
    setError(null);
    try {
      // Expand recipients first, then validate, then send
      await apiFetch(`/marketing/campaigns/${campaign.id}/expand`, { method: "POST" });
      const v = await apiFetch(`/marketing/campaigns/${campaign.id}/validate`);
      const errors = (v.issues ?? []).filter((i: any) => i.severity === "error");
      if (errors.length > 0) {
        setError(errors.map((i: any) => i.message).join(". "));
        setSending(false);
        return;
      }
      await apiFetch(`/marketing/campaigns/${campaign.id}/send`, { method: "POST" });
      onSent();
      onClose();
    } catch (e: any) {
      setError(e?.message ?? "Error al iniciar el envío");
      setSending(false);
    }
  };

  return (
    <Dialog open={!!campaign} onOpenChange={() => !sending && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <SendHorizonal className="w-4 h-4 text-violet-600" /> Enviar ahora
          </DialogTitle>
        </DialogHeader>
        {campaign && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              ¿Enviás <strong>{campaign.name}</strong> ahora sin esperar el horario programado?
            </p>
            {campaign.scheduledAt && (
              <div className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
                <span className="font-medium">Horario programado: </span>
                {format(new Date(campaign.scheduledAt), "d MMM yyyy 'a las' HH:mm", { locale: es })}
              </div>
            )}
            {error && (
              <div className="flex items-start gap-2 text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5">
                <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                {error}
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={sending}>Cancelar</Button>
          <Button
            className="bg-violet-600 hover:bg-violet-700"
            onClick={handleSend}
            disabled={sending}
          >
            {sending
              ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Iniciando...</>
              : <><SendHorizonal className="w-3.5 h-3.5 mr-1.5" /> Enviar ahora</>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Event History Modal ───────────────────────────────────────────────────────

function EventHistoryModal({ campaign, onClose }: { campaign: Campaign | null; onClose: () => void }) {
  const [events, setEvents] = useState<CampaignEventRow[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!campaign) { setEvents([]); return; }
    setLoading(true);
    apiFetch(`/marketing/campaigns/${campaign.id}/events`)
      .then(setEvents)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [campaign?.id]);

  return (
    <Dialog open={!!campaign} onOpenChange={() => onClose()}>
      <DialogContent className="max-w-md max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="w-4 h-4 text-muted-foreground" /> Historial — {campaign?.name}
          </DialogTitle>
        </DialogHeader>
        {loading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
          </div>
        ) : events.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4 text-center">Sin eventos registrados.</p>
        ) : (
          <div className="relative">
            {/* vertical line */}
            <div className="absolute left-3.5 top-0 bottom-0 w-px bg-border" />
            <div className="space-y-4 pl-8">
              {events.map(e => {
                const meta = EVENT_LABELS[e.eventType] ?? EVENT_LABELS.created;
                const Icon = meta.icon;
                return (
                  <div key={e.id} className="relative">
                    <div className={`absolute -left-[26px] flex items-center justify-center w-6 h-6 rounded-full border bg-background ${meta.color}`}>
                      <Icon className="w-3 h-3" />
                    </div>
                    <div>
                      <div className="flex items-baseline gap-2 flex-wrap">
                        <span className={`text-sm font-medium ${meta.color}`}>{meta.label}</span>
                        <span className="text-[10px] text-muted-foreground">
                          {format(new Date(e.createdAt), "d MMM yyyy HH:mm", { locale: es })}
                        </span>
                        {e.actor && e.actor !== "scheduler" && (
                          <span className="text-[10px] text-muted-foreground">· {e.actor}</span>
                        )}
                      </div>
                      {e.description && (
                        <p className="text-xs text-muted-foreground mt-0.5">{e.description}</p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cerrar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Recipient Manager ─────────────────────────────────────────────────────────

function RecipientManager({ campaign, onChanged }: { campaign: Campaign; onChanged: () => void }) {
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<ClientSearch[]>([]);
  const [searching, setSearching] = useState(false);
  const [removingId, setRemovingId] = useState<number | null>(null);
  const [addingId, setAddingId] = useState<number | null>(null);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadRecipients = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch(`/marketing/campaigns/${campaign.id}/recipients`);
      setRecipients(data);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }, [campaign.id]);

  useEffect(() => { loadRecipients(); }, [loadRecipients]);

  // Debounced client search
  useEffect(() => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    if (!searchQuery.trim()) { setSearchResults([]); return; }
    searchTimerRef.current = setTimeout(async () => {
      setSearching(true);
      try {
        const data = await apiFetch(`/clients?search=${encodeURIComponent(searchQuery)}&limit=8`);
        setSearchResults(Array.isArray(data) ? data : (data?.clients ?? []));
      } catch { setSearchResults([]); }
      finally { setSearching(false); }
    }, 400);
  }, [searchQuery]);

  const handleRemove = async (recipientId: number) => {
    setRemovingId(recipientId);
    try {
      await apiFetch(`/marketing/campaigns/${campaign.id}/recipients/${recipientId}`, { method: "DELETE" });
      setRecipients(r => r.filter(x => x.id !== recipientId));
      onChanged();
    } catch (e: any) {
      alert("Error: " + (e?.message ?? "desconocido"));
    } finally { setRemovingId(null); }
  };

  const handleAdd = async (client: ClientSearch) => {
    if (!client.phone) { alert("Este cliente no tiene teléfono."); return; }
    setAddingId(client.id);
    try {
      const r = await apiFetch(`/marketing/campaigns/${campaign.id}/recipients/single`, {
        method: "POST",
        body: JSON.stringify({ clientId: client.id }),
      });
      setRecipients(prev => [r, ...prev]);
      setSearchQuery("");
      setSearchResults([]);
      onChanged();
    } catch (e: any) {
      alert("Error: " + (e?.message ?? "desconocido"));
    } finally { setAddingId(null); }
  };

  const canEdit = !["sending", "finished", "cancelled", "with_errors"].includes(campaign.status);
  const pending = recipients.filter(r => r.status === "pending");
  const sent = recipients.filter(r => r.status === "sent");
  const excluded = recipients.filter(r => r.status === "excluded");

  return (
    <div className="border rounded-xl p-4 bg-muted/20 space-y-4">
      {/* Stats row */}
      <div className="flex items-center gap-3 text-xs">
        <span className="flex items-center gap-1 text-emerald-700 font-medium">
          <Users className="w-3.5 h-3.5" /> {pending.length} pendientes
        </span>
        {sent.length > 0 && (
          <span className="text-emerald-600 font-medium">{sent.length} enviados</span>
        )}
        {excluded.length > 0 && (
          <span className="text-muted-foreground">{excluded.length} excluidos</span>
        )}
      </div>

      {/* Search to add */}
      {canEdit && (
        <div className="relative">
          <Search className="absolute left-2.5 top-2 w-3.5 h-3.5 text-muted-foreground" />
          <Input
            className="pl-7 h-8 text-xs"
            placeholder="Buscar cliente para agregar..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
          />
          {(searchResults.length > 0 || searching) && (
            <div className="absolute top-9 left-0 right-0 z-10 bg-background border rounded-lg shadow-lg max-h-44 overflow-y-auto">
              {searching && (
                <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground">
                  <Loader2 className="w-3 h-3 animate-spin" /> Buscando...
                </div>
              )}
              {searchResults.map(c => (
                <button
                  key={c.id}
                  className="w-full text-left px-3 py-2 hover:bg-muted/60 transition-colors flex items-center gap-2"
                  onClick={() => handleAdd(c)}
                  disabled={addingId === c.id}
                >
                  {addingId === c.id
                    ? <Loader2 className="w-3 h-3 animate-spin" />
                    : <Plus className="w-3 h-3 text-muted-foreground" />}
                  <div>
                    <p className="text-xs font-medium">{c.name}</p>
                    {c.company && <p className="text-[10px] text-muted-foreground">{c.company}</p>}
                  </div>
                  <span className="ml-auto text-[10px] text-muted-foreground">{c.phone ?? "Sin tel."}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Recipient list */}
      {loading ? (
        <div className="flex items-center gap-2 text-muted-foreground text-xs py-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Cargando destinatarios...
        </div>
      ) : recipients.length === 0 ? (
        <p className="text-xs text-muted-foreground">Sin destinatarios. Expandí el segmento desde Campañas.</p>
      ) : (
        <div className="space-y-1 max-h-64 overflow-y-auto">
          {/* Header */}
          <div className="grid grid-cols-[1fr_1fr_auto] gap-2 text-[10px] font-medium text-muted-foreground px-1 pb-1 border-b">
            <span>Nombre</span>
            <span>Teléfono</span>
            <span></span>
          </div>
          {recipients.slice(0, 100).map(r => (
            <div
              key={r.id}
              className={`grid grid-cols-[1fr_1fr_auto] gap-2 items-center py-1 px-1 rounded text-xs ${
                r.status === "sent" ? "opacity-50" : ""
              }`}
            >
              <span className="truncate font-medium">{r.clientName}</span>
              <span className="truncate text-muted-foreground">{r.phoneNumber}</span>
              {canEdit && r.status === "pending" ? (
                <button
                  className="text-muted-foreground hover:text-red-500 transition-colors"
                  onClick={() => handleRemove(r.id)}
                  disabled={removingId === r.id}
                >
                  {removingId === r.id
                    ? <Loader2 className="w-3 h-3 animate-spin" />
                    : <Trash2 className="w-3 h-3" />}
                </button>
              ) : (
                <span className={`text-[10px] ${r.status === "sent" ? "text-emerald-600" : "text-muted-foreground"}`}>
                  {r.status === "sent" ? "✓" : r.status}
                </span>
              )}
            </div>
          ))}
          {recipients.length > 100 && (
            <p className="text-[10px] text-muted-foreground text-center pt-1">
              +{recipients.length - 100} más destinatarios
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Campaign card for Programadas tab ────────────────────────────────────────

interface CampaignCardProps {
  campaign: Campaign;
  segments: Segment[];
  onRefresh: () => void;
  onSchedule: (c: Campaign) => void;
  onSendNow: (c: Campaign) => void;
  onHistory: (c: Campaign) => void;
}

function ScheduledCampaignCard({
  campaign, segments, onRefresh, onSchedule, onSendNow, onHistory,
}: CampaignCardProps) {
  const [showRecipients, setShowRecipients] = useState(false);
  const [liveProgress, setLiveProgress] = useState(
    campaign.status === "sending" || campaign.status === "paused"
  );
  const snap = campaign.templateSnapshot;
  const segment = segments.find(s => s.id === campaign.segmentId);
  const isActive = campaign.status === "sending" || campaign.status === "paused";
  const isScheduled = campaign.status === "scheduled";
  const isDone = campaign.status === "finished" || campaign.status === "cancelled" || campaign.status === "with_errors";

  return (
    <Card className="hover:shadow-sm transition-shadow">
      <CardContent className="p-4 space-y-3">
        {/* Header row */}
        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <span className="font-semibold text-sm truncate">{campaign.name}</span>
              <ScheduledBadge campaign={campaign} />
              {snap && (
                <Badge variant="outline" className="text-[10px] h-5 px-1.5 text-muted-foreground">
                  Plantilla v{snap.version}
                </Badge>
              )}
            </div>

            {/* Meta: countdown + date + segment + file counts */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-muted-foreground">
              {isScheduled && campaign.scheduledAt && (
                <>
                  <span>{format(new Date(campaign.scheduledAt), "d MMM yyyy HH:mm", { locale: es })}</span>
                  <Countdown scheduledAt={campaign.scheduledAt} />
                </>
              )}
              {isDone && campaign.scheduledAt && (
                <span>
                  Programada para {format(new Date(campaign.scheduledAt), "d MMM yyyy HH:mm", { locale: es })}
                </span>
              )}
              {campaign.recipientCount != null && (
                <span className="flex items-center gap-0.5">
                  <Users className="w-3 h-3" /> {campaign.recipientCount} destinatarios
                </span>
              )}
              {segment && (
                <span className="text-blue-600">Segmento: {segment.name}</span>
              )}
              {snap && <SnapMeta snap={snap} />}
            </div>
            {campaign.description && (
              <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{campaign.description}</p>
            )}
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-1.5 flex-shrink-0 flex-wrap justify-end">
            {/* Scheduled campaigns: send now */}
            {isScheduled && (
              <Button
                size="sm" variant="outline"
                className="h-7 px-2.5 text-xs gap-1.5 bg-violet-600 hover:bg-violet-700 text-white border-violet-600"
                onClick={() => onSendNow(campaign)}
              >
                <SendHorizonal className="w-3 h-3" /> Enviar ahora
              </Button>
            )}
            {/* Edit schedule */}
            {isScheduled && (
              <Button
                size="sm" variant="outline"
                className="h-7 px-2 text-xs gap-1"
                onClick={() => onSchedule(campaign)}
              >
                <Edit2 className="w-3 h-3" /> Editar
              </Button>
            )}
            {/* Show progress panel for active campaigns */}
            {isActive && !liveProgress && (
              <Button
                size="sm" variant="outline"
                className="h-7 px-2 text-xs"
                onClick={() => setLiveProgress(true)}
              >
                Ver progreso
              </Button>
            )}
            {/* Recipient manager toggle */}
            {!isActive && (
              <Button
                size="sm" variant="ghost"
                className="h-7 px-2 text-xs gap-1"
                onClick={() => setShowRecipients(v => !v)}
              >
                <Users className="w-3 h-3" />
                {showRecipients ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </Button>
            )}
            {/* Event history */}
            <Button
              size="sm" variant="ghost"
              className="h-7 px-2 text-xs"
              onClick={() => onHistory(campaign)}
            >
              <History className="w-3 h-3" />
            </Button>
          </div>
        </div>

        {/* Stats row for done campaigns */}
        {isDone && (campaign.sentCount != null || campaign.failedCount != null) && (
          <div className="flex gap-3 text-xs">
            {campaign.sentCount != null && campaign.sentCount > 0 && (
              <span className="text-emerald-600 font-medium">{campaign.sentCount} enviados</span>
            )}
            {campaign.failedCount != null && campaign.failedCount > 0 && (
              <span className="text-red-500 font-medium">{campaign.failedCount} fallidos</span>
            )}
          </div>
        )}

        {/* Live progress panel */}
        {liveProgress && (
          <CampaignProgress
            campaignId={campaign.id}
            onDone={() => {
              setLiveProgress(false);
              onRefresh();
            }}
          />
        )}

        {/* Recipient manager */}
        {showRecipients && (
          <RecipientManager campaign={campaign} onChanged={onRefresh} />
        )}
      </CardContent>
    </Card>
  );
}

// ─── Main ProgramadasTab ───────────────────────────────────────────────────────

interface ProgramadasTabProps {
  allCampaigns: Campaign[];
  segments: Segment[];
  onRefresh: () => void;
}

export function ProgramadasTab({ allCampaigns, segments, onRefresh }: ProgramadasTabProps) {
  const [scheduleTarget, setScheduleTarget] = useState<Campaign | null>(null);
  const [sendNowTarget, setSendNowTarget] = useState<Campaign | null>(null);
  const [historyTarget, setHistoryTarget] = useState<Campaign | null>(null);
  const [showAddDialog, setShowAddDialog] = useState(false);

  // Programadas tab: campaigns that have scheduledAt OR are currently sending/paused due to a schedule
  const scheduled = allCampaigns.filter(c =>
    c.scheduledAt !== null ||
    c.status === "scheduled"
  ).sort((a, b) => {
    // Sort: active first, then by scheduledAt ascending
    const aPrio = a.status === "sending" ? 0 : a.status === "paused" ? 1 : a.status === "scheduled" ? 2 : 3;
    const bPrio = b.status === "sending" ? 0 : b.status === "paused" ? 1 : b.status === "scheduled" ? 2 : 3;
    if (aPrio !== bPrio) return aPrio - bPrio;
    const aDate = a.scheduledAt ? new Date(a.scheduledAt).getTime() : 0;
    const bDate = b.scheduledAt ? new Date(b.scheduledAt).getTime() : 0;
    return aDate - bDate;
  });

  const handleScheduled = () => {
    onRefresh();
  };

  return (
    <div className="space-y-4">
      {/* Tab header */}
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-muted-foreground">
            {scheduled.length === 0
              ? "No hay campañas programadas."
              : `${scheduled.filter(c => c.status === "scheduled").length} programada${scheduled.filter(c => c.status === "scheduled").length !== 1 ? "s" : ""} · ${scheduled.filter(c => c.status === "sending" || c.status === "paused").length} activa${scheduled.filter(c => c.status === "sending" || c.status === "paused").length !== 1 ? "s" : ""}`}
          </p>
        </div>
        <Button
          className="gap-2 bg-emerald-600 hover:bg-emerald-700"
          onClick={() => setShowAddDialog(true)}
        >
          <CalendarClock className="w-4 h-4" /> Nueva programación
        </Button>
      </div>

      {/* Campaign list */}
      {scheduled.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground border-2 border-dashed rounded-xl">
          <CalendarClock className="w-10 h-10 mx-auto mb-3 opacity-30" />
          <p className="font-medium">No hay campañas programadas</p>
          <p className="text-sm mt-1">
            Hacé clic en "Nueva programación" para programar una campaña existente.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {scheduled.map(c => (
            <ScheduledCampaignCard
              key={c.id}
              campaign={c}
              segments={segments}
              onRefresh={onRefresh}
              onSchedule={setScheduleTarget}
              onSendNow={setSendNowTarget}
              onHistory={setHistoryTarget}
            />
          ))}
        </div>
      )}

      {/* Dialogs */}
      <ScheduleDialog
        campaign={scheduleTarget}
        onClose={() => setScheduleTarget(null)}
        onScheduled={handleScheduled}
      />
      <SendNowDialog
        campaign={sendNowTarget}
        onClose={() => setSendNowTarget(null)}
        onSent={() => { onRefresh(); setSendNowTarget(null); }}
      />
      <EventHistoryModal
        campaign={historyTarget}
        onClose={() => setHistoryTarget(null)}
      />
      <AddScheduleDialog
        open={showAddDialog}
        campaigns={allCampaigns}
        onClose={() => setShowAddDialog(false)}
        onScheduled={handleScheduled}
      />
    </div>
  );
}
