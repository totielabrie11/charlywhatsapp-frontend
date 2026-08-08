import { useState, useEffect } from "react";
import { useParams, useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import SyncCommercialPanel, { type SyncResult } from "@/components/SyncCommercialPanel";
import { useGetClient, useUpdateClient, useDeleteClient, getGetClientQueryKey } from "@workspace/api-client-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Building2, Phone, Mail, MapPin, Briefcase, Calendar,
  MessageSquare, CheckSquare, TrendingUp, Plus, Loader2, Send, History,
  UserPlus, Pencil, Paperclip, Mic, FileQuestion, FileCheck2, CheckCircle2,
  XCircle, Trophy, TrendingDown, Flag, GitBranch, Tag, StickyNote, File, Circle,
  Trash2, Upload, Activity, Zap, BarChart3, RefreshCw, Sparkles, X, CalendarPlus,
  Camera, ImageOff,
} from "lucide-react";
import { CalendarEventModal } from "@/components/CalendarEventModal";
import { ClientAvatar } from "@/components/ClientAvatar";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { useToast } from "@/hooks/use-toast";

import { API_BASE, apiFetch, authHeaders } from "@/lib/api";
// ── Commercial timeline types ─────────────────────────────────────────────────
interface TimelineItem {
  type: "conversation" | "task" | "calendar_event";
  id: string;
  date: string;
  title: string;
  snippet: string | null;
  status: string | null;
  priority?: string;
  refId: number;
  calendarEventType?: string | null;
  dueAt?: string | null;
}

const TIMELINE_EVENT_ICONS: Record<string, string> = {
  llamada: "📞", visita: "🏭", seguimiento: "🔄",
  "cotización": "📋", "reunión": "🤝", entrega: "📦",
  "presentación": "🎯",
};

const TASK_STATUS_COLORS: Record<string, string> = {
  pending:        "bg-amber-100 text-amber-700",
  in_progress:    "bg-blue-100 text-blue-700",
  completed:      "bg-emerald-100 text-emerald-700",
  cancelled:      "bg-slate-100 text-slate-500",
  scheduled:      "bg-purple-100 text-purple-700",
  waiting_client: "bg-slate-100 text-slate-600",
};

// ── Timeline icon mapping ────────────────────────────────────────────────────
const EVENT_ICONS: Record<string, any> = {
  "user-plus": UserPlus,
  pencil: Pencil,
  "message-square": MessageSquare,
  "message-circle": MessageSquare,
  send: Send,
  paperclip: Paperclip,
  mic: Mic,
  "file-question": FileQuestion,
  "file-check-2": FileCheck2,
  "check-square": CheckSquare,
  "check-circle-2": CheckCircle2,
  "x-circle": XCircle,
  "trending-up": TrendingUp,
  trophy: Trophy,
  "trending-down": TrendingDown,
  flag: Flag,
  "git-branch": GitBranch,
  user: UserPlus,
  tag: Tag,
  "sticky-note": StickyNote,
  file: File,
};

function eventIconFor(icon: string) {
  return EVENT_ICONS[icon] ?? Circle;
}


// ── Quick message modal ────────────────────────────────────────────────────────
function QuickMessageModal({
  client,
  onClose,
  onSent,
}: {
  client: any;
  onClose: () => void;
  onSent: (conversationId: number) => void;
}) {
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const canSend = message.trim().length > 0 && !!client.phone;

  const handleSend = async () => {
    if (!canSend) return;
    setSending(true);
    setError("");
    try {
      const result = await apiFetch("/conversations/start", {
        method: "POST",
        body: JSON.stringify({
          phone: client.phone,
          contactName: client.name,
          company: client.company || undefined,
          message: message.trim(),
          clientId: client.id,
        }),
      });
      onSent(result.conversationId);
      onClose();
    } catch (e: any) {
      setError(e.message ?? "Error al enviar");
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <MessageSquare className="w-4 h-4 text-primary" />
            Nueva conversación
          </DialogTitle>
        </DialogHeader>

        {/* Recipient */}
        <div className="flex items-center gap-3 px-3 py-2.5 bg-muted/50 rounded-lg">
          <ClientAvatar
            name={client.name}
            company={client.company}
            profilePicUrl={(client as any).profilePicUrl}
            size="sm"
          />
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">{client.name}</p>
            <p className="text-xs text-muted-foreground truncate">
              {client.company ? `${client.company} · ` : ""}{client.phone}
            </p>
          </div>
        </div>

        {/* Message */}
        <div>
          <Textarea
            value={message}
            onChange={e => setMessage(e.target.value)}
            placeholder="Escribí el mensaje inicial…"
            className="resize-none min-h-[100px] text-sm"
            autoFocus
            onKeyDown={e => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && canSend) handleSend();
            }}
          />
          <p className="text-[10px] text-muted-foreground mt-1 text-right">Ctrl+Enter para enviar</p>
        </div>

        {error && (
          <p className="text-xs text-destructive bg-destructive/5 px-3 py-2 rounded-lg">{error}</p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={sending}>
            Cancelar
          </Button>
          <Button onClick={handleSend} disabled={!canSend || sending} className="gap-2">
            {sending
              ? <Loader2 className="w-4 h-4 animate-spin" />
              : <Send className="w-4 h-4" />}
            Enviar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Activity / score helpers ──────────────────────────────────────────────────
const ACTIVITY_META: Record<string, { label: string; color: string; dot: string }> = {
  very_active: { label: "Muy activo", color: "bg-emerald-100 text-emerald-700 border-emerald-200", dot: "bg-emerald-500" },
  active:      { label: "Activo",     color: "bg-blue-100 text-blue-700 border-blue-200",         dot: "bg-blue-500"    },
  inactive:    { label: "Inactivo",   color: "bg-amber-100 text-amber-700 border-amber-200",      dot: "bg-amber-500"   },
  lost:        { label: "Perdido",    color: "bg-red-100 text-red-600 border-red-200",             dot: "bg-red-400"     },
};
const ACTION_LABELS: Record<string, string> = {
  purchase: "Compra", quote: "Cotización", complaint: "Reclamo",
  technical: "Consulta técnica", inquiry: "Consulta", follow_up: "Seguimiento", negotiation: "Negociación",
};

// ── Main page ──────────────────────────────────────────────────────────────────
export default function ClientDetail() {
  const params = useParams();
  const id = parseInt(params.id || "0", 10);
  const { data: client, isLoading } = useGetClient(id, { query: { enabled: !!id, queryKey: getGetClientQueryKey(id) } });
  const [, navigate] = useLocation();
  const [showQuickMsg, setShowQuickMsg] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [photoModal, setPhotoModal] = useState<string | null>(null);
  const [showCalModal, setShowCalModal] = useState(false);
  const [photoFetch, setPhotoFetch] = useState<"idle" | "loading" | "no_photo" | "no_connection" | "error">("idle");
  const queryClient = useQueryClient();

  // ── Cronología Comercial ────────────────────────────────────────────────
  const [timeline, setTimeline] = useState<TimelineItem[]>([]);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [timelineDays, setTimelineDays] = useState(90);

  const loadTimeline = async (days = timelineDays) => {
    if (!id) return;
    setTimelineLoading(true);
    try {
      const r = await apiFetch(`/clients/${id}/timeline?days=${days}`);
      setTimeline(Array.isArray(r) ? r : []);
    } catch { setTimeline([]); } finally { setTimelineLoading(false); }
  };

  const handleLoadMore = () => {
    const newDays = timelineDays + 90;
    setTimelineDays(newDays);
    void loadTimeline(newDays);
  };
  const deleteClient = useDeleteClient();
  const { toast } = useToast();

  // ── Commercial profile (computed by the interest engine) ──────────────────
  const [profile, setProfile] = useState<any | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  // Sync result from the CIE (set after "Sincronizar Estado Comercial")
  const [syncResult, setSyncResult] = useState<SyncResult | null>(null);

  const loadProfile = async () => {
    if (!id) return;
    try {
      const r = await apiFetch(`/clients/${id}/profile`);
      setProfile(r);
      // If a previous sync was done, restore the CIE data from the stored profile
      if (r?.enginePriority) {
        setSyncResult({
          commercialScore: r.commercialScore,
          keywordScore:    r.keywordScore ?? 0,
          enginePriority:  r.enginePriority,
          engineStage:     r.engineStage,
          appliedRules:    r.appliedRules ?? [],
          computedAt:      r.computedAt,
        });
      }
    } catch { setProfile(null); }
  };

  const recomputeProfile = async () => {
    setProfileLoading(true);
    try {
      const r = await apiFetch(`/clients/${id}/compute-profile`, { method: "POST" });
      setProfile(r);
      toast({ title: "Perfil actualizado" });
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally { setProfileLoading(false); }
  };

  useEffect(() => { if (id) loadProfile(); }, [id]);

  if (isLoading) return <div className="p-6 text-muted-foreground text-sm">Cargando perfil…</div>;
  if (!client) return <div className="p-6 text-muted-foreground text-sm">Cliente no encontrado</div>;

  const handleConvCreated = (conversationId: number) => {
    sessionStorage.setItem("cw_open_conv", String(conversationId));
    navigate("/conversations");
  };

  const handleDelete = () => {
    deleteClient.mutate({ id: client.id }, {
      onSuccess: () => {
        toast({ title: "Cliente eliminado" });
        navigate("/clients");
      },
      onError: () => {
        toast({ title: "No se pudo eliminar el cliente", variant: "destructive" });
      },
    });
  };

  const handlePhotoClick = async () => {
    const currentUrl = (client as any).profilePicUrl as string | null | undefined;
    // If photo already loaded → open modal
    if (currentUrl) { setPhotoModal(currentUrl); return; }
    // Otherwise try to fetch it from WhatsApp
    setPhotoFetch("loading");
    try {
      const resp = await fetch(`${API_BASE}/api/clients/${client.id}/refresh-photo`, { method: "POST", headers: await authHeaders() });
      const data = await resp.json();
      if (data.status === "updated") {
        // Reload client data so new profilePicUrl surfaces
        await queryClient.invalidateQueries({ queryKey: getGetClientQueryKey(client.id) });
        setPhotoFetch("idle");
      } else if (data.status === "error") {
        setPhotoFetch("no_connection");
      } else {
        // no_photo / unchanged / timeout
        setPhotoFetch("no_photo");
      }
    } catch {
      setPhotoFetch("error");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex gap-6">
        {/* Left Profile Card */}
        <Card className="w-80 flex-shrink-0 p-6 border-border shadow-sm flex flex-col gap-6 h-max sticky top-6">
          <div className="flex flex-col items-center text-center">
            {/* Avatar — always clickable: opens photo modal if available, fetches from WA otherwise */}
            <div className="mb-4 flex flex-col items-center gap-2">
              <button
                className="relative rounded-full ring-2 ring-transparent hover:ring-primary/40 transition-all focus:outline-none group"
                onClick={handlePhotoClick}
                disabled={photoFetch === "loading"}
                title={(client as any).profilePicUrl ? "Ver foto de perfil" : "Intentar obtener foto de WhatsApp"}
              >
                <ClientAvatar
                  name={client.name}
                  company={client.company}
                  profilePicUrl={(client as any).profilePicUrl}
                  size="lg"
                />
                {/* Overlay: spinner while loading */}
                {photoFetch === "loading" && (
                  <div className="absolute inset-0 rounded-full bg-black/50 flex items-center justify-center">
                    <Loader2 className="w-7 h-7 text-white animate-spin" />
                  </div>
                )}
                {/* Overlay: camera hint when no photo and idle */}
                {!(client as any).profilePicUrl && photoFetch === "idle" && (
                  <div className="absolute inset-0 rounded-full bg-black/0 group-hover:bg-black/30 flex items-center justify-center transition-all">
                    <Camera className="w-6 h-6 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                  </div>
                )}
              </button>

              {/* Result message below avatar */}
              {photoFetch === "no_photo" && (
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <ImageOff className="w-3 h-3" />
                  Foto no disponible
                </span>
              )}
              {photoFetch === "no_connection" && (
                <span className="flex items-center gap-1 text-xs text-amber-600">
                  <ImageOff className="w-3 h-3" />
                  Sin conexión WhatsApp
                </span>
              )}
              {photoFetch === "error" && (
                <span className="flex items-center gap-1 text-xs text-destructive">
                  <ImageOff className="w-3 h-3" />
                  No se pudo obtener la foto
                </span>
              )}
            </div>
            <h1 className="text-2xl font-bold text-foreground leading-tight">{client.name}</h1>
            {client.company && <p className="text-muted-foreground font-medium mt-1">{client.company}</p>}

            <div className="flex gap-2 mt-4 flex-wrap justify-center">
              <Badge className={client.priority === "A" ? "bg-accent text-accent-foreground" : "bg-primary"}>
                Priority {client.priority}
              </Badge>
              <Badge variant="outline" className="capitalize">{client.stage?.replace("_", " ")}</Badge>
              {(client as any).isGoogleContact && (
                <Badge variant="outline" className="gap-1 border-blue-300 text-blue-700 bg-blue-50">
                  <Upload className="w-3 h-3" />
                  Google Contacts
                </Badge>
              )}
            </div>

            <div className="flex gap-2 mt-4 flex-wrap justify-center">
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-emerald-600 border-emerald-300/60 hover:bg-emerald-50"
                onClick={() => setShowCalModal(true)}
              >
                <CalendarPlus className="w-3.5 h-3.5" />
                Agendar
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="gap-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                onClick={() => setShowDeleteConfirm(true)}
              >
                <Trash2 className="w-3.5 h-3.5" />
                Eliminar
              </Button>
            </div>
          </div>

          <div className="w-full h-px bg-border" />

          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Contact Info</h3>
            <div className="space-y-3 text-sm">
              <div className="flex items-center gap-3">
                <Phone className="w-4 h-4 text-muted-foreground" />
                <span>{client.phone}</span>
              </div>
              {client.email && (
                <div className="flex items-center gap-3">
                  <Mail className="w-4 h-4 text-muted-foreground" />
                  <span>{client.email}</span>
                </div>
              )}
              {client.position && (
                <div className="flex items-center gap-3">
                  <Briefcase className="w-4 h-4 text-muted-foreground" />
                  <span>{client.position}</span>
                </div>
              )}
              {client.province && (
                <div className="flex items-center gap-3">
                  <MapPin className="w-4 h-4 text-muted-foreground" />
                  <span>{client.province}</span>
                </div>
              )}
            </div>
          </div>

          <div className="w-full h-px bg-border" />

          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Overview</h3>
            <div className="grid grid-cols-2 gap-4">
              <div className="bg-muted p-3 rounded-lg">
                <p className="text-xs text-muted-foreground mb-1">Total Sales</p>
                <p className="font-bold text-lg">${client.totalSales?.toLocaleString() || 0}</p>
              </div>
              <div className="bg-muted p-3 rounded-lg">
                <p className="text-xs text-muted-foreground mb-1">Last Contact</p>
                <p className="font-semibold text-sm">
                  {client.lastContactAt ? format(new Date(client.lastContactAt), "PP p") : "Never"}
                </p>
              </div>
            </div>
          </div>

          <div className="w-full h-px bg-border" />

          {/* Indicadores — quick KPIs derived from the client's full history */}
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Indicadores</h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-muted p-3 rounded-lg">
                <p className="text-xs text-muted-foreground mb-1">Conversaciones</p>
                <p className="font-bold text-lg">{client.kpis?.conversationsCount ?? client.conversations?.length ?? 0}</p>
              </div>
              <div className="bg-muted p-3 rounded-lg">
                <p className="text-xs text-muted-foreground mb-1">Tareas</p>
                <p className="font-bold text-lg">{client.kpis?.tasksCount ?? client.tasks?.length ?? 0}</p>
              </div>
              <div className="bg-muted p-3 rounded-lg">
                <p className="text-xs text-muted-foreground mb-1">Oportunidades</p>
                <p className="font-bold text-lg">{client.kpis?.opportunitiesCount ?? client.opportunities?.length ?? 0}</p>
              </div>
              <div className="bg-muted p-3 rounded-lg">
                <p className="text-xs text-muted-foreground mb-1">Ventas cerradas</p>
                <p className="font-bold text-lg">{client.kpis?.salesCount ?? 0}</p>
              </div>
              <div className="bg-muted p-3 rounded-lg">
                <p className="text-xs text-muted-foreground mb-1">Archivos</p>
                <p className="font-bold text-lg">{client.kpis?.filesCount ?? 0}</p>
              </div>
              <div className="bg-muted p-3 rounded-lg">
                <p className="text-xs text-muted-foreground mb-1">Cotizaciones</p>
                <p className="font-bold text-lg">{client.kpis?.quotesSentCount ?? 0}</p>
              </div>
            </div>
            {!!client.kpis?.avgResponseMinutes && (
              <div className="bg-muted p-3 rounded-lg">
                <p className="text-xs text-muted-foreground mb-1">Tiempo de respuesta promedio</p>
                <p className="font-semibold text-sm">
                  {client.kpis.avgResponseMinutes < 60
                    ? `${client.kpis.avgResponseMinutes} min`
                    : `${Math.round(client.kpis.avgResponseMinutes / 60)} h`}
                </p>
              </div>
            )}
          </div>

          {/* Etiquetas y productos — se acumulan automáticamente al conversar */}
          {((client.tags?.length ?? 0) > 0 || (client.consultedProducts?.length ?? 0) > 0 || (client.purchasedProducts?.length ?? 0) > 0) && (
            <>
              <div className="w-full h-px bg-border" />
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Perfil comercial</h3>
                {!!client.tags?.length && (
                  <div>
                    <p className="text-xs text-muted-foreground mb-1.5">Etiquetas</p>
                    <div className="flex flex-wrap gap-1.5">
                      {client.tags.map((t: string) => (
                        <Badge key={t} variant="secondary" className="capitalize">{t.replace(/_/g, " ")}</Badge>
                      ))}
                    </div>
                  </div>
                )}
                {!!client.consultedProducts?.length && (
                  <div>
                    <p className="text-xs text-muted-foreground mb-1.5">Productos consultados</p>
                    <div className="flex flex-wrap gap-1.5">
                      {client.consultedProducts.map((p: string) => (
                        <Badge key={p} variant="outline" className="capitalize">{p.replace(/_/g, " ")}</Badge>
                      ))}
                    </div>
                  </div>
                )}
                {!!client.purchasedProducts?.length && (
                  <div>
                    <p className="text-xs text-muted-foreground mb-1.5">Productos comprados</p>
                    <div className="flex flex-wrap gap-1.5">
                      {client.purchasedProducts.map((p: string) => (
                        <Badge key={p} className="bg-emerald-600 text-white capitalize">{p.replace(/_/g, " ")}</Badge>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* ── Perfil Comercial Dinámico ─────────────────────────────────── */}
          <div className="w-full h-px bg-border" />
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                <BarChart3 className="w-3.5 h-3.5 text-primary" />
                Perfil Comercial
              </h3>
              <button
                type="button"
                onClick={recomputeProfile}
                disabled={profileLoading}
                className="p-1 text-muted-foreground hover:text-foreground transition-colors"
                title="Recalcular score base"
              >
                {profileLoading
                  ? <Loader2 className="w-3 h-3 animate-spin" />
                  : <RefreshCw className="w-3 h-3" />}
              </button>
            </div>

            {profile ? (
              <div className="space-y-3">
                {/* Activity index */}
                {profile.activityIndex && (() => {
                  const m = ACTIVITY_META[profile.activityIndex];
                  return m ? (
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">Actividad</span>
                      <Badge variant="outline" className={`text-xs gap-1.5 ${m.color}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${m.dot}`} />
                        {m.label}
                      </Badge>
                    </div>
                  ) : null;
                })()}

                {/* Atractivo comercial bar */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Atractivo comercial</span>
                    <span className="font-semibold text-foreground">{profile.commercialScore}/100</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${profile.commercialScore}%` }}
                    />
                  </div>
                </div>

                {/* Contact frequency */}
                {profile.contactFrequencyDays && (
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Frecuencia de contacto</span>
                    <span className="font-medium">c/ {profile.contactFrequencyDays} días</span>
                  </div>
                )}

                {/* Last commercial action */}
                {profile.lastCommercialAction && (
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Última acción</span>
                    <Badge variant="secondary" className="text-[10px]">
                      {ACTION_LABELS[profile.lastCommercialAction] ?? profile.lastCommercialAction}
                    </Badge>
                  </div>
                )}

                <p className="text-[10px] text-muted-foreground">
                  Calculado {profile.computedAt ? format(new Date(profile.computedAt), "d MMM yyyy", { locale: es }) : "—"}
                </p>
              </div>
            ) : (
              <div className="text-center py-3 space-y-2">
                <p className="text-xs text-muted-foreground">Perfil no calculado aún</p>
                <Button size="sm" variant="outline" className="h-7 text-xs gap-1.5" onClick={recomputeProfile} disabled={profileLoading}>
                  {profileLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Zap className="w-3 h-3" />}
                  Calcular ahora
                </Button>
              </div>
            )}

            {/* ── Sincronizar Estado Comercial ─────────────────────────── */}
            <div className="w-full h-px bg-border" />
            <SyncCommercialPanel
              clientId={id}
              profile={syncResult}
              onSynced={(result) => {
                setSyncResult(result);
                // Update the displayed score if the engine updated it
                setProfile((prev: any) => prev ? { ...prev, commercialScore: result.commercialScore } : prev);
              }}
            />
          </div>

          {/* ── Intereses Detectados ──────────────────────────────────────── */}
          {profile && (profile.detectedInterests?.length ?? 0) > 0 && (
            <>
              <div className="w-full h-px bg-border" />
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  Intereses Detectados
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {profile.detectedInterests.map((interest: string) => (
                    <Badge
                      key={interest}
                      className="text-[10px] bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100 transition-colors"
                      variant="outline"
                    >
                      {interest}
                    </Badge>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* Google Contact — only shown for clients imported from a Google Contacts CSV */}
          {(client as any).isGoogleContact && (
            <>
              <div className="w-full h-px bg-border" />
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5 text-blue-500" />
                  Google Contact
                </h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Estado</span>
                    <Badge variant="outline" className="capitalize">
                      {(client as any).syncStatus === "updated" ? "Actualizado" : "Importado"}
                    </Badge>
                  </div>
                  {(client as any).lastGoogleSync && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Última importación</span>
                      <span>{format(new Date((client as any).lastGoogleSync), "PP p")}</span>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </Card>

        {/* Right Content Tabs */}
        <div className="flex-1 min-w-0">
          <Tabs defaultValue="conversations" className="w-full">
            <TabsList className="w-full justify-start border-b border-border rounded-none h-auto p-0 bg-transparent">
              <TabsTrigger value="conversations" className="data-[state=active]:bg-transparent data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none px-6 py-3 font-medium">
                <MessageSquare className="w-4 h-4 mr-2" />
                Conversaciones
              </TabsTrigger>
              <TabsTrigger value="tasks" className="data-[state=active]:bg-transparent data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none px-6 py-3 font-medium">
                <CheckSquare className="w-4 h-4 mr-2" />
                Tareas
              </TabsTrigger>
              <TabsTrigger value="opportunities" className="data-[state=active]:bg-transparent data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none px-6 py-3 font-medium">
                <TrendingUp className="w-4 h-4 mr-2" />
                Oportunidades
              </TabsTrigger>
              <TabsTrigger value="history" className="data-[state=active]:bg-transparent data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none px-6 py-3 font-medium">
                <History className="w-4 h-4 mr-2" />
                Historial
              </TabsTrigger>
              <TabsTrigger
                value="cronologia"
                className="data-[state=active]:bg-transparent data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none px-6 py-3 font-medium"
                onClick={() => { if (!timeline.length && !timelineLoading) void loadTimeline(); }}
              >
                <Activity className="w-4 h-4 mr-2" />
                Cronología
              </TabsTrigger>
            </TabsList>

            <div className="mt-6">
              {/* ── Conversations tab ───────────────────────────────────────── */}
              <TabsContent value="conversations" className="m-0 space-y-4">
                {/* Header row with button */}
                <div className="flex items-center justify-between mb-1">
                  <p className="text-sm text-muted-foreground">
                    {client.conversations?.length
                      ? `${client.conversations.length} conversación${client.conversations.length !== 1 ? "es" : ""}`
                      : "Sin conversaciones"}
                  </p>
                  <Button
                    size="sm"
                    className="h-8 text-xs gap-1.5"
                    onClick={() => setShowQuickMsg(true)}
                    disabled={!client.phone}
                    title={!client.phone ? "El cliente no tiene teléfono registrado" : "Iniciar nueva conversación por WhatsApp"}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Nueva conversación
                  </Button>
                </div>

                {client.conversations?.map((conv: any) => (
                  <Card
                    key={conv.id}
                    className="p-4 border-border shadow-sm flex items-start justify-between group hover:border-primary transition-colors cursor-pointer"
                    onClick={() => {
                      sessionStorage.setItem("openConversationId", String(conv.id));
                      navigate("/conversations");
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-2">
                        <Badge
                          variant="secondary"
                          className={conv.status === "active" ? "bg-primary/10 text-primary" : ""}
                        >
                          {conv.status}
                        </Badge>
                        <span className="text-xs text-muted-foreground">
                          {format(new Date(conv.lastMessageAt), "d MMM yyyy, HH:mm", { locale: es })}
                        </span>
                      </div>
                      <p className="text-sm font-medium text-foreground truncate">{conv.lastMessage}</p>
                      {conv.aiSummary && (
                        <p className="text-xs text-muted-foreground mt-2 line-clamp-1 border-l-2 border-primary/30 pl-2">
                          {conv.aiSummary}
                        </p>
                      )}
                    </div>
                    <span className="text-[10px] text-muted-foreground group-hover:text-primary transition-colors ml-4 mt-1 flex-shrink-0">
                      Ver →
                    </span>
                  </Card>
                ))}

                {!client.conversations?.length && (
                  <div className="text-center py-10 text-muted-foreground">
                    <MessageSquare className="w-8 h-8 mx-auto mb-2 opacity-30" />
                    <p className="text-sm">Sin conversaciones registradas</p>
                    <p className="text-xs mt-1">Iniciá una nueva conversación con el botón de arriba</p>
                  </div>
                )}
              </TabsContent>

              {/* ── Tasks tab ───────────────────────────────────────────────── */}
              <TabsContent value="tasks" className="m-0 space-y-4">
                {client.tasks?.map((task: any) => (
                  <Card key={task.id} className="p-4 border-border shadow-sm flex justify-between items-center">
                    <div className="flex items-center gap-3">
                      <div className={`w-2 h-2 rounded-full ${task.status === "completed" ? "bg-green-500" : task.status === "cancelled" ? "bg-muted-foreground" : task.status === "overdue" ? "bg-destructive" : "bg-primary"}`} />
                      <div>
                        <h4 className={`font-semibold text-sm ${task.status === "cancelled" ? "line-through text-muted-foreground" : ""}`}>{task.title}</h4>
                        <p className="text-xs text-muted-foreground mt-1 capitalize">{task.type?.replace("_", " ")}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      {task.dueAt && (
                        <span className="text-xs font-medium bg-muted px-2 py-1 rounded">
                          {format(new Date(task.dueAt), "d MMM", { locale: es })}
                        </span>
                      )}
                      <Badge variant="outline">{task.status}</Badge>
                    </div>
                  </Card>
                ))}
                {!client.tasks?.length && (
                  <p className="text-muted-foreground text-sm">Sin tareas asignadas.</p>
                )}
              </TabsContent>

              {/* ── Opportunities tab ───────────────────────────────────────── */}
              <TabsContent value="opportunities" className="m-0 space-y-4">
                {/* Open opportunities */}
                {client.opportunities?.filter((o: any) => !o.outcome || o.outcome === "open").map((opp: any) => (
                  <Card key={opp.id} className="p-5 border-border shadow-sm">
                    <div className="flex justify-between items-start mb-3">
                      <div className="flex-1 min-w-0 mr-4">
                        <h4 className="font-bold text-base">{opp.title}</h4>
                        {opp.product && <p className="text-sm text-muted-foreground">{opp.product}</p>}
                      </div>
                      <div className="text-right flex-shrink-0">
                        <span className="font-bold text-xl text-primary">${(opp.value || 0).toLocaleString("es-AR")}</span>
                        <p className="text-xs text-muted-foreground">{opp.probability ?? 50}% prob.</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge className="bg-primary/10 text-primary border-0 capitalize text-xs">
                        {opp.stage?.replace(/_/g, " ")}
                      </Badge>
                      {opp.source === "ai_auto" && (
                        <Badge variant="outline" className="border-emerald-400 text-emerald-700 bg-emerald-50 text-[10px]">
                          Detectada por IA
                        </Badge>
                      )}
                      {opp.expectedCloseAt && (
                        <span className="text-xs text-muted-foreground flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          Cierre: {format(new Date(opp.expectedCloseAt), "d MMM yyyy", { locale: es })}
                        </span>
                      )}
                    </div>
                    {/* Probability bar */}
                    <div className="mt-3">
                      <div className="h-1 bg-muted rounded-full overflow-hidden">
                        <div className="h-full bg-primary rounded-full" style={{ width: `${opp.probability ?? 50}%` }} />
                      </div>
                    </div>
                    {opp.description && (
                      <p className="text-xs text-muted-foreground mt-3 border-t pt-3 leading-relaxed">{opp.description}</p>
                    )}
                  </Card>
                ))}

                {/* Closed opportunities — permanent history */}
                {(client.opportunities?.filter((o: any) => o.outcome === "won" || o.outcome === "lost") ?? []).length > 0 && (
                  <div className="mt-2">
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3 flex items-center gap-2">
                      <span>Historial de cierres</span>
                      <span className="text-[10px] normal-case tracking-normal font-normal">— permanente</span>
                    </p>
                    <div className="space-y-3">
                      {(client.opportunities ?? []).filter((o: any) => o.outcome === "won" || o.outcome === "lost").map((opp: any) => {
                        const isWon = opp.outcome === "won";
                        return (
                          <Card key={opp.id} className={`p-4 border ${isWon ? "bg-green-50 border-green-200" : "bg-red-50/60 border-red-200"}`}>
                            <div className="flex items-start justify-between gap-3 mb-2">
                              <div className="flex items-center gap-2 flex-1 min-w-0">
                                {isWon
                                  ? <Trophy className="w-4 h-4 text-green-600 flex-shrink-0" />
                                  : <XCircle className="w-4 h-4 text-red-500 flex-shrink-0" />}
                                <div className="min-w-0">
                                  <h4 className="font-semibold text-sm truncate">{opp.title}</h4>
                                  {opp.product && <p className="text-xs text-muted-foreground">{opp.product}</p>}
                                </div>
                              </div>
                              <div className="text-right flex-shrink-0">
                                <Badge className={`text-xs ${isWon ? "bg-green-600 text-white" : "bg-red-500 text-white"}`}>
                                  {isWon ? "Ganada" : "Perdida"}
                                </Badge>
                                <p className={`font-bold text-base mt-1 ${isWon ? "text-green-700" : "text-muted-foreground line-through"}`}>
                                  ${(opp.value || 0).toLocaleString("es-AR")}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-3 flex-wrap text-xs text-muted-foreground">
                              {opp.closedAt && (
                                <span className="flex items-center gap-1">
                                  <Calendar className="w-3 h-3" />
                                  {isWon ? "Cerrada" : "Perdida"}: {format(new Date(opp.closedAt), "d MMM yyyy", { locale: es })}
                                </span>
                              )}
                              <span className="capitalize">{opp.stage?.replace(/_/g, " ")}</span>
                            </div>
                            {opp.outcomeNotes && (
                              <p className="text-xs text-muted-foreground mt-2 border-t border-border/40 pt-2 italic">
                                {opp.outcomeNotes}
                              </p>
                            )}
                          </Card>
                        );
                      })}
                    </div>
                  </div>
                )}

                {!client.opportunities?.length && (
                  <div className="text-center py-10 text-muted-foreground">
                    <TrendingUp className="w-8 h-8 mx-auto mb-2 opacity-30" />
                    <p className="text-sm">Sin oportunidades registradas</p>
                  </div>
                )}
              </TabsContent>

              {/* ── History tab — full client timeline ───────────────────────── */}
              <TabsContent value="history" className="m-0">
                {client.events?.length ? (
                  <div className="relative pl-6 space-y-6 before:absolute before:left-[9px] before:top-2 before:bottom-2 before:w-px before:bg-border">
                    {client.events.map((ev: any) => {
                      const Icon = eventIconFor(ev.icon);
                      return (
                        <div key={ev.id} className="relative flex gap-3">
                          <div className="absolute -left-6 top-0.5 w-[18px] h-[18px] rounded-full bg-background border-2 border-primary flex items-center justify-center">
                            <Icon className="w-2.5 h-2.5 text-primary" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm text-foreground break-words">{ev.detail}</p>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              {format(new Date(ev.createdAt), "d MMM yyyy, HH:mm", { locale: es })}
                              {ev.actor ? ` · ${ev.actor}` : ""}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-center py-10 text-muted-foreground">
                    <History className="w-8 h-8 mx-auto mb-2 opacity-30" />
                    <p className="text-sm">Sin actividad registrada todavía</p>
                  </div>
                )}
              </TabsContent>

              {/* ── Cronología Comercial tab ──────────────────────────────────── */}
              <TabsContent value="cronologia" className="m-0">
                <div className="flex items-center justify-between mb-4">
                  <p className="text-sm text-muted-foreground">
                    Últimos {timelineDays} días de actividad comercial
                  </p>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void loadTimeline()}
                    disabled={timelineLoading}
                    className="h-7 gap-1.5 text-xs"
                  >
                    <RefreshCw className={`w-3 h-3 ${timelineLoading ? "animate-spin" : ""}`} />
                    Actualizar
                  </Button>
                </div>

                {timelineLoading ? (
                  <div className="flex items-center justify-center py-16">
                    <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                  </div>
                ) : timeline.length === 0 ? (
                  <div className="text-center py-16 text-muted-foreground">
                    <Activity className="w-10 h-10 mx-auto mb-3 opacity-30" />
                    <p className="text-sm">Sin actividad en los últimos {timelineDays} días</p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-4 gap-1.5 text-xs"
                      onClick={handleLoadMore}
                    >
                      Cargar más antiguo
                    </Button>
                  </div>
                ) : (
                  <>
                    <div className="relative pl-6 space-y-4 before:absolute before:left-[9px] before:top-2 before:bottom-2 before:w-px before:bg-border">
                      {timeline.map((item) => {
                        const itemDate = new Date(item.date);
                        const isToday = itemDate.toDateString() === new Date().toDateString();
                        const dateLabel = isToday
                          ? `Hoy, ${format(itemDate, "HH:mm", { locale: es })}`
                          : format(itemDate, "d MMM yyyy, HH:mm", { locale: es });

                        let iconEl: React.ReactNode;
                        let dotColor: string;
                        let titleEl: React.ReactNode;
                        let badgeEl: React.ReactNode = null;
                        let onClick: (() => void) | undefined;

                        if (item.type === "conversation") {
                          iconEl = <MessageSquare className="w-2.5 h-2.5 text-blue-600" />;
                          dotColor = "border-blue-400";
                          titleEl = (
                            <span className="font-medium text-sm text-foreground">{item.title}</span>
                          );
                          badgeEl = (
                            <Badge variant="outline" className="text-[10px] bg-blue-50 text-blue-600 border-blue-200">
                              WhatsApp
                            </Badge>
                          );
                          onClick = () => {
                            sessionStorage.setItem("openConversationId", String(item.refId));
                            navigate("/conversations");
                          };
                        } else if (item.type === "calendar_event") {
                          const calIcon = item.calendarEventType
                            ? (TIMELINE_EVENT_ICONS[item.calendarEventType] ?? "📅")
                            : "📅";
                          iconEl = <Calendar className="w-2.5 h-2.5 text-emerald-600" />;
                          dotColor = "border-emerald-400";
                          titleEl = (
                            <span className="font-medium text-sm text-foreground">
                              {calIcon} {item.title}
                            </span>
                          );
                          const statusMeta = TASK_STATUS_COLORS[item.status ?? "pending"] ?? "bg-muted text-muted-foreground";
                          badgeEl = (
                            <Badge variant="outline" className={`text-[10px] ${statusMeta}`}>
                              {item.status === "completed" ? "Completada" : item.status === "pending" ? "Pendiente" : item.status ?? ""}
                            </Badge>
                          );
                          onClick = () => navigate("/calendar");
                        } else {
                          // task
                          iconEl = <CheckSquare className="w-2.5 h-2.5 text-amber-600" />;
                          dotColor = "border-amber-400";
                          titleEl = (
                            <span className="font-medium text-sm text-foreground">{item.title}</span>
                          );
                          const statusMeta = TASK_STATUS_COLORS[item.status ?? "pending"] ?? "bg-muted text-muted-foreground";
                          badgeEl = (
                            <Badge variant="outline" className={`text-[10px] ${statusMeta}`}>
                              {item.status === "completed" ? "Completada" : item.status === "pending" ? "Pendiente" : item.status ?? ""}
                            </Badge>
                          );
                        }

                        return (
                          <div
                            key={item.id}
                            className={`relative flex gap-3 ${onClick ? "cursor-pointer group" : ""}`}
                            onClick={onClick}
                          >
                            <div className={`absolute -left-6 top-0.5 w-[18px] h-[18px] rounded-full bg-background border-2 ${dotColor} flex items-center justify-center`}>
                              {iconEl}
                            </div>
                            <div className="flex-1 min-w-0 pb-1">
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex-1 min-w-0">
                                  {titleEl}
                                  {item.snippet && (
                                    <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1 border-l-2 border-primary/20 pl-2">
                                      {item.snippet}
                                    </p>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {badgeEl}
                                  {onClick && (
                                    <span className="text-[10px] text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity">
                                      Ver →
                                    </span>
                                  )}
                                </div>
                              </div>
                              <p className="text-[11px] text-muted-foreground mt-0.5">{dateLabel}</p>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="mt-6 text-center">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleLoadMore}
                        disabled={timelineLoading}
                        className="gap-1.5 text-xs"
                      >
                        {timelineLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                        Cargar más (+90 días)
                      </Button>
                    </div>
                  </>
                )}
              </TabsContent>
            </div>
          </Tabs>
        </div>
      </div>

      {/* ── Quick message modal ──────────────────────────────────────────────── */}
      {showQuickMsg && (
        <QuickMessageModal
          client={client}
          onClose={() => setShowQuickMsg(false)}
          onSent={handleConvCreated}
        />
      )}

      {/* ── Delete confirmation ──────────────────────────────────────────────── */}
      <AlertDialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar a {client.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Se borrará el perfil y el historial del cliente. Sus conversaciones, tareas y oportunidades
              no se eliminan, pero quedarán desvinculadas de este cliente. Esta acción no se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleteClient.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Photo viewer modal ── */}
      {/* ── Calendar Event Modal ────────────────────────────────────────── */}
      <CalendarEventModal
        open={showCalModal}
        onClose={() => setShowCalModal(false)}
        prefill={{
          clientId: client.id,
          clientName: client.name,
          company: client.company ?? null,
          phone: client.phone ?? null,
          email: client.email ?? null,
        }}
      />

      {photoModal && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center bg-black/85 backdrop-blur-sm"
          onClick={() => setPhotoModal(null)}
        >
          <div
            className="relative max-w-[90vw] max-h-[90vh] flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="absolute -top-10 right-0 text-white/70 hover:text-white transition-colors"
              onClick={() => setPhotoModal(null)}
            >
              <X className="w-6 h-6" />
            </button>
            <img
              src={photoModal}
              alt={client.name}
              className="max-w-[80vw] max-h-[80vh] object-contain rounded-2xl shadow-2xl ring-1 ring-white/10"
            />
            <p className="text-white/80 text-sm font-medium">{client.name}</p>
          </div>
        </div>
      )}
    </div>
  );
}
