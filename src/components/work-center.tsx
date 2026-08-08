import { useState, useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  Maximize2, Minimize2, RefreshCw, Loader2, CheckCircle2, Timer,
  Search, X, AlertTriangle, Flag, Calendar, Clock, CheckCheck,
  Bell, GitBranch, Brain, CalendarDays, MessageCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  apiFetch, TASKS_QUERY_KEY,
  FullTask, TaskCard,
  STATUS_CONFIG, PRIORITY_CONFIG, TYPE_LABELS,
  isTodayDate, isOverdueTask,
} from "@/components/task-shared";

// ─── ActionItem type (specific to dashboard endpoint) ────────────────────────

type Priority = "urgent" | "high" | "medium" | "low";

export interface ActionItem {
  id: string;
  sourceType: "task" | "unanswered_client";
  priority: Priority;
  title: string;
  clientName: string | null;
  conversationId: number | null;
  taskId: number | null;
  waitingHours: number | null;
  dueAt: string | null;
  taskType: string | null;
  taskStatus: string | null;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const PRIORITY_DOT: Record<string, string> = {
  urgent: "🔴", high: "🟠", medium: "🟡", low: "🟢",
};

const QUICK_FILTERS = [
  { id: "today",         label: "Hoy",              icon: CalendarDays },
  { id: "overdue",       label: "Vencidas",          icon: AlertTriangle },
  { id: "high_priority", label: "Alta prioridad",    icon: Flag },
  { id: "waiting",       label: "Esperando cliente", icon: Clock },
  { id: "scheduled",     label: "Programadas",       icon: Calendar },
  { id: "completed",     label: "Completadas",       icon: CheckCheck },
];

const TABS = [
  { id: "tasks",     label: "Tareas",        icon: CheckCheck },
  { id: "reminders", label: "Recordatorios", icon: Bell },
  { id: "followups", label: "Seguimientos",  icon: GitBranch },
  { id: "ai",        label: "Pendientes IA", icon: Brain },
  { id: "today",     label: "Agenda de hoy", icon: CalendarDays },
];

// ─── Collapsed-mode ActionRow (unchanged from original) ───────────────────────

function ActionRow({ item, onComplete, onOpenChat }: {
  item: ActionItem;
  onComplete: (id: number) => void;
  onOpenChat: (id: number) => void;
}) {
  const emoji = PRIORITY_DOT[item.priority] ?? "🟡";
  const overdue = item.dueAt && new Date(item.dueAt) < new Date();
  return (
    <div className="group p-3 bg-sidebar-accent rounded-lg border border-sidebar-border hover:border-accent/40 transition-colors">
      <div className="flex justify-between items-start mb-1 gap-2">
        <span className="font-semibold text-sm text-sidebar-foreground leading-snug line-clamp-2">
          {emoji} {item.title}
        </span>
        {item.sourceType === "task" && (
          <button
            onClick={() => onComplete(item.taskId!)}
            className="flex-shrink-0 w-5 h-5 rounded-full border-2 border-sidebar-foreground/30 hover:border-accent hover:bg-accent/20 transition-colors mt-0.5"
            title="Completar"
          />
        )}
      </div>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          {item.clientName && <p className="text-xs text-sidebar-foreground/70 truncate">{item.clientName}</p>}
          {item.dueAt && (
            <p className={`text-[10px] flex items-center gap-1 mt-0.5 ${overdue ? "text-destructive" : "text-sidebar-foreground/50"}`}>
              <Timer className="w-2.5 h-2.5 flex-shrink-0" />
              {overdue ? "Vencida · " : ""}
              {new Date(item.dueAt).toLocaleDateString("es-AR", { day: "2-digit", month: "short" })}
            </p>
          )}
          {item.taskType && (
            <span className="inline-block text-[10px] text-sidebar-foreground/50 mt-0.5">
              {TYPE_LABELS[item.taskType] ?? item.taskType}
            </span>
          )}
        </div>
        {item.conversationId != null && (
          <button
            onClick={() => onOpenChat(item.conversationId!)}
            className="flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity text-[10px] text-accent hover:text-accent/80 font-semibold"
          >
            Abrir →
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Expanded tabs content ────────────────────────────────────────────────────

function ExpandedContent({ tasks, actionItems, activeTab, onUpdated }: {
  tasks: FullTask[];
  actionItems: ActionItem[];
  activeTab: string;
  onUpdated: () => void;
}) {
  const [search, setSearch] = useState("");
  const [quickFilter, setQuickFilter] = useState<string | null>(null);
  const [, navigate] = useLocation();
  const now = new Date();

  // ── Derive base list by tab ─────────────────────────────────────────────────
  let baseList: FullTask[] = [];

  if (activeTab === "tasks") {
    if (quickFilter === "completed") {
      baseList = tasks.filter(t => t.status === "completed" || t.status === "cancelled");
    } else {
      baseList = tasks
        .filter(t => t.status !== "completed" && t.status !== "cancelled")
        .sort((a, b) => Number(b.isPinned) - Number(a.isPinned));
    }
  } else if (activeTab === "reminders") {
    baseList = tasks.filter(t => t.followUpAt && t.status !== "completed" && t.status !== "cancelled");
  } else if (activeTab === "followups") {
    baseList = tasks.filter(t =>
      (t.status === "waiting_client" || t.type === "wait_response") &&
      t.status !== "completed" && t.status !== "cancelled"
    );
  } else if (activeTab === "today") {
    baseList = tasks.filter(t =>
      ((t.dueAt && isTodayDate(t.dueAt)) || (t.followUpAt && isTodayDate(t.followUpAt))) &&
      t.status !== "completed" && t.status !== "cancelled"
    );
  }

  // ── Apply quick filters (tasks tab only, except "completed" handled above) ──
  if (quickFilter && activeTab === "tasks" && quickFilter !== "completed") {
    if (quickFilter === "today")         baseList = baseList.filter(t => t.dueAt && isTodayDate(t.dueAt));
    if (quickFilter === "overdue")       baseList = baseList.filter(t => isOverdueTask(t.dueAt, t.status));
    if (quickFilter === "high_priority") baseList = baseList.filter(t => t.priority === "urgent" || t.priority === "high");
    if (quickFilter === "waiting")       baseList = baseList.filter(t => t.status === "waiting_client");
    if (quickFilter === "scheduled")     baseList = baseList.filter(t => t.status === "scheduled");
  }

  // ── Search ──────────────────────────────────────────────────────────────────
  if (search.trim()) {
    const q = search.toLowerCase();
    baseList = baseList.filter(t =>
      t.title.toLowerCase().includes(q) ||
      t.clientName?.toLowerCase().includes(q) ||
      t.description?.toLowerCase().includes(q) ||
      t.assignee?.toLowerCase().includes(q) ||
      (STATUS_CONFIG[t.status]?.label.toLowerCase().includes(q)) ||
      (PRIORITY_CONFIG[t.priority]?.label.toLowerCase().includes(q))
    );
  }

  // ── Pendientes IA tab ───────────────────────────────────────────────────────
  if (activeTab === "ai") {
    const aiItems = actionItems.filter(i => i.sourceType === "unanswered_client");
    return (
      <div className="flex-1 overflow-y-auto space-y-2">
        {aiItems.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <Brain className="w-8 h-8 text-muted-foreground/20 mb-2" />
            <p className="text-sm text-muted-foreground">Sin pendientes de IA</p>
            <p className="text-xs text-muted-foreground/60 mt-1">Todos tus clientes tienen respuesta.</p>
          </div>
        )}
        {aiItems.map(item => (
          <div key={item.id} className="p-3 rounded-lg border border-border bg-card">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold">{item.title}</p>
                {item.clientName && <p className="text-xs text-primary mt-0.5">{item.clientName}</p>}
                {item.waitingHours != null && (
                  <p className="text-[10px] text-muted-foreground mt-0.5 flex items-center gap-1">
                    <Clock className="w-3 h-3" /> Esperando {item.waitingHours}h
                  </p>
                )}
              </div>
              {item.conversationId && (
                <button
                  onClick={() => { sessionStorage.setItem("cw_open_conv", String(item.conversationId)); navigate("/conversations"); }}
                  className="text-[11px] flex items-center gap-1 text-primary hover:underline flex-shrink-0"
                >
                  <MessageCircle className="w-3 h-3" /> Abrir
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 flex-1 min-h-0">
      {/* Search */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Buscar por cliente, texto, estado…"
          className="w-full pl-8 pr-8 py-2 text-xs bg-muted border border-border rounded-lg outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/20 transition-all"
        />
        {search && (
          <button onClick={() => setSearch("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground">
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Quick filters (tasks tab only) */}
      {activeTab === "tasks" && (
        <div className="flex gap-1 flex-wrap">
          {QUICK_FILTERS.map(f => (
            <button
              key={f.id}
              onClick={() => setQuickFilter(p => p === f.id ? null : f.id)}
              className={`text-[11px] flex items-center gap-1 px-2 py-1 rounded-full border transition-colors ${
                quickFilter === f.id
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-muted text-muted-foreground border-border hover:border-primary/40"
              }`}
            >
              <f.icon className="w-3 h-3" />{f.label}
            </button>
          ))}
        </div>
      )}

      {/* Count */}
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-muted-foreground">{baseList.length} {baseList.length === 1 ? "tarea" : "tareas"}</span>
        {quickFilter && (
          <button onClick={() => setQuickFilter(null)} className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-0.5">
            <X className="w-3 h-3" /> Limpiar
          </button>
        )}
      </div>

      {/* Task list — uses shared TaskCard */}
      <div className="flex-1 overflow-y-auto space-y-2 pr-0.5 -mr-0.5">
        {baseList.length === 0 && (
          <div className="flex flex-col items-center justify-center py-10 text-center">
            <CheckCircle2 className="w-8 h-8 text-muted-foreground/20 mb-2" />
            <p className="text-sm text-muted-foreground">No hay tareas aquí</p>
          </div>
        )}
        {baseList.map(task => (
          <TaskCard key={task.id} task={task} variant="panel" onUpdated={onUpdated} />
        ))}
      </div>
    </div>
  );
}

// ─── WorkCenter (main export) ─────────────────────────────────────────────────

export interface WorkCenterProps {
  items: ActionItem[];
  totalPending: number;
  isLoading: boolean;
  isError: boolean;
  isFetching: boolean;
  onRefetch: () => void;
  onComplete: (taskId: number) => void;
  expanded: boolean;
  onToggle: () => void;
}

export function WorkCenter({
  items, totalPending, isLoading, isError, isFetching,
  onRefetch, onComplete, expanded, onToggle,
}: WorkCenterProps) {
  const [, navigate] = useLocation();
  const [activeTab, setActiveTab] = useState("tasks");
  const qc = useQueryClient();

  const { data: tasks = [], refetch: refetchTasks } = useQuery<FullTask[]>({
    queryKey: TASKS_QUERY_KEY,
    queryFn: () => apiFetch("/tasks"),
    enabled: expanded,
    refetchOnWindowFocus: false,
  });

  const handleUpdated = useCallback(() => {
    qc.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
    qc.invalidateQueries({ queryKey: ["/api/dashboard/action-items"] });
    refetchTasks();
  }, [qc, refetchTasks]);

  const handleOpenChat = (convId: number) => {
    sessionStorage.setItem("cw_open_conv", String(convId));
    navigate("/conversations");
  };

  const activeCount = tasks.filter(t => t.status !== "completed" && t.status !== "cancelled").length;

  // Priority groups for collapsed mode
  const byPriority = (p: string) => items.filter(i => i.priority === p);

  // ── Collapsed mode ──────────────────────────────────────────────────────────
  if (!expanded) {
    return (
      <div className="p-6 shadow-sm border border-border bg-sidebar text-sidebar-foreground rounded-xl flex flex-col h-full">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-sidebar-foreground">Acciones Pendientes</h2>
          <div className="flex items-center gap-2">
            {totalPending > 0 && <Badge className="bg-accent text-accent-foreground border-transparent">{totalPending}</Badge>}
            <button onClick={onRefetch} disabled={isFetching} className="text-sidebar-foreground/50 hover:text-sidebar-foreground transition-colors">
              <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? "animate-spin" : ""}`} />
            </button>
            <button onClick={onToggle} className="text-sidebar-foreground/50 hover:text-accent transition-colors" title="Expandir">
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto max-h-[420px] space-y-2 pr-1 -mr-1">
          {isLoading && <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-sidebar-foreground/50" /></div>}
          {isError && (
            <div className="rounded-lg bg-destructive/20 border border-destructive/30 p-3 text-xs text-destructive">
              Error al cargar.{" "}<button onClick={onRefetch} className="underline">Reintentar</button>
            </div>
          )}
          {!isLoading && !isError && totalPending === 0 && (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <CheckCircle2 className="w-8 h-8 text-accent mb-2" />
              <p className="text-sm font-semibold text-sidebar-foreground">Todo al día</p>
              <p className="text-xs text-sidebar-foreground/50 mt-0.5">Sin acciones pendientes.</p>
            </div>
          )}
          {[
            { label: "🔴 Urgente", list: byPriority("urgent") },
            { label: "🟠 Alta",    list: byPriority("high") },
            { label: "🟡 Media",   list: byPriority("medium") },
            { label: "🟢 Baja",    list: byPriority("low") },
          ].map(({ label, list }) =>
            list.length > 0 ? (
              <div key={label} className="space-y-1.5">
                <p className="text-[10px] uppercase tracking-widest text-sidebar-foreground/40 font-semibold px-1 pt-1">
                  {label} ({list.length})
                </p>
                {list.map(item => (
                  <ActionRow key={item.id} item={item} onComplete={onComplete} onOpenChat={handleOpenChat} />
                ))}
              </div>
            ) : null
          )}
        </div>

        <div className="mt-4 pt-3 border-t border-sidebar-border">
          <button onClick={onToggle} className="text-xs text-sidebar-foreground/50 hover:text-accent transition-colors w-full text-left">
            Abrir Centro de Trabajo →
          </button>
        </div>
      </div>
    );
  }

  // ── Expanded mode ───────────────────────────────────────────────────────────
  return (
    <div className="rounded-xl border border-border shadow-sm flex flex-col overflow-hidden bg-card"
      style={{ height: "calc(100vh - 200px)", minHeight: "500px" }}>

      {/* Dark header + tabs */}
      <div className="bg-sidebar px-4 py-3 flex-shrink-0">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-sidebar-foreground">Centro de Trabajo</h2>
            {totalPending > 0 && (
              <Badge className="bg-accent text-accent-foreground border-transparent text-[10px] h-4">{totalPending}</Badge>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => { handleUpdated(); onRefetch(); }}
              disabled={isFetching}
              className="text-sidebar-foreground/50 hover:text-sidebar-foreground transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? "animate-spin" : ""}`} />
            </button>
            <button onClick={onToggle} className="text-sidebar-foreground/50 hover:text-accent transition-colors" title="Contraer">
              <Minimize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex gap-0.5 flex-wrap">
          {TABS.map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[11px] font-medium transition-colors ${
                activeTab === tab.id
                  ? "bg-accent text-accent-foreground"
                  : "text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent"
              }`}
            >
              <tab.icon className="w-3 h-3" />
              {tab.label}
              {tab.id === "tasks" && activeCount > 0 && (
                <span className={`text-[9px] px-1 rounded-full ${activeTab === "tasks" ? "bg-accent-foreground/20 text-accent-foreground" : "bg-sidebar-foreground/10 text-sidebar-foreground/50"}`}>
                  {activeCount}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Content area */}
      <div className="flex-1 min-h-0 p-4 flex flex-col overflow-hidden">
        <ExpandedContent
          tasks={tasks}
          actionItems={items}
          activeTab={activeTab}
          onUpdated={handleUpdated}
        />
      </div>
    </div>
  );
}
