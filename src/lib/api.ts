import { getToken } from "@clerk/react";
import { setAuthTokenGetter, setBaseUrl } from "@workspace/api-client-react";

// Base URL of the backend API (e.g. https://charlywhatsapp-backend.onrender.com).
// Set VITE_API_URL in .env / Vercel project settings. Falls back to "" (same-origin)
// only if the variable is missing, which is never correct for this deployment.
export const API_BASE =
  (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

// ---------------------------------------------------------------------------
// Wire up the generated API client (@workspace/api-client-react — every
// useQuery/useMutation hook imported from it, used across the dashboard,
// clients, pipeline, conversations, documents, settings, etc. pages).
//
// That client's customFetch() only prepends a base URL / attaches a Bearer
// token when explicitly configured via setBaseUrl()/setAuthTokenGetter() —
// otherwise it issues plain relative fetch("/api/...") calls that rely on
// same-origin cookies, which was fine when frontend and backend shared a
// domain. Now that the frontend (Vercel) and backend (Render) are on
// different domains, those relative calls hit Vercel's own origin (never
// the backend) with no credentials attached at all — this was never wired
// up, and is very likely the actual cause of the "loads then fails" /
// 401 / 500 behavior reported after login.
setBaseUrl(API_BASE);
setAuthTokenGetter(() => getToken());

/**
 * Builds a Headers object with a Clerk session Bearer token attached, when the
 * user is signed in. Safe to call from anywhere (components, hooks, plain
 * async functions) — `getToken()` from "@clerk/react" works outside React
 * too and resolves to `null` if there's no active session.
 *
 * The backend now runs on a different origin (Render) than the frontend
 * (Vercel), so the old same-origin cookie session no longer reaches it —
 * every authenticated request must carry this header instead.
 */
export async function authHeaders(extra?: HeadersInit): Promise<Headers> {
  const headers = new Headers(extra);
  try {
    const token = await getToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
  } catch {
    // Clerk not loaded yet / user not signed in — proceed without the header,
    // the backend will correctly respond 401 for routes that require auth.
  }
  return headers;
}

/**
 * Centralized JSON fetch helper for backend calls. Prefixes `${API_BASE}/api`,
 * attaches the Clerk Bearer token, and applies the same response handling
 * every ad-hoc `apiFetch`/`localFetch` helper in this codebase used to
 * duplicate individually (throw on non-2xx, null on 204, parse JSON otherwise).
 */
export async function apiFetch(path: string, opts: RequestInit = {}) {
  const headers = await authHeaders(opts.headers);
  if (!headers.has("Content-Type") && !(opts.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  const r = await fetch(`${API_BASE}/api${path}`, { ...opts, headers });
  if (!r.ok) throw new Error(await r.text());
  if (r.status === 204) return null;
  return r.json();
}
