import { useState, useMemo } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Search, Check, MessageCircle, Forward, FileText, Music, User } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";

import { API_BASE, authHeaders } from "@/lib/api";

export interface ForwardTarget {
  id: number;      // conversation id
  name: string;
  phone?: string | null;
}

export interface ForwardableMsg {
  id: number;
  content?: string | null;
  mediaType?: string | null;
  mediaName?: string | null;
}

interface Props {
  open: boolean;
  message: ForwardableMsg | null;
  targets: ForwardTarget[];
  onClose: () => void;
  onOpenConversation?: (conversationId: number) => void;
}

function initials(name: string) {
  return name.split(" ").map(w => w[0] ?? "").join("").slice(0, 2).toUpperCase() || "?";
}

function MessagePreview({ message }: { message: ForwardableMsg }) {
  const isText = !message.mediaType || message.mediaType === "text";
  const text   = message.content ?? "";

  if (isText) {
    return (
      <div className="rounded-lg bg-muted/60 border px-3 py-2 text-sm text-muted-foreground leading-snug">
        <span className="italic line-clamp-2">"{text.length > 120 ? text.slice(0, 120) + "…" : text}"</span>
      </div>
    );
  }

  const Icon  = message.mediaType === "audio" ? Music
              : message.mediaType === "contact" ? User
              : FileText;
  const label = message.mediaType === "contact"
    ? (message.content || "Contacto")
    : (message.mediaName || message.mediaType || "Archivo");

  return (
    <div className="rounded-lg bg-muted/60 border px-3 py-2 text-sm text-muted-foreground flex items-center gap-2">
      <Icon className="w-4 h-4 flex-shrink-0" />
      <span className="truncate">{label}</span>
    </div>
  );
}

export function ForwardDialog({ open, message, targets, onClose, onOpenConversation }: Props) {
  const [search, setSearch]     = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [sending, setSending]   = useState(false);
  const [sentTo, setSentTo]     = useState<number[] | null>(null);
  const [failedTo, setFailedTo] = useState<number[]>([]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return targets;
    return targets.filter(t =>
      t.name.toLowerCase().includes(q) || (t.phone ?? "").includes(q),
    );
  }, [search, targets]);

  const reset = () => {
    setSearch("");
    setSelected(new Set());
    setSentTo(null);
    setFailedTo([]);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const toggle = (id: number) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const selectAll = () => {
    if (selected.size === filtered.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(filtered.map(t => t.id)));
    }
  };

  const handleForward = async () => {
    if (!selected.size || !message) return;
    setSending(true);
    try {
      const r = await fetch(`${API_BASE}/api/messages/${message.id}/forward`, {
        method: "POST",
        headers: await authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ targetConversationIds: Array.from(selected) }),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error((err as any).error || "Error al reenviar");
      }
      const { results } = await r.json() as { results: { conversationId: number; ok: boolean }[] };
      setSentTo(results.filter(x => x.ok).map(x => x.conversationId));
      setFailedTo(results.filter(x => !x.ok).map(x => x.conversationId));
    } catch (e: any) {
      alert(e.message || "Error al reenviar el mensaje.");
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleClose(); }}>
      <DialogContent className="max-w-sm w-full flex flex-col max-h-[90dvh]">
        <DialogHeader className="flex-shrink-0">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Forward className="w-4 h-4 text-primary" />
            Reenviar mensaje
          </DialogTitle>
        </DialogHeader>

        {sentTo !== null ? (
          /* ── Success state ─────────────────────── */
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <div className={`w-12 h-12 rounded-full flex items-center justify-center ${
              sentTo.length > 0 ? "bg-emerald-100 text-emerald-600" : "bg-destructive/10 text-destructive"
            }`}>
              <Check className="w-6 h-6" />
            </div>
            {sentTo.length > 0 && (
              <p className="text-sm font-medium">
                Reenviado a {sentTo.length} {sentTo.length === 1 ? "contacto" : "contactos"}.
              </p>
            )}
            {failedTo.length > 0 && (
              <p className="text-sm text-destructive">
                {failedTo.length === 1 ? "1 envío falló." : `${failedTo.length} envíos fallaron.`}
              </p>
            )}
            <div className="flex gap-2 mt-1">
              {sentTo.length === 1 && onOpenConversation && (
                <Button size="sm" variant="outline" onClick={() => { onOpenConversation(sentTo[0]); handleClose(); }}>
                  <MessageCircle className="w-3.5 h-3.5 mr-1.5" />Abrir conversación
                </Button>
              )}
              <Button size="sm" onClick={handleClose}>Cerrar</Button>
            </div>
          </div>
        ) : (
          /* ── Picker state ──────────────────────── */
          <div className="flex flex-col gap-3 min-h-0 flex-1 overflow-y-auto">
            {message && <MessagePreview message={message} />}

            {/* Search */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
              <Input
                placeholder="Buscar contacto…"
                className="pl-9"
                value={search}
                onChange={e => setSearch(e.target.value)}
                autoFocus
              />
            </div>

            {/* Select-all shortcut */}
            {filtered.length > 1 && (
              <button
                type="button"
                className="text-xs text-primary hover:underline text-left"
                onClick={selectAll}
              >
                {selected.size === filtered.length ? "Deseleccionar todos" : `Seleccionar todos (${filtered.length})`}
              </button>
            )}

            {/* Contact list */}
            <ScrollArea className="min-h-[120px] max-h-[40dvh] border rounded-lg">
              <div className="divide-y divide-border">
                {filtered.map(t => {
                  const sel = selected.has(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm text-left transition-colors
                        ${sel ? "bg-primary/5 hover:bg-primary/10" : "hover:bg-muted/50"}`}
                      onClick={() => toggle(t.id)}
                    >
                      <Avatar className="w-8 h-8 flex-shrink-0">
                        <AvatarFallback
                          className={`text-[11px] font-semibold transition-colors ${
                            sel ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {sel ? <Check className="w-4 h-4" /> : initials(t.name)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1 min-w-0">
                        <p className={`font-medium truncate text-[13px] ${sel ? "text-primary" : "text-foreground"}`}>
                          {t.name}
                        </p>
                        {t.phone && <p className="text-[11px] text-muted-foreground">{t.phone}</p>}
                      </div>
                      {sel && (
                        <div className="w-4 h-4 rounded-full bg-primary flex items-center justify-center flex-shrink-0">
                          <Check className="w-2.5 h-2.5 text-primary-foreground" />
                        </div>
                      )}
                    </button>
                  );
                })}
                {filtered.length === 0 && (
                  <div className="py-8 text-center text-xs text-muted-foreground">
                    No se encontraron contactos.
                  </div>
                )}
              </div>
            </ScrollArea>

            <DialogFooter className="gap-2 flex-shrink-0">
              <Button variant="ghost" size="sm" onClick={handleClose}>
                Cancelar
              </Button>
              <Button
                size="sm"
                disabled={!selected.size || sending}
                onClick={handleForward}
              >
                {sending
                  ? "Enviando…"
                  : `Reenviar${selected.size ? ` (${selected.size})` : ""}`}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
