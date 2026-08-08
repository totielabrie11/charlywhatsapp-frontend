/**
 * CommitmentDetectedCard
 *
 * Listens for "commitment:detected" custom DOM events (dispatched by useSocket
 * when the server fires conversation:commitment_detected) and shows a floating
 * card. Instead of creating tasks directly, it opens CalendarEventModal so the
 * operator can review, adjust, and confirm the event before committing.
 *
 * Buttons:
 *  - Revisar y agendar → opens CalendarEventModal pre-filled
 *  - Descartar         → dismiss without side effects
 */

import { useEffect, useState, useCallback } from "react";
import { X, CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CalendarEventModal, type CalendarEventPrefill } from "./CalendarEventModal";

interface CommitmentEvent {
  conversationId: number;
  clientId: number | null;
  estimatedAt: string | null;
  summary: string;
  messageSnippet: string;
  contactName: string;
  timeUncertain?: boolean;
}

/** Convert a UTC ISO string to Argentina local date and time */
function toArgLocal(isoStr: string): { date: string; time: string } {
  // sv-SE locale gives "YYYY-MM-DD HH:MM:SS" which is unambiguous
  const localStr = new Date(isoStr).toLocaleString("sv-SE", {
    timeZone: "America/Argentina/Buenos_Aires",
  });
  const [datePart, timePart] = localStr.split(" ");
  return { date: datePart, time: timePart.substring(0, 5) };
}

export function CommitmentDetectedCard() {
  const [queue, setQueue] = useState<CommitmentEvent[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [activeEvent, setActiveEvent] = useState<CommitmentEvent | null>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      const ev = (e as CustomEvent<CommitmentEvent>).detail;
      if (!ev?.conversationId) return;
      // Dedupe by conversationId: only one pending card per conversation
      setQueue(prev =>
        prev.some(c => c.conversationId === ev.conversationId) ? prev : [...prev, ev],
      );
    };
    window.addEventListener("commitment:detected", handler);
    return () => window.removeEventListener("commitment:detected", handler);
  }, []);

  const dismiss = useCallback((conversationId: number) => {
    setQueue(prev => prev.filter(c => c.conversationId !== conversationId));
  }, []);

  function handleOpenModal(ev: CommitmentEvent) {
    setActiveEvent(ev);
    setModalOpen(true);
  }

  function handleModalClose() {
    setModalOpen(false);
  }

  function handleModalCreated({ taskId: _taskId }: { taskId: number; calendarSynced: boolean }) {
    if (activeEvent) dismiss(activeEvent.conversationId);
    setModalOpen(false);
    setActiveEvent(null);
  }

  if (queue.length === 0 && !modalOpen) return null;

  const ev = queue[0] ?? activeEvent;

  // Build prefill for the modal from the detected commitment
  const modalPrefill: CalendarEventPrefill | undefined = activeEvent
    ? (() => {
        const argLocal = activeEvent.estimatedAt
          ? toArgLocal(activeEvent.estimatedAt)
          : null;
        return {
          clientId: activeEvent.clientId,
          clientName: activeEvent.contactName || null,
          conversationId: activeEvent.conversationId,
          description: activeEvent.messageSnippet
            ? `"${activeEvent.messageSnippet}"`
            : undefined,
          eventType: "seguimiento",
          prefillDate: argLocal?.date ?? null,
          prefillTime: argLocal?.time ?? null,
          timeUncertain: activeEvent.timeUncertain ?? false,
        };
      })()
    : undefined;

  const dateStr = ev?.estimatedAt
    ? new Date(ev.estimatedAt).toLocaleDateString("es-AR", {
        timeZone: "America/Argentina/Buenos_Aires",
        weekday: "short", day: "numeric", month: "short",
        hour: "2-digit", minute: "2-digit",
      })
    : null;

  return (
    <>
      {/* Floating commitment card */}
      {queue.length > 0 && (
        <div
          className="fixed bottom-6 left-6 z-50 w-80 rounded-xl border border-border bg-card shadow-xl animate-in slide-in-from-bottom-4 fade-in duration-300"
          role="dialog"
          aria-label="Compromiso detectado por IA"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-2 px-4 pt-4 pb-2">
            <div className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
              <span className="text-sm font-semibold text-foreground leading-tight">
                IA detectó un compromiso
              </span>
            </div>
            <button
              onClick={() => dismiss(ev.conversationId)}
              className="text-muted-foreground hover:text-foreground transition-colors shrink-0"
              aria-label="Descartar"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Details */}
          <div className="px-4 pb-3 space-y-1.5">
            {ev.contactName && (
              <p className="text-xs text-muted-foreground">
                👤 <span className="font-medium text-foreground">{ev.contactName}</span>
              </p>
            )}
            {ev.summary && (
              <p className="text-sm font-medium text-foreground">📅 {ev.summary}</p>
            )}
            {dateStr && (
              <p className="text-xs text-muted-foreground">{dateStr}</p>
            )}
            {ev.timeUncertain && (
              <p className="text-[11px] text-amber-500/80">⚠ La hora es aproximada — confirmá en el formulario</p>
            )}
            {ev.messageSnippet && (
              <p className="text-xs text-muted-foreground italic line-clamp-2 bg-muted/50 rounded px-2 py-1">
                "{ev.messageSnippet}"
              </p>
            )}
            {queue.length > 1 && (
              <p className="text-xs text-muted-foreground">+{queue.length - 1} más en espera</p>
            )}
          </div>

          {/* Actions */}
          <div className="px-4 pb-4 flex flex-col gap-1.5">
            <Button
              size="sm"
              className="w-full text-xs h-8"
              onClick={() => handleOpenModal(ev)}
            >
              📅 Revisar y agendar
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="w-full text-xs h-7 text-muted-foreground"
              onClick={() => dismiss(ev.conversationId)}
            >
              Descartar
            </Button>
          </div>
        </div>
      )}

      {/* CalendarEventModal — opened by "Revisar y agendar" */}
      {activeEvent && (
        <CalendarEventModal
          open={modalOpen}
          onClose={handleModalClose}
          prefill={modalPrefill}
          onCreated={handleModalCreated}
        />
      )}
    </>
  );
}
