import { useState, useEffect, useRef, useCallback } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import listPlugin from "@fullcalendar/list";
import interactionPlugin from "@fullcalendar/interaction";
import esLocale from "@fullcalendar/core/locales/es";
import type { EventInput, EventClickArg, EventApi, EventDropArg } from "@fullcalendar/core";
import type { DateClickArg, EventResizeDoneArg } from "@fullcalendar/interaction";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  CalendarDays, Plus, Search, X, Loader2, ExternalLink, RefreshCw,
  MapPin, AlignLeft, Users, Bell, Trash2, Copy, Pencil, AlertCircle, Settings,
  List, Clock, CheckCircle2, User, Sparkles, ChevronDown, ChevronUp,
} from "lucide-react";
import { CalendarEventModal } from "@/components/CalendarEventModal";

import { API_BASE, authHeaders } from "@/lib/api";

// ── Google Calendar color palette (colorId 1–11) ───────────────────────────
const GC_COLORS: Record<string, { hex: string; label: string }> = {
  "1": { hex: "#7986CB", label: "Lavanda" },
  "2": { hex: "#33B679", label: "Salvia" },
  "3": { hex: "#8E24AA", label: "Uva" },
  "4": { hex: "#E67C73", label: "Flamingo" },
  "5": { hex: "#F6BF26", label: "Banana" },
  "6": { hex: "#F4511E", label: "Mandarina" },
  "7": { hex: "#039BE5", label: "Pavo real" },
  "8": { hex: "#616161", label: "Grafito" },
  "9": { hex: "#3F51B5", label: "Arándano" },
  "10": { hex: "#0B8043", label: "Albahaca" },
  "11": { hex: "#D50000", label: "Tomate" },
};
const DEFAULT_EVENT_COLOR = "#3F51B5";

// ── Types ─────────────────────────────────────────────────────────────────────
interface GEvent {
  id: string;
  summary?: string;
  description?: string;
  location?: string;
  colorId?: string;
  start: { dateTime?: string; date?: string };
  end: { dateTime?: string; date?: string };
  attendees?: { email: string; displayName?: string }[];
  reminders?: { useDefault: boolean; overrides?: { method: string; minutes: number }[] };
}

interface FormData {
  title: string;
  description: string;
  location: string;
  date: string;       // YYYY-MM-DD
  startTime: string;  // HH:mm
  endTime: string;    // HH:mm
  allDay: boolean;
  colorId: string;
  attendees: string[];
  reminderEnabled: boolean;
  reminderMethod: "email" | "popup";
  reminderMinutes: number;
}

interface ContextMenu {
  open: boolean;
  x: number;
  y: number;
  event: EventApi | null;
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function pad(n: number) { return String(n).padStart(2, "0"); }

function localDateStr(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function defaultForm(date?: Date): FormData {
  const d = date ?? new Date();
  const h = d.getHours();
  return {
    title: "", description: "", location: "",
    date: localDateStr(d),
    startTime: `${pad(h)}:00`,
    endTime: `${pad(Math.min(h + 1, 23))}:59`,
    allDay: false, colorId: "", attendees: [],
    reminderEnabled: false, reminderMethod: "popup", reminderMinutes: 30,
  };
}

function gEventToForm(ev: GEvent): FormData {
  const isAllDay = !ev.start.dateTime;
  const startDt = ev.start.dateTime ? new Date(ev.start.dateTime) : null;
  const endDt = ev.end.dateTime ? new Date(ev.end.dateTime) : null;
  const dateStr = isAllDay
    ? (ev.start.date ?? localDateStr(new Date()))
    : localDateStr(startDt!);
  const override = ev.reminders?.overrides?.[0];
  return {
    title: ev.summary ?? "",
    description: ev.description ?? "",
    location: ev.location ?? "",
    date: dateStr,
    startTime: startDt ? `${pad(startDt.getHours())}:${pad(startDt.getMinutes())}` : "09:00",
    endTime: endDt ? `${pad(endDt.getHours())}:${pad(endDt.getMinutes())}` : "10:00",
    allDay: isAllDay,
    colorId: ev.colorId ?? "",
    attendees: (ev.attendees ?? []).map(a => a.email),
    reminderEnabled: !ev.reminders?.useDefault && !!override,
    reminderMethod: (override?.method as "email" | "popup") ?? "popup",
    reminderMinutes: override?.minutes ?? 30,
  };
}

function formToGoogleBody(form: FormData): object {
  const body: Record<string, unknown> = { summary: form.title };
  if (form.description) body.description = form.description;
  if (form.location) body.location = form.location;
  if (form.colorId) body.colorId = form.colorId;

  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

  if (form.allDay) {
    body.start = { date: form.date };
    body.end = { date: form.date };
  } else {
    body.start = { dateTime: `${form.date}T${form.startTime}:00`, timeZone: tz };
    body.end   = { dateTime: `${form.date}T${form.endTime}:00`,   timeZone: tz };
  }

  if (form.attendees.length > 0) {
    body.attendees = form.attendees.map(email => ({ email }));
  }
  body.reminders = form.reminderEnabled
    ? { useDefault: false, overrides: [{ method: form.reminderMethod, minutes: form.reminderMinutes }] }
    : { useDefault: false, overrides: [] };

  return body;
}

function gEventToFC(ev: GEvent): EventInput {
  const color = ev.colorId ? (GC_COLORS[ev.colorId]?.hex ?? DEFAULT_EVENT_COLOR) : DEFAULT_EVENT_COLOR;
  const isAllDay = !ev.start.dateTime;
  return {
    id: ev.id,
    title: ev.summary ?? "(sin título)",
    start: ev.start.dateTime ?? ev.start.date ?? "",
    end: ev.end.dateTime ?? ev.end.date ?? "",
    allDay: isAllDay,
    backgroundColor: color,
    borderColor: color,
    textColor: "#fff",
    extendedProps: { raw: ev },
  };
}

// ── API helpers ───────────────────────────────────────────────────────────────
async function apiJson(url: string, options?: RequestInit) {
  const headers = await authHeaders({ "Content-Type": "application/json", ...(options?.headers as Record<string, string> | undefined) });
  const res = await fetch(url, {
    ...options,
    headers,
  });
  if (res.status === 204) return null;
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

// ── Today's AI hints type ────────────────────────────────────────────────────
interface TodayHint {
  id: number;
  taskId: number;
  taskTitle: string | null;
  dueAt: string | null;
  calendarEventType: string | null;
  clientId: number | null;
  clientName: string | null;
  clientCompany: string | null;
  hints: string[];
}

// ── Agenda Comercial types ────────────────────────────────────────────────────
interface AgendaTask {
  id: number;
  title: string;
  dueAt: string;
  calendarEventType: string | null;
  status: string;
  priority: string;
  clientId: number | null;
  clientName: string | null;
  clientCompany: string | null;
  googleCalendarEventId: string | null;
}

const AGENDA_FILTERS = [
  { value: "todos",        label: "Todos" },
  { value: "llamada",      label: "Llamadas",     icon: "📞" },
  { value: "visita",       label: "Visitas",      icon: "🏭" },
  { value: "seguimiento",  label: "Seguimientos", icon: "🔄" },
  { value: "cotización",   label: "Cotizaciones", icon: "📋" },
  { value: "reunión",      label: "Reuniones",    icon: "🤝" },
  { value: "entrega",      label: "Entregas",     icon: "📦" },
  { value: "pendientes",   label: "Pendientes" },
];

const EVENT_ICONS: Record<string, string> = {
  llamada: "📞", visita: "🏭", seguimiento: "🔄",
  "cotización": "📋", "reunión": "🤝", entrega: "📦",
  "presentación": "🎯",
};

const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  pending:       { label: "Pendiente",   color: "bg-amber-100 text-amber-700 border-amber-200" },
  in_progress:   { label: "En proceso",  color: "bg-blue-100 text-blue-700 border-blue-200" },
  scheduled:     { label: "Programada",  color: "bg-purple-100 text-purple-700 border-purple-200" },
  waiting_client:{ label: "Esp. cliente",color: "bg-slate-100 text-slate-700 border-slate-200" },
};

// ── Main component ────────────────────────────────────────────────────────────
export default function CalendarPage() {
  const { toast } = useToast();
  const calendarRef = useRef<FullCalendar>(null);

  // Connection state
  const [status, setStatus] = useState<{
    loading: boolean; connected: boolean; email: string | null;
    credentialsConfigured: boolean; connectedAt: string | null;
  }>({
    loading: true, connected: false, email: null, credentialsConfigured: false, connectedAt: null,
  });

  // View: calendar vs agenda comercial
  const [calView, setCalView] = useState<"calendar" | "agenda">("calendar");
  const [agendaTasks, setAgendaTasks] = useState<AgendaTask[]>([]);
  const [agendaLoading, setAgendaLoading] = useState(false);
  const [agendaFilter, setAgendaFilter] = useState("todos");
  const [showEventModal, setShowEventModal] = useState(false);

  // Today's AI-generated hints
  const [todayHints, setTodayHints] = useState<TodayHint[]>([]);
  const [hintsLoading, setHintsLoading] = useState(false);
  const [hintsExpanded, setHintsExpanded] = useState(true);

  // Search
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Event modal (create / edit)
  const [modal, setModal] = useState<{
    open: boolean;
    mode: "create" | "edit";
    eventId?: string;
    form: FormData;
    attendeeInput: string;
    saving: boolean;
  }>({ open: false, mode: "create", form: defaultForm(), attendeeInput: "", saving: false });

  // Context menu (right-click)
  const [ctxMenu, setCtxMenu] = useState<ContextMenu>({ open: false, x: 0, y: 0, event: null });

  // ── Check connection status on mount + handle OAuth return params ──────────
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has("connected")) {
      toast({ title: "✅ Google Calendar conectado" });
      window.history.replaceState({}, "", window.location.pathname);
    }
    if (params.has("error")) {
      toast({ title: "Error al conectar Google Calendar", description: params.get("error") ?? "", variant: "destructive" });
      window.history.replaceState({}, "", window.location.pathname);
    }
    checkStatus();
  }, []);

  async function checkStatus() {
    setStatus(s => ({ ...s, loading: true }));
    try {
      const data = await apiJson(`${API_BASE}/api/calendar/status`);
      setStatus({
        loading: false,
        connected: data.connected,
        email: data.email,
        credentialsConfigured: data.credentialsConfigured,
        connectedAt: data.connectedAt ?? null,
      });
    } catch {
      setStatus({ loading: false, connected: false, email: null, credentialsConfigured: false, connectedAt: null }); // eslint-disable-line
    }
  }

  async function handleConnect() {
    try {
      const data = await apiJson(`${API_BASE}/api/calendar/auth`);
      window.location.href = data.url;
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  }

  async function handleDisconnect() {
    await apiJson(`${API_BASE}/api/calendar/auth`, { method: "DELETE" });
    setStatus(s => ({ ...s, loading: false, connected: false, email: null }));
    toast({ title: "Google Calendar desconectado" });
  }

  // ── Search debounce ───────────────────────────────────────────────────────
  useEffect(() => {
    clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = setTimeout(() => {
      setSearchQuery(searchInput);
    }, 400);
    return () => clearTimeout(searchDebounceRef.current);
  }, [searchInput]);

  useEffect(() => {
    calendarRef.current?.getApi().refetchEvents();
  }, [searchQuery]);

  // ── FullCalendar event fetcher ─────────────────────────────────────────────
  const fetchEvents = useCallback(
    async (
      info: { startStr: string; endStr: string },
      successCallback: (events: EventInput[]) => void,
      failureCallback: (error: Error) => void,
    ) => {
      try {
        const params = new URLSearchParams({ start: info.startStr, end: info.endStr });
        if (searchQuery) params.set("q", searchQuery);
        const events: GEvent[] = await apiJson(`${API_BASE}/api/calendar/events?${params}`);
        successCallback(events.map(gEventToFC));
      } catch (err: any) {
        failureCallback(err);
        toast({ title: "Error al cargar eventos", description: err.message, variant: "destructive" });
      }
    },
    [searchQuery],
  );

  // ── Today's hints: load + generate ───────────────────────────────────────
  async function loadTodayHints() {
    setHintsLoading(true);
    try {
      const r = await apiJson(`${API_BASE}/api/calendar/hints/today`);
      setTodayHints(Array.isArray(r) ? r : []);
    } catch { setTodayHints([]); } finally { setHintsLoading(false); }
  }

  async function refreshHints() {
    setHintsLoading(true);
    try {
      await apiJson(`${API_BASE}/api/calendar/hints/generate`, { method: "POST" });
      await loadTodayHints();
      toast({ title: "Sugerencias actualizadas ✅" });
    } catch (e: any) {
      toast({ title: "Error al generar sugerencias", description: e.message, variant: "destructive" });
      setHintsLoading(false);
    }
  }

  useEffect(() => {
    if (status.connected) void loadTodayHints();
  }, [status.connected]);

  // ── Agenda Comercial: load tasks ─────────────────────────────────────────
  async function loadAgendaTasks() {
    setAgendaLoading(true);
    try {
      const r = await apiJson(`${API_BASE}/api/tasks/calendar-linked`);
      setAgendaTasks(Array.isArray(r) ? r : []);
    } catch { setAgendaTasks([]); } finally { setAgendaLoading(false); }
  }

  useEffect(() => {
    if (calView === "agenda" && status.connected) void loadAgendaTasks();
  }, [calView, status.connected]);

  // ── Open create modal ─────────────────────────────────────────────────────
  function openCreate(date?: Date) {
    setModal({ open: true, mode: "create", form: defaultForm(date), attendeeInput: "", saving: false });
  }

  // ── Open edit modal ───────────────────────────────────────────────────────
  function openEdit(ev: EventApi) {
    const raw: GEvent = (ev.extendedProps?.raw as GEvent) ?? { id: ev.id, summary: ev.title, start: { dateTime: ev.startStr }, end: { dateTime: ev.endStr } };
    setModal({ open: true, mode: "edit", eventId: String(ev.id), form: gEventToForm(raw), attendeeInput: "", saving: false });
    setCtxMenu(c => ({ ...c, open: false }));
  }

  // ── Save event (create or update) ─────────────────────────────────────────
  async function handleSave() {
    if (!modal.form.title.trim()) {
      toast({ title: "El título es obligatorio", variant: "destructive" }); return;
    }
    setModal(m => ({ ...m, saving: true }));
    try {
      const body = formToGoogleBody(modal.form);
      if (modal.mode === "create") {
        await apiJson(`${API_BASE}/api/calendar/events`, { method: "POST", body: JSON.stringify(body) });
        toast({ title: "Evento creado ✅" });
      } else {
        await apiJson(`${API_BASE}/api/calendar/events/${modal.eventId}`, { method: "PATCH", body: JSON.stringify(body) });
        toast({ title: "Evento actualizado ✅" });
      }
      setModal(m => ({ ...m, open: false }));
      calendarRef.current?.getApi().refetchEvents();
    } catch (err: any) {
      toast({ title: "Error al guardar", description: err.message, variant: "destructive" });
    } finally {
      setModal(m => ({ ...m, saving: false }));
    }
  }

  // ── Delete event ──────────────────────────────────────────────────────────
  async function handleDelete(eventId: string) {
    try {
      await apiJson(`${API_BASE}/api/calendar/events/${eventId}`, { method: "DELETE" });
      toast({ title: "Evento eliminado" });
      setCtxMenu(c => ({ ...c, open: false }));
      setModal(m => ({ ...m, open: false }));
      calendarRef.current?.getApi().refetchEvents();
    } catch (err: any) {
      toast({ title: "Error al eliminar", description: err.message, variant: "destructive" });
    }
  }

  // ── Duplicate event ───────────────────────────────────────────────────────
  async function handleDuplicate(ev: EventApi) {
    const raw: GEvent = (ev.extendedProps?.raw as GEvent) ?? {};
    try {
      const body = { ...raw, summary: `${raw.summary ?? "Evento"} (copia)`, id: undefined };
      await apiJson(`${API_BASE}/api/calendar/events`, { method: "POST", body: JSON.stringify(body) });
      toast({ title: "Evento duplicado ✅" });
      setCtxMenu(c => ({ ...c, open: false }));
      calendarRef.current?.getApi().refetchEvents();
    } catch (err: any) {
      toast({ title: "Error al duplicar", description: err.message, variant: "destructive" });
    }
  }

  // ── Drag & drop move ──────────────────────────────────────────────────────
  async function handleEventDrop({ event, revert }: EventDropArg) {
    try {
      const body = event.allDay
        ? { start: { date: localDateStr(event.start!) }, end: { date: localDateStr(event.end ?? event.start!) } }
        : { start: { dateTime: event.start!.toISOString() }, end: { dateTime: event.end!.toISOString() } };
      await apiJson(`${API_BASE}/api/calendar/events/${event.id}`, { method: "PATCH", body: JSON.stringify(body) });
    } catch (err: any) {
      revert();
      toast({ title: "Error al mover el evento", description: err.message, variant: "destructive" });
    }
  }

  // ── Resize ────────────────────────────────────────────────────────────────
  async function handleEventResize({ event, revert }: EventResizeDoneArg) {
    try {
      const body = event.allDay
        ? { end: { date: localDateStr(event.end ?? event.start!) } }
        : { end: { dateTime: event.end!.toISOString() } };
      await apiJson(`${API_BASE}/api/calendar/events/${event.id}`, { method: "PATCH", body: JSON.stringify(body) });
    } catch (err: any) {
      revert();
      toast({ title: "Error al redimensionar", description: err.message, variant: "destructive" });
    }
  }

  // ── Dismiss context menu on outside click ─────────────────────────────────
  useEffect(() => {
    function handler(e: MouseEvent) {
      const target = e.target as Element;
      if (!target.closest("[data-ctx-menu]")) setCtxMenu(c => ({ ...c, open: false }));
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  // ── Loading state ─────────────────────────────────────────────────────────
  if (status.loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  // ── Not connected ─────────────────────────────────────────────────────────
  if (!status.connected) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-6 p-8">
        <div className="w-20 h-20 rounded-2xl bg-primary/10 flex items-center justify-center">
          <CalendarDays className="w-10 h-10 text-primary" />
        </div>
        <div className="text-center space-y-2 max-w-md">
          <h2 className="text-2xl font-bold">Google Calendar</h2>
          {status.credentialsConfigured ? (
            <p className="text-muted-foreground">
              Las credenciales están configuradas. Autorizá el acceso a tu cuenta de Google para ver y gestionar tus eventos.
            </p>
          ) : (
            <p className="text-muted-foreground">
              Antes de conectar, necesitás configurar las credenciales OAuth2 de Google en{" "}
              <a href="/settings" className="text-primary underline underline-offset-2 font-medium">
                Configuración → Google Calendar
              </a>.
            </p>
          )}
        </div>

        {status.credentialsConfigured ? (
          <div className="flex flex-col items-center gap-3">
            <Button size="lg" onClick={handleConnect} className="gap-2">
              <ExternalLink className="w-4 h-4" />
              Conectar con Google
            </Button>
            <p className="text-xs text-muted-foreground">
              Solo se accede al calendario — no a otros datos de tu cuenta.
            </p>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3">
            <div className="flex items-center gap-2 text-sm text-amber-600 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg px-4 py-3">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>Configurá el Client ID y Secret primero</span>
            </div>
            <Button size="lg" variant="outline" asChild className="gap-2">
              <a href="/settings">
                <Settings className="w-4 h-4" />
                Ir a Configuración → Google Calendar
              </a>
            </Button>
          </div>
        )}
      </div>
    );
  }

  // ── Connected — calendar view ─────────────────────────────────────────────
  return (
    <>
      {/* Inject FullCalendar theme overrides */}
      <style>{`
        .fc { --fc-border-color: hsl(var(--border)); --fc-page-bg-color: hsl(var(--background)); --fc-neutral-bg-color: hsl(var(--muted)); --fc-neutral-text-color: hsl(var(--muted-foreground)); --fc-today-bg-color: hsl(var(--primary) / 0.08); --fc-button-bg-color: hsl(var(--primary)); --fc-button-border-color: hsl(var(--primary)); --fc-button-hover-bg-color: hsl(var(--primary) / 0.85); --fc-button-hover-border-color: hsl(var(--primary)); --fc-button-active-bg-color: hsl(var(--primary) / 0.7); --fc-button-text-color: hsl(var(--primary-foreground)); --fc-list-event-hover-bg-color: hsl(var(--muted)); font-family: inherit; }
        .fc .fc-toolbar-title { font-size: 1.15rem; font-weight: 600; }
        .fc .fc-button { border-radius: 6px; font-size: 0.8125rem; font-weight: 500; padding: 0.35rem 0.7rem; box-shadow: none !important; }
        .fc .fc-button:focus { outline: none; box-shadow: 0 0 0 2px hsl(var(--ring)) !important; }
        .fc .fc-col-header-cell-cushion, .fc .fc-daygrid-day-number { color: hsl(var(--foreground)); text-decoration: none; }
        .fc .fc-daygrid-day-number:hover { color: hsl(var(--primary)); }
        .fc-theme-standard .fc-scrollgrid, .fc-theme-standard td, .fc-theme-standard th { border-color: hsl(var(--border)); }
        .fc .fc-event { cursor: pointer; border-radius: 4px; font-size: 0.8rem; }
        .fc .fc-event:hover { filter: brightness(1.1); }
        .fc .fc-list-event:hover td { background: hsl(var(--muted)); }
        .fc .fc-list-day-cushion { background: hsl(var(--muted)); }
        .fc .fc-list-event-title a { color: hsl(var(--foreground)); text-decoration: none; }
        .fc .fc-timegrid-slot { height: 2rem; }
        .fc .fc-popover { background: hsl(var(--card)); border: 1px solid hsl(var(--border)); border-radius: 8px; box-shadow: 0 4px 24px hsl(var(--foreground)/0.08); }
        .fc .fc-popover-title { background: hsl(var(--muted)); color: hsl(var(--foreground)); }
        .fc .fc-more-link { color: hsl(var(--primary)); font-weight: 500; }
        .fc .fc-highlight { background: hsl(var(--primary) / 0.12); }
      `}</style>

      <div className="flex flex-col h-full">
        {/* ── Header ──────────────────────────────────────────────────── */}
        <div className="flex items-center gap-3 px-6 py-4 border-b border-border flex-shrink-0">
          <CalendarDays className="w-5 h-5 text-primary" />
          <h1 className="font-semibold text-lg flex-1">Calendario</h1>

          {/* View tabs */}
          <div className="flex items-center gap-1 rounded-lg bg-muted p-1">
            <button
              onClick={() => setCalView("calendar")}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${calView === "calendar" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
            >
              📅 Calendario
            </button>
            <button
              onClick={() => setCalView("agenda")}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors flex items-center gap-1 ${calView === "agenda" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
            >
              <List className="w-3 h-3" /> Agenda Comercial
            </button>
          </div>

          {/* Search — calendar view only */}
          {calView === "calendar" && (
            <div className="relative w-56">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
              <Input
                value={searchInput}
                onChange={e => setSearchInput(e.target.value)}
                placeholder="Buscar eventos…"
                className="pl-8 h-8 text-sm"
              />
              {searchInput && (
                <button onClick={() => { setSearchInput(""); setSearchQuery(""); }} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}

          <Button
            size="sm"
            onClick={() => calView === "calendar" ? openCreate() : setShowEventModal(true)}
            className="gap-1.5"
          >
            <Plus className="w-4 h-4" /> Nuevo Evento
          </Button>

          <div className="flex items-center gap-1.5 ml-2 pl-3 border-l border-border">
            <button
              onClick={() => calView === "calendar" ? calendarRef.current?.getApi().refetchEvents() : void loadAgendaTasks()}
              title="Refrescar"
              className="p-1.5 rounded hover:bg-muted transition-colors"
            >
              <RefreshCw className="w-4 h-4 text-muted-foreground" />
            </button>
            <div className="text-right">
              <p className="text-xs text-muted-foreground leading-tight">Conectado</p>
              <p className="text-xs font-medium leading-tight truncate max-w-[140px]">{status.email}</p>
            </div>
            <button onClick={handleDisconnect} title="Desconectar" className="p-1.5 rounded hover:bg-destructive/10 hover:text-destructive transition-colors ml-1">
              <X className="w-3.5 h-3.5 text-muted-foreground" />
            </button>
          </div>
        </div>

        {/* ── Agenda Comercial ─────────────────────────────────────────── */}
        {calView === "agenda" && (
          <div className="flex-1 overflow-y-auto px-6 py-4">
            {/* Filter chips */}
            <div className="flex flex-wrap gap-2 mb-4">
              {AGENDA_FILTERS.map(f => (
                <button
                  key={f.value}
                  onClick={() => setAgendaFilter(f.value)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${agendaFilter === f.value ? "bg-primary text-primary-foreground border-primary" : "border-border bg-background text-muted-foreground hover:text-foreground hover:border-muted-foreground"}`}
                >
                  {f.icon && <span className="mr-1">{f.icon}</span>}
                  {f.label}
                </button>
              ))}
            </div>

            {agendaLoading ? (
              <div className="flex items-center justify-center py-16">
                <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
              </div>
            ) : agendaTasks.length === 0 ? (
              <div className="text-center py-16 text-muted-foreground">
                <CalendarDays className="w-10 h-10 mx-auto mb-3 opacity-30" />
                <p className="text-sm">No hay eventos de agenda sincronizados con Calendar.</p>
                <p className="text-xs mt-1">Creá eventos desde Clientes, Conversaciones o el Pipeline.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {agendaTasks
                  .filter(t => {
                    if (agendaFilter === "todos") return true;
                    if (agendaFilter === "pendientes") return t.status === "pending";
                    return t.calendarEventType === agendaFilter;
                  })
                  .map(task => {
                    const dueDate = new Date(task.dueAt);
                    const icon = task.calendarEventType ? (EVENT_ICONS[task.calendarEventType] ?? "📅") : "📅";
                    const status = STATUS_LABELS[task.status];
                    const isPast = dueDate < new Date();
                    return (
                      <div
                        key={task.id}
                        className={`flex items-start gap-3 p-3.5 rounded-xl border bg-card shadow-sm transition-colors hover:bg-muted/30 ${isPast ? "opacity-60" : ""}`}
                      >
                        <span className="text-2xl leading-none mt-0.5">{icon}</span>
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-sm text-foreground leading-tight truncate">{task.title}</p>
                          <div className="flex items-center gap-2 mt-1 flex-wrap">
                            {task.clientName && (
                              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                                <User className="w-2.5 h-2.5" />
                                {task.clientName}
                                {task.clientCompany && <span className="opacity-70">· {task.clientCompany}</span>}
                              </span>
                            )}
                            <span className="flex items-center gap-1 text-xs text-muted-foreground">
                              <Clock className="w-2.5 h-2.5" />
                              {dueDate.toLocaleDateString("es-AR", { weekday: "short", day: "numeric", month: "short" })}
                              {" · "}
                              {dueDate.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}
                            </span>
                          </div>
                        </div>
                        {status && (
                          <Badge variant="outline" className={`text-[10px] shrink-0 ${status.color}`}>
                            {status.label}
                          </Badge>
                        )}
                        {task.status === "in_progress" || task.status === "scheduled" ? (
                          <CheckCircle2 className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                        ) : null}
                      </div>
                    );
                  })}
              </div>
            )}

            {/* ── Sugerencias para hoy ─────────────────────────────────────── */}
            {(todayHints.length > 0 || hintsLoading) && (
              <div className="mt-6 border-t border-border pt-5">
                <div className="flex items-center justify-between mb-3">
                  <button
                    onClick={() => setHintsExpanded(h => !h)}
                    className="flex items-center gap-2 font-medium text-sm hover:text-foreground transition-colors"
                  >
                    <Sparkles className="w-4 h-4 text-amber-500" />
                    Sugerencias para hoy
                    <span className="text-xs text-muted-foreground font-normal">({todayHints.length} evento{todayHints.length !== 1 ? "s" : ""})</span>
                    {hintsExpanded ? <ChevronUp className="w-3 h-3 text-muted-foreground" /> : <ChevronDown className="w-3 h-3 text-muted-foreground" />}
                  </button>
                  <button
                    onClick={() => void refreshHints()}
                    disabled={hintsLoading}
                    className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors py-1 px-2 rounded-md hover:bg-muted"
                    title="Regenerar sugerencias"
                  >
                    <RefreshCw className={`w-3 h-3 ${hintsLoading ? "animate-spin" : ""}`} />
                    Refrescar
                  </button>
                </div>

                {hintsExpanded && (
                  hintsLoading ? (
                    <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
                      <Loader2 className="w-4 h-4 animate-spin" /> Generando sugerencias con IA…
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {todayHints.map(hint => {
                        const icon = hint.calendarEventType ? (EVENT_ICONS[hint.calendarEventType] ?? "📅") : "📅";
                        const timeStr = hint.dueAt
                          ? new Date(hint.dueAt).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })
                          : null;
                        return (
                          <div key={hint.id} className="bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-800/50 rounded-xl p-4">
                            <div className="flex items-start gap-3">
                              <span className="text-xl leading-none shrink-0 mt-0.5">{icon}</span>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap mb-2">
                                  <span className="font-medium text-sm text-foreground">{hint.taskTitle ?? "Evento"}</span>
                                  {hint.clientName && (
                                    <span className="text-xs text-muted-foreground">
                                      · {hint.clientName}
                                      {hint.clientCompany && ` (${hint.clientCompany})`}
                                    </span>
                                  )}
                                  {timeStr && (
                                    <span className="flex items-center gap-1 text-xs text-muted-foreground ml-auto">
                                      <Clock className="w-2.5 h-2.5" />{timeStr}
                                    </span>
                                  )}
                                </div>
                                <ul className="space-y-1.5">
                                  {hint.hints.map((h, i) => (
                                    <li key={i} className="text-xs text-foreground/80 flex items-start gap-1.5">
                                      <Sparkles className="w-2.5 h-2.5 text-amber-500 shrink-0 mt-0.5" />
                                      {h}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )
                )}
              </div>
            )}
          </div>
        )}

        {/* ── FullCalendar ─────────────────────────────────────────────── */}
        {calView === "calendar" && <div className="flex-1 overflow-hidden px-6 py-4">
          <FullCalendar
            ref={calendarRef}
            plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]}
            locale={esLocale}
            initialView="dayGridMonth"
            headerToolbar={{
              left: "prev,next today",
              center: "title",
              right: "dayGridMonth,timeGridWeek,timeGridDay,listWeek",
            }}
            buttonText={{ today: "Hoy", month: "Mes", week: "Semana", day: "Día", list: "Agenda" }}
            height="100%"
            events={fetchEvents}
            editable
            droppable
            selectable
            selectMirror
            dayMaxEvents
            nowIndicator
            eventClick={(info: EventClickArg) => openEdit(info.event)}
            dateClick={(info: DateClickArg) => openCreate(info.date)}
            eventDrop={handleEventDrop}
            eventResize={handleEventResize}
            select={(info) => {
              const form = defaultForm(info.start);
              if (info.allDay) {
                form.allDay = true;
                form.date = localDateStr(info.start);
              } else {
                form.date = localDateStr(info.start);
                form.startTime = `${pad(info.start.getHours())}:${pad(info.start.getMinutes())}`;
                form.endTime = `${pad(info.end.getHours())}:${pad(info.end.getMinutes())}`;
              }
              setModal({ open: true, mode: "create", form, attendeeInput: "", saving: false });
            }}
            eventDidMount={(info) => {
              // Right-click context menu
              info.el.addEventListener("contextmenu", (e: MouseEvent) => {
                e.preventDefault();
                setCtxMenu({ open: true, x: e.clientX, y: e.clientY, event: info.event });
              });
              // Double-click to edit
              info.el.addEventListener("dblclick", () => openEdit(info.event));
            }}
          />
        </div>}
      </div>

      {/* ── Calendar Event Modal (Agenda Comercial "Nuevo Evento") ────────────── */}
      <CalendarEventModal
        open={showEventModal}
        onClose={() => setShowEventModal(false)}
        onCreated={() => void loadAgendaTasks()}
      />

      {/* ── Context Menu ──────────────────────────────────────────────────────── */}
      {ctxMenu.open && ctxMenu.event && (
        <div
          data-ctx-menu
          style={{ position: "fixed", top: ctxMenu.y, left: ctxMenu.x, zIndex: 9999 }}
          className="bg-card border border-border rounded-lg shadow-xl py-1 min-w-[160px] text-sm"
        >
          <button
            onClick={() => openEdit(ctxMenu.event!)}
            className="w-full flex items-center gap-2 px-3 py-2 hover:bg-muted transition-colors"
          >
            <Pencil className="w-3.5 h-3.5 text-muted-foreground" /> Editar
          </button>
          <button
            onClick={() => handleDuplicate(ctxMenu.event!)}
            className="w-full flex items-center gap-2 px-3 py-2 hover:bg-muted transition-colors"
          >
            <Copy className="w-3.5 h-3.5 text-muted-foreground" /> Duplicar
          </button>
          <div className="h-px bg-border my-1" />
          <button
            onClick={() => handleDelete(String(ctxMenu.event!.id))}
            className="w-full flex items-center gap-2 px-3 py-2 hover:bg-destructive/10 text-destructive transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" /> Eliminar
          </button>
        </div>
      )}

      {/* ── Event Modal ───────────────────────────────────────────────────────── */}
      <Dialog open={modal.open} onOpenChange={o => !modal.saving && setModal(m => ({ ...m, open: o }))}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{modal.mode === "create" ? "Nuevo evento" : "Editar evento"}</DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Title */}
            <div className="space-y-1.5">
              <Label>Título *</Label>
              <Input
                autoFocus
                value={modal.form.title}
                onChange={e => setModal(m => ({ ...m, form: { ...m.form, title: e.target.value } }))}
                placeholder="Título del evento"
              />
            </div>

            {/* Date row */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Fecha</Label>
                <Input
                  type="date"
                  value={modal.form.date}
                  onChange={e => setModal(m => ({ ...m, form: { ...m.form, date: e.target.value } }))}
                />
              </div>
              <div className="flex items-end gap-2">
                <div className="flex items-center gap-2 pb-1">
                  <Switch
                    checked={modal.form.allDay}
                    onCheckedChange={v => setModal(m => ({ ...m, form: { ...m.form, allDay: v } }))}
                    id="allDay"
                  />
                  <Label htmlFor="allDay" className="cursor-pointer">Todo el día</Label>
                </div>
              </div>
            </div>

            {/* Times */}
            {!modal.form.allDay && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Hora inicio</Label>
                  <Input
                    type="time"
                    value={modal.form.startTime}
                    onChange={e => setModal(m => ({ ...m, form: { ...m.form, startTime: e.target.value } }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Hora fin</Label>
                  <Input
                    type="time"
                    value={modal.form.endTime}
                    onChange={e => setModal(m => ({ ...m, form: { ...m.form, endTime: e.target.value } }))}
                  />
                </div>
              </div>
            )}

            {/* Description */}
            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5"><AlignLeft className="w-3.5 h-3.5" /> Descripción</Label>
              <Textarea
                value={modal.form.description}
                onChange={e => setModal(m => ({ ...m, form: { ...m.form, description: e.target.value } }))}
                placeholder="Descripción opcional…"
                rows={2}
              />
            </div>

            {/* Location */}
            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5" /> Ubicación</Label>
              <Input
                value={modal.form.location}
                onChange={e => setModal(m => ({ ...m, form: { ...m.form, location: e.target.value } }))}
                placeholder="Lugar o URL de reunión…"
              />
            </div>

            {/* Color */}
            <div className="space-y-1.5">
              <Label>Color</Label>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => setModal(m => ({ ...m, form: { ...m.form, colorId: "" } }))}
                  title="Predeterminado"
                  className={`w-6 h-6 rounded-full border-2 transition-all ${!modal.form.colorId ? "border-foreground scale-110" : "border-transparent opacity-60 hover:opacity-100"}`}
                  style={{ backgroundColor: DEFAULT_EVENT_COLOR }}
                />
                {Object.entries(GC_COLORS).map(([id, { hex, label }]) => (
                  <button
                    key={id}
                    onClick={() => setModal(m => ({ ...m, form: { ...m.form, colorId: id } }))}
                    title={label}
                    className={`w-6 h-6 rounded-full border-2 transition-all ${modal.form.colorId === id ? "border-foreground scale-110" : "border-transparent opacity-60 hover:opacity-100"}`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>

            {/* Attendees */}
            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5"><Users className="w-3.5 h-3.5" /> Invitados</Label>
              <div className="flex gap-2">
                <Input
                  type="email"
                  value={modal.attendeeInput}
                  onChange={e => setModal(m => ({ ...m, attendeeInput: e.target.value }))}
                  onKeyDown={e => {
                    if (e.key === "Enter" && modal.attendeeInput.includes("@")) {
                      e.preventDefault();
                      if (!modal.form.attendees.includes(modal.attendeeInput)) {
                        setModal(m => ({ ...m, form: { ...m.form, attendees: [...m.form.attendees, m.attendeeInput] }, attendeeInput: "" }));
                      }
                    }
                  }}
                  placeholder="email@ejemplo.com — presioná Enter"
                  className="flex-1"
                />
              </div>
              {modal.form.attendees.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {modal.form.attendees.map(email => (
                    <Badge key={email} variant="secondary" className="gap-1 pr-1">
                      {email}
                      <button onClick={() => setModal(m => ({ ...m, form: { ...m.form, attendees: m.form.attendees.filter(a => a !== email) } }))}>
                        <X className="w-3 h-3" />
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            {/* Reminder */}
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Switch
                  id="reminder"
                  checked={modal.form.reminderEnabled}
                  onCheckedChange={v => setModal(m => ({ ...m, form: { ...m.form, reminderEnabled: v } }))}
                />
                <Label htmlFor="reminder" className="flex items-center gap-1.5 cursor-pointer">
                  <Bell className="w-3.5 h-3.5" /> Recordatorio
                </Label>
              </div>
              {modal.form.reminderEnabled && (
                <div className="flex items-center gap-2 pl-8">
                  <Select
                    value={modal.form.reminderMethod}
                    onValueChange={(v: "email" | "popup") => setModal(m => ({ ...m, form: { ...m.form, reminderMethod: v } }))}
                  >
                    <SelectTrigger className="w-28 h-8">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="popup">Notificación</SelectItem>
                      <SelectItem value="email">Email</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input
                    type="number"
                    min={0}
                    max={40320}
                    value={modal.form.reminderMinutes}
                    onChange={e => setModal(m => ({ ...m, form: { ...m.form, reminderMinutes: Number(e.target.value) } }))}
                    className="w-20 h-8"
                  />
                  <span className="text-sm text-muted-foreground">min antes</span>
                </div>
              )}
            </div>
          </div>

          <DialogFooter className="gap-2 pt-2">
            {modal.mode === "edit" && modal.eventId && (
              <Button
                variant="destructive"
                size="sm"
                onClick={() => handleDelete(modal.eventId!)}
                disabled={modal.saving}
                className="mr-auto gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" /> Eliminar
              </Button>
            )}
            <Button variant="outline" onClick={() => setModal(m => ({ ...m, open: false }))} disabled={modal.saving}>
              Cancelar
            </Button>
            <Button onClick={handleSave} disabled={modal.saving} className="gap-1.5">
              {modal.saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              {modal.mode === "create" ? "Crear evento" : "Guardar cambios"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
