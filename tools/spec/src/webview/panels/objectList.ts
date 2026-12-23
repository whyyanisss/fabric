import type { Id, SpecDocument, SpecObject } from "../../core/model/types.ts";
import { expandGroups } from "../../core/model/objectOps.ts";
import { kindLabel, moveNextTo, objectText } from "../../core/docs/objects.ts";
import { icon } from "../app/icons.ts";
import { $, currentPage, edit, sel, sync, workspace } from "../app/context.ts";
import { paged, rendered } from "../app/hooks.ts";
import { editSelection } from "../features/objects.ts";

/**
 * Onglet « Objets » du panneau de gauche : les objets de la page courante, le plus en avant en haut. Un clic choisit
 * (Ctrl et Maj ajoutent), l'œil masque, le cadenas verrouille, glisser change l'ordre. Les fils, nombreux, sont rangés à
 * part. Sert surtout à atteindre un objet caché derrière un autre, masqué ou verrouillé.
 */

const ICON: Record<string, string> = { asmpipe: "pipeline", filetree: "tree" };
const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

let root: HTMLElement, body: HTMLElement;
let sig = "", wiresOpen = false, last: Id | null = null;
let drag: { id: Id; y0: number; on: boolean; to: { id: Id; above: boolean } | null } | null = null;

const shown = () => root.classList.contains("objs");

function row(o: SpecObject): string {
  const t = objectText(o), on = sel.ids.includes(o.id);
  return `<div class="obrow${on ? " on" : ""}${o.hidden ? " off" : ""}" data-id="${o.id}" role="option" aria-selected="${on}" tabindex="-1">${icon(ICON[o.type] ?? o.type, 13)}<span>${t ? esc(t) : `<em>${kindLabel(o)}</em>`}</span>`
    + `<button data-ob="lock" class="${o.locked ? "set" : ""}" aria-pressed="${o.locked}" title="${o.locked ? "Déverrouiller" : "Verrouiller"}" aria-label="${o.locked ? "Déverrouiller" : "Verrouiller"}">${icon(o.locked ? "lock" : "unlock", 12)}</button>`
    + `<button data-ob="hide" class="${o.hidden ? "set" : ""}" aria-pressed="${o.hidden}" title="${o.hidden ? "Montrer" : "Masquer sur la page et à l'export"}" aria-label="${o.hidden ? "Montrer" : "Masquer"}">${icon(o.hidden ? "eyeOff" : "eye", 12)}</button></div>`;
}

function objectsOf(doc: SpecDocument): { main: SpecObject[]; wires: SpecObject[] } {
  const all = [...(currentPage()?.order ?? [])].reverse().map(id => doc.objects[id]!).filter(Boolean);
  return { main: all.filter(o => o.type !== "connector"), wires: all.filter(o => o.type === "connector") };
}

export function renderObjects(): void {
  const doc = sync.doc;
  if (!shown() || !doc || drag?.on) return;
  const { main, wires } = objectsOf(doc);
  // Un fil choisi sur la page se montre dans la liste.
  const open = wiresOpen || wires.some(o => sel.ids.includes(o.id));
  const html = (main.length || wires.length)
    ? main.map(row).join("") + (wires.length ? `<button class="obgroup" data-ob="wires" aria-expanded="${open}">${icon("chevron", 11)}<span>Fils</span><i>${wires.length}</i></button>${open ? wires.map(row).join("") : ""}` : "")
    : `<p class="ol-empty">Page vide. Touche A : ajouter un objet.</p>`;
  if (html === sig) return;
  const focus = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(".obrow")?.dataset.id;
  sig = html;
  body.innerHTML = html;
  const on = body.querySelector<HTMLElement>(focus ? `[data-id="${focus}"]` : ".obrow.on") ?? body.querySelector<HTMLElement>(".obrow");
  if (on) on.tabIndex = 0;
  if (focus) on?.focus(); else if (sel.ids.length) body.querySelector(".obrow.on")?.scrollIntoView({ block: "nearest" });
}

export function showTab(tab: "pages" | "objs"): void {
  root.classList.toggle("objs", tab === "objs");
  for (const b of root.querySelectorAll<HTMLElement>("[data-tab]")) b.setAttribute("aria-selected", String(b.dataset.tab === tab));
  try { localStorage.setItem("spec.panelTab", tab); } catch { /* le temps de la session */ }
  sig = "";
  renderObjects();
}

function toggle(id: Id, key: "hidden" | "locked"): void {
  const doc = sync.doc, o = doc?.objects[id];
  if (!doc || !o || !sync.editable) return;
  // Une ligne de la sélection agit sur toute la sélection ; un membre de groupe, sur son groupe.
  const ids = sel.ids.includes(id) ? [...sel.ids] : expandGroups(doc, [id]), v = !o[key];
  if (key === "hidden" && v && ids.some(x => sel.ids.includes(x))) sel.clear();
  edit(d => { for (const x of ids) { const t = d.objects[x]; if (t) t[key] = v; } });
}

function pick(id: Id, e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): void {
  const doc = sync.doc!, list = [...body.querySelectorAll<HTMLElement>(".obrow")].map(r => r.dataset.id!);
  let ids = [id];
  if (e.shiftKey && last && list.includes(last)) { const [a, b] = [list.indexOf(last), list.indexOf(id)].sort((x, y) => x - y); ids = list.slice(a, b! + 1); }
  else if (e.ctrlKey || e.metaKey) ids = sel.ids.includes(id) ? sel.ids.filter(x => x !== id) : [...sel.ids, id];
  if (!e.shiftKey) last = id;
  const o = doc.objects[id]!;
  sel.select(ids, o.page);
  // L'objet hors de vue est amené au milieu.
  const el = document.querySelector(`svg.page g.obj[data-id="${id}"]`), r = el?.getBoundingClientRect(), w = $("#ws").getBoundingClientRect();
  if (!el) { if (!o.hidden) workspace.scrollToPage(o.page); } else if (r!.bottom < w.top || r!.top > w.bottom || r!.right < w.left || r!.left > w.right) el.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
}

export function install(): void {
  root = $("#panel");
  body = document.createElement("div");
  body.className = "objlist";
  body.setAttribute("role", "listbox");
  body.setAttribute("aria-label", "Objets de la page");
  body.setAttribute("aria-multiselectable", "true");
  root.append(body);
  root.querySelector(".ptabs")!.addEventListener("click", e => { const t = (e.target as Element).closest<HTMLElement>("[data-tab]")?.dataset.tab; if (t) showTab(t as "pages" | "objs"); });
  body.addEventListener("click", e => {
    const b = (e.target as Element).closest<HTMLElement>("[data-ob]"), r = (e.target as Element).closest<HTMLElement>(".obrow");
    if (b?.dataset.ob === "wires") { wiresOpen = b.getAttribute("aria-expanded") !== "true"; renderObjects(); }
    else if (b && r) toggle(r.dataset.id!, b.dataset.ob === "lock" ? "locked" : "hidden");
    else if (r) pick(r.dataset.id!, e);
  });
  body.addEventListener("dblclick", e => {
    const r = (e.target as Element).closest<HTMLElement>(".obrow"), o = r && sync.doc?.objects[r.dataset.id!];
    if (o && !(e.target as Element).closest("button") && !o.locked && !o.hidden && sync.editable) editSelection();
  });
  body.addEventListener("contextmenu", e => {
    const id = (e.target as Element).closest<HTMLElement>(".obrow")?.dataset.id;
    e.preventDefault();
    if (!id) return;
    if (!sel.ids.includes(id)) sel.select([id]);
    // Le même menu que sur la page.
    document.querySelector(`svg.page g.obj[data-id="${id}"]`)?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY }));
  });
  body.dataset.arrows = "y"; // ↑ ↓ sont prises ici (sdk/arrows.ts)
  body.addEventListener("keydown", e => {
    const r = (e.target as Element).closest<HTMLElement>(".obrow");
    if (!r || (e.target as Element).closest("button")) return;
    const rows = [...body.querySelectorAll<HTMLElement>(".obrow")], i = rows.indexOf(r), id = r.dataset.id!;
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0, next = rows[i + step];
    if (step && next) {
      if (e.altKey) { if (sync.editable) edit(d => moveNextTo(d, id, next.dataset.id!, step < 0)); }
      else { next.focus(); pick(next.dataset.id!, e); }
    } else if (e.key === "Enter") { if (sync.editable) editSelection(); }
    else if (!step) return; // les autres touches (Suppr, Ctrl+D…) agissent sur la sélection, comme sur la page
    e.preventDefault();
    e.stopPropagation();
  });
  body.addEventListener("pointerdown", e => {
    const r = (e.target as Element).closest<HTMLElement>(".obrow");
    if (r && e.button === 0 && !(e.target as Element).closest("button") && sync.editable) drag = { id: r.dataset.id!, y0: e.clientY, on: false, to: null };
  });
  body.addEventListener("pointermove", e => {
    if (!drag) return;
    if (!drag.on) { if (Math.abs(e.clientY - drag.y0) < 4) return; drag.on = true; body.setPointerCapture(e.pointerId); body.classList.add("dragging"); }
    const over = document.elementsFromPoint(body.getBoundingClientRect().left + 20, e.clientY).map(x => x.closest<HTMLElement>(".obrow")).find(Boolean);
    for (const x of body.querySelectorAll(".drop-a,.drop-b")) x.classList.remove("drop-a", "drop-b");
    if (!over) return;
    const b = over.getBoundingClientRect(), above = e.clientY < b.top + b.height / 2;
    drag.to = { id: over.dataset.id!, above };
    over.classList.add(above ? "drop-a" : "drop-b");
  });
  const end = (e: PointerEvent) => {
    const d = drag;
    drag = null;
    if (!d?.on) return;
    body.classList.remove("dragging");
    sig = "";
    if (e.type === "pointerup" && d.to && d.to.id !== d.id) edit(doc => moveNextTo(doc, d.id, d.to!.id, d.to!.above));
    else renderObjects();
    // Le clic qui suit le glisser ne choisit rien.
    const swallow = (x: Event) => x.stopImmediatePropagation();
    root.addEventListener("click", swallow, true);
    setTimeout(() => root.removeEventListener("click", swallow, true));
  };
  body.addEventListener("pointerup", end);
  body.addEventListener("pointercancel", end);
  const draw = sel.draw.bind(sel);
  sel.draw = () => { draw(); if (!sel.busy) renderObjects(); };
  rendered.add(renderObjects);
  paged.add(renderObjects);
  let tab: string | null = null;
  try { tab = localStorage.getItem("spec.panelTab"); } catch { /* stockage indisponible */ }
  if (tab === "objs") showTab("objs");
}
