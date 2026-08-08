import { useState, useEffect, useRef } from "react";
import {
  useListClients, useUpdateClient, useDeleteClient, useCheckClientDuplicates,
  ClientInputPriority, ClientInputStage,
} from "@workspace/api-client-react";
import type { DuplicateMatch } from "@workspace/api-client-react";
import { CreateClientForm } from "@/components/CreateClientForm";
import { Link, useLocation } from "wouter";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Search, Plus, Building2, Phone, ArrowRight, Pencil, X, Trash2, FileDown, Loader2, Contact, Camera, CalendarPlus, AlertTriangle } from "lucide-react";
import { CalendarEventModal } from "@/components/CalendarEventModal";
import { ClientAvatar } from "@/components/ClientAvatar";
import { useForm } from "react-hook-form";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { useToast } from "@/hooks/use-toast";

import { API_BASE, authHeaders } from "@/lib/api";
import * as z from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { runCrmAutoSync } from "@/hooks/useCrmAutoSync";
import { GoogleContactsImportDialog } from "@/components/GoogleContactsImportDialog";
import { UpdateNamesFromExcelDialog } from "@/components/UpdateNamesFromExcelDialog";

// ─── Schemas ────────────────────────────────────────────────────────────────

const editSchema = z.object({
  name: z.string().min(1, "El nombre es obligatorio"),
  company: z.string().optional().or(z.literal("")),
  phone: z.string().min(1, "El teléfono es obligatorio"),
  email: z.string().email("Email inválido").optional().or(z.literal("")),
  position: z.string().optional().or(z.literal("")),
  priority: z.nativeEnum(ClientInputPriority).optional(),
  stage: z.nativeEnum(ClientInputStage).optional(),
  address: z.string().optional().or(z.literal("")),
  city: z.string().optional().or(z.literal("")),
  province: z.string().optional().or(z.literal("")),
  country: z.string().optional().or(z.literal("")),
  cuit: z.string().optional().or(z.literal("")),
  website: z.string().optional().or(z.literal("")),
  estimatedBilling: z.preprocess(
    v => (v === "" || v === null || v === undefined ? undefined : Number(v)),
    z.number().optional()
  ),
  notes: z.string().optional().or(z.literal("")),
  tagsRaw: z.string().optional().or(z.literal("")), // comma-separated input
});

type EditFormValues = z.infer<typeof editSchema>;

// ─── Labels ─────────────────────────────────────────────────────────────────
const stageLabels: Record<string, string> = {
  prospect: "Prospecto",
  first_contact: "Primer contacto",
  quote: "Cotización",
  negotiation: "Negociación",
  waiting_decision: "Esperando decisión",
  recurring: "Cliente recurrente",
  sale: "Venta cerrada",
};

const reasonLabel: Record<string, string> = {
  phone: "mismo teléfono",
  email: "mismo email",
  similar_name: "nombre similar",
  company_and_name: "empresa y nombre coinciden",
};

// ─── Edit Modal ──────────────────────────────────────────────────────────────
function EditClientModal({ client, onClose }: { client: any; onClose: () => void }) {
  const updateClient = useUpdateClient();
  const checkDupes = useCheckClientDuplicates();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [dupeWarnings, setDupeWarnings] = useState<DuplicateMatch[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const form = useForm<EditFormValues>({
    resolver: zodResolver(editSchema),
    defaultValues: {
      name: client.name ?? "",
      company: client.company ?? "",
      phone: client.phone ?? "",
      email: client.email ?? "",
      position: client.position ?? "",
      priority: client.priority ?? "B",
      stage: client.stage ?? "prospect",
      address: client.address ?? "",
      city: client.city ?? "",
      province: client.province ?? "",
      country: client.country ?? "Argentina",
      cuit: client.cuit ?? "",
      website: client.website ?? "",
      estimatedBilling: client.estimatedBilling ?? undefined,
      notes: client.notes ?? "",
      tagsRaw: (client.tags ?? []).join(", "),
    },
  });

  const watchedName    = form.watch("name");
  const watchedPhone   = form.watch("phone");
  const watchedEmail   = form.watch("email");
  const watchedCompany = form.watch("company");

  useEffect(() => {
    clearTimeout(timerRef.current);
    if (!watchedName && !watchedPhone && !watchedEmail) {
      setDupeWarnings([]);
      return;
    }
    timerRef.current = setTimeout(async () => {
      try {
        const result = await checkDupes.mutateAsync({
          data: {
            name:            watchedName    || undefined,
            phone:           watchedPhone   || undefined,
            email:           watchedEmail   || undefined,
            company:         watchedCompany || undefined,
            excludeClientId: client.id,
          },
        });
        setDupeWarnings(result.matches ?? []);
      } catch { /* silent — advisory only */ }
    }, 500);
    return () => clearTimeout(timerRef.current);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchedName, watchedPhone, watchedEmail, watchedCompany]);

  const onSubmit = (values: EditFormValues) => {
    const tags = values.tagsRaw
      ? values.tagsRaw.split(",").map((t: string) => t.trim()).filter(Boolean)
      : [];
    const { tagsRaw, ...rest } = values;
    updateClient.mutate(
      { id: client.id, data: { ...rest, tags } as any },
      {
        onSuccess: () => {
          toast({ title: "Cliente actualizado" });
          queryClient.invalidateQueries({ queryKey: ["/api/clients"] });
          onClose();
          // Immediately re-link/refresh any conversations tied to this client
          runCrmAutoSync(queryClient);
        },
        onError: (err: any) => {
          const status = err?.status ?? err?.response?.status;
          const body = err?.data ?? err?.response?.data;
          if (status === 409) {
            toast({
              title: "Ya existe otro cliente con ese teléfono",
              description: "Cambiá el número o fusioná los contactos antes de guardar.",
              variant: "destructive",
            });
            return;
          }
          toast({ title: "Error al guardar", description: body?.error, variant: "destructive" });
        },
      }
    );
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Pencil className="w-4 h-4 text-primary" />
            Editar cliente
          </DialogTitle>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5 pt-2">

            {/* ── Datos de contacto ─────────────────── */}
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">Datos de contacto</p>
              <div className="grid grid-cols-2 gap-3">
                <FormField control={form.control} name="name" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Nombre completo</FormLabel>
                    <FormControl><Input placeholder="Juan Pérez" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="phone" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Teléfono (WhatsApp)</FormLabel>
                    <FormControl><Input placeholder="5491123456789" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="email" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email</FormLabel>
                    <FormControl><Input type="email" placeholder="juan@empresa.com" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="position" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Cargo</FormLabel>
                    <FormControl><Input placeholder="Jefe de compras" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
            </div>

            {/* ── Datos de empresa ──────────────────── */}
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">Empresa</p>
              <div className="grid grid-cols-2 gap-3">
                <FormField control={form.control} name="company" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Empresa</FormLabel>
                    <FormControl><Input placeholder="Petroquímica del Sur SA" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="cuit" render={({ field }) => (
                  <FormItem>
                    <FormLabel>CUIT</FormLabel>
                    <FormControl><Input placeholder="30-12345678-9" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="website" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Sitio web</FormLabel>
                    <FormControl><Input placeholder="https://empresa.com" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="estimatedBilling" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Facturación estimada ($)</FormLabel>
                    <FormControl><Input type="number" placeholder="500000" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
            </div>

            {/* ── Ubicación ────────────────────────── */}
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">Ubicación</p>
              <div className="grid grid-cols-2 gap-3">
                <FormField control={form.control} name="address" render={({ field }) => (
                  <FormItem className="col-span-2">
                    <FormLabel>Dirección</FormLabel>
                    <FormControl><Input placeholder="Av. Corrientes 1234" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="city" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Ciudad</FormLabel>
                    <FormControl><Input placeholder="Buenos Aires" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="province" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Provincia</FormLabel>
                    <FormControl><Input placeholder="CABA" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="country" render={({ field }) => (
                  <FormItem>
                    <FormLabel>País</FormLabel>
                    <FormControl><Input placeholder="Argentina" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
            </div>

            {/* ── CRM ──────────────────────────────── */}
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">CRM</p>
              <div className="grid grid-cols-2 gap-3">
                <FormField control={form.control} name="priority" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Prioridad</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger><SelectValue placeholder="Seleccionar" /></SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="A">Prioridad A (Alta)</SelectItem>
                        <SelectItem value="B">Prioridad B (Media)</SelectItem>
                        <SelectItem value="C">Prioridad C (Baja)</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormItem>
                )} />
                <FormField control={form.control} name="stage" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Etapa</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger><SelectValue placeholder="Seleccionar" /></SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="prospect">Prospecto</SelectItem>
                        <SelectItem value="first_contact">Primer contacto</SelectItem>
                        <SelectItem value="quote">Cotización</SelectItem>
                        <SelectItem value="negotiation">Negociación</SelectItem>
                        <SelectItem value="waiting_decision">Esperando decisión</SelectItem>
                        <SelectItem value="recurring">Cliente recurrente</SelectItem>
                        <SelectItem value="sale">Venta cerrada</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormItem>
                )} />
                <FormField control={form.control} name="tagsRaw" render={({ field }) => (
                  <FormItem className="col-span-2">
                    <FormLabel>Etiquetas <span className="text-muted-foreground font-normal">(separadas por coma)</span></FormLabel>
                    <FormControl><Input placeholder="motor, urgente, cotización pendiente" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="notes" render={({ field }) => (
                  <FormItem className="col-span-2">
                    <FormLabel>Observaciones</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="Notas internas sobre el cliente…"
                        className="resize-none"
                        rows={3}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
            </div>

            {/* Duplicate warning — non-blocking */}
            {dupeWarnings.length > 0 && (
              <div className="rounded-md bg-amber-50 border border-amber-200 p-3 space-y-1">
                <div className="flex items-center gap-1.5 text-sm font-medium text-amber-800">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Posible duplicado detectado — podés guardar igual
                </div>
                {dupeWarnings.map(m => (
                  <div key={m.clientId} className="pl-5 text-xs text-amber-700">
                    <span className="font-medium">{m.name}</span>
                    {m.company && <span className="text-amber-600"> · {m.company}</span>}
                    <span className="text-amber-500"> — {reasonLabel[m.reason] ?? m.reason}</span>
                  </div>
                ))}
              </div>
            )}

            {/* ── Actions ──────────────────────────── */}
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
              <Button type="submit" disabled={updateClient.isPending}>
                {updateClient.isPending ? "Guardando…" : "Guardar cambios"}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ─── Main Page ───────────────────────────────────────────────────────────────
export default function Clients() {
  const [search, setSearch] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const { data: clients, refetch } = useListClients();
  const deleteClient = useDeleteClient();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<any | null>(null);
  const [deletingClient, setDeletingClient] = useState<any | null>(null);
  const [schedulingClient, setSchedulingClient] = useState<any | null>(null);
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const queryClient = useQueryClient();

  const handleDelete = () => {
    if (!deletingClient) return;
    deleteClient.mutate({ id: deletingClient.id }, {
      onSuccess: () => {
        toast({ title: "Cliente eliminado" });
        setDeletingClient(null);
        refetch();
        // Detach conversations from the deleted client immediately
        runCrmAutoSync(queryClient);
      },
      onError: () => {
        toast({ title: "No se pudo eliminar el cliente", variant: "destructive" });
      },
    });
  };

  const filteredClients = clients?.filter(c => {
    const matchesSearch =
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      (c.company && c.company.toLowerCase().includes(search.toLowerCase()));
    const matchesPriority = priorityFilter === "all" || c.priority === priorityFilter;
    return matchesSearch && matchesPriority;
  });


  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">Clientes</h1>
          <p className="text-muted-foreground">Gestioná tus contactos y cuentas del CRM.</p>
        </div>

        <div className="flex items-center gap-2">
        <GoogleContactsImportDialog />
        <UpdateNamesFromExcelDialog />
        <GoogleExportButton />
        <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="w-4 h-4 mr-2" />
              Nuevo cliente
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[480px]">
            <DialogHeader>
              <DialogTitle>Agregar nuevo cliente</DialogTitle>
            </DialogHeader>
            <div className="pt-2">
              <CreateClientForm
                onSuccess={() => { setIsCreateOpen(false); refetch(); runCrmAutoSync(queryClient); }}
                onCancel={() => setIsCreateOpen(false)}
                submitLabel="Guardar cliente"
              />
            </div>
          </DialogContent>
        </Dialog>
        </div>
      </div>

      <Card className="border-border shadow-sm">
        <div className="p-4 border-b border-border flex gap-4 bg-muted/20">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="Buscar clientes o empresas…"
              className="pl-9 bg-white"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
          <Select value={priorityFilter} onValueChange={setPriorityFilter}>
            <SelectTrigger className="w-[180px] bg-white">
              <SelectValue placeholder="Filtrar prioridad" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas las prioridades</SelectItem>
              <SelectItem value="A">Prioridad A</SelectItem>
              <SelectItem value="B">Prioridad B</SelectItem>
              <SelectItem value="C">Prioridad C</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-[280px]">Cliente</TableHead>
              <TableHead>Contacto</TableHead>
              <TableHead>Prioridad</TableHead>
              <TableHead>Etapa</TableHead>
              <TableHead className="text-right">Facturación total</TableHead>
              <TableHead className="w-[90px]"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredClients?.map((client) => (
              <TableRow key={client.id} className="group">
                <TableCell>
                  <div className="flex items-center gap-3">
                    {/* Avatar with photo-saved badge */}
                    <div className="relative flex-shrink-0">
                      <ClientAvatar
                        name={client.name}
                        company={client.company}
                        profilePicUrl={(client as any).profilePicUrl}
                        size="sm"
                      />
                      {(client as any).profilePicUrl && (
                        <div
                          className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 bg-emerald-500 rounded-full border-2 border-white flex items-center justify-center"
                          title="Foto de perfil guardada desde WhatsApp"
                        >
                          <Camera className="w-2 h-2 text-white" />
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col">
                      <span className="font-semibold text-foreground flex items-center gap-1.5">
                        {client.name}
                        {(client as any).isGoogleContact && (
                          <span title="Importado de Google Contacts">
                            <Contact className="w-3 h-3 text-blue-500" />
                          </span>
                        )}
                      </span>
                      {client.company && (
                        <span className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                          <Building2 className="w-3 h-3" />
                          {client.company}
                        </span>
                      )}
                      {/* Show tags if any */}
                      {(client as any).tags?.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {((client as any).tags as string[]).slice(0, 3).map((tag: string) => (
                            <span key={tag} className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <span className="text-sm flex items-center gap-2">
                    <Phone className="w-3 h-3 text-muted-foreground" />
                    {client.phone}
                  </span>
                </TableCell>
                <TableCell>
                  {client.priority === "A" && <Badge className="bg-accent text-accent-foreground hover:bg-accent/90">Pri A</Badge>}
                  {client.priority === "B" && <Badge variant="secondary" className="bg-primary/10 text-primary hover:bg-primary/20">Pri B</Badge>}
                  {client.priority === "C" && <Badge variant="outline" className="text-muted-foreground">Pri C</Badge>}
                </TableCell>
                <TableCell>
                  <Badge variant="outline">{stageLabels[client.stage ?? "prospect"] ?? client.stage}</Badge>
                </TableCell>
                <TableCell className="text-right font-medium">
                  ${client.totalSales?.toLocaleString("es-AR") || "0"}
                </TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    {/* Schedule button */}
                    <button
                      onClick={(e) => { e.preventDefault(); setSchedulingClient(client); }}
                      className="inline-flex items-center justify-center p-2 rounded-md text-muted-foreground hover:text-emerald-600 hover:bg-emerald-50 transition-colors"
                      title="Agendar evento con este cliente"
                    >
                      <CalendarPlus className="w-3.5 h-3.5" />
                    </button>
                    {/* Edit button */}
                    <button
                      onClick={(e) => { e.preventDefault(); setEditingClient(client); }}
                      className="inline-flex items-center justify-center p-2 rounded-md text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
                      title="Editar cliente"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    {/* Delete button */}
                    <button
                      onClick={(e) => { e.preventDefault(); setDeletingClient(client); }}
                      className="inline-flex items-center justify-center p-2 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                      title="Eliminar cliente"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    {/* Detail link */}
                    <Link href={`/clients/${client.id}`} className="inline-flex items-center justify-center p-2 rounded-md text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors">
                      <ArrowRight className="w-4 h-4" />
                    </Link>
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {!filteredClients?.length && (
              <TableRow>
                <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                  No se encontraron clientes.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>

      {/* Edit Modal */}
      {editingClient && (
        <EditClientModal
          client={editingClient}
          onClose={() => setEditingClient(null)}
        />
      )}

      {/* Calendar Event Modal */}
      <CalendarEventModal
        open={!!schedulingClient}
        onClose={() => setSchedulingClient(null)}
        prefill={schedulingClient ? {
          clientId: schedulingClient.id,
          clientName: schedulingClient.name,
          company: schedulingClient.company ?? null,
          phone: schedulingClient.phone ?? null,
          email: schedulingClient.email ?? null,
        } : undefined}
      />

      {/* Delete confirmation */}
      <AlertDialog open={!!deletingClient} onOpenChange={(open) => { if (!open) setDeletingClient(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar a {deletingClient?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Se borrará el perfil y el historial del cliente. Sus conversaciones, tareas y oportunidades
              no se eliminan, pero quedarán desvinculadas de este cliente. Esta acción no se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleteClient.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ── Export button ─────────────────────────────────────────────────────────────

function GoogleExportButton() {
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();

  const handleExport = async () => {
    setLoading(true);
    try {
      const resp = await fetch(`${API_BASE}/api/clients/google-export`, { headers: await authHeaders() });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const blob = await resp.blob();
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement("a");
      a.href     = url;
      const date = new Date().toISOString().slice(0, 10);
      a.download = `contactos-crm-${date}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast({ title: "No se pudo exportar", description: "Intentalo nuevamente.", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button variant="outline" onClick={handleExport} disabled={loading}>
      {loading
        ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Exportando…</>
        : <><FileDown className="w-4 h-4 mr-2" />Exportar Excel</>}
    </Button>
  );
}
