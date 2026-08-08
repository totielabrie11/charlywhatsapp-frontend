import {
  createContext, useContext, useState, useCallback,
  useEffect, useRef, type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";

import { API_BASE, authHeaders } from "@/lib/api";

// ─── Types ───────────────────────────────────────────────────────────────────

export type SyncStats = {
  total: number;
  processed: number;
  photosUpdated: number;
  unchanged: number;
  noPhoto: number;
  skipped: number;
  timeouts: number;
  errors: number;
  currentName?: string;
  currentJid?: string;
  done: boolean;
  durationMs?: number;
  problematicJids: Array<{ name: string; jid: string; reason: string; durationMs: number }>;
};

export type SyncContextType = {
  syncing: boolean;
  reconnecting: boolean;
  showSyncModal: boolean;
  setShowSyncModal: (v: boolean) => void;
  syncPhase: 1 | 2;
  interactionsUpdated: number;
  syncStats: SyncStats;
  setSyncStats: React.Dispatch<React.SetStateAction<SyncStats>>;
  startedAt: number | null;
  handleSyncClients: () => Promise<void>;
};

const INITIAL_STATS: SyncStats = {
  total: 0, processed: 0, photosUpdated: 0, unchanged: 0,
  noPhoto: 0, skipped: 0, timeouts: 0, errors: 0,
  done: false, problematicJids: [],
};

// ─── Context ─────────────────────────────────────────────────────────────────

const SyncContext = createContext<SyncContextType | null>(null);

export function SyncProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const [syncing, setSyncing] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [syncPhase, setSyncPhase] = useState<1 | 2>(1);
  const [interactionsUpdated, setInteractionsUpdated] = useState(0);
  const [syncStats, setSyncStats] = useState<SyncStats>(INITIAL_STATS);
  const [startedAt, setStartedAt] = useState<number | null>(null);

  // Stable ref for the reconnecting flag — avoids stale closures in async code
  const reconnectingRef = useRef(false);
  reconnectingRef.current = reconnecting;

  // ── Status fetch helper ───────────────────────────────────────────────────

  const fetchStatus = useCallback(async () => {
    try {
      const resp = await fetch(`${API_BASE}/api/clients/crm-sync-status`, {
        headers: await authHeaders(),
      });
      if (!resp.ok) return null;
      return await resp.json() as {
        running: boolean;
        phase: 1 | 2;
        interactionsUpdated: number;
        startedAt: string | null;
        total: number;
        processed: number;
        photosUpdated: number;
        unchanged: number;
        noPhoto: number;
        skipped: number;
        timeouts: number;
        errors: number;
        currentName?: string;
        currentJid?: string;
        done?: boolean;
        durationMs?: number;
        problematicJids: Array<{ name: string; jid: string; reason: string; durationMs: number }>;
      };
    } catch {
      return null;
    }
  }, []);

  /** Apply a status response from the server to all React state. */
  const applyStatus = useCallback((status: NonNullable<Awaited<ReturnType<typeof fetchStatus>>>) => {
    setSyncPhase(status.phase);
    setInteractionsUpdated(status.interactionsUpdated);
    if (status.startedAt) {
      setStartedAt(new Date(status.startedAt).getTime());
    }
    setSyncStats({
      total: status.total,
      processed: status.processed,
      photosUpdated: status.photosUpdated,
      unchanged: status.unchanged,
      noPhoto: status.noPhoto,
      skipped: status.skipped,
      timeouts: status.timeouts,
      errors: status.errors,
      currentName: status.currentName,
      currentJid: status.currentJid,
      done: status.done ?? false,
      durationMs: status.durationMs,
      problematicJids: status.problematicJids ?? [],
    });
  }, []);

  // ── Polling loop (polling mode) ───────────────────────────────────────────
  // Active whenever `reconnecting` is true. Polls status every 1.5 s.

  useEffect(() => {
    if (!reconnecting) return;

    const poll = async () => {
      const status = await fetchStatus();
      if (!status) return; // network error — keep trying

      applyStatus(status);

      if (!status.running) {
        // Sync finished (or was cancelled) while we were reconnected via polling
        setSyncing(false);
        setReconnecting(false);
        if (status.done) {
          queryClient.invalidateQueries({ queryKey: ["/api/clients"] });
          queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
        }
      }
    };

    poll(); // immediate first tick
    const id = setInterval(poll, 1_500);
    return () => clearInterval(id);
  }, [reconnecting, fetchStatus, applyStatus, queryClient]);

  // ── Mount check — attach to any sync already running on the server ────────
  // Covers: F5 / page refresh / re-login.

  useEffect(() => {
    (async () => {
      const status = await fetchStatus();
      if (!status?.running) return;

      // A sync is running on the server but this tab has no stream —
      // attach via polling so the indicator appears immediately.
      setSyncing(true);
      setReconnecting(true);
      applyStatus(status);
      // Do NOT auto-open the modal on reconnect — user sees the floating indicator.
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // only on mount

  // ── Main sync initiator ───────────────────────────────────────────────────

  const handleSyncClients = useCallback(async () => {
    // If we are already tracking a sync, just open the modal.
    if (syncing) {
      setShowSyncModal(true);
      return;
    }

    setSyncing(true);
    setShowSyncModal(true);
    setSyncPhase(1);
    setInteractionsUpdated(0);
    setSyncStats(INITIAL_STATS);
    setStartedAt(Date.now());
    setReconnecting(false);

    try {
      const resp = await fetch(`${API_BASE}/api/clients/crm-sync`, {
        method: "POST",
        headers: await authHeaders({ "Content-Type": "application/json" }),
      });

      // 409 — another sync is already running (race or other tab)
      if (resp.status === 409) {
        // Switch to polling mode so we attach to the existing sync
        setReconnecting(true);
        const status = await fetchStatus();
        if (status) applyStatus(status);
        return; // polling useEffect takes over
      }

      if (!resp.ok || !resp.body) throw new Error("Sync request failed");

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let receivedDone = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const trimmed = line.replace(/^data:\s*/, "").trim();
          if (!trimmed) continue;
          try {
            const msg = JSON.parse(trimmed);
            if (msg.type === "phase") {
              setSyncPhase(msg.phase as 1 | 2);
            } else if (msg.type === "phase1_complete") {
              setInteractionsUpdated(msg.interactionsUpdated ?? 0);
            } else if (msg.type === "progress") {
              setSyncStats({
                total: msg.total ?? 0,
                processed: msg.processed ?? 0,
                photosUpdated: msg.photosUpdated ?? 0,
                unchanged: msg.unchanged ?? 0,
                noPhoto: msg.noPhoto ?? 0,
                skipped: msg.skipped ?? 0,
                timeouts: msg.timeouts ?? 0,
                errors: msg.errors ?? 0,
                currentName: msg.currentName,
                currentJid: msg.currentJid,
                done: false,
                problematicJids: msg.problematicJids ?? [],
              });
            } else if (msg.type === "complete") {
              receivedDone = true;
              setInteractionsUpdated(msg.interactionsUpdated ?? 0);
              setSyncStats(prev => ({
                ...prev,
                total: msg.total ?? prev.total,
                processed: msg.processed ?? prev.processed,
                photosUpdated: msg.photosUpdated ?? prev.photosUpdated,
                unchanged: msg.unchanged ?? prev.unchanged,
                noPhoto: msg.noPhoto ?? prev.noPhoto,
                skipped: msg.skipped ?? prev.skipped,
                timeouts: msg.timeouts ?? prev.timeouts,
                errors: msg.errors ?? prev.errors,
                durationMs: msg.durationMs,
                problematicJids: msg.problematicJids ?? prev.problematicJids,
                done: true,
              }));
              queryClient.invalidateQueries({ queryKey: ["/api/clients"] });
              queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
            }
          } catch { /* ignore malformed lines */ }
        }
      }

      // Stream ended — if we never got "complete", the SSE connection was lost
      // while the backend may still be running. Switch to polling.
      if (!receivedDone) {
        const status = await fetchStatus();
        if (status?.running) {
          setReconnecting(true);
          applyStatus(status);
          return; // polling takes over; don't reset syncing
        }
        // Server also done (aborted / errored) — mark UI as done
        setSyncStats(prev => ({ ...prev, done: true }));
      }

    } catch (err) {
      console.error("CRM sync error:", err);
      // Check whether the backend is still running before giving up
      try {
        const status = await fetchStatus();
        if (status?.running) {
          setReconnecting(true);
          applyStatus(status);
          return; // polling takes over
        }
      } catch { /* ignore secondary error */ }
      setSyncStats(prev => ({ ...prev, done: true }));
    } finally {
      // Only reset syncing if we're NOT handing off to the polling loop
      if (!reconnectingRef.current) {
        setSyncing(false);
      }
    }
  }, [syncing, fetchStatus, applyStatus, queryClient]);

  return (
    <SyncContext.Provider value={{
      syncing,
      reconnecting,
      showSyncModal,
      setShowSyncModal,
      syncPhase,
      interactionsUpdated,
      syncStats,
      setSyncStats,
      startedAt,
      handleSyncClients,
    }}>
      {children}
    </SyncContext.Provider>
  );
}

export function useSyncContext() {
  const ctx = useContext(SyncContext);
  if (!ctx) throw new Error("useSyncContext must be used within SyncProvider");
  return ctx;
}
