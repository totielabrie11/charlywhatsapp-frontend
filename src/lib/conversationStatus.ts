/**
 * Shared conversation-status presentation metadata.
 *
 * IMPORTANT: this does NOT introduce new DB status values. The underlying
 * enum (active/waiting/unanswered/urgent/awaiting_quote/complaint/resolved/
 * archived) is unchanged — we only give each existing value a clearer label,
 * icon, color and description so operators immediately understand what it
 * means and what action (if any) is needed. Keeping the enum small on
 * purpose (per product decision): no new DB states, just clearer meaning
 * for the ones that already exist.
 *
 * Semantics recap (see whatsapp.ts scheduleWaiting/scheduleUnanswered):
 * - "waiting"    -> client wrote in, OPERATOR needs to respond.
 * - "unanswered" -> operator replied, we're waiting on the CLIENT.
 * - "active"     -> neutral/default, no pending action either way.
 */

export type ConversationStatus =
  | "active"
  | "waiting"
  | "unanswered"
  | "urgent"
  | "awaiting_quote"
  | "complaint"
  | "resolved"
  | "archived";

export interface StatusMeta {
  label: string;
  shortLabel: string;
  description: string;
  badgeClass: string;
  chipClass: string;
}

export const STATUS_META: Record<ConversationStatus, StatusMeta> = {
  active: {
    label: "Activo",
    shortLabel: "Activo",
    description: "Conversación en curso, sin acción pendiente.",
    badgeClass: "border-slate-300 text-slate-500 bg-slate-50",
    chipClass: "border-slate-400 text-slate-600 hover:bg-slate-50",
  },
  waiting: {
    label: "Pendiente de responder",
    shortLabel: "Pendiente",
    description: "El cliente escribió y todavía no le respondimos.",
    badgeClass: "border-amber-400 text-amber-700 bg-amber-50",
    chipClass: "border-amber-400 text-amber-700 hover:bg-amber-50",
  },
  unanswered: {
    label: "Esperando respuesta del cliente",
    shortLabel: "Esperando cliente",
    description: "Le respondimos y estamos esperando que el cliente conteste.",
    badgeClass: "border-blue-300 text-blue-600 bg-blue-50",
    chipClass: "border-blue-300 text-blue-600 hover:bg-blue-50",
  },
  urgent: {
    label: "Urgente",
    shortLabel: "Urgente",
    description: "Requiere atención inmediata.",
    badgeClass: "bg-red-600 text-white border-red-600",
    chipClass: "border-red-400 text-red-600 hover:bg-red-50",
  },
  awaiting_quote: {
    label: "Cotización pendiente",
    shortLabel: "Cotización",
    description: "El cliente está esperando una cotización.",
    badgeClass: "border-blue-400 text-blue-700 bg-blue-50",
    chipClass: "border-blue-400 text-blue-700 hover:bg-blue-50",
  },
  complaint: {
    label: "Reclamo",
    shortLabel: "Reclamo",
    description: "Reclamo de cliente, requiere seguimiento cuidadoso.",
    badgeClass: "border-orange-400 text-orange-700 bg-orange-50",
    chipClass: "border-orange-400 text-orange-700 hover:bg-orange-50",
  },
  resolved: {
    label: "Cerrada",
    shortLabel: "Cerrada",
    description: "Conversación resuelta.",
    badgeClass: "border-green-400 text-green-700 bg-green-50",
    chipClass: "border-green-400 text-green-700 hover:bg-green-50",
  },
  archived: {
    label: "Archivada",
    shortLabel: "Archivada",
    description: "Sin interés / archivada, fuera del flujo activo.",
    badgeClass: "border-gray-300 text-gray-500 bg-gray-50",
    chipClass: "border-gray-300 text-gray-500 hover:bg-gray-50",
  },
};

export function getStatusMeta(status: string | null | undefined): StatusMeta | null {
  if (!status) return null;
  return STATUS_META[status as ConversationStatus] ?? null;
}

// ─── Elapsed-time escalation (for "waiting" / "unanswered") ────────────────

export type ElapsedLevel = "ok" | "warn" | "alert" | "critical";

export interface ElapsedInfo {
  label: string;
  level: ElapsedLevel;
  className: string;
  minutes: number;
}

const LEVEL_CLASS: Record<ElapsedLevel, string> = {
  ok: "text-emerald-600 bg-emerald-50 border-emerald-300",
  warn: "text-amber-700 bg-amber-50 border-amber-300",
  alert: "text-orange-700 bg-orange-50 border-orange-300",
  critical: "text-red-700 bg-red-50 border-red-300",
};

/**
 * Human-readable "time since" label + color-escalation level.
 * Thresholds: <30min ok, <2h warn, <24h alert, else critical.
 */
export function getElapsedInfo(since: Date | string | number, now: Date = new Date()): ElapsedInfo {
  const sinceDate = typeof since === "object" ? since : new Date(since);
  const minutes = Math.max(0, Math.floor((now.getTime() - sinceDate.getTime()) / 60000));

  let level: ElapsedLevel;
  if (minutes >= 60 * 24) level = "critical"; // 24h+
  else if (minutes >= 120) level = "alert"; // 2h – 24h
  else if (minutes >= 30) level = "warn"; // 30min – 2h
  else level = "ok"; // < 30min

  let label: string;
  if (minutes < 1) label = "ahora";
  else if (minutes < 60) label = `${minutes} min`;
  else if (minutes < 60 * 24) label = `${Math.floor(minutes / 60)} h`;
  else label = `${Math.floor(minutes / (60 * 24))} d`;

  return { label, level, className: LEVEL_CLASS[level], minutes };
}
