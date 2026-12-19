import { SHAPE_PRESETS, presetById } from "../canvas/shapeTools.ts";
import { contentPages } from "../../core/docs/docfields.ts";
import { newerVersions } from "../../core/library/library.ts";
import { getLibraries } from "../panels/components.ts";
import { sourceOf } from "../../core/verilog/import.ts";
import { formatLabel } from "../canvas/workspace.ts";
import { closePopover } from "../dialogs/pageSetup.ts";
import { $, currentPage, fileName, fonts, objects, panel, props, sel, sync, workspace } from "./context.ts";
import { checkFonts } from "../features/docFonts.ts";
import { checkAssets } from "../features/images.ts";
import { closeEditor } from "../features/text.ts";
import { checkSources, staleBlocks } from "../features/verilog.ts";
import { zoom } from "../features/zoom.ts";

/** Bandeaux et barre d'outils : rendu global, chrome de la page courante, boutons d'outils, bandeau de mise à jour, panneau de droite. */

/** Dernière forme choisie : affichée sur le bouton des formes. */
let lastShape = SHAPE_PRESETS[0]!;


/* ---------- Rendu ---------- */

export function render(): void {
  const st = sync.state;
  $("#doc").textContent = fileName;
  const lock = $("#lock");
  document.body.classList.toggle("locked", st.kind === "locked");
  const ready = sync.editable && !!fonts;
  for (const a of ["toolText", "insertMenu", "toolState", "toolConnector", "blocks", "shapes", "exportPdf", "pageSetup", "grid", "documentMenu"]) $<HTMLButtonElement>(`[data-a="${a}"]`).disabled = !ready;
  $<HTMLButtonElement>('[data-a="undo"]').disabled = !sync.canUndo;
  $<HTMLButtonElement>('[data-a="redo"]').disabled = !sync.canRedo;

  if (st.kind === "locked") {
    closeEditor(false);
    closePopover();
    sel.clear();
    objects.clear();
    workspace.render();
    panel.render();
    props.render();
    lock.hidden = false;
    const title = { "invalid-json": "JSON invalide", invalid: "Document non conforme au format SPEC", newer: "Version de document plus récente" }[st.reason];
    lock.innerHTML = `<h2>⚠ ${title}</h2><p>L'édition est verrouillée : SPEC n'écrira rien dans ce fichier tant qu'il n'est pas corrigé.</p><pre></pre><div class="lock-repair" hidden><p></p><pre></pre></div><button data-a="repair" hidden>Réparer</button> <button data-a="viewJson">Ouvrir en texte</button>`;
    lock.querySelector("pre")!.textContent = st.detail;
    const fix = sync.proposedRepair();
    if (fix) {
      const box = lock.querySelector<HTMLElement>(".lock-repair")!;
      box.hidden = false;
      lock.querySelector<HTMLElement>('[data-a="repair"]')!.hidden = false;
      box.querySelector("p")!.textContent = "« Réparer » réécrit le fichier avec les changements suivants :";
      box.querySelector("pre")!.textContent = fix.notes.join("\n");
    }
    $("#st-sync").textContent = "Verrouillé";
    return;
  }
  lock.hidden = true;
  renderUpdateBanner();
  const doc = sync.doc;
  if (!doc || !fonts) {
    $("#st-sync").textContent = fonts ? "" : "Chargement des polices…";
    return;
  }
  checkFonts(doc);
  checkSources(doc);
  checkAssets(doc);
  sel.prune();
  workspace.render();
  panel.render();
  props.render();
  updatePageChrome();
  renderSyncLabel();
  $("#zl").textContent = `${Math.round(zoom * 100)} %`;
}

/** État sur le disque annoncé par l'hôte ; null : il ne l'annonce pas (VS Code). */
let fileState: "saved" | "modified" | "failed" | null = null;

export function setFileState(state: NonNullable<typeof fileState>): void {
  fileState = state;
  renderSyncLabel();
}

function renderSyncLabel(): void {
  const st = sync.state, doc = sync.doc;
  if (st.kind !== "ready" || !doc) return; // « Verrouillé » ou chargement : texte posé par render()
  $("#st-sync").textContent = fileState === "failed" ? "Échec de l'enregistrement"
    : st.migratedFrom !== null ? `Migré depuis la v${st.migratedFrom} (enregistré en v${doc.version} à la prochaine modification)`
    : sync.dirty ? "Modification en cours…"
    : fileState === "modified" ? "Non enregistré" : fileState === "saved" ? "Enregistré" : "Synchronisé";
}

/** Éléments qui dépendent de la page courante : format affiché, numéro de page, grille. */
export function updatePageChrome(): void {
  const doc = sync.doc, cur = currentPage();
  if (!doc || !cur) return;
  $("#pagefmt").textContent = `${formatLabel(cur)} ▾`;
  // Numérotation du document : pages modèles exclues (elles ne sont ni comptées ni exportées).
  const content = contentPages(doc), num = $<HTMLInputElement>("#pgnum");
  if (document.activeElement !== num) num.value = cur.kind === "master" ? "" : String(content.indexOf(cur) + 1);
  num.placeholder = cur.kind === "master" ? "modèle" : "";
  num.max = String(content.length);
  $("#pgcount").textContent = String(content.length);
  const g = doc.settings.grid;
  $("#gridbtn").textContent = `Grille${g.visible ? ` ${String(g.size).replace(".", ",")} mm` : " masquée"}${g.snap ? " · aimant" : ""} ▾`;
}

export function updateToolButtons(): void {
  $("#tool-select").setAttribute("aria-pressed", String(sel.tool === "select"));
  $("#tool-text").setAttribute("aria-pressed", String(sel.tool === "text"));
  $("#tool-connector").setAttribute("aria-pressed", String(sel.tool === "connector"));
  $("#tool-state").setAttribute("aria-pressed", String(sel.tool === "state"));
  document.body.classList.toggle("show-ports", sel.tool === "connector");
  $("#tool-insert").setAttribute("aria-pressed", String(/^(table:|caption:|toc:)/.test(sel.tool) || ["code", "math", "plot", "timing", "bitfield", "asmpipe", "filetree"].includes(sel.tool)));
  const shape = sel.tool.startsWith("shape:") ? presetById(sel.tool.slice(6)) : undefined;
  if (shape) lastShape = shape;
  const b = $("#tool-shape");
  b.setAttribute("aria-pressed", String(!!shape));
  b.querySelector("i")!.innerHTML = lastShape.icon;
  $("#tool-block").setAttribute("aria-pressed", String(sel.tool.startsWith("block:")));
}

export function renderUpdateBanner(): void {
  const el = $("#upd"), doc = sync.doc;
  const list = doc && sync.editable ? newerVersions(doc, getLibraries()) : [];
  const stale = doc && sync.editable ? staleBlocks(doc) : [];
  el.hidden = !list.length && !stale.length;
  if (list.length) {
    el.innerHTML = `<span>⟳ ${list.length === 1 ? `« ${list[0]!.def.name} » a` : `${list.length} composants ont`} une version plus récente dans la bibliothèque.</span><button data-a="updateAll" class="p">Mettre à jour</button>`;
    return;
  }
  if (stale.length) {
    const one = stale[0]!, src = sourceOf(one)!;
    el.innerHTML = `<span>⟳ ${stale.length === 1 ? `Le bloc « ${String(one.props.title)} » ne correspond plus à <code>${src.file}</code>` : `${stale.length} blocs ne correspondent plus à leur source Verilog`} : ports ajoutés, retirés ou élargis.</span><button data-a="verilogShow">Voir</button><button data-a="verilogSyncAll" class="p">Mettre à jour</button>`;
  }
}

/* ---------- Panneau de droite ---------- */

/** Affiche ou masque le panneau Document / Propriétés (choix gardé d'une ouverture à l'autre). */
export function showProps(show: boolean): void {
  document.body.classList.toggle("noprops", !show);
  $("#propsbtn").setAttribute("aria-pressed", String(show));
  try { localStorage.setItem("spec.props", show ? "1" : "0"); } catch { /* stockage indisponible */ }
  requestAnimationFrame(() => workspace.refresh());
}
