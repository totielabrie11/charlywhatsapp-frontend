import { useLocation } from "wouter";
import { MessageSquare, Users, Kanban, CheckSquare } from "lucide-react";

const basePath = (import.meta.env.BASE_URL ?? "/").replace(/\/$/, "");

function CWLogo({ size = 40 }: { size?: number }) {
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
      <rect width={size} height={size} rx={size * 0.2} fill="#1C1C1C" />
      <circle cx={cx} cy={cy} r={bubbleR} fill="#C5E218" />
      <path d={`M${cx - bubbleR * 0.7} ${cy + bubbleR * 0.72} L${cx - bubbleR * 1.05} ${cy + bubbleR * 1.18} L${cx - bubbleR * 0.2} ${cy + bubbleR * 1.0} Z`} fill="#C5E218" />
      <circle cx={cx} cy={cy} r={statorR} fill="#1C1C1C" />
      <circle cx={cx} cy={cy} r={gapR} fill="#C5E218" />
      <rect x={cx - poleW / 2} y={cy - gapR - poleH * 0.1} width={poleW} height={poleH} rx={1.5} fill="#1C1C1C" />
      <rect x={cx - poleW / 2} y={cy + gapR - poleH * 0.9} width={poleW} height={poleH} rx={1.5} fill="#1C1C1C" />
      <rect x={cx - gapR - poleW * 0.1} y={cy - poleH / 2} width={poleH} height={poleW} rx={1.5} fill="#1C1C1C" />
      <rect x={cx + gapR - poleH * 0.9} y={cy - poleH / 2} width={poleH} height={poleW} rx={1.5} fill="#1C1C1C" />
      <circle cx={cx} cy={cy} r={rotorR} fill="#1C1C1C" />
      <circle cx={cx} cy={cy} r={shaftR} fill="#C5E218" />
    </svg>
  );
}

const FEATURES = [
  { icon: MessageSquare, title: "Conversaciones", desc: "Todo tu WhatsApp de negocio en un panel con etiquetas y respuestas asistidas por IA." },
  { icon: Users, title: "Clientes", desc: "Base de clientes unificada, sin duplicados, lista para tu equipo." },
  { icon: Kanban, title: "Pipeline", desc: "Oportunidades y seguimiento comercial en un tablero simple." },
  { icon: CheckSquare, title: "Tareas", desc: "Seguimientos automáticos para que ninguna conversación se pierda." },
];

export default function Landing() {
  const [, setLocation] = useLocation();

  return (
    <div className="min-h-[100dvh] bg-background">
      <header className="flex items-center justify-between px-6 md:px-10 h-16 border-b border-border">
        <div className="flex items-center gap-3">
          <CWLogo size={32} />
          <span className="font-bold text-base tracking-tight leading-tight text-foreground">
            Charly<span className="text-accent-foreground bg-accent px-1 rounded">Whatsapp</span>
          </span>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => setLocation("/sign-in")}
            className="text-sm font-medium text-foreground/80 hover:text-foreground px-3 py-2 rounded-lg transition-colors"
            data-testid="button-landing-sign-in"
          >
            Iniciar sesión
          </button>
          <button
            onClick={() => setLocation("/sign-up")}
            className="text-sm font-medium bg-primary text-primary-foreground px-4 py-2 rounded-lg hover:opacity-90 transition-opacity"
            data-testid="button-landing-sign-up"
          >
            Crear cuenta
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 md:px-10 pt-16 md:pt-24 pb-20 text-center">
        <h1 className="text-3xl md:text-5xl font-bold tracking-tight text-foreground leading-tight">
          El CRM de WhatsApp para tu equipo comercial
        </h1>
        <p className="mt-5 text-base md:text-lg text-muted-foreground max-w-2xl mx-auto">
          Centralizá conversaciones, clientes y oportunidades en un solo lugar, con respuestas
          asistidas por IA y tu propio espacio de trabajo privado.
        </p>
        <div className="mt-8 flex items-center justify-center gap-3">
          <button
            onClick={() => setLocation("/sign-up")}
            className="text-sm font-semibold bg-primary text-primary-foreground px-6 py-3 rounded-lg hover:opacity-90 transition-opacity"
            data-testid="button-hero-sign-up"
          >
            Empezar gratis
          </button>
          <button
            onClick={() => setLocation("/sign-in")}
            className="text-sm font-semibold border border-border px-6 py-3 rounded-lg hover:bg-muted transition-colors text-foreground"
            data-testid="button-hero-sign-in"
          >
            Ya tengo cuenta
          </button>
        </div>

        <div className="mt-20 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-5 text-left">
          {FEATURES.map((f) => (
            <div key={f.title} className="rounded-2xl border border-card-border bg-card p-5">
              <f.icon className="w-6 h-6 text-primary mb-3" />
              <h3 className="font-semibold text-card-foreground">{f.title}</h3>
              <p className="mt-1.5 text-sm text-muted-foreground">{f.desc}</p>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
