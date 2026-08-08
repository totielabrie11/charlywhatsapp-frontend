/**
 * SyncAllPanel — "Sincronizar Todos los Clientes"
 *
 * Streams progress from POST /commercial/sync-all via fetch + ReadableStream.
 * Cancellation closes the request; the server detects the disconnect and stops.
 * Zero duplicated engine logic — the server calls the exact same syncCommercialState
 * used by the individual "Sincronizar Estado Comercial" button.
 */
import { useState, useRef, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  RefreshCw, Loader2, X, CheckCircle2, AlertCircle, Users, Clock,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";

import { API_BASE, authHeaders } from "@/lib/api";

// ─── Types ────────────────────────────────────────────────────────────────────

type SyncStatus = "idle" | "running" | "done" | "cancelled" | "error";

interface ProgressEvent {
  type: "progress";
  current: number;
  total: number;
  clientName: string;
}
interface CompleteEvent {
  type: "complete" | "cancelled";
  analyzed: number;
  updated: number;
  errors: number;
  durationMs: number;
}
interface ErrorEvent {
  type: "error";
  message: string;
}
type SyncEvent = ProgressEvent | CompleteEvent | ErrorEvent;

interface Summary {
  analyzed: number;
  updated: number;
  errors: number;
  durationMs: number;
}

// ─── Helper ───────────────────────────────────────────────────────────────────

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function SyncAllPanel() {
  const { toast } = useToast();
  const [status,   setStatus]   = useState<SyncStatus>("idle");
  const [current,  setCurrent]  = useState(0);
  const [total,    setTotal]    = useState(0);
  const [clientName, setClientName] = useState("");
  const [summary,  setSummary]  = useState<Summary | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const start = useCallback(async () => {
    setStatus("running");
    setCurrent(0);
    setTotal(0);
    setClientName("");
    setSummary(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch(`${API_BASE}/api/commercial/sync-all`, {
        method: "POST",
        headers: await authHeaders({ "Content-Type": "application/json" }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        throw new Error(await response.text().catch(() => "Error al iniciar sincronización"));
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        // SSE frames: lines starting with "data: "
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? ""; // keep any incomplete line

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const raw = line.slice(6).trim();
          if (!raw) continue;

          let event: SyncEvent;
          try { event = JSON.parse(raw); } catch { continue; }

          if (event.type === "progress") {
            setCurrent(event.current);
            setTotal(event.total);
            setClientName(event.clientName ?? "");

          } else if (event.type === "complete") {
            setSummary({
              analyzed: event.analyzed,
              updated:  event.updated,
              errors:   event.errors,
              durationMs: event.durationMs,
            });
            setStatus("done");
            return;

          } else if (event.type === "cancelled") {
            setSummary({
              analyzed: event.analyzed,
              updated:  event.updated,
              errors:   event.errors,
              durationMs: event.durationMs,
            });
            setStatus("cancelled");
            return;

          } else if (event.type === "error") {
            throw new Error(event.message);
          }
        }
      }

      // Stream ended without a complete event (e.g. server killed)
      if (status === "running") setStatus("done");

    } catch (e: any) {
      if (e.name === "AbortError") {
        // User cancelled — server will detect close and stop
        setStatus("cancelled");
      } else {
        toast({ title: "Error en sincronización", description: e.message, variant: "destructive" });
        setStatus("error");
      }
    } finally {
      abortRef.current = null;
    }
  }, [toast, status]);

  const cancel = () => {
    abortRef.current?.abort();
    // Status will flip to cancelled once the AbortError is caught
  };

  const reset = () => {
    setStatus("idle");
    setSummary(null);
    setCurrent(0);
    setTotal(0);
    setClientName("");
  };

  const pct = total > 0 ? Math.round((current / total) * 100) : 0;

  // ── Idle ──────────────────────────────────────────────────────────────────
  if (status === "idle") {
    return (
      <div className="space-y-3">
        <div>
          <p className="text-sm font-medium">Sincronización masiva</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Ejecuta el Motor Comercial sobre todos los clientes del workspace y actualiza
            su prioridad, etapa e intereses detectados automáticamente.
          </p>
        </div>
        <Button onClick={start} className="gap-2 h-9">
          <RefreshCw className="w-4 h-4" />
          Sincronizar Todos los Clientes
        </Button>
      </div>
    );
  }

  // ── Running ───────────────────────────────────────────────────────────────
  if (status === "running") {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Loader2 className="w-4 h-4 animate-spin text-primary" />
            Analizando clientes…
          </div>
          <Button size="sm" variant="outline" onClick={cancel} className="h-7 gap-1.5 text-xs">
            <X className="w-3 h-3" />
            Cancelar
          </Button>
        </div>

        <div className="space-y-2">
          <Progress value={pct} className="h-2" />
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="truncate max-w-[60%]">
              {clientName
                ? <>Analizando <span className="font-medium text-foreground">{clientName}</span></>
                : "Preparando…"}
            </span>
            <span className="tabular-nums shrink-0">
              {total > 0 ? `${current} de ${total}` : "—"}
            </span>
          </div>
        </div>
      </div>
    );
  }

  // ── Done / Cancelled / Error ──────────────────────────────────────────────
  const isDone      = status === "done";
  const isCancelled = status === "cancelled";

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center gap-2">
        {isDone
          ? <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
          : isCancelled
            ? <X className="w-4 h-4 text-amber-500 shrink-0" />
            : <AlertCircle className="w-4 h-4 text-destructive shrink-0" />}
        <p className="text-sm font-medium">
          {isDone      ? "Sincronización completada"   :
           isCancelled ? "Sincronización cancelada"    :
                         "La sincronización falló"}
        </p>
      </div>

      {/* Summary card */}
      {summary && (
        <Card className="p-4">
          <div className="grid grid-cols-2 gap-x-6 gap-y-3">
            <div className="flex items-center gap-2">
              <Users className="w-3.5 h-3.5 text-muted-foreground" />
              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Analizados</p>
                <p className="text-lg font-bold tabular-nums">{summary.analyzed}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Actualizados</p>
                <p className="text-lg font-bold tabular-nums text-emerald-600">{summary.updated}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <AlertCircle className="w-3.5 h-3.5 text-destructive" />
              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Con errores</p>
                <p className="text-lg font-bold tabular-nums text-destructive">{summary.errors}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-muted-foreground" />
              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Tiempo total</p>
                <p className="text-lg font-bold tabular-nums">{formatDuration(summary.durationMs)}</p>
              </div>
            </div>
          </div>
        </Card>
      )}

      {isCancelled && (
        <p className="text-xs text-muted-foreground">
          Los clientes ya analizados antes de la cancelación fueron actualizados correctamente.
        </p>
      )}

      <div className="flex gap-2">
        <Button onClick={start} className="gap-2 h-9">
          <RefreshCw className="w-4 h-4" />
          Sincronizar de nuevo
        </Button>
        <Button variant="ghost" onClick={reset} className="h-9 text-xs text-muted-foreground">
          Cerrar resumen
        </Button>
      </div>
    </div>
  );
}
