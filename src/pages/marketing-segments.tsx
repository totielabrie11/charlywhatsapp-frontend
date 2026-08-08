import { useEffect, useState, useCallback, useRef } from "react";
import { Link } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Users, Plus, Pencil, Trash2, ChevronLeft, Loader2, Copy,
  Filter, Search, X, RefreshCw, Eye, ChevronDown, ChevronUp,
  Activity, Zap, BarChart3, MapPin, Tag, Clock, Building2,
  UserPlus, RotateCcw,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
// Types (mirrored from lib/db/src/schema/segments.ts — kept local so the frontend doesn't depend on the backend package)
type FilterOperator =
  | "eq" | "neq" | "gt_days" | "lt_days" | "gte" | "lte"
  | "in" | "not_in" | "contains" | "is_true" | "is_false";

type FilterRule = {
  id: string;
  field: string;
  operator: FilterOperator;
  value: string | string[] | number | null;
};

interface ClientBasic {
  id: number;
  name: string;
  phone: string | null;
  company?: string | null;
  email?: string | null;
  activityIndex?: string;
  commercialScore?: number;
}

import { apiFetch } from "@/lib/api";
// ─── Filter field definitions ─────────────────────────────────────────────────

type FieldType = "select" | "text" | "days" | "boolean" | "number_range";

interface FieldDef {
  field: string;
  label: string;
  type: FieldType;
  group: string;
  options?: { value: string; label: string }[];
  operatorOptions?: { value: FilterOperator; label: string }[];
}

const FILTER_FIELDS: FieldDef[] = [
  // Actividad
  { group: "Actividad", field: "activityIndex", label: "Índice de actividad", type: "select",
    options: [
      { value: "very_active", label: "Muy activo (<7 días)" },
      { value: "active", label: "Activo (<30 días)" },
      { value: "inactive", label: "Inactivo (<90 días)" },
      { value: "lost", label: "Perdido (>90 días)" },
    ],
    operatorOptions: [{ value: "eq", label: "es" }, { value: "neq", label: "no es" }],
  },
  { group: "Actividad", field: "lastConversationDays", label: "Última conversación", type: "days" },
  { group: "Actividad", field: "lastTaskDays", label: "Última tarea", type: "days" },
  { group: "Actividad", field: "lastOpportunityDays", label: "Última oportunidad", type: "days" },

  // Estado CRM
  { group: "Estado CRM", field: "hasConversations", label: "Tiene conversaciones", type: "boolean" },
  { group: "Estado CRM", field: "hasTasks", label: "Tiene tareas abiertas", type: "boolean" },
  { group: "Estado CRM", field: "hasOpportunities", label: "Tiene oportunidades", type: "boolean" },

  // Comercial
  { group: "Comercial", field: "priority", label: "Prioridad", type: "select",
    options: [
      { value: "alta", label: "Alta" }, { value: "media", label: "Media" }, { value: "baja", label: "Baja" },
      { value: "A", label: "A" }, { value: "B", label: "B" }, { value: "C", label: "C" },
    ],
    operatorOptions: [{ value: "eq", label: "es" }, { value: "neq", label: "no es" }],
  },
  { group: "Comercial", field: "stage", label: "Etapa CRM", type: "text" },
  { group: "Comercial", field: "interest", label: "Interés detectado", type: "text" },
  { group: "Comercial", field: "commercialScore", label: "Score comercial", type: "number_range" },
  { group: "Comercial", field: "tags", label: "Etiqueta IA", type: "text" },
  { group: "Comercial", field: "lastCommercialAction", label: "Última acción", type: "select",
    options: [
      { value: "quote", label: "Cotización" }, { value: "complaint", label: "Reclamo" },
      { value: "technical", label: "Consulta técnica" }, { value: "purchase", label: "Compra" },
      { value: "inquiry", label: "Consulta" }, { value: "follow_up", label: "Seguimiento" },
      { value: "negotiation", label: "Negociación" },
    ],
    operatorOptions: [{ value: "eq", label: "es" }],
  },

  // Geografía
  { group: "Geografía", field: "province", label: "Provincia", type: "text" },
  { group: "Geografía", field: "city", label: "Ciudad", type: "text" },
  { group: "Geografía", field: "country", label: "País", type: "text" },
];

const FIELD_MAP = Object.fromEntries(FILTER_FIELDS.map((f) => [f.field, f]));
const FIELD_GROUPS = [...new Set(FILTER_FIELDS.map((f) => f.group))];

const DAYS_PRESETS = [
  { label: "7 d", value: 7 }, { label: "15 d", value: 15 }, { label: "30 d", value: 30 },
  { label: "60 d", value: 60 }, { label: "90 d", value: 90 }, { label: "180 d", value: 180 },
  { label: "365 d", value: 365 },
];

function defaultOperatorFor(type: FieldType): FilterOperator {
  if (type === "days") return "lt_days";
  if (type === "boolean") return "is_true";
  if (type === "number_range") return "gte";
  return "eq";
}

function defaultValueFor(type: FieldType): string | number | null {
  if (type === "days") return 30;
  if (type === "number_range") return 50;
  return null;
}

function newFilter(field: string): FilterRule {
  const def = FIELD_MAP[field];
  const type = def?.type ?? "text";
  return {
    id: Math.random().toString(36).slice(2),
    field,
    operator: defaultOperatorFor(type),
    value: defaultValueFor(type),
  };
}

// ─── Filter row component ─────────────────────────────────────────────────────

function FilterRow({ filter, onChange, onRemove }: {
  filter: FilterRule;
  onChange: (f: FilterRule) => void;
  onRemove: () => void;
}) {
  const def = FIELD_MAP[filter.field];
  const type = def?.type ?? "text";

  const operatorOptions: { value: FilterOperator; label: string }[] = def?.operatorOptions ?? (
    type === "days"
      ? [{ value: "lt_days", label: "en los últimos" }, { value: "gt_days", label: "hace más de" }]
      : type === "boolean"
      ? [{ value: "is_true", label: "Sí" }, { value: "is_false", label: "No" }]
      : type === "number_range"
      ? [{ value: "gte", label: "≥" }, { value: "lte", label: "≤" }]
      : [{ value: "eq", label: "es" }, { value: "neq", label: "no es" }, { value: "contains", label: "contiene" }]
  );

  return (
    <div className="flex items-start gap-2 p-3 bg-muted/40 rounded-lg border border-border">
      {/* Field selector */}
      <div className="flex-shrink-0 w-44">
        <Select value={filter.field} onValueChange={(v) => onChange(newFilter(v))}>
          <SelectTrigger className="h-8 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {FIELD_GROUPS.map((g) => (
              <div key={g}>
                <div className="px-2 py-1 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{g}</div>
                {FILTER_FIELDS.filter((f) => f.group === g).map((f) => (
                  <SelectItem key={f.field} value={f.field} className="text-xs">{f.label}</SelectItem>
                ))}
              </div>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Operator */}
      {type !== "boolean" && (
        <div className="flex-shrink-0 w-28">
          <Select
            value={filter.operator}
            onValueChange={(v) => onChange({ ...filter, operator: v as FilterOperator })}
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {operatorOptions.map((o) => (
                <SelectItem key={o.value} value={o.value} className="text-xs">{o.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Value */}
      <div className="flex-1">
        {type === "boolean" && (
          <Select
            value={filter.operator}
            onValueChange={(v) => onChange({ ...filter, operator: v as FilterOperator })}
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="is_true" className="text-xs">Sí</SelectItem>
              <SelectItem value="is_false" className="text-xs">No</SelectItem>
            </SelectContent>
          </Select>
        )}

        {type === "select" && (
          <Select
            value={String(filter.value ?? "")}
            onValueChange={(v) => onChange({ ...filter, value: v })}
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue placeholder="Seleccionar…" />
            </SelectTrigger>
            <SelectContent>
              {def?.options?.map((o) => (
                <SelectItem key={o.value} value={o.value} className="text-xs">{o.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {type === "text" && (
          <Input
            className="h-8 text-xs"
            placeholder="Valor…"
            value={String(filter.value ?? "")}
            onChange={(e) => onChange({ ...filter, value: e.target.value })}
          />
        )}

        {type === "days" && (
          <div className="space-y-1.5">
            <div className="flex flex-wrap gap-1">
              {DAYS_PRESETS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => onChange({ ...filter, value: p.value })}
                  className={`px-2 py-0.5 text-xs rounded border transition-colors ${
                    filter.value === p.value
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background border-border hover:border-primary/50"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <Input
              type="number"
              className="h-7 text-xs w-24"
              placeholder="días"
              value={String(filter.value ?? "")}
              onChange={(e) => onChange({ ...filter, value: Number(e.target.value) })}
            />
          </div>
        )}

        {type === "number_range" && (
          <Input
            type="number"
            className="h-8 text-xs w-24"
            placeholder="0–100"
            min={0}
            max={100}
            value={String(filter.value ?? "")}
            onChange={(e) => onChange({ ...filter, value: Number(e.target.value) })}
          />
        )}
      </div>

      <button type="button" onClick={onRemove} className="flex-shrink-0 p-1.5 text-muted-foreground hover:text-destructive transition-colors mt-0.5">
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

// ─── Preview panel ────────────────────────────────────────────────────────────

interface PreviewResult {
  total: number; withoutPhone: number; duplicates: number; valid: number;
  clients?: ClientBasic[];
}

function PreviewPanel({
  filters,
  manualAdded,
  manualRemoved,
  onRemoveClient,
  onAddClient,
  onResetManual,
}: {
  filters: FilterRule[];
  manualAdded: ClientBasic[];
  manualRemoved: Set<number>;
  onRemoveClient: (id: number) => void;
  onAddClient: (client: ClientBasic) => void;
  onResetManual: () => void;
}) {
  const [result, setResult] = useState<PreviewResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [showClients, setShowClients] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Client search state (for manual additions)
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<ClientBasic[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const r = await apiFetch("/marketing/segments/preview", {
        method: "POST",
        body: JSON.stringify({ filters }),
      });
      setResult(r);
    } catch { /* silent */ }
    finally { setLoading(false); }
  }, [filters]);

  useEffect(() => {
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(refresh, 500);
    return () => clearTimeout(timerRef.current);
  }, [refresh]);

  // Debounced client search for manual additions
  const doSearch = useCallback(async (q: string) => {
    if (!q.trim()) { setSearchResults([]); return; }
    setSearchLoading(true);
    try {
      const rows: ClientBasic[] = await apiFetch(`/clients?search=${encodeURIComponent(q)}`);
      setSearchResults(rows.slice(0, 10));
    } catch { setSearchResults([]); }
    finally { setSearchLoading(false); }
  }, []);

  useEffect(() => {
    clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => doSearch(search), 300);
    return () => clearTimeout(searchTimerRef.current);
  }, [search, doSearch]);

  // Compute effective client list from filter results + manual overrides
  const autoClients   = (result?.clients ?? []).filter(c => !manualRemoved.has(c.id));
  const manualIds     = new Set(manualAdded.map(c => c.id));
  const autoFiltered  = autoClients.filter(c => !manualIds.has(c.id)); // no duplicates with manual
  const effectiveList = [...autoFiltered, ...manualAdded];
  const effectiveIds  = new Set(effectiveList.map(c => c.id));

  const autoCount     = autoFiltered.length;
  const manualCount   = manualAdded.length;
  const totalCount    = effectiveList.length;
  const hasManual     = manualAdded.length > 0 || manualRemoved.size > 0;

  const ACTIVITY_LABELS: Record<string, string> = {
    very_active: "Muy activo", active: "Activo", inactive: "Inactivo", lost: "Perdido",
  };
  const ACTIVITY_COLORS: Record<string, string> = {
    very_active: "bg-emerald-100 text-emerald-700", active: "bg-blue-100 text-blue-700",
    inactive: "bg-amber-100 text-amber-700", lost: "bg-red-100 text-red-600",
  };

  return (
    <div className="space-y-3">
      {/* Header row */}
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold text-foreground">Previsualización en tiempo real</span>
        <div className="flex items-center gap-2">
          {hasManual && (
            <button
              type="button"
              onClick={onResetManual}
              title="Descarta los cambios manuales y vuelve a la selección original de los filtros"
              className="flex items-center gap-1 text-xs text-amber-600 hover:text-amber-700 transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              Restablecer segmento
            </button>
          )}
          {loading && <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />}
        </div>
      </div>

      {result ? (
        <>
          {/* Filter stats grid */}
          <div className="grid grid-cols-2 gap-2">
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-center">
              <p className="text-xl font-bold text-blue-700">{result.total}</p>
              <p className="text-xs text-blue-600 mt-0.5">Encontrados</p>
            </div>
            <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-center">
              <p className="text-xl font-bold text-emerald-700">{result.valid}</p>
              <p className="text-xs text-emerald-600 mt-0.5">Válidos</p>
            </div>
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-center">
              <p className="text-xl font-bold text-amber-700">{result.withoutPhone}</p>
              <p className="text-xs text-amber-600 mt-0.5">Sin teléfono</p>
            </div>
            <div className="bg-rose-50 border border-rose-200 rounded-lg p-3 text-center">
              <p className="text-xl font-bold text-rose-700">{result.duplicates}</p>
              <p className="text-xs text-rose-600 mt-0.5">Duplicados</p>
            </div>
          </div>

          {/* Composition bar — always visible when there are manual changes */}
          {hasManual && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs bg-muted/60 rounded-lg px-3 py-2">
              <span className="text-muted-foreground">Destinatarios finales:</span>
              <span className="font-semibold text-foreground tabular-nums">{totalCount}</span>
              <span className="text-muted-foreground">·</span>
              <span className="flex items-center gap-1">
                <span className="px-1 py-0.5 rounded text-[9px] font-semibold bg-blue-50 text-blue-500">Auto</span>
                <span className="font-medium tabular-nums">{autoCount}</span>
              </span>
              {manualCount > 0 && (
                <>
                  <span className="text-muted-foreground">·</span>
                  <span className="flex items-center gap-1">
                    <span className="px-1 py-0.5 rounded text-[9px] font-semibold bg-violet-100 text-violet-700">Manual</span>
                    <span className="font-medium text-violet-700 tabular-nums">+{manualCount}</span>
                  </span>
                </>
              )}
              {manualRemoved.size > 0 && (
                <>
                  <span className="text-muted-foreground">·</span>
                  <span className="text-rose-500 font-medium tabular-nums">−{manualRemoved.size} quitado{manualRemoved.size !== 1 ? "s" : ""}</span>
                </>
              )}
            </div>
          )}

          {/* Toggle client list */}
          {effectiveList.length > 0 && (
            <button
              type="button"
              onClick={() => setShowClients((v) => !v)}
              className="w-full flex items-center justify-between text-xs text-muted-foreground hover:text-foreground transition-colors py-1"
            >
              <span>Ver clientes ({effectiveList.length})</span>
              {showClients ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          )}

          {showClients && (
            <div className="space-y-2">
              {/* Client list with remove buttons */}
              <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                {effectiveList.map((c) => {
                  const isManual = manualIds.has(c.id);
                  return (
                    <div key={c.id} className="group flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-muted/50 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {/* Origin badge */}
                        {isManual ? (
                          <span className="shrink-0 px-1 py-0.5 rounded text-[9px] font-semibold bg-violet-100 text-violet-700">Manual</span>
                        ) : (
                          <span className="shrink-0 px-1 py-0.5 rounded text-[9px] font-semibold bg-blue-50 text-blue-500">Auto</span>
                        )}
                        <span className="font-medium truncate">{c.name}</span>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        {c.activityIndex && (
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${ACTIVITY_COLORS[c.activityIndex] ?? ""}`}>
                            {ACTIVITY_LABELS[c.activityIndex] ?? c.activityIndex}
                          </span>
                        )}
                        {c.commercialScore !== undefined && (
                          <span className="text-muted-foreground">{c.commercialScore}pts</span>
                        )}
                        {/* Remove from segment (doesn't delete from DB) */}
                        <button
                          type="button"
                          onClick={() => onRemoveClient(c.id)}
                          title="Quitar del segmento (no elimina el cliente)"
                          className="p-0.5 text-muted-foreground hover:text-destructive transition-colors opacity-0 group-hover:opacity-100 focus:opacity-100"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Manual client search */}
              <div className="relative">
                <div className="flex items-center gap-1.5 border border-dashed border-border rounded-md px-2 py-1.5 text-xs focus-within:border-primary/60 transition-colors">
                  <UserPlus className="w-3 h-3 flex-shrink-0 text-muted-foreground" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => { setSearch(e.target.value); setShowDropdown(true); }}
                    onFocus={() => setShowDropdown(true)}
                    onBlur={() => setTimeout(() => setShowDropdown(false), 160)}
                    placeholder="Agregar cliente por nombre, empresa o teléfono…"
                    className="flex-1 bg-transparent outline-none placeholder:text-muted-foreground text-foreground min-w-0"
                  />
                  {searchLoading && <Loader2 className="w-3 h-3 animate-spin flex-shrink-0 text-muted-foreground" />}
                  {search && !searchLoading && (
                    <button type="button" onClick={() => { setSearch(""); setShowDropdown(false); setSearchResults([]); }}>
                      <X className="w-3 h-3 text-muted-foreground hover:text-foreground" />
                    </button>
                  )}
                </div>

                {/* Search dropdown */}
                {showDropdown && searchResults.length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-1 z-20 bg-background border border-border rounded-md shadow-lg max-h-40 overflow-y-auto">
                    {searchResults.map((c) => {
                      const alreadyIn = effectiveIds.has(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          disabled={alreadyIn}
                          onMouseDown={(e) => e.preventDefault()} // keep focus in input while clicking
                          onClick={() => {
                            if (alreadyIn) return;
                            onAddClient(c);
                            setSearch("");
                            setShowDropdown(false);
                            setSearchResults([]);
                          }}
                          className={`w-full flex items-center gap-2 px-3 py-2 text-xs text-left transition-colors ${
                            alreadyIn ? "opacity-40 cursor-not-allowed" : "hover:bg-muted cursor-pointer"
                          }`}
                        >
                          <span className="font-medium flex-1 truncate">{c.name}</span>
                          {(c as any).company && <span className="text-muted-foreground truncate max-w-[80px]">{(c as any).company}</span>}
                          {c.phone && <span className="text-muted-foreground font-mono text-[10px]">{c.phone}</span>}
                          {alreadyIn && <span className="text-[10px] text-muted-foreground shrink-0">Ya incluido</span>}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="text-center py-4 text-muted-foreground text-xs">
          {loading ? "Calculando…" : "Agregá filtros para ver resultados"}
        </div>
      )}
    </div>
  );
}

// ─── Segment dialog ───────────────────────────────────────────────────────────

interface Segment {
  id: number; name: string; description: string | null;
  filters: FilterRule[];
  pinnedClients: Array<{ id: number; name: string; phone: string | null }>;
  excludedClientIds: number[];
  createdAt: string; updatedAt: string;
}

function SegmentDialog({
  open, onClose, onSaved, existing,
}: { open: boolean; onClose: () => void; onSaved: () => void; existing: Segment | null }) {
  const [name, setName] = useState(existing?.name ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [filters, setFilters] = useState<FilterRule[]>(existing?.filters ?? []);
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();

  // Manual segment overrides — persisted to DB via pinnedClients / excludedClientIds
  const [manualAdded,   setManualAdded]   = useState<ClientBasic[]>([]);
  const [manualRemoved, setManualRemoved] = useState<Set<number>>(new Set());

  // Reset form (including manual state) when dialog opens
  useEffect(() => {
    if (open) {
      setName(existing?.name ?? "");
      setDescription(existing?.description ?? "");
      setFilters(existing?.filters ?? []);
      // Restore saved manual overrides from existing segment
      setManualAdded(existing?.pinnedClients ?? []);
      setManualRemoved(new Set(existing?.excludedClientIds ?? []));
    }
  }, [open, existing]);

  const addFilter = () => {
    setFilters((prev) => [...prev, newFilter("activityIndex")]);
  };

  const updateFilter = (idx: number, f: FilterRule) =>
    setFilters((prev) => prev.map((old, i) => (i === idx ? f : old)));

  const removeFilter = (idx: number) =>
    setFilters((prev) => prev.filter((_, i) => i !== idx));

  const handleSave = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      const payload = {
        name,
        description,
        filters,
        pinnedClients: manualAdded.map((c) => ({ id: c.id, name: c.name, phone: c.phone ?? null })),
        excludedClientIds: [...manualRemoved],
      };
      if (existing) {
        await apiFetch(`/marketing/segments/${existing.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch("/marketing/segments", {
          method: "POST",
          body: JSON.stringify(payload),
        });
      }
      onSaved();
      onClose();
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-primary" />
            {existing ? "Editar segmento" : "Nuevo segmento"}
          </DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-6">
          {/* Left: builder */}
          <div className="space-y-4">
            <div className="space-y-2">
              <Label className="text-xs font-semibold">Nombre del segmento</Label>
              <Input
                placeholder="Ej: Clientes Motores IE3"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-9"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-xs font-semibold">Descripción (opcional)</Label>
              <Textarea
                placeholder="Qué tipo de clientes incluye este segmento…"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
                className="text-sm resize-none"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">Filtros <span className="text-muted-foreground font-normal">(todos combinados con AND)</span></Label>
                <Button type="button" size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={addFilter}>
                  <Plus className="w-3 h-3" /> Agregar filtro
                </Button>
              </div>

              {filters.length === 0 ? (
                <div className="border border-dashed border-border rounded-lg p-6 text-center text-muted-foreground text-xs">
                  Sin filtros — el segmento incluiría a todos tus clientes.
                  <br />Hacé clic en "Agregar filtro" para comenzar.
                </div>
              ) : (
                <div className="space-y-2">
                  {filters.map((f, i) => (
                    <div key={f.id}>
                      {i > 0 && (
                        <div className="flex items-center gap-2 px-2 py-0.5">
                          <div className="h-px flex-1 bg-border" />
                          <span className="text-[10px] font-semibold text-muted-foreground bg-muted px-1.5 py-0.5 rounded">Y</span>
                          <div className="h-px flex-1 bg-border" />
                        </div>
                      )}
                      <FilterRow
                        filter={f}
                        onChange={(updated) => updateFilter(i, updated)}
                        onRemove={() => removeFilter(i)}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right: preview */}
          <div className="border border-border rounded-lg p-4 bg-muted/20">
            <PreviewPanel
              filters={filters}
              manualAdded={manualAdded}
              manualRemoved={manualRemoved}
              onRemoveClient={(id) => {
                // If it was manually added, un-add it; otherwise mark as removed from auto list
                if (manualAdded.some((c) => c.id === id)) {
                  setManualAdded((prev) => prev.filter((c) => c.id !== id));
                } else {
                  setManualRemoved((prev) => new Set([...prev, id]));
                }
              }}
              onAddClient={(client) => {
                // If it was previously removed, un-remove it instead of re-adding
                if (manualRemoved.has(client.id)) {
                  setManualRemoved((prev) => {
                    const next = new Set(prev);
                    next.delete(client.id);
                    return next;
                  });
                } else {
                  setManualAdded((prev) =>
                    prev.some((c) => c.id === client.id) ? prev : [...prev, client]
                  );
                }
              }}
              onResetManual={() => {
                setManualAdded([]);
                setManualRemoved(new Set());
              }}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={handleSave} disabled={saving || !name.trim()}>
            {saving && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
            {existing ? "Guardar cambios" : "Crear segmento"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

const GROUP_ICONS: Record<string, any> = {
  Actividad: Activity, "Estado CRM": BarChart3, Comercial: Zap, Geografía: MapPin,
};

export default function MarketingSegments() {
  const [segments, setSegments] = useState<Segment[]>([]);
  const [loading, setLoading] = useState(true);
  const [showDialog, setShowDialog] = useState(false);
  const [editing, setEditing] = useState<Segment | null>(null);
  const [computing, setComputing] = useState(false);
  const [previews, setPreviews] = useState<Record<number, PreviewResult>>({});
  const { toast } = useToast();

  const load = () =>
    apiFetch("/marketing/segments")
      .then((s) => setSegments(s))
      .finally(() => setLoading(false));

  useEffect(() => { load(); }, []);

  const openNew = () => { setEditing(null); setShowDialog(true); };
  const openEdit = (s: Segment) => { setEditing(s); setShowDialog(true); };

  const handleDuplicate = async (s: Segment) => {
    try {
      await apiFetch(`/marketing/segments/${s.id}/duplicate`, { method: "POST" });
      load();
      toast({ title: "Segmento duplicado" });
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    }
  };

  const handleDelete = async (s: Segment) => {
    if (!confirm(`¿Eliminar "${s.name}"?`)) return;
    try {
      await apiFetch(`/marketing/segments/${s.id}`, { method: "DELETE" });
      setSegments((prev) => prev.filter((x) => x.id !== s.id));
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    }
  };

  const handleComputeProfiles = async () => {
    setComputing(true);
    try {
      const r = await apiFetch("/clients/compute-profiles", { method: "POST" });
      toast({ title: "Perfiles actualizados", description: `${r.computed} clientes procesados` });
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally { setComputing(false); }
  };

  const loadPreview = async (s: Segment) => {
    try {
      const r = await apiFetch(`/marketing/segments/${s.id}/preview`);
      setPreviews((prev) => ({ ...prev, [s.id]: r }));
    } catch { /* silent */ }
  };

  // Re-run whenever the segments array reference changes (i.e. after any load/save),
  // not just when the count changes — so overrides updates are reflected immediately.
  useEffect(() => {
    segments.forEach((s) => loadPreview(s));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segments]);

  // Filter field label summary for a segment
  const filterSummary = (filters: FilterRule[]): string => {
    if (filters.length === 0) return "Sin filtros";
    return filters.slice(0, 3).map((f) => FIELD_MAP[f.field]?.label ?? f.field).join(", ")
      + (filters.length > 3 ? ` +${filters.length - 3} más` : "");
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link href="/marketing">
            <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground h-8">
              <ChevronLeft className="w-4 h-4" /> Marketing
            </Button>
          </Link>
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
              <Filter className="w-6 h-6 text-primary" />
              Segmentos
            </h1>
            <p className="text-sm text-muted-foreground">Construí listas de clientes con filtros visuales</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 h-8 text-xs"
            onClick={handleComputeProfiles}
            disabled={computing}
            title="Actualiza el índice de actividad, intereses y score de todos los clientes"
          >
            {computing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Actualizar perfiles
          </Button>
          <Button size="sm" className="gap-1.5 h-8" onClick={openNew}>
            <Plus className="w-3.5 h-3.5" /> Nuevo segmento
          </Button>
        </div>
      </div>

      {/* Info callout */}
      <div className="flex items-start gap-3 p-3 bg-blue-50 border border-blue-200 rounded-lg text-sm text-blue-700">
        <Zap className="w-4 h-4 flex-shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold">Motor de Intereses activo.</span>{" "}
          Hacé clic en "Actualizar perfiles" para que el sistema analice las conversaciones y detecte automáticamente intereses, nivel de actividad y score comercial de cada cliente.
        </div>
      </div>

      {/* Segments grid */}
      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        </div>
      ) : segments.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center gap-4">
          <div className="w-14 h-14 rounded-full bg-muted flex items-center justify-center">
            <Filter className="w-7 h-7 text-muted-foreground" />
          </div>
          <div>
            <p className="font-semibold text-foreground">No hay segmentos todavía</p>
            <p className="text-sm text-muted-foreground mt-1">Creá tu primer segmento para filtrar clientes automáticamente</p>
          </div>
          <Button className="gap-2" onClick={openNew}>
            <Plus className="w-4 h-4" /> Crear primer segmento
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {segments.map((s) => {
            const preview = previews[s.id];
            return (
              <Card key={s.id} className="border-border hover:shadow-md transition-shadow">
                <CardContent className="p-5 space-y-4">
                  {/* Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <h3 className="font-semibold text-foreground truncate">{s.name}</h3>
                      {s.description && (
                        <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{s.description}</p>
                      )}
                    </div>
                    <div className="flex gap-1 flex-shrink-0">
                      <button
                        onClick={() => openEdit(s)}
                        className="p-1.5 text-muted-foreground hover:text-foreground transition-colors"
                        title="Editar"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleDuplicate(s)}
                        className="p-1.5 text-muted-foreground hover:text-foreground transition-colors"
                        title="Duplicar"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleDelete(s)}
                        className="p-1.5 text-muted-foreground hover:text-destructive transition-colors"
                        title="Eliminar"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Filter summary */}
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Filter className="w-3 h-3" />
                    <span className="truncate">{filterSummary(s.filters)}</span>
                    <div className="ml-auto flex items-center gap-1 flex-shrink-0">
                      {(s.pinnedClients?.length > 0 || s.excludedClientIds?.length > 0) && (
                        <Badge className="text-[10px] px-1.5 bg-amber-100 text-amber-700 border-amber-300 hover:bg-amber-100">
                          Editado
                        </Badge>
                      )}
                      <Badge variant="secondary" className="text-[10px]">
                        {s.filters.length} filtro{s.filters.length !== 1 ? "s" : ""}
                      </Badge>
                    </div>
                  </div>

                  {/* Preview stats */}
                  {preview ? (
                    <>
                      <div className="grid grid-cols-3 gap-2">
                        <div className="text-center bg-blue-50 rounded-md p-2">
                          <p className="text-base font-bold text-blue-700">{preview.total}</p>
                          <p className="text-[10px] text-blue-600">Total</p>
                        </div>
                        <div className="text-center bg-emerald-50 rounded-md p-2">
                          <p className="text-base font-bold text-emerald-700">{preview.valid}</p>
                          <p className="text-[10px] text-emerald-600">Válidos</p>
                        </div>
                        <div className="text-center bg-amber-50 rounded-md p-2">
                          <p className="text-base font-bold text-amber-700">{preview.withoutPhone}</p>
                          <p className="text-[10px] text-amber-600">Sin tel.</p>
                        </div>
                      </div>
                      {/* Effective send count — always show so the user knows what will actually be sent */}
                      <div className="flex items-center justify-between text-xs pt-0.5 border-t border-border/50">
                        <span className="text-muted-foreground">A enviar</span>
                        <span className="font-semibold text-foreground tabular-nums">{preview.valid} cliente{preview.valid !== 1 ? "s" : ""}</span>
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center justify-center py-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />
                    </div>
                  )}

                  {/* Tags showing filter groups used */}
                  {s.filters.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {[...new Set(s.filters.map((f) => FIELD_MAP[f.field]?.group))].filter(Boolean).map((g) => {
                        const Icon = GROUP_ICONS[g!] ?? Filter;
                        return (
                          <Badge key={g} variant="outline" className="text-[10px] gap-1 px-1.5">
                            <Icon className="w-2.5 h-2.5" /> {g}
                          </Badge>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <SegmentDialog
        open={showDialog}
        onClose={() => setShowDialog(false)}
        onSaved={load}
        existing={editing}
      />
    </div>
  );
}
