import { addCover, addPictureCovers, COVER_MODELS, coverArt, coverPreview, PALETTES, type CoverInfo } from "../../core/cover/cover.ts";
import { edit, flash, fonts, sync, workspace } from "../app/context.ts";
import { saveAssetText } from "./images.ts";
import { titleOutline } from "../services/fontLoader.ts";

/* Illustrations de `data/couvertures/`, inscrites dans le paquet par la construction. */
declare const __COVER_IMAGES__: { name: string; data: string }[] | undefined;
if (typeof __COVER_IMAGES__ !== "undefined") addPictureCovers(__COVER_IMAGES__);

/** Page de garde : choix sur aperçus, puis insertion en tête du document (peinture et textes modifiables). */
export function openCoverPicker(): void {
  const doc = sync.doc;
  if (!doc || !sync.editable) return;
  const fallback = { title: "Titre du document", subtitle: "Sous-titre ou sujet du projet", author: "Auteur" };
  const info: CoverInfo = {
    title: doc.meta.title || fallback.title,
    subtitle: fallback.subtitle,
    author: doc.meta.author || fallback.author,
    date: new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }),
    kind: "Rapport de projet",
    seed: 12,
    outline: titleOutline()
  };
  const dlg = document.createElement("dialog");
  dlg.className = "covers";
  const swatch = (id: string, label: string, colors: string[]) =>
    `<button data-palette="${id}" aria-pressed="${!id}" title="${label}">${colors.map(c => `<i style="background:${c}"></i>`).join("")}<span>${label}</span></button>`;
  dlg.innerHTML = `<header><b>Page de garde</b><button data-reroll>Autre tirage</button><button data-close>Fermer</button></header>
    <div class="fields"><label>Titre <input type="text" data-field="title" autofocus></label><label>Sous-titre <input type="text" data-field="subtitle"></label><label>Auteur <input type="text" data-field="author"></label></div>
    <div class="fields"><label>Type <input type="text" data-field="kind"></label><label>Encadrant <input type="text" data-field="supervisor" placeholder="facultatif"></label><label>Version <input type="text" data-field="version" placeholder="facultatif"></label></div>
    <div class="palettes" role="group" aria-label="Palette">${swatch("", "Du modèle", [])}${PALETTES.map(p => swatch(p.id, p.label, [p.light, p.base, p.deep])).join("")}</div>
    <div class="grid"></div>`;
  const grid = dlg.querySelector<HTMLElement>(".grid")!;
  const paint = () => {
    grid.innerHTML = COVER_MODELS.map(m => `<button data-cover="${m.id}">${coverPreview(m.id, info)}<span>${m.label}</span></button>`).join("");
  };
  let pending: ReturnType<typeof setTimeout> | undefined;
  for (const input of dlg.querySelectorAll<HTMLInputElement>("input[data-field]")) {
    const key = input.dataset.field as "title" | "subtitle" | "author" | "kind" | "supervisor" | "version";
    input.value = info[key] ?? "";
    /* Les aperçus sont repeints après une courte pause dans la frappe. */
    input.oninput = () => {
      /* Titre et auteur ne restent jamais vides ; les autres mentions, si. */
      const typed = input.value.trim();
      if (key === "title" || key === "author") info[key] = typed || fallback[key]; else info[key] = typed;
      clearTimeout(pending);
      pending = setTimeout(paint, 200);
    };
  }
  paint();
  dlg.addEventListener("keydown", e => e.stopPropagation());
  dlg.addEventListener("close", () => dlg.remove());
  dlg.addEventListener("click", e => {
    const t = e.target as Element;
    if (t === dlg || t.closest("[data-close]")) { dlg.close(); return; }
    if (t.closest("[data-reroll]")) { info.seed += 31; paint(); return; }
    const palette = t.closest<HTMLElement>("[data-palette]");
    if (palette) {
      info.palette = palette.dataset.palette || undefined;
      for (const b of dlg.querySelectorAll("[data-palette]")) b.setAttribute("aria-pressed", String(b === palette));
      paint();
      return;
    }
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
