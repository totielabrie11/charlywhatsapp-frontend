import { useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FileUp, Loader2, CheckCircle2, AlertTriangle, Database } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";

import { API_BASE, authHeaders } from "@/lib/api";

type Step = "upload" | "processing" | "done" | "error";

interface Result {
  created: number;
  updated: number;
  linked: number;
  errors: number;
  total: number;
}

export function UpdateNamesFromExcelDialog() {
  const [open, setOpen]         = useState(false);
  const [step, setStep]         = useState<Step>("upload");
  const [fileName, setFileName] = useState<string | null>(null);
  const [result, setResult]     = useState<Result | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast }    = useToast();
  const queryClient  = useQueryClient();

  const reset = () => {
    setStep("upload");
    setFileName(null);
    setResult(null);
    setErrorMsg(null);
  };

  const handleFile = async (file: File) => {
    setFileName(file.name);
    setStep("processing");

    try {
      const buffer = await file.arrayBuffer();
      const bytes  = new Uint8Array(buffer);
      let binary   = "";
      for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
      const base64 = btoa(binary);

      const resp = await fetch(`${API_BASE}/api/clients/own-import`, {
        method: "POST",
        headers: await authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ excelBase64: base64 }),
      });

      const data = await resp.json();

      if (!resp.ok) {
        setErrorMsg(data?.error ?? `Error ${resp.status}`);
        setStep("error");
        return;
      }

      setResult(data as Result);
      setStep("done");
      queryClient.invalidateQueries({ queryKey: ["/api/clients"] });
    } catch (err: any) {
      setErrorMsg(err?.message ?? "Error inesperado");
      setStep("error");
      toast({ title: "Error al procesar el archivo", variant: "destructive" });
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) reset(); }}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Database className="w-4 h-4 mr-2" />
          Importar base de datos
        </Button>
      </DialogTrigger>

      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Importar base de datos propia</DialogTitle>
        </DialogHeader>

        {/* ── Upload ── */}
        {step === "upload" && (
          <div className="space-y-4 py-2">
            <p className="text-sm text-muted-foreground">
              Subí el archivo <strong>.xlsx</strong> exportado desde el CRM (botón{" "}
              <strong>Exportar Excel</strong>). Para cada fila:
            </p>
            <ul className="text-sm text-muted-foreground space-y-1 pl-4 list-disc">
              <li>Si el teléfono <strong>ya existe</strong> → actualiza nombre, empresa, email, notas y etiquetas.</li>
              <li>Si el teléfono <strong>es nuevo</strong> → crea el cliente en el CRM.</li>
              <li>Vincula automáticamente las conversaciones de WhatsApp sin cliente asignado.</li>
            </ul>
            <div
              className="border-2 border-dashed border-border rounded-lg p-8 text-center cursor-pointer hover:border-primary/50 transition-colors"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f) handleFile(f);
              }}
            >
              <FileUp className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
              <p className="text-sm font-medium">
                {fileName ?? "Hacé clic o arrastrá el archivo .xlsx"}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                Formato: exportación del CRM (columnas <code>First Name</code>,{" "}
                <code>Phone 1 - Value</code>, etc.)
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }}
              />
            </div>
          </div>
        )}

        {/* ── Processing ── */}
        {step === "processing" && (
          <div className="py-12 flex flex-col items-center gap-3 text-center">
            <Loader2 className="w-10 h-10 animate-spin text-primary" />
            <p className="font-medium">Importando contactos…</p>
            <p className="text-sm text-muted-foreground">
              Creando clientes nuevos, actualizando existentes y vinculando conversaciones.
            </p>
          </div>
        )}

        {/* ── Done ── */}
        {step === "done" && result && (
          <div className="py-6 flex flex-col items-center text-center gap-5">
            <CheckCircle2 className="w-12 h-12 text-emerald-600" />
            <div>
              <h3 className="text-lg font-semibold">Importación completa</h3>
              <p className="text-sm text-muted-foreground mt-1">
                Se procesaron {result.total} filas del archivo.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 w-full">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-center">
                <p className="text-2xl font-bold text-emerald-700">{result.created}</p>
                <p className="text-xs text-emerald-600 mt-0.5">Clientes creados</p>
              </div>
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-center">
                <p className="text-2xl font-bold text-blue-700">{result.updated}</p>
                <p className="text-xs text-blue-600 mt-0.5">Clientes actualizados</p>
              </div>
              <div className="rounded-lg border border-violet-200 bg-violet-50 p-3 text-center">
                <p className="text-2xl font-bold text-violet-700">{result.linked}</p>
                <p className="text-xs text-violet-600 mt-0.5">Conversaciones vinculadas</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/50 p-3 text-center">
                <p className="text-2xl font-bold text-muted-foreground">{result.errors}</p>
                <p className="text-xs text-muted-foreground mt-0.5">Sin procesar</p>
              </div>
            </div>

            {result.linked > 0 && (
              <p className="text-xs text-violet-600 max-w-xs">
                {result.linked} conversación{result.linked !== 1 ? "es" : ""} de WhatsApp sin cliente fueron vinculadas automáticamente.
              </p>
            )}

            <Button onClick={() => { setOpen(false); reset(); }} className="w-full max-w-xs">
              Cerrar
            </Button>
          </div>
        )}

        {/* ── Error ── */}
        {step === "error" && (
          <div className="py-6 flex flex-col items-center text-center gap-4">
            <AlertTriangle className="w-12 h-12 text-destructive" />
            <div>
              <h3 className="text-lg font-semibold text-destructive">Error al procesar</h3>
              <p className="text-sm text-muted-foreground mt-1 max-w-xs">{errorMsg}</p>
            </div>
            <div className="flex gap-2 w-full max-w-xs">
              <Button variant="outline" onClick={reset} className="flex-1">Reintentar</Button>
              <Button variant="outline" onClick={() => setOpen(false)} className="flex-1">Cancelar</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
