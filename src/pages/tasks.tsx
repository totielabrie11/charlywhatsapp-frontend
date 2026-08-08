import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, X, SlidersHorizontal, CheckCheck, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  apiFetch, TASKS_QUERY_KEY,
  FullTask, TaskCard, EditTaskModal,
  STATUS_CONFIG, PRIORITY_CONFIG, TYPE_LABELS,
} from "@/components/task-shared";

// ─── Filtros rápidos ──────────────────────────────────────────────────────────

const STATUS_TABS = [
  { id: "active",         label: "Activas" },
  { id: "pending",        label: "Pendiente" },
  { id: "in_progress",    label: "En proceso" },
  { id: "waiting_client", label: "Esperando" },
  { id: "scheduled",      label: "Programadas" },
  { id: "postponed",      label: "Postergadas" },
  { id: "delegated",      label: "Delegadas" },
  { id: "completed",      label: "Completadas" },
  { id: "cancelled",      label: "Canceladas" },
];

// ─── Modal nueva tarea (inline, sin librería extra) ───────────────────────────

interface NewTaskForm {
  title: string; description: string; priority: string;
  type: string; dueAt: string; assignee: string;
}
const EMPTY_FORM: NewTaskForm = {
  title: "", description: "", priority: "medium",
  type: "other", dueAt: "", assignee: "",
};

function NewTaskModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const [form, setForm] = useState<NewTaskForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const set = (k: keyof NewTaskForm) => (v: string) => setForm(f => ({ ...f, [k]: v }));

  const handleCreate = async () => {
    if (!form.title.trim()) return;
    setSaving(true);
    try {
      await apiFetch("/tasks", {
        method: "POST",
        body: JSON.stringify({
          title: form.title,
          description: form.description || null,
          priority: form.priority,
          type: form.type,
          dueAt: form.dueAt || null,
          assignee: form.assignee || null,
        }),
      });
      setForm(EMPTY_FORM);
      onCreated();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div className="bg-card border border-border rounded-xl shadow-xl w-full max-w-md mx-4 overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between">
          <h2 className="text-base font-bold">Nueva tarea</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-3">
          <div>
            <label className="text-xs font-medium text-muted-foreground">Título *</label>
            <input
              autoFocus
              value={form.title}
              onChange={e => set("title")(e.target.value)}
              onKeyDown={e => e.key === "Enter" && handleCreate()}
              placeholder="¿Qué hay que hacer?"
              className="mt-1 w-full px-3 py-2 text-sm bg-muted border border-border rounded-lg outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/20"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-muted-foreground">Prioridad</label>
              <select value={form.priority} onChange={e => set("priority")(e.target.value)} className="mt-1 w-full px-3 py-2 text-sm bg-muted border border-border rounded-lg outline-none">
                {Object.entries(PRIORITY_CONFIG).map(([v, c]) => <option key={v} value={v}>{c.emoji} {c.label}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Tipo</label>
              <select value={form.type} onChange={e => set("type")(e.target.value)} className="mt-1 w-full px-3 py-2 text-sm bg-muted border border-border rounded-lg outline-none">
                {Object.entries(TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-muted-foreground">Vence</label>
              <input type="datetime-local" value={form.dueAt} onChange={e => set("dueAt")(e.target.value)} className="mt-1 w-full px-3 py-2 text-xs bg-muted border border-border rounded-lg outline-none" />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Responsable</label>
              <input value={form.assignee} onChange={e => set("assignee")(e.target.value)} placeholder="Nombre" className="mt-1 w-full px-3 py-2 text-sm bg-muted border border-border rounded-lg outline-none" />
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-muted-foreground">Descripción</label>
            <textarea value={form.description} onChange={e => set("description")(e.target.value)} rows={2} placeholder="Detalles opcionales…" className="mt-1 w-full px-3 py-2 text-sm bg-muted border border-border rounded-lg outline-none resize-none" />
          </div>
        </div>

        <div className="px-5 py-3 border-t border-border flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose}>Cancelar</Button>
          <Button size="sm" onClick={handleCreate} disabled={saving || !form.title.trim()}>
            {saving ? "Creando…" : "Crear tarea"}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ─── Tasks page ───────────────────────────────────────────────────────────────

export default function Tasks() {
  const qc = useQueryClient();
  const [search, setSearch]           = useState("");
  const [statusTab, setStatusTab]     = useState("active");
  const [priorityFilter, setPriority] = useState("all");
  const [typeFilter, setType]         = useState("all");
  const [showFilters, setShowFilters] = useState(false);
  const [showNew, setShowNew]         = useState(false);

  const { data: tasks = [], isLoading } = useQuery<FullTask[]>({
    queryKey: TASKS_QUERY_KEY,
    queryFn: () => apiFetch("/tasks"),
    refetchOnWindowFocus: true,
  });

  const invalidate = () => qc.invalidateQueries({ queryKey: TASKS_QUERY_KEY });

  // ── Counts for tab badges ─────────────────────────────────────────────────
  const counts = useMemo(() => {
    const active = tasks.filter(t => t.status !== "completed" && t.status !== "cancelled").length;
    const byStatus: Record<string, number> = {};
    for (const t of tasks) byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
    return { active, byStatus };
  }, [tasks]);

  // ── Filtered list ─────────────────────────────────────────────────────────
  const filtered = useMemo(() => {
    let list = [...tasks];

    // Status tab
    if (statusTab === "active") {
      list = list.filter(t => t.status !== "completed" && t.status !== "cancelled");
    } else {
      list = list.filter(t => t.status === statusTab);
    }

    // Priority
    if (priorityFilter !== "all") list = list.filter(t => t.priority === priorityFilter);

    // Type
    if (typeFilter !== "all") list = list.filter(t => t.type === typeFilter);

    // Search
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(t =>
        t.title.toLowerCase().includes(q) ||
        (t.clientName?.toLowerCase().includes(q)) ||
        (t.description?.toLowerCase().includes(q)) ||
        (t.assignee?.toLowerCase().includes(q)) ||
        (STATUS_CONFIG[t.status]?.label.toLowerCase().includes(q)) ||
        (PRIORITY_CONFIG[t.priority]?.label.toLowerCase().includes(q)) ||
        (TYPE_LABELS[t.type]?.toLowerCase().includes(q))
      );
    }

    // Pinned first, then by creation date desc
    return list.sort((a, b) => {
      if (a.isPinned && !b.isPinned) return -1;
      if (!a.isPinned && b.isPinned) return 1;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [tasks, statusTab, priorityFilter, typeFilter, search]);

  const hasFilters = priorityFilter !== "all" || typeFilter !== "all";

  return (
    <div className="space-y-5 max-w-4xl">

      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">Tareas</h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            {counts.active} activas · {counts.byStatus["completed"] ?? 0} completadas
          </p>
        </div>
        <Button onClick={() => setShowNew(true)} size="sm" className="flex items-center gap-1.5">
          <Plus className="w-4 h-4" /> Nueva tarea
        </Button>
      </div>

      {/* Search + filters row */}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Buscar por título, cliente, tipo, prioridad, estado…"
            className="w-full pl-9 pr-9 py-2.5 text-sm bg-muted border border-border rounded-xl outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/20 transition-all"
          />
          {search && (
            <button onClick={() => setSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <button
          onClick={() => setShowFilters(v => !v)}
          className={`flex items-center gap-1.5 px-3 py-2.5 rounded-xl border text-sm transition-colors ${
            showFilters || hasFilters
              ? "bg-primary text-primary-foreground border-primary"
              : "bg-muted border-border text-muted-foreground hover:border-primary/40"
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          Filtros
          {hasFilters && <span className="w-1.5 h-1.5 rounded-full bg-accent" />}
        </button>
      </div>

      {/* Extra filters panel */}
      {showFilters && (
        <div className="flex flex-wrap gap-3 p-3 bg-muted/50 rounded-xl border border-border">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">Prioridad:</span>
            <div className="flex gap-1">
              {[{ id: "all", label: "Todas" }, ...Object.entries(PRIORITY_CONFIG).map(([v, c]) => ({ id: v, label: c.emoji + " " + c.label }))].map(o => (
                <button
                  key={o.id}
                  onClick={() => setPriority(o.id)}
                  className={`text-xs px-2 py-1 rounded-lg border transition-colors ${priorityFilter === o.id ? "bg-primary text-primary-foreground border-primary" : "bg-card border-border hover:border-primary/40 text-muted-foreground"}`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">Tipo:</span>
            <select
              value={typeFilter}
              onChange={e => setType(e.target.value)}
              className="text-xs px-2 py-1 rounded-lg border border-border bg-card text-muted-foreground outline-none"
            >
              <option value="all">Todos</option>
              {Object.entries(TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>

          {hasFilters && (
            <button
              onClick={() => { setPriority("all"); setType("all"); }}
              className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 ml-auto"
            >
              <X className="w-3 h-3" /> Limpiar
            </button>
          )}
        </div>
      )}

      {/* Status tab bar */}
      <div className="flex gap-1 flex-wrap">
        {STATUS_TABS.map(tab => {
          const count = tab.id === "active" ? counts.active : (counts.byStatus[tab.id] ?? 0);
          return (
            <button
              key={tab.id}
              onClick={() => setStatusTab(tab.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                statusTab === tab.id
                  ? "bg-foreground text-background border-foreground"
                  : "bg-muted border-border text-muted-foreground hover:border-foreground/30 hover:text-foreground"
              }`}
            >
              {tab.label}
              {count > 0 && (
                <span className={`text-[10px] min-w-[16px] h-4 px-1 rounded-full flex items-center justify-center ${
                  statusTab === tab.id ? "bg-background/20 text-background" : "bg-muted-foreground/20 text-muted-foreground"
                }`}>
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Result count */}
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span>{filtered.length} {filtered.length === 1 ? "tarea" : "tareas"}</span>
        {(search || hasFilters) && (
          <button
            onClick={() => { setSearch(""); setPriority("all"); setType("all"); }}
            className="flex items-center gap-0.5 hover:text-foreground"
          >
            <X className="w-3 h-3" /> Limpiar todo
          </button>
        )}
      </div>

      {/* Task list */}
      <div className="space-y-2.5">
        {isLoading && (
          <div className="py-16 text-center text-muted-foreground text-sm">Cargando tareas…</div>
        )}

        {!isLoading && filtered.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <CheckCheck className="w-10 h-10 text-muted-foreground/20 mb-3" />
            <p className="text-sm font-medium text-muted-foreground">
              {search ? "No encontramos tareas con ese criterio" : "No hay tareas en esta vista"}
            </p>
            {search && (
              <button onClick={() => setSearch("")} className="mt-2 text-xs text-primary hover:underline">
                Limpiar búsqueda
              </button>
            )}
          </div>
        )}

        {filtered.map(task => (
          <TaskCard key={task.id} task={task} variant="page" onUpdated={invalidate} />
        ))}
      </div>

      {/* Modal nueva tarea */}
      <NewTaskModal open={showNew} onClose={() => setShowNew(false)} onCreated={invalidate} />
    </div>
  );
}
