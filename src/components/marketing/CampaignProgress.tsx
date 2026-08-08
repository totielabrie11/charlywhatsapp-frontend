import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  Loader2, Pause, Play, X, RotateCcw, CheckCircle, Clock,
} from "lucide-react";
import { getSocket } from "@/hooks/useSocket";

import { apiFetch } from "@/lib/api";
interface ProgressData {
  campaignId: number;
  status: string;
  sent: number;
  failed: number;
  pending: number;
  total: number;
  estimatedSecondsLeft: number | null;
  rateMs: number;
}

const STATUS_LABEL: Record<string, string> = {
  sending: "Enviando...",
  paused: "En pausa",
  sent: "Envío completado",
  cancelled: "Cancelado",
};

const STATUS_COLOR: Record<string, string> = {
  sending: "text-violet-700",
  paused: "text-amber-700",
  sent: "text-emerald-700",
  cancelled: "text-muted-foreground",
};

function fmtEta(secs: number | null): string | null {
  if (!secs || secs <= 0) return null;
  if (secs < 60) return `~${secs}s`;
  return `~${Math.ceil(secs / 60)} min`;
}

export function CampaignProgress({
  campaignId,
  onDone,
}: {
  campaignId: number;
  onDone?: () => void;
}) {
  const [data, setData] = useState<ProgressData | null>(null);
  const [busy, setBusy] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const doneRef = useRef(false);

  const stopPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const fetchProgress = async () => {
    try {
      const p: ProgressData = await apiFetch(
        `/marketing/campaigns/${campaignId}/progress`,
      );
      setData(p);
      if (!doneRef.current && (p.status === "sent" || p.status === "cancelled")) {
        doneRef.current = true;
        stopPolling();
        onDone?.();
      }
    } catch (e) {
      console.error("[CampaignProgress] fetch error", e);
    }
  };

  useEffect(() => {
    doneRef.current = false;
    fetchProgress();
    pollRef.current = setInterval(fetchProgress, 3000);

    const socket = getSocket();
    const onProgress = (d: ProgressData) => {
      if (d.campaignId === campaignId) setData(d);
    };
    const onFinished = (d: { campaignId: number }) => {
      if (d.campaignId === campaignId) {
        fetchProgress();
        stopPolling();
      }
    };
    socket?.on("campaign:progress", onProgress);
    socket?.on("campaign:finished", onFinished);

    return () => {
      stopPolling();
      socket?.off("campaign:progress", onProgress);
      socket?.off("campaign:finished", onFinished);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId]);

  const action = async (endpoint: string) => {
    setBusy(true);
    try {
      await apiFetch(`/marketing/campaigns/${campaignId}/${endpoint}`, {
        method: "POST",
      });
      await fetchProgress();
    } catch (e: any) {
      console.error(e);
      alert("Error: " + (e?.message ?? "desconocido"));
    } finally {
      setBusy(false);
    }
  };

  if (!data) {
    return (
      <div className="flex items-center gap-2 text-muted-foreground text-sm py-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Cargando progreso...
      </div>
    );
  }

  const pct =
    data.total > 0
      ? Math.round(((data.sent + data.failed) / data.total) * 100)
      : 0;
  const isSending = data.status === "sending";
  const isPaused = data.status === "paused";
  const isActive = isSending || isPaused;
  const isDone = data.status === "sent" || data.status === "cancelled";
  const eta = fmtEta(data.estimatedSecondsLeft);

  return (
    <div className="rounded-xl border bg-muted/30 p-4 space-y-3">
      {/* Status row */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className={`flex items-center gap-2 text-sm font-medium ${STATUS_COLOR[data.status] ?? ""}`}>
          {isSending && <Loader2 className="w-4 h-4 animate-spin" />}
          {isPaused && <Pause className="w-4 h-4" />}
          {data.status === "sent" && <CheckCircle className="w-4 h-4" />}
          {data.status === "cancelled" && <X className="w-4 h-4" />}
          <span>{STATUS_LABEL[data.status] ?? data.status}</span>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span className="text-emerald-600 font-medium">{data.sent} enviados</span>
          {data.failed > 0 && (
            <span className="text-destructive font-medium">{data.failed} fallidos</span>
          )}
          {isActive && (
            <span className="text-muted-foreground">{data.pending} pendientes</span>
          )}
          {isSending && eta && (
            <span className="flex items-center gap-1 text-muted-foreground">
              <Clock className="w-3 h-3" />
              {eta}
            </span>
          )}
        </div>
      </div>

      {/* Progress bar */}
      <Progress value={pct} className="h-2" />
      <p className="text-xs text-muted-foreground text-right -mt-1">{pct}%</p>

      {/* Controls */}
      {isActive && (
        <div className="flex gap-2 flex-wrap">
          {isSending && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs gap-1.5"
              onClick={() => action("pause")}
              disabled={busy}
            >
              {busy ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Pause className="w-3 h-3" />
              )}
              Pausar
            </Button>
          )}
          {isPaused && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs gap-1.5 text-emerald-700 border-emerald-300 hover:bg-emerald-50"
              onClick={() => action("resume")}
              disabled={busy}
            >
              {busy ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Play className="w-3 h-3" />
              )}
              Reanudar
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-xs gap-1.5 text-destructive hover:bg-destructive/10 border-destructive/30"
            onClick={() => {
              if (confirm("¿Cancelar el envío en curso?")) action("cancel");
            }}
            disabled={busy}
          >
            <X className="w-3 h-3" />
            Cancelar
          </Button>
        </div>
      )}

      {/* Retry failed */}
      {isDone && data.failed > 0 && (
        <Button
          size="sm"
          variant="outline"
          className="h-7 text-xs gap-1.5"
          onClick={() => action("retry-failed")}
          disabled={busy}
        >
          {busy ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <RotateCcw className="w-3 h-3" />
          )}
          Reintentar {data.failed} fallido{data.failed !== 1 ? "s" : ""}
        </Button>
      )}
    </div>
  );
}
