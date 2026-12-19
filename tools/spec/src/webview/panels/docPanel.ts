import type { SpecDocument, SpecObject } from "../../core/model/types.ts";
import { CAPTION_LABEL, TOC_LABEL, brokenRefs, captionProps, tocProps, type CaptionKind, type TocKind } from "../../core/docs/docfields.ts";
import type { MenuItem } from "../dialogs/menu.ts";

/**
 * Fonctions de document dans l'interface (jalon J11) : menu « Document » (légendes, sommaire et listes, champs, pages
 * modèles) et sections « Légende » / « Sommaire » du panneau Propriétés.
 */

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

export const FIELDS: [string, string][] = [
  ["page", "Numéro de page"], ["pages", "Nombre de pages"], ["title", "Titre du document"], ["date", "Date"], ["section", "Section (titre de niveau 1)"], ["author", "Auteur"]
];

export interface DocMenuContext {
  doc: SpecDocument | null;
  tool: string;
  editing: boolean;
  setTool(tool: string, hint: string): void;
  insertField(field: string): void;
  tables(): void;
  image(): void;
  timing(): void;
  flowText(): void;
  tableInText(): void;
  anchor(): void;
  detach(): void;
}

/** Menu « Insérer » : objets moins courants que texte, formes, blocs et fils (tableau, code, formule, légendes…). */
export function insertMenuItems(c: DocMenuContext): (MenuItem | "-")[] {
  const caption = (k: CaptionKind): MenuItem => ({
    label: `Légende de ${CAPTION_LABEL[k].toLowerCase()}`, hint: k === "figure" ? "Figure n" : k === "table" ? "Tableau n" : "Équation n", checked: c.tool === `caption:${k}`,
    run: () => c.setTool(`caption:${k}`, "Légende : clic sur la page")
  });
  const toc = (k: TocKind): MenuItem => ({
    label: TOC_LABEL[k], checked: c.tool === `toc:${k}`,
    run: () => c.setTool(`toc:${k}`, `${TOC_LABEL[k]} : clic sur la page`)
  });
  return [
    { label: "Texte de cours", hint: "suite sur les pages", run: () => c.flowText() },
    { label: "Tableau dans le texte", hint: "ancré au flux", run: () => c.tableInText() },
    { label: "Ancrer la sélection dans le texte", hint: "image, code, formule…", run: () => c.anchor() },
    { label: "Détacher du texte", run: () => c.detach() },
    "-",
    { label: "Tableau…", hint: "G", checked: c.tool.startsWith("table:"), run: () => c.tables() },
    { label: "Image…", hint: "PNG, JPEG, SVG", run: () => c.image() },
    { label: "Chronogramme", hint: "W", checked: c.tool === "timing", run: () => c.timing() },
    { label: "Pipeline assembleur", hint: "MIPS32", checked: c.tool === "asmpipe", run: () => c.setTool(c.tool === "asmpipe" ? "select" : "asmpipe", "Pipeline assembleur : clic sur la page") },
    { label: "Arborescence de fichiers", checked: c.tool === "filetree", run: () => c.setTool(c.tool === "filetree" ? "select" : "filetree", "Arborescence : clic sur la page") },
    { label: "Champs de bits", hint: "F", checked: c.tool === "bitfield", run: () => c.setTool(c.tool === "bitfield" ? "select" : "bitfield", "Champs de bits : clic sur la page") },
    { label: "Bloc de code", hint: "K", checked: c.tool === "code", run: () => c.setTool(c.tool === "code" ? "select" : "code", "Code : clic sur la page") },
    { label: "Graphique (courbes)", checked: c.tool === "plot", run: () => c.setTool(c.tool === "plot" ? "select" : "plot", "Graphique : clic sur la page") },
    { label: "Formule TeX", hint: "M", checked: c.tool === "math", run: () => c.setTool(c.tool === "math" ? "select" : "math", "Formule : clic sur la page") },
    "-",
    caption("figure"), caption("table"), caption("equation"), "-",
    toc("headings"), toc("figures"), toc("tables"), "-",
    { label: "Champ", run: () => {}, items: [...FIELDS, ...Object.keys(c.doc?.meta.fields ?? {}).map((k): [string, string] => [k, `« ${k} »`])].map(([k, l]): MenuItem => ({ label: l, hint: `{{${k}}}`, run: () => c.insertField(k) })) }
  ];
}

export interface DocumentMenuContext {
  doc: SpecDocument | null;
  editable: boolean;
  pageSetup(): void;
  fonts(): void;
  grid(): void;
  newMaster(): void;
  cover(): void;
  viewJson(): void;
  find(): void;
  copyMarkdown(): void;
  pasteMarkdown(): void;
  revision(): void;
  notebook(): void;
}

/** Menu « Document » : réglages du document entier (mise en page, polices, grille, pages modèles, source JSON). */
export function documentMenuItems(c: DocumentMenuContext): (MenuItem | "-")[] {
  const broken = c.doc ? brokenRefs(c.doc) : [];
  const f = c.doc?.meta.fonts;
  return [
    { label: "Polices du document…", hint: `${f?.sans ?? "IBM Plex Sans"} · ${f?.mono ?? "IBM Plex Mono"}`, disabled: !c.editable, run: () => c.fonts() },
    { label: "Mise en page de la page…", disabled: !c.editable, run: () => c.pageSetup() },
    { label: "Grille et magnétisme…", run: () => c.grid() },
    { label: "Page de garde…", disabled: !c.editable, run: () => c.cover() },
    { label: "Nouvelle page modèle (en-tête, pied numéroté)", disabled: !c.editable, run: () => c.newMaster() },
    "-",
    { label: "Rechercher dans le document…", hint: "Ctrl+F", run: () => c.find() },
    { label: "Fiche de révision (À retenir, définitions…)", disabled: !c.editable, run: () => c.revision() },
    { label: "Copier le document en Markdown", run: () => c.copyMarkdown() },
    { label: "Exporter le cahier du dossier (PDF)", hint: "Fabric", run: () => c.notebook() },
    { label: "Coller du Markdown comme texte", disabled: !c.editable, run: () => c.pasteMarkdown() },
    "-",
    { label: "Ouvrir le fichier JSON", hint: "éditeur texte", run: () => c.viewJson() },
    ...(broken.length ? ["-" as const, { label: `⚠ Renvoi${broken.length > 1 ? "s" : ""} cassé${broken.length > 1 ? "s" : ""} : ${broken.join(", ")}`, disabled: true, run: () => {} }] : [])
  ];
}

/* ---------- Panneau ---------- */

export function captionSection(o: SpecObject | null, dis: string): string {
  if (!o || o.type !== "caption") return "";
  const c = captionProps(o);
  return `<section><h5>Légende <span>${CAPTION_LABEL[c.kind]} ${c.number ?? "?"}</span></h5>
    <label class="pp-text"><span>Texte</span><input data-cap="text" value="${esc(c.text)}"${dis}></label>
    <div class="pp-grid2">
      <label><span>Genre</span><select data-cap="kind"${dis}>${(["figure", "table", "equation"] as CaptionKind[]).map(k => `<option value="${k}"${k === c.kind ? " selected" : ""}>${CAPTION_LABEL[k]}</option>`).join("")}</select></label>
      <label><span>Étiquette</span><input data-cap="label" value="${esc(c.label)}" spellcheck="false"${dis}></label>
    </div>
    <button data-capref class="pp-add" title="Copie {{ref:${esc(c.label)}}} : à coller dans un texte, il affichera « ${CAPTION_LABEL[c.kind]} ${c.number ?? "?"} » et suivra la numérotation">Copier le renvoi <kbd>{{ref:${esc(c.label)}}}</kbd></button>
  </section>`;
}

export function tocSection(o: SpecObject | null, dis: string): string {
  if (!o || o.type !== "toc") return "";
  const t = tocProps(o);
  return `<section><h5>Sommaire <span>${t.entries?.length ?? 0} entrée${(t.entries?.length ?? 0) > 1 ? "s" : ""}</span></h5>
    <label class="pp-line"><span>Contenu</span><select data-toc="kind"${dis}>${(["headings", "figures", "tables"] as TocKind[]).map(k => `<option value="${k}"${k === t.kind ? " selected" : ""}>${TOC_LABEL[k]}</option>`).join("")}</select></label>
    ${t.kind === "headings" ? `<label class="pp-line"><span>Titres</span><select data-toc="depth"${dis}>${[[1, "niveau 1"], [2, "niveaux 1 et 2"], [3, "niveaux 1 à 3"]].map(([v, l]) => `<option value="${v}"${v === (t.depth ?? 2) ? " selected" : ""}>${l}</option>`).join("")}</select></label>
    <label class="pp-chk2"><input type="checkbox" data-toc="numbered"${t.numbered ? " checked" : ""}${dis}> Numéroter les titres (1, 1.1, 1.1.1)</label>` : ""}
    <p class="pp-desc">Mis à jour automatiquement, à partir des titres (Titre 1, 2, 3) des zones de texte.</p>
  </section>`;
}
