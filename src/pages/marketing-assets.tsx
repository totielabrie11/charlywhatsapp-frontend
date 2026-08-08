import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  FolderOpen, Upload, Trash2, ChevronLeft, Loader2,
  Image, FileText, Music, Video, File, Pencil, Copy, Eye,
} from "lucide-react";
import { format } from "date-fns";
import { es } from "date-fns/locale";

import { apiFetch } from "@/lib/api";
interface Asset {
  id: number; name: string; mimeType: string;
  size: number; thumbnailUrl: string | null; url: string;
  createdAt: string; uploadedBy: string | null;
}

function formatBytes(bytes: number) {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

function MimeIcon({ mime, className = "w-5 h-5" }: { mime: string; className?: string }) {
  if (mime.startsWith("image/")) return <Image className={className} />;
  if (mime.startsWith("video/")) return <Video className={className} />;
  if (mime.startsWith("audio/")) return <Music className={className} />;
  if (mime.includes("pdf") || mime.includes("document") || mime.includes("word"))
    return <FileText className={className} />;
  return <File className={className} />;
}

function mimeColor(mime: string) {
  if (mime.startsWith("image/")) return "text-pink-600 bg-pink-50";
  if (mime.startsWith("video/")) return "text-purple-600 bg-purple-50";
  if (mime.startsWith("audio/")) return "text-blue-600 bg-blue-50";
  if (mime.includes("pdf")) return "text-red-600 bg-red-50";
  return "text-slate-600 bg-slate-50";
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export default function MarketingAssets() {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [filter, setFilter] = useState<"all" | "image" | "video" | "audio" | "doc">("all");
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null);
  const [renameSaving, setRenameSaving] = useState(false);
  const [previewAsset, setPreviewAsset] = useState<Asset | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = () =>
    apiFetch("/marketing/assets")
      .then(setAssets)
      .finally(() => setLoading(false));

  useEffect(() => { load(); }, []);

  const handleUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        const url = await fileToDataUrl(file);
        const thumbnailUrl = file.type.startsWith("image/") ? url : null;
        await apiFetch("/marketing/assets", {
          method: "POST",
          body: JSON.stringify({
            name: file.name,
            mimeType: file.type || "application/octet-stream",
            size: file.size,
            url,
            thumbnailUrl,
          }),
        });
      }
      load();
    } catch (e) { console.error(e); } finally { setUploading(false); }
  };

  const handleDelete = async (id: number, name: string) => {
    if (!confirm(`¿Eliminar "${name}"?`)) return;
    await apiFetch(`/marketing/assets/${id}`, { method: "DELETE" });
    setAssets(a => a.filter(x => x.id !== id));
  };

  const handleRename = async () => {
    if (!renaming || !renaming.name.trim()) return;
    setRenameSaving(true);
    try {
      const updated = await apiFetch(`/marketing/assets/${renaming.id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: renaming.name.trim() }),
      });
      setAssets(a => a.map(x => (x.id === renaming.id ? { ...x, name: updated.name } : x)));
      setRenaming(null);
    } catch (e) { console.error(e); } finally { setRenameSaving(false); }
  };

  const handleDuplicate = async (id: number) => {
    try {
      const duped = await apiFetch(`/marketing/assets/${id}/duplicate`, { method: "POST" });
      setAssets(a => [...a, duped]);
    } catch (e: any) {
      alert("Error al duplicar: " + (e?.message ?? "desconocido"));
    }
  };

  const filtered = assets.filter(a => {
    if (filter === "all") return true;
    if (filter === "image") return a.mimeType.startsWith("image/");
    if (filter === "video") return a.mimeType.startsWith("video/");
    if (filter === "audio") return a.mimeType.startsWith("audio/");
    if (filter === "doc")
      return !a.mimeType.startsWith("image/") &&
             !a.mimeType.startsWith("video/") &&
             !a.mimeType.startsWith("audio/");
    return true;
  });

  const filterTabs = [
    { key: "all",   label: "Todos" },
    { key: "image", label: "Imágenes" },
    { key: "video", label: "Video" },
    { key: "audio", label: "Audio" },
    { key: "doc",   label: "Documentos" },
  ] as const;

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4 flex-wrap">
        <Link href="/marketing">
          <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground">
            <ChevronLeft className="w-4 h-4" /> Marketing
          </Button>
        </Link>
        <div className="flex-1">
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <FolderOpen className="w-6 h-6 text-pink-600" /> Biblioteca de archivos
          </h1>
          <p className="text-sm text-muted-foreground">
            Subí y reutilizá archivos en múltiples campañas y plantillas.
          </p>
        </div>
        <Button
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="gap-2"
        >
          {uploading
            ? <Loader2 className="w-4 h-4 animate-spin" />
            : <Upload className="w-4 h-4" />}
          Subir archivo
        </Button>
        <input
          ref={fileRef}
          type="file"
          multiple
          className="hidden"
          accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.ogg"
          onChange={e => handleUpload(e.target.files)}
        />
      </div>

      {/* Filter tabs */}
      <div className="flex gap-2 flex-wrap">
        {filterTabs.map(t => (
          <Button
            key={t.key}
            size="sm"
            variant={filter === t.key ? "default" : "outline"}
            className="h-7 text-xs"
            onClick={() => setFilter(t.key)}
          >
            {t.label}
          </Button>
        ))}
        <span className="ml-auto text-xs text-muted-foreground self-center">
          {filtered.length} archivo{filtered.length !== 1 ? "s" : ""}
        </span>
      </div>

      {/* Drop zone */}
      <div
        className="border-2 border-dashed border-border rounded-xl p-6 text-center transition-colors hover:border-primary/40 hover:bg-muted/30 cursor-pointer"
        onClick={() => fileRef.current?.click()}
        onDragOver={e => e.preventDefault()}
        onDrop={e => { e.preventDefault(); handleUpload(e.dataTransfer.files); }}
      >
        <Upload className="w-8 h-8 mx-auto mb-2 text-muted-foreground/60" />
        <p className="text-sm text-muted-foreground">
          Arrastrá archivos aquí o{" "}
          <span className="text-primary underline cursor-pointer">
            hacé clic para seleccionarlos
          </span>
        </p>
        <p className="text-xs text-muted-foreground/70 mt-1">
          Soporta: JPG, PNG, WEBP, GIF, MP4, MP3, OGG, PDF, DOCX, XLSX, PPT y más
        </p>
      </div>

      {/* Asset grid */}
      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground">
          <FolderOpen className="w-8 h-8 mx-auto mb-2 opacity-30" />
          <p className="text-sm">
            No hay archivos{filter !== "all" ? " en esta categoría" : ""}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
          {filtered.map(a => (
            <Card key={a.id} className="group overflow-hidden hover:shadow-md transition-shadow">
              {/* Thumbnail / icon */}
              <div
                className="aspect-square bg-muted/50 flex items-center justify-center overflow-hidden relative cursor-pointer"
                onClick={() => setPreviewAsset(a)}
              >
                {a.thumbnailUrl ? (
                  <img src={a.thumbnailUrl} alt={a.name} className="w-full h-full object-cover" />
                ) : (
                  <div className={`p-4 rounded-xl ${mimeColor(a.mimeType)}`}>
                    <MimeIcon mime={a.mimeType} className="w-8 h-8" />
                  </div>
                )}
                {/* Overlay actions */}
                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors" />
                <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button
                    onClick={e => { e.stopPropagation(); setPreviewAsset(a); }}
                    className="bg-white/90 text-gray-700 rounded-full p-1 shadow-md hover:bg-white"
                    title="Vista previa"
                  >
                    <Eye className="w-3 h-3" />
                  </button>
                  <button
                    onClick={e => { e.stopPropagation(); handleDelete(a.id, a.name); }}
                    className="bg-destructive text-destructive-foreground rounded-full p-1 shadow-md"
                    title="Eliminar"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <CardContent className="p-2.5 space-y-1.5">
                <p className="text-xs font-medium truncate" title={a.name}>{a.name}</p>
                <div className="flex items-center gap-1.5">
                  <Badge variant="outline" className="text-[9px] h-4 px-1">
                    {formatBytes(a.size)}
                  </Badge>
                  <span className="text-[9px] text-muted-foreground">
                    {format(new Date(a.createdAt), "d MMM", { locale: es })}
                  </span>
                </div>
                {/* Inline actions */}
                <div className="flex gap-1">
                  <button
                    onClick={() => setRenaming({ id: a.id, name: a.name })}
                    className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors px-1 py-0.5 rounded hover:bg-muted"
                    title="Renombrar"
                  >
                    <Pencil className="w-2.5 h-2.5" /> Renombrar
                  </button>
                  <button
                    onClick={() => handleDuplicate(a.id)}
                    className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors px-1 py-0.5 rounded hover:bg-muted"
                    title="Duplicar"
                  >
                    <Copy className="w-2.5 h-2.5" /> Duplicar
                  </button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Rename dialog */}
      <Dialog open={!!renaming} onOpenChange={() => setRenaming(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Renombrar archivo</DialogTitle>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>Nuevo nombre</Label>
            <Input
              value={renaming?.name ?? ""}
              onChange={e => setRenaming(r => r ? { ...r, name: e.target.value } : r)}
              onKeyDown={e => { if (e.key === "Enter") handleRename(); }}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenaming(null)}>Cancelar</Button>
            <Button onClick={handleRename} disabled={renameSaving || !renaming?.name.trim()}>
              {renameSaving && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
              Guardar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Preview modal */}
      <Dialog open={!!previewAsset} onOpenChange={() => setPreviewAsset(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="truncate">{previewAsset?.name}</DialogTitle>
          </DialogHeader>
          {previewAsset && (
            <div className="space-y-3">
              {previewAsset.mimeType.startsWith("image/") && (
                <img
                  src={previewAsset.url}
                  alt={previewAsset.name}
                  className="w-full max-h-80 object-contain rounded-lg bg-muted"
                />
              )}
              {previewAsset.mimeType.startsWith("audio/") && (
                <audio controls src={previewAsset.url} className="w-full" />
              )}
              {previewAsset.mimeType.startsWith("video/") && (
                <video controls src={previewAsset.url} className="w-full max-h-64 rounded-lg" />
              )}
              {!previewAsset.mimeType.startsWith("image/") &&
               !previewAsset.mimeType.startsWith("audio/") &&
               !previewAsset.mimeType.startsWith("video/") && (
                <div className={`flex flex-col items-center gap-3 py-8 rounded-xl ${mimeColor(previewAsset.mimeType)}`}>
                  <MimeIcon mime={previewAsset.mimeType} className="w-12 h-12" />
                  <p className="text-sm font-medium">{previewAsset.name}</p>
                </div>
              )}
              <div className="flex gap-3 text-xs text-muted-foreground">
                <span>{formatBytes(previewAsset.size)}</span>
                <span>{previewAsset.mimeType}</span>
                <span>
                  {format(new Date(previewAsset.createdAt), "d MMM yyyy HH:mm", { locale: es })}
                </span>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPreviewAsset(null)}>Cerrar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
