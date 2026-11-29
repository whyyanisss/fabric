import { applyPageSetup, deletePage, duplicatePage, insertPage, setDefaultSetup, setupOf, type PageSetupInput } from "../../core/model/index.ts";
import { addMaster, captionProps, contentPages, masterPages, setMaster as setMasterOp } from "../../core/docs/docfields.ts";
import { currentPage, edit, flash, sel, sync, workspace } from "../app/context.ts";

/** Pages : insertion, duplication, suppression, mise en page, grille, navigation, pages modèles, renvois. */

/* ---------- Pages ---------- */

export function insertPageAt(index: number): void {
  let id = "";
  const cur = currentPage();
  edit(d => { id = insertPage(d, index, cur ? setupOf(cur) : undefined).id; });
  if (id) requestAnimationFrame(() => workspace.scrollToPage(id));
}

export function duplicate(pageId: string): void {
  let id = "";
  edit(d => { id = duplicatePage(d, pageId).id; });
  if (id) { requestAnimationFrame(() => workspace.scrollToPage(id)); flash("Page dupliquée."); }
}

export function removePage(pageId: string): void {
  const doc = sync.doc;
  const p = doc?.pages.find(x => x.id === pageId);
  if (!doc || !p || doc.pages.length <= 1) return;
  const n = p.order.length;
  edit(d => deletePage(d, pageId));
  flash(`Page « ${p.name} » supprimée${n ? ` avec ${n} objet${n > 1 ? "s" : ""}` : ""}`);
}

export const setupCtx = {
  doc: () => sync.doc,
  editable: () => sync.editable,
  apply(pageIds: string[], setup: PageSetupInput, asDefault: boolean) {
    let outside = 0;
    edit(d => {
      outside = applyPageSetup(d, pageIds, setup);
      if (asDefault) setDefaultSetup(d, setup);
    });
    if (outside) flash(`${outside} objet${outside > 1 ? "s dépassent" : " dépasse"} de la page.`);
    else if (pageIds.length > 1) flash(`Mise en page appliquée aux ${pageIds.length} pages.`);
  }
};

export const gridCtx = {
  doc: () => sync.doc,
  editable: () => sync.editable,
  set(patch: { visible?: boolean; size?: number; snap?: boolean }) {
    edit(d => { d.settings.grid = { ...d.settings.grid, ...patch }; });
  }
};

export function goRelative(delta: number): void {
  const doc = sync.doc, cur = currentPage();
  if (!doc || !cur) return;
  const p = doc.pages[Math.max(0, Math.min(doc.pages.length - 1, doc.pages.indexOf(cur) + delta))];
  if (p) workspace.scrollToPage(p.id);
}

export function newMaster(likeId: string): void {
  const doc = sync.doc, like = doc?.pages.find(p => p.id === likeId);
  if (!doc || !like) return;
  let id = "";
  edit(d => {
    const base = d.pages.find(p => p.id === likeId)!;
    const n = masterPages(d).length + 1;
    const m = addMaster(d, base.kind === "master" ? contentPages(d)[0] ?? base : base, n > 1 ? `Modèle ${n}` : "Modèle standard");
    setMasterOp(d, contentPages(d).filter(p => !p.master).map(p => p.id), m.id);
    id = m.id;
  });
  requestAnimationFrame(() => workspace.scrollToPage(id));
  flash("Page modèle créée en fin de document.");
}

export function copyRef(): void {
  const o = sel.selectedObjects()[0];
  if (!o || o.type !== "caption") return;
  const ref = `{{ref:${captionProps(o).label}}}`;
  void navigator.clipboard?.writeText(ref).catch(() => {});
  flash(`${ref} copié.`);
}
