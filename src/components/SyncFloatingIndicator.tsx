import { useState, useEffect } from "react";
import { useSyncContext } from "@/contexts/SyncContext";
import { Loader2, CheckCircle2, X, RefreshCw, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";

function formatElapsed(ms: number): string {
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60).toString().padStart(2, "0");
  const s = (total % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

/**
 * Floating bottom-right indicator — visible whenever a sync is running in the
 * background (modal closed) or has just completed.
 *
 * States:
 *   reconnecting — SSE lost, polling server every 1.5 s
 *   running      — normal streaming or polling progress
 *   done         — sync finished; auto-dismisses after 30 s
 */
export function SyncFloatingIndicator() {
  const {
    syncing, reconnecting, showSyncModal, setShowSyncModal,
    syncPhase, syncStats, startedAt,
  } = useSyncContext();

  const [elapsed, setElapsed] = useState(0);
  const [dismissed, setDismissed] = useState(false);

  // Reset dismissed state when a new sync starts
  useEffect(() => {
    if (syncing) setDismissed(false);
  }, [syncing]);

  // Live elapsed clock (updates every second while syncing)
  useEffect(() => {
    if (!syncing || !startedAt) return;
    const id = setInterval(() => setElapsed(Date.now() - startedAt), 1_000);
    return () => clearInterval(id);
  }, [syncing, startedAt]);

  // Auto-dismiss the completion badge after 30 s
  useEffect(() => {
    if (!syncStats.done || showSyncModal || dismissed) return;
    const id = setTimeout(() => setDismissed(true), 30_000);
    return () => clearTimeout(id);
  }, [syncStats.done, showSyncModal, dismissed]);

  const visible = !showSyncModal && !dismissed && (syncing || syncStats.done);
  if (!visible) return null;

  const done = syncStats.done;
  const isPhase2 = syncPhase >= 2;
  const pct = syncStats.total > 0
    ? Math.round((syncStats.processed / syncStats.total) * 100)
    : 0;
  const elapsedMs = done && syncStats.durationMs != null
    ? syncStats.durationMs
    : elapsed;

  return (
    <div
      className="fixed bottom-5 right-5 z-50 w-72 rounded-xl border border-border bg-background shadow-xl ring-1 ring-black/5 overflow-hidden"
      style={{ animation: "slideUpFade 0.2s ease-out" }}
    >
      {/* ── Header ──────────────────────────────────────────────────────────── */}
      <div className="flex items-center gap-2 px-3.5 pt-3 pb-1.5">
        {reconnecting ? (
          <WifiOff className="w-4 h-4 text-amber-500 flex-shrink-0" />
        ) : done ? (
          <CheckCircle2 className="w-4 h-4 text-green-500 flex-shrink-0" />
        ) : (
          <Loader2 className="w-4 h-4 animate-spin text-primary flex-shrink-0" />
        )}
        <span className="flex-1 text-sm font-medium leading-tight truncate">
          {reconnecting
            ? "Reconectando al monitor…"
            : done
              ? "Sincronización finalizada"
              : "Sincronizando clientes…"}
        </span>
        {/* Only allow dismiss when done or reconnecting */}
        {(done || reconnecting) && (
          <button
            className="rounded p-0.5 text-muted-foreground hover:text-foreground transition-colors"
            onClick={() => setDismissed(true)}
            title="Ocultar"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* ── Reconnecting notice (phase 1 only, or before we know the phase) ─── */}
      {reconnecting && !isPhase2 && (
        <p className="px-3.5 pb-2 text-[11px] text-muted-foreground">
          La sincronización continúa en el servidor.
        </p>
      )}

      {/* ── Phase 1 label (while still in phase 1, not reconnecting) ────────── */}
      {!reconnecting && !isPhase2 && !done && (
        <p className="px-3.5 pb-2 text-[11px] text-muted-foreground">
          Actualizando historial de mensajes…
        </p>
      )}

      {/* ── Phase 2 progress — shown in both normal AND reconnecting/polling ── */}
      {isPhase2 && (
        <div className="px-3.5 pb-2 space-y-1.5">
          <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
            <div
              className="h-full bg-primary rounded-full transition-all duration-300"
              style={{ width: `${done ? 100 : pct}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>
              {syncStats.processed} / {syncStats.total}
              {!done && syncStats.total > 0 && (
                <span className="ml-1 text-muted-foreground/60">{pct}%</span>
              )}
            </span>
            <span className="font-mono tabular-nums">{formatElapsed(elapsedMs)}</span>
          </div>
          {!done && syncStats.currentName && (
            <p className="text-[11px] text-muted-foreground truncate">
              {syncStats.currentName}
            </p>
          )}
        </div>
      )}

      {/* ── Done summary ────────────────────────────────────────────────────── */}
      {done && (
        <div className="px-3.5 pb-2 space-y-0.5 text-[11px]">
          {syncStats.photosUpdated > 0 && (
            <p className="text-green-600">✓ Fotos actualizadas: {syncStats.photosUpdated}</p>
          )}
          {syncStats.noPhoto > 0 && (
            <p className="text-muted-foreground">Sin foto disponible: {syncStats.noPhoto}</p>
          )}
          {syncStats.unchanged > 0 && (
            <p className="text-muted-foreground">Sin cambios: {syncStats.unchanged}</p>
          )}
          {syncStats.errors > 0 && (
            <p className="text-destructive">Errores: {syncStats.errors}</p>
          )}
        </div>
      )}

      {/* ── Footer action ───────────────────────────────────────────────────── */}
      <div className="px-3.5 pb-3">
        <Button
          size="sm"
          variant="outline"
          className="w-full h-7 text-xs gap-1.5"
          onClick={() => { setDismissed(false); setShowSyncModal(true); }}
        >
          <RefreshCw className="w-3 h-3" />
          {done ? "Ver resumen" : reconnecting ? "Ver estado" : "Ver progreso"}
        </Button>
      </div>

      <style>{`
        @keyframes slideUpFade {
          from { opacity: 0; transform: translateY(12px); }
          to   { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </div>
  );
}
