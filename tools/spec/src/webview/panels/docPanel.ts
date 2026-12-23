import { brokenRefItems } from "../features/warnings.ts";
import type { SpecDocument, SpecObject } from "../../core/model/types.ts";
import { CAPTION_LABEL, MASTER_LABEL, TOC_LABEL, captionProps, tocProps, type CaptionKind, type MasterKind, type TocKind } from "../../core/docs/docfields.ts";
import type { MenuItem } from "../dialogs/menu.ts";
import { icon } from "../app/icons.ts";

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
  /** Absent dans VS Code. */
  pdf?(): void;
  /** Absent quand Fabric ne sait pas recevoir de photos. */
  phone?(): void;
  flowText(): void;
  tableInText(): void;
  anchor(): void;
  detach(): void;
  /** Un texte est sélectionné ou en cours d'édition ; la sélection peut être ancrée au texte, ou détachée. */
  inText: boolean;
  canAnchor: boolean;
  canDetach: boolean;
}

/**
 * Menu « Insérer » : les objets d'abord (les plus courants en tête), puis ce qui vit dans le texte, puis les éléments
 * numérotés et les champs, en sous-menus. La recherche, elle, trouve directement chaque entrée des sous-menus.
 */
export function insertMenuItems(c: DocMenuContext): (MenuItem | "-")[] {
  /** Outil de création : un second choix le désactive. */
  const tool = (id: string, label: string, ic: string, keywords: string, hint = ""): MenuItem => ({
    label, icon: icon(ic), hint, keywords, checked: c.tool === id,
    run: () => c.setTool(c.tool === id ? "select" : id, `${label} : clic sur la page`)
  });
  const captions = (Object.keys(CAPTION_LABEL) as CaptionKind[]).map(k => tool(`caption:${k}`, k === "equation" ? "Légende d'équation" : `Légende de ${CAPTION_LABEL[k].toLowerCase()}`, "caption", "numero titre"));
  const tocs = (Object.keys(TOC_LABEL) as TocKind[]).map(k => tool(`toc:${k}`, TOC_LABEL[k], "toc", "sommaire table liste plan"));
  const fields = [...FIELDS, ...Object.keys(c.doc?.meta.fields ?? {}).map((k): [string, string] => [k, `« ${k} »`])]
    .map(([k, l]): MenuItem => ({ label: l, icon: icon("field"), hint: `{{${k}}}`, keywords: "champ", run: () => c.insertField(k) }));
  const group = (label: string, ic: string, items: MenuItem[]): MenuItem => ({ label, icon: icon(ic), items, run: () => {} });
  return [
    { label: "Tableau…", icon: icon("table"), hint: "G", keywords: "lignes colonnes grille", checked: c.tool.startsWith("table:"), run: () => c.tables() },
    { label: "Image…", icon: icon("image"), keywords: "photo figure png jpeg jpg svg", run: () => c.image() },
    ...(c.pdf ? [{ label: "Pages d'un PDF…", icon: icon("image"), keywords: "td sujet importer reprendre modifier", run: () => c.pdf!() }] : []),
    ...(c.phone ? [{ label: "Photo du téléphone", icon: icon("image"), keywords: "iphone image qr", run: () => c.phone!() }] : []),
    tool("math", "Formule", "math", "equation maths tex latex", "M"),
    tool("code", "Bloc de code", "code", "verilog vhdl python programme source", "K"),
    tool("plot", "Graphique", "plot", "courbe courbes fonction axes plot"),
    tool("timing", "Chronogramme", "timing", "signaux horloge cycles wavedrom", "W"),
    tool("bitfield", "Champs de bits", "bitfield", "registre instruction barre", "F"),
    tool("asmpipe", "Pipeline assembleur", "pipeline", "mips mips32 schema etages"),
    tool("filetree", "Arborescence de fichiers", "tree", "dossier arbre"),
    "-",
    { label: "Texte de cours", icon: icon("flow"), hint: "suite sur les pages", keywords: "zone paragraphe flux", run: () => c.flowText() },
    { label: "Tableau dans le texte", icon: icon("tableText"), hint: c.inText ? "" : "choisir un texte", keywords: "ancre flux", disabled: !c.inText, run: () => c.tableInText() },
    { label: "Ancrer dans le texte", icon: icon("anchor"), hint: c.canAnchor ? "" : "choisir un objet", keywords: "ancre selection flux", disabled: !c.canAnchor, run: () => c.anchor() },
    ...(c.canDetach ? [{ label: "Détacher du texte", icon: icon("detach"), keywords: "ancre selection", run: () => c.detach() }] : []),
    "-",
    group("Légende", "caption", captions),
    group("Sommaire et listes", "toc", tocs),
    group("Champ", "field", fields),
    ...[...captions, ...tocs, ...fields].map(x => ({ ...x, searchOnly: true }))
  ];
}

export interface DocumentMenuContext {
  doc: SpecDocument | null;
  editable: boolean;
  pageSetup(): void;
  fonts(): void;
  grid(): void;
  newMaster(kind: MasterKind): void;
  cover(): void;
  viewJson(): void;
  find(): void;
  replace(): void;
  check(): void;
  /** Absent dans VS Code. */
  present?(): void;
  /** Absent : aucun schéma à ranger sur la page. */
  arrange?(): void;
  pasteMarkdown(): void;
  revision(): void;
}

/** Modèles d'en-tête et de pied de page. */
export const masterMenuItem = (disabled: boolean, run: (kind: MasterKind) => void): MenuItem => ({
  label: "En-tête et pied de page", disabled, run: () => {}, items: (Object.keys(MASTER_LABEL) as MasterKind[]).map(k => ({ label: MASTER_LABEL[k], disabled, run: () => run(k) }))
});

/** Menu « Document » : réglages du document entier (mise en page, polices, grille, pages modèles, source JSON). */
export function documentMenuItems(c: DocumentMenuContext): (MenuItem | "-")[] {
  const broken = brokenRefItems();
  const f = c.doc?.meta.fonts;
  return [
    { label: "Polices du document…", hint: `${f?.sans ?? "Google Sans"} · ${f?.mono ?? "IBM Plex Mono"}`, disabled: !c.editable, run: () => c.fonts() },
    { label: "Mise en page de la page…", disabled: !c.editable, run: () => c.pageSetup() },
    { label: "Grille et magnétisme…", run: () => c.grid() },
    { label: "Page de garde…", disabled: !c.editable, run: () => c.cover() },
    masterMenuItem(!c.editable, kind => c.newMaster(kind)),
    "-",
    { label: "Rechercher dans le document…", hint: "Ctrl+F", run: () => c.find() },
    { label: "Remplacer…", hint: "Ctrl+H", disabled: !c.editable, run: () => c.replace() },
    { label: "Vérifier le document", hint: "renvois, fils, objets hors page", run: () => c.check() },
    { label: "Ranger le schéma de la page", disabled: !c.arrange, run: () => c.arrange?.() },
    ...(c.present ? [{ label: "Présenter en plein écran", hint: "F5", run: () => c.present?.() }] : []),
    "-",
    { label: "Fiche de révision (À retenir, définitions…)", disabled: !c.editable, run: () => c.revision() },
    { label: "Coller du Markdown comme texte", disabled: !c.editable, run: () => c.pasteMarkdown() },
    "-",
    { label: "Ouvrir le fichier JSON", hint: "éditeur texte", run: () => c.viewJson() },
    ...(broken.length ? ["-" as const, ...broken] : [])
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
