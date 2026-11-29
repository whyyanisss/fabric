import type { HostMessage } from "../../shared/protocol.ts";
import type { SpecDocument } from "../../core/model/types.ts";
import { fontEpoch } from "../../core/text/fonts.ts";
import { createImage, imageSize, isImageMime } from "../../core/images/image.ts";
import { setAssetResolver } from "../canvas/render.ts";
import { render } from "../app/chrome.ts";
import { currentPage, edit, flash, objects, sel, sync, vscode, workspace, ws } from "../app/context.ts";

/** Images (J15) : collées, glissées ou choisies ; fichiers rangés par l'hôte, données reçues à la demande. */

/* ---------- Images (J15) ---------- */

/** Données des images (chemin relatif → URL data:), demandes en cours, images à poser à leur arrivée. */
export const assetUrls = new Map<string, string | null>();
export const assetsRequested = new Set<string>();
export const pendingImages = new Map<number, { pageId: string; x: number; y: number } | null>();
export let imageReq = 0;

export function checkAssets(doc: SpecDocument): void {
  const paths = Object.values(doc.assets).map(a => a.path).filter(p => !assetUrls.has(p) && !assetsRequested.has(p));
  if (!paths.length) return;
  for (const p of paths) assetsRequested.add(p);
  vscode.postMessage({ type: "loadAssets", paths });
}

/** Les données d'images arrivent : tout ce qui les montre est redessiné. */
export function onAssetData(data: Record<string, string | null>): void {
  for (const [p, v] of Object.entries(data)) assetUrls.set(p, v);
  fontEpoch.n++;
  objects.clear();
  render();
}

/** Image à poser en `at` (point d'une page) ; null : au centre de la vue. */
export function requestImage(at: { pageId: string; x: number; y: number } | null): void {
  const req = ++imageReq;
  pendingImages.set(req, at);
  vscode.postMessage({ type: "pickImage", req });
}

export async function sendImageFile(file: File, at: { pageId: string; x: number; y: number } | null): Promise<void> {
  const buf = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  const req = ++imageReq;
  pendingImages.set(req, at);
  vscode.postMessage({ type: "saveAsset", req, mime: file.type, data: btoa(bin) });
}

export async function onAssetSaved(m: Extract<HostMessage, { type: "assetSaved" }>): Promise<void> {
  assetUrls.set(m.asset.path, m.dataUrl);
  const at0 = pendingImages.get(m.req);
  pendingImages.delete(m.req);
  const size = await new Promise<{ w: number; h: number }>(res => {
    const im = new Image();
    im.onload = () => res({ w: im.naturalWidth || 300, h: im.naturalHeight || 150 });
    im.onerror = () => res({ w: 300, h: 150 });
    im.src = m.dataUrl;
  });
  const page = (at0 && sync.doc?.pages.find(p => p.id === at0.pageId)) || currentPage();
  if (!page || !sync.doc) return;
  const maxW = page.size.w - page.margins[1] - page.margins[3];
  const { w, h } = imageSize(size.w, size.h, maxW);
  let x: number, y: number;
  if (at0) { x = at0.x - w / 2; y = at0.y - h / 2; }
  else {
    const r = ws.getBoundingClientRect(), c = workspace.pageAt(r.left + r.width / 2, r.top + r.height / 2, true);
    x = (c?.pageId === page.id ? c.x : page.size.w / 2) - w / 2; y = (c?.pageId === page.id ? c.y : page.size.h / 3) - h / 2;
  }
  x = Math.max(0, Math.min(page.size.w - w, x)); y = Math.max(0, Math.min(page.size.h - h, y));
  const o = createImage(page.id, m.asset, Math.round(x), Math.round(y), w, h);
  edit(d => { d.assets[m.asset.id] = m.asset; d.objects[o.id] = o; d.pages.find(p => p.id === page.id)!.order.push(o.id); }, true);
  sel.select([o.id]);
  flash("Image insérée.");
}

/** Branchements sur le DOM (appelé une fois au démarrage). */
export function install(): void {
  setAssetResolver(id => { const a = sync.doc?.assets[id]; return a ? assetUrls.get(a.path) ?? null : null; });
  ws.addEventListener("dragover", e => { if ([...(e.dataTransfer?.items ?? [])].some(i => i.kind === "file")) { e.preventDefault(); e.dataTransfer!.dropEffect = "copy"; } });
  ws.addEventListener("drop", e => {
    const files = [...(e.dataTransfer?.files ?? [])].filter(f => isImageMime(f.type));
    if (!files.length || !sync.editable) return;
    e.preventDefault();
    const at = workspace.pageAt(e.clientX, e.clientY, true);
    files.forEach((f, i) => void sendImageFile(f, at ? { pageId: at.pageId, x: at.x + i * 8, y: at.y + i * 8 } : null));
  });
}
