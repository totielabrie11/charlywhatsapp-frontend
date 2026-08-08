/**
 * TaskReminderCard
 *
 * Listens for "task:reminder" custom DOM events (dispatched by useSocket
 * when the server fires task:reminder 30 minutes before a calendar-linked task).
 * Shows a dismissable overlay card in the top-right with:
 * - Event type icon + task title
 * - Client name + company
 * - Due time (30 min from now)
 * - List of open tasks for that client
 * - [Ver cliente] button
 */

import { useEffect, useState, useCallback } from "react";
import { X, BellRing, ExternalLink, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useLocation } from "wouter";

interface ReminderEvent {
  taskId: number;
  title: string;
  dueAt: string;
  calendarEventType: string | null;
  clientId: number | null;
  clientName: string | null;
  clientCompany: string | null;
  openTaskTitles: string[];
}

const EVENT_TYPE_ICONS: Record<string, string> = {
  llamada: "📞",
  visita: "🏭",
  seguimiento: "🔄",
  "reunión": "🤝",
  entrega: "📦",
  "capacitación": "📚",
  "presentación": "🎯",
};

function iconFor(t: string | null | undefined): string {
  if (!t) return "📅";
  return EVENT_TYPE_ICONS[t.toLowerCase()] ?? "📅";
}

export function TaskReminderCard() {
  const [queue, setQueue] = useState<ReminderEvent[]>([]);
  const [, navigate] = useLocation();

  useEffect(() => {
    const handler = (e: Event) => {
      const ev = (e as CustomEvent<ReminderEvent>).detail;
      if (!ev?.taskId) return;
      setQueue(prev =>
        prev.some(r => r.taskId === ev.taskId) ? prev : [...prev, ev],
      );
    };
    window.addEventListener("task:reminder", handler);
    return () => window.removeEventListener("task:reminder", handler);
  }, []);

  const dismiss = useCallback((taskId: number) => {
    setQueue(prev => prev.filter(r => r.taskId !== taskId));
  }, []);

  if (queue.length === 0) return null;

  const ev = queue[0];

  const dueDate = new Date(ev.dueAt);
  const timeStr = dueDate.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
  const dateStr = dueDate.toLocaleDateString("es-AR", { weekday: "short", day: "numeric", month: "short" });

  return (
    <div
      className="fixed top-6 right-6 z-50 w-80 rounded-xl border border-amber-200 bg-card shadow-xl animate-in slide-in-from-top-4 fade-in duration-300"
      role="alertdialog"
      aria-label="Recordatorio de tarea"
    >
      {/* Colored top bar */}
      <div className="h-1 rounded-t-xl bg-amber-400" />

      {/* Header */}
      <div className="flex items-start justify-between gap-2 px-4 pt-3 pb-2">
        <div className="flex items-center gap-2">
          <BellRing className="h-4 w-4 text-amber-500 animate-pulse shrink-0 mt-0.5" />
          <span className="text-sm font-semibold text-foreground leading-tight">
            Recordatorio — en 30 min
          </span>
        </div>
        <button
          onClick={() => dismiss(ev.taskId)}
          className="text-muted-foreground hover:text-foreground transition-colors shrink-0"
          aria-label="Cerrar"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Task info */}
      <div className="px-4 pb-3 space-y-2">
        <div className="flex items-start gap-2">
          <span className="text-lg leading-none mt-0.5">{iconFor(ev.calendarEventType)}</span>
          <div>
            <p className="text-sm font-medium text-foreground leading-snug">{ev.title}</p>
            {ev.calendarEventType && (
              <Badge variant="secondary" className="text-xs mt-0.5">
                {ev.calendarEventType}
              </Badge>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Clock className="h-3 w-3" />
          <span>{dateStr} · {timeStr}</span>
        </div>

        {(ev.clientName || ev.clientCompany) && (
          <div className="rounded-lg bg-muted/50 px-3 py-2 space-y-0.5">
            {ev.clientName && (
              <p className="text-xs font-medium text-foreground">👤 {ev.clientName}</p>
            )}
            {ev.clientCompany && (
              <p className="text-xs text-muted-foreground">🏢 {ev.clientCompany}</p>
            )}
          </div>
        )}

        {ev.openTaskTitles.length > 0 && (
          <div className="space-y-1">
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">
              Pendientes del cliente
            </p>
            <ul className="space-y-0.5">
              {ev.openTaskTitles.slice(0, 4).map((t, i) => (
                <li key={i} className="flex items-start gap-1.5 text-xs text-muted-foreground">
                  <span className="mt-0.5 w-1 h-1 rounded-full bg-muted-foreground/50 shrink-0" />
                  <span className="line-clamp-1">{t}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {queue.length > 1 && (
          <p className="text-xs text-muted-foreground">
            +{queue.length - 1} recordatorio{queue.length - 1 > 1 ? "s" : ""} más
          </p>
        )}
      </div>

      {/* Footer */}
      <div className="px-4 pb-4 flex gap-2">
        {ev.clientId && (
          <Button
            size="sm"
            variant="outline"
            className="flex-1 text-xs h-8"
            onClick={() => {
              navigate(`/clients/${ev.clientId}`);
              dismiss(ev.taskId);
            }}
          >
            <ExternalLink className="h-3 w-3 mr-1" />
            Ver cliente
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="flex-1 text-xs h-8 text-muted-foreground"
          onClick={() => dismiss(ev.taskId)}
        >
          Cerrar
        </Button>
      </div>
    </div>
  );
}
