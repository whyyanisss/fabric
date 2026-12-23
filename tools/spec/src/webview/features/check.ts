import { checkDocument, type Finding } from "../../core/docs/check.ts";
import { deleteObjects } from "../../core/model/objectOps.ts";
import { bringInside } from "../../core/model/pageOps.ts";
import { contentPages } from "../../core/docs/docfields.ts";
import { $, edit, flash, sel, sync, workspace } from "../app/context.ts";
import { rendered } from "../app/hooks.ts";
import { dock, closeDock, escapeHtml as esc, openDock } from "./dock.ts";

/**
 * Vérification du document : la barre d'état ne montre un compte que s'il y a quelque chose à corriger ; le volet donne la
 * liste, chaque ligne mène à l'objet, et ce qui se répare sans choix a son bouton.
 */

let list: Finding[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

const FIX = { inside: "Ramener", delete: "Supprimer", show: "Montrer" } as const;

function refresh(): void {
  list = sync.doc ? checkDocument(sync.doc) : [];
  const n = list.filter(f => f.level !== "info").length, b = $("#checkbtn");
  b.hidden = !n;
  b.textContent = `${n} à vérifier`;
  b.classList.toggle("bad", list.some(f => f.level === "error"));
  draw();
}

function draw(): void {
  const el = dock("check");
  if (!el) return;
  const ro = !sync.editable;
  el.querySelector(".dk-list")!.innerHTML = list.length ? list.map((f, i) => `<div class="dk-item ${f.level}"><button data-i="${i}"><b aria-label="${{ error: "Erreur", warn: "Avertissement", info: "Remarque" }[f.level]}"></b><span>${esc(f.msg)}</span><i>${f.page ? `p. ${f.page}` : ""}</i></button>`
    + (f.fix ? `<button data-fix="${i}"${ro ? " disabled" : ""}>${FIX[f.fix]}</button>` : "") + `</div>`).join("") : `<p class="dk-note">Rien à signaler.</p>`;
}

export function openCheck(): void {
  const el = openDock("check", "Vérification du document", `<div class="dk-row"><strong>Vérification</strong><span class="grow"></span><button data-close class="icon" title="Fermer (Échap)" aria-label="Fermer">✕</button></div><div class="dk-list"></div>`);
  el.addEventListener("click", e => {
    const t = e.target as Element, fix = t.closest<HTMLElement>("[data-fix]"), row = t.closest<HTMLElement>("[data-i]");
    if (fix) repair(list[Number(fix.dataset.fix)]!);
    else if (row) show(list[Number(row.dataset.i)]!);
  });
  refresh();
  (el.querySelector<HTMLElement>(".dk-item button") ?? el.querySelector<HTMLElement>("[data-close]"))?.focus({ preventScroll: true });
}

function show(f: Finding): void {
  const doc = sync.doc!, ids = f.ids.filter(id => doc.objects[id]);
  if (!ids.length) return;
  const page = doc.objects[ids[0]!]!.page;
  workspace.scrollToPage(page);
  sel.select(ids.filter(id => doc.objects[id]!.page === page));
}

function repair(f: Finding): void {
  if (!sync.editable) return;
  edit(d => {
    if (f.fix === "inside") bringInside(d, contentPages(d)[f.page - 1]!, f.ids);
    else if (f.fix === "delete") deleteObjects(d, f.ids);
    else for (const id of f.ids) { const o = d.objects[id]; if (o) o.hidden = false; }
  });
  refresh();
  flash("Corrigé (Ctrl+Z pour annuler).");
}

export function toggleCheck(): void { if (dock("check")) closeDock(); else openCheck(); }

export function install(): void {
  // Pas à chaque frappe : une fois le document au repos.
  rendered.add(() => { clearTimeout(timer); timer = setTimeout(refresh, 400); });
}
