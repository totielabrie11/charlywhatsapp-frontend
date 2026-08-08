import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  LayoutTemplate, Plus, Pencil, Trash2, ChevronLeft, Loader2, Paperclip, Eye,
} from "lucide-react";
import { format } from "date-fns";
import { es } from "date-fns/locale";

import { apiFetch } from "@/lib/api";
interface Asset { id: number; name: string; mimeType: string; thumbnailUrl: string | null; url: string; }
interface Template {
  id: number; name: string; bodyText: string;
  attachmentIds: number[]; version: number;
  createdAt: string; updatedAt: string;
}

function mimeIcon(mime: string) {
  if (mime.startsWith("image/")) return "🖼️";
  if (mime.startsWith("video/")) return "🎬";
  if (mime.startsWith("audio/")) return "🎵";
  if (mime.includes("pdf")) return "📄";
  if (mime.includes("word") || mime.includes("docx")) return "📝";
  if (mime.includes("sheet") || mime.includes("xlsx")) return "📊";
  if (mime.includes("presentation") || mime.includes("pptx")) return "📑";
  return "📎";
}

export default function MarketingTemplates() {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [showDialog, setShowDialog] = useState(false);
  const [preview, setPreview] = useState<Template | null>(null);
  const [editing, setEditing] = useState<Template | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: "", bodyText: "", attachmentIds: [] as number[] });
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const VARIABLES = ["{{nombre}}", "{{empresa}}", "{{telefono}}", "{{ciudad}}", "{{email}}"];

  const insertVariable = (variable: string) => {
    const ta = textareaRef.current;
    if (!ta) {
      setForm(f => ({ ...f, bodyText: f.bodyText + variable }));
      return;
    }
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const next =
      form.bodyText.substring(0, start) + variable + form.bodyText.substring(end);
    setForm(f => ({ ...f, bodyText: next }));
    requestAnimationFrame(() => {
      ta.selectionStart = ta.selectionEnd = start + variable.length;
      ta.focus();
    });
  };

  const load = () =>
    Promise.all([apiFetch("/marketing/templates"), apiFetch("/marketing/assets")])
      .then(([t, a]) => { setTemplates(t); setAssets(a); })
      .finally(() => setLoading(false));

  useEffect(() => { load(); }, []);

  const assetMap = Object.fromEntries(assets.map(a => [a.id, a]));

  const openNew = () => {
    setEditing(null);
    setForm({ name: "", bodyText: "", attachmentIds: [] });
    setShowDialog(true);
  };
  const openEdit = (t: Template) => {
    setEditing(t);
    setForm({ name: t.name, bodyText: t.bodyText, attachmentIds: t.attachmentIds });
    setShowDialog(true);
  };

  const toggleAttachment = (assetId: number) => {
    setForm(f => ({
      ...f,
      attachmentIds: f.attachmentIds.includes(assetId)
        ? f.attachmentIds.filter(id => id !== assetId)
        : [...f.attachmentIds, assetId],
    }));
  };

  const handleSave = async () => {
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      const body = { name: form.name.trim(), bodyText: form.bodyText, attachmentIds: form.attachmentIds };
      if (editing) {
        await apiFetch(`/marketing/templates/${editing.id}`, { method: "PATCH", body: JSON.stringify(body) });
      } else {
        await apiFetch("/marketing/templates", { method: "POST", body: JSON.stringify(body) });
      }
      setShowDialog(false);
      load();
    } catch (e) { console.error(e); } finally { setSaving(false); }
  };

  const handleDelete = async (id: number) => {
    if (!confirm("¿Eliminar esta plantilla?")) return;
    await apiFetch(`/marketing/templates/${id}`, { method: "DELETE" });
    load();
  };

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
            <LayoutTemplate className="w-6 h-6 text-blue-600" /> Plantillas
          </h1>
          <p className="text-sm text-muted-foreground">Mensajes reutilizables para tus campañas.</p>
        </div>
        <Button onClick={openNew} className="gap-2">
          <Plus className="w-4 h-4" /> Nueva plantilla
        </Button>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
      ) : templates.length === 0 ? (
        <div className="text-center py-20 text-muted-foreground border-2 border-dashed rounded-xl">
          <LayoutTemplate className="w-10 h-10 mx-auto mb-3 opacity-30" />
          <p className="font-medium">Todavía no hay plantillas</p>
          <p className="text-sm mt-1">Creá la primera para usarla en campañas.</p>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-4">
          {templates.map(t => (
            <Card key={t.id} className="hover:shadow-sm transition-shadow">
              <CardContent className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-sm truncate">{t.name}</p>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <Badge variant="outline" className="text-[10px] h-4 px-1">v{t.version}</Badge>
                      {t.attachmentIds.length > 0 && (
                        <Badge variant="outline" className="text-[10px] h-4 px-1 gap-0.5">
                          <Paperclip className="w-2.5 h-2.5" />{t.attachmentIds.length}
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => setPreview(t)} title="Vista previa">
                      <Eye className="w-3.5 h-3.5" />
                    </Button>
                    <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => openEdit(t)}>
                      <Pencil className="w-3.5 h-3.5" />
                    </Button>
                    <Button size="sm" variant="ghost" className="h-7 w-7 p-0 hover:text-destructive" onClick={() => handleDelete(t.id)}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                  {t.bodyText || <span className="italic">Sin texto</span>}
                </p>
                <p className="text-[10px] text-muted-foreground">
                  Actualizada {format(new Date(t.updatedAt), "d MMM yyyy", { locale: es })}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Create/Edit dialog */}
      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? `Editar plantilla${editing ? ` (v${editing.version} → v${editing.version + 1})` : ""}` : "Nueva plantilla"}</DialogTitle>
          </DialogHeader>
          <ScrollArea className="max-h-[60vh] pr-1">
            <div className="space-y-4 p-0.5">
              <div className="space-y-1.5">
                <Label>Nombre *</Label>
                <Input placeholder="Ej: Oferta del mes"
                  value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>Texto del mensaje</Label>
                <Textarea
                  ref={textareaRef}
                  placeholder="Hola {{nombre}}, te escribimos para contarte sobre..."
                  rows={5}
                  value={form.bodyText}
                  onChange={e => setForm(f => ({ ...f, bodyText: e.target.value }))}
                  className="font-mono text-sm resize-none"
                />
                {/* Variable chips */}
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  <span className="text-[11px] text-muted-foreground self-center mr-1">
                    Insertar:
                  </span>
                  {VARIABLES.map(v => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => insertVariable(v)}
                      className="px-2 py-0.5 text-[11px] rounded-full border border-dashed border-primary/50 bg-primary/5 text-primary hover:bg-primary/15 transition-colors font-mono"
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>

              {/* Attachments */}
              <div className="space-y-1.5">
                <Label className="flex items-center gap-1.5">
                  <Paperclip className="w-3.5 h-3.5" /> Archivos adjuntos
                </Label>
                {assets.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No hay archivos en la biblioteca.{" "}
                    <Link href="/marketing/assets" className="underline">Subí uno primero.</Link>
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {assets.map(a => {
                      const selected = form.attachmentIds.includes(a.id);
                      return (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => toggleAttachment(a.id)}
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-left text-xs transition-colors ${
                            selected
                              ? "border-primary bg-primary/5 text-primary"
                              : "border-border hover:border-primary/40 text-muted-foreground"
                          }`}
                        >
                          <span className="text-base flex-shrink-0">{mimeIcon(a.mimeType)}</span>
                          <span className="truncate">{a.name}</span>
                          {selected && <span className="ml-auto text-primary font-bold">✓</span>}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Live preview */}
              {form.bodyText && (
                <div className="space-y-1.5">
                  <Label>Vista previa</Label>
                  <div className="bg-[#e5ddd5] rounded-xl p-3">
                    <div className="bg-[#dcf8c6] rounded-2xl rounded-tl-sm px-4 py-3 shadow-sm max-w-[90%]">
                      <p className="text-sm text-gray-800 whitespace-pre-wrap leading-relaxed">{form.bodyText}</p>
                      <p className="text-[10px] text-gray-500 text-right mt-1">
                        {format(new Date(), "HH:mm")} ✓✓
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </ScrollArea>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDialog(false)}>Cancelar</Button>
            <Button onClick={handleSave} disabled={saving || !form.name.trim()}>
              {saving && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
              {editing ? "Guardar (nueva versión)" : "Crear plantilla"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Preview dialog */}
      <Dialog open={!!preview} onOpenChange={() => setPreview(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Vista previa — {preview?.name}</DialogTitle>
          </DialogHeader>
          {preview && (
            <div className="space-y-3">
              <Badge variant="outline" className="text-xs">Versión {preview.version}</Badge>
              <div className="bg-[#e5ddd5] rounded-xl p-3">
                <div className="bg-[#dcf8c6] rounded-2xl rounded-tl-sm px-4 py-3 shadow-sm max-w-[90%]">
                  <p className="text-sm text-gray-800 whitespace-pre-wrap leading-relaxed">
                    {preview.bodyText || <span className="italic text-gray-400">Sin texto</span>}
                  </p>
                  <p className="text-[10px] text-gray-500 text-right mt-1">
                    {format(new Date(), "HH:mm")} ✓✓
                  </p>
                </div>
              </div>
              {preview.attachmentIds.length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">Archivos adjuntos:</p>
                  {preview.attachmentIds.map(aid => {
                    const a = assetMap[aid];
                    return a ? (
                      <div key={aid} className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span>{mimeIcon(a.mimeType)}</span>
                        <span className="truncate">{a.name}</span>
                      </div>
                    ) : null;
                  })}
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPreview(null)}>Cerrar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
