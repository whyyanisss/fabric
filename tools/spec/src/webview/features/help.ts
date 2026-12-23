import { flash, sel, sync, ws } from "../app/context.ts";
import { escapeHtml } from "./dock.ts";
import { searchTopics, TOPICS, type Topic } from "./shortcuts.ts";

/**
 * Aide intégrée (V1) :
 * - « Aide automatique » (barre d'état) : écartement des textes des fils, coupable ;
 * - aide-mémoire des gestes et raccourcis (bouton ? ou touche ?) ;
 * - aide d'une ligne dans la barre d'état selon ce qui est survolé.
 */

const AUTO_KEY = "spec.autoHelp";
let auto = (() => { try { return localStorage.getItem(AUTO_KEY) !== "off"; } catch { return true; } })();
export const autoHelp = () => auto;

export function toggleAutoHelp(el?: HTMLElement): void {
  auto = !auto;
  try { localStorage.setItem(AUTO_KEY, auto ? "on" : "off"); } catch { /* le temps de la session */ }
  syncAutoButton(el);
  flash(auto ? "Aide automatique activée : textes des fils écartés." : "Aide automatique coupée : les textes des fils ne bougent plus d'eux-mêmes.");
}

export function syncAutoButton(el: HTMLElement | null = document.getElementById("autobtn")): void {
  el?.setAttribute("aria-pressed", String(auto));
}

/* ---------- Aide-mémoire ---------- */

let open: HTMLElement | null = null;

/** Comme le lanceur : la recherche en haut, les thèmes à gauche (↑ ↓), les raccourcis à droite. */
export function toggleHelp(): void {
  if (open) { closeHelp(); return; }
  const type = sel.ids.length ? sync.doc?.objects[sel.ids[0]!]?.type : undefined;
  let at = Math.max(0, TOPICS.findIndex(t => type && t.types?.includes(type)));
  const el = document.createElement("div");
  el.className = "helpsheet";
  el.dataset.leave = "";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Aide-mémoire");
  el.innerHTML = `<input type="text" placeholder="Chercher un raccourci" aria-label="Chercher un raccourci" spellcheck="false" autocomplete="off">
    <ul role="listbox" aria-label="Thèmes">${TOPICS.map((t, i) => `<li role="option" data-i="${i}">${escapeHtml(t.name)}</li>`).join("")}</ul><div class="hs-rows" aria-live="polite"></div>`;
  const input = el.querySelector("input")!, items = [...el.querySelectorAll("li")], rows = el.querySelector<HTMLElement>(".hs-rows")!;
  const list = (t: Topic) => `<dl>${t.rows.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`).join("")}</dl>`;
  const draw = () => {
    const q = input.value.trim(), found = q ? searchTopics(q) : [];
    el.classList.toggle("found", !!q);
    items.forEach((li, i) => li.setAttribute("aria-selected", String(!q && i === at)));
    if (!q) items[at]!.scrollIntoView({ block: "nearest" });
    rows.innerHTML = !q ? list(TOPICS[at]!) : found.length ? found.map(t => `<h6>${escapeHtml(t.name)}</h6>${list(t)}`).join("") : "<p>Aucun raccourci</p>";
    rows.scrollTop = 0;
  };
  input.addEventListener("input", draw);
  el.addEventListener("pointerdown", e => {
    const li = (e.target as Element).closest("li");
    if (e.target !== input) e.preventDefault(); // la recherche garde le clavier
    if (li) { at = Number(li.dataset.i); input.value = ""; draw(); }
  });
  el.addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step && input.value.trim()) rows.scrollBy({ top: step * 60 });
    else if (step) { at = (at + step + TOPICS.length) % TOPICS.length; draw(); }
    else if (e.key === "Escape" || (e.key === "?" && !input.value)) closeHelp();
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  document.body.append(el);
  open = el;
  draw();
  input.focus({ preventScroll: true });
  addEventListener("pointerdown", outside, true);
}

function outside(e: PointerEvent): void {
  const t = e.target as Element;
  if (!open?.contains(t) && !t.closest("[data-a=help]")) closeHelp();
}

export function closeHelp(): boolean {
  if (!open) return false;
  removeEventListener("pointerdown", outside, true);
  const inside = open.contains(document.activeElement);
  open.remove();
  open = null;
  if (inside) ws.focus({ preventScroll: true });
  return true;
}

/* ---------- Aide d'une ligne (barre d'état) ---------- */

const HINTS: Record<string, string> = {
  block: "Bloc : double-clic pour renommer · double-clic sur un port pour le renommer · glisser depuis un port pour tirer un fil · Alt+glisser un port pour le déplacer",
  connector: "Fil : double-clic pour l'étiquette · glisser un segment ou un coude · clic droit ▸ Redresser ce fil",
  state: "État : double-clic pour renommer · glisser depuis son bord pour une transition",
  bitfield: "Barre de bits : clic sur une case · double-clic pour la nommer (Tab : suivante) · Alt+clic pour couper · double-clic sur une frontière pour fusionner",
  table: "Tableau : double-clic sur une cellule pour l'éditer · glisser dans le tableau pour choisir des cellules",
  text: "Texte : double-clic ou Entrée pour éditer",
  code: "Code : double-clic ou Entrée pour éditer · Échap ou Ctrl+Entrée pour valider",
  asmpipe: "Pipeline assembleur : double-clic pour ouvrir le code",
  filetree: "Arborescence : double-clic pour écrire dedans, sur la page",
  timing: "Chronogramme : clic ou glisser sur des cycles, puis 0 1 X Z P N ou = (bus)",
  shape: "Forme : double-clic pour écrire dedans · poignée ronde pour tourner (Maj : 15°)",
  math: "Formule : double-clic pour écrire dedans, sur la page"
};

let hintFor = "";
/** Met l'aide d'une ligne de la barre d'état selon le type survolé ("" : rien). */
export function hoverHint(type: string): void {
  if (type === hintFor) return;
  hintFor = type;
  const el = document.getElementById("st-hint");
  if (el && !el.classList.contains("flash")) el.textContent = HINTS[type] ?? "";
}

export function install(): void {
  syncAutoButton();
}
