import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Megaphone, CalendarClock, SendHorizonal, LayoutTemplate,
  FolderOpen, Users, ChevronRight, Loader2, TrendingUp,
} from "lucide-react";

import { apiFetch } from "@/lib/api";
interface Stats {
  totalCampaigns: number;
  scheduledCampaigns: number;
  sentCampaigns: number;
  totalTemplates: number;
  totalAssets: number;
}

export default function Marketing() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch("/marketing/stats")
      .then(setStats)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const cards = [
    {
      title: "Campañas",
      value: stats?.totalCampaigns ?? 0,
      icon: Megaphone,
      color: "text-violet-600",
      bg: "bg-violet-50",
      href: "/marketing/campaigns",
      description: "Total de campañas creadas",
    },
    {
      title: "Programadas",
      value: stats?.scheduledCampaigns ?? 0,
      icon: CalendarClock,
      color: "text-amber-600",
      bg: "bg-amber-50",
      href: "/marketing/campaigns",
      description: "Campañas agendadas para envío",
    },
    {
      title: "Enviadas",
      value: stats?.sentCampaigns ?? 0,
      icon: SendHorizonal,
      color: "text-emerald-600",
      bg: "bg-emerald-50",
      href: "/marketing/campaigns",
      description: "Campañas completadas",
    },
    {
      title: "Plantillas",
      value: stats?.totalTemplates ?? 0,
      icon: LayoutTemplate,
      color: "text-blue-600",
      bg: "bg-blue-50",
      href: "/marketing/templates",
      description: "Mensajes reutilizables",
    },
    {
      title: "Biblioteca",
      value: stats?.totalAssets ?? 0,
      icon: FolderOpen,
      color: "text-pink-600",
      bg: "bg-pink-50",
      href: "/marketing/assets",
      description: "Archivos disponibles",
    },
    {
      title: "Segmentos",
      value: "→",
      icon: Users,
      color: "text-teal-600",
      bg: "bg-teal-50",
      href: "/marketing/segments",
      description: "Filtros inteligentes de clientes",
    },
  ];

  return (
    <div className="p-6 space-y-8 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground flex items-center gap-3">
            <Megaphone className="w-8 h-8 text-violet-600" />
            Marketing
          </h1>
          <p className="text-muted-foreground mt-1">
            Campañas, plantillas y biblioteca de archivos para tus envíos masivos.
          </p>
        </div>
        <Link href="/marketing/campaigns">
          <Button className="gap-2">
            <Megaphone className="w-4 h-4" />
            Nueva campaña
          </Button>
        </Link>
      </div>

      {/* Metric cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
        {cards.map((card) => (
          <Card
            key={card.title}
            className={`relative overflow-hidden transition-shadow ${card.href ? "hover:shadow-md cursor-pointer" : "opacity-70"}`}
          >
            {card.href ? (
              <Link href={card.href}>
                <CardContent className="p-5">
                  <MetricCardInner card={card} loading={loading} />
                </CardContent>
              </Link>
            ) : (
              <CardContent className="p-5">
                <MetricCardInner card={card} loading={loading} />
              </CardContent>
            )}
          </Card>
        ))}
      </div>

      {/* Quick-access modules */}
      <div className="grid md:grid-cols-3 gap-4">
        <QuickLink
          href="/marketing/campaigns"
          icon={Megaphone}
          title="Campañas"
          desc="Creá y gestioná tus campañas de WhatsApp masivo."
          color="violet"
        />
        <QuickLink
          href="/marketing/templates"
          icon={LayoutTemplate}
          title="Plantillas"
          desc="Diseñá mensajes reutilizables con archivos adjuntos."
          color="blue"
        />
        <QuickLink
          href="/marketing/assets"
          icon={FolderOpen}
          title="Biblioteca"
          desc="Subí y organizá imágenes, PDFs, audios y más."
          color="pink"
        />
      </div>

      {/* Coming soon section */}
      <div className="grid md:grid-cols-4 gap-4">
        <QuickLink
          href="/marketing/segments"
          icon={Users}
          title="Segmentos"
          desc="Filtros visuales inteligentes para elegir el público de cada campaña."
          color="teal"
        />
      </div>

      <Card className="border-dashed bg-muted/30">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
            <TrendingUp className="w-4 h-4" />
            Próximamente
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2">
            {["Estadísticas", "Programación", "Automatizaciones", "IA Comercial"].map(f => (
              <Badge key={f} variant="outline" className="text-xs text-muted-foreground">{f}</Badge>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function MetricCardInner({ card, loading }: { card: any; loading: boolean }) {
  return (
    <div className="flex items-start justify-between">
      <div>
        <p className="text-sm text-muted-foreground mb-1">{card.title}</p>
        {loading ? (
          <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
        ) : (
          <p className="text-3xl font-bold text-foreground">{card.value}</p>
        )}
        <p className="text-xs text-muted-foreground mt-1">{card.description}</p>
        {card.soon && <Badge variant="secondary" className="text-[10px] mt-2">Próximamente</Badge>}
      </div>
      <div className={`${card.bg} p-2.5 rounded-xl`}>
        <card.icon className={`w-5 h-5 ${card.color}`} />
      </div>
    </div>
  );
}

function QuickLink({ href, icon: Icon, title, desc, color }: {
  href: string; icon: any; title: string; desc: string; color: string;
}) {
  const colors: Record<string, string> = {
    violet: "text-violet-600 bg-violet-50",
    blue: "text-blue-600 bg-blue-50",
    pink: "text-pink-600 bg-pink-50",
    teal: "text-teal-600 bg-teal-50",
  };
  return (
    <Link href={href}>
      <Card className="h-full hover:shadow-md transition-shadow cursor-pointer group">
        <CardContent className="p-5 flex items-start gap-4">
          <div className={`p-2.5 rounded-xl ${colors[color]}`}>
            <Icon className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-sm text-foreground">{title}</p>
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{desc}</p>
          </div>
          <ChevronRight className="w-4 h-4 text-muted-foreground group-hover:translate-x-1 transition-transform flex-shrink-0 mt-0.5" />
        </CardContent>
      </Card>
    </Link>
  );
}
