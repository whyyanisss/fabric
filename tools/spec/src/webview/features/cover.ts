import { addCover, COVER_MODELS, coverArt, coverPreview, type CoverInfo } from "../../core/cover/cover.ts";
import { edit, flash, fonts, sync, workspace } from "../app/context.ts";
import { saveAssetText } from "./images.ts";

/** Page de garde : choix sur aperçus, puis insertion en tête du document (peinture et textes modifiables). */
export function openCoverPicker(): void {
  const doc = sync.doc;
  if (!doc || !sync.editable) return;
  const info: CoverInfo = {
    title: doc.meta.title || "Titre du document",
    author: doc.meta.author || "Auteur",
    date: new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }),
    seed: 12
  };
  const dlg = document.createElement("dialog");
  dlg.className = "covers";
  dlg.innerHTML = `<header><b>Page de garde</b><button data-reroll>Autre tirage</button><button data-close>Fermer</button></header><div class="grid"></div>`;
  const grid = dlg.querySelector<HTMLElement>(".grid")!;
  const paint = () => {
    grid.innerHTML = COVER_MODELS.map(m => `<button data-cover="${m.id}">${coverPreview(m.id, info)}<span>${m.label}</span></button>`).join("");
  };
  paint();
  dlg.addEventListener("keydown", e => e.stopPropagation());
  dlg.addEventListener("close", () => dlg.remove());
  dlg.addEventListener("click", e => {
    const t = e.target as Element;
    if (t === dlg || t.closest("[data-close]")) { dlg.close(); return; }
    if (t.closest("[data-reroll]")) { info.seed += 31; paint(); return; }
    const id = t.closest<HTMLElement>("[data-cover]")?.dataset.cover;
    if (!id) return;
    dlg.close();
    void insert(id, info);
  });
  document.body.append(dlg);
  dlg.showModal();
}

async function insert(id: string, info: CoverInfo): Promise<void> {
  const asset = await saveAssetText("image/svg+xml", coverArt(id, info));
  if (!fonts || !sync.doc) return;
  let page = "";
  edit(d => { page = addCover(d, id, info, asset, fonts!); }, true);
  if (page) { requestAnimationFrame(() => workspace.scrollToPage(page)); flash("Page de garde ajoutée en tête du document."); }
}
