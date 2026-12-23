import type { Id, SpecDocument } from "../../core/model/types.ts";
import { contentPages } from "../../core/docs/docfields.ts";
import { findInDocument, replaceInDocument, type FindOptions, type Match } from "../../core/docs/findText.ts";
import { fitBlock } from "../../core/blocks/blocks.ts";
import { fitState } from "../../core/fsm/fsm.ts";
import { layoutTextObject } from "../../core/scene/scene.ts";
import { edit, flash, fonts, props, sel, sync, workspace, ws } from "../app/context.ts";
import { rendered } from "../app/hooks.ts";
import { icon } from "../app/icons.ts";
import { dock, escapeHtml as esc, openDock } from "./dock.ts";

/**
 * Rechercher (Ctrl+F) et remplacer (Ctrl+H) dans tout le document. Entrée et Maj+Entrée passent d'une occurrence à
 * l'autre ; l'occurrence courante est surlignée sur la page. Tout remplacer est une seule étape d'annulation.
 */

const MAX = 500;
let query = "", by = "", withReplace = false;
const opts: Required<FindOptions> = { matchCase: false, word: false };
let hits: Match[] = [], at = -1;
let mark: HTMLElement | null = null;

const field = (name: string) => dock("find")!.querySelector<HTMLInputElement>(`[data-f="${name}"]`)!;

export function openFind(replace = false): void {
  if (!sync.doc) return;
  // Un mot sélectionné quelque part (éditeur, champ) amorce la recherche.
  const picked = getSelection()?.toString().trim() ?? "";
  if (picked && !picked.includes("\n") && picked.length < 80) query = picked;
  if (replace) withReplace = true;
  if (!dock("find")) build();
  layout();
  field("q").value = query;
  field("q").focus();
  field("q").select();
  search(true);
}

function build(): void {
  const el = openDock("find", "Rechercher et remplacer", `
    <div class="dk-row"><button data-x="more" class="icon" title="Remplacer (Ctrl+H)" aria-label="Afficher le remplacement">${icon("chevron", 12)}</button>
      <input data-f="q" type="search" placeholder="Rechercher" spellcheck="false" aria-label="Rechercher">
      <button data-x="matchCase" class="icon" title="Respecter la casse et les accents" aria-label="Respecter la casse et les accents">Aa</button>
      <button data-x="word" class="icon" title="Mots entiers" aria-label="Mots entiers"><u>ab</u></button>
      <button data-x="prev" class="icon" title="Précédent (Maj+Entrée)" aria-label="Précédent">${icon("prev", 13)}</button>
      <button data-x="next" class="icon" title="Suivant (Entrée)" aria-label="Suivant">${icon("next", 13)}</button>
      <button data-close class="icon" title="Fermer (Échap)" aria-label="Fermer">✕</button></div>
    <div class="dk-row dk-replace"><input data-f="by" type="text" placeholder="Remplacer par" spellcheck="false" aria-label="Remplacer par">
      <button data-x="one">Remplacer</button><button data-x="all">Tout</button></div>
    <p class="dk-note" role="status"></p><div class="dk-list" role="listbox" aria-label="Résultats"></div>`, clearMark);
  field("by").value = by;
  el.addEventListener("input", e => {
    const f = e.target as HTMLInputElement;
    if (f.dataset.f === "by") { by = f.value; return; }
    query = f.value;
    search(true);
  });
  el.addEventListener("keydown", e => {
    const f = (e.target as HTMLElement).dataset.f;
    if (e.key === "Enter" && f === "q") { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
    else if (e.key === "Enter" && f === "by") { e.preventDefault(); replaceOne(); }
    else if (e.key === "F3") { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
  });
  el.addEventListener("click", e => {
    const row = (e.target as Element).closest<HTMLElement>("[data-i]");
    if (row) { go(Number(row.dataset.i)); return; }
    const x = (e.target as Element).closest<HTMLElement>("[data-x]")?.dataset.x;
    if (x === "more") { withReplace = !withReplace; layout(); }
    else if (x === "matchCase" || x === "word") { opts[x] = !opts[x]; layout(); search(true); }
    else if (x === "prev") step(-1);
    else if (x === "next") step(1);
    else if (x === "one") replaceOne();
    else if (x === "all") replaceAll();
  });
}

function layout(): void {
  const el = dock("find")!;
  el.classList.toggle("replacing", withReplace && sync.editable);
  for (const k of ["matchCase", "word"] as const) el.querySelector(`[data-x="${k}"]`)!.setAttribute("aria-pressed", String(opts[k]));
  el.querySelector('[data-x="more"]')!.setAttribute("aria-expanded", String(withReplace));
}

/** Recalcule les occurrences ; `fresh` : nouvelle recherche, sinon le document a changé et la place est gardée. */
function search(fresh: boolean): void {
  const el = dock("find"), doc = sync.doc;
  if (!el || !doc) return;
  hits = findInDocument(doc, query, opts, MAX);
  at = fresh ? -1 : Math.min(at, hits.length - 1);
  const objs = new Set(hits.map(h => h.obj)).size;
  el.querySelector(".dk-note")!.textContent = !query.trim() ? "" : !hits.length ? "Aucun résultat" : `${hits.length}${hits.length >= MAX ? "+" : ""} résultat${hits.length > 1 ? "s" : ""} dans ${objs} objet${objs > 1 ? "s" : ""}`;
  el.querySelector(".dk-list")!.innerHTML = hits.map((h, i) => `<button role="option" data-i="${i}" aria-selected="${i === at}"${h.replaceable ? "" : ` title="Verrouillé ou formule : pas remplacé"`}>`
    + `<span>${esc(h.before)}<mark>${esc(h.hit)}</mark>${esc(h.after)}</span><i>${h.where ? `${h.where} · ` : ""}p. ${h.page + 1}</i></button>`).join("");
  for (const x of ["prev", "next", "one", "all"]) el.querySelector<HTMLButtonElement>(`[data-x="${x}"]`)!.disabled = !hits.length;
  if (at < 0) clearMark();
}

export function step(dir: 1 | -1): void {
  if (!dock("find")) { openFind(); return; }
  if (hits.length) go((at + dir + (at < 0 && dir < 0 ? 1 : 0) + hits.length) % hits.length);
}

function go(i: number): void {
  const h = hits[i], doc = sync.doc, el = dock("find");
  if (!h || !doc || !el) return;
  at = i;
  for (const b of el.querySelectorAll<HTMLElement>("[data-i]")) b.setAttribute("aria-selected", String(Number(b.dataset.i) === i));
  el.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  el.querySelector(".dk-note")!.textContent = `${i + 1} sur ${hits.length}${hits.length >= MAX ? "+" : ""}`;
  const page = contentPages(doc)[h.page];
  sel.select([h.obj]);
  if (h.cell) { sel.cell = { id: h.obj, r1: h.cell.r, c1: h.cell.c, r2: h.cell.r, c2: h.cell.c }; sel.draw(); props.render(); }
  if (page) workspace.scrollToPage(page.id, false);
  // La page visée n'est dessinée qu'une fois visible.
  requestAnimationFrame(() => requestAnimationFrame(() => { if (hits[at] === h) showMark(h, page?.id); }));
}

const fold = (s: string) => (opts.matchCase ? s : s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase());

/** Surligne l'occurrence dans le dessin : le n-ième texte de l'objet qui la contient. */
function showMark(h: Match, pageId?: string): void {
  clearMark();
  const root = document.querySelector(`.pagewrap[data-page="${pageId}"] g.obj[data-id="${h.obj}"]`) ?? document.querySelector(`g.obj[data-id="${h.obj}"]`) ?? document.querySelector(`.pagewrap[data-page="${pageId}"] svg.page`);
  if (!root) return;
  const want = fold(h.hit), rank = hits.filter(x => x.obj === h.obj && x.page === h.page).indexOf(h), found: Range[] = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const t = fold(n.textContent ?? "");
    if (t.length !== n.textContent!.length) continue;
    for (let i = t.indexOf(want); i >= 0; i = t.indexOf(want, i + want.length)) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + want.length); found.push(r); }
  }
  const r = (found[Math.min(rank, found.length - 1)] ?? root).getBoundingClientRect(), box = ws.getBoundingClientRect();
  if (!r.width) return;
  // Hors de vue : amenée au tiers de la hauteur.
  if (r.top < box.top + 60 || r.bottom > box.bottom - 40) ws.scrollTop += r.top - box.top - box.height / 3;
  if (r.left < box.left + 10 || r.right > box.right - 10) ws.scrollLeft += r.left - box.left - box.width / 3;
  if (!found.length) return;
  const now = found[Math.min(rank, found.length - 1)]!.getBoundingClientRect();
  mark = document.createElement("div");
  mark.className = "find-mark";
  Object.assign(mark.style, { left: `${now.left - box.left + ws.scrollLeft - 2}px`, top: `${now.top - box.top + ws.scrollTop - 1}px`, width: `${now.width + 4}px`, height: `${now.height + 2}px` });
  ws.append(mark);
}
export function clearMark(): void { mark?.remove(); mark = null; }

/** Objets dont la taille suit le texte (les tableaux, le code… sont réajustés après chaque modification). */
function refit(d: SpecDocument, ids: Id[]): void {
  for (const id of ids) {
    const o = d.objects[id]!;
    if (o.type === "text") o.h = layoutTextObject(o, fonts!).height;
    else if (o.type === "block") fitBlock(o, fonts!);
    else if (o.type === "state") fitState(o, fonts!);
  }
}

function replaceOne(): void {
  if (!sync.editable || !fonts || !hits.length) return;
  if (at < 0) { step(1); return; } // on montre d'abord ce qui va changer
  const h = hits[at]!;
  if (!h.replaceable) { flash("Objet verrouillé, ou formule : occurrence passée."); step(1); return; }
  const i = at;
  edit(d => refit(d, replaceInDocument(d, query, by, opts, { obj: h.obj, n: h.n }).ids));
  search(false);
  // Le texte posé contient peut-être la recherche (« clk » → « clk_i ») : on passe après lui.
  const next = hits.findIndex((x, k) => k >= i && !(x.obj === h.obj && x.n === h.n && by && fold(by).includes(fold(query))));
  if (hits.length) go(next < 0 ? 0 : next); else clearMark();
}

function replaceAll(): void {
  if (!sync.editable || !fonts || !hits.length) return;
  let n = 0;
  edit(d => { const r = replaceInDocument(d, query, by, opts); n = r.count; refit(d, r.ids); });
  search(true);
  flash(n ? `${n} remplacement${n > 1 ? "s" : ""} (Ctrl+Z pour annuler).` : "Rien à remplacer : objets verrouillés ou formules.");
}

export function install(): void {
  addEventListener("keydown", e => {
    if (!sync.doc || e.altKey) return;
    const mod = (e.ctrlKey || e.metaKey) && !e.shiftKey, k = e.key.toLowerCase();
    if (mod && k === "f") { e.preventDefault(); openFind(); }
    else if (mod && k === "h") { e.preventDefault(); openFind(true); }
    else if (e.key === "F3" && !mod) { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
  });
  rendered.add(() => { if (dock("find")) { clearMark(); search(false); } });
}
