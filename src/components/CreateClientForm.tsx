/**
 * CreateClientForm — reusable form for creating a new CRM client.
 *
 * Accepts `defaultValues` so callers (ContactCard, imports, etc.) can
 * pre-fill from external data (vCard, Google Contact, etc.).
 *
 * Handles the 409-duplicate-phone case inline with a toast.
 * Does NOT wrap itself in a Dialog — the caller is responsible for
 * providing the Dialog / sheet / drawer wrapper.
 */

import { useState, useEffect, useRef } from "react";
import { useCreateClient, useCheckClientDuplicates, ClientInputPriority, ClientInputStage } from "@workspace/api-client-react";
import type { DuplicateMatch } from "@workspace/api-client-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Loader2, AlertTriangle } from "lucide-react";

// ─── Schema ──────────────────────────────────────────────────────────────────

export const createClientSchema = z.object({
  name:     z.string().min(1, "El nombre es obligatorio"),
  company:  z.string().optional().or(z.literal("")),
  phone:    z.string().min(1, "El teléfono es obligatorio"),
  email:    z.string().email("Email inválido").optional().or(z.literal("")),
  priority: z.nativeEnum(ClientInputPriority).optional(),
  stage:    z.nativeEnum(ClientInputStage).optional(),
  notes:    z.string().optional().or(z.literal("")),
});

export type CreateClientFormValues = z.infer<typeof createClientSchema>;

// ─── Component ───────────────────────────────────────────────────────────────

interface CreateClientFormProps {
  defaultValues?: Partial<CreateClientFormValues>;
  /** Called with the new client's id on success. */
  onSuccess: (clientId: number) => void;
  onCancel: () => void;
  /** Label for the submit button. Defaults to "Crear cliente". */
  submitLabel?: string;
}

const reasonLabel: Record<string, string> = {
  phone: "mismo teléfono",
  email: "mismo email",
  similar_name: "nombre similar",
  company_and_name: "empresa y nombre coinciden",
};

export function CreateClientForm({
  defaultValues,
  onSuccess,
  onCancel,
  submitLabel = "Crear cliente",
}: CreateClientFormProps) {
  const createClient = useCreateClient();
  const checkDupes = useCheckClientDuplicates();
  const { toast } = useToast();
  const [dupeWarnings, setDupeWarnings] = useState<DuplicateMatch[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const form = useForm<CreateClientFormValues>({
    resolver: zodResolver(createClientSchema),
    defaultValues: {
      name:     defaultValues?.name     ?? "",
      company:  defaultValues?.company  ?? "",
      phone:    defaultValues?.phone    ?? "",
      email:    defaultValues?.email    ?? "",
      priority: defaultValues?.priority ?? ClientInputPriority.B,
      stage:    defaultValues?.stage    ?? ClientInputStage.prospect,
      notes:    defaultValues?.notes    ?? "",
    },
  });

  const watchedName    = form.watch("name");
  const watchedPhone   = form.watch("phone");
  const watchedEmail   = form.watch("email");
  const watchedCompany = form.watch("company");

  useEffect(() => {
    clearTimeout(timerRef.current);
    // Need at least one field to check
    if (!watchedName && !watchedPhone && !watchedEmail) {
      setDupeWarnings([]);
      return;
    }
    timerRef.current = setTimeout(async () => {
      try {
        const result = await checkDupes.mutateAsync({
          data: {
            name:    watchedName    || undefined,
            phone:   watchedPhone   || undefined,
            email:   watchedEmail   || undefined,
            company: watchedCompany || undefined,
          },
        });
        setDupeWarnings(result.matches ?? []);
      } catch { /* silent — duplicate check is advisory only */ }
    }, 500);
    return () => clearTimeout(timerRef.current);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchedName, watchedPhone, watchedEmail, watchedCompany]);

  const onSubmit = (values: CreateClientFormValues) => {
    createClient.mutate(
      { data: values as any },
      {
        onSuccess: (created: any) => {
          toast({ title: "Cliente creado exitosamente" });
          onSuccess(created?.id ?? created);
        },
        onError: (err: any) => {
          const status = err?.status ?? err?.response?.status;
          const body   = err?.data   ?? err?.response?.data;
          if (status === 409) {
            const existingId = body?.clientId;
            toast({
              title: "Ya existe un cliente con ese teléfono",
              description: existingId
                ? "Se abrirá el cliente existente."
                : "Revisá el número e intentá de nuevo.",
              variant: "destructive",
            });
            if (existingId) { onSuccess(existingId); }
            return;
          }
          toast({
            title: "No se pudo guardar el cliente",
            description: body?.error ?? "Verificá los datos e intentá de nuevo.",
            variant: "destructive",
          });
        },
      }
    );
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">

        {/* Row 1: Nombre */}
        <FormField control={form.control} name="name" render={({ field }) => (
          <FormItem>
            <FormLabel>Nombre completo *</FormLabel>
            <FormControl><Input placeholder="Juan Pérez" {...field} /></FormControl>
            <FormMessage />
          </FormItem>
        )} />

        {/* Row 2: Empresa */}
        <FormField control={form.control} name="company" render={({ field }) => (
          <FormItem>
            <FormLabel>Empresa</FormLabel>
            <FormControl><Input placeholder="Petroquímica del Sur SA" {...field} /></FormControl>
            <FormMessage />
          </FormItem>
        )} />

        {/* Row 3: Teléfono */}
        <FormField control={form.control} name="phone" render={({ field }) => (
          <FormItem>
            <FormLabel>Teléfono (WhatsApp) *</FormLabel>
            <FormControl><Input placeholder="5491123456789" {...field} /></FormControl>
            <FormMessage />
          </FormItem>
        )} />

        {/* Row 4: Email */}
        <FormField control={form.control} name="email" render={({ field }) => (
          <FormItem>
            <FormLabel>Email</FormLabel>
            <FormControl><Input type="email" placeholder="juan@empresa.com" {...field} /></FormControl>
            <FormMessage />
          </FormItem>
        )} />

        {/* Row 5: Prioridad + Etapa */}
        <div className="grid grid-cols-2 gap-3">
          <FormField control={form.control} name="priority" render={({ field }) => (
            <FormItem>
              <FormLabel>Prioridad</FormLabel>
              <Select onValueChange={field.onChange} value={field.value}>
                <FormControl>
                  <SelectTrigger><SelectValue placeholder="Seleccionar" /></SelectTrigger>
                </FormControl>
                <SelectContent>
                  <SelectItem value="A">A (Alta)</SelectItem>
                  <SelectItem value="B">B (Media)</SelectItem>
                  <SelectItem value="C">C (Baja)</SelectItem>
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
        </div>

        {/* Row 6: Observaciones */}
        <FormField control={form.control} name="notes" render={({ field }) => (
          <FormItem>
            <FormLabel>Observaciones</FormLabel>
            <FormControl>
              <Textarea
                placeholder="Notas internas, teléfonos alternativos, etc."
                className="resize-none"
                rows={3}
                {...field}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )} />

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

        {/* Actions */}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onCancel} disabled={createClient.isPending}>
            Volver
          </Button>
          <Button
            type="submit"
            className="bg-emerald-600 hover:bg-emerald-700"
            disabled={createClient.isPending}
          >
            {createClient.isPending && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
            {submitLabel}
          </Button>
        </div>
      </form>
    </Form>
  );
}
