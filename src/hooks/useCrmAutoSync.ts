import { useEffect, useCallback } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";

import { API_BASE, authHeaders } from "@/lib/api";

/**
 * Standalone async function — safe to call from any mutation handler or effect.
 *
 * Calls POST /conversations/auto-sync (incremental — only fixes inconsistencies)
 * and, when the server corrected at least one conversation, invalidates the
 * conversations query so the inbox list re-renders with current CRM data.
 *
 * Never throws: any network or server error is caught silently so it never
 * interrupts the UI flow it's called from.
 */
export async function runCrmAutoSync(queryClient: QueryClient): Promise<void> {
  try {
    const resp = await fetch(`${API_BASE}/api/conversations/auto-sync`, {
      method: "POST",
      headers: await authHeaders(),
    });
    if (resp.ok) {
      const data = await resp.json();
      if (data.corrected > 0) {
        queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      }
    }
  } catch {
    // Silent — auto-sync is best-effort and must never break calling code
  }
}

/**
 * Hook that wires up socket-independent CRM auto-sync triggers.
 *
 * Registered once in AppInner so it fires regardless of which page is open:
 *   • mount       — covers app init, F5, re-login
 *   • visibilitychange → visible — covers returning to the browser tab / window
 *
 * Returns the same runSync function so callers can also trigger it
 * imperatively (e.g. inside a mutation onSuccess handler).
 *
 * The hook does NOT depend on socket events, ensuring the inbox is always
 * consistent with the CRM even if the WebSocket is delayed or unavailable.
 */
export function useCrmAutoSync(): () => Promise<void> {
  const queryClient = useQueryClient();
  const runSync = useCallback(() => runCrmAutoSync(queryClient), [queryClient]);

  useEffect(() => {
    // ── Mount: every hard load / F5 / re-login ───────────────────────────────
    runSync();

    // ── Visibility: back from another tab or window ──────────────────────────
    const onVisible = () => {
      if (document.visibilityState === "visible") runSync();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [runSync]);

  return runSync;
}
