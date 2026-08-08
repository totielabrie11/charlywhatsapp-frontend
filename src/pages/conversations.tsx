import { useState, useRef, useEffect, useMemo, useCallback, memo, Component, Fragment } from "react";
import type { ReactNode, ErrorInfo } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  useListConversations, useGetConversation, useSendReply, useSuggestReply,
  useAnalyzeConversation, useCreateClient, useCreateTask, useListClients,
  useGetWhatsAppStatus, getConversationMessages, getMessage,
  getGetConversationQueryKey, getGetWhatsAppStatusQueryKey,
} from "@workspace/api-client-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Search, Send, Bot, Sparkles, User, CheckSquare, Clock, MessageCircle,
  MoreVertical, Trash2, TrendingUp, UserPlus, ArrowRight, ArrowUp, Loader2,
  AlertCircle, Link2, AlertTriangle, Archive, CheckCircle2, Zap,
  FileText, ChevronDown, ChevronUp, X, Info, WifiOff, Check, Timer, Paperclip,
  Image, Volume2, File, Plus, Phone, Building2, Mic, MicOff, Square,
  Mail, MapPin, Briefcase, ExternalLink, Unlink, Smile, RefreshCw, Forward,
  PencilLine, CalendarPlus,
} from "lucide-react";
import EmojiPicker, { EmojiClickData, Theme } from "emoji-picker-react";
import { CalendarEventModal } from "@/components/CalendarEventModal";
import { format, differenceInCalendarDays } from "date-fns";
import { es } from "date-fns/locale";
import { STATUS_META, getElapsedInfo } from "@/lib/conversationStatus";
import { MediaPreviewModal } from "@/components/MediaPreviewModal";
import { ClientAvatar } from "@/components/ClientAvatar";
import { ForwardDialog } from "@/components/ForwardDialog";
import { ContactCard } from "@/components/ContactCard";
import { parseContactData } from "@/lib/contact-utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { useSyncContext } from "@/contexts/SyncContext";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable";
import { MessageComposer } from "@/components/message-composer";

import { API_BASE, apiFetch, authHeaders } from "@/lib/api";
// ─── Error Boundary ────────────────────────────────────────────────────────────
class ConversationsErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[ConversationsErrorBoundary]", error, info.componentStack);
  }
  render() {
    if (this.state.error) {
      return (
        <div className="h-full flex flex-col items-center justify-center gap-4 p-8 text-center">
          <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center">
            <span className="text-destructive text-xl">!</span>
          </div>
          <div>
            <p className="font-semibold text-destructive mb-1">Algo salió mal</p>
            <p className="text-sm text-muted-foreground font-mono bg-muted px-3 py-2 rounded max-w-md break-all">
              {this.state.error.message}
            </p>
          </div>
          <button
            className="text-sm text-primary underline"
            onClick={() => this.setState({ error: null })}
          >
            Reintentar
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}


// ─── Types ─────────────────────────────────────────────────────────────────────
// pending  → 🕐 reloj          (en cola, no enviado aún)
// sending  → ⟳ spinner
// sent     → ✓  (gris)         llegó al servidor WA — tick simple
// delivered→ ✓✓ (gris)         llegó al teléfono del destinatario
// read     → ✓✓ (celeste)      fue leído
// failed   → ⚠  (rojo)
type MsgStatus = "pending" | "sending" | "sent" | "delivered" | "read" | "failed";

interface Reaction { emoji: string; senderJid: string; fromMe: boolean; }

interface Msg {
  id: number;
  content: string;
  direction: "inbound" | "outbound";
  sentAt: string;
  aiGenerated?: boolean;
  status?: MsgStatus;
  // Fase 1: media
  mediaType?: "text" | "image" | "audio" | "video" | "document" | "sticker" | "contact" | null;
  mediaData?: string | null;       // base64
  mediaName?: string | null;
  mediaMimeType?: string | null;
  // Reactions (WhatsApp-style)
  reactions?: Reaction[];
}

function MsgStatusIcon({ status }: { status?: MsgStatus }) {
  if (status === "pending") {
    return (
      <span title="En cola — se enviará al conectarse">
        <Timer className="w-3 h-3 opacity-70" />
      </span>
    );
  }
  if (status === "sending") {
    return (
      <span title="Enviando…">
        <Loader2 className="w-3 h-3 animate-spin" />
      </span>
    );
  }
  if (status === "sent") {
    // Single tick — llegó al servidor WA, aún no al dispositivo
    return (
      <span title="Enviado al servidor" className="inline-flex items-center opacity-80">
        <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
      </span>
    );
  }
  if (status === "delivered") {
    // Double tick gray — llegó al teléfono del destinatario
    return (
      <span title="Entregado" className="inline-flex items-center">
        <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
        <Check className="w-3.5 h-3.5 -ml-2" strokeWidth={2.5} />
      </span>
    );
  }
  if (status === "read") {
    // Double tick teal — leído por el destinatario
    return (
      <span title="Leído" className="inline-flex items-center text-sky-300">
        <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
        <Check className="w-3.5 h-3.5 -ml-2" strokeWidth={2.5} />
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span title="Error al enviar">
        <AlertCircle className="w-3 h-3 text-red-300" />
      </span>
    );
  }
  // Default for legacy messages without status — single tick
  return (
    <span title="Enviado" className="inline-flex items-center opacity-60">
      <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
    </span>
  );
}

type ActionType = "task" | "pipeline" | "delete" | null;

// ─── Date helpers ─────────────────────────────────────────────────────────────
/** Returns a human-readable relative label for a message timestamp.
 *  Same day  → "14:32"
 *  Yesterday → "ayer · 14:32"
 *  2-6 days  → "hace 3 días · 14:32"
 *  1-4 weeks → "hace 2 sem · 14:32"
 *  1-11 mo   → "hace 2 meses · 14:32"
 *  ≥ 1 year  → "14 jul 2023"
 */
function msgRelativeTime(date: Date): string {
  const now = new Date();
  const diff = differenceInCalendarDays(now, date);
  const time = format(date, "HH:mm", { locale: es });
  if (diff === 0) return time;
  if (diff === 1) return `ayer · ${time}`;
  if (diff < 7) return `hace ${diff} días · ${time}`;
  if (diff < 30) {
    const w = Math.floor(diff / 7);
    return `hace ${w} sem · ${time}`;
  }
  if (diff < 365) {
    const mo = Math.floor(diff / 30);
    return `hace ${mo} ${mo === 1 ? "mes" : "meses"} · ${time}`;
  }
  return format(date, "d MMM yyyy", { locale: es });
}

/** Label for the floating day-separator pill. */
function dayLabel(date: Date): string {
  const now = new Date();
  const diff = differenceInCalendarDays(now, date);
  if (diff === 0) return "Hoy";
  if (diff === 1) return "Ayer";
  if (diff < 7) return format(date, "EEEE d MMM", { locale: es });
  if (diff < 365) return format(date, "d 'de' MMMM", { locale: es });
  return format(date, "d MMM yyyy", { locale: es });
}

// ─── Day separator pill ───────────────────────────────────────────────────────
function DateSeparator({ date }: { date: Date }) {
  return (
    <div className="flex items-center justify-center my-2 pointer-events-none select-none">
      <span className="text-[11px] font-medium text-muted-foreground bg-white/90 border border-border/50 shadow-sm backdrop-blur-sm px-3 py-[3px] rounded-full capitalize">
        {dayLabel(date)}
      </span>
    </div>
  );
}

// ─── Emoji reaction helpers ──────────────────────────────────────────────────
const DEFAULT_REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
const REACTION_STORAGE_KEY = "wa_recent_reactions";

function getRecentEmojis(): string[] {
  try {
    const stored = localStorage.getItem(REACTION_STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed.slice(0, 6);
    }
  } catch {}
  return DEFAULT_REACTION_EMOJIS;
}

function recordRecentEmoji(emoji: string) {
  try {
    const recent = getRecentEmojis().filter(e => e !== emoji);
    recent.unshift(emoji);
    localStorage.setItem(REACTION_STORAGE_KEY, JSON.stringify(recent.slice(0, 6)));
  } catch {}
}

// ─── Reaction quick-bar (appears on hover) ───────────────────────────────────
function ReactionBar({ onReact }: { onReact: (emoji: string) => void }) {
  const [open, setOpen] = useState(false);
  const [showPicker, setShowPicker] = useState(false);

  function close() { setOpen(false); setShowPicker(false); }
  function pick(emoji: string) { onReact(emoji); recordRecentEmoji(emoji); close(); }

  return (
    <Popover open={open} onOpenChange={(v) => { setOpen(v); if (!v) setShowPicker(false); }}>
      <PopoverTrigger asChild>
        <button
          className="p-1 rounded-lg text-muted-foreground hover:text-amber-500 hover:bg-amber-50 transition-colors"
          title="Reaccionar"
        >
          <Smile className="w-4 h-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="center"
        className="w-auto p-1.5"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        {!showPicker ? (
          <div className="flex items-center gap-0.5">
            {getRecentEmojis().map((emoji) => (
              <button
                key={emoji}
                onClick={() => pick(emoji)}
                className="text-xl leading-none w-8 h-8 flex items-center justify-center rounded-lg hover:bg-muted transition-transform hover:scale-125"
                title={emoji}
              >
                {emoji}
              </button>
            ))}
            <button
              onClick={() => setShowPicker(true)}
              className="w-8 h-8 flex items-center justify-center rounded-lg bg-muted hover:bg-muted/70 text-muted-foreground transition-colors ml-0.5"
              title="Más emojis"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <EmojiPicker
            onEmojiClick={(data: EmojiClickData) => pick(data.emoji)}
            height={350}
            width={300}
            theme={Theme.AUTO}
            searchPlaceholder="Buscar emoji…"
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

// ─── Reaction badges displayed below the bubble ───────────────────────────────
function ReactionBubbles({ reactions, isInbound }: { reactions: Reaction[]; isInbound: boolean }) {
  const active = reactions.filter(r => r.emoji);
  if (!active.length) return null;

  const groups: Record<string, number> = {};
  for (const r of active) groups[r.emoji] = (groups[r.emoji] ?? 0) + 1;
  const entries = Object.entries(groups);

  return (
    <div className={`flex flex-wrap gap-1 mt-0.5 ${isInbound ? "" : "justify-end"}`}>
      {entries.map(([emoji, count]) => (
        <span
          key={emoji}
          className="inline-flex items-center gap-0.5 bg-white border border-border/70 rounded-full px-1.5 py-0.5 text-sm shadow-sm select-none"
        >
          {emoji}
          {count > 1 && <span className="text-[10px] text-muted-foreground font-medium ml-0.5">{count}</span>}
        </span>
      ))}
    </div>
  );
}

// ─── Message bubble (memoized) ───────────────────────────────────────────────
// The message list can grow into the hundreds; memoizing each bubble keeps
// unrelated re-renders (typing, dropdowns, etc.) from re-rendering every row.
const MessageBubble = memo(function MessageBubble({
  msg, conversationId, isDeleting, onDelete, onCreateTask, onCreatePipeline, onPreview, onForward, onReact,
}: {
  msg: Msg; conversationId: number; isDeleting: boolean; onDelete: () => void;
  onCreateTask: (m: Msg) => void; onCreatePipeline: (m: Msg) => void;
  onPreview: (m: Msg) => void; onForward: (m: Msg) => void;
  onReact: (m: Msg, emoji: string) => void;
}) {
  const isInbound = msg.direction === "inbound";
  const m = msg;
  const msgStatus = m.status;
  const isPending = msgStatus === "pending";
  const kind = m.mediaType && m.mediaType !== "text" ? m.mediaType : null;
  const mimeType = m.mediaMimeType ?? "";
  return (
    <div className={`group flex items-end gap-2 msg-enter ${isInbound ? "justify-start" : "justify-end"}`}>
      {!isInbound && (
        <MsgActions msg={m} isDeleting={isDeleting}
          onDelete={onDelete}
          onCreateTask={() => onCreateTask(m)}
          onCreatePipeline={() => onCreatePipeline(m)}
          onForward={() => onForward(m)}
          onReact={(emoji) => onReact(m, emoji)}
        />
      )}
      <div className={`max-w-[78%] flex flex-col ${isInbound ? "items-start" : "items-end"}`}>
      <div className={`w-full rounded-2xl shadow-sm transition-opacity ${isDeleting ? "opacity-40" : "opacity-100"} ${kind === "image" || kind === "sticker" ? "overflow-hidden p-0" : "px-4 py-2.5"} ${isInbound
          ? "bg-white border border-border text-foreground rounded-tl-sm"
          : isPending
            ? "bg-amber-400/90 text-white rounded-tr-sm"
            : "bg-primary text-primary-foreground rounded-tr-sm"}`}>

        {/* ── Image ── */}
        {(kind === "image" || kind === "sticker") && m.mediaData ? (
          <div>
            <img
              src={`data:${mimeType || "image/jpeg"};base64,${m.mediaData}`}
              alt={m.mediaName ?? "imagen"}
              className="max-w-[280px] max-h-[320px] object-cover rounded-2xl block cursor-pointer"
              loading="lazy"
              onClick={() => onPreview({ ...m, conversationId } as Msg)}
            />
            {m.content && !m.content.startsWith("[") && (
              <p className={`text-sm whitespace-pre-wrap break-words [overflow-wrap:anywhere] px-3 pt-2 pb-1 ${isInbound ? "text-foreground" : "text-primary-foreground"}`}>{m.content}</p>
            )}
          </div>
        ) : kind === "image" && !m.mediaData ? (
          <div className="flex items-center gap-2 text-sm py-1">
            <Image className="w-5 h-5 opacity-60 flex-shrink-0" />
            <span className="opacity-70">Imagen (no disponible)</span>
          </div>

        /* ── Audio / Voice note ── */
        ) : kind === "audio" && m.mediaData ? (
          <div className="py-1 flex items-center gap-1.5">
            <audio controls className="max-w-[230px] h-8"
              src={`data:${mimeType || "audio/ogg"};base64,${m.mediaData}`} />
            <button
              type="button"
              title="Reenviar / opciones"
              className="opacity-60 hover:opacity-100 flex-shrink-0"
              onClick={() => onPreview({ ...m, conversationId } as Msg)}
            >
              <MoreVertical className="w-4 h-4" />
            </button>
          </div>
        ) : kind === "audio" && !m.mediaData ? (
          <div className="flex items-center gap-2 text-sm py-1">
            <Volume2 className="w-5 h-5 opacity-60 flex-shrink-0" />
            <span className="opacity-70">Audio (no disponible)</span>
          </div>

        /* ── Document ── */
        ) : kind === "document" ? (
          <div
            className="flex items-center gap-2.5 py-1 min-w-[180px] cursor-pointer"
            onClick={() => m.mediaData && onPreview({ ...m, conversationId } as Msg)}
          >
            <File className="w-8 h-8 opacity-70 flex-shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{m.mediaName ?? "Documento"}</p>
              {m.mediaData ? (
                <span className={`text-[11px] underline ${isInbound ? "text-primary" : "text-primary-foreground/80"}`}>
                  Ver / descargar
                </span>
              ) : (
                <span className="text-[11px] opacity-60">No disponible</span>
              )}
            </div>
          </div>

        /* ── Video ── */
        ) : kind === "video" ? (
          <div className="flex items-center gap-2 text-sm py-1">
            <FileText className="w-5 h-5 opacity-60 flex-shrink-0" />
            <span className="opacity-70">Video recibido</span>
          </div>

        /* ── Contact ── */
        ) : kind === "contact" ? (
          <div className={kind === "contact" ? "-mx-4 -my-2.5" : ""}>
            <ContactCard
              contacts={parseContactData(m.mediaData)}
              conversationId={conversationId}
              isInbound={isInbound}
            />
          </div>

        /* ── Text (default) ── */
        ) : (
          <p className="text-sm whitespace-pre-wrap leading-relaxed break-words [overflow-wrap:anywhere]">{msg.content}</p>
        )}

        {/* Footer: relative timestamp + indicators */}
        <div className={`text-[10px] mt-1 flex items-center gap-1.5 ${kind === "image" || kind === "sticker" ? "px-3 pb-2" : ""} ${isInbound ? "text-muted-foreground" : "text-primary-foreground/70"}`}>
          {msgRelativeTime(new Date(msg.sentAt))}
          {m.aiGenerated && (
            <><span>•</span><Bot className="w-3 h-3" /><span>IA</span></>
          )}
          {!isInbound && <MsgStatusIcon status={msgStatus} />}
        </div>
      </div>{/* /bubble */}
      <ReactionBubbles reactions={m.reactions ?? []} isInbound={isInbound} />
      </div>{/* /wrapper flex-col */}
      {isInbound && (
        <MsgActions msg={m} isDeleting={isDeleting}
          onDelete={onDelete}
          onCreateTask={() => onCreateTask(m)}
          onCreatePipeline={() => onCreatePipeline(m)}
          onForward={() => onForward(m)}
          onReact={(emoji) => onReact(m, emoji)}
        />
      )}
    </div>
  );
});

// ─── Analyze Panel ─────────────────────────────────────────────────────────────
interface DeepAnalysis {
  /** What kind of action the AI recommends */
  actionType?: "task" | "calendar_event" | "info_only";
  /** Free-text recommendation returned when actionType === "info_only" */
  recommendation?: string;
  nextAction: string;
  suggestedDate: string | null;
  /** ISO datetime string (YYYY-MM-DDTHH:mm) when actionType === "calendar_event" */
  suggestedDateTime?: string | null;
  closeProbability: "alta" | "media" | "baja";
  risks: string[];
  nextStep: string;
  task: {
    title: string;
    description: string;
    dueAt: string | null;
    priority: "high" | "medium" | "low";
    type: string;
    motif: string;
  } | null;
  explanation: string;
}

const PROB_STYLE: Record<string, { bg: string; text: string; label: string }> = {
  alta:  { bg: "bg-emerald-50 border-emerald-200", text: "text-emerald-700", label: "Alta" },
  media: { bg: "bg-amber-50 border-amber-200",    text: "text-amber-700",   label: "Media" },
  baja:  { bg: "bg-rose-50 border-rose-200",       text: "text-rose-700",    label: "Baja" },
};
const TASK_TYPES = [
  { value: "call_client",    label: "Llamar cliente" },
  { value: "send_quote",     label: "Enviar cotización" },
  { value: "send_catalog",   label: "Enviar catálogo / ficha técnica" },
  { value: "send_invoice",   label: "Enviar factura / remito" },
  { value: "send_docs",      label: "Enviar documentación" },
  { value: "schedule_visit", label: "Coordinar visita / reunión" },
  { value: "wait_response",  label: "Esperar respuesta" },
  { value: "follow_up",      label: "Seguimiento / Recontactar" },
  { value: "other",          label: "Otro" },
];

/** Map task type → calendarEventType label expected by CalendarSyncBanner */
function taskTypeToCalendarEventType(taskType: string): string {
  const map: Record<string, string> = {
    call_client: "llamada",
    schedule_visit: "visita",
    send_quote: "seguimiento",
    send_catalog: "seguimiento",
    send_invoice: "seguimiento",
    send_docs: "seguimiento",
    wait_response: "seguimiento",
    follow_up: "seguimiento",
    other: "seguimiento",
    reunión: "reunión",
    entrega: "entrega",
  };
  return map[taskType] ?? "seguimiento";
}

function AnalyzePanel({
  result, conversationId, clientName, onClose, onSaved,
}: {
  result: DeepAnalysis;
  conversationId: number;
  clientName?: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const actionType = result.actionType ?? "task";

  const [title, setTitle]       = useState(result.task?.title ?? "");
  const [description, setDesc]  = useState(result.task?.description ?? "");
  const [dueAt, setDueAt]       = useState(result.task?.dueAt ? result.task.dueAt.substring(0, 10) : "");
  // datetime-local value for calendar_event (YYYY-MM-DDTHH:mm)
  const [dateTimeInput, setDateTimeInput] = useState<string>(
    result.suggestedDateTime ? result.suggestedDateTime.substring(0, 16) : "",
  );
  const [priority, setPriority] = useState<"high" | "medium" | "low">(result.task?.priority ?? "medium");
  const [type, setType]         = useState(result.task?.type ?? "seguimiento");
  const [saving, setSaving]     = useState(false);
  const [duplicate, setDuplicate] = useState<{ id: number; title: string; status: string; dueAt: string | null } | null>(null);
  const [saved, setSaved]       = useState(false);

  // IA desconectada — show a minimal dialog instead of the full analysis panel
  if ((result as any)._aiDisconnected) {
    return (
      <Dialog open onOpenChange={onClose}>
        <DialogContent className="max-w-sm p-6 text-center space-y-4">
          <div className="flex flex-col items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center">
              <Sparkles className="w-5 h-5 text-muted-foreground" />
            </div>
            <div>
              <p className="text-sm font-medium text-foreground">IA fuera de servicio</p>
              <p className="text-xs text-muted-foreground mt-1">
                Configurá un proveedor de IA en Ajustes → Configurar IA para habilitar el análisis comercial.
              </p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={onClose} className="w-full">Cerrar</Button>
        </DialogContent>
      </Dialog>
    );
  }

  // info_only — no action needed, just show the recommendation
  if (actionType === "info_only") {
    return (
      <Dialog open onOpenChange={onClose}>
        <DialogContent className="max-w-sm p-6 space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Sparkles className="w-5 h-5 text-primary" />
              Análisis
            </DialogTitle>
          </DialogHeader>
          <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 space-y-2">
            <p className="text-[11px] font-semibold text-primary/70 uppercase tracking-wide">
              💬 Observación
            </p>
            <p className="text-sm text-foreground leading-relaxed">
              {result.recommendation || result.nextAction || "Sin acciones pendientes en los mensajes visibles."}
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            Los mensajes visibles no contienen tareas ni eventos pendientes.
          </p>
          <Button variant="outline" size="sm" onClick={onClose} className="w-full">Cerrar</Button>
        </DialogContent>
      </Dialog>
    );
  }

  const doSave = async (opts: { force?: boolean; overwrite?: boolean } = {}) => {
    setSaving(true);
    setDuplicate(null);
    try {
      // For calendar_event, use the datetime input as dueAt
      const effectiveDueAt = actionType === "calendar_event"
        ? (dateTimeInput || null)
        : (dueAt || null);
      const res = await apiFetch(`/conversations/${conversationId}/analyze/save-task`, {
        method: "POST",
        body: JSON.stringify({
          title, description, dueAt: effectiveDueAt, priority, type,
          motif: result.task?.motif ?? "",
          force: opts.force ?? false,
          overwrite: opts.overwrite ?? false,
        }),
      });
      if (res.duplicate) {
        setDuplicate(res.duplicate);
      } else {
        setSaved(true);
        onSaved();
        // For calendar_event: fire the CalendarSyncBanner via the existing DOM event
        if (actionType === "calendar_event" && res.task?.id && effectiveDueAt) {
          window.dispatchEvent(new CustomEvent("calendar:eligible", {
            detail: {
              taskId: res.task.id,
              title: res.task.title ?? title,
              calendarEventType: taskTypeToCalendarEventType(type),
              dueAt: effectiveDueAt,
              clientName: clientName ?? null,
            },
          }));
        }
      }
    } finally {
      setSaving(false);
    }
  };

  const prob = PROB_STYLE[result.closeProbability] ?? PROB_STYLE.media;

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto p-0">
        {/* Header */}
        <div className="px-6 pt-6 pb-4 border-b border-border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              {actionType === "calendar_event"
                ? <><CalendarPlus className="w-5 h-5 text-emerald-600" />Evento detectado — proponer agenda</>
                : <><Sparkles className="w-5 h-5 text-primary" />Análisis comercial</>
              }
            </DialogTitle>
          </DialogHeader>
        </div>

        <div className="px-6 py-5 space-y-5">

          {/* ── Commercial Intelligence Grid ─────────────────────────────── */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">

            {/* Próxima acción + fecha */}
            <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-2">
              <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
                📌 Próxima acción
              </p>
              <p className="text-sm font-medium text-foreground leading-snug">{result.nextAction}</p>
              {result.suggestedDate && (
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-1">
                  <Clock className="w-3.5 h-3.5" />
                  {new Date(result.suggestedDate + "T00:00:00").toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" })}
                </div>
              )}
            </div>

            {/* Probabilidad de cierre */}
            <div className={`rounded-xl border p-4 space-y-2 ${prob.bg}`}>
              <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
                🎯 Probabilidad de cierre
              </p>
              <p className={`text-2xl font-bold ${prob.text}`}>{prob.label}</p>
            </div>

            {/* Riesgos */}
            {result.risks.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-2 sm:col-span-2">
                <p className="text-[11px] font-semibold text-amber-700 uppercase tracking-wide">
                  ⚠️ Riesgos detectados
                </p>
                <ul className="space-y-1">
                  {result.risks.map((r, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm text-amber-800">
                      <span className="mt-0.5 w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                      {r}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Siguiente paso */}
            {result.nextStep && (
              <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 space-y-2 sm:col-span-2">
                <p className="text-[11px] font-semibold text-primary/70 uppercase tracking-wide">
                  💡 Siguiente paso recomendado
                </p>
                <p className="text-sm text-foreground leading-relaxed">{result.nextStep}</p>
              </div>
            )}
          </div>

          {/* ── Divider ──────────────────────────────────────────────────── */}
          <div className="relative">
            <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-border" /></div>
            <div className="relative flex justify-center">
              <span className="bg-background px-3 text-[11px] text-muted-foreground font-medium uppercase tracking-wide">
                {actionType === "calendar_event" ? "Evento a agendar" : "Tarea sugerida"}
              </span>
            </div>
          </div>

          {/* ── Editable Task Form ────────────────────────────────────────── */}
          <div className="space-y-3">
            <div>
              <Label className="mb-1.5 block text-xs">Título *</Label>
              <Input value={title} onChange={e => setTitle(e.target.value)} className="text-sm" />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Descripción / notas</Label>
              <Textarea value={description} onChange={e => setDesc(e.target.value)}
                rows={3} className="text-sm resize-none" />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                {actionType === "calendar_event" ? (
                  <>
                    <Label className="mb-1.5 block text-xs">Fecha y hora del evento *</Label>
                    <Input
                      type="datetime-local"
                      value={dateTimeInput}
                      onChange={e => setDateTimeInput(e.target.value)}
                      className="text-sm"
                    />
                  </>
                ) : (
                  <>
                    <Label className="mb-1.5 block text-xs">Fecha sugerida</Label>
                    <Input type="date" value={dueAt} onChange={e => setDueAt(e.target.value)} className="text-sm" />
                  </>
                )}
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Prioridad</Label>
                <select value={priority} onChange={e => setPriority(e.target.value as any)}
                  className="w-full text-sm border border-border rounded-lg px-2.5 py-2 bg-background focus:outline-none focus:ring-1 focus:ring-primary">
                  <option value="high">Alta</option>
                  <option value="medium">Media</option>
                  <option value="low">Baja</option>
                </select>
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Tipo</Label>
                <select value={type} onChange={e => setType(e.target.value)}
                  className="w-full text-sm border border-border rounded-lg px-2.5 py-2 bg-background focus:outline-none focus:ring-1 focus:ring-primary">
                  {TASK_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </div>
            </div>

            {/* Explanation quote */}
            {result.explanation && (
              <div className="rounded-lg bg-muted/50 border border-border px-4 py-3 text-xs text-muted-foreground italic leading-relaxed">
                {result.explanation}
              </div>
            )}
          </div>

          {/* ── Duplicate warning ─────────────────────────────────────────── */}
          {duplicate && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-3">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-sm text-amber-800">
                  <p className="font-medium">Ya existe una tarea pendiente para esta conversación:</p>
                  <p className="mt-1 text-amber-700">"{duplicate.title}"
                    {duplicate.dueAt && ` — vence ${new Date(duplicate.dueAt).toLocaleDateString("es-AR")}`}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => setDuplicate(null)}
                  className="text-xs border-amber-300 text-amber-700 hover:bg-amber-100">
                  Cancelar
                </Button>
                <Button size="sm" onClick={() => doSave({ overwrite: true })} disabled={saving}
                  className="text-xs bg-blue-600 hover:bg-blue-700 text-white">
                  {saving ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : null}
                  Sobrescribir
                </Button>
                <Button size="sm" onClick={() => doSave({ force: true })} disabled={saving}
                  className="text-xs bg-amber-500 hover:bg-amber-600 text-white">
                  {saving ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : null}
                  Crear de todas formas
                </Button>
              </div>
            </div>
          )}

          {/* ── Success state ─────────────────────────────────────────────── */}
          {saved && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <p className="text-sm text-emerald-800 font-medium">Tarea guardada correctamente</p>
            </div>
          )}
        </div>

        {/* ── Footer ───────────────────────────────────────────────────────── */}
        <div className="px-6 py-4 border-t border-border flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} className="text-sm">
            {saved ? "Cerrar" : "Cancelar"}
          </Button>
          {!saved && !duplicate && (
            <Button onClick={() => doSave()} disabled={!title.trim() || saving} className="text-sm">
              {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CheckSquare className="w-4 h-4 mr-2" />}
              Guardar tarea
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Quick Task Modal ──────────────────────────────────────────────────────────
function QuickTaskModal({
  msg, conversationId, clientId, contactName, onClose, onCreated,
}: {
  msg: Msg; conversationId: number; clientId?: number | null;
  contactName: string; onClose: () => void; onCreated: () => void;
}) {
  const [title, setTitle] = useState(`Seguimiento — ${contactName}`);
  const [priority, setPriority] = useState<"high" | "medium" | "low">("medium");
  const [type, setType] = useState("other");
  const createTask = useCreateTask();

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CheckSquare className="w-5 h-5 text-primary" />Crear tarea desde mensaje
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="p-3 bg-muted/50 rounded-lg border border-border text-sm text-muted-foreground line-clamp-3 italic">
            "{msg.content.substring(0, 200)}{msg.content.length > 200 ? "…" : ""}"
          </div>
          <div>
            <Label className="mb-1.5 block">Título *</Label>
            <Input value={title} onChange={e => setTitle(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5 block">Prioridad</Label>
              <select value={priority} onChange={e => setPriority(e.target.value as any)}
                className="w-full text-sm border border-border rounded-lg px-3 py-2 bg-background focus:outline-none focus:ring-1 focus:ring-primary">
                <option value="high">Alta</option>
                <option value="medium">Media</option>
                <option value="low">Baja</option>
              </select>
            </div>
            <div>
              <Label className="mb-1.5 block">Tipo</Label>
              <select value={type} onChange={e => setType(e.target.value)}
                className="w-full text-sm border border-border rounded-lg px-3 py-2 bg-background focus:outline-none focus:ring-1 focus:ring-primary">
                <option value="send_quote">Enviar cotización</option>
                <option value="call_client">Llamar cliente</option>
                <option value="send_catalog">Enviar catálogo</option>
                <option value="consult_factory">Consultar fábrica</option>
                <option value="wait_response">Esperar respuesta</option>
                <option value="consult_stock">Consultar stock</option>
                <option value="other">Otro</option>
              </select>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={() => createTask.mutate(
            { data: { title, priority, type: type as any, conversationId, clientId: clientId ?? undefined, description: msg.content.substring(0, 500) } },
            { onSuccess: () => { onCreated(); onClose(); } },
          )} disabled={!title.trim() || createTask.isPending}>
            {createTask.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            Crear tarea
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Quick Pipeline Modal ──────────────────────────────────────────────────────
function QuickPipelineModal({
  msg, clientId, contactName, onClose, onCreated, onNeedClient,
}: {
  msg: Msg; clientId?: number | null; contactName: string;
  onClose: () => void; onCreated: () => void; onNeedClient: () => void;
}) {
  const [title, setTitle] = useState(`Oportunidad — ${contactName}`);
  const [value, setValue] = useState("");
  const [stage, setStage] = useState("prospect");
  const [product, setProduct] = useState("");
  const [saving, setSaving] = useState(false);

  // If no client, show a warning before the form
  if (!clientId) {
    return (
      <Dialog open onOpenChange={onClose}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-600">
              <AlertTriangle className="w-5 h-5" />Se requiere cliente CRM
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground py-2">
            Para agregar una oportunidad al Pipeline necesitás primero vincular o crear el cliente CRM de esta conversación.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>Cancelar</Button>
            <Button onClick={() => { onClose(); onNeedClient(); }}>
              <UserPlus className="w-4 h-4 mr-2" />Agregar cliente primero
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  const handleCreate = async () => {
    if (!title.trim()) return;
    setSaving(true);
    try {
      await apiFetch("/pipeline", {
        method: "POST",
        body: JSON.stringify({
          title: title.trim(),
          clientId,
          stage,
          value: parseFloat(value) || 0,
          product: product.trim() || null,
          description: msg.content.substring(0, 500),
        }),
      });
      onCreated();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-primary" />Agregar al Pipeline
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="p-3 bg-muted/50 rounded-lg border border-border text-sm text-muted-foreground line-clamp-2 italic">
            "{msg.content.substring(0, 180)}{msg.content.length > 180 ? "…" : ""}"
          </div>
          <div>
            <Label className="mb-1.5 block">Título de la oportunidad *</Label>
            <Input value={title} onChange={e => setTitle(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5 block">Etapa</Label>
              <select value={stage} onChange={e => setStage(e.target.value)}
                className="w-full text-sm border border-border rounded-lg px-3 py-2 bg-background focus:outline-none focus:ring-1 focus:ring-primary">
                <option value="prospect">Prospecto</option>
                <option value="qualified">Calificado</option>
                <option value="proposal">Propuesta</option>
                <option value="negotiation">Negociación</option>
                <option value="closed_won">Ganado</option>
              </select>
            </div>
            <div>
              <Label className="mb-1.5 block">Valor estimado (USD)</Label>
              <Input type="number" min="0" value={value} onChange={e => setValue(e.target.value)} placeholder="0" />
            </div>
          </div>
          <div>
            <Label className="mb-1.5 block">Producto / Equipo</Label>
            <Input value={product} onChange={e => setProduct(e.target.value)} placeholder="Ej: Motor IEC 30HP" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={handleCreate} disabled={!title.trim() || saving}>
            {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            Crear oportunidad
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Client View Modal ─────────────────────────────────────────────────────────
// Shows the data of the client already linked to the conversation.
// Distinct from LinkClientModal which is for searching/creating clients.
function ClientViewModal({
  client, conversationId, onClose, onUnlinked, onChangeClient,
}: {
  client: any;
  conversationId: number;
  onClose: () => void;
  onUnlinked: () => void;
  onChangeClient: () => void;
}) {
  const [unlinking, setUnlinking] = useState(false);
  const [, navigate] = useLocation();

  const priorityLabel: Record<string, string> = { A: "Prioridad Alta", B: "Prioridad Media", C: "Prioridad Baja" };
  const priorityVariant: Record<string, "default" | "secondary" | "outline"> = { A: "default", B: "secondary", C: "outline" };
  const stageLabel: Record<string, string> = {
    prospect: "Prospecto", active: "Activo", inactive: "Inactivo", churned: "Perdido",
  };

  const handleUnlink = async () => {
    if (!confirm("¿Desvincular este cliente de la conversación?")) return;
    setUnlinking(true);
    try {
      await apiFetch(`/conversations/${conversationId}`, {
        method: "PATCH",
        body: JSON.stringify({ clientId: null }),
      });
      onUnlinked();
      onClose();
    } finally { setUnlinking(false); }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-sm p-0 overflow-hidden">
        {/* Header with avatar */}
        <div className="bg-primary/5 px-6 pt-6 pb-4 border-b border-border">
          <div className="flex items-start gap-4">
            <ClientAvatar
              name={client.name}
              company={client.company}
              profilePicUrl={(client as any).profilePicUrl}
              size="md"
            />
            <div className="min-w-0 flex-1 pt-1">
              <h2 className="font-bold text-base leading-tight truncate">{client.name}</h2>
              {client.company && (
                <p className="text-sm text-muted-foreground font-medium truncate mt-0.5">{client.company}</p>
              )}
              <div className="flex gap-1.5 mt-2 flex-wrap">
                {client.priority && (
                  <Badge variant={priorityVariant[client.priority] ?? "outline"} className="text-[10px] h-4 px-1.5">
                    {priorityLabel[client.priority] ?? client.priority}
                  </Badge>
                )}
                {client.stage && (
                  <Badge variant="outline" className="text-[10px] h-4 px-1.5 capitalize">
                    {stageLabel[client.stage] ?? client.stage}
                  </Badge>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Contact info */}
        <div className="px-6 py-4 space-y-2.5">
          {client.phone && (
            <div className="flex items-center gap-2.5 text-sm">
              <Phone className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
              <span className="text-foreground">{client.phone}</span>
            </div>
          )}
          {client.email && (
            <div className="flex items-center gap-2.5 text-sm">
              <Mail className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
              <span className="truncate text-foreground">{client.email}</span>
            </div>
          )}
          {client.position && (
            <div className="flex items-center gap-2.5 text-sm">
              <Briefcase className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
              <span className="truncate text-foreground">{client.position}</span>
            </div>
          )}
          {client.province && (
            <div className="flex items-center gap-2.5 text-sm">
              <MapPin className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
              <span className="truncate text-foreground">{client.province}</span>
            </div>
          )}
          {client.notes && (
            <div className="mt-3 p-3 bg-muted/50 rounded-lg text-xs text-muted-foreground leading-relaxed">
              {client.notes}
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="px-6 pb-5 pt-1 flex flex-col gap-2 border-t border-border mt-1">
          <Button
            className="w-full justify-center gap-2"
            onClick={() => { onClose(); navigate(`/clients/${client.id}`); }}
          >
            <ExternalLink className="w-4 h-4" />
            Ver perfil completo
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" className="flex-1 text-xs gap-1.5" onClick={() => { onClose(); onChangeClient(); }}>
              <Link2 className="w-3.5 h-3.5" />
              Cambiar cliente
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="flex-1 text-xs gap-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/5"
              onClick={handleUnlink}
              disabled={unlinking}
            >
              {unlinking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Unlink className="w-3.5 h-3.5" />}
              Desvincular
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Create / Link Client Modal ────────────────────────────────────────────────
function LinkClientModal({
  conversationId, contactName, contactPhone, onClose, onLinked,
}: {
  conversationId: number; contactName: string; contactPhone: string;
  onClose: () => void; onLinked: () => void;
}) {
  const [tab, setTab] = useState<"create" | "link">("link");
  const { data: clients } = useListClients();
  const createClient = useCreateClient();
  const [name, setName] = useState(contactName);
  const [company, setCompany] = useState("");
  const [phone, setPhone] = useState(contactPhone);
  const [search, setSearch] = useState("");
  const [selectedClientId, setSelectedClientId] = useState<number | null>(null);
  const [linking, setLinking] = useState(false);

  // Sort and filter by empresa (primary) then name (secondary)
  const filtered = (clients ?? [])
    .filter((c: any) => {
      const q = search.toLowerCase();
      return (
        (c.company ?? "").toLowerCase().includes(q) ||
        (c.name ?? "").toLowerCase().includes(q)
      );
    })
    .sort((a: any, b: any) => {
      const ea = (a.company ?? "").toLowerCase();
      const eb = (b.company ?? "").toLowerCase();
      if (ea && !eb) return -1;
      if (!ea && eb) return 1;
      return ea.localeCompare(eb) || (a.name ?? "").localeCompare(b.name ?? "");
    });

  const handleCreate = () => {
    createClient.mutate(
      { data: { name, company, phone, priority: "B", stage: "prospect" } },
      {
        onSuccess: async (newClient: any) => {
          await apiFetch(`/conversations/${conversationId}`, {
            method: "PATCH",
            body: JSON.stringify({ clientId: newClient.id }),
          });
          onLinked(); onClose();
        },
      },
    );
  };

  const handleLink = async () => {
    if (!selectedClientId) return;
    setLinking(true);
    try {
      await apiFetch(`/conversations/${conversationId}`, {
        method: "PATCH",
        body: JSON.stringify({ clientId: selectedClientId }),
      });
      onLinked(); onClose();
    } finally { setLinking(false); }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserPlus className="w-5 h-5 text-primary" />Vincular contacto a empresa
          </DialogTitle>
        </DialogHeader>
        <div className="flex border-b border-border mb-4">
          {(["link", "create"] as const).map(t => (
            <button key={t} onClick={() => setTab(t)}
              className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${tab === t ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
              {t === "link" ? "Vincular a empresa existente" : "Crear empresa nueva"}
            </button>
          ))}
        </div>

        {tab === "link" ? (
          <div className="space-y-3">
            {/* Search input */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
              <Input
                value={search}
                onChange={e => { setSearch(e.target.value); setSelectedClientId(null); }}
                placeholder="Buscar por empresa o nombre…"
                className="pl-9"
                autoFocus
              />
            </div>

            {/* Results list */}
            <div className="border border-border rounded-lg overflow-hidden max-h-56 overflow-y-auto">
              {filtered.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-6">
                  {search ? "Sin coincidencias" : "No hay empresas registradas"}
                </p>
              ) : (
                filtered.map((c: any) => (
                  <button
                    key={c.id}
                    onClick={() => setSelectedClientId(c.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-left transition-colors border-b border-border last:border-0 ${
                      selectedClientId === c.id
                        ? "bg-primary/10 border-primary/20"
                        : "hover:bg-muted/50"
                    }`}
                  >
                    <ClientAvatar
                      name={c.name}
                      company={c.company}
                      profilePicUrl={c.profilePicUrl}
                      size="sm"
                      selected={selectedClientId === c.id}
                    />
                    <div className="flex-1 min-w-0">
                      {/* Empresa es el dato principal */}
                      <p className="text-sm font-semibold truncate text-foreground">
                        {c.company || <span className="text-muted-foreground italic">Sin empresa</span>}
                      </p>
                      {/* Nombre es el dato secundario */}
                      <p className="text-xs text-muted-foreground truncate">{c.name}</p>
                    </div>
                    {selectedClientId === c.id && (
                      <div className="w-4 h-4 rounded-full bg-primary flex items-center justify-center flex-shrink-0">
                        <svg width="8" height="6" viewBox="0 0 8 6" fill="none">
                          <path d="M1 3L3 5L7 1" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                        </svg>
                      </div>
                    )}
                  </button>
                ))
              )}
            </div>

            <DialogFooter className="mt-2">
              <Button variant="outline" onClick={onClose}>Cancelar</Button>
              <Button onClick={handleLink} disabled={!selectedClientId || linking}>
                {linking && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}Vincular
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-3">
            <div><Label className="mb-1.5 block">Nombre del contacto *</Label><Input value={name} onChange={e => setName(e.target.value)} /></div>
            <div><Label className="mb-1.5 block">Empresa / Razón social</Label><Input value={company} onChange={e => setCompany(e.target.value)} placeholder="Ej: Cruzzolin S.A." /></div>
            <div><Label className="mb-1.5 block">Teléfono</Label><Input value={phone} onChange={e => setPhone(e.target.value)} /></div>
            <DialogFooter className="mt-2">
              <Button variant="outline" onClick={onClose}>Cancelar</Button>
              <Button onClick={handleCreate} disabled={!name.trim() || createClient.isPending}>
                {createClient.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}Crear y vincular
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ─── New Outbound Conversation Modal ─────────────────────────────────────────
function NewConversationModal({
  onClose, onCreated,
}: {
  onClose: () => void;
  onCreated: (conversationId: number) => void;
}) {
  const { data: clients } = useListClients();
  const [tab, setTab] = useState<"client" | "manual">("client");

  // ── Tab: saved client ──────────────────────────────────────────────────────
  const [clientSearch, setClientSearch] = useState("");
  const [selectedClient, setSelectedClient] = useState<any>(null);

  // ── Tab: new number ────────────────────────────────────────────────────────
  const [manualPhone, setManualPhone] = useState("");
  const [manualName, setManualName] = useState("");          // contact name (required)
  const [manualCompany, setManualCompany] = useState("");    // company (optional, with autocomplete)
  const [showCompanyDrop, setShowCompanyDrop] = useState(false);
  const companyRef = useRef<HTMLDivElement>(null);

  // ── Shared ─────────────────────────────────────────────────────────────────
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  // Unique sorted company names from existing clients (for autocomplete)
  const allCompanies = useMemo(() => {
    const seen = new Set<string>();
    return (clients ?? [])
      .map((c: any) => c.company as string | undefined)
      .filter((co): co is string => !!co)
      .filter(co => { const k = co.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => a.localeCompare(b));
  }, [clients]);

  const companyMatches = useMemo(() =>
    allCompanies.filter(co => co.toLowerCase().includes(manualCompany.toLowerCase())),
    [allCompanies, manualCompany],
  );

  // Close company dropdown on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (companyRef.current && !companyRef.current.contains(e.target as Node)) {
        setShowCompanyDrop(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  // ── Filtered & sorted saved clients ───────────────────────────────────────
  const filteredClients = (clients ?? [])
    .filter((c: any) => {
      const q = clientSearch.toLowerCase();
      return (
        (c.company ?? "").toLowerCase().includes(q) ||
        (c.name ?? "").toLowerCase().includes(q) ||
        (c.phone ?? "").includes(q)
      );
    })
    .sort((a: any, b: any) => {
      const ea = (a.company ?? "").toLowerCase();
      const eb = (b.company ?? "").toLowerCase();
      if (ea && !eb) return -1;
      if (!ea && eb) return 1;
      return ea.localeCompare(eb) || (a.name ?? "").localeCompare(b.name ?? "");
    });

  const canSend =
    message.trim().length > 0 &&
    (tab === "client"
      ? !!selectedClient?.phone
      : manualPhone.replace(/\D/g, "").length >= 7 && manualName.trim().length > 0);

  const handleSend = async () => {
    if (!canSend) return;
    setSending(true);
    setError("");
    try {
      const payload =
        tab === "client"
          ? {
              phone: selectedClient.phone,
              contactName: selectedClient.name,
              company: selectedClient.company || undefined,
              message: message.trim(),
              clientId: selectedClient.id,
            }
          : {
              phone: manualPhone.trim(),
              contactName: manualName.trim(),
              company: manualCompany.trim() || undefined,
              message: message.trim(),
            };

      const result = await apiFetch("/conversations/start", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      onCreated(result.conversationId);
      onClose();
    } catch (e: any) {
      setError(e.message ?? "Error al enviar");
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Plus className="w-5 h-5 text-primary" />Nueva conversación
          </DialogTitle>
        </DialogHeader>

        {/* Tabs */}
        <div className="flex border-b border-border mb-1">
          {([
            { key: "client", label: "Cliente guardado" },
            { key: "manual", label: "Número nuevo" },
          ] as const).map(t => (
            <button key={t.key} onClick={() => { setTab(t.key); setSelectedClient(null); }}
              className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${tab === t.key ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
              {t.label}
            </button>
          ))}
        </div>

        <div className="space-y-3 pt-1">
          {tab === "client" ? (
            <>
              {/* Search bar */}
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                <Input
                  value={clientSearch}
                  onChange={e => { setClientSearch(e.target.value); setSelectedClient(null); }}
                  placeholder="Buscar por empresa, nombre o teléfono…"
                  className="pl-9"
                  autoFocus
                />
              </div>

              {/* Client list */}
              <div className="border border-border rounded-lg overflow-hidden max-h-56 overflow-y-auto">
                {filteredClients.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-6">
                    {clientSearch ? "Sin coincidencias" : "No hay clientes registrados"}
                  </p>
                ) : (
                  filteredClients.map((c: any) => {
                    const hasPhone = !!c.phone;
                    const isSelected = selectedClient?.id === c.id;
                    return (
                      <button
                        key={c.id}
                        disabled={!hasPhone}
                        onClick={() => setSelectedClient(isSelected ? null : c)}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 text-left transition-colors border-b border-border last:border-0 ${
                          !hasPhone ? "opacity-40 cursor-not-allowed" :
                          isSelected ? "bg-primary/10" : "hover:bg-muted/50"
                        }`}
                      >
                        {/* Avatar */}
                        <ClientAvatar
                          name={c.name}
                          company={c.company}
                          profilePicUrl={c.profilePicUrl}
                          size="sm"
                          selected={isSelected}
                        />

                        {/* Name + company */}
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold truncate leading-tight">
                            {c.company || <span className="italic font-normal text-muted-foreground">Sin empresa</span>}
                          </p>
                          <p className="text-xs text-muted-foreground truncate">{c.name}</p>
                        </div>

                        {/* Phone + checkmark */}
                        <div className="flex-shrink-0 flex flex-col items-end gap-0.5">
                          {hasPhone ? (
                            <span className="text-[11px] text-muted-foreground font-mono">{c.phone}</span>
                          ) : (
                            <span className="text-[10px] text-destructive/70">sin teléfono</span>
                          )}
                          {isSelected && (
                            <div className="w-4 h-4 rounded-full bg-primary flex items-center justify-center">
                              <svg width="8" height="6" viewBox="0 0 8 6" fill="none">
                                <path d="M1 3L3 5L7 1" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                              </svg>
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {/* Selected summary */}
              {selectedClient && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-primary/5 border border-primary/20 text-sm">
                  <Building2 className="w-4 h-4 text-primary flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <span className="font-semibold text-primary truncate block">{selectedClient.company || selectedClient.name}</span>
                    {selectedClient.company && <span className="text-xs text-muted-foreground">{selectedClient.name}</span>}
                  </div>
                  <span className="text-muted-foreground font-mono text-xs flex-shrink-0">{selectedClient.phone}</span>
                </div>
              )}
            </>
          ) : (
            <>
              {/* Phone */}
              <div>
                <Label className="mb-1.5 block">Teléfono <span className="text-destructive">*</span></Label>
                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                  <Input
                    value={manualPhone}
                    onChange={e => setManualPhone(e.target.value)}
                    placeholder="Ej: 5491112345678"
                    className="pl-9 font-mono"
                    autoFocus
                  />
                </div>
                <p className="text-[11px] text-muted-foreground mt-1">Formato internacional sin + (ej: 5491112345678 para Argentina)</p>
              </div>

              {/* Contact name (required) */}
              <div>
                <Label className="mb-1.5 block">
                  Nombre <span className="text-destructive">*</span>
                  <span className="text-[11px] text-muted-foreground font-normal ml-1">nombre del contacto</span>
                </Label>
                <Input
                  value={manualName}
                  onChange={e => setManualName(e.target.value)}
                  placeholder="Ej: Juan García"
                />
              </div>

              {/* Company (optional, with autocomplete) */}
              <div ref={companyRef} className="relative">
                <Label className="mb-1.5 block">
                  Empresa
                  <span className="text-[11px] text-muted-foreground font-normal ml-1">vinculá a empresa existente o escribí una nueva</span>
                </Label>
                <div className="relative">
                  <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                  <Input
                    value={manualCompany}
                    onChange={e => { setManualCompany(e.target.value); setShowCompanyDrop(true); }}
                    onFocus={() => setShowCompanyDrop(true)}
                    placeholder="Ej: Innomotics S.A."
                    className="pl-9"
                  />
                </div>
                {/* Autocomplete dropdown */}
                {showCompanyDrop && companyMatches.length > 0 && (
                  <div className="absolute top-full left-0 right-0 z-50 mt-1 border border-border rounded-lg bg-card shadow-lg max-h-36 overflow-y-auto">
                    {companyMatches.map(co => (
                      <button
                        key={co}
                        type="button"
                        onMouseDown={e => e.preventDefault()} // keep input focused
                        onClick={() => { setManualCompany(co); setShowCompanyDrop(false); }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-left hover:bg-muted/60 transition-colors"
                      >
                        <Building2 className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                        <span className="truncate">{co}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {/* Message (shared) */}
          <div>
            <Label className="mb-1.5 block">Mensaje <span className="text-destructive">*</span></Label>
            <Textarea
              value={message}
              onChange={e => setMessage(e.target.value)}
              placeholder="Escribí el primer mensaje…"
              className="min-h-[80px] resize-none"
              onKeyDown={e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) handleSend(); }}
            />
            <p className="text-[11px] text-muted-foreground mt-1">Ctrl+Enter para enviar</p>
          </div>

          {error && (
            <p className="text-sm text-destructive flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />{error}
            </p>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={onClose}>Cancelar</Button>
            <Button onClick={handleSend} disabled={!canSend || sending}>
              {sending
                ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Enviando…</>
                : <><Send className="w-4 h-4 mr-2" />Enviar mensaje</>}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── AI Suggestion Panel ──────────────────────────────────────────────────────
function AiSuggestionPanel({
  result, onUse, onClose,
}: {
  result: {
    suggestion: string; reasoning: string; taskSuggestions: string[];
    urgencyLevel: string; matchedRole: string | null; docExcerpt: string | null;
    noSpecialist: boolean;
  };
  onUse: (text: string) => void;
  onClose: () => void;
}) {
  return (
    <div className="border-t border-border bg-gradient-to-b from-primary/3 to-card flex flex-col max-h-[360px]">
      {/* Header — always visible, never scrolls away */}
      <div className="flex items-center justify-between px-4 pt-3 pb-2 flex-shrink-0">
        <div className="flex items-center gap-2">
          <Bot className="w-4 h-4 text-primary" />
          <span className="text-sm font-semibold text-primary">Asistente IA</span>
          {result.matchedRole && (
            <Badge variant="outline" className="text-[10px] h-5 border-primary/40 text-primary">
              {result.matchedRole}
            </Badge>
          )}
          {result.urgencyLevel === "high" && (
            <Badge variant="destructive" className="text-[10px] h-5">Urgente</Badge>
          )}
        </div>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors">
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable body — reasoning, doc, suggestion text */}
      <div className="flex-1 overflow-y-auto px-4 space-y-3 pb-2">
        {/* No specialist warning */}
        {result.noSpecialist && (
          <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-800">
            <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
            <div className="text-sm">
              <p className="font-medium">Sin especialista activo</p>
              <p className="text-xs mt-0.5 text-amber-700">{result.reasoning}</p>
            </div>
          </div>
        )}

        {/* Reasoning / source */}
        {!result.noSpecialist && (
          <div className="flex items-start gap-2 text-xs text-muted-foreground">
            <Info className="w-3.5 h-3.5 mt-0.5 flex-shrink-0 text-primary/60" />
            <span>{result.reasoning}</span>
          </div>
        )}

        {/* Doc excerpt */}
        {result.docExcerpt && (
          <div className="p-3 rounded-lg bg-blue-50 border border-blue-100">
            <div className="flex items-center gap-1.5 mb-1.5">
              <FileText className="w-3.5 h-3.5 text-blue-600" />
              <span className="text-[11px] font-semibold text-blue-700">Documento de referencia</span>
            </div>
            <p className="text-xs text-blue-800 leading-relaxed line-clamp-4 font-mono whitespace-pre-wrap">
              {result.docExcerpt}
            </p>
          </div>
        )}

        {/* Suggestion text */}
        {result.suggestion && (
          <div className="rounded-lg border border-primary/20 bg-white p-3">
            <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap">{result.suggestion}</p>
          </div>
        )}

        {/* Task suggestions */}
        {result.taskSuggestions?.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {result.taskSuggestions.map((t: string, i: number) => (
              <span key={i} className="text-[11px] px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                {t}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Actions — always visible at the bottom, never scrolls away */}
      {result.suggestion && !result.noSpecialist && (
        <div className="flex gap-2 px-4 py-2.5 border-t border-border/50 flex-shrink-0 bg-card/60">
          <Button size="sm" onClick={() => { onUse(result.suggestion); onClose(); }} className="flex-1">
            <Send className="w-3.5 h-3.5 mr-1.5" />Usar como respuesta
          </Button>
          <Button size="sm" variant="outline" onClick={onClose}>Descartar</Button>
        </div>
      )}
    </div>
  );
}

// ─── Conversations list ────────────────────────────────────────────────────────
function ConversationsInner() {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "waiting" | "unanswered" | "active" | "urgent" | "awaiting_quote" | "complaint" | "unscheduled">("all");
  const [showNewConv, setShowNewConv] = useState(false);
  const queryClient = useQueryClient();
  // Sync state is global (survives navigation) — managed in SyncContext
  const { syncing, showSyncModal, setShowSyncModal, syncPhase, interactionsUpdated, syncStats, setSyncStats, handleSyncClients } = useSyncContext();

  // ── Smart search: debounced backend search for full-text results ────────────
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [backendIds, setBackendIds] = useState<number[] | null>(null);
  const [isSearching, setIsSearching] = useState(false);

  // handleSyncClients lives in SyncContext — removed from local scope
  const { data: conversations } = useListConversations();

  // Debounced backend search — fires 300 ms after the user stops typing.
  // While debouncing we keep the previous backendIds so the list doesn't flash.
  useEffect(() => {
    if (search.length < 2) { setBackendIds(null); setIsSearching(false); return; }
    setIsSearching(true);
    const t = setTimeout(async () => {
      try {
        const ids = await apiFetch(`/conversations/search?q=${encodeURIComponent(search)}`) as number[];
        setBackendIds(ids);
      } catch { setBackendIds(null); }
      finally { setIsSearching(false); }
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  // Global shortcuts for the conversation list panel
  const filteredConvosRef   = useRef<any[]>([]);
  const selectedIdRef       = useRef<number | null>(null);
  const deleteConvRef       = useRef<(id: number) => Promise<void>>(async () => {});
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Ctrl+K — focus conversation search
      if (e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault(); searchInputRef.current?.focus(); return;
      }
      // Ctrl+N — new conversation
      if (e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "n") {
        e.preventDefault(); setShowNewConv(true); return;
      }
      // Alt+↑ — previous conversation in filtered list
      if (e.altKey && !e.ctrlKey && e.key === "ArrowUp") {
        e.preventDefault();
        const list = filteredConvosRef.current;
        const idx  = list.findIndex((c: any) => c.id === selectedIdRef.current);
        if (idx > 0) setSelectedId((list[idx - 1] as any).id);
        return;
      }
      // Alt+↓ — next conversation in filtered list
      if (e.altKey && !e.ctrlKey && e.key === "ArrowDown") {
        e.preventDefault();
        const list = filteredConvosRef.current;
        const idx  = list.findIndex((c: any) => c.id === selectedIdRef.current);
        if (idx >= 0 && idx < list.length - 1) setSelectedId((list[idx + 1] as any).id);
        return;
      }
      // Shift+Delete — delete selected conversation
      if (e.shiftKey && !e.ctrlKey && !e.altKey && e.key === "Delete") {
        const id = selectedIdRef.current;
        if (id !== null) { e.preventDefault(); deleteConvRef.current(id); }
        return;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []); // reads through refs — no deps needed

  // Open a specific conversation when navigated from Dashboard via sessionStorage
  useEffect(() => {
    const target = sessionStorage.getItem("cw_open_conv");
    if (target) {
      sessionStorage.removeItem("cw_open_conv");
      const id = parseInt(target, 10);
      if (!isNaN(id)) setSelectedId(id);
    }
  }, []);

  const filteredConvos = (() => {
    const q = search.toLowerCase().trim();
    const result = conversations?.filter((c: any) => {
      // Smart search: prefer backend IDs when available; local multi-field fallback during debounce
      const matchesSearch = !q || (
        backendIds !== null
          ? backendIds.includes(c.id)
          : (c.contactName ?? "").toLowerCase().includes(q) ||
            (c.lastMessage ?? "").toLowerCase().includes(q) ||
            (c.contactPhone ?? "").includes(q) ||
            (c.clientName ?? "").toLowerCase().includes(q)
      );
      const matchesFilter =
        filter === "all" ||
        (filter === "waiting" && c.status === "waiting") ||
        (filter === "unanswered" && c.status === "unanswered") ||
        (filter === "active" && c.status === "active") ||
        (filter === "urgent" && (c.priority === "high" || c.status === "urgent")) ||
        (filter === "awaiting_quote" && c.status === "awaiting_quote") ||
        (filter === "complaint" && c.status === "complaint") ||
        (filter === "unscheduled" && !c.clientId);
      return matchesSearch && matchesFilter;
    });
    // Keep refs up-to-date for Alt+↑/↓ keyboard navigation
    filteredConvosRef.current = result ?? [];
    selectedIdRef.current = selectedId;
    return result;
  })();

  const handleDeleteConversation = async (id: number) => {
    if (!confirm("¿Eliminar esta conversación y todos sus mensajes? Esta acción no se puede deshacer.")) return;
    try {
      await apiFetch(`/conversations/${id}`, { method: "DELETE" });
      if (selectedId === id) setSelectedId(null);
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
    } catch (e) {
      alert("Error al eliminar la conversación.");
    }
  };
  // Keep ref in sync so the Shift+Delete keydown handler always has the latest closure
  deleteConvRef.current = handleDeleteConversation;

  const isMobile = useIsMobile();

  // Conversation list + chat are built as standalone elements so they can be
  // placed either in a fixed-width div (mobile) or a resizable Panel
  // (desktop) below, without duplicating their contents.
  const conversationListPanel = (
    <Card className="flex flex-col border-border shadow-sm overflow-hidden h-full w-full">
        <div className="p-4 border-b border-border flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="font-bold text-lg truncate min-w-0 whitespace-nowrap">Bandeja de entrada</h2>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              {/* When a sync is running, clicking opens the monitor instead of starting a new one */}
              <Button size="sm" variant="outline" onClick={handleSyncClients}
                className="h-8 px-2.5 gap-1.5 text-xs"
                title={syncing ? "Sincronización en curso — ver progreso" : "Sincronizar clientes del CRM"}>
                {syncing
                  ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  : <RefreshCw className="w-3.5 h-3.5" />}
                <span className="truncate hidden sm:inline">{syncing ? "En progreso" : "Sincronizar"}</span>
              </Button>
              <Button size="sm" onClick={() => setShowNewConv(true)}
                className="h-8 px-3 gap-1.5 text-xs">
                <Plus className="w-3.5 h-3.5 flex-shrink-0" /><span className="truncate">Nuevo mensaje</span>
              </Button>
            </div>
          </div>
          <div className="relative">
            {isSearching
              ? <Loader2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground animate-spin" />
              : <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            }
            <Input
              ref={searchInputRef}
              placeholder="Buscar conversaciones… (Ctrl+K)"
              className="pl-9 bg-muted/50 border-transparent focus-visible:ring-primary"
              value={search}
              onChange={e => setSearch(e.target.value)}
              onKeyDown={e => { if (e.key === "Escape") { setSearch(""); setBackendIds(null); (e.target as HTMLInputElement).blur(); } }}
            />
          </div>
          {/* Fase 2.2: Extended inbox filters */}
          <div className="flex gap-1.5 flex-wrap">
            {([
              { key: "all",           label: "Todas",        color: "" },
              { key: "waiting",       label: STATUS_META.waiting.shortLabel,       color: STATUS_META.waiting.chipClass },
              { key: "unanswered",    label: STATUS_META.unanswered.shortLabel,    color: STATUS_META.unanswered.chipClass },
              { key: "urgent",        label: STATUS_META.urgent.shortLabel,        color: STATUS_META.urgent.chipClass, icon: <Zap className="w-2.5 h-2.5 mr-1" /> },
              { key: "awaiting_quote",label: STATUS_META.awaiting_quote.shortLabel,color: STATUS_META.awaiting_quote.chipClass },
              { key: "complaint",     label: STATUS_META.complaint.shortLabel,     color: STATUS_META.complaint.chipClass },
              { key: "unscheduled",   label: "Sin agendar",  color: "text-muted-foreground border-muted-foreground/40" },
            ] as { key: typeof filter; label: string; color: string; icon?: React.ReactNode }[]).map(f => (
              <Badge key={f.key}
                variant={filter === f.key ? "default" : "outline"}
                className={`cursor-pointer text-[11px] ${filter !== f.key ? f.color : ""}`}
                onClick={() => setFilter(f.key)}>
                {f.icon}
                {f.label}
              </Badge>
            ))}
          </div>
        </div>
        <ScrollArea className="flex-1">
          <div className="divide-y divide-border pr-2.5">
            {filteredConvos?.map((convo: any) => {
              const isSelected = selectedId === convo.id;
              const hasUnread  = (convo.unreadCount ?? 0) > 0;
              const draftText  = localStorage.getItem(`cw_draft_${convo.id}`) ?? "";
              const hasDraft   = draftText.length > 0;
              return (
              <div key={convo.id}
                className={[
                  "group relative px-3 py-2.5 cursor-pointer transition-all duration-150 hover:bg-muted/50 border-l-[3px]",
                  isSelected
                    ? "bg-primary/5 border-primary"
                    : convo.priority === "high"
                      ? hasUnread
                        ? "bg-red-50/60 border-red-500"
                        : "border-red-400"
                      : hasUnread
                        ? "bg-primary/[0.08] border-primary"
                        : "border-transparent",
                ].filter(Boolean).join(" ")}
                onClick={() => {
                  setSelectedId(convo.id);
                  if ((convo.unreadCount ?? 0) > 0) {
                    queryClient.setQueriesData<any[]>(
                      { queryKey: ["/api/conversations"] },
                      (old) => old?.map((c: any) => c.id === convo.id ? { ...c, unreadCount: 0 } : c)
                    );
                  }
                }}>

                <div className="flex gap-2.5 items-start">
                  {/* ── Sidebar avatar ── */}
                  <div className="flex-shrink-0 mt-0.5">
                    <ClientAvatar
                      name={convo.clientName ?? convo.contactName ?? "?"}
                      profilePicUrl={(convo as any).clientProfilePicUrl ?? (convo as any).contactAvatar}
                      size="sm"
                      selected={isSelected}
                    />
                  </div>

                  {/* ── Content ── */}
                  <div className="flex-1 min-w-0">
                {/* ── Top row: name + unread pill + timestamp ── */}
                <div className="flex flex-wrap justify-between items-center mb-0.5 gap-1.5">
                  <span className={`text-sm truncate flex-1 min-w-[64px] ${hasUnread ? "font-bold text-foreground" : "font-medium text-foreground/80"}`}>
                    {convo.clientName ?? convo.contactName}
                  </span>
                  <div className="flex items-center gap-1.5 flex-shrink-0 ml-auto">
                    {/* Draft badge — amber pencil icon, shown when there's unsent text */}
                    {hasDraft && !isSelected && (
                      <span
                        className="flex items-center gap-0.5 text-[10px] font-semibold text-amber-500 bg-amber-50 border border-amber-200 rounded-full px-1.5 h-[18px]"
                        title="Hay un borrador sin enviar"
                      >
                        <PencilLine className="w-2.5 h-2.5" />
                        <span>Borrador</span>
                      </span>
                    )}

                  {/* Unread badge — prominent circle top-right, like WhatsApp */}
                    {convo.unreadCount > 0 && (
                      <span className="bg-primary text-primary-foreground text-[10px] font-bold leading-none px-1.5 min-w-[18px] h-[18px] flex items-center justify-center rounded-full">
                        {convo.unreadCount > 99 ? "99+" : convo.unreadCount}
                      </span>
                    )}
                    <span className={`text-[10px] tabular-nums ${hasUnread && !isSelected ? "text-primary font-semibold" : "text-muted-foreground"}`}>
                      {format(new Date(convo.lastMessageAt), "HH:mm", { locale: es })}
                    </span>
                    {/* Row action menu (hover only) — kept clear of the scrollbar hit-zone via mr-1 + wrapper padding */}
                    <div
                      className="opacity-0 group-hover:opacity-100 transition-opacity mr-1"
                      onClick={e => e.stopPropagation()}
                      onMouseDown={e => e.stopPropagation()}
                      onPointerDown={e => e.stopPropagation()}
                    >
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-colors">
                            <MoreVertical className="w-3.5 h-3.5" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-44">
                          <DropdownMenuItem onClick={() => setSelectedId(convo.id)}>
                            <MessageCircle className="w-4 h-4 mr-2" />Abrir
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={() => handleDeleteConversation(convo.id)} className="text-destructive focus:text-destructive">
                            <Trash2 className="w-4 h-4 mr-2" />Eliminar
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                </div>

                {/* ── Last message preview ──────────────────────────────── */}
                {hasDraft && !isSelected ? (
                  <p className="text-xs line-clamp-1 leading-relaxed text-amber-600 font-medium flex items-center gap-1">
                    <PencilLine className="w-3 h-3 flex-shrink-0" />
                    {draftText}
                  </p>
                ) : (
                  <p className={`text-xs line-clamp-1 leading-relaxed ${hasUnread ? "text-foreground/75 font-medium" : "text-muted-foreground"}`}>
                    {convo.lastMessage || <span className="italic opacity-60">Sin mensajes</span>}
                  </p>
                )}

                {/* ── Status badges (excludes unread count, now top-right) ─ */}
                {(convo.status === "waiting" || convo.status === "unanswered" ||
                  convo.priority === "high" || convo.status === "urgent" ||
                  convo.status === "awaiting_quote" || convo.status === "complaint" ||
                  convo.clientId || !convo.clientId || convo.status === "resolved") && (
                  <div className="flex gap-1 items-center flex-wrap mt-1.5">
                    {convo.status === "waiting" && (() => {
                      const elapsed = getElapsedInfo(convo.lastMessageAt);
                      return (
                        <>
                          <Badge variant="outline" className={`text-[10px] h-4 px-1 ${STATUS_META.waiting.badgeClass}`} title={STATUS_META.waiting.description}>
                            {STATUS_META.waiting.shortLabel}
                          </Badge>
                          <Badge variant="outline" className={`text-[10px] h-4 px-1 font-semibold ${elapsed.className}`} title="Tiempo sin responder al cliente">
                            {elapsed.label}
                          </Badge>
                        </>
                      );
                    })()}
                    {convo.status === "unanswered" && (
                      <Badge variant="outline" className={`text-[10px] h-4 px-1 ${STATUS_META.unanswered.badgeClass}`} title={STATUS_META.unanswered.description}>
                        {STATUS_META.unanswered.shortLabel}
                      </Badge>
                    )}
                    {(convo.priority === "high" || convo.status === "urgent") && (
                      <Badge variant="destructive" className="text-[10px] h-4 px-1 gap-0.5" title={STATUS_META.urgent.description}>
                        <Zap className="w-2.5 h-2.5" />{STATUS_META.urgent.shortLabel}
                      </Badge>
                    )}
                    {convo.status === "awaiting_quote" && (
                      <Badge variant="outline" className={`text-[10px] h-4 px-1 ${STATUS_META.awaiting_quote.badgeClass}`} title={STATUS_META.awaiting_quote.description}>
                        {STATUS_META.awaiting_quote.shortLabel}
                      </Badge>
                    )}
                    {convo.status === "complaint" && (
                      <Badge variant="outline" className={`text-[10px] h-4 px-1 ${STATUS_META.complaint.badgeClass}`} title={STATUS_META.complaint.description}>
                        {STATUS_META.complaint.shortLabel}
                      </Badge>
                    )}
                    {convo.clientId ? (
                      <Badge variant="outline" className="text-[10px] h-4 px-1 gap-0.5 border-emerald-400 text-emerald-700 bg-emerald-50">
                        <Link2 className="w-2.5 h-2.5" />CRM
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px] h-4 px-1 gap-0.5 border-amber-400 text-amber-700 bg-amber-50">
                        Sin agendar
                      </Badge>
                    )}
                    {convo.status === "resolved" && (
                      <Badge variant="outline" className={`text-[10px] h-4 px-1 ${STATUS_META.resolved.badgeClass}`} title={STATUS_META.resolved.description}>
                        {STATUS_META.resolved.shortLabel}
                      </Badge>
                    )}
                  </div>
                )}
                  </div>{/* closes flex-1 content */}
                </div>{/* closes flex gap-2.5 */}
              </div>
              );
            })}
            {!filteredConvos?.length && (
              <div className="p-8 text-center text-sm text-muted-foreground">Sin conversaciones.</div>
            )}
          </div>
        </ScrollArea>
      </Card>
  );

  const chatPanelBlock = (
      <div className="flex-1 flex flex-col min-w-0 h-full w-full">
        {selectedId ? (
          <ChatPanel
            conversationId={selectedId}
            onDeleted={() => { setSelectedId(null); queryClient.invalidateQueries({ queryKey: ["/api/conversations"] }); }}
          />
        ) : (
          <div className="flex-1 flex items-center justify-center border-2 border-dashed border-border rounded-xl">
            <div className="text-center">
              <MessageCircle className="w-12 h-12 text-muted-foreground mx-auto mb-4 opacity-50" />
              <h3 className="text-lg font-medium">Ninguna conversación seleccionada</h3>
              <p className="text-sm text-muted-foreground mt-1">Elegí una conversación de la lista o iniciá una nueva</p>
              <Button className="mt-4 gap-2" onClick={() => setShowNewConv(true)}>
                <Plus className="w-4 h-4" />Nuevo mensaje
              </Button>
            </div>
          </div>
        )}
      </div>
  );

  return (
    <div className="h-[calc(100vh-4rem)] md:h-[calc(100vh-6rem)] overflow-hidden">
      {isMobile ? (
        <div className="flex gap-6 h-full">
          <div className="w-80 lg:w-96 flex-shrink-0 h-full">{conversationListPanel}</div>
          {chatPanelBlock}
        </div>
      ) : (
        <ResizablePanelGroup direction="horizontal" autoSaveId="cw-conversations-layout" className="h-full gap-3">
          <ResizablePanel defaultSize={26} minSize={18} maxSize={38}>
            {conversationListPanel}
          </ResizablePanel>
          <ResizableHandle withHandle />
          <ResizablePanel minSize={55}>
            {chatPanelBlock}
          </ResizablePanel>
        </ResizablePanelGroup>
      )}

      {/* ── New outbound conversation modal ─────────────────────────── */}
      {showNewConv && (
        <NewConversationModal
          onClose={() => setShowNewConv(false)}
          onCreated={(convId) => {
            queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
            setSelectedId(convId);
          }}
        />
      )}

      {/* ── CRM Sync progress modal ─────────────────────────────────────── */}
      <Dialog open={showSyncModal} onOpenChange={(open) => { if (!open && syncStats.done) setShowSyncModal(false); }}>
        <DialogContent className="max-w-sm" onInteractOutside={(e) => { if (!syncStats.done) e.preventDefault(); }}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {syncStats.done
                ? <><CheckCircle2 className="w-5 h-5 text-green-500" /> Sincronización completa</>
                : <><Loader2 className="w-5 h-5 animate-spin text-primary" /> Sincronizando clientes...</>}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-3 py-1">

            {/* ── Phase 1: Interactions ─────────────────────────────────── */}
            <div className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${syncPhase >= 1 ? "bg-muted/60" : "bg-muted/30 opacity-50"}`}>
              {syncPhase === 1 && !syncStats.done
                ? <Loader2 className="w-4 h-4 animate-spin text-primary flex-shrink-0" />
                : <CheckCircle2 className="w-4 h-4 text-green-500 flex-shrink-0" />}
              <span className="flex-1 font-medium">Historial de mensajes</span>
              {syncPhase > 1 || syncStats.done
                ? <span className="text-xs text-muted-foreground">{interactionsUpdated} actualizados</span>
                : <span className="text-xs text-muted-foreground">en curso…</span>}
            </div>

            {/* ── Phase 2: Photos ───────────────────────────────────────── */}
            <div className={`rounded-lg px-3 py-2 transition-colors ${syncPhase >= 2 ? "bg-muted/60" : "bg-muted/30 opacity-40"}`}>
              <div className="flex items-center gap-2.5 text-sm mb-2">
                {syncPhase < 2
                  ? <div className="w-4 h-4 rounded-full border-2 border-muted-foreground/30 flex-shrink-0" />
                  : syncStats.done
                    ? <CheckCircle2 className="w-4 h-4 text-green-500 flex-shrink-0" />
                    : <Loader2 className="w-4 h-4 animate-spin text-primary flex-shrink-0" />}
                <span className="flex-1 font-medium">Fotos de perfil</span>
              </div>

              {syncPhase >= 2 && (
                <>
                  {/* Progress bar */}
                  <div className="mb-2">
                    <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                      <div
                        className="h-full bg-primary rounded-full transition-all duration-200"
                        style={{ width: syncStats.total > 0 ? `${Math.round((syncStats.processed / syncStats.total) * 100)}%` : "0%" }}
                      />
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-1 text-right">
                      {syncStats.processed} / {syncStats.total}
                    </p>
                  </div>

                  {/* Counters — 3×2 grid */}
                  <div className="grid grid-cols-3 gap-1 text-center mb-2">
                    {[
                      { value: syncStats.photosUpdated, label: "Fotos", color: "text-primary" },
                      { value: syncStats.unchanged,     label: "Sin cambios", color: "text-muted-foreground" },
                      { value: syncStats.noPhoto,       label: "Sin foto", color: "text-muted-foreground" },
                      { value: syncStats.timeouts,      label: "Timeout", color: syncStats.timeouts > 0 ? "text-amber-500" : "text-muted-foreground" },
                      { value: syncStats.errors,        label: "Errores", color: syncStats.errors > 0 ? "text-destructive" : "text-muted-foreground" },
                      { value: syncStats.skipped,       label: "Omitidos", color: "text-muted-foreground" },
                    ].map(({ value, label, color }) => (
                      <div key={label} className="bg-background/60 rounded p-1.5">
                        <p className={`text-sm font-semibold ${color}`}>{value}</p>
                        <p className="text-[9px] text-muted-foreground leading-tight">{label}</p>
                      </div>
                    ))}
                  </div>

                  {/* Currently processing */}
                  {!syncStats.done && syncStats.currentName && (
                    <p className="text-[11px] text-muted-foreground text-center truncate">
                      <span className="font-medium text-foreground">{syncStats.currentName}</span>
                    </p>
                  )}
                </>
              )}
            </div>

            {/* ── Diagnostic log (timeouts + errors only) ───────────────── */}
            {syncStats.problematicJids.length > 0 && (
              <div className="space-y-1">
                <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-1">
                  Problemas ({syncStats.problematicJids.length})
                </p>
                <div className="max-h-28 overflow-y-auto rounded-md border border-border divide-y divide-border text-[11px]">
                  {syncStats.problematicJids.map((err, i) => (
                    <div key={i} className="px-2.5 py-1.5 flex items-center gap-2">
                      <span className="flex-1 font-medium text-foreground truncate">{err.name}</span>
                      <span className="text-muted-foreground truncate max-w-[100px]">{err.reason}</span>
                      {err.durationMs > 0 && (
                        <span className={`flex-shrink-0 font-mono text-[10px] ${err.reason.toLowerCase().includes("timeout") ? "text-amber-500" : "text-muted-foreground"}`}>
                          {(err.durationMs / 1000).toFixed(1)}s
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Done summary */}
            {syncStats.done && (
              <p className="text-xs text-center text-muted-foreground pt-1">
                {syncStats.photosUpdated > 0
                  ? `${syncStats.photosUpdated} foto${syncStats.photosUpdated !== 1 ? "s" : ""} actualizad${syncStats.photosUpdated !== 1 ? "as" : "a"}.`
                  : "Fotos al día, sin cambios."}
                {syncStats.unchanged > 0 && ` ${syncStats.unchanged} sin cambios.`}
                {syncStats.timeouts > 0 && ` ${syncStats.timeouts} timeout${syncStats.timeouts !== 1 ? "s" : ""}.`}
                {syncStats.durationMs != null && ` (${Math.round(syncStats.durationMs / 1000)}s)`}
              </p>
            )}
          </div>

          <DialogFooter className="gap-2 pt-1">
            {!syncStats.done && (
              <>
                {/* Closes only the modal — sync continues running in the background */}
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-xs h-8 mr-auto text-muted-foreground hover:text-foreground"
                  onClick={() => setShowSyncModal(false)}
                  title="La sincronización continúa en segundo plano"
                >
                  ▶ Segundo plano
                </Button>
                {syncPhase === 2 && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-xs h-8"
                    onClick={async () => {
                      try { await fetch(`${API_BASE}/api/clients/crm-sync-skip`, { method: "POST", headers: await authHeaders() }); } catch {}
                    }}
                  >
                    Omitir cliente
                  </Button>
                )}
                <Button
                  variant="destructive"
                  size="sm"
                  className="text-xs h-8"
                  onClick={async () => {
                    try { await fetch(`${API_BASE}/api/clients/crm-sync-abort`, { method: "POST", headers: await authHeaders() }); } catch {}
                    setSyncStats(prev => ({ ...prev, done: true }));
                  }}
                >
                  Cancelar
                </Button>
              </>
            )}
            {syncStats.done && (
              <Button onClick={() => setShowSyncModal(false)}>Cerrar</Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─── Chat Panel ────────────────────────────────────────────────────────────────
function ChatPanel({ conversationId, onDeleted }: { conversationId: number; onDeleted: () => void }) {
  const [, navigate] = useLocation();
  const queryClient = useQueryClient();
  const MESSAGES_PAGE_SIZE = 40;
  const { data: detail } = useGetConversation(conversationId, { messagesLimit: MESSAGES_PAGE_SIZE }, {
    query: { enabled: !!conversationId, queryKey: getGetConversationQueryKey(conversationId) },
  });

  // ── Older-message pagination (infinite scroll up) ─────────────────────────
  // `detail.messages` only ever holds the most recent page; older pages fetched
  // on demand are kept in local state and merged in for rendering.
  const [olderMessages, setOlderMessages] = useState<Msg[]>([]);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const scrollAdjustRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);

  useEffect(() => {
    // Reset pagination + UI toggles whenever the user switches conversations.
    setOlderMessages([]);
    setHasMoreOlder(false);
    setIsLoadingOlder(false);
    setSummaryOpen(false);       // AI summary collapsed by default
    setTasksBarVisible(true);   // tasks bar visible by default
  }, [conversationId]);

  useEffect(() => {
    // Once the initial page loads, sync the "more history exists" flag.
    if (detail && olderMessages.length === 0) {
      setHasMoreOlder(!!(detail as any).hasMoreMessages);
    }
  }, [detail, olderMessages.length]);

  // Always render in chronological order (oldest → newest, i.e. newest at the
  // bottom of the thread) regardless of the order pages/events arrived in —
  // history-sync batches and live WebSocket messages can interleave out of
  // order, so we sort by sentAt (then id as a tiebreaker) and dedupe by id
  // every time the underlying data changes.
  const allMessages = useMemo<Msg[]>(() => {
    const merged = [...olderMessages, ...((detail?.messages as Msg[]) ?? [])];
    const byId = new Map<number, Msg>();
    for (const m of merged) byId.set(m.id, m);
    return [...byId.values()].sort((a, b) => {
      const ta = new Date(a.sentAt).getTime();
      const tb = new Date(b.sentAt).getTime();
      return ta !== tb ? ta - tb : a.id - b.id;
    });
  }, [olderMessages, detail?.messages]);

  const loadOlderMessages = async () => {
    if (isLoadingOlder || !hasMoreOlder || !allMessages.length) return;
    const oldestId = allMessages[0].id;
    const viewport = viewportRef.current;
    setIsLoadingOlder(true);
    if (viewport) {
      scrollAdjustRef.current = { scrollHeight: viewport.scrollHeight, scrollTop: viewport.scrollTop };
    }
    try {
      const page = await getConversationMessages(conversationId, { before: oldestId, limit: MESSAGES_PAGE_SIZE });
      setOlderMessages((prev) => [...(page.messages as Msg[]), ...prev]);
      setHasMoreOlder(page.hasMore);
    } catch (err) {
      console.error("Error loading older messages", err);
    } finally {
      setIsLoadingOlder(false);
    }
  };

  // Restore scroll position after prepending older messages so the view doesn't jump.
  useEffect(() => {
    const adjust = scrollAdjustRef.current;
    const viewport = viewportRef.current;
    if (adjust && viewport) {
      const delta = viewport.scrollHeight - adjust.scrollHeight;
      viewport.scrollTop = adjust.scrollTop + delta;
      scrollAdjustRef.current = null;
    }
  }, [olderMessages]);

  // Keep a stable ref to the latest loadOlderMessages so the scroll listener
  // (attached once per conversation) never closes over stale state.
  const loadOlderMessagesRef = useRef(loadOlderMessages);
  loadOlderMessagesRef.current = loadOlderMessages;
  const { data: wpStatus } = useGetWhatsAppStatus({
    query: { queryKey: getGetWhatsAppStatusQueryKey(), refetchInterval: 8000 },
  });
  const isWaConnected = (wpStatus as any)?.state === "connected";

  const [replyText, setReplyText] = useState("");
  // ── In-conversation search (Ctrl+F) ──────────────────────────────────────
  const [showConvSearch, setShowConvSearch] = useState(false);
  const [convSearchQuery, setConvSearchQuery] = useState("");
  const convSearchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (showConvSearch) requestAnimationFrame(() => convSearchRef.current?.focus());
  }, [showConvSearch]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [activeMsg, setActiveMsg] = useState<{ msg: Msg; type: ActionType } | null>(null);
  const [previewMsg, setPreviewMsg] = useState<Msg | null>(null);
  const [forwardMsg, setForwardMsg] = useState<Msg | null>(null);
  const [showSendContact, setShowSendContact] = useState(false);
  const { data: allConversations } = useListConversations();
  const forwardOptions = useMemo(() => (allConversations ?? [])
    .filter((c: any) => c.id !== conversationId)
    .map((c: any) => ({ id: c.id, name: c.clientName ?? c.contactName, phone: c.contactPhone })),
    [allConversations, conversationId]);
  const [showLinkClient, setShowLinkClient] = useState(false);
  const [showClientView, setShowClientView] = useState(false);
  const [deletingMsgId, setDeletingMsgId] = useState<number | null>(null);
  const [aiResult, setAiResult] = useState<any | null>(null);
  const [analyzePanel, setAnalyzePanel] = useState<any | null>(null);
  const [isSuggesting, setIsSuggesting] = useState(false);
  // UI toggles — reset on conversation change
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [tasksBarVisible, setTasksBarVisible] = useState(true);
  const [isChangingStatus, setIsChangingStatus] = useState(false);
  const [showQueueDialog, setShowQueueDialog] = useState(false);
  const [photoModal, setPhotoModal] = useState<string | null>(null);

  // ── Pending attachment preview (no auto-send) ─────────────────────────────
  const MAX_ATTACHMENTS = 10;
  const [pendingAttachments, setPendingAttachments] = useState<Array<{
    file: File; base64: string; mimeType: string;
    mediaKind: "image" | "audio" | "document"; previewUrl?: string;
  }>>([]);

  // ── Audio recording ───────────────────────────────────────────────────────
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [pendingAudio, setPendingAudio] = useState<{
    base64: string; mimeType: string; durationSec: number; url: string;
  } | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordingSecRef = useRef(0);

  const sendReply = useSendReply();
  const analyzeConversation = useAnalyzeConversation();
  const suggestReply = useSuggestReply();

  const bottomRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const lastConvoIdRef = useRef<number | null>(null);
  const lastMsgCountRef = useRef(0);

  useEffect(() => {
    const messageCount = detail?.messages?.length ?? 0;
    const isNewConversation = lastConvoIdRef.current !== conversationId;
    // Opening a conversation (or switching to a new one): jump straight to the
    // latest message instantly — no long animated scroll down the whole history.
    if (isNewConversation && messageCount > 0) {
      bottomRef.current?.scrollIntoView({ behavior: "auto" });
    } else if (!isNewConversation && messageCount > lastMsgCountRef.current) {
      // New message arrived while already viewing this conversation: smooth-scroll.
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
    lastConvoIdRef.current = conversationId;
    lastMsgCountRef.current = messageCount;
  }, [conversationId, detail?.messages?.length]);

  const scrollToTop = () => {
    viewportRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Trigger loading of an older page when the user scrolls near the top.
  // Depends on `!!detail` too: the ScrollArea (and its viewport ref) only
  // mounts once the initial page has loaded, so a listener bound only to
  // `conversationId` would attach to a still-null viewport and never retry.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onScroll = () => {
      if (viewport.scrollTop < 120) loadOlderMessagesRef.current();
    };
    viewport.addEventListener("scroll", onScroll);
    return () => viewport.removeEventListener("scroll", onScroll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, !!detail]);

  // Patch the cached conversation detail directly instead of refetching the
  // whole thread — keeps sends/receives from re-downloading media-heavy history.
  const patchDetail = (updater: (old: any) => any) => {
    queryClient.setQueriesData({ queryKey: getGetConversationQueryKey(conversationId) }, (old: any) =>
      old ? updater(old) : old);
  };

  const appendMessage = (msg: any) => {
    patchDetail((old) => {
      if (old.messages?.some((m: any) => m.id === msg.id)) return old;
      return { ...old, messages: [...(old.messages ?? []), msg] };
    });
    queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
  };

  // For non-message metadata changes (status/priority/tasks/client link) —
  // infrequent user actions where a resync is fine.
  const refreshConvMeta = () => {
    queryClient.invalidateQueries({ queryKey: getGetConversationQueryKey(conversationId) });
    queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
  };

  // ── Emoji reaction ─────────────────────────────────────────────────────────
  const handleReact = async (msg: Msg, emoji: string) => {
    // Optimistic update for both recent and older messages
    const applyPatch = (msgs: Msg[]) =>
      msgs.map(m => {
        if (m.id !== msg.id) return m;
        const others = (m.reactions ?? []).filter(r => r.senderJid !== "me");
        return { ...m, reactions: emoji ? [...others, { emoji, senderJid: "me", fromMe: true }] : others };
      });
    patchDetail(old => ({ ...old, messages: applyPatch(old.messages ?? []) }));
    setOlderMessages(prev => applyPatch(prev));
    try {
      await apiFetch(`/messages/${msg.id}/react`, {
        method: "POST",
        body: JSON.stringify({ emoji }),
      });
    } catch (err) {
      console.error("React failed", err);
      refreshConvMeta();
    }
  };

  const doSend = () => {
    const text = replyText.trim();
    if (!text) return;
    sendReply.mutate(
      { id: conversationId, data: { content: text } },
      { onSuccess: (msg: any) => {
        setReplyText("");
        appendMessage(msg);
        // Keep focus in textarea so operator can keep typing immediately
        requestAnimationFrame(() => textareaRef.current?.focus());
      }},
    );
  };

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isSendingMedia, setIsSendingMedia] = useState(false);

  // Revoke an object URL safely (no-op if undefined)
  const revokeUrl = (url?: string) => { if (url) URL.revokeObjectURL(url); };

  // Cleanup on unmount: stop any active recording and revoke object URLs
  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      if (mediaRecorderRef.current?.state !== "inactive") {
        try { mediaRecorderRef.current?.stop(); } catch (_) {}
      }
    };
  }, []);

  // Send media to server — throws on failure so callers only clear state on success
  const doSendMedia = async (
    base64: string, mimeType: string,
    mediaKind: "image" | "audio" | "document", fileName?: string,
  ): Promise<void> => {
    setIsSendingMedia(true);
    try {
      const result = await apiFetch(`/conversations/${conversationId}/send-media`, {
        method: "POST",
        body: JSON.stringify({ mediaKind, base64, mimeType, fileName }),
      }) as { id: number; status: string };
      try {
        const fullMsg = await getMessage(result.id);
        appendMessage(fullMsg);
      } catch {
        // Fallback if the single-message fetch fails for some reason.
        refreshConvMeta();
      }
    } catch (err) {
      alert("Error al enviar el archivo. Intentá de nuevo.");
      console.error(err);
      throw err; // propagate so callers only clear pending state on success
    } finally {
      setIsSendingMedia(false);
    }
  };

  // Choose a file → append to the pending list (max 10), don't auto-send
  const handleFileChosen = (file: File) => {
    const MAX_MB = 11;
    if (file.size > MAX_MB * 1024 * 1024) {
      alert(`El archivo es demasiado grande. Máximo ${MAX_MB} MB.`);
      return;
    }
    if (pendingAttachments.length >= MAX_ATTACHMENTS) {
      alert(`Máximo ${MAX_ATTACHMENTS} archivos por envío.`);
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const dataUrl = ev.target?.result as string;
      const base64 = dataUrl.split(",")[1];
      const mimeType = file.type || "application/octet-stream";
      let mediaKind: "image" | "audio" | "document";
      if (mimeType.startsWith("image/")) mediaKind = "image";
      else if (mimeType.startsWith("audio/")) mediaKind = "audio";
      else mediaKind = "document";
      const previewUrl = mediaKind === "image" ? URL.createObjectURL(file) : undefined;
      setPendingAttachments(prev => {
        if (prev.length >= MAX_ATTACHMENTS) return prev; // guard race condition
        return [...prev, { file, base64, mimeType, mediaKind, previewUrl }];
      });
      revokeUrl(pendingAudio?.url);
      setPendingAudio(null);
    };
    reader.readAsDataURL(file);
  };

  // ── Audio recording ────────────────────────────────────────────────────────
  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : MediaRecorder.isTypeSupported("audio/ogg")
          ? "audio/ogg"
          : "audio/mp4";
      const recorder = new MediaRecorder(stream, { mimeType });
      audioChunksRef.current = [];
      recordingSecRef.current = 0;
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        const url = URL.createObjectURL(blob);
        const r = new FileReader();
        r.onload = (ev) => {
          const base64 = (ev.target?.result as string).split(",")[1];
          setPendingAudio({ base64, mimeType, durationSec: recordingSecRef.current, url });
          setPendingAttachments([]);
        };
        r.readAsDataURL(blob);
        setIsRecording(false);
      };
      recorder.start(250);
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
      setRecordingSec(0);
      recordingTimerRef.current = setInterval(() => {
        recordingSecRef.current += 1;
        setRecordingSec(recordingSecRef.current);
      }, 1000);
    } catch {
      alert("No se pudo acceder al micrófono. Verificá los permisos del navegador.");
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current?.state === "recording") {
      mediaRecorderRef.current.stop();
    }
  };

  const cancelRecording = () => {
    if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    if (mediaRecorderRef.current) {
      mediaRecorderRef.current.onstop = null; // suppress preview
      if (mediaRecorderRef.current.state !== "inactive") mediaRecorderRef.current.stop();
      mediaRecorderRef.current.stream?.getTracks().forEach((t) => t.stop());
    }
    setIsRecording(false);
    setRecordingSec(0);
  };

  // ── Unified send ──────────────────────────────────────────────────────────
  const handleSend = () => {
    const hasPendingAudio      = !!pendingAudio;
    const hasPendingAttachment = pendingAttachments.length > 0;
    const hasText              = !!replyText.trim();
    if (!hasPendingAudio && !hasPendingAttachment && !hasText) return;
    if (!isWaConnected) { setShowQueueDialog(true); return; }

    if (hasPendingAudio) {
      const audio = pendingAudio!;
      doSendMedia(audio.base64, audio.mimeType, "audio", "voice-note.ogg")
        .then(() => { revokeUrl(audio.url); setPendingAudio(null); })
        .catch(() => {});
      return;
    }

    if (hasPendingAttachment) {
      const atts = [...pendingAttachments];
      setPendingAttachments([]); // clear immediately — prevents double-send
      (async () => {
        for (let i = 0; i < atts.length; i++) {
          const att = atts[i];
          try {
            await doSendMedia(att.base64, att.mimeType, att.mediaKind, att.file.name);
            revokeUrl(att.previewUrl);
          } catch {
            // Re-queue failed attachment + any that didn't run yet
            setPendingAttachments(atts.slice(i));
            return;
          }
        }
        // All files sent — send the typed text if present
        if (hasText) doSend();
      })();
      return;
    }

    doSend();
  };


  // ── Global keyboard shortcuts (chat panel) ────────────────────────────────
  // Ctrl+F  toggle in-conversation search
  // Esc     close in-conversation search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.metaKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === "f") {
          e.preventDefault();
          setShowConvSearch(v => {
            if (v) { setConvSearchQuery(""); return false; }
            return true;
          });
          return;
        }
      }
      if (e.key === "Escape") {
        if (showConvSearch) { setShowConvSearch(false); setConvSearchQuery(""); return; }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showConvSearch]);

  const handleQueueConfirm = () => {
    if (isSendingMedia) return; // prevent double-submit
    setShowQueueDialog(false);
    if (pendingAudio) {
      const audio = pendingAudio;
      doSendMedia(audio.base64, audio.mimeType, "audio", "voice-note.ogg")
        .then(() => { revokeUrl(audio.url); setPendingAudio(null); })
        .catch(() => {});
      return;
    }
    if (pendingAttachments.length > 0) {
      const atts = [...pendingAttachments];
      setPendingAttachments([]);
      (async () => {
        for (let i = 0; i < atts.length; i++) {
          const att = atts[i];
          try {
            await doSendMedia(att.base64, att.mimeType, att.mediaKind, att.file.name);
            revokeUrl(att.previewUrl);
          } catch {
            setPendingAttachments(atts.slice(i));
            return;
          }
        }
        doSend();
      })();
      return;
    }
    doSend();
  };

  const handleSuggest = () => {
    setIsSuggesting(true);
    setAiResult(null);
    suggestReply.mutate(
      { id: conversationId },
      {
        onSuccess: (res: any) => { setAiResult(res); setIsSuggesting(false); },
        onError: () => setIsSuggesting(false),
      },
    );
  };

  const [isAnalyzing, setIsAnalyzing] = useState(false);

  /** Collect IDs of messages currently visible in the chat viewport. */
  const getVisibleMessageIds = useCallback((): number[] => {
    const viewport = viewportRef.current;
    if (!viewport) return [];
    const vpRect = viewport.getBoundingClientRect();
    const elements = viewport.querySelectorAll<HTMLElement>("[data-msg-id]");
    const ids: number[] = [];
    elements.forEach(el => {
      const rect = el.getBoundingClientRect();
      // Element is considered visible if it overlaps the viewport vertically
      if (rect.bottom > vpRect.top && rect.top < vpRect.bottom) {
        const id = parseInt(el.dataset.msgId ?? "", 10);
        if (!isNaN(id)) ids.push(id);
      }
    });
    return ids;
  }, []);

  const handleAnalyze = async () => {
    setIsAnalyzing(true);
    const visibleMessageIds = getVisibleMessageIds();
    try {
      const res = await apiFetch(`/conversations/${conversationId}/analyze`, {
        method: "POST",
        body: JSON.stringify({ visibleMessageIds: visibleMessageIds.length > 0 ? visibleMessageIds : undefined }),
      });
      setAnalyzePanel(res as any);
      queryClient.removeQueries({ queryKey: getGetConversationQueryKey(conversationId) });
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
    } catch (err) {
      console.error("Analyze failed", err);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleDeleteMessage = async (msgId: number) => {
    if (!confirm("¿Eliminar este mensaje del historial?")) return;
    setDeletingMsgId(msgId);
    try {
      await apiFetch(`/conversations/${conversationId}/messages/${msgId}`, { method: "DELETE" });
      // The invalidated detail query only re-fetches the latest page, so a
      // deleted message loaded via an older page must be dropped locally too
      // or it would keep showing until the whole thread state resets.
      setOlderMessages((prev) => prev.filter((m) => m.id !== msgId));
      refreshConvMeta();
    } finally { setDeletingMsgId(null); }
  };

  const handleDeleteConversation = async () => {
    if (!confirm("¿Eliminar esta conversación y todos sus mensajes? Esta acción no se puede deshacer.")) return;
    try {
      await apiFetch(`/conversations/${conversationId}`, { method: "DELETE" });
      onDeleted();
    } catch { alert("Error al eliminar."); }
  };

  const handleSetStatus = async (status: string) => {
    setIsChangingStatus(true);
    try {
      await apiFetch(`/conversations/${conversationId}`, { method: "PATCH", body: JSON.stringify({ status }) });
      refreshConvMeta();
    } finally { setIsChangingStatus(false); }
  };

  const handleToggleUrgent = async () => {
    const current = (detail as any)?.priority;
    const newPriority = current === "high" ? "medium" : "high";
    setIsChangingStatus(true);
    try {
      await apiFetch(`/conversations/${conversationId}`, { method: "PATCH", body: JSON.stringify({ priority: newPriority }) });
      refreshConvMeta();
    } finally { setIsChangingStatus(false); }
  };

  // Calendar event modal state — must be declared BEFORE any conditional return
  const [showCalModal, setShowCalModal] = useState(false);

  if (!detail) {
    return (
      <div className="flex-1 flex items-center justify-center text-muted-foreground">
        <Loader2 className="w-6 h-6 animate-spin mr-2" />Cargando…
      </div>
    );
  }

  const clientLinked = (detail as any)?.client;
  const isUrgent = (detail as any)?.priority === "high";
  const clientId = clientLinked?.id ?? null;

  return (
    <Card className="flex-1 flex flex-col shadow-sm border-border overflow-hidden h-full">
      {/* ── Header ─────────────────────────────────────────────────────── */}
      <div className={`p-3 border-b border-border bg-card flex justify-between items-center z-10 shadow-sm flex-wrap gap-2 ${isUrgent ? "border-l-4 border-l-red-500" : ""}`}>
        <div className="flex items-center gap-3 min-w-0">
          {/* Avatar — shows WA profile photo; click to enlarge */}
          {(() => {
            const photoUrl: string | null =
              (clientLinked as any)?.profilePicUrl ||
              (detail as any)?.contactAvatar ||
              null;
            return (
              <div className="relative flex-shrink-0">
                {photoUrl ? (
                  <button
                    className="w-9 h-9 rounded-full overflow-hidden ring-2 ring-transparent hover:ring-primary/40 transition-all focus:outline-none"
                    onClick={() => setPhotoModal(photoUrl)}
                    title="Ver foto de perfil"
                  >
                    <img
                      src={photoUrl}
                      alt={detail.contactName}
                      className="w-full h-full object-cover"
                    />
                  </button>
                ) : (
                  <div className={`w-9 h-9 rounded-full flex items-center justify-center ${isUrgent ? "bg-red-100 text-red-600" : "bg-primary/10 text-primary"}`}>
                    {isUrgent ? <Zap className="w-4 h-4" /> : <User className="w-4 h-4" />}
                  </div>
                )}
                {isUrgent && photoUrl && (
                  <div className="absolute -bottom-0.5 -right-0.5 w-4 h-4 bg-red-500 rounded-full flex items-center justify-center border-2 border-white">
                    <Zap className="w-2.5 h-2.5 text-white" />
                  </div>
                )}
              </div>
            );
          })()}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-sm leading-none truncate">{detail.contactName}</h3>
              {isUrgent && <Badge variant="destructive" className="text-[10px] h-4 px-1">{STATUS_META.urgent.shortLabel}</Badge>}
              {detail.status === "waiting" && (
                <Badge variant="outline" className={`text-[10px] h-4 px-1 ${getElapsedInfo((detail as any).lastMessageAt).className}`} title={STATUS_META.waiting.description}>
                  {STATUS_META.waiting.shortLabel} · {getElapsedInfo((detail as any).lastMessageAt).label}
                </Badge>
              )}
              {detail.status === "unanswered" && (
                <Badge variant="outline" className={`text-[10px] h-4 px-1 ${STATUS_META.unanswered.badgeClass}`} title={STATUS_META.unanswered.description}>
                  {STATUS_META.unanswered.shortLabel}
                </Badge>
              )}
              {detail.status === "resolved" && <Badge variant="outline" className={`text-[10px] h-4 px-1 ${STATUS_META.resolved.badgeClass}`}>{STATUS_META.resolved.shortLabel}</Badge>}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">{detail.contactPhone}</p>
            {clientLinked && (
              <button onClick={() => navigate(`/clients/${clientLinked.id}`)}
                className="text-[10px] text-primary flex items-center gap-1 mt-0.5 hover:underline">
                <Link2 className="w-2.5 h-2.5" />
                {clientLinked.name}{clientLinked.company ? ` — ${clientLinked.company}` : ""}
                <ArrowRight className="w-2.5 h-2.5" />
              </button>
            )}
          </div>
        </div>

        {/* Action buttons */}
        <div className="flex gap-1.5 flex-wrap items-center">
          <Button variant="outline" size="sm" onClick={handleAnalyze} disabled={isAnalyzing}
            className="text-xs h-8">
            {isAnalyzing ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 mr-1.5 text-primary" />}
            Analizar
          </Button>

          <Button
            variant={isUrgent ? "destructive" : "outline"}
            size="sm"
            onClick={handleToggleUrgent}
            disabled={isChangingStatus}
            className="text-xs h-8"
            title={isUrgent ? "Quitar urgente" : "Marcar urgente"}
          >
            <Zap className="w-3.5 h-3.5 mr-1.5" />
            {isUrgent ? "Urgente ✓" : "Urgente"}
          </Button>

          <Button
            variant={clientLinked ? "secondary" : "outline"}
            size="sm"
            onClick={() => clientLinked ? setShowClientView(true) : setShowLinkClient(true)}
            className="text-xs h-8"
          >
            <User className="w-3.5 h-3.5 mr-1.5" />
            {clientLinked ? "Ver cliente" : "Vincular"}
          </Button>

          {/* Pipeline btn: needs client */}
          <Button variant="outline" size="sm"
            onClick={() => {
              if (!clientId) { setShowLinkClient(true); return; }
              setActiveMsg({ msg: { id: -1, content: detail.aiSummary || detail.contactName, direction: "inbound", sentAt: new Date().toISOString() }, type: "pipeline" });
            }}
            className="text-xs h-8 text-primary border-primary/40 hover:bg-primary/5">
            <TrendingUp className="w-3.5 h-3.5 mr-1.5" />Pipeline
            {!clientId && <AlertTriangle className="w-3 h-3 ml-1 text-amber-500" />}
          </Button>

          {/* Calendar event btn */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowCalModal(true)}
            className="text-xs h-8 text-emerald-600 border-emerald-300/60 hover:bg-emerald-50"
            title="Crear evento de agenda para esta conversación"
          >
            <CalendarPlus className="w-3.5 h-3.5 mr-1.5" />Agendar
          </Button>

          {/* More actions */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="h-8 w-8 p-0">
                {isChangingStatus ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MoreVertical className="w-3.5 h-3.5" />}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onClick={() => handleSetStatus("active")}>
                <MessageCircle className="w-4 h-4 mr-2 text-blue-500" />Marcar activa
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleSetStatus("waiting")}>
                <Clock className="w-4 h-4 mr-2 text-amber-500" />Marcar en espera
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleSetStatus("resolved")}>
                <CheckCircle2 className="w-4 h-4 mr-2 text-green-500" />Marcar resuelta
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleSetStatus("archived")}>
                <Archive className="w-4 h-4 mr-2 text-muted-foreground" />Archivar
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => navigate("/pipeline")}>
                <TrendingUp className="w-4 h-4 mr-2 text-primary" />Ir al Pipeline
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate("/tasks")}>
                <CheckSquare className="w-4 h-4 mr-2 text-primary" />Ir a Tareas
              </DropdownMenuItem>
              {clientLinked && (
                <DropdownMenuItem onClick={() => navigate(`/clients/${clientLinked.id}`)}>
                  <User className="w-4 h-4 mr-2 text-primary" />Ver perfil del cliente
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={handleDeleteConversation} className="text-destructive focus:text-destructive">
                <Trash2 className="w-4 h-4 mr-2" />Eliminar conversación
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* ── AI Summary banner ──────────────────────────────────────────── */}
      {detail.aiSummary && (
        <div className="bg-primary/5 border-b border-primary/10 flex-shrink-0">
          {/* Header row — always visible, click anywhere to toggle */}
          <button
            type="button"
            onClick={() => setSummaryOpen(v => !v)}
            className="w-full flex items-center gap-2.5 px-4 py-2 text-left hover:bg-primary/10 transition-colors group"
          >
            <Bot className="w-3.5 h-3.5 text-primary flex-shrink-0" />
            <span className="font-semibold text-primary text-xs flex-1">Resumen IA</span>
            <ChevronUp
              className={`w-3.5 h-3.5 text-primary/60 flex-shrink-0 transition-transform duration-200 group-hover:text-primary ${
                summaryOpen ? "rotate-0" : "rotate-180"
              }`}
            />
          </button>
          {/* Collapsible body */}
          {summaryOpen && (
            <div className="px-4 pb-3 pt-0">
              <p className="text-foreground/80 text-xs leading-relaxed pl-6">
                {detail.aiSummary}
              </p>
            </div>
          )}
        </div>
      )}

      {/* ── In-conversation search bar (Ctrl+F) ────────────────────────── */}
      {showConvSearch && (
        <div className="px-4 py-2 border-b border-border bg-card flex items-center gap-2 flex-shrink-0">
          <Search className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
          <Input
            ref={convSearchRef}
            className="flex-1 h-7 text-sm border-0 bg-transparent focus-visible:ring-0 p-0 shadow-none"
            placeholder="Buscar en esta conversación… (Esc para cerrar)"
            value={convSearchQuery}
            onChange={e => setConvSearchQuery(e.target.value)}
            onKeyDown={e => { if (e.key === "Escape") { setShowConvSearch(false); setConvSearchQuery(""); } }}
          />
          {convSearchQuery && (
            <span className="text-[11px] text-muted-foreground whitespace-nowrap">
              {allMessages.filter(m => (m.content ?? "").toLowerCase().includes(convSearchQuery.toLowerCase())).length} resultado(s)
            </span>
          )}
          <button className="text-muted-foreground hover:text-foreground p-0.5 transition-colors"
            onClick={() => { setShowConvSearch(false); setConvSearchQuery(""); }}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ── Messages ───────────────────────────────────────────────────── */}
      <ScrollArea className="flex-1 bg-[#F5F7FA] relative" viewportRef={viewportRef}>
        {(allMessages.length ?? 0) > 4 && (
          <button
            type="button"
            title="Ir al inicio de la conversación"
            onClick={scrollToTop}
            className="absolute top-3 right-6 z-10 flex items-center gap-1 text-[11px] font-medium text-muted-foreground bg-white/90 border border-border shadow-sm rounded-full px-2.5 py-1 hover:bg-white hover:text-foreground transition-colors"
          >
            <ArrowUp className="w-3 h-3" />
            Inicio
          </button>
        )}
        <div className="flex flex-col gap-3 p-4 py-3 max-w-3xl mx-auto">
          {isLoadingOlder && (
            <div className="flex justify-center py-2 text-muted-foreground text-xs gap-1.5 items-center">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Cargando mensajes anteriores…
            </div>
          )}
          {(convSearchQuery
            ? allMessages.filter(m => (m.content ?? "").toLowerCase().includes(convSearchQuery.toLowerCase()))
            : allMessages
          ).map((msg, idx, arr) => {
            const prevMsg = idx > 0 ? arr[idx - 1] : null;
            const showSep = !prevMsg ||
              new Date(msg.sentAt).toDateString() !== new Date(prevMsg.sentAt).toDateString();
            return (
              <div key={msg.id} data-msg-id={msg.id}>
                {showSep && <DateSeparator date={new Date(msg.sentAt)} />}
                <MessageBubble
                  msg={msg as Msg}
                  conversationId={conversationId}
                  isDeleting={deletingMsgId === msg.id}
                  onDelete={() => handleDeleteMessage(msg.id)}
                  onCreateTask={(m) => setActiveMsg({ msg: m, type: "task" })}
                  onCreatePipeline={(m) => setActiveMsg({ msg: m, type: "pipeline" })}
                  onPreview={(m) => setPreviewMsg(m)}
                  onForward={(m) => setForwardMsg(m)}
                  onReact={(m, emoji) => handleReact(m, emoji)}
                />
              </div>
            );
          })}
          {!detail.messages?.length && (
            <div className="text-center text-sm text-muted-foreground py-12">
              <MessageCircle className="w-10 h-10 mx-auto mb-3 opacity-30" />Sin mensajes aún.
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      </ScrollArea>

      {/* ── Tasks bar ──────────────────────────────────────────────────── */}
      {tasksBarVisible && detail.tasks && detail.tasks.length > 0 && (
        <div className="px-3 pt-2 pb-2 bg-card border-t border-border flex items-center gap-1.5">
          {/* Scrollable chips */}
          <div className="flex gap-1.5 overflow-x-auto flex-1 min-w-0 scrollbar-none pb-0">
            {detail.tasks.slice(0, 5).map((t: any) => (
              <button key={t.id} onClick={() => navigate("/tasks")}
                className={`flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border bg-muted hover:bg-accent/10 transition-colors whitespace-nowrap flex-shrink-0 ${
                  t.priority === "high" ? "border-red-300 text-red-700" : "border-border"
                }`}>
                <CheckSquare className="w-3 h-3 text-primary flex-shrink-0" />
                {t.title}
                <ArrowRight className="w-3 h-3 text-muted-foreground flex-shrink-0" />
              </button>
            ))}
          </div>
          {/* Close button */}
          <button
            type="button"
            onClick={() => setTasksBarVisible(false)}
            title="Cerrar panel de tareas"
            className="flex-shrink-0 p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors ml-1"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ── AI Suggestion Panel ────────────────────────────────────────── */}
      {aiResult && (
        <AiSuggestionPanel
          result={aiResult}
          onUse={(text) => setReplyText(text)}
          onClose={() => setAiResult(null)}
        />
      )}

      {/* ── Disconnected banner ────────────────────────────────────────── */}
      {!isWaConnected && (
        <div className="mx-3 mb-0 mt-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 flex items-center gap-3">
          <WifiOff className="w-4 h-4 text-amber-600 flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-amber-800 leading-tight">WhatsApp desconectado</p>
            <p className="text-[11px] text-amber-700 leading-snug mt-0.5">
              {(wpStatus as any)?.state === "reconnecting"
                ? "Reconectando… los mensajes se enviarán automáticamente al restablecer la conexión."
                : "Podés escribir mensajes — quedarán en cola y se enviarán cuando te conectes."}
            </p>
          </div>
          <button
            className="text-[10px] font-medium text-amber-700 underline underline-offset-2 hover:text-amber-900 whitespace-nowrap"
            onClick={() => navigate("/settings")}
          >
            Conectar →
          </button>
        </div>
      )}

      {/* ── Reply area ─────────────────────────────────────────────────── */}
      <MessageComposer
        conversationId={conversationId}
        replyText={replyText}
        setReplyText={setReplyText}
        onSend={handleSend}
        onSuggest={handleSuggest}
        fileInputRef={fileInputRef}
        onFileChosen={handleFileChosen}
        onSendContact={() => setShowSendContact(true)}
        isRecording={isRecording}
        recordingSec={recordingSec}
        onStartRecording={startRecording}
        onStopRecording={stopRecording}
        onCancelRecording={cancelRecording}
        pendingAttachments={pendingAttachments}
        onRemoveAttachment={(i) => {
          const att = pendingAttachments[i];
          revokeUrl(att?.previewUrl);
          setPendingAttachments(prev => prev.filter((_, idx) => idx !== i));
        }}
        onClearAttachments={() => {
          pendingAttachments.forEach(a => revokeUrl(a.previewUrl));
          setPendingAttachments([]);
        }}
        pendingAudio={pendingAudio}
        onRemoveAudio={() => { revokeUrl(pendingAudio?.url); setPendingAudio(null); }}
        isSuggesting={isSuggesting}
        isSendingMedia={isSendingMedia}
        isSendingText={sendReply.isPending}
        isWaConnected={isWaConnected}
        textareaRef={textareaRef}
      />

      {/* ── Modals ─────────────────────────────────────────────────────── */}
      <MediaPreviewModal
        message={previewMsg}
        onClose={() => setPreviewMsg(null)}
        conversationOptions={forwardOptions}
        onOpenConversation={(id) => {
          setPreviewMsg(null);
          sessionStorage.setItem("cw_open_conv", String(id));
          navigate("/conversations");
        }}
      />
      <ForwardDialog
        open={!!forwardMsg}
        message={forwardMsg}
        targets={forwardOptions}
        onClose={() => setForwardMsg(null)}
        onOpenConversation={(id) => {
          setForwardMsg(null);
          sessionStorage.setItem("cw_open_conv", String(id));
          navigate("/conversations");
        }}
      />
      <SendContactDialog
        open={showSendContact}
        conversationId={conversationId!}
        onClose={() => setShowSendContact(false)}
      />
      {activeMsg?.type === "task" && (
        <QuickTaskModal
          msg={activeMsg.msg}
          conversationId={conversationId}
          clientId={clientId}
          contactName={detail.contactName}
          onClose={() => setActiveMsg(null)}
          onCreated={() => { refreshConvMeta(); queryClient.invalidateQueries({ queryKey: ["/api/tasks"] }); }}
        />
      )}

      {activeMsg?.type === "pipeline" && (
        <QuickPipelineModal
          msg={activeMsg.msg}
          clientId={clientId}
          contactName={detail.contactName}
          onClose={() => setActiveMsg(null)}
          onCreated={() => queryClient.invalidateQueries({ queryKey: ["/api/pipeline"] })}
          onNeedClient={() => setShowLinkClient(true)}
        />
      )}

      {/* ── Photo viewer modal ──────────────────────────────────────────── */}
      {photoModal && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center bg-black/85 backdrop-blur-sm"
          onClick={() => setPhotoModal(null)}
        >
          <div
            className="relative max-w-[90vw] max-h-[90vh] flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close button */}
            <button
              className="absolute -top-10 right-0 text-white/70 hover:text-white transition-colors"
              onClick={() => setPhotoModal(null)}
            >
              <X className="w-6 h-6" />
            </button>
            {/* Photo */}
            <img
              src={photoModal}
              alt="Foto de perfil"
              className="max-w-[80vw] max-h-[80vh] object-contain rounded-2xl shadow-2xl ring-1 ring-white/10"
            />
            <p className="text-white/50 text-xs">Hacé clic fuera para cerrar</p>
          </div>
        </div>
      )}

      {showClientView && clientLinked && (
        <ClientViewModal
          client={clientLinked}
          conversationId={conversationId}
          onClose={() => setShowClientView(false)}
          onUnlinked={() => {
            refreshConvMeta();
            queryClient.invalidateQueries({ queryKey: ["/api/clients"] });
          }}
          onChangeClient={() => {
            setShowClientView(false);
            setShowLinkClient(true);
          }}
        />
      )}

      {analyzePanel && (
        <AnalyzePanel
          result={analyzePanel}
          conversationId={conversationId}
          onClose={() => setAnalyzePanel(null)}
          onSaved={() => {
            queryClient.invalidateQueries({ queryKey: ["/api/tasks"] });
            queryClient.invalidateQueries({ queryKey: ["/api/dashboard/stats"] });
          }}
        />
      )}

      {showLinkClient && (
        <LinkClientModal
          conversationId={conversationId}
          contactName={detail.contactName}
          contactPhone={detail.contactPhone}
          onClose={() => setShowLinkClient(false)}
          onLinked={() => {
            refreshConvMeta();
            queryClient.invalidateQueries({ queryKey: ["/api/clients"] });
          }}
        />
      )}

      {/* ── Queue confirmation dialog ───────────────────────────────────── */}
      <Dialog open={showQueueDialog} onOpenChange={setShowQueueDialog}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <div className="flex items-center gap-3 mb-1">
              <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center flex-shrink-0">
                <WifiOff className="w-5 h-5 text-amber-600" />
              </div>
              <DialogTitle className="text-base leading-snug">
                WhatsApp no está conectado
              </DialogTitle>
            </div>
          </DialogHeader>
          <div className="space-y-3 text-sm text-muted-foreground">
            <div className="rounded-xl border border-amber-100 bg-amber-50 p-3">
              <p className="font-medium text-amber-800 text-[13px] mb-1">Mensaje en cola</p>
              <p className="text-amber-700 text-[12px] leading-relaxed">
                El mensaje quedará guardado y se enviará automáticamente cuando WhatsApp se conecte.
              </p>
            </div>
            <p className="text-[12px]">
              También podés ir a <strong>Configuración</strong> para conectar tu dispositivo ahora.
            </p>
          </div>
          <DialogFooter className="flex gap-2 mt-2">
            <Button variant="outline" size="sm" onClick={() => { setShowQueueDialog(false); navigate("/settings"); }}
              className="text-xs">
              Ir a Configuración
            </Button>
            <Button size="sm" className="bg-amber-500 hover:bg-amber-600 text-white text-xs"
              onClick={handleQueueConfirm} disabled={sendReply.isPending}>
              {sendReply.isPending
                ? <><Loader2 className="w-3 h-3 mr-1.5 animate-spin" />Guardando…</>
                : <><Timer className="w-3 h-3 mr-1.5" />Encolar mensaje</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Calendar Event Modal ─────────────────────────────────────────── */}
      <CalendarEventModal
        open={showCalModal}
        onClose={() => setShowCalModal(false)}
        prefill={{
          clientId: clientId,
          clientName: clientLinked?.name ?? detail.contactName,
          company: clientLinked?.company ?? null,
          phone: clientLinked?.phone ?? (detail as any).contactPhone ?? null,
          email: (clientLinked as any)?.email ?? null,
          conversationId: conversationId,
          description: (detail as any).aiSummary
            ? `Contexto: ${(detail as any).aiSummary}`.substring(0, 300)
            : undefined,
        }}
      />
    </Card>
  );
}

// ─── Message Actions (reaction bar + dropdown) ────────────────────────────────
function MsgActions({ msg, isDeleting, onDelete, onCreateTask, onCreatePipeline, onForward, onReact }: {
  msg: Msg; isDeleting: boolean; onDelete: () => void;
  onCreateTask: () => void; onCreatePipeline: () => void;
  onForward: () => void; onReact: (emoji: string) => void;
}) {
  return (
    <div className="opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0 mb-1 flex items-center gap-0.5">
      <ReactionBar onReact={onReact} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors" disabled={isDeleting}>
            {isDeleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <MoreVertical className="w-4 h-4" />}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem onClick={onForward}>
            <Forward className="w-4 h-4 mr-2 text-primary" />Reenviar
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={onCreateTask}>
            <CheckSquare className="w-4 h-4 mr-2 text-primary" />Crear tarea
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onCreatePipeline}>
            <TrendingUp className="w-4 h-4 mr-2 text-primary" />Agregar al pipeline
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={onDelete} className="text-destructive focus:text-destructive">
            <Trash2 className="w-4 h-4 mr-2" />Eliminar mensaje
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

// ─── Send Contact Dialog ───────────────────────────────────────────────────────
// Step 1 = select (multi-checkbox)  →  Step 2 = confirm  →  Step 3 = success
type SCDClient = { id: number; name: string; phone: string; company?: string | null; profilePicUrl?: string | null };

function SendContactDialog({
  open, conversationId, onClose,
}: { open: boolean; conversationId: number; onClose: () => void }) {
  const { data: allClients } = useListClients();
  const [step, setStep]         = useState<"select" | "confirm" | "done">("select");
  const [search, setSearch]     = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [sending, setSending]   = useState(false);
  const [error, setError]       = useState<string | null>(null);

  const allList = (allClients ?? []) as SCDClient[];

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return allList;
    return allList.filter(c =>
      c.name.toLowerCase().includes(q) ||
      (c.phone ?? "").includes(q) ||
      (c.company ?? "").toLowerCase().includes(q),
    );
  }, [allList, search]);

  const selectedClients = useMemo(
    () => allList.filter(c => selected.has(c.id)),
    [allList, selected],
  );

  const toggle = (id: number) =>
    setSelected(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const handleConfirm = async () => {
    setSending(true); setError(null);
    try {
      await apiFetch(`/conversations/${conversationId}/send-contact`, {
        method: "POST",
        body: JSON.stringify({ clientIds: [...selected] }),
      });
      setStep("done");
    } catch (e: any) {
      setError(e.message ?? "Error al enviar");
    } finally {
      setSending(false);
    }
  };

  const handleClose = () => {
    setStep("select"); setSearch(""); setSelected(new Set());
    setError(null); setSending(false);
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={v => { if (!v) handleClose(); }}>
      <DialogContent className="max-w-sm p-0 gap-0 flex flex-col max-h-[80vh]">

        {/* ── Header ── */}
        <DialogHeader className="px-4 pt-4 pb-3 border-b flex-shrink-0">
          <DialogTitle className="flex items-center gap-2 text-base">
            <User className="w-4 h-4 text-primary" />
            {step === "select"  && "Enviar contacto"}
            {step === "confirm" && "Confirmar envío"}
            {step === "done"    && "Contacto enviado"}
          </DialogTitle>
        </DialogHeader>

        {/* ── Step 1: select ── */}
        {step === "select" && (
          <>
            <div className="px-3 pt-3 pb-2 flex-shrink-0">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-muted-foreground" />
                <Input
                  className="pl-8 h-8 text-sm"
                  placeholder="Buscar cliente…"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  autoFocus
                />
              </div>
              {selected.size > 0 && (
                <p className="text-[11px] text-primary mt-1.5 font-medium">
                  {selected.size} seleccionado{selected.size > 1 ? "s" : ""}
                </p>
              )}
            </div>

            <ScrollArea className="flex-1 min-h-0">
              <div className="divide-y divide-border">
                {filtered.map(c => {
                  const checked = selected.has(c.id);
                  return (
                    <button
                      key={c.id}
                      className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors
                        ${checked ? "bg-primary/5" : "hover:bg-muted/50"}`}
                      onClick={() => toggle(c.id)}
                    >
                      {/* custom checkbox */}
                      <div className={`w-4 h-4 rounded border flex-shrink-0 flex items-center justify-center transition-colors
                        ${checked ? "bg-primary border-primary" : "border-muted-foreground/40"}`}>
                        {checked && <Check className="w-2.5 h-2.5 text-white" />}
                      </div>
                      <ClientAvatar
                        name={c.name}
                        company={c.company}
                        profilePicUrl={c.profilePicUrl}
                        size="sm"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{c.name}</p>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {c.phone}{c.company ? ` · ${c.company}` : ""}
                        </p>
                      </div>
                    </button>
                  );
                })}
                {filtered.length === 0 && (
                  <p className="py-8 text-center text-xs text-muted-foreground">
                    No se encontraron clientes.
                  </p>
                )}
              </div>
            </ScrollArea>

            <div className="px-4 py-3 border-t flex-shrink-0 flex gap-2">
              <Button variant="ghost" size="sm" className="flex-1" onClick={handleClose}>
                Cancelar
              </Button>
              <Button
                size="sm" className="flex-1"
                disabled={selected.size === 0}
                onClick={() => setStep("confirm")}
              >
                Continuar ({selected.size})
              </Button>
            </div>
          </>
        )}

        {/* ── Step 2: confirm ── */}
        {step === "confirm" && (
          <>
            <ScrollArea className="flex-1 min-h-0 py-2">
              <p className="px-4 pt-2 pb-3 text-xs text-muted-foreground">
                Se enviará{selectedClients.length > 1 ? "n" : ""} {selectedClients.length} contacto{selectedClients.length > 1 ? "s" : ""} en este chat:
              </p>
              <div className="divide-y divide-border">
                {selectedClients.map(c => (
                  <div key={c.id} className="flex items-center gap-3 px-4 py-2.5">
                    <ClientAvatar
                      name={c.name}
                      company={c.company}
                      profilePicUrl={c.profilePicUrl}
                      size="sm"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{c.name}</p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {c.phone}{c.company ? ` · ${c.company}` : ""}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              {error && (
                <p className="px-4 pt-2 text-xs text-destructive">{error}</p>
              )}
            </ScrollArea>

            <div className="px-4 py-3 border-t flex-shrink-0 flex gap-2">
              <Button variant="ghost" size="sm" className="flex-1"
                onClick={() => { setError(null); setStep("select"); }}
                disabled={sending}>
                Atrás
              </Button>
              <Button size="sm" className="flex-1" onClick={handleConfirm} disabled={sending}>
                {sending
                  ? <><Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />Enviando…</>
                  : "Enviar"}
              </Button>
            </div>
          </>
        )}

        {/* ── Step 3: done ── */}
        {step === "done" && (
          <div className="flex flex-col items-center gap-3 py-10 px-4 text-center">
            <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center">
              <Check className="w-5 h-5 text-emerald-600" />
            </div>
            <p className="text-sm font-medium text-foreground">
              {selectedClients.length > 1
                ? `${selectedClients.length} contactos enviados`
                : `Contacto enviado`}
            </p>
            <Button size="sm" variant="outline" onClick={handleClose}>Cerrar</Button>
          </div>
        )}

      </DialogContent>
    </Dialog>
  );
}

export default function Conversations() {
  return (
    <ConversationsErrorBoundary>
      <ConversationsInner />
    </ConversationsErrorBoundary>
  );
}
