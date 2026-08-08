import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { io, Socket } from "socket.io-client";
import { useToast } from "@/hooks/use-toast";
import { getMessage } from "@workspace/api-client-react";
import type { Conversation } from "@workspace/api-client-react";
import { runCrmAutoSync } from "@/hooks/useCrmAutoSync";

import { getToken } from "@clerk/react";
import { API_BASE } from "@/lib/api";

// Frontend's own base path (Vite) — used only for the notification icon
// asset below, which is served by the frontend itself, not the API.
const APP_BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

let globalSocket: Socket | null = null;

/** Play a soft double-beep using Web Audio API — no audio file required */
function playNotificationSound() {
  try {
    const AudioCtx =
      window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();

    function beep(startTime: number, freq: number, duration: number) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, startTime);
      gain.gain.setValueAtTime(0, startTime);
      gain.gain.linearRampToValueAtTime(0.15, startTime + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
      osc.start(startTime);
      osc.stop(startTime + duration);
    }

    beep(ctx.currentTime, 880, 0.15);
    beep(ctx.currentTime + 0.2, 1100, 0.15);
  } catch (_) {
    // AudioContext may be blocked before first user interaction — silent fallback
  }
}

export function useSocket() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const initialized = useRef(false);

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;

    const socket = io(API_BASE, {
      path: "/api/socket.io/",
      transports: ["websocket", "polling"],
      auth: (cb) => {
        getToken()
          .then((token) => cb({ token }))
          .catch(() => cb({}));
      },
    });

    globalSocket = socket;

    socket.on("connect", () => {
      console.info("[WS] Socket connected:", socket.id);
      // CRM auto-sync on reconnect is handled by useCrmAutoSync() in AppInner
      // (fires on mount + visibilitychange). No duplicate call needed here.
    });

    socket.on("disconnect", (reason) => {
      console.info("[WS] Socket disconnected:", reason);
    });

    socket.on("connect_error", (err) => {
      console.warn("[WS] Connection error:", err.message);
    });

    // ── New message received (inbound from WhatsApp client OR outbound auto-reply) ──
    socket.on(
      "message:new",
      (data: {
        conversationId: number;
        contactName: string;
        preview: string;
        direction?: string;
        messageId?: number;
      }) => {
        const now = new Date().toISOString();
        const isInbound = data.direction !== "outbound";

        // Optimistic update: mutate conversation list cache immediately.
        // Also update status so badge appears without waiting for the server refetch:
        // – inbound → "waiting" (En espera) for auto-managed statuses
        // – outbound → "unanswered" (Sin respuesta) for auto-managed statuses
        const AUTO_MANAGED = new Set(["active", "waiting", "unanswered"]);
        queryClient.setQueriesData<Conversation[]>(
          { queryKey: ["/api/conversations"] },
          (old) => {
            if (!old) return old;
            return old.map((conv) => {
              if (conv.id !== data.conversationId) return conv;
              const nextStatus = AUTO_MANAGED.has(conv.status)
                ? (isInbound ? "waiting" : "unanswered")
                : conv.status; // preserve manual tags
              return {
                ...conv,
                lastMessage: data.preview,
                lastMessageAt: now,
                status: nextStatus,
                unreadCount: isInbound
                  ? (conv.unreadCount || 0) + 1
                  : conv.unreadCount,
              };
            });
          },
        );
        // The list itself is cheap (no message bodies/media), safe to resync fully.
        queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
        queryClient.invalidateQueries({ queryKey: ["/api/dashboard/stats"] });
        queryClient.invalidateQueries({ queryKey: ["/api/dashboard/activity"] });
        queryClient.invalidateQueries({ queryKey: ["/api/tasks"] });

        // For the conversation detail (which can carry heavy media payloads),
        // avoid a full refetch. If it's cached (open now or recently viewed),
        // fetch just the new message and splice it into the cache; otherwise
        // there's nothing to patch and it will load fresh next time it opens.
        const detailKeyPrefix = `/api/conversations/${data.conversationId}`;
        const hasCachedDetail = queryClient
          .getQueryCache()
          .findAll({ queryKey: [detailKeyPrefix] })
          .some((q) => q.state.data !== undefined);

        if (data.messageId && hasCachedDetail) {
          getMessage(data.messageId)
            .then((msg) => {
              queryClient.setQueriesData(
                { queryKey: [detailKeyPrefix] },
                (old: any) => {
                  if (!old?.messages) return old;
                  if (old.messages.some((m: any) => m.id === msg.id)) return old;
                  return { ...old, messages: [...old.messages, msg] };
                },
              );
            })
            .catch(() => {
              // Fallback: if the single-message fetch fails, resync the whole thread.
              queryClient.invalidateQueries({ queryKey: [detailKeyPrefix] });
            });
        } else if (hasCachedDetail) {
          // No messageId (older/unexpected event shape) — fall back to a full resync.
          queryClient.invalidateQueries({ queryKey: [detailKeyPrefix] });
        }

        // Notifications only for inbound messages
        if (isInbound) {
          playNotificationSound();

          if (
            document.hidden &&
            "Notification" in window &&
            Notification.permission === "granted"
          ) {
            new Notification(`📩 ${data.contactName}`, {
              body: data.preview,
              icon: `${APP_BASE}/favicon.svg`,
              tag: `msg-${data.conversationId}`,
            });
          }

          toast({
            title: `📩 ${data.contactName}`,
            description: data.preview,
            duration: 4000,
          });
        }
      },
    );

    // ── WhatsApp connection status changed ───────────────────────────────────
    socket.on("status:changed", () => {
      queryClient.invalidateQueries({ queryKey: ["/api/whatsapp/status"] });
    });

    // ── Message delivery status updated (pending→sending→sent/failed) ────────
    socket.on(
      "message:status_changed",
      (data: { messageId: number; conversationId: number; status: string }) => {
        // Patch the cached conversation detail so ticks update instantly
        queryClient.setQueriesData(
          { queryKey: [`/api/conversations/${data.conversationId}`] },
          (old: any) => {
            if (!old?.messages) return old;
            return {
              ...old,
              messages: old.messages.map((m: any) =>
                m.id === data.messageId ? { ...m, status: data.status } : m,
              ),
            };
          },
        );
      },
    );

    // ── Message reaction received (from us or from the contact) ─────────────
    socket.on(
      "message:reaction",
      (data: { messageId: number; emoji: string; fromMe: boolean; senderJid: string }) => {
        // Patch every cached conversation detail that contains this message
        queryClient.setQueriesData(
          { predicate: (q) => typeof q.queryKey[0] === "string" && (q.queryKey[0] as string).startsWith("/api/conversations/") },
          (old: any) => {
            if (!old?.messages) return old;
            return {
              ...old,
              messages: old.messages.map((m: any) => {
                if (m.id !== data.messageId) return m;
                // Remove previous reaction from this sender, add new one (or keep removed if emoji="")
                const others = (m.reactions ?? []).filter((r: any) => r.senderJid !== data.senderJid);
                const reactions = data.emoji
                  ? [...others, { emoji: data.emoji, senderJid: data.senderJid, fromMe: data.fromMe }]
                  : others;
                return { ...m, reactions };
              }),
            };
          },
        );
      },
    );

    // ── Conversation updated (AI classification, auto-reply) ─────────────────
    socket.on("conversation:updated", (data: { id: number }) => {
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      queryClient.invalidateQueries({
        queryKey: [`/api/conversations/${data.id}`],
      });
    });

    // ── WhatsApp history sync complete ───────────────────────────────────────
    // Fired after messaging-history.set imports historical chats/messages.
    // Refetch conversations so newly imported threads appear, then auto-sync
    // to link history-imported conversations to existing CRM clients.
    socket.on("conversations:synced", () => {
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/stats"] });
      // Auto-sync after history import: links newly-imported threads to CRM clients.
      // Deferred so the invalidation refetch lands first, avoiding a mid-render cascade.
      setTimeout(() => runCrmAutoSync(queryClient), 0);
    });

    // ── Client created / renamed / imported / deleted ─────────────────────────
    // The server-side JOIN already reflects the updated client name/photo on the
    // next conversations fetch — invalidation is sufficient; no extra auto-sync needed.
    socket.on("client:updated", () => {
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      queryClient.invalidateQueries({ queryKey: ["/api/clients"] });
    });

    // ── Task eligible for Calendar sync ──────────────────────────────────────
    // Fired after a task with dueAt + calendarEventType is created.
    // We dispatch a CustomEvent on window so CalendarSyncBanner can pick it
    // up without needing prop drilling or context.
    socket.on(
      "task:calendar_eligible",
      (data: {
        taskId: number;
        title: string;
        calendarEventType: string;
        dueAt: string;
        clientName: string | null;
      }) => {
        window.dispatchEvent(
          new CustomEvent("calendar:eligible", { detail: data }),
        );
      },
    );

    // ── AI detected a temporal commitment in an inbound message ──────────────
    // Fired by processIncomingMessage when the text contains expressions like
    // "hablamos el lunes", "te llamo a las 15", "nos vemos mañana", etc.
    socket.on(
      "conversation:commitment_detected",
      (data: {
        conversationId: number;
        clientId: number | null;
        estimatedAt: string | null;
        summary: string;
        messageSnippet: string;
        contactName: string;
      }) => {
        window.dispatchEvent(
          new CustomEvent("commitment:detected", { detail: data }),
        );
      },
    );

    // ── 30-min task reminder ─────────────────────────────────────────────────
    // Fired by reminderService 30 min before a calendar-linked task.
    socket.on(
      "task:reminder",
      (data: {
        taskId: number;
        title: string;
        dueAt: string;
        calendarEventType: string | null;
        clientId: number | null;
        clientName: string | null;
        clientCompany: string | null;
        openTaskTitles: string[];
      }) => {
        window.dispatchEvent(
          new CustomEvent("task:reminder", { detail: data }),
        );
      },
    );

    return () => {
      socket.disconnect();
      globalSocket = null;
      initialized.current = false;
    };
  }, [queryClient, toast]);
}

/** Returns the global Socket.io instance (null if not yet connected) */
export function getSocket(): Socket | null {
  return globalSocket;
}

/** Request browser notification permission on app load */
export function requestNotificationPermission() {
  if ("Notification" in window && Notification.permission === "default") {
    Notification.requestPermission();
  }
}
