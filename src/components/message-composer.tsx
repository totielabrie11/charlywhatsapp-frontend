/**
 * MessageComposer — barra de mensajes mejorada
 *
 * Mejoras sobre el input original:
 *  • Redimensionable en alto (grip en el borde superior) — persiste en localStorage
 *  • Toolbar colapsa automáticamente cuando el composer crece (fluye hacia abajo)
 *  • ⋯ pill para mostrar/ocultar la toolbar colapsada
 *  • Borradores automáticos por conversación (localStorage, se restauran al volver)
 *  • Comandos rápidos "/" → palette de plantillas de marketing
 *  • Contador de caracteres discreto en la esquina inferior derecha
 */
import { useState, useEffect, useRef, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import EmojiPicker, { EmojiClickData, Theme } from "emoji-picker-react";
import {
  Bot, Paperclip, User, Smile, Mic, MicOff, Send, Loader2,
  Square, X, File, Timer, MoreHorizontal, ChevronUp, ChevronDown,
  FileText, ImageIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";

// ─── API helper (same API_BASE as conversations.tsx) ──────────────────────────
import { apiFetch as localFetch } from "@/lib/api";

// ─── Types ────────────────────────────────────────────────────────────────────

interface PendingAttachment {
  file: File;
  base64: string;
  mimeType: string;
  mediaKind: "image" | "audio" | "document";
  previewUrl?: string;
}

interface PendingAudio {
  base64: string;
  mimeType: string;
  durationSec: number;
  url: string;
}

export interface MessageComposerProps {
  conversationId: number | null;
  replyText: string;
  setReplyText: (t: string) => void;
  onSend: () => void;
  onSuggest: () => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onFileChosen: (file: File) => void;
  onSendContact: () => void;
  isRecording: boolean;
  recordingSec: number;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onCancelRecording: () => void;
  pendingAttachments: PendingAttachment[];
  onRemoveAttachment: (index: number) => void;
  onClearAttachments: () => void;
  pendingAudio: PendingAudio | null;
  onRemoveAudio: () => void;
  isSuggesting: boolean;
  isSendingMedia: boolean;
  isSendingText: boolean;
  isWaConnected: boolean;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const STORAGE_HEIGHT  = "cw_composer_height";
const DRAFT_PREFIX    = "cw_draft_";
const EXPAND_THRESHOLD = 90; // px — above this toolbar moves below the input
const MIN_HEIGHT      = 56;
const MAX_HEIGHT      = 380;
const CHAR_WARN       = 400;

// ─── Types for palettes ───────────────────────────────────────────────────────

interface MarketingTemplate { id: number; name: string; bodyText: string; }
interface MarketingAsset   { id: number; name: string; mimeType: string; url: string; thumbnailUrl?: string; }

function SlashPalette({
  query, onSelect, onClose,
}: {
  query: string;
  onSelect: (t: MarketingTemplate) => void;
  onClose: () => void;
}) {
  const { data: templates = [] } = useQuery<MarketingTemplate[]>({
    queryKey: ["/api/marketing/templates-palette"],
    queryFn: () => localFetch("/marketing/templates"),
    staleTime: 60_000,
  });

  const filtered = templates.filter(
    t => t.name.toLowerCase().includes(query.toLowerCase()) ||
         t.bodyText.toLowerCase().includes(query.toLowerCase()),
  );

  if (filtered.length === 0 && query.length > 0) return null;

  return (
    <div className="absolute bottom-full left-0 right-0 mb-1 bg-popover border border-border rounded-xl shadow-xl z-50 overflow-hidden max-h-60 overflow-y-auto msg-enter">
      <div className="px-3 py-2 border-b border-border flex items-center justify-between">
        <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
          <FileText className="w-3 h-3" />
          Plantillas
          {query && <span className="text-foreground">· "{query}"</span>}
        </span>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
          <X className="w-3 h-3" />
        </button>
      </div>
      {templates.length === 0 && (
        <div className="px-3 py-4 text-xs text-muted-foreground text-center">
          No hay plantillas. Creá una en Marketing → Plantillas.
        </div>
      )}
      {filtered.map(t => (
        <button
          key={t.id}
          onClick={() => onSelect(t)}
          className="w-full px-3 py-2.5 text-left hover:bg-muted/60 transition-colors border-b border-border/50 last:border-0 group"
        >
          <p className="text-xs font-semibold text-foreground">{t.name}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5 line-clamp-2 group-hover:line-clamp-none transition-all">
            {t.bodyText}
          </p>
        </button>
      ))}
    </div>
  );
}

// ─── // Library palette ───────────────────────────────────────────────────────

function DoubleslashPalette({
  query, onSelect, onClose,
}: {
  query: string;
  onSelect: (a: MarketingAsset) => void;
  onClose: () => void;
}) {
  const { data: assets = [], isLoading } = useQuery<MarketingAsset[]>({
    queryKey: ["/api/marketing/assets-palette"],
    queryFn: () => localFetch("/marketing/assets"),
    staleTime: 60_000,
  });

  const filtered = assets.filter(a =>
    a.name.toLowerCase().includes(query.toLowerCase()),
  );

  if (!isLoading && filtered.length === 0 && query.length > 0) return null;

  return (
    <div className="absolute bottom-full left-0 right-0 mb-1 bg-popover border border-border rounded-xl shadow-xl z-50 overflow-hidden max-h-64 overflow-y-auto msg-enter">
      <div className="px-3 py-2 border-b border-border flex items-center justify-between sticky top-0 bg-popover">
        <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
          <ImageIcon className="w-3 h-3" />
          Biblioteca
          {query && <span className="text-foreground">· &ldquo;{query}&rdquo;</span>}
        </span>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
          <X className="w-3 h-3" />
        </button>
      </div>

      {isLoading && (
        <div className="px-3 py-4 flex justify-center">
          <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
        </div>
      )}

      {!isLoading && assets.length === 0 && (
        <div className="px-3 py-4 text-xs text-muted-foreground text-center">
          No hay activos. Subí imágenes en Marketing → Biblioteca.
        </div>
      )}

      {filtered.map(a => {
        const isImg = a.mimeType.startsWith("image/");
        const thumb = a.thumbnailUrl || (isImg ? a.url : null);
        return (
          <button
            key={a.id}
            onClick={() => onSelect(a)}
            className="w-full px-3 py-2 text-left hover:bg-muted/60 transition-colors border-b border-border/50 last:border-0 flex items-center gap-2.5 group"
          >
            {thumb ? (
              <img src={thumb} className="w-10 h-10 rounded-lg object-cover flex-shrink-0 border border-border" alt="" />
            ) : (
              <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
                <FileText className="w-5 h-5 text-primary" />
              </div>
            )}
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-foreground truncate">{a.name}</p>
              <p className="text-[10px] text-muted-foreground">
                {isImg ? "Imagen" : (a.mimeType.split("/")[1]?.toUpperCase() ?? "Archivo")}
              </p>
            </div>
          </button>
        );
      })}
    </div>
  );
}

// ─── Toolbar buttons (reusable) ───────────────────────────────────────────────

function ToolbarButtons({
  onSuggest, onAttach, onSendContact, onEmojiToggle,
  onMic, isRecording, isSuggesting, isSendingMedia,
  attachmentCount, pendingAudio,
  emojiOpen,
}: {
  onSuggest: () => void;
  onAttach: () => void;
  onSendContact: () => void;
  onEmojiToggle: () => void;
  onMic: () => void;
  isRecording: boolean;
  isSuggesting: boolean;
  isSendingMedia: boolean;
  attachmentCount: number;
  pendingAudio: PendingAudio | null;
  emojiOpen: boolean;
}) {
  return (
    <>
      <Button variant="outline" size="icon"
        className="flex-shrink-0 border-primary/50 text-primary hover:bg-primary/5 h-9 w-9"
        onClick={onSuggest} disabled={isSuggesting || isRecording}
        title="Asistente IA — sugerir respuesta">
        {isSuggesting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bot className="w-4 h-4" />}
      </Button>

      <Button variant="outline" size="icon"
        className="flex-shrink-0 text-muted-foreground hover:text-foreground hover:bg-muted/50 h-9 w-9"
        onClick={onAttach} disabled={isSendingMedia || isRecording}
        title="Adjuntar archivo">
        <Paperclip className="w-4 h-4" />
      </Button>

      <Button variant="outline" size="icon"
        className="flex-shrink-0 text-muted-foreground hover:text-foreground hover:bg-muted/50 h-9 w-9"
        onClick={onSendContact} disabled={isRecording}
        title="Enviar contacto del CRM">
        <User className="w-4 h-4" />
      </Button>

      <Button variant="outline" size="icon"
        className={`flex-shrink-0 h-9 w-9 ${emojiOpen ? "border-primary/50 text-primary bg-primary/5" : "text-muted-foreground hover:text-foreground hover:bg-muted/50"}`}
        onClick={onEmojiToggle} disabled={isRecording}
        title="Insertar emoji">
        <Smile className="w-4 h-4" />
      </Button>

      <Button variant="outline" size="icon"
        className={`flex-shrink-0 h-9 w-9 transition-colors ${
          isRecording
            ? "border-red-400 text-red-500 bg-red-50 hover:bg-red-100"
            : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
        }`}
        onClick={onMic}
        disabled={isSendingMedia || attachmentCount > 0 || !!pendingAudio}
        title={isRecording ? "Detener grabación" : "Grabar mensaje de voz"}>
        {isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
      </Button>
    </>
  );
}

// ─── MessageComposer ──────────────────────────────────────────────────────────

export function MessageComposer({
  conversationId,
  replyText, setReplyText,
  onSend, onSuggest,
  fileInputRef, onFileChosen,
  onSendContact,
  isRecording, recordingSec,
  onStartRecording, onStopRecording, onCancelRecording,
  pendingAttachments, onRemoveAttachment, onClearAttachments,
  pendingAudio, onRemoveAudio,
  isSuggesting, isSendingMedia, isSendingText,
  isWaConnected,
  textareaRef,
}: MessageComposerProps) {

  // ── Composer height (persisted) ─────────────────────────────────────────────
  const [composerHeight, setComposerHeight] = useState<number>(() => {
    const stored = localStorage.getItem(STORAGE_HEIGHT);
    return stored ? Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, parseInt(stored, 10))) : MIN_HEIGHT;
  });
  const heightRef = useRef(composerHeight);
  const isExpanded = composerHeight > EXPAND_THRESHOLD;

  // ── Toolbar visibility in expanded mode ─────────────────────────────────────
  const [toolbarVisible, setToolbarVisible] = useState(false);

  // ── Drag-to-resize ──────────────────────────────────────────────────────────
  const onResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const startY    = e.clientY;
    const startH    = heightRef.current;

    const onMove = (ev: MouseEvent) => {
      const delta  = startY - ev.clientY; // up → positive → taller
      const newH   = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, startH + delta));
      heightRef.current = newH;
      setComposerHeight(newH);
    };

    const onUp = () => {
      localStorage.setItem(STORAGE_HEIGHT, String(heightRef.current));
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup",   onUp);
    };

    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup",   onUp);
  }, []);

  // Double-click grip → reset to default
  const onResizeDblClick = () => {
    const h = MIN_HEIGHT;
    heightRef.current = h;
    setComposerHeight(h);
    localStorage.setItem(STORAGE_HEIGHT, String(h));
    setToolbarVisible(false);
  };

  // ── Draft save/restore ──────────────────────────────────────────────────────
  const prevConvRef = useRef<number | null>(null);

  useEffect(() => {
    const prev = prevConvRef.current;

    // Save previous draft
    if (prev !== null && prev !== conversationId) {
      if (replyText.trim()) {
        localStorage.setItem(`${DRAFT_PREFIX}${prev}`, replyText);
      } else {
        localStorage.removeItem(`${DRAFT_PREFIX}${prev}`);
      }
    }

    // Restore new draft (only if textarea is currently empty to not clobber)
    if (conversationId !== null && conversationId !== prev) {
      const saved = localStorage.getItem(`${DRAFT_PREFIX}${conversationId}`);
      if (saved) setReplyText(saved);
      else if (prev !== null) setReplyText(""); // clear when switching to a conversation with no draft
    }

    prevConvRef.current = conversationId;
  }, [conversationId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Clear draft on successful send
  const handleSend = useCallback(() => {
    if (conversationId !== null) {
      localStorage.removeItem(`${DRAFT_PREFIX}${conversationId}`);
    }
    onSend();
  }, [conversationId, onSend]);

  // Draft indicator
  const hasDraft = !!conversationId && !replyText &&
    !!localStorage.getItem(`${DRAFT_PREFIX}${conversationId}`);

  // ── Emoji picker ─────────────────────────────────────────────────────────────
  const [showEmoji, setShowEmoji]   = useState(false);
  const [emojiPickerSize]           = useState({ width: 320, height: 380 });
  const emojiRef                    = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showEmoji) return;
    const handler = (e: MouseEvent) => {
      if (emojiRef.current && !emojiRef.current.contains(e.target as Node)) {
        setShowEmoji(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [showEmoji]);

  const handleEmojiClick = useCallback((data: EmojiClickData) => {
    const ta = textareaRef.current;
    if (!ta) { setReplyText(replyText + data.emoji); return; }
    const start = ta.selectionStart ?? replyText.length;
    const end   = ta.selectionEnd   ?? replyText.length;
    const next  = replyText.slice(0, start) + data.emoji + replyText.slice(end);
    setReplyText(next);
    setShowEmoji(false);
    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(start + data.emoji.length, start + data.emoji.length);
    });
  }, [replyText, setReplyText, textareaRef]);

  // ── Drag & drop ─────────────────────────────────────────────────────────────
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  // ── Slash / doubleslash command palettes ─────────────────────────────────────
  const [slashQuery, setSlashQuery]             = useState<string | null>(null);
  const [doubleslashQuery, setDoubleslashQuery] = useState<string | null>(null);
  const [loadingAsset, setLoadingAsset]         = useState(false);

  const detectSlash = (text: string) => {
    const lastSegment = text.split(/[\n\s]/).pop() ?? "";
    if (lastSegment.startsWith("//")) {
      setSlashQuery(null);
      setDoubleslashQuery(lastSegment.slice(2));
    } else if (lastSegment.startsWith("/")) {
      setDoubleslashQuery(null);
      setSlashQuery(lastSegment.slice(1));
    } else {
      setSlashQuery(null);
      setDoubleslashQuery(null);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setReplyText(val);
    detectSlash(val);
    // Persist draft immediately on every keystroke so the conversation list
    // picks it up as soon as the user clicks away (no delayed effect needed).
    if (conversationId !== null) {
      if (val.trim()) {
        localStorage.setItem(`${DRAFT_PREFIX}${conversationId}`, val);
      } else {
        localStorage.removeItem(`${DRAFT_PREFIX}${conversationId}`);
      }
    }
  };

  const handleTemplateSelect = (t: MarketingTemplate) => {
    const lastPart    = replyText.split(/[\n\s]/).pop() ?? "";
    const withoutSlash = lastPart.startsWith("/")
      ? replyText.slice(0, replyText.length - lastPart.length)
      : replyText + " ";
    setReplyText(withoutSlash + t.bodyText);
    setSlashQuery(null);
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const handleAssetSelect = async (asset: MarketingAsset) => {
    setDoubleslashQuery(null);
    // Remove the // token from the textarea
    const lastPart = replyText.split(/[\n\s]/).pop() ?? "";
    if (lastPart.startsWith("//")) {
      const withoutToken = replyText.slice(0, replyText.length - lastPart.length);
      setReplyText(withoutToken.trimEnd());
    }
    setLoadingAsset(true);
    try {
      const resp = await fetch(asset.url);
      if (!resp.ok) throw new Error("fetch failed");
      const blob = await resp.blob();
      const ext  = asset.mimeType.split("/")[1] ?? "bin";
      const safeName = asset.name.includes(".") ? asset.name : `${asset.name}.${ext}`;
      const file = new globalThis.File([blob], safeName, { type: asset.mimeType });
      onFileChosen(file);
    } catch {
      // silently fall through — user can use the attach button instead
    } finally {
      setLoadingAsset(false);
      requestAnimationFrame(() => textareaRef.current?.focus());
    }
  };

  // ── Char counter ─────────────────────────────────────────────────────────────
  const charCount  = replyText.length;
  const lineCount  = replyText.split("\n").length;
  const showCounter = charCount > 50;

  // ── Keyboard shortcuts ────────────────────────────────────────────────────────
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Close palettes on Escape
    if (e.key === "Escape" && slashQuery !== null)       { setSlashQuery(null);       return; }
    if (e.key === "Escape" && doubleslashQuery !== null) { setDoubleslashQuery(null); return; }
    // Navigate slash palette (future: arrow keys)
    // Send on Enter (no modifier)
    if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault(); handleSend(); return;
    }
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault(); handleSend(); return;
    }
    // Ctrl+L → clear
    if (e.key.toLowerCase() === "l" && e.ctrlKey && !e.metaKey) {
      e.preventDefault(); setReplyText(""); setSlashQuery(null); return;
    }
  };

  // ── Paste (images) ────────────────────────────────────────────────────────────
  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const img   = items.find(i => i.type.startsWith("image/"));
    if (!img) return;
    const blob  = img.getAsFile();
    if (!blob)  return;
    e.preventDefault();
    const ext  = img.type.split("/")[1] ?? "png";
    const file = new globalThis.File([blob], `imagen-pegada-${Date.now()}.${ext}`, { type: img.type });
    onFileChosen(file);
  };

  // ── Textarea auto-height within composer ─────────────────────────────────────
  // Textarea fills the available space minus toolbar row (if visible below)
  const textareaMinH = Math.max(36, composerHeight - (isExpanded ? 52 : 0) - 24);

  const hasContent = !!replyText.trim() || pendingAttachments.length > 0 || !!pendingAudio;
  const isQueued   = !isWaConnected && hasContent;

  // ── Toolbar props bundle ──────────────────────────────────────────────────────
  const toolbarProps = {
    onSuggest, onAttach: () => fileInputRef.current?.click(),
    onSendContact, onEmojiToggle: () => setShowEmoji(v => !v),
    onMic: isRecording ? onStopRecording : onStartRecording,
    isRecording, isSuggesting, isSendingMedia,
    attachmentCount: pendingAttachments.length, pendingAudio, emojiOpen: showEmoji,
  };

  return (
    <div
      className={`bg-card border-t border-amber-200/60 relative flex flex-col transition-colors select-none
        ${isDraggingOver ? "ring-2 ring-inset ring-primary bg-primary/5" : ""}`}
      style={{ height: composerHeight, minHeight: MIN_HEIGHT }}
      onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setIsDraggingOver(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDraggingOver(false); }}
      onDrop={(e) => {
        e.preventDefault(); e.stopPropagation(); setIsDraggingOver(false);
        Array.from(e.dataTransfer.files).forEach(f => onFileChosen(f));
      }}
    >
      {/* ── Resize grip (top edge) ── */}
      <div
        className="absolute top-0 left-0 right-0 h-2.5 cursor-ns-resize flex items-center justify-center group z-10 hover:bg-primary/5 transition-colors"
        onMouseDown={onResizeStart}
        onDoubleClick={onResizeDblClick}
        title="Arrastrá para ajustar el tamaño del compositor · Doble clic para restablecer"
      >
        <div className="w-10 h-0.5 rounded-full bg-border group-hover:bg-primary/40 transition-colors" />
      </div>

      {/* ── Drag & drop overlay ── */}
      {isDraggingOver && (
        <div className="absolute inset-0 flex flex-col items-center justify-center z-20 pointer-events-none gap-2">
          <Paperclip className="w-8 h-8 text-primary" />
          <p className="text-sm font-semibold text-primary">Soltá el archivo aquí</p>
        </div>
      )}

      {/* ── Slash command palette (/) ── */}
      {slashQuery !== null && (
        <div className="absolute left-0 right-0 bottom-full z-50 px-3 pb-1">
          <SlashPalette
            query={slashQuery}
            onSelect={handleTemplateSelect}
            onClose={() => setSlashQuery(null)}
          />
        </div>
      )}

      {/* ── Library palette (//) ── */}
      {doubleslashQuery !== null && (
        <div className="absolute left-0 right-0 bottom-full z-50 px-3 pb-1">
          <DoubleslashPalette
            query={doubleslashQuery}
            onSelect={handleAssetSelect}
            onClose={() => setDoubleslashQuery(null)}
          />
        </div>
      )}

      {/* ── Emoji picker ── */}
      {showEmoji && (
        <div
          ref={emojiRef}
          className="absolute bottom-full right-2 mb-2 z-50 shadow-xl rounded-lg overflow-hidden msg-enter"
        >
          <EmojiPicker
            onEmojiClick={handleEmojiClick}
            autoFocusSearch={false}
            theme={Theme.LIGHT}
            lazyLoadEmojis
            height={emojiPickerSize.height}
            width={emojiPickerSize.width}
            previewConfig={{ showPreview: false }}
          />
        </div>
      )}

      {/* ── Attachment / Recording previews (compact, inside composer) ── */}
      {!isDraggingOver && (
        <div className="px-3 pt-2 flex-shrink-0 space-y-1.5">

          {/* ── Multi-file attachment grid ── */}
          {pendingAttachments.length > 0 && !isRecording && (
            <div className="space-y-1">
              {/* Header: count + clear-all */}
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-semibold text-muted-foreground flex items-center gap-1">
                  <Paperclip className="w-2.5 h-2.5" />
                  {pendingAttachments.length}/10
                </span>
                <span className="text-[10px] text-muted-foreground/60 flex-1 truncate">
                  {pendingAttachments.length === 1
                    ? pendingAttachments[0].file.name
                    : `${pendingAttachments.length} archivos`}
                </span>
                {pendingAttachments.length > 1 && (
                  <button
                    onClick={onClearAttachments}
                    className="text-[10px] text-destructive/70 hover:text-destructive transition-colors"
                    title="Quitar todos los archivos"
                  >
                    Quitar todos
                  </button>
                )}
              </div>

              {/* Thumbnail chips — horizontal scroll */}
              <div className="flex gap-1.5 overflow-x-auto pb-0.5 scrollbar-thin">
                {pendingAttachments.map((att, i) => {
                  const ext = att.file.name.split(".").pop()?.slice(0, 4).toUpperCase() ?? "FILE";
                  const sizeKB = (att.file.size / 1024).toFixed(0);
                  return (
                    <div key={i} className="relative flex-shrink-0 group/chip">
                      {att.mediaKind === "image" && att.previewUrl ? (
                        <img
                          src={att.previewUrl}
                          className="w-14 h-14 rounded-lg object-cover border border-border"
                          alt={att.file.name}
                          title={`${att.file.name} · ${sizeKB} KB`}
                        />
                      ) : (
                        <div
                          className="w-14 h-14 rounded-lg border border-border bg-muted/60 flex flex-col items-center justify-center gap-0.5 px-1"
                          title={`${att.file.name} · ${sizeKB} KB`}
                        >
                          <File className="w-5 h-5 text-primary/70" />
                          <span className="text-[8px] font-bold text-muted-foreground leading-none">{ext}</span>
                        </div>
                      )}
                      {/* Hover label */}
                      <div className="absolute bottom-0 left-0 right-0 bg-black/60 text-white text-[8px] rounded-b-lg px-1 py-0.5 truncate leading-tight opacity-0 group-hover/chip:opacity-100 transition-opacity pointer-events-none">
                        {att.file.name}
                      </div>
                      {/* × remove */}
                      <button
                        onClick={() => onRemoveAttachment(i)}
                        className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-destructive text-destructive-foreground rounded-full flex items-center justify-center opacity-0 group-hover/chip:opacity-100 transition-opacity shadow z-10"
                        title={`Quitar ${att.file.name}`}
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Recording */}
          {isRecording && (
            <div className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse flex-shrink-0" />
              <span className="text-xs font-semibold text-red-700 tabular-nums flex-1">
                Grabando… {String(Math.floor(recordingSec / 60)).padStart(2, "0")}:{String(recordingSec % 60).padStart(2, "0")}
              </span>
              <Button size="sm" variant="destructive" onClick={onStopRecording} className="h-7 px-2.5 gap-1 text-xs flex-shrink-0">
                <Square className="w-3 h-3 fill-current" />Detener
              </Button>
              <button onClick={onCancelRecording} className="p-1 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors flex-shrink-0" title="Cancelar">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Pending audio preview */}
          {pendingAudio && !isRecording && (
            <div className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg border border-primary/20 bg-primary/5">
              <Mic className="w-3.5 h-3.5 text-primary flex-shrink-0" />
              <audio controls className="h-8 flex-1 min-w-0" src={pendingAudio.url} />
              <span className="text-[10px] text-muted-foreground tabular-nums flex-shrink-0">
                {String(Math.floor(pendingAudio.durationSec / 60)).padStart(2, "0")}:{String(pendingAudio.durationSec % 60).padStart(2, "0")}
              </span>
              <button onClick={onRemoveAudio} className="p-1 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors flex-shrink-0" title="Descartar">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── Main input row ── */}
      <div className="flex-1 flex gap-2 items-end px-3 pb-2.5 pt-1 min-h-0 relative select-text">

        {/* COMPACT MODE: toolbar inline */}
        {!isExpanded && (
          <div className="flex gap-1.5 items-end flex-shrink-0">
            <ToolbarButtons {...toolbarProps} />
          </div>
        )}

        {/* EXPANDED MODE: ⋯ pill to toggle toolbar */}
        {isExpanded && (
          <div className="flex-shrink-0 self-end">
            <button
              onClick={() => setToolbarVisible(v => !v)}
              className={`flex items-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-medium transition-all ${
                toolbarVisible
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-muted text-muted-foreground border-border hover:border-primary/40 hover:text-foreground"
              }`}
              title={toolbarVisible ? "Ocultar herramientas" : "Mostrar herramientas"}
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
              {toolbarVisible ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
            </button>
          </div>
        )}

        {/* Textarea container */}
        <div className="relative flex-1 min-w-0 min-h-0">
          {!isRecording && !pendingAudio ? (
            <>
              <textarea
                ref={textareaRef}
                value={replyText}
                onChange={handleChange}
                onKeyDown={onKeyDown}
                onPaste={onPaste}
                placeholder={
                  pendingAttachments.length > 0
                    ? "Añadí un comentario (opcional)…"
                    : slashQuery !== null
                      ? "Escribí para filtrar plantillas…"
                      : doubleslashQuery !== null
                        ? "Escribí para filtrar la biblioteca…"
                        : isWaConnected
                          ? 'Escribí tu respuesta… · "/" plantillas · "//" biblioteca'
                          : "Escribí tu respuesta (se enviará al conectarse)…"
                }
                className={`w-full rounded-xl bg-background border px-3 py-2 text-sm resize-none outline-none transition-all scrollbar-thin
                  border-amber-200/80 focus:border-amber-400 focus:ring-1 focus:ring-amber-200/60
                  ${!isWaConnected ? "placeholder:text-amber-500/70" : "placeholder:text-muted-foreground/60"}
                `}
                style={{
                  minHeight: textareaMinH,
                  height: "100%",
                  maxHeight: "100%",
                }}
              />
              {/* Char + line counter */}
              {showCounter && (
                <div className={`absolute bottom-1.5 right-2 text-[9px] tabular-nums pointer-events-none select-none transition-colors ${
                  charCount > CHAR_WARN ? "text-amber-500 font-semibold" : "text-muted-foreground/50"
                }`}>
                  {charCount > 1000 ? `${(charCount / 1000).toFixed(1)}k` : charCount}
                  {lineCount > 1 ? ` · ${lineCount}L` : ""}
                </div>
              )}
              {/* Palette hint */}
              {slashQuery !== null && (
                <div className="absolute top-1.5 right-2 text-[9px] text-primary/60 pointer-events-none">
                  / plantilla
                </div>
              )}
              {doubleslashQuery !== null && (
                <div className="absolute top-1.5 right-2 text-[9px] text-primary/60 pointer-events-none flex items-center gap-0.5">
                  <ImageIcon className="w-2.5 h-2.5" /> biblioteca
                </div>
              )}
              {/* Asset loading overlay */}
              {loadingAsset && (
                <div className="absolute inset-0 flex items-center justify-center bg-muted/60 rounded-xl backdrop-blur-sm z-10">
                  <Loader2 className="w-5 h-5 animate-spin text-primary" />
                </div>
              )}
            </>
          ) : (
            <div className="flex-1" />
          )}
        </div>

        {/* Send button */}
        <div className="flex-shrink-0 self-end">
          <Button
            className={`transition-colors ${isQueued ? "bg-amber-500 hover:bg-amber-600 text-white" : ""}`}
            onClick={handleSend}
            disabled={!hasContent || isSendingMedia || isSendingText || isRecording}
            title={!isWaConnected ? "Encolar — se enviará al conectar WhatsApp" : "Enviar"}
          >
            {isSendingMedia || isSendingText
              ? <Loader2 className="w-4 h-4 animate-spin" />
              : isQueued
                ? <Timer className="w-4 h-4" />
                : <Send className="w-4 h-4" />}
          </Button>
        </div>
      </div>

      {/* ── Expanded toolbar row (slides below when isExpanded && toolbarVisible) ── */}
      {isExpanded && toolbarVisible && (
        <div className="flex gap-1.5 items-center px-3 pb-2.5 flex-shrink-0 border-t border-border/50 pt-2 animate-in slide-in-from-top-1 duration-150">
          <ToolbarButtons {...toolbarProps} />
          <span className="text-[10px] text-muted-foreground/50 ml-1">
            herramientas
          </span>
        </div>
      )}

      {/* ── Draft indicator ── */}
      {hasDraft && (
        <div className="absolute top-3 right-3 text-[10px] text-amber-500 font-medium flex items-center gap-1 pointer-events-none">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
          Borrador
        </div>
      )}

      {/* ── Resize indicator tooltip ── */}
      {isExpanded && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 text-[9px] text-muted-foreground/30 pointer-events-none select-none">
          ↕ {Math.round(composerHeight)}px
        </div>
      )}

      {/* Hidden file input lives here so fileInputRef is always in the DOM */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        accept="image/*,audio/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.rar,.7z"
        onChange={(e) => {
          Array.from(e.target.files ?? []).forEach(f => onFileChosen(f));
          e.target.value = "";
        }}
      />
    </div>
  );
}
