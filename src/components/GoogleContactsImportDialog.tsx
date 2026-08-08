import { useRef, useState, useCallback } from "react";
import {
  usePreviewGoogleContactsImport,
  useConfirmGoogleContactsImport,
  useCheckClientDuplicates,
  useUpdateClient,
  getListClientsQueryKey,
  type GoogleContactPreviewRow,
} from "@workspace/api-client-react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Upload, FileUp, AlertTriangle, CheckCircle2, Loader2, Pencil, X, Wrench, FileDown, Save, Check } from "lucide-react";

import { API_BASE, authHeaders } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";

// ── Types ────────────────────────────────────────────────────────────────────

type Step = "upload" | "preview" | "summary";

type MatchType = GoogleContactPreviewRow["matchType"];

interface RowEdits {
  name?: string;
  company?: string;
  email?: string;
  phone?: string;
  notes?: string;
  matchType?: MatchType;
  matchedClientId?: number | null;
  matchReason?: string | null;
}

interface ImportSummary {
  contactsRead: number;
  phonesFound: number;
  phonesCorrected: number;
  phonesDiscarded: number;
  created: number;
  updated: number;
  duplicatesSkipped: number;
  errors: number;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Client-side mirror of the backend normalizePhoneARG — digits only, no leading +. */
function normalizePhoneARG(raw: string): { normalized: string; corrected: boolean } | null {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("549") && digits.length === 13) return { normalized: digits, corrected: false };
  if (digits.startsWith("54") && !digits.startsWith("549") && digits.length === 12)
    return { normalized: `549${digits.slice(2)}`, corrected: true };
  if (digits.length === 10) return { normalized: `549${digits}`, corrected: true };
  return null;
}

const matchBadge: Record<MatchType, { label: string; className: string }> = {
  new:     { label: "Nuevo",         className: "bg-emerald-600 text-white" },
  exists:  { label: "Ya en el CRM",  className: "bg-muted text-muted-foreground border border-border" },
  invalid: { label: "Sin teléfono",  className: "bg-destructive/10 text-destructive border border-destructive/20" },
};

// ── Component ────────────────────────────────────────────────────────────────

export function GoogleContactsImportDialog() {
  const [open, setOpen]                 = useState(false);
  const [step, setStep]                 = useState<Step>("upload");
  const [rows, setRows]                 = useState<GoogleContactPreviewRow[]>([]);
  const [parseErrors, setParseErrors]   = useState<string[]>([]);
  const [selected, setSelected]         = useState<Record<number, boolean>>({});
  const [fileName, setFileName]         = useState<string | null>(null);
  const [summary, setSummary]           = useState<ImportSummary | null>(null);
  const [edits, setEdits]               = useState<Record<number, RowEdits>>({});
  const [expandedRow, setExpandedRow]   = useState<number | null>(null);
  const [phoneChecking, setPhoneChecking]   = useState<Record<number, boolean>>({});
  const [clientSaving, setClientSaving]     = useState<Record<number, boolean>>({});
  const [clientSaved, setClientSaved]       = useState<Record<number, boolean>>({});
  const [phoneSummary, setPhoneSummary] = useState<Pick<ImportSummary, "contactsRead" | "phonesFound" | "phonesCorrected" | "phonesDiscarded">>({
    contactsRead: 0, phonesFound: 0, phonesCorrected: 0, phonesDiscarded: 0,
  });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast }    = useToast();
  const queryClient  = useQueryClient();

  const preview         = usePreviewGoogleContactsImport();
  const confirm         = useConfirmGoogleContactsImport();
  const checkDuplicates = useCheckClientDuplicates();
  const updateClient    = useUpdateClient();

  // ── Effective row (original + edits merged) ────────────────────────────────

  const eff = useCallback((row: GoogleContactPreviewRow) => ({
    ...row,
    name:           edits[row.rowIndex]?.name            ?? row.name,
    company:        edits[row.rowIndex]?.company         ?? row.company,
    email:          edits[row.rowIndex]?.email           ?? row.email,
    phone:          edits[row.rowIndex]?.phone           ?? row.phone,
    notes:          edits[row.rowIndex]?.notes           ?? row.notes,
    matchType:      (edits[row.rowIndex]?.matchType      ?? row.matchType) as MatchType,
    matchedClientId: edits[row.rowIndex]?.matchedClientId !== undefined
      ? edits[row.rowIndex].matchedClientId
      : row.matchedClientId,
    matchReason:    edits[row.rowIndex]?.matchReason     ?? row.matchReason,
  }), [edits]);

  // ── Phone duplicate check ──────────────────────────────────────────────────

  const handlePhoneCommit = useCallback((rowIndex: number, raw: string) => {
    const result = normalizePhoneARG(raw.trim());
    if (!raw.trim()) return;

    if (!result) {
      toast({ title: "Teléfono inválido", description: `"${raw}" no es un número argentino reconocido.`, variant: "destructive" });
      return;
    }

    setPhoneChecking(c => ({ ...c, [rowIndex]: true }));
    checkDuplicates.mutate({ data: { phone: result.normalized } }, {
      onSuccess: (data) => {
        const match = data.matches.find(m => m.reason === "phone" || m.reason === "email");
        setEdits(e => ({
          ...e,
          [rowIndex]: {
            ...e[rowIndex],
            phone:           result.normalized,
            matchType:       match ? "exists" : "new",
            matchedClientId: match?.clientId ?? null,
            matchReason:     match
              ? (match.reason === "phone" ? "Ya existe · mismo teléfono" : "Ya existe · mismo email")
              : null,
          },
        }));
        // Auto-select only if genuinely new; deselect if a match was found
        setSelected(s => ({ ...s, [rowIndex]: !match }));
        setPhoneChecking(c => ({ ...c, [rowIndex]: false }));
      },
      onError: () => {
        setPhoneChecking(c => ({ ...c, [rowIndex]: false }));
      },
    });
  }, [checkDuplicates, toast]);

  // ── Field edit helper ──────────────────────────────────────────────────────

  const setField = (rowIndex: number, field: keyof RowEdits, value: string) => {
    setEdits(e => ({ ...e, [rowIndex]: { ...e[rowIndex], [field]: value } }));
    // Any edit clears the "saved" checkmark for this row
    setClientSaved(s => ({ ...s, [rowIndex]: false }));
  };

  // ── Save edits back to an existing client in the DB ────────────────────────

  const handleSaveToClient = useCallback((rowIndex: number, matchedClientId: number, effectiveRow: ReturnType<typeof eff>) => {
    setClientSaving(s => ({ ...s, [rowIndex]: true }));
    const data: Record<string, string> = {};
    if (effectiveRow.name)    data.name    = effectiveRow.name;
    if (effectiveRow.company) data.company = effectiveRow.company;
    if (effectiveRow.phone)   data.phone   = effectiveRow.phone;
    if (effectiveRow.email)   data.email   = effectiveRow.email;
    if (effectiveRow.notes)   data.notes   = effectiveRow.notes;
    updateClient.mutate({ id: matchedClientId, data }, {
      onSuccess: () => {
        setClientSaving(s => ({ ...s, [rowIndex]: false }));
        setClientSaved(s => ({ ...s, [rowIndex]: true }));
        // Invalidate clients list so the data refreshes everywhere in the app
        queryClient.invalidateQueries({ queryKey: getListClientsQueryKey() });
        toast({ title: "Cliente actualizado", description: "Los cambios quedaron guardados en el CRM." });
      },
      onError: (err: any) => {
        setClientSaving(s => ({ ...s, [rowIndex]: false }));
        const msg = err?.response?.data?.error ?? "No se pudo guardar el cliente.";
        toast({ title: "Error al guardar", description: msg, variant: "destructive" });
      },
    });
  }, [updateClient, queryClient, toast]);

  // ── File upload ────────────────────────────────────────────────────────────

  const reset = () => {
    setStep("upload"); setRows([]); setParseErrors([]); setSelected({});
    setFileName(null); setSummary(null); setEdits({}); setExpandedRow(null);
    setClientSaving({}); setClientSaved({});
    setPhoneSummary({ contactsRead: 0, phonesFound: 0, phonesCorrected: 0, phonesDiscarded: 0 });
  };

  const handleFile = async (file: File) => {
    setFileName(file.name);
    const buffer = await file.arrayBuffer();
    const base64 = btoa(Array.from(new Uint8Array(buffer)).map(b => String.fromCharCode(b)).join(""));

    preview.mutate({ data: { csvBase64: base64 } }, {
      onSuccess: (result) => {
        setRows(result.rows);
        setParseErrors(result.parseErrors);
        setPhoneSummary({
          contactsRead:    result.contactsRead    ?? result.totalRows,
          phonesFound:     result.phonesFound     ?? 0,
          phonesCorrected: result.phonesCorrected ?? 0,
          phonesDiscarded: result.phonesDiscarded ?? 0,
        });
        // Only pre-select truly new rows; "exists" and "invalid" start unchecked
        const initial: Record<number, boolean> = {};
        for (const row of result.rows) {
          initial[row.rowIndex] = row.matchType === "new";
        }
        setSelected(initial);
        setStep("preview");
      },
      onError: () => {
        toast({ title: "No se pudo leer el archivo", description: "Verificá que sea un CSV o XLSX exportado de Google Contacts.", variant: "destructive" });
      },
    });
  };

  // ── Confirm import ─────────────────────────────────────────────────────────

  const existingCount = rows.filter(r => eff(r).matchType === "exists").length;
  const selectedCount = Object.values(selected).filter(Boolean).length;
  const savedCount    = Object.values(clientSaved).filter(Boolean).length;

  const handleConfirm = () => {
    // Only send rows the user explicitly wants to CREATE as new clients.
    // "exists" rows are never imported here — they were either already updated
    // via the "Guardar cambios en cliente" PATCH button, or deliberately skipped.
    const rowsToImport = rows
      .filter(r => selected[r.rowIndex] && eff(r).matchType === "new")
      .map(r => {
        const e = eff(r);
        return {
          rowIndex:        r.rowIndex,
          name:            e.name ?? "Sin nombre",
          company:         e.company   ?? undefined,
          email:           e.email     ?? undefined,
          phone:           e.phone     ?? undefined,
          notes:           e.notes     ?? undefined,
          labels:          r.labels,
          matchedClientId: e.matchedClientId ?? undefined,
        };
      });

    confirm.mutate({ data: { rows: rowsToImport } }, {
      onSuccess: (result) => {
        setSummary({
          ...phoneSummary,
          created:           result.imported,
          updated:           result.updated,
          duplicatesSkipped: existingCount,
          errors:            result.errors,
        });
        setStep("summary");
        queryClient.invalidateQueries({ queryKey: ["/api/clients"] });
      },
      onError: () => {
        toast({ title: "No se pudo completar la importación", variant: "destructive" });
      },
    });
  };

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) reset(); }}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Upload className="w-4 h-4 mr-2" />
          Importar desde Google Contacts
        </Button>
      </DialogTrigger>

      <DialogContent className="sm:max-w-4xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Importar contactos desde Google Contacts</DialogTitle>
        </DialogHeader>

        {/* ── Upload ── */}
        {step === "upload" && (
          <div className="space-y-4 py-4">
            <p className="text-sm text-muted-foreground">
              Exportá tus contactos desde{" "}
              <a href="https://contacts.google.com" target="_blank" rel="noreferrer" className="text-primary underline">
                contacts.google.com
              </a>{" "}
              (Exportar → Google CSV) y subí el archivo. También se acepta <strong>.xlsx</strong>.
              No se modifica ningún cliente hasta que confirmes.
            </p>
            <div
              className="border-2 border-dashed border-border rounded-lg p-8 text-center cursor-pointer hover:border-primary/50 transition-colors"
              onClick={() => fileInputRef.current?.click()}
            >
              <FileUp className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
              <p className="text-sm font-medium">{fileName ?? "Hacé clic para elegir un archivo .csv o .xlsx"}</p>
              <p className="text-xs text-muted-foreground mt-1">Todos los números (Phone 1, Phone 2…) se importan por separado</p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }}
              />
            </div>
            {preview.isPending && (
              <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground py-2">
                <Loader2 className="w-4 h-4 animate-spin" /> Procesando archivo…
              </div>
            )}

            {/* Inline export shortcut */}
            <InlineExportLink />
          </div>
        )}

        {/* ── Preview ── */}
        {step === "preview" && (
          <div className="space-y-3 py-2">
            {parseErrors.length > 0 && (
              <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-md p-3 text-sm text-amber-800">
                <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                <div>{parseErrors.join(" ")}</div>
              </div>
            )}

            {/* Parse stats */}
            <div className="grid grid-cols-4 gap-2 text-center text-xs">
              <StatMini label="Contactos leídos"   value={phoneSummary.contactsRead} />
              <StatMini label="Teléfonos"          value={phoneSummary.phonesFound} />
              <StatMini label="Corregidos"         value={phoneSummary.phonesCorrected} accent="amber" />
              <StatMini label="Descartados"        value={phoneSummary.phonesDiscarded} accent="red" />
            </div>

            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">
                {rows.length} registro{rows.length !== 1 ? "s" : ""} — un registro por teléfono.
                Los marcados <span className="font-medium text-foreground">Ya en el CRM</span> ya existen y no se tocan.
                Las filas en rojo no tienen teléfono: escribilo para habilitarlas.
                Usá el lápiz ✏️ para corregir o actualizar datos.
              </p>
              {savedCount > 0 && (
                <span className="ml-3 flex-shrink-0 inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                  <Check className="w-3 h-3" />
                  Modificado {savedCount}
                </span>
              )}
            </div>

            <div className="border border-border rounded-md max-h-[380px] overflow-y-auto">
              <Table>
                <TableHeader className="sticky top-0 bg-background z-10">
                  <TableRow>
                    <TableHead className="w-10" />
                    <TableHead>Contacto</TableHead>
                    <TableHead>Empresa</TableHead>
                    <TableHead>Teléfono</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead className="w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => {
                    const e = eff(row);
                    const isInvalid  = e.matchType === "invalid";
                    const isExists   = e.matchType === "exists";
                    const isExpanded = expandedRow === row.rowIndex;
                    const isChecking = phoneChecking[row.rowIndex];
                    const isSaving   = clientSaving[row.rowIndex];
                    const isSaved    = clientSaved[row.rowIndex];

                    return (
                      <>
                        <TableRow
                          key={row.rowIndex}
                          className={
                            isInvalid ? "bg-destructive/5 opacity-70"
                            : isExists  ? "bg-muted/30 opacity-60"
                            : undefined
                          }
                        >
                          {/* Checkbox — disabled for protected/invalid rows */}
                          <TableCell>
                            <Checkbox
                              checked={!!selected[row.rowIndex]}
                              disabled={isInvalid || isExists}
                              onCheckedChange={(checked) =>
                                setSelected(s => ({ ...s, [row.rowIndex]: !!checked }))
                              }
                            />
                          </TableCell>

                          {/* Name / email */}
                          <TableCell>
                            <div className="text-sm font-medium">{e.name ?? <span className="text-muted-foreground italic">Sin nombre</span>}</div>
                            {e.email && <div className="text-xs text-muted-foreground">{e.email}</div>}
                          </TableCell>

                          {/* Company */}
                          <TableCell className="text-sm text-muted-foreground">{e.company}</TableCell>

                          {/* Phone — inline input for invalid rows */}
                          <TableCell className="text-sm min-w-[160px]">
                            {isInvalid ? (
                              <div className="flex items-center gap-1">
                                <Input
                                  placeholder="ej: 1181451605"
                                  className="h-7 text-xs border-amber-400 focus:border-primary w-36"
                                  onBlur={(ev) => handlePhoneCommit(row.rowIndex, ev.target.value)}
                                  onKeyDown={(ev) => {
                                    if (ev.key === "Enter") {
                                      ev.currentTarget.blur();
                                    }
                                  }}
                                />
                                {isChecking && <Loader2 className="w-3 h-3 animate-spin text-muted-foreground" />}
                              </div>
                            ) : (
                              <span className="flex items-center gap-1">
                                {e.phone}
                                {(row as any).phoneCorrected && !edits[row.rowIndex]?.phone && (
                                  <span title="Corregido automáticamente"><Wrench className="w-3 h-3 text-amber-500" /></span>
                                )}
                              </span>
                            )}
                          </TableCell>

                          {/* Status badge */}
                          <TableCell>
                            <Badge className={matchBadge[e.matchType].className}>
                              {matchBadge[e.matchType].label}
                            </Badge>
                            {e.matchReason && (
                              <p className="text-xs text-muted-foreground mt-1">{e.matchReason}</p>
                            )}
                          </TableCell>

                          {/* Edit toggle — shown for all rows; for "exists" it opens review panel */}
                          <TableCell>
                            <button
                              className="text-muted-foreground hover:text-foreground transition-colors p-1 rounded"
                              title={isExpanded ? "Cerrar" : isExists ? "Revisar detección" : "Editar campos"}
                              onClick={() => setExpandedRow(isExpanded ? null : row.rowIndex)}
                            >
                              {isExpanded ? <X className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
                            </button>
                          </TableCell>
                        </TableRow>

                        {/* ── Inline edit / review panel ── */}
                        {isExpanded && (
                          <TableRow key={`edit-${row.rowIndex}`} className="bg-muted/40 hover:bg-muted/40">
                            <TableCell />
                            <TableCell colSpan={5} className="py-3 pr-4">
                              <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                                <EditField
                                  label="Nombre"
                                  value={e.name ?? ""}
                                  onChange={v => setField(row.rowIndex, "name", v)}
                                />
                                <EditField
                                  label="Empresa"
                                  value={e.company ?? ""}
                                  onChange={v => setField(row.rowIndex, "company", v)}
                                />
                                <EditField
                                  label="Email"
                                  value={e.email ?? ""}
                                  onChange={v => setField(row.rowIndex, "email", v)}
                                />
                                <div className="space-y-1">
                                  <Label className="text-xs text-muted-foreground">Teléfono</Label>
                                  <div className="flex items-center gap-1">
                                    <Input
                                      className="h-7 text-xs"
                                      defaultValue={e.phone ?? ""}
                                      placeholder="ej: 1181451605"
                                      onBlur={(ev) => {
                                        const val = ev.target.value.trim();
                                        if (val && val !== e.phone) {
                                          handlePhoneCommit(row.rowIndex, val);
                                        }
                                      }}
                                      onKeyDown={(ev) => {
                                        if (ev.key === "Enter") ev.currentTarget.blur();
                                      }}
                                    />
                                    {isChecking && <Loader2 className="w-3 h-3 animate-spin text-muted-foreground" />}
                                  </div>
                                </div>
                                <EditField
                                  label="Notas"
                                  value={e.notes ?? ""}
                                  onChange={v => setField(row.rowIndex, "notes", v)}
                                  className="col-span-2"
                                />
                              </div>

                              {/* "exists" rows: save edits to DB + false-positive override */}
                              {isExists && (
                                <div className="mt-3 pt-3 border-t border-border space-y-2">
                                  {/* Save edits to the matched client */}
                                  <div className="flex items-center gap-2">
                                    <Button
                                      size="sm"
                                      className="h-7 text-xs"
                                      disabled={isSaving || isSaved}
                                      onClick={() => {
                                        if (e.matchedClientId) {
                                          handleSaveToClient(row.rowIndex, e.matchedClientId, e);
                                        }
                                      }}
                                    >
                                      {isSaving ? (
                                        <><Loader2 className="w-3 h-3 mr-1 animate-spin" />Guardando…</>
                                      ) : isSaved ? (
                                        <><Check className="w-3 h-3 mr-1 text-emerald-500" />Guardado</>
                                      ) : (
                                        <><Save className="w-3 h-3 mr-1" />Guardar cambios en cliente</>
                                      )}
                                    </Button>
                                    <span className="text-xs text-muted-foreground">
                                      Guarda nombre, empresa, teléfono, email y notas en el cliente existente.
                                    </span>
                                  </div>

                                  {/* False-positive override */}
                                  <div className="flex items-center gap-2">
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="h-7 text-xs text-muted-foreground hover:text-foreground"
                                      onClick={() => {
                                        setEdits(e2 => ({
                                          ...e2,
                                          [row.rowIndex]: {
                                            ...e2[row.rowIndex],
                                            matchType:       "new",
                                            matchedClientId: null,
                                            matchReason:     null,
                                          },
                                        }));
                                        setSelected(s => ({ ...s, [row.rowIndex]: true }));
                                        setExpandedRow(null);
                                      }}
                                    >
                                      Es un cliente nuevo (falso positivo)
                                    </Button>
                                    <span className="text-xs text-muted-foreground">
                                      {e.matchReason?.includes("nombre similar")
                                        ? "Detección por nombre — usá esto si la coincidencia es incorrecta."
                                        : "Usá esto solo si el teléfono/email pertenece a un cliente distinto."}
                                    </span>
                                  </div>
                                </div>
                              )}
                            </TableCell>
                          </TableRow>
                        )}
                      </>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </div>
        )}

        {/* ── Summary ── */}
        {step === "summary" && summary && (
          <div className="py-6 flex flex-col items-center text-center gap-4">
            <CheckCircle2 className="w-10 h-10 text-emerald-600" />
            <h3 className="text-lg font-semibold">Importación completa</h3>
            <div className="grid grid-cols-2 gap-3 w-full max-w-sm">
              <StatCard label="Contactos leídos"          value={summary.contactsRead} />
              <StatCard label="Teléfonos encontrados"     value={summary.phonesFound} />
              <StatCard label="Corregidos automáticamente" value={summary.phonesCorrected} accent="amber" />
              <StatCard label="Teléfonos descartados"     value={summary.phonesDiscarded} accent={summary.phonesDiscarded > 0 ? "red" : undefined} />
              <StatCard label="Clientes creados"             value={summary.created}           accent="green" />
              <StatCard label="Ya existían (no tocados)"  value={summary.duplicatesSkipped} />
              <StatCard label="Sin teléfono (omitidos)"   value={summary.errors} />
              <StatCard label="Errores"                   value={summary.errors}          accent={summary.errors > 0 ? "red" : undefined} />
            </div>
          </div>
        )}

        <DialogFooter>
          {step === "preview" && (
            <>
              <Button variant="outline" onClick={reset}>Cancelar</Button>
              <Button
                onClick={handleConfirm}
                disabled={confirm.isPending || selectedCount === 0}
              >
                {confirm.isPending
                  ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Importando…</>
                  : `Importar ${selectedCount} registro${selectedCount !== 1 ? "s" : ""}`}
              </Button>
            </>
          )}
          {step === "summary" && (
            <Button onClick={() => { setOpen(false); reset(); }}>Cerrar</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

function EditField({
  label, value, onChange, className = "",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  className?: string;
}) {
  return (
    <div className={`space-y-1 ${className}`}>
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <Input
        className="h-7 text-xs"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function StatMini({ label, value, accent }: { label: string; value: number; accent?: "amber" | "red" }) {
  return (
    <div className={`rounded-md p-2 ${accent === "amber" ? "bg-amber-50 border border-amber-200" : accent === "red" ? "bg-destructive/5 border border-destructive/20" : "bg-muted"}`}>
      <p className="text-muted-foreground truncate">{label}</p>
      <p className={`font-semibold text-sm ${accent === "amber" ? "text-amber-800" : accent === "red" ? "text-destructive" : ""}`}>{value}</p>
    </div>
  );
}

function StatCard({ label, value, accent }: { label: string; value: number; accent?: "green" | "amber" | "red" }) {
  const bg  = accent === "green" ? "bg-emerald-50 border border-emerald-200"
            : accent === "amber" ? "bg-amber-50 border border-amber-200"
            : accent === "red"   ? "bg-destructive/5 border border-destructive/20"
            : "bg-muted";
  const num = accent === "green" ? "text-emerald-700"
            : accent === "amber" ? "text-amber-700"
            : accent === "red"   ? "text-destructive"
            : "";
  return (
    <div className={`${bg} p-3 rounded-lg`}>
      <p className="text-xs text-muted-foreground mb-1">{label}</p>
      <p className={`font-bold text-lg ${num}`}>{value}</p>
    </div>
  );
}

/**
 * Small contextual link shown in the upload step — lets users export their
 * current clients before starting a new import cycle.
 */
function InlineExportLink() {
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
    <div className="flex items-center justify-between rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
      <span className="text-muted-foreground">
        ¿Corregiste clientes en el CRM? Exportá primero para trabajar con los datos actualizados.
      </span>
      <button
        onClick={handleExport}
        disabled={loading}
        className="ml-3 flex items-center gap-1 whitespace-nowrap text-primary hover:text-primary/80 font-medium disabled:opacity-50 transition-colors"
      >
        {loading
          ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Exportando…</>
          : <><FileDown className="w-3.5 h-3.5" /> Exportar Excel</>}
      </button>
    </div>
  );
}
