import { useState, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  Users, FileText, CheckCircle, TrendingUp, AlertTriangle,
  MessageCircle, Clock, AlertCircle, RefreshCw, Loader2,
  CheckCircle2, Timer, MessageSquare, UserPlus, Link2, Link2Off,
  Briefcase, Trophy, XCircle, ChevronDown, Building2, Phone,
  Sparkles, ArrowRightLeft,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link } from "wouter";
import {
  useGetDashboardStats,
  useGetWhatsAppStatus,
  getGetWhatsAppStatusQueryKey,
} from "@workspace/api-client-react";
import { WorkCenter, type ActionItem } from "@/components/work-center";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable";

import { apiFetch } from "@/lib/api";
// ─── KPI metric card ──────────────────────────────────────────────────────────

function MetricCard({
  title, value, icon: Icon, prefix, suffix, trend, isAccent, isDestructive,
}: {
  title: string; value?: number; icon: any;
  prefix?: string; suffix?: string; trend?: number;
  isAccent?: boolean; isDestructive?: boolean;
}) {
  const displayValue = value === undefined ? "—" : value;
  return (
    <Card className={`p-5 flex flex-col gap-4 shadow-sm transition-all duration-200 hover-elevate ${
      isAccent ? "border-accent ring-1 ring-accent"
      : isDestructive ? "border-destructive ring-1 ring-destructive"
      : "border-border"
    }`}>
      <div className="flex justify-between items-start">
        <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
        <Icon className={`w-5 h-5 ${isAccent ? "text-accent" : isDestructive ? "text-destructive" : "text-primary"}`} />
      </div>
      <div className="flex items-baseline gap-2">
        <span className={`text-3xl font-bold tracking-tight ${isDestructive ? "text-destructive" : "text-foreground"}`}>
          {prefix}{displayValue}{suffix}
        </span>
        {trend !== undefined && (
          <span className={`text-xs font-semibold ${trend > 0 ? "text-green-600" : "text-red-600"}`}>
            {trend > 0 ? "+" : ""}{trend}%
          </span>
        )}
      </div>
    </Card>
  );
}

// ─── Main dashboard ───────────────────────────────────────────────────────────

// ─── Activity event type config ───────────────────────────────────────────────

type ActivityItem = {
  id: number;
  type: string;
  description: string;
  createdAt: string;
  conversationId: number | null;
  contactName: string | null;
  contactPhone: string | null;
  companyName: string | null;
  convStatus: string | null;
};

const EVENT_CONFIG: Record<string, { icon: any; color: string; label: string }> = {
  message_sent:         { icon: MessageSquare,  color: "text-blue-500 bg-blue-50",     label: "Mensaje enviado"     },
  conversation_started: { icon: Phone,          color: "text-emerald-500 bg-emerald-50", label: "Conversación iniciada" },
  client_created:       { icon: UserPlus,       color: "text-violet-500 bg-violet-50",  label: "Nuevo cliente"       },
  client_linked:        { icon: Link2,          color: "text-indigo-500 bg-indigo-50",  label: "Cliente vinculado"   },
  client_unlinked:      { icon: Link2Off,       color: "text-orange-400 bg-orange-50",  label: "Cliente desvinculado"},
  task_created:         { icon: Sparkles,       color: "text-amber-500 bg-amber-50",    label: "Tarea creada"        },
  task_completed:       { icon: CheckCircle2,   color: "text-green-500 bg-green-50",    label: "Tarea completada"    },
  opportunity_created:  { icon: Briefcase,      color: "text-sky-500 bg-sky-50",        label: "Oportunidad creada"  },
  opportunity_moved:    { icon: ArrowRightLeft, color: "text-cyan-500 bg-cyan-50",      label: "Etapa actualizada"   },
  opportunity_won:      { icon: Trophy,         color: "text-yellow-500 bg-yellow-50",  label: "Oportunidad ganada"  },
  opportunity_lost:     { icon: XCircle,        color: "text-red-400 bg-red-50",        label: "Oportunidad perdida" },
};

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins  = Math.floor(diff / 60_000);
  const hours = Math.floor(diff / 3_600_000);
  const days  = Math.floor(diff / 86_400_000);
  if (mins  < 1)   return "ahora";
  if (mins  < 60)  return `hace ${mins}m`;
  if (hours < 24)  return `hace ${hours}h`;
  if (days  === 1) return "ayer";
  return new Date(iso).toLocaleDateString("es-AR", { day: "numeric", month: "short" });
}

function fullTime(iso: string): string {
  return new Date(iso).toLocaleString("es-AR", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  });
}

function dayLabel(iso: string): string {
  const d    = new Date(iso);
  const now  = new Date();
  const diff = Math.floor((now.getTime() - d.getTime()) / 86_400_000);
  if (diff === 0) return "Hoy";
  if (diff === 1) return "Ayer";
  return d.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" });
}

// ─── Activity card ────────────────────────────────────────────────────────────

function ActivityCard({ activity, total, onLoadMore, isLoadingMore }: {
  activity: ActivityItem[];
  total: number;
  onLoadMore: () => void;
  isLoadingMore: boolean;
}) {
  const hasMore = activity.length < total;

  // Group by day
  const groups: { label: string; items: ActivityItem[] }[] = [];
  for (const item of activity) {
    const label = dayLabel(item.createdAt);
    const last  = groups[groups.length - 1];
    if (last?.label === label) { last.items.push(item); }
    else { groups.push({ label, items: [item] }); }
  }

  return (
    <Card className="shadow-sm border-border h-full flex flex-col">
      {/* Header */}
      <div className="px-6 pt-5 pb-3 flex items-center justify-between flex-shrink-0 border-b border-border/50">
        <div>
          <h2 className="text-base font-bold">Actividad Reciente</h2>
          {total > 0 && (
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {activity.length} de {total} eventos
            </p>
          )}
        </div>
        <Badge variant="secondary" className="text-[10px] tabular-nums">
          {total} total
        </Badge>
      </div>

      {/* Scrollable feed */}
      <div className="overflow-y-auto flex-1 min-h-0" style={{ maxHeight: 420 }}>
        {activity.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-muted-foreground gap-2">
            <MessageCircle className="w-8 h-8 opacity-30" />
            <p className="text-sm">Sin actividad reciente.</p>
          </div>
        ) : (
          <div className="pb-2">
            {groups.map((group) => (
              <div key={group.label}>
                {/* Day separator */}
                <div className="sticky top-0 z-10 px-6 py-1.5 bg-muted/80 backdrop-blur-sm border-b border-border/40">
                  <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                    {group.label}
                  </span>
                </div>
                {group.items.map((item, i) => {
                  const cfg = EVENT_CONFIG[item.type] ?? {
                    icon: MessageCircle,
                    color: "text-muted-foreground bg-muted",
                    label: item.type,
                  };
                  const Icon = cfg.icon;

                  return (
                    <div
                      key={item.id}
                      className={`flex gap-3 px-6 py-3 hover:bg-muted/30 transition-colors ${
                        i < group.items.length - 1 ? "border-b border-border/30" : ""
                      }`}
                    >
                      {/* Icon */}
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5 ${cfg.color}`}>
                        <Icon className="w-4 h-4" />
                      </div>

                      {/* Content */}
                      <div className="flex-1 min-w-0">
                        {/* Event type label + timestamp */}
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            {cfg.label}
                          </span>
                          <span
                            className="text-[10px] text-muted-foreground/70 flex-shrink-0"
                            title={fullTime(item.createdAt)}
                          >
                            {relativeTime(item.createdAt)}
                          </span>
                        </div>

                        {/* Description */}
                        <p className="text-sm font-medium text-foreground mt-0.5 leading-snug">
                          {item.description}
                        </p>

                        {/* Contact / Company pills */}
                        {(item.contactName || item.companyName) && (
                          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                            {item.contactName && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-foreground/80 bg-secondary/60 rounded-full px-2 py-0.5 font-medium">
                                <MessageSquare className="w-2.5 h-2.5 text-blue-400" />
                                {item.contactName}
                              </span>
                            )}
                            {item.companyName && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground bg-muted/60 rounded-full px-2 py-0.5">
                                <Building2 className="w-2.5 h-2.5" />
                                {item.companyName}
                              </span>
                            )}
                            {item.contactPhone && !item.contactName && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground bg-muted/60 rounded-full px-2 py-0.5">
                                <Phone className="w-2.5 h-2.5" />
                                {item.contactPhone}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}

            {/* Load more */}
            {hasMore && (
              <div className="px-6 py-3 text-center">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onLoadMore}
                  disabled={isLoadingMore}
                  className="text-xs text-muted-foreground gap-1.5 w-full"
                >
                  {isLoadingMore
                    ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Cargando…</>
                    : <><ChevronDown className="w-3.5 h-3.5" /> Ver {Math.min(50, total - activity.length)} eventos más</>
                  }
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

// ─── Main dashboard ───────────────────────────────────────────────────────────

export default function Dashboard() {
  const [, navigate] = useLocation();
  const queryClient = useQueryClient();
  const [panelExpanded, setPanelExpanded] = useState(false);
  const [activityOffset, setActivityOffset] = useState(0);
  const [activityItems, setActivityItems] = useState<ActivityItem[]>([]);
  const [activityTotal, setActivityTotal] = useState(0);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  const { data: stats } = useGetDashboardStats();
  const { data: wpStatus } = useGetWhatsAppStatus({
    query: { queryKey: getGetWhatsAppStatusQueryKey(), refetchInterval: 10000 },
  });

  // Activity — direct fetch so we can use the enriched response shape
  const { isLoading: activityLoading } = useQuery({
    queryKey: ["/api/dashboard/activity", 0],
    queryFn: async () => {
      const r: { items: ActivityItem[]; total: number } =
        await apiFetch("/dashboard/activity?limit=50&offset=0");
      setActivityItems(r.items);
      setActivityTotal(r.total);
      setActivityOffset(r.items.length);
      return r;
    },
    refetchInterval: 30_000,
    staleTime: 20_000,
  });

  const handleLoadMore = useCallback(async () => {
    setIsLoadingMore(true);
    try {
      const r: { items: ActivityItem[]; total: number } =
        await apiFetch(`/dashboard/activity?limit=50&offset=${activityOffset}`);
      setActivityItems(prev => [...prev, ...r.items]);
      setActivityTotal(r.total);
      setActivityOffset(prev => prev + r.items.length);
    } finally {
      setIsLoadingMore(false);
    }
  }, [activityOffset]);

  const {
    data: items,
    isLoading: itemsLoading,
    isError: itemsError,
    refetch: refetchItems,
    isFetching: itemsFetching,
  } = useQuery<ActionItem[]>({
    queryKey: ["/api/dashboard/action-items"],
    queryFn: () => apiFetch("/dashboard/action-items"),
    refetchInterval: 30_000,
  });

  const completeMutation = useMutation({
    mutationFn: (taskId: number) =>
      apiFetch(`/tasks/${taskId}`, { method: "PATCH", body: JSON.stringify({ status: "completed" }) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/action-items"] });
      queryClient.invalidateQueries({ queryKey: ["/api/tasks"] });
    },
  });

  const totalPending = items?.length ?? 0;

  return (
    <div className="space-y-6 max-w-7xl mx-auto">

      {/* Header */}
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl font-bold tracking-tight text-foreground">Panel de Control</h1>
        <p className="text-muted-foreground">Bienvenido, Charly. Tu resumen de ventas industriales.</p>
      </div>

      {/* WhatsApp status banner */}
      {wpStatus && wpStatus.state !== "connected" && (() => {
        type WaState = "disconnected" | "connecting" | "qr_ready" | "connected" | "reconnecting" | "error";
        const waState = wpStatus.state as WaState;
        const lastError = (wpStatus as any).lastError as string | null;
        const isWarning = waState === "connecting" || waState === "reconnecting" || waState === "qr_ready";
        return (
          <div className={`p-4 rounded-xl flex items-center justify-between border ${
            isWarning
              ? "bg-yellow-50 text-yellow-800 border-yellow-200"
              : "bg-destructive/10 text-destructive border-destructive/20"
          }`}>
            <div className="flex items-center gap-3">
              <AlertTriangle className="w-5 h-5 flex-shrink-0" />
              <div>
                <span className="font-semibold">
                  {waState === "connecting"   ? "Conectando a WhatsApp…" :
                   waState === "reconnecting" ? "Reconectando a WhatsApp…" :
                   waState === "qr_ready"     ? "Esperando escaneo del QR" :
                   waState === "error"        ? "Error de conexión WhatsApp" :
                                               "WhatsApp Desconectado"}
                </span>
                {lastError && <p className="text-xs mt-0.5 opacity-80">{lastError}</p>}
                {waState === "disconnected" && !lastError && (
                  <p className="text-xs mt-0.5 opacity-80">No estás recibiendo mensajes en tiempo real.</p>
                )}
              </div>
            </div>
            {(waState === "disconnected" || waState === "error") && (
              <Link href="/settings">
                <Button size="sm" variant="outline" className="border-current text-current hover:bg-current/10">
                  Conectar
                </Button>
              </Link>
            )}
          </div>
        );
      })()}

      {/* KPI metrics */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard title="Clientes en Espera"       value={stats?.waitingClients}       icon={Users}          isAccent={!!stats?.waitingClients && stats.waitingClients > 0} />
        <MetricCard title="Cotizaciones Pendientes"  value={stats?.pendingQuotes}        icon={FileText} />
        <MetricCard title="Ventas Cerradas"          value={stats?.closedSales}          icon={CheckCircle}    prefix="$" />
        <MetricCard title="Valor del Pipeline"       value={stats?.totalPipelineValue}   icon={TrendingUp}     prefix="$" />
        <MetricCard title="Reclamos Abiertos"        value={stats?.openComplaints}       icon={AlertCircle}    isDestructive={!!stats?.openComplaints && stats.openComplaints > 0} />
        <MetricCard title="Tiempo Prom. de Respuesta"value={stats?.avgResponseMinutes}   icon={Clock}          suffix="m" />
        <MetricCard title="Clientes Sin Respuesta"   value={stats?.unrepliedClients}     icon={MessageCircle} />
        <MetricCard title="Tareas Vencidas"          value={stats?.tasksOverdue}         icon={AlertTriangle}  isDestructive={!!stats?.tasksOverdue && stats.tasksOverdue > 0} />
      </div>

      {/* ── Bottom row: Actividad Reciente + WorkCenter ──────────────── */}
      {(() => {
        const activityCard = activityLoading ? (
          <Card className="shadow-sm border-border h-full flex items-center justify-center py-16">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </Card>
        ) : (
          <ActivityCard
            activity={activityItems}
            total={activityTotal}
            onLoadMore={handleLoadMore}
            isLoadingMore={isLoadingMore}
          />
        );

        const workCenter = (
          <WorkCenter
            items={items ?? []}
            totalPending={totalPending}
            isLoading={itemsLoading}
            isError={itemsError}
            isFetching={itemsFetching}
            onRefetch={refetchItems}
            onComplete={(id) => completeMutation.mutate(id)}
            expanded={panelExpanded}
            onToggle={() => setPanelExpanded(v => !v)}
          />
        );

        /* Expanded: resizable panels */
        if (panelExpanded) {
          return (
            <ResizablePanelGroup
              direction="horizontal"
              autoSaveId="cw-workcenter-layout"
              className="gap-0 !overflow-visible"
              style={{ minHeight: "460px" }}
            >
              <ResizablePanel defaultSize={42} minSize={24} className="pr-3">
                {activityCard}
              </ResizablePanel>
              <ResizableHandle withHandle className="mx-0" />
              <ResizablePanel defaultSize={58} minSize={28} maxSize={74} className="pl-3">
                {workCenter}
              </ResizablePanel>
            </ResizablePanelGroup>
          );
        }

        /* Collapsed: simple flex, WorkCenter fixed at 320 px */
        return (
          <div className="flex gap-6 items-start">
            <div className="flex-1 min-w-0">{activityCard}</div>
            <div className="flex-shrink-0 w-80">{workCenter}</div>
          </div>
        );
      })()}
    </div>
  );
}
