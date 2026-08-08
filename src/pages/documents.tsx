import { useRef, useState } from "react";
import { useListDocuments, useSearchDocuments } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Search, FileText, UploadCloud, FileImage, FileSpreadsheet, Bot, Loader2, X, RefreshCw, CheckCircle2, AlertCircle } from "lucide-react";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { useToast } from "@/hooks/use-toast";

import { API_BASE, authHeaders } from "@/lib/api";

const ACCEPTED = ".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.pptx,.png,.jpg,.jpeg";

const typeLabels: Record<string, string> = {
  pdf: "PDF",
  excel: "Excel",
  word: "Word",
  image: "Imagen",
  txt: "Texto",
  csv: "CSV",
  pptx: "PowerPoint",
  other: "Otro",
};

function detectType(file: File): string {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (["pdf"].includes(ext)) return "pdf";
  if (["xls", "xlsx", "csv"].includes(ext)) return "excel";
  if (["doc", "docx"].includes(ext)) return "word";
  if (["png", "jpg", "jpeg", "gif", "webp"].includes(ext)) return "image";
  if (["txt"].includes(ext)) return "txt";
  if (["pptx", "ppt"].includes(ext)) return "pptx";
  return "other";
}

function getDocIcon(type: string) {
  if (type === "pdf") return <FileText className="w-8 h-8 text-red-500" />;
  if (type === "excel") return <FileSpreadsheet className="w-8 h-8 text-green-600" />;
  if (type === "image") return <FileImage className="w-8 h-8 text-blue-500" />;
  return <FileText className="w-8 h-8 text-primary" />;
}

export default function Documents() {
  const { data: documents, refetch } = useListDocuments();
  const searchDocs = useSearchDocuments();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<any[]>([]);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [reindexing, setReindexing] = useState<number | null>(null);
  const [reindexStatus, setReindexStatus] = useState<Record<number, "ok" | "error">>({});

  const handleSearch = () => {
    if (!query.trim()) return;
    searchDocs.mutate({ data: { query } }, { onSuccess: (data) => setResults(data as any) });
  };

  const MAX_FILE_MB = 20;
  const MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024;

  const uploadFile = async (file: File) => {
    if (file.size > MAX_FILE_BYTES) {
      toast({
        title: "Archivo demasiado grande",
        description: `El documento pesa ${(file.size / 1024 / 1024).toFixed(1)} MB. El límite es ${MAX_FILE_MB} MB. Comprimí el PDF o dividilo en partes más pequeñas.`,
        variant: "destructive",
      });
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    setUploading(true);
    try {
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
      const isText = ["txt", "csv"].includes(ext);
      let content: string;

      if (isText) {
        content = await file.text();
      } else {
        // Chunked btoa — avoids "Maximum call stack size exceeded" for large files
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        let binary = "";
        const CHUNK = 8192;
        for (let i = 0; i < bytes.length; i += CHUNK) {
          binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
        }
        content = btoa(binary);
      }

      const res = await fetch(`${API_BASE}/api/documents`, {
        method: "POST",
        headers: await authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          name: file.name,
          type: detectType(file),
          content,
          isBase64: !isText,
          description: `Subido el ${format(new Date(), "d MMM yyyy", { locale: es })}`,
        }),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => `Error ${res.status}`);
        throw new Error(errText || `Error ${res.status}`);
      }
      toast({ title: "Documento subido", description: file.name });
      queryClient.invalidateQueries({ queryKey: ["/api/documents"] });
      await refetch();
    } catch (e) {
      toast({ title: "Error al subir", description: (e as Error).message, variant: "destructive" });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) await uploadFile(file);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) await uploadFile(file);
  };

  const handleDelete = async (id: number, name: string) => {
    if (!confirm(`¿Eliminar "${name}"?`)) return;
    await fetch(`${API_BASE}/api/documents/${id}`, { method: "DELETE", headers: await authHeaders() });
    await refetch();
    toast({ title: "Documento eliminado" });
  };

  const handleReindex = async (id: number, name: string) => {
    setReindexing(id);
    setReindexStatus(s => { const n = { ...s }; delete n[id]; return n; });
    try {
      const res = await fetch(`${API_BASE}/api/documents/${id}/reindex`, { method: "POST", headers: await authHeaders() });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "Error desconocido" }));
        toast({ title: "No se pudo re-indexar", description: err.error, variant: "destructive" });
        setReindexStatus(s => ({ ...s, [id]: "error" }));
      } else {
        const data = await res.json();
        toast({ title: "Documento indexado", description: `${name} — ${data.chars.toLocaleString()} caracteres extraídos` });
        setReindexStatus(s => ({ ...s, [id]: "ok" }));
        await refetch();
        queryClient.invalidateQueries({ queryKey: ["/api/documents"] });
      }
    } catch {
      toast({ title: "Error al indexar", variant: "destructive" });
      setReindexStatus(s => ({ ...s, [id]: "error" }));
    } finally {
      setReindexing(null);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">Base documental</h1>
          <p className="text-muted-foreground">Catálogos, listas de precios y manuales indexados por IA.</p>
        </div>
        <div>
          <input
            ref={fileRef}
            type="file"
            accept={ACCEPTED}
            className="hidden"
            onChange={handleFileChange}
          />
          <Button onClick={() => fileRef.current?.click()} disabled={uploading}>
            {uploading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <UploadCloud className="w-4 h-4 mr-2" />}
            {uploading ? "Subiendo…" : "Subir documento"}
          </Button>
        </div>
      </div>

      {/* Drop zone / search */}
      <Card
        className={`p-6 shadow-sm transition-colors ${dragOver ? "border-primary bg-primary/10" : "border-primary/20 bg-primary/5"}`}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
      >
        <div className="flex gap-4 items-center mb-4">
          <Bot className="w-6 h-6 text-primary flex-shrink-0" />
          <h2 className="text-lg font-bold text-primary">Buscar en la base documental</h2>
        </div>
        <div className="flex gap-3">
          <Input
            placeholder="Ej: ¿Cuál es la presión máxima del motor Siemens SIMOTICS?"
            className="bg-white border-primary/20 focus-visible:ring-primary h-12 text-base"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => e.key === "Enter" && handleSearch()}
          />
          <Button className="h-12 px-6" onClick={handleSearch} disabled={searchDocs.isPending}>
            {searchDocs.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Search className="w-5 h-5 mr-2" />}
            Buscar
          </Button>
        </div>
        {dragOver && (
          <p className="text-center text-primary font-medium mt-4">Soltá el archivo para subirlo</p>
        )}
        {results.length > 0 && (
          <div className="mt-6 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Resultados</h3>
              <Button variant="ghost" size="sm" onClick={() => setResults([])}>
                <X className="w-4 h-4 mr-1" /> Limpiar
              </Button>
            </div>
            {results.map((res, i) => (
              <div key={i} className="bg-white p-4 rounded-xl border border-border shadow-sm">
                <div className="flex items-center gap-2 mb-2">
                  <Badge variant="outline" className="bg-primary/5 text-primary border-primary/20">{res.documentName}</Badge>
                  <span className="text-xs text-muted-foreground">Relevancia: {(res.score * 100).toFixed(0)}%</span>
                </div>
                <p className="text-sm leading-relaxed text-foreground/80">«…{res.excerpt}…»</p>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Document grid */}
      {documents?.length === 0 && (
        <div className="text-center py-16 border-2 border-dashed border-border rounded-xl">
          <UploadCloud className="w-12 h-12 mx-auto mb-4 text-muted-foreground opacity-40" />
          <p className="font-medium text-muted-foreground">No hay documentos subidos todavía.</p>
          <p className="text-sm text-muted-foreground mt-1">Subí un PDF, Excel o manual para comenzar.</p>
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
        {documents?.map(doc => (
          <Card key={doc.id} className="p-5 flex flex-col gap-4 hover-elevate transition-all border-border shadow-sm group cursor-pointer relative">
            <button
              onClick={() => handleDelete(doc.id, doc.name)}
              className="absolute top-3 right-3 opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive"
              title="Eliminar"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="flex justify-between items-start">
              <div className="p-3 bg-muted rounded-xl group-hover:scale-110 transition-transform">
                {getDocIcon(doc.type)}
              </div>
              <div className="flex flex-col items-end gap-1">
                {doc.indexed ? (
                  <Badge variant="secondary" className="bg-emerald-50 text-emerald-700 border-emerald-200 border text-[10px] gap-1">
                    <CheckCircle2 className="w-2.5 h-2.5" />Indexado
                  </Badge>
                ) : (
                  <Badge variant="outline" className="text-[10px] border-amber-300 text-amber-700 bg-amber-50 gap-1">
                    <AlertCircle className="w-2.5 h-2.5" />Sin indexar
                  </Badge>
                )}
                {reindexStatus[doc.id] === "error" && (
                  <span className="text-[10px] text-destructive">No extraíble</span>
                )}
              </div>
            </div>
            <div className="flex-1">
              <h3 className="font-bold text-sm leading-tight mb-1 line-clamp-2">{doc.name}</h3>
              <p className="text-xs text-muted-foreground capitalize">
                {typeLabels[doc.type] ?? doc.type}
                {doc.category && ` · ${doc.category.replace("_", " ")}`}
              </p>
            </div>
            <div className="flex justify-between items-center text-xs text-muted-foreground pt-3 border-t border-border">
              <span>{doc.size > 0 ? `${(doc.size / 1024).toFixed(0)} KB` : "—"}</span>
              <span>{format(new Date(doc.createdAt), "d MMM yyyy", { locale: es })}</span>
            </div>
            {/* Re-index button for non-indexed binary docs */}
            {!doc.indexed && (doc.type === "pdf" || doc.type === "excel" || (doc.type as string) === "xlsx" || doc.type === "word") && (
              <Button
                size="sm"
                variant="outline"
                className="w-full text-xs h-7 border-primary/40 text-primary hover:bg-primary/5"
                disabled={reindexing === doc.id}
                onClick={() => handleReindex(doc.id, doc.name)}
              >
                {reindexing === doc.id
                  ? <><Loader2 className="w-3 h-3 mr-1.5 animate-spin" />Indexando…</>
                  : <><RefreshCw className="w-3 h-3 mr-1.5" />Extraer texto</>}
              </Button>
            )}
          </Card>
        ))}
      </div>
    </div>
  );
}
