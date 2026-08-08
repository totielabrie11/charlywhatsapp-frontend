import { useEffect } from "react";
import { Link, useLocation } from "wouter";
import { MessageSquare, LayoutDashboard, Users, CheckSquare, Kanban, Files, Settings, LogOut, Megaphone, Keyboard, CalendarDays } from "lucide-react";
import { useGetWhatsAppStatus, getGetWhatsAppStatusQueryKey, getListConversationsQueryOptions } from "@workspace/api-client-react";
import { useQuery } from "@tanstack/react-query";
import { useUser } from "@clerk/react";
import { LogoutButton } from "@/App";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const SHORTCUTS = [
  { keys: ["Enter"],           label: "Enviar mensaje" },
  { keys: ["Shift", "Enter"],  label: "Salto de línea" },
  { keys: ["Ctrl", "Enter"],   label: "También enviar" },
  { keys: ["Ctrl", "K"],       label: "Buscar conversaciones" },
  { keys: ["Ctrl", "N"],       label: "Nuevo mensaje" },
  { keys: ["Ctrl", "F"],       label: "Buscar en conversación" },
  { keys: ["Ctrl", "L"],       label: "Limpiar cuadro de texto" },
  { keys: ["Ctrl", "E"],       label: "Abrir emojis" },
  { keys: ["Alt", "↑ / ↓"],    label: "Cambiar conversación" },
  { keys: ["Shift", "Supr"],   label: "Eliminar conversación" },
  { keys: ["Esc"],             label: "Cerrar ventanas" },
];

function CWLogo({ size = 32 }: { size?: number }) {
  // Motor-in-chat-bubble: Innomotics yellow-green #C5E218 on dark #1C1C1C
  const cx = size / 2;
  const cy = size * 0.45;
  const bubbleR = size * 0.34;
  const statorR = size * 0.22;
  const gapR = size * 0.175;
  const rotorR = size * 0.088;
  const shaftR = size * 0.032;
  const poleW = size * 0.077;
  const poleH = size * 0.077;

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} fill="none" xmlns="http://www.w3.org/2000/svg">
      {/* Background rounded square */}
      <rect width={size} height={size} rx={size * 0.2} fill="#1C1C1C"/>

      {/* Speech bubble circle */}
      <circle cx={cx} cy={cy} r={bubbleR} fill="#C5E218"/>
      {/* Bubble tail (bottom-left) */}
      <path d={`M${cx - bubbleR * 0.7} ${cy + bubbleR * 0.72} L${cx - bubbleR * 1.05} ${cy + bubbleR * 1.18} L${cx - bubbleR * 0.2} ${cy + bubbleR * 1.0} Z`} fill="#C5E218"/>

      {/* Stator outer ring */}
      <circle cx={cx} cy={cy} r={statorR} fill="#1C1C1C"/>
      {/* Air gap (yellow-green fill) */}
      <circle cx={cx} cy={cy} r={gapR} fill="#C5E218"/>

      {/* 4 salient poles */}
      {/* Top */}
      <rect x={cx - poleW / 2} y={cy - gapR - poleH * 0.1} width={poleW} height={poleH} rx={1.5} fill="#1C1C1C"/>
      {/* Bottom */}
      <rect x={cx - poleW / 2} y={cy + gapR - poleH * 0.9} width={poleW} height={poleH} rx={1.5} fill="#1C1C1C"/>
      {/* Left */}
      <rect x={cx - gapR - poleW * 0.1} y={cy - poleH / 2} width={poleH} height={poleW} rx={1.5} fill="#1C1C1C"/>
      {/* Right */}
      <rect x={cx + gapR - poleH * 0.9} y={cy - poleH / 2} width={poleH} height={poleW} rx={1.5} fill="#1C1C1C"/>

      {/* Rotor */}
      <circle cx={cx} cy={cy} r={rotorR} fill="#1C1C1C"/>
      {/* Shaft */}
      <circle cx={cx} cy={cy} r={shaftR} fill="#C5E218"/>
    </svg>
  );
}

/** Format unread count: cap at 99+ like WhatsApp Desktop. */
function fmtBadge(n: number): string {
  return n > 99 ? "99+" : String(n);
}

export function Sidebar({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { user } = useUser();
  const { data: wpStatus } = useGetWhatsAppStatus({ query: { queryKey: getGetWhatsAppStatusQueryKey(), refetchInterval: 10000 } });

  // ── Global unread counter ────────────────────────────────────────────────
  // Subscribes to the existing conversations cache — no extra fetches, no
  // polling.  Updates automatically whenever useSocket mutates the cache
  // (message:new) or the user opens a conversation (unreadCount → 0).
  const { data: conversations } = useQuery<any[]>({
    ...getListConversationsQueryOptions(),
    // staleTime: Infinity lets this subscriber piggyback on the cache
    // populated by the /conversations page's own useListConversations()
    // without ever triggering a redundant fetch of its own once real data
    // exists there.
    staleTime: Infinity,
    enabled: true,
  });
  const totalUnread = (conversations ?? []).filter((c) => (c.unreadCount ?? 0) > 0).length;

  // Update browser tab title and PWA app badge.
  useEffect(() => {
    const label = totalUnread > 0 ? `(${fmtBadge(totalUnread)}) CharlyWhatsapp` : "CharlyWhatsapp";
    document.title = label;
    // Navigator Badge API — supported in Chrome PWA; silently ignored elsewhere.
    if ("setAppBadge" in navigator) {
      (navigator as any).setAppBadge(totalUnread).catch(() => {});
    }
  }, [totalUnread]);

  const navItems = [
    { name: "Panel", href: "/", icon: LayoutDashboard },
    { name: "Conversaciones", href: "/conversations", icon: MessageSquare },
    { name: "Clientes", href: "/clients", icon: Users },
    { name: "Pipeline", href: "/pipeline", icon: Kanban },
    { name: "Marketing", href: "/marketing", icon: Megaphone },
    { name: "Tareas", href: "/tasks", icon: CheckSquare },
    { name: "Documentos", href: "/documents", icon: Files },
    { name: "Calendario", href: "/calendar", icon: CalendarDays },
  ];

  // Cast to extended type to include new states (reconnecting, error)
  type WaState = "disconnected" | "connecting" | "qr_ready" | "connected" | "reconnecting" | "error";
  const waState = (wpStatus?.state as WaState) ?? "disconnected";
  const waDot =
    waState === "connected" ? "bg-emerald-400" :
    waState === "connecting" || waState === "reconnecting" || waState === "qr_ready" ? "bg-yellow-400 animate-pulse" :
    "bg-red-400";
  const waLabel =
    waState === "connected" ? "Conectado" :
    waState === "connecting" ? "Conectando…" :
    waState === "qr_ready" ? "Esperando QR" :
    waState === "reconnecting" ? "Reconectando…" :
    waState === "error" ? "Error" :
    "Desconectado";

  return (
    <div className="flex h-screen bg-background">
      {/* Sidebar */}
      <div className="w-64 flex-shrink-0 bg-sidebar text-sidebar-foreground border-r border-sidebar-border flex flex-col">
        {/* Logo */}
        <div className="h-16 flex items-center px-5 border-b border-sidebar-border gap-3 flex-shrink-0">
          <CWLogo size={32} />
          <span className="font-bold text-base tracking-tight leading-tight">
            Charly<span className="text-accent">Whatsapp</span>
          </span>
        </div>

        {/* WhatsApp status chip */}
        <div className="px-4 pt-4">
          <Link href="/settings">
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-sidebar-accent border border-sidebar-border cursor-pointer hover:opacity-80 transition-opacity">
              <div className={`w-2 h-2 rounded-full flex-shrink-0 ${waDot}`} />
              <span className="text-xs font-medium truncate">{waLabel}</span>
              {wpStatus?.phoneNumber && waState === "connected" && (
                <span className="text-[10px] text-muted-foreground ml-auto truncate">{wpStatus.phoneNumber}</span>
              )}
            </div>
          </Link>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto py-4">
          <ul className="space-y-0.5 px-3">
            {navItems.map((item) => {
              const isActive = location === item.href || (item.href !== "/" && location.startsWith(item.href));
              const Icon = item.icon;
              const isConversations = item.href === "/conversations";
              const showBadge = isConversations && totalUnread > 0;
              return (
                <li key={item.name}>
                  <Link
                    href={item.href}
                    className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors text-sm font-medium ${
                      isActive
                        ? "bg-primary text-primary-foreground"
                        : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground"
                    }`}
                  >
                    <Icon className="w-4 h-4 flex-shrink-0" />
                    <span className="flex-1">{item.name}</span>
                    {showBadge && (
                      <span className={`
                        inline-flex items-center justify-center
                        min-w-[18px] h-[18px] px-1
                        rounded-full text-[10px] font-bold leading-none
                        ${isActive
                          ? "bg-white/25 text-white"
                          : "bg-emerald-500 text-white"}
                      `}>
                        {fmtBadge(totalUnread)}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Settings */}
        <div className="p-3 border-t border-sidebar-border">
          <Link
            href="/settings"
            className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors text-sm font-medium ${
              location === "/settings"
                ? "bg-primary text-primary-foreground"
                : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground"
            }`}
          >
            <Settings className="w-4 h-4 flex-shrink-0" />
            Configuración
          </Link>

          {user && (
            <div className="mt-2 flex items-center gap-2 px-3 py-2 rounded-lg">
              <div className="w-7 h-7 rounded-full bg-sidebar-accent flex items-center justify-center text-xs font-semibold flex-shrink-0">
                {(user.firstName?.[0] ?? user.primaryEmailAddress?.emailAddress?.[0] ?? "?").toUpperCase()}
              </div>
              <span className="text-xs text-sidebar-foreground/75 truncate flex-1">
                {user.firstName || user.primaryEmailAddress?.emailAddress}
              </span>

              {/* Keyboard shortcuts hint — very subtle */}
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    title="Atajos de teclado"
                    className="text-sidebar-foreground/30 hover:text-sidebar-foreground/70 transition-colors flex-shrink-0"
                  >
                    <Keyboard className="w-3.5 h-3.5" />
                  </button>
                </PopoverTrigger>
                <PopoverContent side="top" align="end" className="w-72 p-3">
                  <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                    Atajos de teclado
                  </p>
                  <div className="space-y-1">
                    {SHORTCUTS.map(({ keys, label }) => (
                      <div key={label} className="flex items-center justify-between gap-2">
                        <span className="text-xs text-foreground/70">{label}</span>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          {keys.map(k => (
                            <kbd key={k} className="inline-flex items-center px-1.5 py-0.5 rounded border border-border bg-muted text-[10px] font-mono text-foreground/60 leading-none">
                              {k}
                            </kbd>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </PopoverContent>
              </Popover>

              <LogoutButton className="text-sidebar-foreground/50 hover:text-sidebar-foreground transition-colors flex-shrink-0">
                <LogOut className="w-4 h-4" />
              </LogoutButton>
            </div>
          )}
        </div>
      </div>

      {/* Main content */}
      <div className="flex-1 flex flex-col overflow-hidden">
        <main className="flex-1 overflow-y-auto p-6 md:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
