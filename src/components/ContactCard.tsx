/**
 * ContactCard — renders WhatsApp-shared vCard contacts inside the chat.
 *
 * Features:
 *  • Single contact  → compact card with primary phone/email + action buttons
 *  • Multiple contacts → list with per-contact "Ver" button
 *  • ContactDetailModal → full vCard info + CRM actions:
 *      - Crear cliente (reuses CreateClientForm, pre-filled from vCard,
 *        multiple phones saved as "Tel. alt." in observaciones)
 *      - Buscar cliente existente (search + link to conversation)
 *      - Guardar en historial (close — data already persisted)
 *  • Auto-detects if phone already belongs to an existing client
 */

import { useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  User, Phone, Mail, Building2, Briefcase, MapPin, Globe,
  FileText, UserPlus, Search, ChevronDown, ChevronUp,
  ExternalLink, Check, AlertCircle, X, Users, Loader2,
} from "lucide-react";
import { useListClients, useUpdateClient } from "@workspace/api-client-react";
import { CreateClientForm } from "@/components/CreateClientForm";
import type { ParsedContact } from "@/lib/contact-utils";

export type { ParsedContact } from "@/lib/contact-utils";

import { API_BASE, authHeaders } from "@/lib/api";

// Frontend's own base path (Vite) — used only for the same-app navigation
// below, which stays on the frontend, not the API.
const APP_BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function displayName(c: ParsedContact): string {
  return (
    c.fullName ||
    [c.firstName, c.lastName].filter(Boolean).join(" ") ||
    c.organization ||
    c.phones[0]?.number ||
    "Contacto"
  );
}

function initials(name: string): string {
  return name.split(" ").slice(0, 2).map(w => w[0]?.toUpperCase() ?? "").join("");
}

async function linkToConversation(conversationId: number, clientId: number) {
  await fetch(`${API_BASE}/api/conversations/${conversationId}`, {
    method: "PATCH",
    headers: await authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ clientId }),
  });
}

/** Build vCard data → CreateClientForm defaultValues.
 *  Primary phone: first phone number.
 *  Extra phones: appended to notes as "Tel. alt. (tipo): número". */
function buildCreateDefaults(contact: ParsedContact) {
  const primaryPhone = contact.phones[0]?.number ?? "";
  const altPhones = contact.phones
    .slice(1)
    .map(p => `Tel. alt. (${p.type}): ${p.number}`)
    .join("\n");

  const vcardNotes = contact.notes ?? "";
  const notes = [vcardNotes, altPhones].filter(Boolean).join("\n");

  return {
    name:    displayName(contact),
    company: contact.organization ?? "",
    phone:   primaryPhone,
    email:   contact.emails[0]?.address ?? "",
    notes,
  };
}

// ─── Inline bubble card ────────────────────────────────────────────────────────

interface ContactCardProps {
  contacts: ParsedContact[];
  conversationId?: number;
  isInbound: boolean;
}

export function ContactCard({ contacts, conversationId, isInbound }: ContactCardProps) {
  const [detailContact, setDetailContact] = useState<ParsedContact | null>(null);

  if (!contacts.length) return null;

  const outer   = isInbound ? "border-border/80 bg-white" : "border-white/20 bg-white/10";
  const divider = isInbound ? "border-border"              : "border-white/20";
  const textMain = isInbound ? "text-foreground"           : "text-white";
  const textSub  = isInbound ? "text-muted-foreground"     : "text-white/70";
  const avatarBg = isInbound ? "bg-primary/10 text-primary": "bg-white/20 text-white";
  const btnClass = isInbound ? "text-primary hover:bg-muted/50" : "text-white/90 hover:bg-white/10";

  // ── Single contact ──────────────────────────────────────────────────────────
  if (contacts.length === 1) {
    const c     = contacts[0];
    const name  = displayName(c);
    const phone = c.phones[0]?.number;
    const email = c.emails[0]?.address;

    return (
      <>
        <div className={`rounded-xl border overflow-hidden min-w-[220px] max-w-[280px] ${outer}`}>
          <div className="flex items-center gap-3 p-3">
            <div className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0 ${avatarBg}`}>
              {initials(name) || <User className="w-5 h-5" />}
            </div>
            <div className="flex-1 min-w-0">
              <p className={`font-semibold text-sm leading-tight truncate ${textMain}`}>{name}</p>
              {c.organization && <p className={`text-xs truncate mt-0.5 ${textSub}`}>{c.organization}</p>}
            </div>
          </div>

          {(phone || email) && (
            <div className={`border-t ${divider} px-3 py-1.5 space-y-1`}>
              {phone && (
                <div className={`flex items-center gap-1.5 text-xs ${textSub}`}>
                  <Phone className="w-3 h-3 flex-shrink-0" />
                  <span>{phone}</span>
                </div>
              )}
              {email && (
                <div className={`flex items-center gap-1.5 text-xs ${textSub} truncate`}>
                  <Mail className="w-3 h-3 flex-shrink-0" />
                  <span className="truncate">{email}</span>
                </div>
              )}
            </div>
          )}

          <div className={`flex border-t divide-x ${divider}`}>
            <button
              onClick={() => setDetailContact(c)}
              className={`flex-1 py-2 text-xs font-medium transition-colors ${btnClass}`}
            >
              Ver información
            </button>
            <button
              onClick={() => setDetailContact(c)}
              className={`flex-1 py-2 text-xs font-medium transition-colors ${btnClass}`}
            >
              Guardar en CRM
            </button>
          </div>
        </div>

        {detailContact && (
          <ContactDetailModal
            contact={detailContact}
            conversationId={conversationId}
            onClose={() => setDetailContact(null)}
          />
        )}
      </>
    );
  }

  // ── Multiple contacts ───────────────────────────────────────────────────────
  return (
    <>
      <div className={`rounded-xl border overflow-hidden min-w-[220px] max-w-[300px] ${outer}`}>
        <div className={`flex items-center gap-2 px-3 py-2.5 border-b ${divider}`}>
          <Users className={`w-4 h-4 ${textSub}`} />
          <span className={`text-xs font-semibold ${textMain}`}>
            {contacts.length} contactos recibidos
          </span>
        </div>
        {contacts.map((c, i) => {
          const name = displayName(c);
          return (
            <div key={i} className={`flex items-center gap-3 px-3 py-2.5 ${i > 0 ? `border-t ${divider}` : ""}`}>
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 ${avatarBg}`}>
                {initials(name) || <User className="w-4 h-4" />}
              </div>
              <div className="flex-1 min-w-0">
                <p className={`text-sm font-medium leading-tight truncate ${textMain}`}>{name}</p>
                {c.organization && <p className={`text-xs truncate ${textSub}`}>{c.organization}</p>}
              </div>
              <button
                onClick={() => setDetailContact(c)}
                className={`text-xs font-medium shrink-0 ${btnClass}`}
              >
                Ver
              </button>
            </div>
          );
        })}
      </div>

      {detailContact && (
        <ContactDetailModal
          contact={detailContact}
          conversationId={conversationId}
          onClose={() => setDetailContact(null)}
        />
      )}
    </>
  );
}

// ─── Detail modal ─────────────────────────────────────────────────────────────

type ModalView = "info" | "create" | "search";

interface ExistingClient {
  id: number;
  name: string;
  company?: string | null;
  phone?: string | null;
  email?: string | null;
}

function ContactDetailModal({
  contact, conversationId, onClose,
}: {
  contact: ParsedContact;
  conversationId?: number;
  onClose: () => void;
}) {
  const name = displayName(contact);
  const [view, setView]           = useState<ModalView>("info");
  const [showRaw, setShowRaw]     = useState(false);
  const [success, setSuccess]     = useState<string | null>(null);
  const [error, setError]         = useState<string | null>(null);
  const [searchQ, setSearchQ]     = useState("");
  const [selectedClient, setSelected] = useState<ExistingClient | null>(null);
  const [linkSaving, setLinkSaving]   = useState(false);

  const { data: allClients } = useListClients();
  const updateClient = useUpdateClient();

  // Auto-detect by phone / email
  const autoMatches: ExistingClient[] = (() => {
    if (!allClients) return [];
    const phones = contact.phones.map(p => p.number.replace(/\D/g, ""));
    const emails = contact.emails.map(e => e.address.toLowerCase());
    return (allClients as any[]).filter(c => {
      const cp = (c.phone ?? "").replace(/\D/g, "");
      const ce = (c.email ?? "").toLowerCase();
      return (cp && phones.some(p => p.endsWith(cp) || cp.endsWith(p))) ||
             (ce && emails.includes(ce));
    });
  })();

  const filteredClients: ExistingClient[] = (() => {
    if (!allClients) return [];
    const q = searchQ.toLowerCase().trim();
    if (!q) return allClients as any[];
    return (allClients as any[]).filter(c =>
      (c.name ?? "").toLowerCase().includes(q) ||
      (c.company ?? "").toLowerCase().includes(q) ||
      (c.phone ?? "").includes(q) ||
      (c.email ?? "").toLowerCase().includes(q),
    );
  })();

  const handleCreated = (_clientId: number) => {
    setSuccess("Cliente creado correctamente.");
    setView("info");
  };

  const handleLinkExisting = async () => {
    if (!selectedClient) return;
    setLinkSaving(true); setError(null);
    try {
      if (conversationId) await linkToConversation(conversationId, selectedClient.id);
      setSuccess(`Cliente "${selectedClient.name}" vinculado a la conversación.`);
      setView("info");
    } catch (e: any) {
      setError(e?.message ?? "Error al vincular");
    } finally { setLinkSaving(false); }
  };

  // ── Info row ───────────────────────────────────────────────────────────────
  const InfoRow = ({ icon: Icon, label, value }: { icon: any; label: string; value: string }) => (
    <div className="flex items-start gap-3 py-2 border-b border-border/50 last:border-0">
      <div className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center flex-shrink-0 mt-0.5">
        <Icon className="w-3.5 h-3.5 text-muted-foreground" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[10px] uppercase tracking-wide text-muted-foreground mb-0.5">{label}</p>
        <p className="text-sm text-foreground break-all">{value}</p>
      </div>
    </div>
  );

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md w-full flex flex-col max-h-[90dvh]">
        <DialogHeader className="flex-shrink-0">
          <DialogTitle className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-sm font-bold text-primary flex-shrink-0">
              {initials(name) || <User className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-base leading-tight truncate">{name}</p>
              {contact.organization && (
                <p className="text-xs text-muted-foreground truncate">{contact.organization}</p>
              )}
            </div>
          </DialogTitle>
        </DialogHeader>

        {/* Auto-match banner */}
        {autoMatches.length > 0 && view === "info" && !success && (
          <div className="flex-shrink-0 flex items-center gap-2 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 text-sm text-emerald-800">
            <Check className="w-4 h-4 flex-shrink-0 text-emerald-600" />
            <div className="flex-1 min-w-0">
              <span className="font-medium">Ya existe en CRM: </span>
              {autoMatches[0].company ? `${autoMatches[0].company} — ` : ""}{autoMatches[0].name}
            </div>
            <Button
              size="sm" variant="outline"
              className="border-emerald-300 text-emerald-700 hover:bg-emerald-100 h-7 px-2 text-xs flex-shrink-0"
              onClick={() => { window.location.href = `${APP_BASE}/clients`; }}
            >
              <ExternalLink className="w-3 h-3 mr-1" />Abrir
            </Button>
          </div>
        )}

        {/* Success banner */}
        {success && (
          <div className="flex-shrink-0 flex items-center gap-2 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 text-sm text-emerald-800">
            <Check className="w-4 h-4 text-emerald-600 flex-shrink-0" />{success}
          </div>
        )}

        {/* Error banner */}
        {error && (
          <div className="flex-shrink-0 flex items-center gap-2 bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-sm text-red-700">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />{error}
            <button onClick={() => setError(null)} className="ml-auto"><X className="w-3.5 h-3.5" /></button>
          </div>
        )}

        {/* ── VIEW: info ─────────────────────────────────────────────────────── */}
        {view === "info" && (
          <div className="flex-1 overflow-y-auto min-h-0 space-y-0.5">
            {contact.phones.map((p, i) => (
              <InfoRow key={`ph${i}`} icon={Phone} label={`Teléfono${contact.phones.length > 1 ? ` ${i + 1}` : ""} (${p.type})`} value={p.number} />
            ))}
            {contact.emails.map((e, i) => (
              <InfoRow key={`em${i}`} icon={Mail} label={`Email${contact.emails.length > 1 ? ` ${i + 1}` : ""} (${e.type})`} value={e.address} />
            ))}
            {contact.title      && <InfoRow icon={Briefcase}  label="Cargo"    value={contact.title} />}
            {contact.organization && <InfoRow icon={Building2} label="Empresa"  value={contact.organization} />}
            {contact.addresses.map((a, i) => (
              <InfoRow
                key={`ad${i}`} icon={MapPin} label={`Dirección (${a.type})`}
                value={[a.street, a.city, a.state, a.postalCode, a.country].filter(Boolean).join(", ")}
              />
            ))}
            {contact.websites.map((w, i) => (
              <InfoRow key={`wb${i}`} icon={Globe} label="Sitio web" value={w} />
            ))}
            {contact.notes && <InfoRow icon={FileText} label="Notas" value={contact.notes} />}

            <div className="pt-1">
              <button
                onClick={() => setShowRaw(v => !v)}
                className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
              >
                {showRaw ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                vCard original
              </button>
              {showRaw && (
                <pre className="mt-2 text-[10px] font-mono bg-muted/50 rounded-lg p-3 overflow-x-auto whitespace-pre-wrap break-all text-muted-foreground">
                  {contact.vcardRaw}
                </pre>
              )}
            </div>
          </div>
        )}

        {/* ── VIEW: create — reuses CreateClientForm ─────────────────────────── */}
        {view === "create" && (
          <div className="flex-1 overflow-y-auto min-h-0">
            <CreateClientForm
              defaultValues={buildCreateDefaults(contact)}
              onSuccess={handleCreated}
              onCancel={() => { setView("info"); setError(null); }}
              submitLabel="Crear y vincular"
            />
          </div>
        )}

        {/* ── VIEW: search ───────────────────────────────────────────────────── */}
        {view === "search" && (
          <div className="flex-1 overflow-y-auto min-h-0 space-y-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
              <Input
                value={searchQ}
                onChange={e => { setSearchQ(e.target.value); setSelected(null); }}
                placeholder="Buscar por nombre, empresa o teléfono…"
                className="pl-9"
                autoFocus
              />
            </div>
            <div className="border border-border rounded-lg overflow-hidden max-h-52 overflow-y-auto">
              {filteredClients.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-6">Sin coincidencias</p>
              ) : filteredClients.slice(0, 25).map((c: any) => (
                <button
                  key={c.id}
                  onClick={() => setSelected(c)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 text-left transition-colors border-b border-border last:border-0 ${
                    selectedClient?.id === c.id ? "bg-primary/10" : "hover:bg-muted/40"
                  }`}
                >
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 ${
                    selectedClient?.id === c.id ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                  }`}>
                    {((c.company || c.name || "?")[0] ?? "?").toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{c.company || c.name}</p>
                    {c.company && <p className="text-xs text-muted-foreground truncate">{c.name}</p>}
                    {c.phone && <p className="text-xs text-muted-foreground">{c.phone}</p>}
                  </div>
                  {selectedClient?.id === c.id && <Check className="w-4 h-4 text-primary flex-shrink-0" />}
                </button>
              ))}
            </div>

            <div className="flex gap-2 justify-end pt-1">
              <Button variant="outline" onClick={() => { setView("info"); setSelected(null); }} disabled={linkSaving}>
                Volver
              </Button>
              <Button
                className="bg-primary"
                onClick={handleLinkExisting}
                disabled={linkSaving || !selectedClient}
              >
                {linkSaving && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
                Vincular cliente
              </Button>
            </div>
          </div>
        )}

        {/* ── Footer: only shown on info view ────────────────────────────────── */}
        {view === "info" && (
          <div className="flex-shrink-0 pt-2 border-t space-y-2">
            {!success ? (
              <>
                <Button
                  className="w-full bg-emerald-600 hover:bg-emerald-700"
                  onClick={() => { setView("create"); setError(null); }}
                >
                  <UserPlus className="w-4 h-4 mr-2" />Crear cliente
                </Button>
                <Button variant="outline" className="w-full" onClick={() => { setView("search"); setError(null); }}>
                  <Search className="w-4 h-4 mr-2" />Buscar cliente existente
                </Button>
                <Button variant="ghost" className="w-full text-muted-foreground" onClick={onClose}>
                  Guardar en historial
                </Button>
              </>
            ) : (
              <Button variant="outline" className="w-full" onClick={onClose}>
                <Check className="w-4 h-4 mr-2 text-emerald-600" /> Cerrar
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
