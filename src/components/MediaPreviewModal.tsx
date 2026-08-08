import { useMemo, useState, useRef, useCallback, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Download, Forward as ForwardIcon, Link2, ExternalLink, File,
  Search, Check, MessageCircle, ZoomIn, ZoomOut, Maximize2,
} from "lucide-react";

import { API_BASE, authHeaders, apiFetch } from "@/lib/api";

export interface PreviewMessage {
  id: number;
  mediaType?: string | null;
  mediaMimeType?: string | null;
  mediaName?: string | null;
  content?: string | null;
  conversationId?: number;
}

const MIME_EXT: Record<string, string> = {
  "image/jpeg": ".jpg", "image/jpg": ".jpg", "image/png": ".png",
  "image/gif": ".gif", "image/webp": ".webp", "image/bmp": ".bmp",
  "audio/ogg": ".ogg", "audio/opus": ".opus", "audio/mpeg": ".mp3",
  "audio/mp4": ".m4a", "audio/wav": ".wav", "audio/webm": ".webm",
  "audio/aac": ".aac", "audio/3gpp": ".3gp", "audio/amr": ".amr",
  "application/pdf": ".pdf", "application/msword": ".doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/vnd.ms-excel": ".xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
  "application/zip": ".zip", "application/x-zip-compressed": ".zip",
  "video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov",
  "video/3gpp": ".3gp", "video/ogg": ".ogv",
};

function fileNameWithExt(msg: PreviewMessage): string {
  const raw = msg.mediaName || "archivo";
  const hasExt = /\.[a-z0-9]{2,5}$/i.test(raw);
  if (hasExt) return raw;
  const baseMime = (msg.mediaMimeType ?? "").split(";")[0].trim().toLowerCase();
  return raw + (MIME_EXT[baseMime] ?? "");
}

interface ConversationOption {
  id: number;
  name: string;
  phone?: string | null;
}

interface MediaPreviewModalProps {
  message: PreviewMessage | null;
  onClose: () => void;
  conversationOptions: ConversationOption[];
  onOpenConversation: (conversationId: number) => void;
}

// ── Image viewer with pan + zoom ──────────────────────────────────────────────

const ZOOM_MIN  = 1;
const ZOOM_MAX  = 8;
const ZOOM_STEP = 0.5;

function ImageViewer({ src, alt }: { src: string; alt: string }) {
  const [zoom, setZoom]     = useState(1);
  const [origin, setOrigin] = useState({ x: 50, y: 50 }); // transform-origin %
  const [pan, setPan]       = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef<{ mx: number; my: number; px: number; py: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Reset when src changes
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setOrigin({ x: 50, y: 50 });
  }, [src]);

  const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, parseFloat(z.toFixed(2))));

  const adjustZoom = (delta: number) => {
    setZoom(prev => {
      const next = clampZoom(prev + delta);
      if (next === 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  // Click on image: quick-toggle between 1× and 2× (at click position)
  const handleClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (dragging) return;
    const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
    const ox = ((e.clientX - rect.left) / rect.width)  * 100;
    const oy = ((e.clientY - rect.top)  / rect.height) * 100;
    setOrigin({ x: ox, y: oy });
    setZoom(prev => {
      if (prev > 1) { setPan({ x: 0, y: 0 }); return 1; }
      return 2;
    });
  }, [dragging]);

  // Wheel zoom
  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP;
    adjustZoom(delta);
  }, []);

  // Pan when zoomed
  const handleMouseDown = (e: React.MouseEvent) => {
    if (zoom <= 1) return;
    e.preventDefault();
    setDragging(false);
    dragStart.current = { mx: e.clientX, my: e.clientY, px: pan.x, py: pan.y };
  };
  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragStart.current) return;
    const dx = e.clientX - dragStart.current.mx;
    const dy = e.clientY - dragStart.current.my;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) setDragging(true);
    setPan({ x: dragStart.current.px + dx, y: dragStart.current.py + dy });
  };
  const handleMouseUp = () => { dragStart.current = null; };

  const isZoomed = zoom > 1;

  return (
    <div className="flex flex-col gap-2 w-full">
      {/* Image container */}
      <div
        ref={containerRef}
        className="relative bg-muted/40 rounded-lg overflow-hidden select-none"
        style={{
          minHeight: 240,
          maxHeight: "55vh",
          cursor: isZoomed ? (dragging ? "grabbing" : "grab") : "zoom-in",
        }}
        onWheel={handleWheel}
        onClick={handleClick}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
      >
        <div
          className="w-full h-full flex items-center justify-center"
          style={{ minHeight: 240, maxHeight: "55vh" }}
        >
          <img
            src={src}
            alt={alt}
            draggable={false}
            style={{
              maxHeight: "55vh",
              maxWidth: "100%",
              objectFit: "contain",
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: isZoomed && zoom === 2 && pan.x === 0 && pan.y === 0
                ? `${origin.x}% ${origin.y}%`
                : "center center",
              transition: dragging ? "none" : "transform 0.18s ease",
              willChange: "transform",
              pointerEvents: "none",
              userSelect: "none",
            }}
          />
        </div>

        {/* Zoom level badge (top-right overlay) */}
        {isZoomed && (
          <div className="absolute top-2 right-2 bg-black/60 text-white text-[11px] font-semibold rounded-full px-2 py-0.5 backdrop-blur-sm pointer-events-none">
            {zoom.toFixed(1)}×
          </div>
        )}

        {/* Hint when at 1× */}
        {!isZoomed && (
          <div className="absolute bottom-2 left-1/2 -translate-x-1/2 text-[10px] text-muted-foreground/60 pointer-events-none select-none">
            Clic para ampliar · Rueda para zoom
          </div>
        )}
      </div>

      {/* Zoom toolbar */}
      <div className="flex items-center justify-center gap-1.5">
        {/* Zoom out */}
        <button
          type="button"
          onClick={() => adjustZoom(-ZOOM_STEP)}
          disabled={zoom <= ZOOM_MIN}
          title="Reducir zoom"
          className="flex items-center justify-center w-8 h-8 rounded-lg border border-border bg-card hover:bg-muted transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ZoomOut className="w-4 h-4" />
        </button>

        {/* Zoom level / reset */}
        <button
          type="button"
          onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}
          title="Restablecer zoom"
          className="flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg border border-border bg-card hover:bg-muted transition-colors min-w-[64px]"
        >
          <Maximize2 className="w-3.5 h-3.5 text-primary" />
          <span className="text-xs font-semibold tabular-nums">{zoom.toFixed(1)}×</span>
        </button>

        {/* Zoom in */}
        <button
          type="button"
          onClick={() => adjustZoom(ZOOM_STEP)}
          disabled={zoom >= ZOOM_MAX}
          title="Ampliar zoom"
          className="flex items-center justify-center w-8 h-8 rounded-lg border border-border bg-card hover:bg-muted transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ZoomIn className="w-4 h-4" />
        </button>

        {/* Quick-zoom presets */}
        <div className="flex gap-1 ml-2">
          {[1, 2, 4].map(preset => (
            <button
              key={preset}
              type="button"
              onClick={() => { setZoom(preset); setPan({ x: 0, y: 0 }); setOrigin({ x: 50, y: 50 }); }}
              className={`h-7 px-2.5 rounded-md text-xs font-medium border transition-colors ${
                zoom === preset
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card border-border hover:bg-muted text-foreground"
              }`}
            >
              {preset}×
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Authenticated media loading ─────────────────────────────────────────────
//
// The backend's /api/messages/:id/media route requires the same Clerk Bearer
// auth as every other API call — it is NOT meant to be used as a raw
// <img src>/<iframe src>/<a href>, because the browser has no way to attach
// an Authorization header to a request it initiates itself. Instead: fetch
// the bytes ourselves (with the header), and hand the browser a local
// blob: URL for it to render/download — no unauthenticated request ever
// happens.
function useAuthenticatedMedia(messageId: number | null) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (messageId == null) {
      setObjectUrl(null);
      return;
    }
    let cancelled = false;
    let currentUrl: string | null = null;
    setLoading(true);
    setError(false);
    setObjectUrl(null);

    (async () => {
      try {
        const headers = await authHeaders();
        const res = await fetch(`${API_BASE}/api/messages/${messageId}/media`, { headers });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        if (cancelled) return;
        currentUrl = URL.createObjectURL(blob);
        setObjectUrl(currentUrl);
      } catch {
        if (!cancelled) setError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [messageId]);

  return { objectUrl, loading, error };
}

// ── Main modal ────────────────────────────────────────────────────────────────

export function MediaPreviewModal({ message, onClose, conversationOptions, onOpenConversation }: MediaPreviewModalProps) {
  const [forwardOpen, setForwardOpen] = useState(false);
  const [search, setSearch]           = useState("");
  const [selected, setSelected]       = useState<Set<number>>(new Set());
  const [sending, setSending]         = useState(false);
  const [sentTo, setSentTo]           = useState<number[] | null>(null);
  const [failedTo, setFailedTo]       = useState<number[]>([]);
  const [copyOk, setCopyOk]           = useState(false);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return conversationOptions;
    return conversationOptions.filter(c => c.name.toLowerCase().includes(q) || (c.phone ?? "").includes(q));
  }, [search, conversationOptions]);

  const { objectUrl, loading: mediaLoading, error: mediaError } = useAuthenticatedMedia(message?.id ?? null);

  if (!message) return null;

  const isImage      = message.mediaType === "image" || message.mediaType === "sticker";
  const isPdf        = (message.mediaMimeType ?? "").includes("pdf");
  const isAudio      = message.mediaType === "audio";
  const isVideo      = message.mediaType === "video" || (message.mediaMimeType ?? "").startsWith("video/");
  const isForwardable = message.mediaType === "image" || message.mediaType === "document" || message.mediaType === "audio";

  const resetForward = () => {
    setForwardOpen(false);
    setSearch("");
    setSelected(new Set());
    setSentTo(null);
    setFailedTo([]);
  };

  const toggleSelected = (id: number) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const handleForward = async () => {
    if (!selected.size) return;
    setSending(true);
    try {
      const r = await fetch(`${API_BASE}/api/messages/${message.id}/forward`, {
        method: "POST",
        headers: await authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ targetConversationIds: Array.from(selected) }),
      });
      if (!r.ok) throw new Error(await r.text());
      const { results } = await r.json() as { results: { conversationId: number; ok: boolean }[] };
      setSentTo(results.filter(x => x.ok).map(x => x.conversationId));
      setFailedTo(results.filter(x => !x.ok).map(x => x.conversationId));
    } catch {
      alert("Error al reenviar el archivo.");
    } finally {
      setSending(false);
    }
  };

  const handleCopyLink = async () => {
    try {
      // A blob: URL only exists in this browser tab's memory — it can't be
      // pasted/shared. Ask the backend for a short-lived signed link
      // instead (15 min), which works as a plain URL with no auth header
      // needed, since the signature + expiry in the token itself is the
      // authorization. See lib/mediaSignedUrl.ts on the backend.
      const { url: signedUrl } = await apiFetch(`/messages/${message.id}/media-link`) as { url: string };
      await navigator.clipboard.writeText(signedUrl);
      setCopyOk(true);
      setTimeout(() => setCopyOk(false), 1500);
    } catch {
      alert("No se pudo copiar el enlace.");
    }
  };

  return (
    <Dialog open={!!message} onOpenChange={(open) => { if (!open) { onClose(); resetForward(); } }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="truncate pr-6">{message.mediaName ?? "Archivo adjunto"}</DialogTitle>
        </DialogHeader>

        {!forwardOpen ? (
          <>
            {mediaLoading && (
              <div className="flex flex-col items-center justify-center gap-2 py-16 text-muted-foreground min-h-[240px]">
                <div className="w-6 h-6 border-2 border-current border-t-transparent rounded-full animate-spin" />
                <span className="text-xs">Cargando…</span>
              </div>
            )}

            {!mediaLoading && mediaError && (
              <div className="flex flex-col items-center justify-center gap-2 py-16 text-muted-foreground min-h-[240px]">
                <File className="w-12 h-12 opacity-50" />
                <span className="text-sm">No se pudo cargar el archivo.</span>
              </div>
            )}

            {!mediaLoading && !mediaError && objectUrl && (
              <>
                {/* ── Image: full zoom viewer ── */}
                {isImage && (
                  <ImageViewer src={objectUrl} alt={message.mediaName ?? "imagen"} />
                )}

                {/* ── Other media types (unchanged) ── */}
                {!isImage && (
                  <div className="flex items-center justify-center bg-muted/40 rounded-lg overflow-hidden min-h-[240px] max-h-[60vh]">
                    {isPdf && (
                      <iframe src={objectUrl} title={message.mediaName ?? "documento"} className="w-full h-[60vh] border-0" />
                    )}
                    {isAudio && (
                      <audio controls src={objectUrl} className="w-full px-6" />
                    )}
                    {isVideo && (
                      <video controls src={objectUrl} className="max-h-[60vh] max-w-full" />
                    )}
                    {!isPdf && !isAudio && !isVideo && (
                      <div className="flex flex-col items-center gap-2 py-10 text-muted-foreground">
                        <File className="w-12 h-12 opacity-50" />
                        <span className="text-sm">{message.mediaMimeType || "Documento"}</span>
                        <span className="text-xs">Vista previa no disponible para este tipo de archivo.</span>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            <DialogFooter className="flex-wrap gap-2 sm:justify-between">
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" disabled={!objectUrl} asChild={!!objectUrl}>
                  {objectUrl ? (
                    <a href={objectUrl} download={fileNameWithExt(message)}>
                      <Download className="w-3.5 h-3.5 mr-1.5" />Descargar
                    </a>
                  ) : (
                    <span><Download className="w-3.5 h-3.5 mr-1.5" />Descargar</span>
                  )}
                </Button>

                <Button variant="outline" size="sm" onClick={handleCopyLink}>
                  <Link2 className="w-3.5 h-3.5 mr-1.5" />{copyOk ? "¡Copiado!" : "Copiar enlace"}
                </Button>
                {message.conversationId != null && (
                  <Button variant="outline" size="sm" onClick={() => onOpenConversation(message.conversationId!)}>
                    <ExternalLink className="w-3.5 h-3.5 mr-1.5" />Ver conversación
                  </Button>
                )}
              </div>
              {isForwardable && (
                <Button size="sm" onClick={() => setForwardOpen(true)}>
                  <ForwardIcon className="w-3.5 h-3.5 mr-1.5" />Reenviar
                </Button>
              )}
            </DialogFooter>
          </>
        ) : (
          <div className="flex flex-col gap-3">
            {sentTo ? (
              <div className="flex flex-col items-center gap-2 py-6 text-center">
                <div className={`w-10 h-10 rounded-full flex items-center justify-center ${failedTo.length && !sentTo.length ? "bg-destructive/10 text-destructive" : "bg-emerald-100 text-emerald-600"}`}>
                  <Check className="w-5 h-5" />
                </div>
                {sentTo.length > 0 && (
                  <p className="text-sm font-medium">Reenviado a {sentTo.length} {sentTo.length === 1 ? "conversación" : "conversaciones"}.</p>
                )}
                {failedTo.length > 0 && (
                  <p className="text-sm font-medium text-destructive">
                    {failedTo.length === 1 ? "1 envío falló." : `${failedTo.length} envíos fallaron.`}
                  </p>
                )}
                <div className="flex gap-2 mt-1">
                  {sentTo.length === 1 && (
                    <Button size="sm" variant="outline" onClick={() => onOpenConversation(sentTo[0])}>
                      <MessageCircle className="w-3.5 h-3.5 mr-1.5" />Abrir conversación
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={resetForward}>Cerrar</Button>
                </div>
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input placeholder="Buscar cliente o conversación…" className="pl-9"
                    value={search} onChange={e => setSearch(e.target.value)} autoFocus />
                </div>
                <ScrollArea className="h-64 border rounded-md">
                  <div className="divide-y divide-border">
                    {filtered.map(c => (
                      <label key={c.id} className="flex items-center gap-2.5 px-3 py-2 text-sm cursor-pointer hover:bg-muted/50">
                        <input type="checkbox" className="accent-primary" checked={selected.has(c.id)} onChange={() => toggleSelected(c.id)} />
                        <span className="truncate flex-1">{c.name}</span>
                        {c.phone && <span className="text-xs text-muted-foreground">{c.phone}</span>}
                      </label>
                    ))}
                    {!filtered.length && (
                      <div className="p-4 text-center text-xs text-muted-foreground">Sin resultados.</div>
                    )}
                  </div>
                </ScrollArea>
                <DialogFooter>
                  <Button variant="ghost" size="sm" onClick={() => setForwardOpen(false)}>Cancelar</Button>
                  <Button size="sm" disabled={!selected.size || sending} onClick={handleForward}>
                    {sending ? "Enviando…" : `Reenviar${selected.size ? ` (${selected.size})` : ""}`}
                  </Button>
                </DialogFooter>
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
