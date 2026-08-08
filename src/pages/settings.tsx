import { useEffect, useRef, useState, useCallback } from "react";
import { getSocket } from "@/hooks/useSocket";
import { useToast } from "@/hooks/use-toast";
import {
  useGetWhatsAppStatus, useConnectWhatsApp, useDisconnectWhatsApp,
  useGetAISettings, useUpdateAISettings, useListAIRoles, useListDocuments,
  getGetWhatsAppStatusQueryKey,
} from "@workspace/api-client-react";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import CommercialEngineTab from "@/components/CommercialEngineTab";
import {
  Smartphone, Bot, ShieldAlert, Wifi, WifiOff,
  RefreshCw, Loader2, CheckCircle2, AlertCircle, AlertTriangle, Clock,
  Plus, Pencil, Trash2, FileText, X, ChevronDown, ChevronUp,
  ToggleLeft, ToggleRight, Upload, BookOpen, Save,
  FlaskConical, Send, User, MessageCircle, Sparkles, RotateCcw,
  ChevronRight, Zap, Activity, BarChart2, Server, Radio,
  Signal, SignalZero, SignalLow, BellOff, Bell, CalendarDays,
  Eye, EyeOff, Link2, Edit2,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { es } from "date-fns/locale";

type WaState = "disconnected" | "connecting" | "qr_ready" | "connected" | "reconnecting" | "session_restored" | "session_invalid" | "pairing_code_pending" | "error";

interface AiRole {
  id: number; name: string; description: string; personality: string;
  specialties: string[]; active: boolean; isDefault: boolean; createdAt: string;
}

interface RestrictionPolicy {
  id: number; rule: string; enabled: boolean; createdAt: string;
}

interface PriorityPolicy {
  id: number; rule: string; enabled: boolean; createdAt: string;
}

interface RoleDoc {
  id: number; documentId: number; name: string; type: string; size: number;
}

import { API_BASE, apiFetch, authHeaders } from "@/lib/api";
// ─── WhatsApp Tab ─────────────────────────────────────────────────────────────
function StatusBadge({ state }: { state: WaState }) {
  if (state === "connected") return <Badge className="bg-emerald-500 text-white hover:bg-emerald-500/90 gap-1.5"><CheckCircle2 className="w-3 h-3" />Conectado</Badge>;
  if (state === "session_restored") return <Badge className="bg-teal-500 text-white hover:bg-teal-500/90 gap-1.5"><CheckCircle2 className="w-3 h-3" />Sesión restaurada</Badge>;
  if (state === "connecting") return <Badge className="bg-yellow-500 text-white hover:bg-yellow-500/90 gap-1.5"><Loader2 className="w-3 h-3 animate-spin" />Conectando…</Badge>;
  if (state === "qr_ready") return <Badge className="bg-blue-500 text-white hover:bg-blue-500/90 gap-1.5"><Smartphone className="w-3 h-3" />Esperando QR</Badge>;
  if (state === "reconnecting") return <Badge className="bg-orange-500 text-white hover:bg-orange-500/90 gap-1.5"><RefreshCw className="w-3 h-3 animate-spin" />Reconectando…</Badge>;
  if (state === "session_invalid") return <Badge variant="destructive" className="gap-1.5"><AlertCircle className="w-3 h-3" />Sesión inválida</Badge>;
  if (state === "pairing_code_pending") return <Badge className="bg-violet-500 text-white hover:bg-violet-500/90 gap-1.5"><Smartphone className="w-3 h-3" />Código generado</Badge>;
  if (state === "error") return <Badge variant="destructive" className="gap-1.5"><AlertCircle className="w-3 h-3" />Error</Badge>;
  return <Badge variant="secondary" className="gap-1.5"><WifiOff className="w-3 h-3" />Desconectado</Badge>;
}

function WhatsAppTab() {
  const queryClient = useQueryClient();
  const { data: wpStatus } = useGetWhatsAppStatus({
    query: { queryKey: getGetWhatsAppStatusQueryKey(), refetchInterval: 3000 },
  });
  const connectWp = useConnectWhatsApp();
  const disconnectWp = useDisconnectWhatsApp();
  const [logs, setLogs] = useState<{ time: string; event: string }[]>([]);
  const lastQR = useRef<string | null>(null);

  // Pairing-code flow state
  const [pairMode, setPairMode] = useState(false);
  const [pairPhone, setPairPhone] = useState("");
  const [pairLoading, setPairLoading] = useState(false);
  const [pairError, setPairError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [localPairingCode, setLocalPairingCode] = useState<string | null>(null);
  const [pairCodeSecondsLeft, setPairCodeSecondsLeft] = useState<number | null>(null);
  const pairCountdownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Monotonically-increasing cancel ID. Bumped by handleCancel() so any in-flight
  // /pair fetch that resolves after the cancel is detected and discarded.
  const cancelIdRef = useRef(0);

  const waStatus = wpStatus as any;
  // pairingCode can arrive from the server (e.g. after a reconnect) or be set locally
  const serverPairingCode: string | null = waStatus?.pairingCode ?? null;
  const activePairingCode = localPairingCode ?? serverPairingCode;

  if (wpStatus?.qrCode && !activePairingCode) lastQR.current = wpStatus.qrCode;
  if (wpStatus?.state === "connected" || wpStatus?.state === "disconnected") {
    lastQR.current = null;
    // Clear local pairing code when session resolves
  }

  const state: WaState = (wpStatus?.state as WaState) ?? "disconnected";
  const isActive = state === "connected" || state === "session_restored";
  // Don't show QR if we're in pairing-code mode
  const showQR = !activePairingCode && (state === "qr_ready" || (state === "connecting" && lastQR.current));
  // Don't show connecting spinner while fetching the pairing code (pairLoading handles its own button state)
  const showSpinner = (state === "connecting" || state === "reconnecting") && !lastQR.current && !activePairingCode && !pairLoading;
  const canUsePairMode = !isActive;

  // Clear local pairing state when connected
  useEffect(() => {
    if (isActive) {
      setLocalPairingCode(null);
      setPairMode(false);
      setPairPhone("");
      setPairError(null);
    }
  }, [isActive]);

  useEffect(() => {
    if (state === "connecting" || state === "qr_ready" || state === "reconnecting" || state === "session_restored" || state === "pairing_code_pending") {
      const id = setInterval(() => queryClient.invalidateQueries({ queryKey: getGetWhatsAppStatusQueryKey() }), 2000);
      return () => clearInterval(id);
    }
    return undefined;
  }, [state, queryClient]);

  useEffect(() => {
    const load = () => authHeaders().then(headers => fetch(`${API_BASE}/api/whatsapp/logs`, { headers })).then(r => r.json()).then(setLogs).catch(() => {});
    load();
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, []);

  // ── Cancel an in-progress connection attempt ──────────────────────────────
  // Calls POST /api/whatsapp/cancel — kills the socket, clears partial credentials,
  // and returns to "disconnected" state. All local React state is also reset so
  // the UI goes back to the initial screen without a page reload.
  const handleCancel = async () => {
    if (cancelling) return;
    setCancelling(true);
    // Bump cancel ID BEFORE the fetch so any in-flight /pair response that
    // resolves while we're awaiting /cancel is immediately discarded.
    cancelIdRef.current++;
    try {
      await fetch(`${API_BASE}/api/whatsapp/cancel`, { method: "POST", headers: await authHeaders() });
      // Reset every piece of local state so the UI returns to the initial screen.
      lastQR.current = null;
      setLocalPairingCode(null);
      setPairMode(false);
      setPairPhone("");
      setPairError(null);
      setPairLoading(false);
      if (pairCountdownRef.current) clearInterval(pairCountdownRef.current);
      setPairCodeSecondsLeft(null);
      queryClient.invalidateQueries({ queryKey: getGetWhatsAppStatusQueryKey() });
    } finally {
      setCancelling(false);
    }
  };

  const handleConnect = () => connectWp.mutate(undefined, {
    onSuccess: () => queryClient.invalidateQueries({ queryKey: getGetWhatsAppStatusQueryKey() }),
  });
  const handleReconnect = () => {
    lastQR.current = null;
    setLocalPairingCode(null);
    setPairMode(false);
    authHeaders().then(headers => fetch(`${API_BASE}/api/whatsapp/reconnect`, { method: "POST", headers }))
      .then(() => queryClient.invalidateQueries({ queryKey: getGetWhatsAppStatusQueryKey() }));
  };

  // Called when user has entered the pairing code in WhatsApp and wants to authenticate.
  // Uses connect(false) — keeps the saved credentials (creds.me) from the pairing code request.
  const handleReconnectAfterPairingCode = () => {
    setLocalPairingCode(null);
    setPairMode(false);
    setPairError(null);
    if (pairCountdownRef.current) clearInterval(pairCountdownRef.current);
    setPairCodeSecondsLeft(null);
    authHeaders().then(headers => fetch(`${API_BASE}/api/whatsapp/connect`, { method: "POST", headers }))
      .then(() => queryClient.invalidateQueries({ queryKey: getGetWhatsAppStatusQueryKey() }));
  };
  const handleDisconnect = () => disconnectWp.mutate(undefined, {
    onSuccess: () => {
      lastQR.current = null;
      setLocalPairingCode(null);
      setPairMode(false);
      queryClient.invalidateQueries({ queryKey: getGetWhatsAppStatusQueryKey() });
    },
  });

  const startPairCountdown = (seconds = 60) => {
    if (pairCountdownRef.current) clearInterval(pairCountdownRef.current);
    setPairCodeSecondsLeft(seconds);
    pairCountdownRef.current = setInterval(() => {
      setPairCodeSecondsLeft(prev => {
        if (prev === null || prev <= 1) {
          if (pairCountdownRef.current) clearInterval(pairCountdownRef.current);
          // Auto-clear expired code
          setLocalPairingCode(null);
          setPairError("El código expiró. Generá uno nuevo.");
          return null;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const handleRequestPairingCode = async () => {
    if (!pairPhone.trim()) return;
    // Capture cancel ID at invocation time so we can detect if handleCancel()
    // fired while the fetch was in flight and discard the stale response.
    const myCancelId = cancelIdRef.current;
    setPairLoading(true);
    setPairError(null);
    setLocalPairingCode(null);
    if (pairCountdownRef.current) clearInterval(pairCountdownRef.current);
    setPairCodeSecondsLeft(null);
    try {
      const r = await fetch(`${API_BASE}/api/whatsapp/pair`, {
        method: "POST",
        headers: await authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ phoneNumber: pairPhone.trim() }),
      });
      // If handleCancel() ran while we were awaiting the fetch, discard the result.
      if (cancelIdRef.current !== myCancelId) return;
      const data = await r.json();
      if (cancelIdRef.current !== myCancelId) return;
      if (data.error) {
        setPairError(data.error);
      } else {
        setLocalPairingCode(data.code as string);
        startPairCountdown(60);
        queryClient.invalidateQueries({ queryKey: getGetWhatsAppStatusQueryKey() });
      }
    } catch {
      if (cancelIdRef.current !== myCancelId) return; // cancelled — ignore error
      setPairError("Error de red. Intentá de nuevo.");
    } finally {
      if (cancelIdRef.current === myCancelId) setPairLoading(false);
    }
  };

  // Cleanup countdown on unmount
  useEffect(() => () => { if (pairCountdownRef.current) clearInterval(pairCountdownRef.current); }, []);

  // Format pairing code as "XXXX-XXXX" for display
  const formatCode = (code: string) => code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;

  return (
    <div className="space-y-6">
      <Card className="p-6 border-border shadow-sm">
        <div className="flex items-start justify-between mb-6">
          <div>
            <h2 className="text-xl font-bold flex items-center gap-2"><Smartphone className="w-5 h-5 text-primary" />Conexión del dispositivo</h2>
            <p className="text-sm text-muted-foreground mt-1">Vinculá tu número de WhatsApp Business con CharlyWhatsapp.</p>
          </div>
          <StatusBadge state={state} />
        </div>

        {isActive && (
          <div className={`p-4 rounded-xl mb-6 flex items-center gap-3 ${state === "session_restored" ? "bg-teal-50 border border-teal-200" : "bg-emerald-50 border border-emerald-200"}`}>
            <Wifi className={`w-5 h-5 flex-shrink-0 ${state === "session_restored" ? "text-teal-600" : "text-emerald-600"}`} />
            <div>
              <p className={`font-semibold ${state === "session_restored" ? "text-teal-800" : "text-emerald-800"}`}>
                {wpStatus?.displayName ?? "Dispositivo vinculado"}
                {state === "session_restored" && <span className="ml-2 text-xs font-normal text-teal-600">Sesión restaurada</span>}
              </p>
              {wpStatus?.phoneNumber && <p className={`text-sm ${state === "session_restored" ? "text-teal-700" : "text-emerald-700"}`}>+{wpStatus.phoneNumber}</p>}
              {wpStatus?.connectedAt && (
                <p className={`text-xs mt-0.5 ${state === "session_restored" ? "text-teal-600" : "text-emerald-600"}`}>
                  Última conexión: {format(new Date(wpStatus.connectedAt), "d MMM HH:mm", { locale: es })}
                </p>
              )}
            </div>
          </div>
        )}

        {(state === "error" || state === "session_invalid") && waStatus?.lastError && (
          <div className="p-4 bg-destructive/10 border border-destructive/20 rounded-xl mb-6 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-destructive flex-shrink-0 mt-0.5" />
            <p className="text-sm text-destructive">{waStatus.lastError}</p>
          </div>
        )}

        {showSpinner && (
          <div className="flex flex-col items-center justify-center p-10 border-2 border-dashed border-border rounded-xl bg-muted/20 mb-6">
            <Loader2 className="w-10 h-10 text-primary animate-spin mb-4" />
            <p className="text-sm font-medium">{pairMode ? "Conectando con WhatsApp…" : "Generando código QR…"}</p>
            <p className="text-xs text-muted-foreground mt-1">Esto puede tardar unos segundos</p>
            <button
              className="mt-5 text-xs text-destructive underline underline-offset-2 hover:text-destructive/70 transition-colors disabled:opacity-50"
              onClick={handleCancel}
              disabled={cancelling}
            >
              {cancelling ? "Cancelando…" : "✕ Cancelar"}
            </button>
          </div>
        )}

        {showQR && lastQR.current && !pairMode && (
          <div className="flex flex-col items-center justify-center p-8 border-2 border-dashed border-primary/30 rounded-xl bg-primary/5 mb-6">
            <p className="text-sm font-semibold mb-4">Escaneá con WhatsApp para conectar</p>
            <img src={lastQR.current} alt="WhatsApp QR" className="w-56 h-56 rounded-xl border-2 border-primary/20 shadow-md bg-white p-2" />
            <p className="text-xs text-muted-foreground mt-4 text-center">WhatsApp → Dispositivos vinculados → Vincular un dispositivo</p>
            <div className="flex gap-4 mt-4">
              <button
                className="text-xs text-primary underline underline-offset-2 hover:text-primary/80 transition-colors"
                onClick={() => setPairMode(true)}
              >
                ¿Te pide una Passkey? Vinculá con número de teléfono →
              </button>
              <button
                className="text-xs text-destructive underline underline-offset-2 hover:text-destructive/70 transition-colors disabled:opacity-50"
                onClick={handleCancel}
                disabled={cancelling}
              >
                {cancelling ? "Cancelando…" : "✕ Cancelar"}
              </button>
            </div>
          </div>
        )}

        {/* ── Pairing-code flow ── */}
        {canUsePairMode && pairMode && !activePairingCode && (
          <div className="border-2 border-dashed border-primary/30 rounded-xl bg-primary/5 p-6 mb-6">
            <div className="flex items-center gap-2 mb-1">
              <Smartphone className="w-4 h-4 text-primary" />
              <p className="text-sm font-semibold">Vincular con número de teléfono</p>
            </div>
            <p className="text-xs text-muted-foreground mb-4">
              Ingresá tu número con código de país, sin espacios ni +.<br />
              Ejemplo: <span className="font-mono">5491112345678</span> (Argentina)
            </p>
            <div className="flex gap-2">
              <Input
                placeholder="5491112345678"
                value={pairPhone}
                onChange={e => setPairPhone(e.target.value)}
                className="font-mono"
                disabled={pairLoading}
                onKeyDown={e => e.key === "Enter" && handleRequestPairingCode()}
              />
              <Button onClick={handleRequestPairingCode} disabled={pairLoading || !pairPhone.trim()}>
                {pairLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Generar código"}
              </Button>
            </div>
            {pairLoading && (
              <button
                className="mt-3 w-full text-xs text-destructive underline underline-offset-2 hover:text-destructive/70 transition-colors disabled:opacity-50"
                onClick={handleCancel}
                disabled={cancelling}
              >
                {cancelling ? "Cancelando…" : "✕ Cancelar solicitud"}
              </button>
            )}
            {pairError && (
              <p className="text-xs text-destructive mt-2 flex items-center gap-1">
                <AlertCircle className="w-3 h-3 flex-shrink-0" />{pairError}
              </p>
            )}
            {!pairLoading && (
              <button
                className="mt-3 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground transition-colors"
                onClick={() => { setPairMode(false); setPairError(null); }}
              >
                ← Volver al QR
              </button>
            )}
          </div>
        )}

        {activePairingCode && !isActive && (
          <div className="border-2 border-primary/40 rounded-xl bg-primary/5 p-6 mb-6">
            <div className="flex items-center gap-2 mb-3">
              <CheckCircle2 className="w-4 h-4 text-primary" />
              <p className="text-sm font-semibold">Código de vinculación generado</p>
            </div>
            {(pairPhone || waStatus?.phoneNumber) && (
              <p className="text-xs text-muted-foreground mb-2 text-center">
                Número: <span className="font-mono font-medium">+{(pairPhone || waStatus?.phoneNumber || "").replace(/\D/g, "")}</span>
              </p>
            )}
            <p className="text-center font-mono text-3xl font-bold tracking-[0.25em] text-primary my-4 select-all">
              {formatCode(activePairingCode)}
            </p>

            {/* Step-by-step instructions */}
            <ol className="text-xs text-muted-foreground space-y-1 list-decimal list-inside mb-4">
              <li>Abrí WhatsApp en tu teléfono</li>
              <li>Tocá los tres puntos → <strong>Dispositivos vinculados</strong></li>
              <li>Tocá <strong>"Vincular con número de teléfono"</strong></li>
              <li>Ingresá el código de arriba</li>
            </ol>

            {/* Countdown + actions */}
            <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
              {pairCodeSecondsLeft !== null ? (
                <p className={`text-xs flex items-center gap-1 ${pairCodeSecondsLeft <= 15 ? "text-destructive font-semibold" : "text-amber-600"}`}>
                  <Clock className="w-3 h-3 flex-shrink-0" />
                  Expira en <strong>{pairCodeSecondsLeft}s</strong>
                  {pairCodeSecondsLeft <= 15 && " — ingresalo ya"}
                </p>
              ) : (
                <p className="text-xs text-destructive flex items-center gap-1 font-semibold">
                  <Clock className="w-3 h-3 flex-shrink-0" />Código expirado — generá uno nuevo
                </p>
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  // Reset UI state then re-request a fresh code with the same number
                  setLocalPairingCode(null);
                  setPairError(null);
                  if (pairCountdownRef.current) clearInterval(pairCountdownRef.current);
                  setPairCodeSecondsLeft(null);
                  // Re-call the API to get a new code (not just clear local state)
                  await handleRequestPairingCode();
                }}
                disabled={pairLoading}
                className="text-xs h-7"
              >
                {pairLoading ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <RefreshCw className="w-3 h-3 mr-1" />}
                Regenerar
              </Button>
            </div>

            {/* "I entered the code" CTA — shown ONLY when socket closed after code was issued */}
            {state === "pairing_code_pending" && (
              <div className="border-t border-primary/20 pt-4 mt-2">
                <p className="text-xs text-muted-foreground mb-3">
                  Si ingresaste el código y WhatsApp lo aceptó, pulsá para completar la autenticación.
                </p>
                <Button className="w-full" onClick={handleReconnectAfterPairingCode}>
                  <CheckCircle2 className="w-4 h-4 mr-2" />
                  Ya ingresé el código — Conectar
                </Button>
              </div>
            )}
          </div>
        )}

        {/* ── Buttons ── */}
        <div className="flex gap-3 justify-end flex-wrap">
          {isActive ? (
            <>
              <Button variant="outline" onClick={handleReconnect} disabled={connectWp.isPending}><RefreshCw className="w-4 h-4 mr-2" />Reconectar</Button>
              <Button variant="destructive" onClick={handleDisconnect} disabled={disconnectWp.isPending}><WifiOff className="w-4 h-4 mr-2" />Cerrar sesión</Button>
            </>
          ) : state === "pairing_code_pending" ? (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  // Reset to phone entry form to try a different number
                  disconnectWp.mutate(undefined, {
                    onSuccess: () => {
                      setLocalPairingCode(null);
                      setPairError(null);
                      if (pairCountdownRef.current) clearInterval(pairCountdownRef.current);
                      setPairCodeSecondsLeft(null);
                      setPairPhone("");
                      setPairMode(true);
                      queryClient.invalidateQueries({ queryKey: getGetWhatsAppStatusQueryKey() });
                    },
                  });
                }}
                disabled={disconnectWp.isPending}
              >
                <Smartphone className="w-4 h-4 mr-2" />Cambiar número
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  // Go back to QR mode
                  disconnectWp.mutate(undefined, {
                    onSuccess: () => {
                      setLocalPairingCode(null);
                      setPairMode(false);
                      setPairError(null);
                      if (pairCountdownRef.current) clearInterval(pairCountdownRef.current);
                      setPairCodeSecondsLeft(null);
                      queryClient.invalidateQueries({ queryKey: getGetWhatsAppStatusQueryKey() });
                    },
                  });
                }}
                disabled={disconnectWp.isPending}
              >
                <Wifi className="w-4 h-4 mr-2" />Volver al QR
              </Button>
            </>
          ) : state === "error" || state === "disconnected" || state === "session_invalid" ? (
            <>
              {!pairMode && (
                <Button variant="outline" onClick={() => setPairMode(true)}>
                  <Smartphone className="w-4 h-4 mr-2" />Vincular con número
                </Button>
              )}
              <Button onClick={handleConnect} disabled={connectWp.isPending}><Wifi className="w-4 h-4 mr-2" />Conectar con QR</Button>
            </>
          ) : state === "qr_ready" && !activePairingCode ? (
            <>
              <Button variant="outline" onClick={() => setPairMode(true)}>
                <Smartphone className="w-4 h-4 mr-2" />¿Problemas con el QR? Usá tu número
              </Button>
              <Button variant="destructive" onClick={handleCancel} disabled={cancelling}>
                <X className="w-4 h-4 mr-2" />{cancelling ? "Cancelando…" : "Cancelar"}
              </Button>
            </>
          ) : (state === "connecting" || state === "reconnecting") && !pairLoading ? (
            <Button variant="destructive" onClick={handleCancel} disabled={cancelling}>
              <X className="w-4 h-4 mr-2" />{cancelling ? "Cancelando…" : "Cancelar"}
            </Button>
          ) : null}
        </div>
      </Card>

      <Card className="p-6 border-border shadow-sm">
        <h2 className="text-lg font-bold mb-4 flex items-center gap-2"><Clock className="w-5 h-5 text-muted-foreground" />Registro de eventos</h2>
        <ScrollArea className="h-64 bg-muted/30 rounded-lg p-4 font-mono text-xs">
          {logs.length === 0
            ? <p className="text-muted-foreground">Sin eventos registrados.</p>
            : logs.map((log, i) => (
              <div key={i} className="flex gap-3 mb-1.5">
                <span className="text-muted-foreground flex-shrink-0">{format(new Date(log.time), "HH:mm:ss", { locale: es })}</span>
                <span className="text-foreground">{log.event}</span>
              </div>
            ))}
        </ScrollArea>
      </Card>
    </div>
  );
}

// ─── Agent Mode definitions ───────────────────────────────────────────────────
const AGENT_MODES = [
  {
    value: "manual",
    label: "Manual",
    icon: "✋",
    color: "border-border bg-muted/30",
    activeColor: "border-primary bg-primary/10",
    desc: "La IA solo genera sugerencias. El operador decide qué responder y cuándo enviarlo.",
    badge: null,
  },
  {
    value: "solidario",
    label: "Solidario",
    icon: "🤝",
    color: "border-border bg-muted/30",
    activeColor: "border-emerald-500 bg-emerald-50",
    desc: "La IA responde automáticamente con el delay configurado. Podés intervenir antes del envío.",
    badge: "Auto",
  },
  {
    value: "autonomo",
    label: "Autónomo",
    icon: "🤖",
    color: "border-border bg-muted/30",
    activeColor: "border-blue-500 bg-blue-50",
    desc: "La IA responde de inmediato sin esperar confirmación del operador.",
    badge: "Inmediato",
  },
  {
    value: "noche",
    label: "Modo Noche",
    icon: "🌙",
    color: "border-border bg-muted/30",
    activeColor: "border-violet-500 bg-violet-50",
    desc: "Autónomo solo fuera del horario laboral (antes de las 9:00 y después de las 18:00).",
    badge: "18:00–09:00",
  },
] as const;

// ─── AI Settings Tab ──────────────────────────────────────────────────────────
// ─── Helpers for style settings ───────────────────────────────────────────────
const RESPONSE_LENGTHS = [
  { value: "muy_breve", label: "Muy breve", desc: "1-2 oraciones, directo al punto" },
  { value: "breve",     label: "Breve",     desc: "2-3 oraciones con el dato clave" },
  { value: "normal",    label: "Normal",    desc: "2-3 párrafos cortos, balanceado" },
  { value: "detallada", label: "Detallada", desc: "Incluye especificaciones técnicas" },
  { value: "tecnica",   label: "Técnica",   desc: "Respuesta completa con parámetros de catálogo" },
];

const FORMALITY_LEVELS = [
  { value: "muy_formal", label: "Muy formal",  desc: "Usted, vocabulario corporativo" },
  { value: "comercial",  label: "Comercial",   desc: "Profesional y cercano" },
  { value: "cercano",    label: "Cercano",     desc: "Tuteo, tono amigable" },
  { value: "tecnico",    label: "Técnico",     desc: "Lenguaje de ingeniería preciso" },
  { value: "ejecutivo",  label: "Ejecutivo",   desc: "Conciso, orientado a decisiones" },
];

const MAX_WORDS_OPTIONS = [
  { value: 0,   label: "Sin límite" },
  { value: 30,  label: "30 palabras" },
  { value: 60,  label: "60 palabras" },
  { value: 120, label: "120 palabras" },
];

interface CatalogLine { name: string; enabled: boolean; }

/** Self-contained agent status widget for use inside any settings card. */
function AgentStatusPanelInline() {
  const [status, setStatus] = useState<AgentStatusData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch("/conversations/test/agents-status")
      .then(d => setStatus(d))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return <AgentStatusPanel status={status} loading={loading} />;
}

function AITab() {
  const { data: aiSettings, refetch: refetchAi } = useGetAISettings();
  const updateAi = useUpdateAISettings();
  const [saving, setSaving] = useState(false);
  const [styleSaving, setStyleSaving] = useState(false);

  const s = aiSettings as any;
  const currentMode     = s?.agentMode      ?? "manual";
  const responseLength  = s?.responseLength ?? "normal";
  const formalityLevel  = s?.formalityLevel ?? "comercial";
  const useEmojis       = s?.useEmojis      ?? false;
  const signature       = s?.signature      ?? "";
  const maxWords        = s?.maxWords       ?? 0;
  const catalogLines: CatalogLine[] = s?.catalogLines ?? [];

  const [localSignature, setLocalSignature] = useState("");
  const [signatureReady, setSignatureReady] = useState(false);

  // Sync signature from server only on first load
  useEffect(() => {
    if (!signatureReady && s?.signature !== undefined) {
      setLocalSignature(s.signature ?? "");
      setSignatureReady(true);
    }
  }, [s, signatureReady]);

  const patchStyle = (patch: Record<string, unknown>) => {
    setStyleSaving(true);
    updateAi.mutate(
      { data: patch as any },
      { onSuccess: () => { refetchAi(); setStyleSaving(false); }, onError: () => setStyleSaving(false) }
    );
  };

  const handleModeSelect = (mode: string) => {
    setSaving(true);
    updateAi.mutate(
      { data: { agentMode: mode } as any },
      { onSuccess: () => { refetchAi(); setSaving(false); }, onError: () => setSaving(false) }
    );
  };

  const toggleCatalogLine = (name: string) => {
    const updated = catalogLines.map(l => l.name === name ? { ...l, enabled: !l.enabled } : l);
    patchStyle({ catalogLines: updated });
  };

  const addCatalogLine = (name: string) => {
    if (!name.trim() || catalogLines.some(l => l.name === name.trim())) return;
    patchStyle({ catalogLines: [...catalogLines, { name: name.trim(), enabled: true }] });
  };

  const removeCatalogLine = (name: string) => {
    patchStyle({ catalogLines: catalogLines.filter(l => l.name !== name) });
  };

  const [newLineName, setNewLineName] = useState("");

  return (
    <div className="space-y-6">

      {/* ── Agent mode ─────────────────────────────────────────────────────── */}
      <Card className="p-6 border-border shadow-sm space-y-5">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2 mb-1">
            <Bot className="w-5 h-5 text-primary" />Comportamiento del agente
          </h2>
          <p className="text-sm text-muted-foreground">
            Elegí cómo responde la IA a los mensajes entrantes de WhatsApp.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {AGENT_MODES.map(mode => {
            const isActive = currentMode === mode.value;
            return (
              <button
                key={mode.value}
                onClick={() => handleModeSelect(mode.value)}
                disabled={saving}
                className={`relative text-left p-4 rounded-xl border-2 transition-all focus:outline-none ${
                  isActive ? mode.activeColor : mode.color + " hover:border-muted-foreground/40"
                }`}
              >
                {mode.badge && (
                  <span className={`absolute top-3 right-3 text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                    isActive ? "bg-primary/20 text-primary" : "bg-muted text-muted-foreground"
                  }`}>
                    {mode.badge}
                  </span>
                )}
                <div className="text-2xl mb-2">{mode.icon}</div>
                <p className="font-bold text-sm mb-1">{mode.label}</p>
                <p className="text-xs text-muted-foreground leading-relaxed">{mode.desc}</p>
                {isActive && (
                  <div className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-primary">
                    <CheckCircle2 className="w-3.5 h-3.5" />Modo activo
                  </div>
                )}
              </button>
            );
          })}
        </div>

        <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-800 space-y-1">
          <p className="font-semibold flex items-center gap-1.5"><AlertCircle className="w-3.5 h-3.5" />Importante</p>
          <p>Los modos <strong>Solidario, Autónomo y Noche</strong> requieren que WhatsApp esté conectado para enviar mensajes reales.</p>
        </div>

        <AgentStatusPanelInline />
      </Card>

      {/* ── "Sin respuesta" delay ───────────────────────────────────────────── */}
      <Card className="p-6 border-border shadow-sm space-y-4">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2 mb-1">
            <Clock className="w-5 h-5 text-slate-500" />Etiqueta "Sin respuesta"
          </h2>
          <p className="text-sm text-muted-foreground">
            Tiempo de espera antes de marcar una conversación como <span className="font-semibold text-slate-600">Sin respuesta</span> después de que enviás un mensaje. Por defecto es inmediato.
          </p>
        </div>
        <div>
          <Label className="text-sm font-semibold mb-3 block">Tiempo de espera</Label>
          <div className="flex flex-wrap gap-2">
            {([
              { value: 0,   label: "Inmediato" },
              { value: 60,  label: "1 minuto" },
              { value: 180, label: "3 minutos" },
              { value: 300, label: "5 minutos" },
              { value: 600, label: "10 minutos" },
            ] as { value: number; label: string }[]).map(opt => {
              const active = (s?.unansweredDelaySeconds ?? 0) === opt.value;
              return (
                <button
                  key={opt.value}
                  onClick={() => patchStyle({ unansweredDelaySeconds: opt.value })}
                  disabled={styleSaving}
                  className={`px-4 py-2 rounded-lg text-sm font-medium border-2 transition-all ${
                    active
                      ? "border-slate-500 bg-slate-50 text-slate-700"
                      : "border-border bg-card hover:border-slate-400"
                  }`}
                >
                  {opt.label}
                  {active && <CheckCircle2 className="w-3 h-3 ml-1.5 inline text-slate-500" />}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground mt-2.5">
            Si el cliente responde antes de que se cumpla el tiempo, la etiqueta <em>no</em> se aplica.
          </p>
        </div>
      </Card>

      {/* ── Response style ─────────────────────────────────────────────────── */}
      <Card className="p-6 border-border shadow-sm space-y-6">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2 mb-1">
            <Sparkles className="w-5 h-5 text-primary" />Estilo de respuesta
          </h2>
          <p className="text-sm text-muted-foreground">
            Definí cómo escribe la IA — longitud, tono, emojis y firma automática.
          </p>
        </div>

        {/* Longitud */}
        <div>
          <Label className="text-sm font-semibold mb-3 block">Longitud de respuesta</Label>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            {RESPONSE_LENGTHS.map(opt => {
              const active = responseLength === opt.value;
              return (
                <button
                  key={opt.value}
                  onClick={() => patchStyle({ responseLength: opt.value })}
                  disabled={styleSaving}
                  className={`text-left p-3 rounded-lg border-2 transition-all text-xs ${
                    active
                      ? "border-primary bg-primary/5 text-primary"
                      : "border-border bg-card hover:border-primary/40"
                  }`}
                >
                  <p className="font-bold mb-0.5">{opt.label}</p>
                  <p className="text-muted-foreground leading-snug">{opt.desc}</p>
                  {active && <CheckCircle2 className="w-3 h-3 mt-1.5 text-primary" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Formalidad */}
        <div>
          <Label className="text-sm font-semibold mb-3 block">Nivel de formalidad</Label>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            {FORMALITY_LEVELS.map(opt => {
              const active = formalityLevel === opt.value;
              return (
                <button
                  key={opt.value}
                  onClick={() => patchStyle({ formalityLevel: opt.value })}
                  disabled={styleSaving}
                  className={`text-left p-3 rounded-lg border-2 transition-all text-xs ${
                    active
                      ? "border-primary bg-primary/5 text-primary"
                      : "border-border bg-card hover:border-primary/40"
                  }`}
                >
                  <p className="font-bold mb-0.5">{opt.label}</p>
                  <p className="text-muted-foreground leading-snug">{opt.desc}</p>
                  {active && <CheckCircle2 className="w-3 h-3 mt-1.5 text-primary" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Emojis + Max words */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex items-center justify-between p-4 rounded-lg border border-border bg-card">
            <div>
              <p className="text-sm font-semibold">Usar emojis</p>
              <p className="text-xs text-muted-foreground mt-0.5">Clientes industriales generalmente prefieren sin emojis</p>
            </div>
            <Switch
              checked={useEmojis}
              onCheckedChange={v => patchStyle({ useEmojis: v })}
              disabled={styleSaving}
            />
          </div>

          <div className="p-4 rounded-lg border border-border bg-card">
            <p className="text-sm font-semibold mb-2">Longitud máxima</p>
            <div className="flex flex-wrap gap-2">
              {MAX_WORDS_OPTIONS.map(opt => (
                <button
                  key={opt.value}
                  onClick={() => patchStyle({ maxWords: opt.value })}
                  disabled={styleSaving}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-all ${
                    maxWords === opt.value
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border hover:border-primary/40"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Firma */}
        <div>
          <Label className="text-sm font-semibold mb-1.5 block">Firma automática</Label>
          <p className="text-xs text-muted-foreground mb-2">Se agrega al final de cada respuesta de la IA. Dejá vacío para no usar.</p>
          <Textarea
            value={localSignature}
            onChange={e => setLocalSignature(e.target.value)}
            placeholder={"—\nNazareno\nCruzzolin Materiales Eléctricos"}
            rows={3}
            className="resize-none text-sm font-mono"
          />
          <div className="flex justify-end mt-2">
            <Button
              size="sm"
              variant="outline"
              disabled={styleSaving}
              onClick={() => patchStyle({ signature: localSignature })}
            >
              <Save className="w-3.5 h-3.5 mr-1.5" />Guardar firma
            </Button>
          </div>
        </div>
      </Card>

      {/* ── Catalog lines ──────────────────────────────────────────────────── */}
      <Card className="p-6 border-border shadow-sm space-y-4">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2 mb-1">
            <BookOpen className="w-5 h-5 text-primary" />Catálogo habilitado
          </h2>
          <p className="text-sm text-muted-foreground">
            La IA solo responderá sobre las líneas activas. Si te preguntan por algo desactivado, dirá que no la trabajan.
          </p>
        </div>

        <div className="space-y-2">
          {catalogLines.map(line => (
            <div key={line.name} className="flex items-center gap-3 p-3 rounded-lg border border-border bg-card group">
              <Switch
                checked={line.enabled}
                onCheckedChange={() => toggleCatalogLine(line.name)}
                disabled={styleSaving}
              />
              <span className={`text-sm flex-1 ${line.enabled ? "font-medium text-foreground" : "text-muted-foreground line-through"}`}>
                {line.name}
              </span>
              <button
                onClick={() => removeCatalogLine(line.name)}
                className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive transition-all p-1 rounded"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>

        {/* Add new line */}
        <div className="flex gap-2 pt-1">
          <Input
            placeholder="Nueva línea de producto (ej: Motores marinos)"
            value={newLineName}
            onChange={e => setNewLineName(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter") { addCatalogLine(newLineName); setNewLineName(""); } }}
            className="text-sm"
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => { addCatalogLine(newLineName); setNewLineName(""); }}
            disabled={!newLineName.trim() || styleSaving}
          >
            <Plus className="w-4 h-4" />
          </Button>
        </div>

        <div className="rounded-lg bg-blue-50 border border-blue-100 p-3 text-xs text-blue-800">
          <p className="font-semibold mb-1">¿Cómo funciona?</p>
          <p>Las líneas activas se inyectan en el prompt de la IA como una lista de permisos. Si un cliente pregunta "¿tienen IE4?" y está desactivado, la IA responde automáticamente "No contamos con esa línea actualmente."</p>
        </div>
      </Card>

    </div>
  );
}

// ─── Role Modal ────────────────────────────────────────────────────────────────
function RoleModal({ role, open, onClose, onSave }: { role: AiRole | null; open: boolean; onClose: () => void; onSave: () => void; }) {
  const [name, setName] = useState(""); const [description, setDescription] = useState("");
  const [personality, setPersonality] = useState(""); const [specialtiesRaw, setSpecialtiesRaw] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setName(role?.name || ""); setDescription(role?.description || "");
      setPersonality(role?.personality || ""); setSpecialtiesRaw(role?.specialties?.join(", ") || "");
    }
  }, [open, role]);

  const handleSave = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      const body = { name: name.trim(), description: description.trim(), personality: personality.trim(), specialties: specialtiesRaw.split(",").map(s => s.trim()).filter(Boolean) };
      if (role) await apiFetch(`/settings/roles/${role.id}`, { method: "PATCH", body: JSON.stringify(body) });
      else await apiFetch("/settings/roles", { method: "POST", body: JSON.stringify(body) });
      onSave(); onClose();
    } finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>{role ? "Editar rol" : "Nuevo rol"}</DialogTitle></DialogHeader>
        <div className="space-y-4 py-2">
          <div><Label className="mb-1.5 block">Nombre del rol *</Label><Input value={name} onChange={e => setName(e.target.value)} placeholder="Ej: Vendedor técnico" /></div>
          <div><Label className="mb-1.5 block">Descripción</Label><Input value={description} onChange={e => setDescription(e.target.value)} placeholder="Breve descripción del rol" /></div>
          <div>
            <Label className="mb-1.5 block">Personalidad / Instrucciones del sistema</Label>
            <Textarea value={personality} onChange={e => setPersonality(e.target.value)} placeholder="Sos un vendedor técnico con 20 años de experiencia en motores eléctricos Siemens…" rows={5} />
            <p className="text-xs text-muted-foreground mt-1">Este texto se usa como prompt del sistema para la IA.</p>
          </div>
          <div><Label className="mb-1.5 block">Especialidades</Label><Input value={specialtiesRaw} onChange={e => setSpecialtiesRaw(e.target.value)} placeholder="Motores eléctricos, Variadores, Reductores (separadas por coma)" /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={handleSave} disabled={saving || !name.trim()}>
            {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}Guardar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Role Docs Panel ──────────────────────────────────────────────────────────
function RoleDocsPanel({ role, onClose }: { role: AiRole; onClose: () => void }) {
  const { data: allDocs } = useListDocuments();
  const [roleDocs, setRoleDocs] = useState<RoleDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedDocId, setSelectedDocId] = useState<string>("");
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadRoleDocs = async () => {
    setLoading(true);
    try {
      const docs = await apiFetch(`/settings/roles/${role.id}/documents`);
      setRoleDocs(docs || []);
    } finally { setLoading(false); }
  };

  useEffect(() => { loadRoleDocs(); }, [role.id]);

  // Upload a new file → create document → assign to role
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      // Read as base64
      const base64: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = reader.result as string;
          // Strip the data:...;base64, prefix
          const comma = result.indexOf(",");
          resolve(comma >= 0 ? result.substring(comma + 1) : result);
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      const ext = file.name.split(".").pop()?.toLowerCase() || "bin";

      // Create document
      const doc = await apiFetch("/documents", {
        method: "POST",
        body: JSON.stringify({
          name: file.name,
          type: ext,
          size: file.size,
          content: base64,
          isBase64: true,
          category: "rol",
          description: `Documento para rol: ${role.name}`,
        }),
      });

      // Assign to this role
      await apiFetch(`/settings/roles/${role.id}/documents`, {
        method: "POST",
        body: JSON.stringify({ documentId: doc.id }),
      });

      loadRoleDocs();
    } catch (err) {
      console.error("Upload failed", err);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleAssign = async () => {
    if (!selectedDocId) return;
    await apiFetch(`/settings/roles/${role.id}/documents`, { method: "POST", body: JSON.stringify({ documentId: parseInt(selectedDocId) }) });
    setSelectedDocId("");
    loadRoleDocs();
  };

  const handleRemove = async (documentId: number) => {
    await apiFetch(`/settings/roles/${role.id}/documents/${documentId}`, { method: "DELETE" });
    loadRoleDocs();
  };

  const assignedIds = new Set(roleDocs.map(d => d.documentId));
  const availableDocs = (allDocs as any[] | undefined)?.filter(d => !assignedIds.has(d.id)) || [];

  function fmtSize(bytes: number) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  return (
    <div className="mt-4 p-4 bg-muted/30 rounded-xl border border-border space-y-4">
      <div className="flex items-center justify-between">
        <h4 className="font-semibold text-sm flex items-center gap-2">
          <FileText className="w-4 h-4 text-primary" />Documentos de contexto ({roleDocs.length})
        </h4>
        <Button variant="ghost" size="sm" onClick={onClose}><X className="w-4 h-4" /></Button>
      </div>
      <p className="text-xs text-muted-foreground">Los documentos asignados se inyectan como contexto cuando este rol está activo.</p>

      {loading ? (
        <div className="flex justify-center py-4"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
      ) : (
        <div className="space-y-2">
          {roleDocs.length === 0 && <p className="text-xs text-muted-foreground italic">Sin documentos asignados.</p>}
          {roleDocs.map(doc => (
            <div key={doc.id} className="flex items-center justify-between p-2.5 bg-background rounded-lg border border-border">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                <span className="text-xs font-medium truncate">{doc.name}</span>
                <Badge variant="outline" className="text-[10px] flex-shrink-0">{doc.type?.toUpperCase()}</Badge>
                {doc.size > 0 && <span className="text-[10px] text-muted-foreground flex-shrink-0">{fmtSize(doc.size)}</span>}
              </div>
              <Button variant="ghost" size="sm" onClick={() => handleRemove(doc.documentId)} className="text-destructive hover:text-destructive h-7 w-7 p-0">
                <X className="w-3.5 h-3.5" />
              </Button>
            </div>
          ))}
        </div>
      )}

      {/* Upload new file */}
      <div className="border-t border-border pt-3 space-y-3">
        <p className="text-xs font-medium text-muted-foreground">Subir nuevo archivo para este rol</p>
        <div className="flex gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.txt,.docx,.doc,.xlsx,.csv,.md"
            className="hidden"
            onChange={handleFileUpload}
          />
          <Button
            variant="outline"
            size="sm"
            className="flex-1"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
          >
            {uploading
              ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Subiendo…</>
              : <><Upload className="w-4 h-4 mr-2" />Subir archivo</>}
          </Button>
        </div>

        {/* Or assign existing */}
        {availableDocs.length > 0 && (
          <>
            <p className="text-xs text-muted-foreground text-center">— o vincular existente —</p>
            <div className="flex gap-2">
              <select
                value={selectedDocId}
                onChange={e => setSelectedDocId(e.target.value)}
                className="flex-1 text-xs border border-border rounded-lg px-3 py-2 bg-background focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="">— Seleccionar documento —</option>
                {availableDocs.map((d: any) => <option key={d.id} value={String(d.id)}>{d.name}</option>)}
              </select>
              <Button size="sm" onClick={handleAssign} disabled={!selectedDocId}>Vincular</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ─── Roles Tab ─────────────────────────────────────────────────────────────────
function RolesTab() {
  const { data: rolesData, refetch } = useListAIRoles();
  const roles = (rolesData as AiRole[] | undefined) ?? [];
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<AiRole | null>(null);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [expandedDocs, setExpandedDocs] = useState<number | null>(null);
  const activeCount = roles.filter(r => r.active).length;

  const handleToggleActive = async (role: AiRole) => {
    setTogglingId(role.id);
    try {
      const result = await apiFetch(`/settings/roles/${role.id}/toggle-active`, { method: "POST" });
      // If we got a 409 (last active role), show the error
      if (!result) { refetch(); return; }
      refetch();
    } catch (e: any) {
      alert(e.message || "No se pudo cambiar el estado del rol");
    } finally { setTogglingId(null); }
  };

  const handleDelete = async (id: number) => {
    if (!confirm("¿Eliminar este rol? Esta acción no se puede deshacer.")) return;
    setDeletingId(id);
    try { await apiFetch(`/settings/roles/${id}`, { method: "DELETE" }); refetch(); }
    finally { setDeletingId(null); }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {activeCount === 0 ? "Sin roles activos — la IA usará comportamiento por defecto." : `${activeCount} rol${activeCount > 1 ? "es" : ""} activo${activeCount > 1 ? "s" : ""} — los prompts se combinan.`}
        </p>
        <Button onClick={() => { setEditingRole(null); setModalOpen(true); }}>
          <Plus className="w-4 h-4 mr-2" />Nuevo rol
        </Button>
      </div>

      {roles.map(role => (
        <Card key={role.id} className={`p-5 border transition-all ${role.active ? "border-primary ring-1 ring-primary/30 bg-primary/[0.02]" : "border-border"}`}>
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <h3 className="font-bold text-base">{role.name}</h3>
                {role.isDefault && <Badge variant="outline" className="text-[10px]">Default</Badge>}
              </div>
              <p className="text-sm text-muted-foreground mb-3">{role.description}</p>
              {role.specialties?.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {role.specialties.map(s => <Badge key={s} variant="outline" className="text-xs bg-muted">{s}</Badge>)}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <button
                onClick={() => handleToggleActive(role)}
                disabled={togglingId === role.id}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors border ${role.active ? "bg-primary text-primary-foreground border-primary hover:bg-primary/90" : "bg-muted text-muted-foreground border-border hover:bg-accent"}`}
              >
                {togglingId === role.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : role.active ? <ToggleRight className="w-3.5 h-3.5" /> : <ToggleLeft className="w-3.5 h-3.5" />}
                {role.active ? "Activo" : "Inactivo"}
              </button>
              <Button variant="outline" size="sm" onClick={() => setExpandedDocs(expandedDocs === role.id ? null : role.id)} className="h-8">
                <FileText className="w-3.5 h-3.5 mr-1" />Docs
                {expandedDocs === role.id ? <ChevronUp className="w-3 h-3 ml-1" /> : <ChevronDown className="w-3 h-3 ml-1" />}
              </Button>
              <Button variant="outline" size="sm" onClick={() => { setEditingRole(role); setModalOpen(true); }} className="h-8 w-8 p-0"><Pencil className="w-3.5 h-3.5" /></Button>
              {!role.isDefault && (
                <Button variant="outline" size="sm" onClick={() => handleDelete(role.id)} disabled={deletingId === role.id} className="h-8 w-8 p-0 text-destructive hover:text-destructive border-destructive/30 hover:bg-destructive/10">
                  {deletingId === role.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                </Button>
              )}
            </div>
          </div>
          {expandedDocs === role.id && <RoleDocsPanel role={role} onClose={() => setExpandedDocs(null)} />}
        </Card>
      ))}

      {roles.length === 0 && (
        <div className="text-center py-12 text-muted-foreground border-2 border-dashed border-border rounded-xl">
          <Bot className="w-10 h-10 mx-auto mb-3 opacity-40" />
          <p className="font-medium">No hay roles configurados</p>
          <p className="text-sm mt-1">Creá un rol para personalizar el comportamiento de la IA.</p>
          <Button className="mt-4" onClick={() => { setEditingRole(null); setModalOpen(true); }}><Plus className="w-4 h-4 mr-2" />Crear primer rol</Button>
        </div>
      )}

      <RoleModal role={editingRole} open={modalOpen} onClose={() => setModalOpen(false)} onSave={() => refetch()} />
    </div>
  );
}

// ─── Generic Policy Edit Modal ────────────────────────────────────────────────
function PolicyEditModal({ policy, endpoint, title, onClose, onSaved }: {
  policy: RestrictionPolicy | PriorityPolicy;
  endpoint: string;
  title: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [text, setText] = useState(policy.rule);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!text.trim()) return;
    setSaving(true);
    try {
      await apiFetch(`${endpoint}/${policy.id}`, { method: "PATCH", body: JSON.stringify({ rule: text.trim() }) });
      onSaved();
      onClose();
    } finally { setSaving(false); }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <div className="py-2">
          <Label className="mb-2 block">Regla</Label>
          <Textarea value={text} onChange={e => setText(e.target.value)} rows={4} autoFocus />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={handleSave} disabled={!text.trim() || saving}>
            {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}Guardar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Generic Policy List ────────────────────────────────────────────────────
function PolicyList({ endpoint, items, loading, onToggle, onEdit, onDelete }: {
  endpoint: string;
  items: (RestrictionPolicy | PriorityPolicy)[];
  loading: boolean;
  onToggle: (p: RestrictionPolicy | PriorityPolicy) => void;
  onEdit: (p: RestrictionPolicy | PriorityPolicy) => void;
  onDelete: (id: number) => void;
}) {
  if (loading) return <div className="flex justify-center py-6"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;
  if (items.length === 0) return <p className="text-sm text-muted-foreground italic text-center py-4">Sin reglas configuradas. Agregá una abajo.</p>;
  return (
    <div className="space-y-3 mb-4">
      {items.map(p => (
        <div key={p.id} className={`flex items-center gap-3 p-3.5 rounded-xl border transition-colors ${p.enabled ? "bg-background border-border" : "bg-muted/30 border-border opacity-60"}`}>
          <Switch checked={p.enabled} onCheckedChange={() => onToggle(p)} className="flex-shrink-0" />
          <p className="flex-1 text-sm min-w-0">{p.rule}</p>
          <div className="flex gap-1 flex-shrink-0">
            <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => onEdit(p)}>
              <Pencil className="w-3.5 h-3.5" />
            </Button>
            <Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-destructive hover:text-destructive hover:bg-destructive/10" onClick={() => onDelete(p.id)}>
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── Policies Tab ─────────────────────────────────────────────────────────────
function PoliciesTab() {
  // Restriction policies
  const [restrictions, setRestrictions] = useState<RestrictionPolicy[]>([]);
  const [loadingR, setLoadingR] = useState(true);
  const [newRestriction, setNewRestriction] = useState("");
  const [savingR, setSavingR] = useState(false);
  const [editingR, setEditingR] = useState<RestrictionPolicy | null>(null);

  // Priority policies
  const [priorities, setPriorities] = useState<PriorityPolicy[]>([]);
  const [loadingP, setLoadingP] = useState(true);
  const [newPriority, setNewPriority] = useState("");
  const [savingP, setSavingP] = useState(false);
  const [editingP, setEditingP] = useState<PriorityPolicy | null>(null);

  const loadRestrictions = async () => {
    setLoadingR(true);
    try { setRestrictions(await apiFetch("/settings/policies") || []); }
    finally { setLoadingR(false); }
  };
  const loadPriorities = async () => {
    setLoadingP(true);
    try { setPriorities(await apiFetch("/settings/priority-policies") || []); }
    finally { setLoadingP(false); }
  };

  useEffect(() => { loadRestrictions(); loadPriorities(); }, []);

  // Restriction handlers
  const addRestriction = async () => {
    if (!newRestriction.trim()) return;
    setSavingR(true);
    try { await apiFetch("/settings/policies", { method: "POST", body: JSON.stringify({ rule: newRestriction.trim(), enabled: true }) }); setNewRestriction(""); loadRestrictions(); }
    finally { setSavingR(false); }
  };
  const toggleRestriction = async (p: RestrictionPolicy | PriorityPolicy) => {
    await apiFetch(`/settings/policies/${p.id}`, { method: "PATCH", body: JSON.stringify({ enabled: !p.enabled }) });
    loadRestrictions();
  };
  const deleteRestriction = async (id: number) => {
    if (!confirm("¿Eliminar esta restricción?")) return;
    await apiFetch(`/settings/policies/${id}`, { method: "DELETE" });
    loadRestrictions();
  };

  // Priority handlers
  const addPriority = async () => {
    if (!newPriority.trim()) return;
    setSavingP(true);
    try { await apiFetch("/settings/priority-policies", { method: "POST", body: JSON.stringify({ rule: newPriority.trim(), enabled: true }) }); setNewPriority(""); loadPriorities(); }
    finally { setSavingP(false); }
  };
  const togglePriority = async (p: RestrictionPolicy | PriorityPolicy) => {
    await apiFetch(`/settings/priority-policies/${p.id}`, { method: "PATCH", body: JSON.stringify({ enabled: !p.enabled }) });
    loadPriorities();
  };
  const deletePriority = async (id: number) => {
    if (!confirm("¿Eliminar esta política de prioridad?")) return;
    await apiFetch(`/settings/priority-policies/${id}`, { method: "DELETE" });
    loadPriorities();
  };

  return (
    <div className="space-y-6">

      {/* ── Políticas de PRIORIDAD ── */}
      <Card className="p-6 border-border shadow-sm">
        <div className="mb-5">
          <h2 className="text-xl font-bold flex items-center gap-2 mb-1">
            <Zap className="w-5 h-5 text-amber-500" />Políticas de prioridad al responder
          </h2>
          <p className="text-sm text-muted-foreground">
            Acciones o preguntas que la IA <strong>siempre debe incluir</strong> en cada respuesta.
            Ej: pedir CUIT, confirmar nombre, preguntar por urgencia.
          </p>
        </div>

        <div className="mb-4 p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 space-y-1">
          <p className="font-semibold">Ideas de políticas de prioridad</p>
          {["Siempre pedir el CUIT antes de emitir una cotización formal.",
            "Preguntar siempre el nombre completo del interlocutor.",
            "Confirmar si la consulta es urgente o puede esperar.",
            "Preguntar el nombre de la empresa del cliente."].map((tip, i) => (
            <button key={i} className="flex items-center gap-1.5 w-full text-left hover:text-amber-900 transition-colors" onClick={() => setNewPriority(tip)}>
              <ChevronRight className="w-3 h-3 flex-shrink-0" />{tip}
            </button>
          ))}
        </div>

        <PolicyList
          endpoint="/settings/priority-policies"
          items={priorities}
          loading={loadingP}
          onToggle={togglePriority}
          onEdit={p => setEditingP(p as PriorityPolicy)}
          onDelete={deletePriority}
        />

        <div className="flex gap-2">
          <Input
            value={newPriority}
            onChange={e => setNewPriority(e.target.value)}
            placeholder="Ej: Siempre pedir el CUIT antes de cotizar"
            onKeyDown={e => { if (e.key === "Enter") addPriority(); }}
            className="flex-1"
          />
          <Button onClick={addPriority} disabled={!newPriority.trim() || savingP}>
            {savingP ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            Agregar
          </Button>
        </div>
      </Card>

      {/* ── Políticas de RESTRICCIÓN ── */}
      <Card className="p-6 border-border shadow-sm">
        <div className="mb-5">
          <h2 className="text-xl font-bold flex items-center gap-2 mb-1">
            <ShieldAlert className="w-5 h-5 text-primary" />Políticas de restricción
          </h2>
          <p className="text-sm text-muted-foreground">
            Reglas que la IA <strong>nunca puede saltear</strong>. Se inyectan como prohibiciones absolutas.
          </p>
        </div>

        {/* Built-in rules */}
        <div className="mb-5 p-4 bg-muted/30 rounded-xl border border-border">
          <p className="text-xs font-semibold text-muted-foreground mb-3 uppercase tracking-wide">Reglas base (no editables)</p>
          <div className="space-y-2">
            {[
              "Nunca inventar precios que no estén en la información proporcionada.",
              "Nunca prometer fechas de entrega sin confirmar stock.",
              "Si hay dudas, pedir más información al cliente.",
              "Responder siempre de forma profesional y concisa.",
            ].map((rule, i) => (
              <div key={i} className="flex items-center gap-3">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0" />
                <span className="text-sm">{rule}</span>
              </div>
            ))}
          </div>
        </div>

        <p className="text-sm font-semibold mb-3">Restricciones personalizadas</p>
        <PolicyList
          endpoint="/settings/policies"
          items={restrictions}
          loading={loadingR}
          onToggle={toggleRestriction}
          onEdit={p => setEditingR(p as RestrictionPolicy)}
          onDelete={deleteRestriction}
        />

        <div className="flex gap-2">
          <Input
            value={newRestriction}
            onChange={e => setNewRestriction(e.target.value)}
            placeholder="Ej: No hablar de precios de competidores"
            onKeyDown={e => { if (e.key === "Enter") addRestriction(); }}
            className="flex-1"
          />
          <Button onClick={addRestriction} disabled={!newRestriction.trim() || savingR}>
            {savingR ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            Agregar
          </Button>
        </div>
      </Card>

      {/* Edit modals */}
      {editingR && (
        <PolicyEditModal
          policy={editingR}
          endpoint="/settings/policies"
          title="Editar restricción"
          onClose={() => setEditingR(null)}
          onSaved={loadRestrictions}
        />
      )}
      {editingP && (
        <PolicyEditModal
          policy={editingP}
          endpoint="/settings/priority-policies"
          title="Editar política de prioridad"
          onClose={() => setEditingP(null)}
          onSaved={loadPriorities}
        />
      )}
    </div>
  );
}

// ─── Catalog Policy Tab ───────────────────────────────────────────────────────

interface CatalogPolicy {
  detailLevel: "brief" | "standard" | "detailed" | "technical_full";
  showFrame: boolean;
  showRpm: boolean;
  showCurrent: boolean;
  showPowerFactor: boolean;
  showEfficiency: boolean;
  showWeight: boolean;
  showMounting: boolean;
  showOrderCode: boolean;
  showTension: boolean;
  showBearings: boolean;
  showShaftDiameter: boolean;
}

const DEFAULT_POLICY: CatalogPolicy = {
  detailLevel: "standard",
  showFrame: true,
  showRpm: true,
  showCurrent: true,
  showPowerFactor: false,
  showEfficiency: true,
  showWeight: false,
  showMounting: false,
  showOrderCode: false,
  showTension: false,
  showBearings: false,
  showShaftDiameter: false,
};

const LEVEL_LABELS: Record<CatalogPolicy["detailLevel"], { label: string; desc: string }> = {
  brief:         { label: "Breve",    desc: "Solo datos clave: frame, velocidad y corriente." },
  standard:      { label: "Estándar", desc: "Datos eléctricos y mecánicos principales. (Recomendado)" },
  detailed:      { label: "Detallado","desc": "Incluye tensión, montaje, diámetro de eje." },
  technical_full:{ label: "Técnico completo", desc: "Todos los datos: rodamientos, código de pedido, temperatura y altitud." },
};

const LEVEL_PRESETS: Record<CatalogPolicy["detailLevel"], Partial<CatalogPolicy>> = {
  brief:         { showFrame: true,  showRpm: true,  showCurrent: false, showPowerFactor: false, showEfficiency: false, showWeight: false, showMounting: false, showOrderCode: false, showTension: false, showBearings: false, showShaftDiameter: false },
  standard:      { showFrame: true,  showRpm: true,  showCurrent: true,  showPowerFactor: false, showEfficiency: true,  showWeight: false, showMounting: false, showOrderCode: false, showTension: false, showBearings: false, showShaftDiameter: false },
  detailed:      { showFrame: true,  showRpm: true,  showCurrent: true,  showPowerFactor: true,  showEfficiency: true,  showWeight: true,  showMounting: true,  showOrderCode: false, showTension: true,  showBearings: false, showShaftDiameter: true  },
  technical_full:{ showFrame: true,  showRpm: true,  showCurrent: true,  showPowerFactor: true,  showEfficiency: true,  showWeight: true,  showMounting: true,  showOrderCode: true,  showTension: true,  showBearings: true,  showShaftDiameter: true  },
};

function CatalogPolicyTab() {
  const [policy, setPolicy] = useState<CatalogPolicy>(DEFAULT_POLICY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    apiFetch("/settings/catalog-policy").then(data => {
      if (data && typeof data === "object") setPolicy({ ...DEFAULT_POLICY, ...data });
    }).finally(() => setLoading(false));
  }, []);

  const handleLevelChange = (level: CatalogPolicy["detailLevel"]) => {
    setPolicy(p => ({ ...p, detailLevel: level, ...LEVEL_PRESETS[level] }));
    setSaved(false);
  };

  const handleToggle = (field: keyof CatalogPolicy) => {
    setPolicy(p => ({ ...p, [field]: !p[field] }));
    setSaved(false);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await apiFetch("/settings/catalog-policy", { method: "PATCH", body: JSON.stringify(policy) });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } finally { setSaving(false); }
  };

  const fieldToggle = (field: keyof CatalogPolicy, label: string, desc: string) => (
    <div key={field} className="flex items-center justify-between p-3 rounded-lg border border-border bg-background">
      <div>
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-muted-foreground">{desc}</p>
      </div>
      <Switch
        checked={!!policy[field]}
        onCheckedChange={() => handleToggle(field)}
      />
    </div>
  );

  if (loading) return <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;

  return (
    <div className="space-y-6">
      {/* Header */}
      <Card className="p-6 border-border shadow-sm">
        <div className="mb-5">
          <h2 className="text-xl font-bold flex items-center gap-2 mb-1">
            <BookOpen className="w-5 h-5 text-primary" />
            Catálogo de Motores SIMOTICS GP
          </h2>
          <p className="text-sm text-muted-foreground">
            Base de conocimiento pre-cargada con datos técnicos oficiales de motores Siemens/Innomotics
            desde 0,18 kW a 250 kW en 2, 4, 6 y 8 polos. Configurá qué información incluir en las respuestas.
          </p>
        </div>

        {/* Coverage summary */}
        <div className="grid grid-cols-4 gap-3 mb-6">
          {[
            { label: "4 polos", val: "27 modelos", sub: "1500 rpm sinc." },
            { label: "2 polos", val: "25 modelos", sub: "3000 rpm sinc." },
            { label: "6 polos", val: "23 modelos", sub: "1000 rpm sinc." },
            { label: "8 polos", val: "20 modelos", sub: "750 rpm sinc." },
          ].map(item => (
            <div key={item.label} className="text-center p-3 bg-primary/5 rounded-xl border border-primary/10">
              <p className="text-xs text-muted-foreground">{item.label}</p>
              <p className="font-bold text-sm text-primary">{item.val}</p>
              <p className="text-xs text-muted-foreground">{item.sub}</p>
            </div>
          ))}
        </div>

        {/* Detail level selector */}
        <div className="mb-6">
          <p className="text-sm font-semibold mb-3">Nivel de detalle en las respuestas</p>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {(Object.entries(LEVEL_LABELS) as [CatalogPolicy["detailLevel"], typeof LEVEL_LABELS[keyof typeof LEVEL_LABELS]][]).map(([key, { label, desc }]) => (
              <button
                key={key}
                onClick={() => handleLevelChange(key)}
                className={`p-3 rounded-xl border text-left transition-all ${
                  policy.detailLevel === key
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-background hover:border-primary/50"
                }`}
              >
                <p className="text-sm font-semibold">{label}</p>
                <p className="text-xs text-muted-foreground mt-0.5 leading-tight">{desc}</p>
              </button>
            ))}
          </div>
        </div>

        {/* Field toggles */}
        <div className="mb-5">
          <p className="text-sm font-semibold mb-3">Campos incluidos en la respuesta</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {fieldToggle("showFrame",        "Tamaño constructivo (Frame IEC)", "Ej: Frame 132M, altura de eje 132 mm")}
            {fieldToggle("showRpm",           "Velocidad nominal (rpm)",        "Velocidad a 50 Hz en condiciones nominales")}
            {fieldToggle("showCurrent",       "Corriente nominal (A @ 400 V)",  "Corriente de plena carga a 400 V")}
            {fieldToggle("showEfficiency",    "Rendimiento IE3 (%)",            "Eficiencia según IEC 60034-30-1")}
            {fieldToggle("showPowerFactor",   "Factor de potencia (cos φ)",     "Factor de potencia a plena carga")}
            {fieldToggle("showWeight",        "Peso aproximado (kg)",           "Peso del motor sin opciones adicionales")}
            {fieldToggle("showTension",       "Tensión de alimentación",        "Ej: 400/690 V Δ/Y (50 Hz)")}
            {fieldToggle("showMounting",      "Tipos de montaje",               "Ej: B3, B5, B14, B35")}
            {fieldToggle("showShaftDiameter", "Diámetro del eje (mm)",          "Diámetro del eje de accionamiento")}
            {fieldToggle("showBearings",      "Rodamientos DE / NDE",           "Referencias SKF de rodamientos")}
            {fieldToggle("showOrderCode",     "Código de familia Siemens",      "Patrón base del código de pedido 1LE1xxx")}
          </div>
        </div>

        {/* Save button */}
        <div className="flex items-center gap-3">
          <Button onClick={handleSave} disabled={saving} className="gap-2">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {saving ? "Guardando…" : "Guardar configuración"}
          </Button>
          {saved && (
            <span className="flex items-center gap-1.5 text-sm text-emerald-600">
              <CheckCircle2 className="w-4 h-4" /> Guardado
            </span>
          )}
        </div>
      </Card>

      {/* How it works */}
      <Card className="p-6 border-border shadow-sm">
        <h3 className="font-semibold mb-3 text-sm">Cómo funciona</h3>
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>📋 <strong>Consulta base de conocimiento:</strong> cuando un cliente menciona potencia (HP/kW) o polos, el sistema busca automáticamente en la base de 95 motores pre-cargada.</p>
          <p>📄 <strong>Catálogo PDF cargado:</strong> si subís el catálogo completo al rol de Especialista Motores, el sistema lo usa como complemento. Usá "Re-extraer con IA" si el PDF es una imagen escaneada.</p>
          <p>🎯 <strong>Búsqueda inteligente:</strong> si no existe el HP exacto, devuelve el motor más cercano con una aclaración automática.</p>
        </div>
      </Card>
    </div>
  );
}

// ─── Test Conversation Tab ────────────────────────────────────────────────────

interface TestMsg {
  id: number;
  direction: "inbound" | "outbound";
  content: string;
  sentAt: string;
  aiGenerated?: boolean;
}

interface AiResult {
  suggestion: string;
  reasoning: string;
  taskSuggestions: string[];
  urgencyLevel: string;
  matchedRole: string | null;
  docExcerpt: string | null;
  noSpecialist: boolean;
}

function TestAiSuggestionPanel({ result, onUse, onClose }: {
  result: AiResult; onUse: (text: string) => void; onClose: () => void;
}) {
  return (
    <div className="mx-3 mb-2 rounded-xl border border-primary/30 bg-primary/5 p-3 space-y-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Bot className="w-4 h-4 text-primary" />
          <span className="text-sm font-semibold text-primary">Asistente IA</span>
          {result.matchedRole && (
            <span className="text-[10px] bg-primary/10 text-primary px-2 py-0.5 rounded-full font-medium">
              {result.matchedRole}
            </span>
          )}
          {result.urgencyLevel === "high" && (
            <span className="text-[10px] bg-red-100 text-red-600 px-2 py-0.5 rounded-full font-medium flex items-center gap-1">
              <Zap className="w-2.5 h-2.5" />Urgente
            </span>
          )}
        </div>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground p-1 rounded">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {result.noSpecialist && (
        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          {result.reasoning}
        </p>
      )}

      {result.docExcerpt && (
        <div className="text-[11px] text-blue-700 bg-blue-50 border border-blue-100 rounded-lg px-3 py-2 font-mono leading-relaxed">
          {result.docExcerpt}
        </div>
      )}

      {result.suggestion && (
        <div className="text-sm bg-background border border-border rounded-lg px-3 py-2 whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto">
          {result.suggestion}
        </div>
      )}

      {result.taskSuggestions?.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {result.taskSuggestions.map((t, i) => (
            <span key={i} className="text-[10px] bg-muted border border-border px-2 py-0.5 rounded-full text-muted-foreground">
              ✓ {t}
            </span>
          ))}
        </div>
      )}

      {result.suggestion && (
        <div className="flex gap-2 pt-1">
          <Button size="sm" className="text-xs h-7 gap-1.5" onClick={() => onUse(result.suggestion)}>
            <Send className="w-3 h-3" />Usar como respuesta
          </Button>
          <Button size="sm" variant="ghost" className="text-xs h-7" onClick={onClose}>
            Descartar
          </Button>
        </div>
      )}

      {!result.noSpecialist && result.reasoning && (
        <p className="text-[10px] text-muted-foreground italic border-t border-border pt-1.5">{result.reasoning}</p>
      )}
    </div>
  );
}

// ── Agent Status Panel ─────────────────────────────────────────────────────────
interface AgentInfo { id: number; name: string; provider: string; }
interface AgentStatusData { totalAgents: number; activeAgents: AgentInfo[]; hasValidProvider: boolean; }

function AgentStatusPanel({ status, loading }: { status: AgentStatusData | null; loading: boolean }) {
  if (loading) {
    return (
      <div className="rounded-xl border border-border bg-muted/30 p-3 flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="w-3.5 h-3.5 animate-spin" />Verificando agentes…
      </div>
    );
  }
  if (!status) return null;

  const { totalAgents, activeAgents, hasValidProvider } = status;

  // No agents at all
  if (totalAgents === 0) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-3 space-y-1 text-xs">
        <p className="font-semibold text-red-700 flex items-center gap-1.5">
          <span className="text-sm">🔴</span>Estado de Agentes IA
        </p>
        <p className="text-red-600">No hay agentes IA creados.</p>
        <p className="text-red-500">Las consultas de prueba no generarán respuestas hasta crear y activar al menos un agente.</p>
      </div>
    );
  }

  // Agents exist but none active (or provider invalid)
  if (activeAgents.length === 0 || !hasValidProvider) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-1 text-xs">
        <p className="font-semibold text-amber-700 flex items-center gap-1.5">
          <span className="text-sm">🟡</span>Estado de Agentes IA
        </p>
        <p className="text-amber-700">Agentes registrados: <strong>{totalAgents}</strong> — Activos: <strong>0</strong></p>
        {!hasValidProvider && <p className="text-amber-600">Proveedor IA no configurado.</p>}
        <p className="text-amber-600">Las consultas de prueba no generarán respuestas hasta activar al menos un agente.</p>
      </div>
    );
  }

  // One or more active agents
  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 space-y-1.5 text-xs">
      <p className="font-semibold text-emerald-700 flex items-center gap-1.5">
        <span className="text-sm">🟢</span>Estado de Agentes IA — {activeAgents.length === 1 ? "Agente activo" : `${activeAgents.length} agentes activos`}
      </p>
      <ul className="space-y-0.5">
        {activeAgents.map(a => (
          <li key={a.id} className="flex items-center gap-1.5 text-emerald-800">
            <Bot className="w-3 h-3 flex-shrink-0" />
            <span className="font-medium">{a.name}</span>
            <span className="text-emerald-600 capitalize">({a.provider})</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TestConversationTab() {
  // Setup state
  const [setupName, setSetupName] = useState("Cliente Test");
  const [setupPhone, setSetupPhone] = useState("5491100000000");

  // Conversation state
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [contactName, setContactName] = useState("");
  const [messages, setMessages] = useState<TestMsg[]>([]);

  // Input state
  const [clientMsg, setClientMsg] = useState("");   // simulates inbound
  const [replyText, setReplyText] = useState("");   // outbound reply

  // AI state
  const [aiResult, setAiResult] = useState<AiResult | null>(null);
  const [analysis, setAnalysis] = useState<any>(null);

  // Loading states
  const [sending, setSending] = useState(false);
  const [replying, setReplying] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [autoReplied, setAutoReplied] = useState(false);

  // Current agent mode (for display)
  const { data: aiSettings } = useGetAISettings();
  const agentMode = (aiSettings as any)?.agentMode ?? "manual";
  const isAutoMode = agentMode !== "manual";

  // Agent status panel
  const [agentStatus, setAgentStatus] = useState<AgentStatusData | null>(null);
  const [agentStatusLoading, setAgentStatusLoading] = useState(true);

  const fetchAgentStatus = useCallback(async () => {
    try {
      const data = await apiFetch("/conversations/test/agents-status");
      setAgentStatus(data);
    } catch { /* non-fatal */ } finally {
      setAgentStatusLoading(false);
    }
  }, []);

  useEffect(() => { fetchAgentStatus(); }, [fetchAgentStatus]);

  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const fetchMessages = async (convId: number) => {
    try {
      const data = await apiFetch(`/conversations/${convId}`);
      setMessages((data.messages ?? []).map((m: any) => ({ ...m })));
    } catch { /* ignore */ }
  };

  // ── Send as client (inbound) ────────────────────────────────────────────────
  // The test endpoint only auto-replies when an active agent with a valid
  // provider is configured. If skipped=true we just show the user message.
  const handleClientSend = async () => {
    if (!clientMsg.trim()) return;
    setSending(true);
    setAiResult(null);
    setAutoReplied(false);
    try {
      const data = await apiFetch("/conversations/test/inbound", {
        method: "POST",
        body: JSON.stringify({
          name: conversationId ? undefined : setupName,
          phone: conversationId ? undefined : setupPhone,
          content: clientMsg.trim(),
          conversationId: conversationId ?? undefined,
        }),
      });
      const convId = data.conversationId;
      setConversationId(convId);
      setContactName(data.contactName ?? setupName);
      setClientMsg("");
      await fetchMessages(convId);
      if (data.autoReply) setAutoReplied(true);
      // Sync agent status from response (avoids an extra round-trip)
      if (typeof data.totalAgents === "number") {
        setAgentStatus({
          totalAgents: data.totalAgents,
          activeAgents: data.activeAgents ?? [],
          hasValidProvider: (data.activeAgents ?? []).length > 0,
        });
      }
    } catch (e: any) {
      alert("Error: " + e.message);
    } finally { setSending(false); }
  };

  // ── Send reply (outbound, no WA) ────────────────────────────────────────────
  const handleReply = async (text?: string, aiGenerated = false) => {
    const content = text ?? replyText;
    if (!content.trim() || !conversationId) return;
    setReplying(true);
    try {
      await apiFetch(`/conversations/${conversationId}/reply-local`, {
        method: "POST",
        body: JSON.stringify({ content: content.trim(), aiGenerated }),
      });
      setReplyText("");
      setAiResult(null);
      await fetchMessages(conversationId);
    } catch (e: any) {
      alert("Error: " + e.message);
    } finally { setReplying(false); }
  };

  // ── Get AI suggestion ────────────────────────────────────────────────────────
  const handleSuggest = async () => {
    if (!conversationId) return;
    setSuggesting(true);
    setAiResult(null);
    try {
      const result = await apiFetch(`/conversations/${conversationId}/suggest`, { method: "POST" });
      setAiResult(result);
    } catch (e: any) {
      alert("Error al sugerir: " + e.message);
    } finally { setSuggesting(false); }
  };

  // ── Analyze conversation ─────────────────────────────────────────────────────
  const handleAnalyze = async () => {
    if (!conversationId) return;
    setAnalyzing(true);
    setAnalysis(null);
    try {
      const result = await apiFetch(`/conversations/${conversationId}/analyze`, { method: "POST" });
      setAnalysis(result);
    } catch (e: any) {
      alert("Error al analizar: " + e.message);
    } finally { setAnalyzing(false); }
  };

  // ── Reset ───────────────────────────────────────────────────────────────────
  const handleReset = () => {
    setConversationId(null);
    setContactName("");
    setMessages([]);
    setClientMsg("");
    setReplyText("");
    setAiResult(null);
    setAnalysis(null);
  };

  // ── Setup phase (no conversation yet) ───────────────────────────────────────
  if (!conversationId) {
    return (
      <div className="space-y-4">
        <Card className="p-6 border-border shadow-sm">
          <div className="mb-5">
            <h2 className="text-xl font-bold flex items-center gap-2 mb-1">
              <FlaskConical className="w-5 h-5 text-primary" />
              Conversación de prueba
            </h2>
            <p className="text-sm text-muted-foreground">
              Simulá una conversación de WhatsApp para probar cómo responde el agente IA según el rol activo, los documentos cargados y la configuración actual. No requiere conexión a WhatsApp.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-5">
            <div>
              <Label className="text-sm mb-1.5 block">Nombre del contacto</Label>
              <Input
                value={setupName}
                onChange={e => setSetupName(e.target.value)}
                placeholder="Ej: Carlos Mendez"
              />
            </div>
            <div>
              <Label className="text-sm mb-1.5 block">Número (solo para emulación)</Label>
              <Input
                value={setupPhone}
                onChange={e => setSetupPhone(e.target.value)}
                placeholder="Ej: 5491155443322"
              />
            </div>
          </div>

          <div className="mb-4">
            <Label className="text-sm mb-1.5 block">Primer mensaje del cliente</Label>
            <div className="flex gap-2">
              <Textarea
                value={clientMsg}
                onChange={e => setClientMsg(e.target.value)}
                placeholder="Ej: Hola, necesito información sobre un motor 1HP 4 polos"
                rows={2}
                className="flex-1 resize-none"
                onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleClientSend(); } }}
              />
              <Button onClick={handleClientSend} disabled={!clientMsg.trim() || sending} className="self-end gap-2">
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <FlaskConical className="w-4 h-4" />}
                Iniciar prueba
              </Button>
            </div>
          </div>

          <AgentStatusPanel status={agentStatus} loading={agentStatusLoading} />

          <div className="rounded-xl bg-muted/40 border border-border p-4 space-y-1.5 text-sm text-muted-foreground">
            <p className="font-medium text-foreground text-xs mb-2">Qué podés probar</p>
            {[
              "Motor 1HP 4 polos — tamaño constructivo, corriente, rodamientos",
              "Lista de precios de un variador Siemens G120",
              "Consultas de productos que tenés en documentos subidos al rol",
              "Respuestas según el nivel de detalle configurado en Catálogo",
            ].map((tip, i) => (
              <button key={i} className="flex items-center gap-2 w-full text-left hover:text-foreground transition-colors" onClick={() => setClientMsg(tip)}>
                <ChevronRight className="w-3 h-3 flex-shrink-0 text-primary/60" />{tip}
              </button>
            ))}
          </div>
        </Card>
      </div>
    );
  }

  // ── Active chat phase ───────────────────────────────────────────────────────
  return (
    <div className="space-y-0 flex flex-col" style={{ height: "calc(100vh - 260px)", minHeight: "500px" }}>
      <Card className="flex flex-col overflow-hidden flex-1 border-border shadow-sm">

        {/* Header */}
        <div className="p-3 border-b border-border bg-card flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
              <User className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-bold text-sm truncate">{contactName}</h3>
                <span className="text-[10px] bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full font-medium border border-amber-200">
                  MODO PRUEBA
                </span>
                {isAutoMode && (
                  <span className="text-[10px] bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full font-medium border border-emerald-200 flex items-center gap-1">
                    <Bot className="w-2.5 h-2.5" />
                    {agentMode === "solidario" ? "Solidario" : agentMode === "autonomo" ? "Autónomo" : "Noche"} — auto-responde
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">Conversación de prueba — sin conexión WhatsApp</p>
            </div>
          </div>
          <div className="flex gap-1.5">
            <Button variant="outline" size="sm" onClick={handleSuggest} disabled={suggesting} className="text-xs h-8 gap-1.5">
              {suggesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bot className="w-3.5 h-3.5 text-primary" />}
              Sugerir IA
            </Button>
            <Button variant="outline" size="sm" onClick={handleAnalyze} disabled={analyzing} className="text-xs h-8 gap-1.5">
              {analyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-primary" />}
              Analizar
            </Button>
            <Button variant="ghost" size="sm" onClick={handleReset} className="text-xs h-8 gap-1.5 text-muted-foreground hover:text-foreground">
              <RotateCcw className="w-3.5 h-3.5" />Nueva prueba
            </Button>
          </div>
        </div>

        {/* Analysis result banner */}
        {analysis && (
          <div className="bg-primary/5 border-b border-primary/10 p-3 px-4 text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-primary flex items-center gap-1.5"><Sparkles className="w-3.5 h-3.5" />Análisis IA</span>
              <button onClick={() => setAnalysis(null)} className="text-muted-foreground hover:text-foreground"><X className="w-3.5 h-3.5" /></button>
            </div>
            {analysis.summary && <p className="text-foreground/80 leading-relaxed">{analysis.summary}</p>}
            <div className="flex flex-wrap gap-2 mt-1">
              {analysis.intent && <span className="bg-primary/10 text-primary px-2 py-0.5 rounded-full">Intención: {analysis.intent}</span>}
              {analysis.clientClassification && <span className="bg-muted px-2 py-0.5 rounded-full text-muted-foreground">Cliente: {analysis.clientClassification}</span>}
              {analysis.tasksCreated?.length > 0 && <span className="bg-green-50 text-green-700 border border-green-200 px-2 py-0.5 rounded-full">✓ {analysis.tasksCreated.length} tarea(s) creadas</span>}
            </div>
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 overflow-y-auto bg-[#F5F7FA] p-4">
          <div className="flex flex-col gap-3 max-w-3xl mx-auto">
            {messages.map(msg => {
              const isIn = msg.direction === "inbound";
              return (
                <div key={msg.id} className={`flex items-end gap-2 ${isIn ? "justify-start" : "justify-end"}`}>
                  <div className={`max-w-[78%] rounded-2xl px-4 py-2.5 shadow-sm ${isIn
                    ? "bg-white border border-border text-foreground rounded-tl-sm"
                    : "bg-primary text-primary-foreground rounded-tr-sm"}`}>
                    <p className="text-sm whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                    <div className={`text-[10px] mt-1.5 flex items-center gap-1.5 ${isIn ? "text-muted-foreground" : "text-primary-foreground/70"}`}>
                      {new Date(msg.sentAt).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}
                      {msg.aiGenerated && <><span>•</span><Bot className="w-3 h-3" /><span>IA</span></>}
                    </div>
                  </div>
                </div>
              );
            })}
            {messages.length === 0 && (
              <div className="text-center text-sm text-muted-foreground py-10">
                <MessageCircle className="w-10 h-10 mx-auto mb-3 opacity-30" />
                La conversación está vacía.
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        {/* AI Suggestion Panel */}
        {aiResult && (
          <TestAiSuggestionPanel
            result={aiResult}
            onUse={text => { setReplyText(text); setAiResult(null); }}
            onClose={() => setAiResult(null)}
          />
        )}

        {/* Reply area */}
        <div className="p-3 bg-card border-t border-border space-y-2">
          {/* Inbound simulation row */}
          <div className="flex gap-2 items-start">
            <div className="flex-shrink-0 mt-2">
              <span className="text-[10px] text-muted-foreground font-medium bg-muted px-1.5 py-0.5 rounded">CLIENTE</span>
            </div>
            <Textarea
              value={clientMsg}
              onChange={e => setClientMsg(e.target.value)}
              placeholder="Escribí como si fueras el cliente…"
              rows={1}
              className="flex-1 resize-none bg-white border-border text-sm min-h-[38px] max-h-24"
              onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleClientSend(); } }}
            />
            <Button variant="outline" size="sm" onClick={handleClientSend} disabled={!clientMsg.trim() || sending}
              className="self-end h-9 gap-1.5 border-muted-foreground/30 text-muted-foreground hover:text-foreground">
              {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              Enviar
            </Button>
          </div>

          {/* Outbound reply row */}
          <div className="flex gap-2 items-start">
            <Button variant="outline" size="icon" className="flex-shrink-0 mt-1 border-primary/50 text-primary hover:bg-primary/5 h-9 w-9"
              onClick={handleSuggest} disabled={suggesting} title="Pedir sugerencia al agente IA">
              {suggesting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bot className="w-4 h-4" />}
            </Button>
            <Textarea
              value={replyText}
              onChange={e => setReplyText(e.target.value)}
              placeholder="Escribí la respuesta del agente…"
              rows={1}
              className="flex-1 resize-none bg-muted/40 border-primary/20 text-sm min-h-[38px] max-h-24"
              onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleReply(); } }}
            />
            <Button size="sm" onClick={() => handleReply(undefined, false)} disabled={!replyText.trim() || replying}
              className="self-end h-9 gap-1.5">
              {replying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              Enviar
            </Button>
          </div>
        </div>

        {/* Agent status — always visible at the bottom of the chat card */}
        <div className="p-3 border-t border-border bg-card/50">
          <AgentStatusPanel status={agentStatus} loading={agentStatusLoading} />
        </div>
      </Card>
    </div>
  );
}

// ─── Fase 4.1/4.2: Sistema Tab ────────────────────────────────────────────────

interface SystemStats {
  totals: { calls: number; tokens: number };
  byEndpoint: { endpoint: string; totalCalls: number; totalTokens: number; promptTokens: number; completionTokens: number }[];
  dailyTotals: { day: string; totalTokens: number; totalCalls: number }[];
  waEvents: { time: string; event: string }[];
}

function SistemaTab() {
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [resetConfirm, setResetConfirm] = useState(false);
  const [resetInput, setResetInput] = useState("");
  const [resetKey, setResetKey] = useState("");
  const [resetWhatsApp, setResetWhatsApp] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetDone, setResetDone] = useState<string | null>(null);

  // ── Tag delay settings (same source as AITab) ─────────────────────────────
  const { data: aiSettings, refetch: refetchAiDelay } = useGetAISettings();
  const updateAI = useUpdateAISettings();
  const delaySaving = updateAI.isPending;

  const patchDelay = (patch: Record<string, unknown>) => {
    updateAI.mutate({ data: patch as any }, { onSuccess: () => refetchAiDelay() });
  };

  const load = async () => {
    setLoading(true); setErr(null);
    try {
      const d = await apiFetch("/system/stats");
      setStats(d);
    } catch (e: any) { setErr(e.message); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const handleResetDB = async () => {
    setResetting(true);
    try {
      const r = await fetch(`${API_BASE}/api/system/reset`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Key": resetKey,
        },
        body: JSON.stringify({ resetWhatsApp }),
      });
      if (!r.ok) throw new Error(await r.text());
      const res = r.status === 204 ? null : await r.json();
      setResetDone(res?.message ?? "Base de datos reseteada.");
      setResetConfirm(false);
      setResetInput("");
      setResetKey("");
      setResetWhatsApp(false);
    } catch (e: any) {
      alert("Error al resetear: " + e.message);
    } finally { setResetting(false); }
  };

  const ENDPOINT_LABELS: Record<string, string> = {
    generate_suggestion: "Auto-reply / Sugerir",
    suggest_reply: "Sugerir respuesta",
    analyze: "Analizar conversación",
    catalog_vision: "Visión PDF",
  };

  // ── Tag definitions (display only — behaviour is in the server) ──────────
  const TAG_DEFS = [
    {
      key: "waiting",
      label: "En espera",
      emoji: "⏳",
      dot: "bg-amber-400",
      badge: "border-amber-400 text-amber-700 bg-amber-50",
      trigger: "Llega un mensaje del cliente y vos no respondiste todavía.",
      clear: "Respondés vos (u operador), o se inicia una nueva conversación de tu lado.",
      auto: true,
    },
    {
      key: "unanswered",
      label: "Sin respuesta",
      emoji: "🔕",
      dot: "bg-slate-400",
      badge: "border-slate-400 text-slate-600 bg-slate-50",
      trigger: "Enviás un mensaje al cliente y él no respondió todavía.",
      clear: "El cliente responde. Si volvés a escribirle el contador se reinicia.",
      auto: true,
    },
    {
      key: "urgent",
      label: "Urgente",
      emoji: "🔴",
      dot: "bg-red-500",
      badge: "bg-red-500 text-white",
      trigger: "Detecta urgencia en el mensaje: parada, falla, urgente, ya, ahora…",
      triggerManual: "También se puede marcar manualmente.",
      clear: "Desactivado manualmente.",
      auto: false,
      aiAuto: true,
    },
    {
      key: "awaiting_quote",
      label: "Cotización",
      emoji: "💰",
      dot: "bg-blue-400",
      badge: "border-blue-400 text-blue-700 bg-blue-50",
      trigger: "Detecta pedido de precio o presupuesto: cotización, cuánto, valor…",
      triggerManual: "También se puede marcar manualmente.",
      clear: "Cambiado manualmente.",
      auto: false,
      aiAuto: true,
    },
    {
      key: "complaint",
      label: "Reclamo",
      emoji: "⚠️",
      dot: "bg-orange-400",
      badge: "border-orange-400 text-orange-700 bg-orange-50",
      trigger: "Detecta reclamos, problemas o pedidos de info técnica: manual, cómo, instalación…",
      triggerManual: "También se puede marcar manualmente.",
      clear: "Cambiado manualmente.",
      auto: false,
      aiAuto: true,
    },
    {
      key: "resolved",
      label: "Resuelto",
      emoji: "✅",
      dot: "bg-green-400",
      badge: "border-green-400 text-green-700 bg-green-50",
      trigger: "Al enviar una respuesta completa que cierra la consulta (adjunto, presupuesto enviado…).",
      triggerManual: "También se puede marcar manualmente.",
      clear: "Cambiado manualmente.",
      auto: false,
      aiAuto: true,
    },
  ] as const;

  const unansweredDelay = aiSettings?.unansweredDelaySeconds ?? 0;
  const waitingDelay = (aiSettings as any)?.waitingDelaySeconds ?? 0;
  const aiMode = (aiSettings as any)?.agentMode ?? "manual";
  const isAiActive = aiMode !== "manual";
  const tagAutomation = (aiSettings as any)?.tagAutomation ?? { urgent: true, awaiting_quote: true, complaint: true, resolved: true };
  const toggleTag = (key: string, value: boolean) => {
    updateAI.mutate({ data: { tagAutomation: { [key]: value } } as any }, { onSuccess: () => refetchAiDelay() });
  };

  // ── Master IA switch + fine-grained controls ──────────────────────────────
  const iaEnabled: boolean = (aiSettings as any)?.iaEnabled ?? true;
  const autoTaskEnabled: boolean = (aiSettings as any)?.autoTaskEnabled ?? true;
  const autoPipelineEnabled: boolean = (aiSettings as any)?.autoPipelineEnabled ?? true;
  const autoPipelineMinConfidence: "medium" | "high" = (aiSettings as any)?.autoPipelineMinConfidence ?? "medium";

  const patchIA = (patch: Record<string, unknown>) => {
    updateAI.mutate({ data: patch as any }, { onSuccess: () => refetchAiDelay() });
  };

  const UNANSWERED_OPTS = [
    { value: 0,   label: "Inmediato" },
    { value: 60,  label: "1 min" },
    { value: 180, label: "3 min" },
    { value: 300, label: "5 min" },
    { value: 600, label: "10 min" },
  ];
  const WAITING_OPTS = [
    { value: 0,  label: "Inmediato" },
    { value: 30, label: "30 seg" },
    { value: 60, label: "1 min" },
    { value: 180, label: "3 min" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-semibold flex items-center gap-2"><Server className="w-5 h-5 text-primary" />Sistema</h3>
          <p className="text-sm text-muted-foreground mt-0.5">Configuración de etiquetas, consumo de tokens IA y log de eventos.</p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          <RefreshCw className={`w-4 h-4 mr-2 ${loading ? "animate-spin" : ""}`} />Actualizar
        </Button>
      </div>

      {/* ── Switch maestro de IA ─────────────────────────────────────────────── */}
      <Card className={`p-5 border-2 shadow-sm transition-colors ${iaEnabled ? "border-emerald-400/60 bg-emerald-50/30" : "border-muted bg-muted/20"}`}>
        <div className="flex items-center gap-4">
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 transition-colors ${iaEnabled ? "bg-emerald-100 text-emerald-600" : "bg-muted text-muted-foreground"}`}>
            <Bot className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-base">Control de IA</span>
              <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full ${iaEnabled ? "bg-emerald-100 text-emerald-700" : "bg-muted text-muted-foreground"}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${iaEnabled ? "bg-emerald-500 animate-pulse" : "bg-muted-foreground"}`} />
                {iaEnabled ? "IA activa" : "IA desactivada"}
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
              {iaEnabled
                ? "La IA clasifica mensajes, crea etiquetas automáticas, tareas y oportunidades de Pipeline."
                : "IA desactivada — no se generan etiquetas automáticas, tareas ni oportunidades de Pipeline. Los timers En espera / Sin respuesta siguen activos."}
            </p>
          </div>
          <button
            onClick={() => patchIA({ iaEnabled: !iaEnabled })}
            disabled={updateAI.isPending}
            role="switch"
            aria-checked={iaEnabled}
            title={iaEnabled ? "Desactivar IA — click para apagar" : "Activar IA — click para encender"}
            className={`shrink-0 relative w-12 h-6 rounded-full transition-colors ${iaEnabled ? "bg-emerald-500" : "bg-muted-foreground/30"} disabled:opacity-60`}
          >
            <span className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white shadow transition-transform ${iaEnabled ? "translate-x-6" : "translate-x-0"}`} />
          </button>
        </div>
        {!iaEnabled && (
          <div className="mt-3 pt-3 border-t border-muted flex items-start gap-2 text-xs text-muted-foreground">
            <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5 text-amber-500" />
            <span>Las etiquetas manuales, las respuestas manuales del operador y los timers de espera siguen funcionando normalmente.</span>
          </div>
        )}
      </Card>

      {/* ── Gestión de etiquetas automáticas ─────────────────────────────────── */}
      <Card className={`p-6 border-border shadow-sm space-y-6 transition-opacity ${!iaEnabled ? "opacity-50 pointer-events-none select-none" : ""}`}>
        <div>
          <h4 className="text-base font-bold flex items-center gap-2 mb-0.5">
            <span className="text-lg">🏷️</span> Etiquetas automáticas
          </h4>
          <p className="text-sm text-muted-foreground">
            Las etiquetas <strong>En espera</strong> y <strong>Sin respuesta</strong> se aplican automáticamente siempre.
            <strong> Urgente, Cotización, Reclamo y Resuelto</strong> se clasifican por lectura de mensajes (lógica de palabras clave) — activá o desactivá cada una abajo para tener control real sobre cuáles se asignan solas.
          </p>
        </div>

        {/* Tag grid — each auto-classified tag has a real on/off switch, independent of agentMode */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {TAG_DEFS.map(tag => {
            const isToggleable = (tag as any).aiAuto;
            const enabled = isToggleable ? (tagAutomation[tag.key] ?? true) : true;
            return (
            <div key={tag.key} className={`rounded-xl border p-3.5 space-y-1.5 ${tag.auto || enabled ? "bg-card" : "bg-muted/30"}`}>
              <div className="flex items-center gap-2 min-w-0">
                <span className={`inline-block w-2.5 h-2.5 rounded-full flex-shrink-0 ${tag.dot}`} />
                <span className="font-semibold text-sm flex-1 min-w-0 truncate">{tag.label}</span>
                {isToggleable ? (
                  <button
                    onClick={() => toggleTag(tag.key, !enabled)}
                    disabled={updateAI.isPending}
                    role="switch"
                    aria-checked={enabled}
                    className={`shrink-0 relative w-9 h-5 rounded-full transition-colors ${enabled ? "bg-emerald-500" : "bg-muted-foreground/30"}`}
                    title={enabled ? "Automática — click para pasar a manual" : "Manual — click para activar automática"}
                  >
                    <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${enabled ? "translate-x-4" : "translate-x-0"}`} />
                  </button>
                ) : (
                  <span className="shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full border border-primary/40 text-primary whitespace-nowrap">
                    Automática
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                <span className="font-medium text-foreground/70">Se activa: </span>{tag.trigger}
              </p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                <span className="font-medium text-foreground/70">Se borra: </span>{tag.clear}
              </p>
              {isToggleable && (
                <p className={`text-[11px] font-medium ${enabled ? "text-emerald-700" : "text-muted-foreground"}`}>
                  {enabled ? "Automática — se asigna sola leyendo los mensajes." : "Manual — solo la asignás vos desde la conversación."}
                </p>
              )}
            </div>
          )})}
        </div>

        {/* Delay controls */}
        <div className="border-t pt-5 space-y-5">
          <h5 className="text-sm font-bold flex items-center gap-2">
            <Clock className="w-4 h-4 text-muted-foreground" />
            Tiempo de espera antes de aplicar la etiqueta
          </h5>

          {/* En espera delay */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="inline-block w-2 h-2 rounded-full bg-amber-400 flex-shrink-0" />
              <Label className="text-sm font-semibold">En espera</Label>
              <span className="text-xs text-muted-foreground ml-1">— cuando el cliente te escribe</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {WAITING_OPTS.map(opt => (
                <button
                  key={opt.value}
                  onClick={() => patchDelay({ waitingDelaySeconds: opt.value })}
                  disabled={delaySaving}
                  className={`px-3.5 py-1.5 rounded-lg text-sm font-medium border-2 transition-all ${
                    waitingDelay === opt.value
                      ? "border-amber-400 bg-amber-50 text-amber-800"
                      : "border-border bg-card hover:border-amber-300"
                  }`}
                >
                  {opt.label}
                  {waitingDelay === opt.value && <CheckCircle2 className="w-3 h-3 ml-1.5 inline text-amber-500" />}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Si respondés antes de que se cumpla el tiempo, la etiqueta <em>no</em> se aplica.
            </p>
          </div>

          {/* Sin respuesta delay */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="inline-block w-2 h-2 rounded-full bg-slate-400 flex-shrink-0" />
              <Label className="text-sm font-semibold">Sin respuesta</Label>
              <span className="text-xs text-muted-foreground ml-1">— cuando vos le escribís al cliente</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {UNANSWERED_OPTS.map(opt => (
                <button
                  key={opt.value}
                  onClick={() => patchDelay({ unansweredDelaySeconds: opt.value })}
                  disabled={delaySaving}
                  className={`px-3.5 py-1.5 rounded-lg text-sm font-medium border-2 transition-all ${
                    unansweredDelay === opt.value
                      ? "border-slate-500 bg-slate-50 text-slate-800"
                      : "border-border bg-card hover:border-slate-300"
                  }`}
                >
                  {opt.label}
                  {unansweredDelay === opt.value && <CheckCircle2 className="w-3 h-3 ml-1.5 inline text-slate-500" />}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Si el cliente responde antes de que se cumpla el tiempo, la etiqueta <em>no</em> se aplica.
            </p>
          </div>

          {delaySaving && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="w-3 h-3 animate-spin" />Guardando…
            </div>
          )}
        </div>
      </Card>

      {/* ── Pipeline automático ──────────────────────────────────────────────── */}
      <Card className={`p-5 border-border shadow-sm transition-opacity ${!iaEnabled ? "opacity-50 pointer-events-none select-none" : ""}`}>
        <div className="flex items-start gap-3 mb-4">
          <div className="w-8 h-8 rounded-lg bg-blue-50 flex items-center justify-center flex-shrink-0 mt-0.5">
            <Zap className="w-4 h-4 text-blue-500" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-3">
              <h4 className="text-sm font-bold">Pipeline automático</h4>
              <button
                onClick={() => patchIA({ autoPipelineEnabled: !autoPipelineEnabled })}
                disabled={updateAI.isPending || !iaEnabled}
                role="switch"
                aria-checked={autoPipelineEnabled}
                className={`shrink-0 relative w-9 h-5 rounded-full transition-colors ${autoPipelineEnabled && iaEnabled ? "bg-emerald-500" : "bg-muted-foreground/30"} disabled:opacity-60`}
              >
                <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${autoPipelineEnabled ? "translate-x-4" : "translate-x-0"}`} />
              </button>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
              Cuando la IA detecta señales comerciales en un mensaje (cotización, compra, negociación), abre automáticamente una oportunidad de Pipeline o actualiza una existente.
            </p>
          </div>
        </div>

        {autoPipelineEnabled && iaEnabled && (
          <div className="border-t pt-4 space-y-3">
            <p className="text-xs font-semibold text-muted-foreground">Sensibilidad mínima para crear una oportunidad</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {([
                {
                  value: "medium",
                  label: "Media",
                  emoji: "🟡",
                  desc: "Más sensible. Crea oportunidades ante cotizaciones, preguntas de precio y señales de compra.",
                },
                {
                  value: "high",
                  label: "Alta",
                  emoji: "🔴",
                  desc: "Más estricto. Solo crea oportunidades ante negociación clara, compra confirmada o cotización explícita.",
                },
              ] as const).map(opt => (
                <button
                  key={opt.value}
                  onClick={() => patchIA({ autoPipelineMinConfidence: opt.value })}
                  disabled={updateAI.isPending}
                  className={`text-left rounded-lg border-2 p-3 transition-all ${
                    autoPipelineMinConfidence === opt.value
                      ? "border-blue-400 bg-blue-50"
                      : "border-border bg-card hover:border-blue-200"
                  }`}
                >
                  <div className="flex items-center gap-1.5 mb-0.5">
                    <span>{opt.emoji}</span>
                    <span className="text-xs font-semibold">{opt.label}</span>
                    {autoPipelineMinConfidence === opt.value && (
                      <CheckCircle2 className="w-3 h-3 ml-auto text-blue-500" />
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">{opt.desc}</p>
                </button>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Las oportunidades duplicadas se actualizan con una actividad en la Cronología en vez de crear otra nueva.
            </p>
          </div>
        )}

        {!autoPipelineEnabled && (
          <p className="text-xs text-muted-foreground mt-1 pt-3 border-t">
            Desactivado — el Pipeline solo se actualiza manualmente desde la conversación o desde el módulo Pipeline.
          </p>
        )}
      </Card>

      {/* ── Tareas automáticas ───────────────────────────────────────────────── */}
      <Card className={`p-5 border-border shadow-sm transition-opacity ${!iaEnabled ? "opacity-50 pointer-events-none select-none" : ""}`}>
        <div className="flex items-start gap-3">
          <div className="w-8 h-8 rounded-lg bg-violet-50 flex items-center justify-center flex-shrink-0 mt-0.5">
            <CheckCircle2 className="w-4 h-4 text-violet-500" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-3">
              <h4 className="text-sm font-bold">Tareas automáticas</h4>
              <button
                onClick={() => patchIA({ autoTaskEnabled: !autoTaskEnabled })}
                disabled={updateAI.isPending || !iaEnabled}
                role="switch"
                aria-checked={autoTaskEnabled}
                className={`shrink-0 relative w-9 h-5 rounded-full transition-colors ${autoTaskEnabled && iaEnabled ? "bg-emerald-500" : "bg-muted-foreground/30"} disabled:opacity-60`}
              >
                <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${autoTaskEnabled ? "translate-x-4" : "translate-x-0"}`} />
              </button>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
              Cuando llega un mensaje urgente, de cotización o reclamo, la IA crea una tarea automáticamente para que no quede sin atender. Solo crea una tarea si no hay ninguna abierta para esa conversación.
            </p>
            {autoTaskEnabled && iaEnabled && (
              <div className="mt-3 pt-3 border-t space-y-1.5">
                <p className="text-[11px] font-semibold text-muted-foreground">Dispara tarea automática ante:</p>
                <ul className="text-[11px] text-muted-foreground space-y-1 ml-2">
                  <li className="flex items-center gap-1.5"><span className="text-red-500">●</span> Mensaje urgente (parada, falla, urgente…)</li>
                  <li className="flex items-center gap-1.5"><span className="text-blue-400">●</span> Pedido de cotización o presupuesto</li>
                  <li className="flex items-center gap-1.5"><span className="text-orange-400">●</span> Reclamo, problema técnico o pedido de soporte</li>
                  <li className="flex items-center gap-1.5"><span className="text-emerald-500">●</span> Señal de compra o intención de pedido</li>
                </ul>
              </div>
            )}
            {!autoTaskEnabled && (
              <p className="text-xs text-muted-foreground mt-2 pt-2 border-t">
                Desactivado — las tareas solo se crean manualmente desde la conversación.
              </p>
            )}
          </div>
        </div>
      </Card>

      {/* ── Reset de producción ──────────────────────────────────────────────── */}
      <Card className="p-5 border-destructive/30 bg-destructive/5">
        <h4 className="text-sm font-semibold text-destructive flex items-center gap-2 mb-1">
          <AlertCircle className="w-4 h-4" />
          Reset de base de datos — RC 1.0
        </h4>
        <p className="text-xs text-muted-foreground mb-4">
          Elimina <strong>todas las conversaciones, mensajes, clientes, tareas, pipeline, documentos, logs y métricas</strong>.
          La configuración (IA, roles, políticas, conexión WhatsApp) se conserva.
          Usá esto una sola vez antes de salir a producción.
        </p>

        {resetDone ? (
          <div className="rounded-lg bg-green-50 border border-green-200 text-green-800 p-3 text-sm flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            {resetDone}
          </div>
        ) : !resetConfirm ? (
          <Button variant="destructive" size="sm" onClick={() => setResetConfirm(true)}>
            Resetear base de datos
          </Button>
        ) : (
          <div className="space-y-3">
            <p className="text-xs font-semibold text-destructive">
              Escribí <span className="font-mono bg-destructive/10 px-1 rounded">RESETEAR</span> para confirmar:
            </p>
            <input
              type="text"
              value={resetInput}
              onChange={e => setResetInput(e.target.value)}
              placeholder="RESETEAR"
              className="w-full border border-destructive/40 rounded-md px-3 py-1.5 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-destructive/30"
            />
            <input
              type="password"
              value={resetKey}
              onChange={e => setResetKey(e.target.value)}
              placeholder="Clave de administrador (ADMIN_API_KEY)"
              className="w-full border border-destructive/40 rounded-md px-3 py-1.5 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-destructive/30"
            />
            <label className="flex items-start gap-2 cursor-pointer group">
              <input
                type="checkbox"
                checked={resetWhatsApp}
                onChange={e => setResetWhatsApp(e.target.checked)}
                className="mt-0.5 accent-destructive"
              />
              <span className="text-xs text-muted-foreground group-hover:text-foreground transition-colors">
                También cerrar sesión de WhatsApp de este espacio de trabajo
                <span className="block text-[10px] text-muted-foreground/60 mt-0.5">Solo afecta tu sesión — nunca la de otro usuario</span>
              </span>
            </label>
            <div className="flex gap-2">
              <Button
                variant="destructive"
                size="sm"
                disabled={resetInput !== "RESETEAR" || !resetKey || resetting}
                onClick={handleResetDB}
              >
                {resetting ? <Loader2 className="w-4 h-4 animate-spin" /> : "Confirmar reset"}
              </Button>
              <Button variant="outline" size="sm" onClick={() => { setResetConfirm(false); setResetInput(""); setResetKey(""); setResetWhatsApp(false); }}>
                Cancelar
              </Button>
            </div>
          </div>
        )}
      </Card>

      {err && <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{err}</div>}

      {stats && (
        <>
          {/* Totals */}
          <div className="grid grid-cols-2 gap-4">
            <Card className="p-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                  <BarChart2 className="w-5 h-5 text-primary" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{stats.totals.tokens.toLocaleString()}</p>
                  <p className="text-xs text-muted-foreground">Tokens totales (30 días)</p>
                </div>
              </div>
            </Card>
            <Card className="p-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                  <Activity className="w-5 h-5 text-primary" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{stats.totals.calls.toLocaleString()}</p>
                  <p className="text-xs text-muted-foreground">Llamadas a la IA (30 días)</p>
                </div>
              </div>
            </Card>
          </div>

          {/* By endpoint */}
          {stats.byEndpoint.length > 0 && (
            <Card className="p-4">
              <h4 className="text-sm font-semibold mb-3">Tokens por función</h4>
              <div className="space-y-2">
                {stats.byEndpoint.map(ep => (
                  <div key={ep.endpoint} className="flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between text-xs mb-1">
                        <span className="font-medium truncate">{ENDPOINT_LABELS[ep.endpoint] ?? ep.endpoint}</span>
                        <span className="text-muted-foreground flex-shrink-0 ml-2">{ep.totalTokens.toLocaleString()} tok · {ep.totalCalls} llamadas</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                        <div className="h-full bg-primary rounded-full"
                          style={{ width: `${Math.round((ep.totalTokens / (stats.totals.tokens || 1)) * 100)}%` }} />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Daily usage (last 14 days) */}
          {stats.dailyTotals.length > 0 && (
            <Card className="p-4">
              <h4 className="text-sm font-semibold mb-3">Uso diario (últimos 14 días)</h4>
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {stats.dailyTotals.map(d => (
                  <div key={d.day} className="flex items-center gap-3 text-xs">
                    <span className="w-24 text-muted-foreground flex-shrink-0">{d.day}</span>
                    <div className="flex-1 h-1.5 rounded-full bg-muted overflow-hidden">
                      <div className="h-full bg-primary/70 rounded-full"
                        style={{ width: `${Math.min(100, Math.round((d.totalTokens / Math.max(...stats.dailyTotals.map(x => x.totalTokens), 1)) * 100))}%` }} />
                    </div>
                    <span className="w-28 text-right text-muted-foreground flex-shrink-0">{d.totalTokens.toLocaleString()} tok</span>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* WA Event log */}
          <Card className="p-4">
            <h4 className="text-sm font-semibold mb-3 flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-primary" />Log de eventos WhatsApp
            </h4>
            <ScrollArea className="h-52">
              <div className="space-y-1.5 pr-2">
                {stats.waEvents.length === 0 && (
                  <p className="text-xs text-muted-foreground text-center py-6">Sin eventos registrados.</p>
                )}
                {stats.waEvents.map((ev, i) => (
                  <div key={i} className="flex gap-2 text-xs">
                    <span className="text-muted-foreground flex-shrink-0 font-mono">
                      {ev.time ? new Date(ev.time).toLocaleTimeString("es-AR") : "—"}
                    </span>
                    <span className={ev.event.toLowerCase().includes("error") ? "text-destructive" : "text-foreground/80"}>{ev.event}</span>
                  </div>
                ))}
              </div>
            </ScrollArea>
          </Card>
        </>
      )}

      {loading && !stats && (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
        </div>
      )}
    </div>
  );
}

// ─── Connection Monitor Tab ────────────────────────────────────────────────────

const MONITOR_PREFS_KEY = "cw_monitor_prefs_v2";

interface MonitorPrefs {
  alertEnabled: boolean;
  alertThresholdMin: number;
  showLog: boolean;
  showHealth: boolean;
}

const DEFAULT_PREFS: MonitorPrefs = {
  alertEnabled: true,
  alertThresholdMin: 5,
  showLog: true,
  showHealth: true,
};

function loadPrefs(): MonitorPrefs {
  try {
    const raw = localStorage.getItem(MONITOR_PREFS_KEY);
    if (raw) return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
  } catch {}
  return { ...DEFAULT_PREFS };
}

function fmtDuration(ms: number): string {
  if (ms < 1000) return "< 1s";
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60), rs = s % 60;
  if (m < 60) return rs > 0 ? `${m}m ${rs}s` : `${m} min`;
  const h = Math.floor(m / 60), rm = m % 60;
  return rm > 0 ? `${h}h ${rm}m` : `${h} hs`;
}

function fmtOfflineClock(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (h > 0) return `${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}:${String(sec).padStart(2,"0")}`;
  return `${String(m).padStart(2,"0")}:${String(sec).padStart(2,"0")}`;
}

function fmtDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("es-AR", { day:"2-digit", month:"2-digit", year:"numeric", hour:"2-digit", minute:"2-digit", second:"2-digit" });
}

// ─── Configurar IA Tab ────────────────────────────────────────────────────────

type AIProviderName = "groq" | "openai" | "anthropic" | "openrouter";

interface AIProviderMeta {
  id: AIProviderName;
  label: string;
  baseUrl: string;
  defaultModel: string;
  defaultVisionModel: string;
  modelPresets: string[];
}

interface AIProviderConfig {
  configured: boolean;
  provider: AIProviderName;
  model: string;
  visionModel: string;
  apiKeyMasked: string | null;
  lastVerifiedAt: string | null;
  lastVerifyMs: number | null;
  lastVerifyOk: boolean | null;
  lastVerifyError: string | null;
  providers: AIProviderMeta[];
}

function ConfigurarIATab() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // ── Remote data ─────────────────────────────────────────────────────────────
  const { data: cfg, isLoading } = useQuery<AIProviderConfig>({
    queryKey: ["/api/settings/ai-provider"],
    queryFn: () => apiFetch("/settings/ai-provider"),
    staleTime: 30_000,
  });

  // ── Local form state ─────────────────────────────────────────────────────────
  const [provider, setProvider] = useState<AIProviderName>("groq");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("llama-3.3-70b-versatile");
  const [visionModel, setVisionModel] = useState("meta-llama/llama-4-scout-17b-16e-instruct");
  const [customModel, setCustomModel] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<{ ok: boolean; ms: number; error?: string } | null>(null);
  const [removing, setRemoving] = useState(false);

  // Sync form from loaded config
  useEffect(() => {
    if (!cfg) return;
    setProvider(cfg.provider ?? "groq");
    setModel(cfg.model ?? "llama-3.3-70b-versatile");
    setVisionModel(cfg.visionModel ?? "meta-llama/llama-4-scout-17b-16e-instruct");
  }, [cfg]);

  const activeMeta = cfg?.providers?.find(p => p.id === provider);
  const presets = activeMeta?.modelPresets ?? [];

  // When provider changes, reset model to the provider default
  const handleProviderChange = (p: AIProviderName) => {
    const meta = cfg?.providers?.find(x => x.id === p);
    setProvider(p);
    if (meta) {
      setModel(meta.defaultModel);
      setVisionModel(meta.defaultVisionModel);
    }
    setCustomModel(false);
    setVerifyResult(null);
  };

  const handleSave = async () => {
    if (!apiKey.trim() && !cfg?.configured) {
      toast({ title: "API Key requerida", description: "Ingresá la API Key del proveedor seleccionado.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const body: Record<string, string> = { provider, model, visionModel };
      // Only send apiKey if user typed a new one
      if (apiKey.trim()) body.apiKey = apiKey.trim();
      const result = await apiFetch("/settings/ai-provider", {
        method: "POST",
        body: JSON.stringify(body),
      });
      // Auto-verify runs on save — show result immediately
      if (result?.verifyResult?.ok) {
        toast({ title: "✓ Proveedor guardado y verificado", description: `${activeMeta?.label ?? provider} conectado en ${result.verifyResult.ms}ms.` });
      } else if (result?.verifyResult?.ok === false) {
        toast({ title: "Guardado, pero conexión falló", description: result.verifyResult.error ?? "API Key inválida", variant: "destructive" });
      } else {
        toast({ title: "Proveedor guardado", description: `${activeMeta?.label ?? provider} configurado correctamente.` });
      }
      setApiKey("");
      queryClient.invalidateQueries({ queryKey: ["/api/settings/ai-provider"] });
    } catch (e: any) {
      toast({ title: "Error al guardar", description: e?.message ?? "Error desconocido", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleVerify = async () => {
    const keyToTest = apiKey.trim() || "";
    if (!keyToTest && !cfg?.configured) {
      toast({ title: "API Key requerida", description: "Ingresá la API Key para probar la conexión.", variant: "destructive" });
      return;
    }
    setVerifying(true);
    setVerifyResult(null);
    try {
      // Only send apiKey when user typed a new one; otherwise backend uses the stored key
    const verifyBody: Record<string, string> = { provider, model };
    if (keyToTest) verifyBody.apiKey = keyToTest;
    const result = await apiFetch("/settings/ai-provider/verify", {
        method: "POST",
        body: JSON.stringify(verifyBody),
      });
      setVerifyResult(result);
      queryClient.invalidateQueries({ queryKey: ["/api/settings/ai-provider"] });
    } catch (e: any) {
      setVerifyResult({ ok: false, ms: 0, error: e?.message });
    } finally {
      setVerifying(false);
    }
  };

  const handleRemove = async () => {
    if (!confirm("¿Eliminar la configuración de proveedor? La IA quedará desconectada hasta que configures uno nuevo.")) return;
    setRemoving(true);
    try {
      await apiFetch("/settings/ai-provider", { method: "DELETE" });
      toast({ title: "Configuración eliminada" });
      setApiKey("");
      queryClient.invalidateQueries({ queryKey: ["/api/settings/ai-provider"] });
    } catch (e: any) {
      toast({ title: "Error al eliminar", description: e?.message, variant: "destructive" });
    } finally {
      setRemoving(false);
    }
  };

  if (isLoading) return <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;

  return (
    <div className="space-y-6 max-w-2xl">
      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <div>
        <h2 className="text-lg font-semibold mb-1 flex items-center gap-2">
          <Zap className="w-5 h-5 text-primary" /> Configurar IA
        </h2>
        <p className="text-sm text-muted-foreground">
          Elegí el proveedor de IA y la API Key. Todas las funciones de WhatsAppCharly (sugerencias, pipeline, clasificación, análisis) usan esta configuración.
        </p>
      </div>

      {/* ── Current status banner — exactly ONE of these three renders ────── */}
      {!cfg?.configured && (
        <Card className="border-amber-500/30 bg-amber-500/5 p-4 flex items-center gap-3">
          <AlertCircle className="w-5 h-5 text-amber-600 flex-shrink-0" />
          <div>
            <p className="text-sm font-medium text-amber-700 dark:text-amber-400">Sin proveedor configurado</p>
            <p className="text-xs text-muted-foreground">Configurá un proveedor de IA para habilitar las sugerencias, el análisis profundo y las respuestas automáticas.</p>
          </div>
        </Card>
      )}

      {cfg?.configured && cfg.lastVerifyOk !== true && (
        <Card className="border-red-500/40 bg-red-500/5 p-4 flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 text-red-500 flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-red-600 dark:text-red-400">IA Desconectada</p>
            <p className="text-xs text-muted-foreground">
              {cfg.lastVerifyOk === false
                ? `Conexión falló: ${cfg.lastVerifyError ?? "API Key inválida"}. Guardá para reintentar.`
                : "Guardá la configuración para verificar la conexión y activar la IA."}
            </p>
          </div>
          <Button
            size="sm" variant="ghost" className="text-red-500 hover:text-red-700 hover:bg-red-50 flex-shrink-0"
            onClick={handleRemove} disabled={removing}
          >
            {removing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
          </Button>
        </Card>
      )}

      {cfg?.configured && cfg.lastVerifyOk === true && (
        <Card className="border-green-500/30 bg-green-500/5 p-4 flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 text-green-600 flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-green-700 dark:text-green-400">
              IA Activa: <span className="font-semibold">{cfg.providers?.find(p => p.id === cfg.provider)?.label ?? cfg.provider}</span>
              {cfg.lastVerifyMs ? <span className="ml-1 text-green-600 font-normal">· {cfg.lastVerifyMs}ms</span> : null}
            </p>
            <p className="text-xs text-muted-foreground">
              Modelo: {cfg.model} · API Key: {cfg.apiKeyMasked}
            </p>
          </div>
          <Button
            size="sm" variant="ghost" className="text-red-500 hover:text-red-700 hover:bg-red-50 flex-shrink-0"
            onClick={handleRemove} disabled={removing}
          >
            {removing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
          </Button>
        </Card>
      )}

      {/* ── Provider selector ───────────────────────────────────────────────── */}
      <Card className="p-5 space-y-5">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-widest">Proveedor</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(cfg?.providers ?? [{ id: "groq" as AIProviderName, label: "Groq", baseUrl: "", defaultModel: "", defaultVisionModel: "", modelPresets: [] }]).map(p => (
            <button
              key={p.id}
              onClick={() => handleProviderChange(p.id)}
              className={`rounded-lg border-2 p-3 text-left transition-all ${
                provider === p.id
                  ? "border-primary bg-primary/5"
                  : "border-border hover:border-muted-foreground/40"
              }`}
            >
              <p className="text-sm font-semibold">{p.label}</p>
              <p className="text-[10px] text-muted-foreground truncate mt-0.5">{p.baseUrl.replace("https://", "")}</p>
            </button>
          ))}
        </div>
        {activeMeta && (
          <p className="text-xs text-muted-foreground">
            Endpoint: <span className="font-mono">{activeMeta.baseUrl}</span>
          </p>
        )}
      </Card>

      {/* ── API Key ─────────────────────────────────────────────────────────── */}
      <Card className="p-5 space-y-4">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-widest">API Key</p>
        {cfg?.configured && !apiKey && (
          <p className="text-xs text-muted-foreground">
            API Key guardada: <span className="font-mono">{cfg.apiKeyMasked}</span>. Dejá el campo vacío para conservarla.
          </p>
        )}
        <div className="relative">
          <Input
            type={showKey ? "text" : "password"}
            placeholder={cfg?.configured ? "Dejar vacío para conservar la actual" : "Pegá tu API Key aquí"}
            value={apiKey}
            onChange={e => setApiKey(e.target.value)}
            className="pr-10 font-mono text-sm"
            autoComplete="off"
          />
          <button
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
            onClick={() => setShowKey(v => !v)}
            type="button"
          >
            {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
        <p className="text-xs text-muted-foreground">
          La API Key se almacena en la base de datos de tu workspace, nunca en el código.
        </p>
      </Card>

      {/* ── Model selection ──────────────────────────────────────────────────── */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-widest">Modelo</p>
          <button
            className="text-xs text-primary hover:underline"
            onClick={() => setCustomModel(v => !v)}
          >
            {customModel ? "Usar preset" : "Modelo personalizado"}
          </button>
        </div>

        {!customModel ? (
          <div className="space-y-3">
            <div>
              <Label className="text-xs text-muted-foreground mb-1 block">Modelo de chat</Label>
              <select
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                value={model}
                onChange={e => setModel(e.target.value)}
              >
                {presets.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
            <div>
              <Label className="text-xs text-muted-foreground mb-1 block">Modelo de visión (PDF)</Label>
              <select
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                value={visionModel}
                onChange={e => setVisionModel(e.target.value)}
              >
                {presets.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <Label className="text-xs text-muted-foreground mb-1 block">Modelo de chat</Label>
              <Input
                placeholder="ej: llama-3.3-70b-versatile"
                value={model}
                onChange={e => setModel(e.target.value)}
                className="font-mono text-sm"
              />
            </div>
            <div>
              <Label className="text-xs text-muted-foreground mb-1 block">Modelo de visión (PDF)</Label>
              <Input
                placeholder="ej: meta-llama/llama-4-scout-17b-16e-instruct"
                value={visionModel}
                onChange={e => setVisionModel(e.target.value)}
                className="font-mono text-sm"
              />
            </div>
          </div>
        )}
      </Card>

      {/* ── Verify result ────────────────────────────────────────────────────── */}
      {verifyResult && (
        <Card className={`p-4 flex items-center gap-3 ${verifyResult.ok ? "border-green-500/30 bg-green-500/5" : "border-red-400/30 bg-red-500/5"}`}>
          {verifyResult.ok ? (
            <CheckCircle2 className="w-5 h-5 text-green-600 flex-shrink-0" />
          ) : (
            <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0" />
          )}
          <div className="flex-1 min-w-0">
            {verifyResult.ok ? (
              <p className="text-sm font-medium text-green-700 dark:text-green-400">
                Conexión exitosa · {verifyResult.ms}ms
              </p>
            ) : (
              <>
                <p className="text-sm font-medium text-red-600 dark:text-red-400">Error de conexión</p>
                <p className="text-xs text-muted-foreground truncate">{verifyResult.error}</p>
              </>
            )}
          </div>
        </Card>
      )}

      {/* ── Last verify info from DB ─────────────────────────────────────────── */}
      {!verifyResult && cfg?.configured && cfg.lastVerifiedAt && (
        <p className="text-xs text-muted-foreground">
          Último test: {new Date(cfg.lastVerifiedAt).toLocaleString("es-AR")} · {cfg.lastVerifyMs}ms ·{" "}
          {cfg.lastVerifyOk
            ? <span className="text-green-600">OK</span>
            : <span className="text-red-500">Error: {cfg.lastVerifyError}</span>
          }
        </p>
      )}

      {/* ── Action buttons ───────────────────────────────────────────────────── */}
      <div className="flex gap-3">
        <Button onClick={handleVerify} disabled={verifying} variant="outline" className="gap-2">
          {verifying ? <Loader2 className="w-4 h-4 animate-spin" /> : <Activity className="w-4 h-4" />}
          Probar conexión
        </Button>
        <Button onClick={handleSave} disabled={saving} className="gap-2">
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Guardar
        </Button>
      </div>

      {/* ── Info callout ─────────────────────────────────────────────────────── */}
      <Card className="p-4 bg-muted/40 border-dashed space-y-1">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-widest">Sobre los proveedores</p>
        <ul className="text-xs text-muted-foreground space-y-1 mt-2">
          <li>• <strong>Groq</strong> — Rápido y económico. Modelos Llama 3.3 de Meta. Recomendado por defecto.</li>
          <li>• <strong>OpenAI</strong> — GPT-4o. Alta calidad, mayor costo.</li>
          <li>• <strong>Anthropic</strong> — Claude 3.5. Muy preciso para instrucciones largas.</li>
          <li>• <strong>OpenRouter</strong> — Acceso unificado a múltiples modelos.</li>
        </ul>
      </Card>
    </div>
  );
}

function fmtTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("es-AR", { hour:"2-digit", minute:"2-digit", second:"2-digit" });
}

type MonitorData = {
  state: string;
  phoneNumber: string | null;
  displayName: string | null;
  lastConnectedAt: string | null;
  lastDisconnectedAt: string | null;
  lastMessageReceivedAt: string | null;
  lastSentAt: string | null;
  lastSentName: string | null;
  disconnectCode: number | null;
  disconnectReason: string | null;
  offlineDurationMs: number;
  currentOfflineDurationMs: number;
  connectionLog: Array<{ type: "connected" | "disconnected"; at: string; offlineDurationMs?: number }>;
  eventLog: Array<{ time: string; event: string }>;
};

function HealthDot({ ok }: { ok: boolean }) {
  return (
    <span className={`inline-block w-2 h-2 rounded-full flex-shrink-0 ${ok ? "bg-green-500" : "bg-red-500"}`} />
  );
}

function ConnectionMonitorTab() {
  const queryClient = useQueryClient();
  const [prefs, setPrefs] = useState<MonitorPrefs>(loadPrefs);
  const [showSettings, setShowSettings] = useState(false);
  const [tick, setTick] = useState(Date.now());
  const [wsConnected, setWsConnected] = useState(true);

  // 1-second ticker for live counters
  useEffect(() => {
    const id = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Socket-driven refresh — no wasted polling
  useEffect(() => {
    const sock = getSocket();
    if (!sock) return;
    setWsConnected(sock.connected);
    const onConnect = () => setWsConnected(true);
    const onDisconnect = () => setWsConnected(false);
    const onStatusChanged = () => {
      queryClient.invalidateQueries({ queryKey: ["/api/whatsapp/connection-monitor"] });
    };
    sock.on("connect", onConnect);
    sock.on("disconnect", onDisconnect);
    sock.on("status:changed", onStatusChanged);
    return () => {
      sock.off("connect", onConnect);
      sock.off("disconnect", onDisconnect);
      sock.off("status:changed", onStatusChanged);
    };
  }, [queryClient]);

  const savePrefs = useCallback((next: MonitorPrefs) => {
    setPrefs(next);
    localStorage.setItem(MONITOR_PREFS_KEY, JSON.stringify(next));
  }, []);

  const { data: aiStatus } = useQuery<{ configured: boolean; provider: string; model: string; apiKeyMasked: string }>({
    queryKey: ["/api/settings/ai-provider/status"],
    queryFn: () => apiFetch("/settings/ai-provider/status"),
    staleTime: 60_000,
  });

  const { data: monitor, isError } = useQuery<MonitorData>({
    queryKey: ["/api/whatsapp/connection-monitor"],
    queryFn: async () => apiFetch("/whatsapp/connection-monitor"),
    // Fallback poll every 15s in case socket misses an event
    refetchInterval: 15_000,
    staleTime: 10_000,
  });

  const isConnected = monitor?.state === "connected" || monitor?.state === "session_restored";
  const isReconnecting = monitor?.state === "reconnecting" || monitor?.state === "connecting" || monitor?.state === "qr_ready";

  // Live counters computed from tick (no extra requests)
  const connectedForMs = isConnected && monitor?.lastConnectedAt
    ? tick - new Date(monitor.lastConnectedAt).getTime() : 0;
  const offlineForMs = !isConnected && monitor?.lastDisconnectedAt
    ? tick - new Date(monitor.lastDisconnectedAt).getTime() : 0;
  const alertThresholdMs = prefs.alertThresholdMin * 60_000;
  const showAlert = prefs.alertEnabled && !isConnected && offlineForMs >= alertThresholdMs;

  const statusColor = isConnected ? "text-green-600 dark:text-green-400"
    : isReconnecting ? "text-amber-600 dark:text-amber-400" : "text-red-600 dark:text-red-400";
  const statusBg = isConnected ? "bg-green-500/8 border-green-500/20"
    : isReconnecting ? "bg-amber-500/8 border-amber-500/20" : "bg-red-500/8 border-red-500/20";
  const statusLabel = isConnected ? "Conectado"
    : isReconnecting ? "Reconectando…" : monitor?.state === "session_invalid" ? "Sesión inválida" : "Desconectado";

  return (
    <div className="space-y-5 max-w-2xl">

      {/* ── Header ─────────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Monitor de Conexión</h2>
          <p className="text-sm text-muted-foreground">Diagnóstico en tiempo real — datos reales de Baileys.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setShowSettings(v => !v)}>
          {showSettings ? <ChevronUp className="w-4 h-4 mr-1.5" /> : <ChevronDown className="w-4 h-4 mr-1.5" />}
          Configurar
        </Button>
      </div>

      {/* ── Settings panel ──────────────────────────────────────────────── */}
      {showSettings && (
        <Card className="p-5 space-y-4 border-dashed">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-widest">Opciones del monitor</p>
          {([
            { key: "showHealth" as const, label: "Mostrar salud del sistema" },
            { key: "showLog" as const, label: "Mostrar registro de eventos" },
            { key: "alertEnabled" as const, label: "Alerta si permanece offline" },
          ]).map(({ key, label }) => (
            <div key={key} className="flex items-center justify-between">
              <Label htmlFor={`pref-${key}`} className="cursor-pointer">{label}</Label>
              <Switch id={`pref-${key}`} checked={prefs[key] as boolean}
                onCheckedChange={v => savePrefs({ ...prefs, [key]: v })} />
            </div>
          ))}
          {prefs.alertEnabled && (
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">Alertar después de</Label>
              <div className="flex gap-2 flex-wrap">
                {[1, 5, 10, 30].map(min => (
                  <Button key={min} size="sm"
                    variant={prefs.alertThresholdMin === min ? "default" : "outline"}
                    className="text-xs"
                    onClick={() => savePrefs({ ...prefs, alertThresholdMin: min })}>
                    {min === 1 ? "1 min" : `${min} min`}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </Card>
      )}

      {/* ── Alert banner ────────────────────────────────────────────────── */}
      {showAlert && (
        <Card className="p-4 border-red-500/30 bg-red-500/5 flex gap-3 items-start">
          <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" />
          <div>
            <p className="font-medium text-red-600 dark:text-red-400">Conexión interrumpida</p>
            <p className="text-sm text-muted-foreground mt-0.5">
              Offline hace <span className="font-semibold text-foreground">{fmtDuration(offlineForMs)}</span>.
              Es posible que haya mensajes no entregados.
            </p>
            {monitor?.disconnectReason && (
              <p className="text-xs text-muted-foreground mt-1 font-mono">{monitor.disconnectReason}</p>
            )}
          </div>
        </Card>
      )}

      {/* ── Main status card ────────────────────────────────────────────── */}
      <Card className={`p-5 border ${statusBg}`}>
        {/* Status row */}
        <div className="flex items-center gap-3 mb-4">
          <div className={`w-3 h-3 rounded-full flex-shrink-0 ${
            isConnected ? "bg-green-500 shadow-[0_0_8px_2px_rgba(34,197,94,0.35)]"
            : isReconnecting ? "bg-amber-500 animate-pulse"
            : "bg-red-500"}`} />
          <span className={`text-base font-semibold ${statusColor}`}>{statusLabel}</span>
          {monitor?.displayName && (
            <span className="text-sm text-muted-foreground ml-auto">{monitor.displayName}</span>
          )}
        </div>

        {/* Live timer row */}
        {isConnected && connectedForMs > 5000 && (
          <div className="mb-4 px-3 py-2 bg-green-500/5 rounded-lg text-sm text-green-700 dark:text-green-400 flex items-center gap-2">
            <Clock className="w-3.5 h-3.5 flex-shrink-0" />
            Conectado hace <span className="font-mono font-semibold ml-1">{fmtDuration(connectedForMs)}</span>
          </div>
        )}
        {!isConnected && offlineForMs > 0 && (
          <div className="mb-4 px-3 py-2 bg-red-500/5 rounded-lg text-sm text-red-700 dark:text-red-400 flex items-center gap-2">
            <Clock className="w-3.5 h-3.5 flex-shrink-0" />
            Offline <span className="font-mono font-semibold ml-1">{fmtOfflineClock(offlineForMs)}</span>
          </div>
        )}

        {/* Metrics grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
          <div className="bg-background/70 rounded-lg p-3 space-y-1">
            <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-widest">Última conexión</p>
            <p className="font-mono text-xs font-semibold tabular-nums leading-tight">{fmtDateTime(monitor?.lastConnectedAt ?? null)}</p>
          </div>
          <div className="bg-background/70 rounded-lg p-3 space-y-1">
            <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-widest">Msg recibido</p>
            <p className="font-mono text-xs font-semibold tabular-nums">{fmtTime(monitor?.lastMessageReceivedAt ?? null)}</p>
          </div>
          <div className="bg-background/70 rounded-lg p-3 space-y-1">
            <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-widest">Msg enviado</p>
            <p className="font-mono text-xs font-semibold tabular-nums">{fmtTime(monitor?.lastSentAt ?? null)}</p>
            {monitor?.lastSentName && (
              <p className="text-[10px] text-muted-foreground truncate">{monitor.lastSentName}</p>
            )}
          </div>
          <div className="bg-background/70 rounded-lg p-3 space-y-1">
            <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-widest">Offline total</p>
            <p className="font-mono text-xs font-semibold tabular-nums">
              {monitor?.offlineDurationMs ? fmtDuration(monitor.offlineDurationMs) : "0 seg"}
            </p>
          </div>
        </div>

        {/* Disconnect reason */}
        {!isConnected && monitor?.disconnectReason && (
          <div className="mt-3 px-3 py-2 bg-background/50 rounded-lg">
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium mb-1">Motivo de desconexión</p>
            <p className="text-xs font-mono text-muted-foreground">
              {monitor.disconnectCode ? `[${monitor.disconnectCode}] ` : ""}{monitor.disconnectReason}
            </p>
          </div>
        )}
      </Card>

      {/* ── System health panel ─────────────────────────────────────────── */}
      {prefs.showHealth && (
        <div className="space-y-2">
          <p className="text-sm font-medium">Estado del sistema</p>
          <CalendarHealthRow />
          <Card className="divide-y divide-border overflow-hidden">
            {[
              {
                label: "WhatsApp / Baileys",
                ok: isConnected,
                detail: isConnected ? "Sesión activa" : statusLabel,
              },
              {
                label: "API / Backend",
                ok: !isError && !!monitor,
                detail: isError ? "Sin respuesta" : "Operativo",
              },
              {
                label: "WebSocket",
                ok: wsConnected,
                detail: wsConnected ? "Conectado" : "Desconectado",
              },
              {
                label: "Agente IA",
                ok: aiStatus?.configured ?? false,
                detail: aiStatus?.configured
                  ? `${aiStatus.provider.toUpperCase()} · ${aiStatus.model}`
                  : "No configurado (usando env var)",
              },
            ].map(({ label, ok, detail }) => (
              <div key={label} className="flex items-center gap-3 px-4 py-3 text-sm">
                <HealthDot ok={ok} />
                <span className="flex-1 font-medium">{label}</span>
                <span className={`text-xs ${ok ? "text-green-600 dark:text-green-400" : "text-red-500"}`}>{detail}</span>
              </div>
            ))}
          </Card>
        </div>
      )}

      {/* ── Event log ───────────────────────────────────────────────────── */}
      {prefs.showLog && (
        <div className="space-y-2">
          <p className="text-sm font-medium">Registro de eventos</p>
          {(!monitor?.eventLog?.length) ? (
            <p className="text-sm text-muted-foreground italic">Sin eventos en esta sesión.</p>
          ) : (
            <Card className="divide-y divide-border overflow-hidden max-h-80 overflow-y-auto">
              {monitor.eventLog.slice(0, 100).map((entry, i) => {
                const isConn = entry.event.toLowerCase().startsWith("conectado") || entry.event.toLowerCase().startsWith("sesión restaurada");
                const isDisc = entry.event.toLowerCase().startsWith("conexión cerrada") || entry.event.toLowerCase().startsWith("desconex");
                const isSync = entry.event.toLowerCase().includes("sincroniz");
                return (
                  <div key={i} className="flex items-start gap-3 px-4 py-2.5 text-xs hover:bg-muted/30 transition-colors">
                    <span className="font-mono text-muted-foreground flex-shrink-0 pt-px">{fmtTime(entry.time)}</span>
                    <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 mt-1.5 ${
                      isConn ? "bg-green-500" : isDisc ? "bg-red-400" : isSync ? "bg-blue-400" : "bg-muted-foreground/40"
                    }`} />
                    <span className="text-foreground/80 leading-relaxed">{entry.event}</span>
                  </div>
                );
              })}
            </Card>
          )}
        </div>
      )}

    </div>
  );
}

// ─── Google Calendar health row (used in Monitor tab) ─────────────────────────
function CalendarHealthRow() {
  const { data } = useQuery<{ connected: boolean; email: string | null; credentialsConfigured: boolean }>({
    queryKey: ["/api/calendar/status"],
    queryFn: () => apiFetch("/calendar/status"),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const configured = data?.credentialsConfigured ?? false;
  const connected = data?.connected ?? false;

  const ok = configured && connected;
  const detail = !configured
    ? "Sin credenciales"
    : connected
    ? data?.email ?? "Conectado"
    : "Desconectado";

  return (
    <Card className="divide-y divide-border overflow-hidden mb-2">
      <div className="flex items-center gap-3 px-4 py-3 text-sm">
        <HealthDot ok={ok} />
        <span className="flex-1 font-medium">Google Calendar</span>
        <span className={`text-xs ${ok ? "text-green-600 dark:text-green-400" : configured ? "text-amber-600" : "text-muted-foreground"}`}>
          {detail}
        </span>
      </div>
    </Card>
  );
}

// ─── Google Calendar Tab ───────────────────────────────────────────────────────
function GoogleCalendarTab() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: creds, isLoading: credsLoading } = useQuery<{
    configured: boolean; source: "database" | "env" | null; clientId: string | null;
  }>({
    queryKey: ["/api/calendar/credentials"],
    queryFn: () => apiFetch("/calendar/credentials"),
  });

  const { data: status, refetch: refetchStatus } = useQuery<{
    connected: boolean; email: string | null; credentialsConfigured: boolean; connectedAt: string | null;
  }>({
    queryKey: ["/api/calendar/status"],
    queryFn: () => apiFetch("/calendar/status"),
    staleTime: 15_000,
  });

  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [saving, setSaving] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [removingCreds, setRemovingCreds] = useState(false);
  const [overrideEnv, setOverrideEnv] = useState(false);

  // Pre-fill clientId if from DB
  useEffect(() => {
    if (creds?.source === "database" && creds.clientId) {
      setClientId(creds.clientId);
    }
  }, [creds]);

  const handleSaveCreds = async () => {
    if (!clientId.trim() || !clientSecret.trim()) {
      toast({ title: "Completá ambos campos", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      await apiFetch("/calendar/credentials", {
        method: "POST",
        body: JSON.stringify({ clientId: clientId.trim(), clientSecret: clientSecret.trim() }),
      });
      queryClient.invalidateQueries({ queryKey: ["/api/calendar/credentials"] });
      queryClient.invalidateQueries({ queryKey: ["/api/calendar/status"] });
      setClientSecret("");
      toast({ title: "✅ Credenciales guardadas", description: "Ahora podés conectar tu cuenta de Google desde el módulo Calendario." });
    } catch (e: any) {
      toast({ title: "Error al guardar", description: e.message, variant: "destructive" });
    } finally {
      setSaving(false); }
  };

  const handleRemoveCreds = async () => {
    setRemovingCreds(true);
    try {
      await apiFetch("/calendar/credentials", { method: "DELETE" });
      queryClient.invalidateQueries({ queryKey: ["/api/calendar/credentials"] });
      queryClient.invalidateQueries({ queryKey: ["/api/calendar/status"] });
      setClientId(""); setClientSecret("");
      toast({ title: "Credenciales eliminadas" });
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally { setRemovingCreds(false); }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      await apiFetch("/calendar/auth", { method: "DELETE" });
      queryClient.invalidateQueries({ queryKey: ["/api/calendar/status"] });
      refetchStatus();
      toast({ title: "Google Calendar desconectado" });
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally { setDisconnecting(false); }
  };

  const handleConnect = async () => {
    try {
      const data = await apiFetch("/calendar/auth");
      window.location.href = data.url;
    } catch (err: any) {
      toast({ title: "Error al iniciar conexión", description: err.message, variant: "destructive" });
    }
  };

  if (credsLoading) {
    return <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;
  }

  const isEnvSource = creds?.source === "env";
  const isDbSource = creds?.source === "database";
  const configured = creds?.configured ?? false;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold mb-1 flex items-center gap-2">
          <CalendarDays className="w-5 h-5 text-primary" /> Google Calendar
        </h2>
        <p className="text-sm text-muted-foreground">
          Configurá las credenciales OAuth2 de Google para que CharlyWhatsapp pueda acceder a tu calendario.
        </p>
      </div>

      {/* Connection status banner */}
      {status?.connected && (
        <Card className="border-green-500/30 bg-green-500/5 p-4 flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 text-green-600 flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-green-700 dark:text-green-400">Conectado con Google Calendar</p>
            {status.email && <p className="text-xs text-muted-foreground truncate">{status.email}</p>}
          </div>
          <Button
            size="sm" variant="outline" className="flex-shrink-0 text-red-600 border-red-300 hover:bg-red-50"
            onClick={handleDisconnect} disabled={disconnecting}
          >
            {disconnecting ? <Loader2 className="w-3 h-3 animate-spin" /> : "Desconectar"}
          </Button>
        </Card>
      )}

      {configured && !status?.connected && (
        <Card className="border-amber-500/30 bg-amber-500/5 p-4 flex items-center gap-3">
          <AlertCircle className="w-5 h-5 text-amber-600 flex-shrink-0" />
          <div className="flex-1">
            <p className="text-sm font-medium text-amber-700 dark:text-amber-400">Credenciales configuradas — pendiente de conexión</p>
            <p className="text-xs text-muted-foreground">Hacé click en "Conectar cuenta" para autorizar el acceso al calendario.</p>
          </div>
          <Button size="sm" onClick={handleConnect} className="flex-shrink-0 gap-1.5">
            <Link2 className="w-3.5 h-3.5" /> Conectar cuenta
          </Button>
        </Card>
      )}

      {!configured && (
        <Card className="border-muted p-4 flex items-center gap-3">
          <AlertCircle className="w-5 h-5 text-muted-foreground flex-shrink-0" />
          <p className="text-sm text-muted-foreground">
            Sin credenciales configuradas. Completá el formulario de abajo para habilitar Google Calendar.
          </p>
        </Card>
      )}

      {/* Credentials form */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold">Credenciales OAuth2</p>
          {isEnvSource && (
            <Badge variant="outline" className="text-xs text-muted-foreground">Desde variables de entorno</Badge>
          )}
          {isDbSource && (
            <Badge variant="outline" className="text-xs text-green-700 border-green-400">Guardadas en sistema</Badge>
          )}
        </div>

        <p className="text-xs text-muted-foreground leading-relaxed">
          Obtené el <strong>Client ID</strong> y el <strong>Client Secret</strong> en{" "}
          <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer"
            className="text-primary underline underline-offset-2">
            Google Cloud Console → Credenciales → tu cliente OAuth2
          </a>.
        </p>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="gcal-client-id" className="text-sm">ID de cliente</Label>
            <Input
              id="gcal-client-id"
              placeholder="1234567890-xxxx.apps.googleusercontent.com"
              value={clientId}
              onChange={e => setClientId(e.target.value)}
              disabled={isEnvSource && !overrideEnv}
              className="font-mono text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="gcal-secret" className="text-sm">Secreto del cliente</Label>
            <div className="relative">
              <Input
                id="gcal-secret"
                type={showSecret ? "text" : "password"}
                placeholder={isDbSource ? "••••••••• (guardado)" : "GOCSPX-..."}
                value={clientSecret}
                onChange={e => setClientSecret(e.target.value)}
                disabled={isEnvSource && !overrideEnv}
                className="font-mono text-xs pr-10"
              />
              {(!isEnvSource || overrideEnv) && (
                <button
                  type="button"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  onClick={() => setShowSecret(s => !s)}
                >
                  {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              )}
            </div>
            {isDbSource && (
              <p className="text-xs text-muted-foreground">Dejá en blanco para conservar el secreto actual.</p>
            )}
          </div>
        </div>

        {isEnvSource && !overrideEnv ? (
          <div className="flex items-start gap-3 pt-1">
            <p className="text-xs text-muted-foreground italic flex-1">
              Las credenciales provienen de variables de entorno del servidor. Podés sobreescribirlas guardando nuevos valores aquí (tendrán prioridad).
            </p>
            <Button
              size="sm" variant="outline"
              className="flex-shrink-0 gap-1.5 text-xs h-8"
              onClick={() => { setOverrideEnv(true); setClientId(""); setClientSecret(""); }}
            >
              <Edit2 className="w-3 h-3" /> Sobreescribir
            </Button>
          </div>
        ) : isEnvSource && overrideEnv ? (
          <div className="space-y-3">
            <p className="text-xs text-amber-700 dark:text-amber-400 bg-amber-500/10 rounded-md px-3 py-2 border border-amber-500/20">
              Al guardar, estas credenciales quedarán guardadas en el sistema y tendrán prioridad sobre las variables de entorno.
            </p>
            <div className="flex gap-2">
              <Button onClick={handleSaveCreds} disabled={saving} className="gap-2">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Guardar credenciales
              </Button>
              <Button variant="ghost" size="sm" onClick={() => { setOverrideEnv(false); setClientId(""); setClientSecret(""); }}
                className="text-muted-foreground text-xs">
                Cancelar
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex gap-2 pt-1">
            <Button onClick={handleSaveCreds} disabled={saving} className="gap-2">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {isDbSource ? "Actualizar credenciales" : "Guardar credenciales"}
            </Button>
            {isDbSource && (
              <Button variant="outline" onClick={handleRemoveCreds} disabled={removingCreds}
                className="text-red-600 border-red-300 hover:bg-red-50 gap-2">
                {removingCreds ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                Eliminar
              </Button>
            )}
          </div>
        )}
      </Card>

      {/* Instructions */}
      <Card className="p-5 space-y-3 bg-muted/30">
        <p className="text-sm font-semibold">¿Cómo obtener las credenciales?</p>
        <ol className="text-sm text-muted-foreground space-y-1.5 list-decimal list-inside">
          <li>Abrí <a href="https://console.cloud.google.com" target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">console.cloud.google.com</a></li>
          <li>Andá a <strong>APIs y servicios → Credenciales</strong></li>
          <li>Hacé click en tu cliente OAuth2 (ej. "WhatsappCharly")</li>
          <li>Copiá el <strong>ID de cliente</strong> completo (termina en .apps.googleusercontent.com)</li>
          <li>En "Secretos del cliente", hacé click en <strong>+ Add secret</strong> para generar uno nuevo y copialo</li>
          <li>Pegá ambos acá arriba y guardá</li>
        </ol>
        <div className="mt-2 p-3 bg-background rounded-md border text-xs font-mono break-all text-muted-foreground">
          URI de callback (ya configurada en Google):
          <br />
          {API_BASE}/api/calendar/auth/callback
        </div>
      </Card>
    </div>
  );
}

// ─── Main Page ─────────────────────────────────────────────────────────────────
export default function Settings() {
  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Configuración</h1>
        <p className="text-muted-foreground">WhatsApp, agente de IA, roles y políticas de respuesta.</p>
      </div>
      <Tabs defaultValue="whatsapp" className="w-full">
        <TabsList className="mb-6 border-b border-border w-full justify-start rounded-none h-auto p-0 bg-transparent gap-1 flex-wrap">
          {(["whatsapp", "ai", "roles", "policies", "catalogo", "prueba", "sistema", "motor", "monitor", "google", "configurar-ia"] as const).map((tab, i) => (
            <TabsTrigger key={tab} value={tab} className="data-[state=active]:bg-transparent data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none px-5 py-3 font-medium">
              {["WhatsApp", "Agente IA", "Roles", "Políticas", "Catálogo", "Prueba IA", "Sistema", "Motor Comercial", "Monitor", "Google Calendar", "Configurar IA"][i]}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="whatsapp"><WhatsAppTab /></TabsContent>
        <TabsContent value="ai"><AITab /></TabsContent>
        <TabsContent value="roles"><RolesTab /></TabsContent>
        <TabsContent value="policies"><PoliciesTab /></TabsContent>
        <TabsContent value="catalogo"><CatalogPolicyTab /></TabsContent>
        <TabsContent value="prueba"><TestConversationTab /></TabsContent>
        <TabsContent value="sistema"><SistemaTab /></TabsContent>
        <TabsContent value="motor"><CommercialEngineTab /></TabsContent>
        <TabsContent value="monitor"><ConnectionMonitorTab /></TabsContent>
        <TabsContent value="google"><GoogleCalendarTab /></TabsContent>
        <TabsContent value="configurar-ia"><ConfigurarIATab /></TabsContent>
      </Tabs>
    </div>
  );
}
