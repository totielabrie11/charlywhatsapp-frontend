/**
 * CalendarSyncBanner
 *
 * Listens for "calendar:eligible" custom DOM events (dispatched by useSocket
 * when the server fires task:calendar_eligible) and shows a dismissable
 * floating card asking the user whether to schedule the task in Google Calendar.
 *
 * Buttons:
 *  - Agendar         → POST /calendar/tasks/:taskId/sync
 *  - No agendar      → dismiss
 *  - Recordar elección → save preference to localStorage, then dismiss
 *
 * Preferences are keyed by calendarEventType so e.g. "siempre agendar llamadas"
 * works independently of "nunca agendar seguimientos".
 */

import { useEffect, useState, useCallback } from "react";
import { X, CalendarPlus, CalendarX, BookmarkCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";

import { API_BASE, authHeaders } from "@/lib/api";

// ── localStorage helpers ──────────────────────────────────────────────────────
type CalendarPref = "always" | "never";

function getPref(calendarEventType: string): CalendarPref | null {
  try {
    return (localStorage.getItem(`cal_pref_${calendarEventType}`) as CalendarPref | null);
  } catch {
    return null;
  }
}

function savePref(calendarEventType: string, pref: CalendarPref) {
  try {
    localStorage.setItem(`cal_pref_${calendarEventType}`, pref);
  } catch {}
}

// ── Event type display labels ─────────────────────────────────────────────────
const EVENT_TYPE_LABELS: Record<string, string> = {
  llamada: "📞 Llamada",
  visita: "🏭 Visita",
  seguimiento: "🔄 Seguimiento",
  "reunión": "🤝 Reunión",
  entrega: "📦 Entrega",
  "capacitación": "📚 Capacitación",
  "presentación": "🎯 Presentación",
};

function labelFor(t: string) {
  return EVENT_TYPE_LABELS[t.toLowerCase()] ?? t;
}

// ── Types ─────────────────────────────────────────────────────────────────────
interface EligibleTask {
  taskId: number;
  title: string;
  calendarEventType: string;
  dueAt: string;
  clientName: string | null;
}

// ── Component ─────────────────────────────────────────────────────────────────
export function CalendarSyncBanner() {
  const [queue, setQueue] = useState<EligibleTask[]>([]);
  const [syncing, setSyncing] = useState(false);
  const { toast } = useToast();

  // Listen for calendar:eligible events dispatched by useSocket
  useEffect(() => {
    const handler = (e: Event) => {
      const task = (e as CustomEvent<EligibleTask>).detail;
      if (!task?.taskId) return;

      // Check stored preference for this event type
      const pref = getPref(task.calendarEventType);
      if (pref === "never") return; // silently skip

      if (pref === "always") {
        // Auto-sync without asking
        void autoSync(task);
        return;
      }

      // Queue the card
      setQueue(prev =>
        prev.some(t => t.taskId === task.taskId) ? prev : [...prev, task],
      );
    };

    window.addEventListener("calendar:eligible", handler);
    return () => window.removeEventListener("calendar:eligible", handler);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dismiss = useCallback((taskId: number) => {
    setQueue(prev => prev.filter(t => t.taskId !== taskId));
  }, []);

  async function autoSync(task: EligibleTask) {
    try {
      const resp = await fetch(`${API_BASE}/api/calendar/tasks/${task.taskId}/sync`, {
        method: "POST",
        headers: await authHeaders(),
      });
      if (resp.ok) {
        toast({
          title: "📅 Agendado automáticamente",
          description: task.title,
          duration: 3000,
        });
      }
    } catch {}
  }

  async function handleSync(task: EligibleTask) {
    setSyncing(true);
    try {
      const resp = await fetch(`${API_BASE}/api/calendar/tasks/${task.taskId}/sync`, {
        method: "POST",
        headers: await authHeaders(),
      });
      if (resp.ok) {
        toast({
          title: "📅 Evento creado en Google Calendar",
          description: task.title,
          duration: 4000,
        });
        dismiss(task.taskId);
      } else {
        const { error } = await resp.json().catch(() => ({ error: "Error desconocido" }));
        const msg =
          error === "not_connected"
            ? "Google Calendar no está conectado. Conectalo en Ajustes → Google Calendar."
            : error === "task_has_no_due_date"
            ? "La tarea no tiene fecha de vencimiento."
            : `Error al agendar: ${error}`;
        toast({ title: "Error", description: msg, variant: "destructive", duration: 5000 });
      }
    } catch {
      toast({ title: "Error de red", description: "No se pudo contactar el servidor.", variant: "destructive" });
    } finally {
      setSyncing(false);
    }
  }

  function handleRemember(task: EligibleTask, pref: CalendarPref) {
    savePref(task.calendarEventType, pref);
    if (pref === "always") {
      void handleSync(task);
    } else {
      toast({
        title: "Preferencia guardada",
        description: `No se agendarán ${labelFor(task.calendarEventType).replace(/^[^\s]+ /, "")} automáticamente.`,
        duration: 3000,
      });
      dismiss(task.taskId);
    }
  }

  if (queue.length === 0) return null;

  // Show only the first pending card; the rest queue up behind it.
  const task = queue[0];

  const dueDate = new Date(task.dueAt);
  const dateStr = dueDate.toLocaleDateString("es-AR", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <div
      className="fixed bottom-6 right-6 z-50 w-80 rounded-xl border border-border bg-card shadow-xl animate-in slide-in-from-bottom-4 fade-in duration-300"
      role="dialog"
      aria-label="Agendar en Google Calendar"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 px-4 pt-4 pb-2">
        <div className="flex items-center gap-2">
          <CalendarPlus className="h-4 w-4 text-primary shrink-0 mt-0.5" />
          <span className="text-sm font-semibold text-foreground leading-tight">
            ¿Agendar en Google Calendar?
          </span>
        </div>
        <button
          onClick={() => dismiss(task.taskId)}
          className="text-muted-foreground hover:text-foreground transition-colors shrink-0"
          aria-label="Cerrar"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Task details */}
      <div className="px-4 pb-3 space-y-1">
        <p className="text-sm font-medium text-foreground line-clamp-2">{task.title}</p>
        <div className="flex flex-wrap items-center gap-1.5 mt-1">
          <Badge variant="secondary" className="text-xs">
            {labelFor(task.calendarEventType)}
          </Badge>
          {task.clientName && (
            <span className="text-xs text-muted-foreground">
              👤 {task.clientName}
            </span>
          )}
        </div>
        <p className="text-xs text-muted-foreground">📅 {dateStr}</p>
        {queue.length > 1 && (
          <p className="text-xs text-muted-foreground">
            +{queue.length - 1} tarea{queue.length - 1 > 1 ? "s" : ""} más en espera
          </p>
        )}
      </div>

      {/* Actions */}
      <div className="px-4 pb-4 flex flex-col gap-2">
        <div className="flex gap-2">
          <Button
            size="sm"
            className="flex-1 text-xs h-8"
            onClick={() => void handleSync(task)}
            disabled={syncing}
          >
            <CalendarPlus className="h-3 w-3 mr-1" />
            Agendar
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="flex-1 text-xs h-8"
            onClick={() => dismiss(task.taskId)}
            disabled={syncing}
          >
            <CalendarX className="h-3 w-3 mr-1" />
            No agendar
          </Button>
        </div>
        <button
          onClick={() => {
            // Show sub-choice
            const choice = window.confirm(
              `¿Recordar elección para "${labelFor(task.calendarEventType).replace(/^[^\s]+ /, "")}"?\n\nOK = Siempre agendar\nCancelar = Nunca agendar`,
            );
            handleRemember(task, choice ? "always" : "never");
          }}
          className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors py-0.5"
          disabled={syncing}
        >
          <BookmarkCheck className="h-3 w-3" />
          Recordar mi elección
        </button>
      </div>
    </div>
  );
}
