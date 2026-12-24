/**
 * Se déplacer aux flèches dans toutes les pages de Fabric. Chargé en tête de page par scripts/build.mjs.
 *   Flèches         d'une commande à sa voisine, telles qu'on les voit ; Entrée active, Échap revient au travail.
 *   Ctrl+flèches    d'une zone à l'autre (barre, panneaux, plan de travail), d'où qu'on soit.
 *   Ctrl+↑          depuis le plan de travail d'un outil qui écoute LEAVE : quitte ce qu'on y faisait et montre le curseur.
 *                   Les autres sens : l'outil qui écoute TOWARD s'en sert pour l'objet choisi ; Ctrl+Maj+flèche change toujours de zone.
 * Ce qu'un outil fait déjà des flèches passe avant : listes, objets choisis, cases, menus. On n'intercepte une touche
 * que si une commande a été atteinte au clavier ; sinon on attend que personne d'autre ne l'ait prise.
 */

import { glide } from "./motion.ts";
import { nearest, union, type Box, type Dir } from "./spatial.ts";

const DIRS: Record<string, Dir> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
const CONTROL = "button,a[href],input,select,textarea,summary,[tabindex]:not([tabindex='-1'])";
/** Ligne choisie d'une liste : elle y tient lieu de commande, la liste reprend alors ses propres flèches. */
const ROW = "#menu [aria-selected=true],.rows [aria-selected=true]";
const ZONES = "#top,#head,#theme,#prompt,#panel,#menu,#list,#results,#ws,#detail,#props,#status,#keys";
/** Ouvert par-dessus la page : on n'en sort qu'en le fermant. */
const OVER = ".fx-modal,dialog[open],.ae,.sheet-back>.box,body>.menu,.popover,.ctxmenu:not([role=menu],[role=listbox],[hidden]),#box>#panel:not([hidden]),[data-leave]";

/** L'outil termine ce qui est en cours (saisie, sélection) et l'annonce par `preventDefault` ; le curseur va sur `[data-home]`. */
export const LEAVE = "fabric:leave";
/** Ctrl+→ ← ↓ sur le plan de travail : l'outil s'en sert pour l'objet choisi (`detail` : le sens) et l'annonce de même. */
export const TOWARD = "fabric:toward";

interface Spot { el: HTMLElement; box: Box; zone: Element | null; row: boolean }

/** Commande atteinte au clavier ; null dès qu'on clique ou qu'on revient au travail. */
let walked: HTMLElement | null = null;
/** Où elle était : la page a pu se redessiner depuis. */
let last: { box: Box; zone: string; text: string } | null = null;
/** Dernière commande visitée par zone, pour y revenir. */
const visited = new Map<Element, HTMLElement>();
/** Bouton d'où l'on est entré dans un menu ou une fenêtre : on y revient à la fermeture. */
let opener: HTMLElement | null = null;
let byKey = false, mine = false, touched = false;

const active = () => document.activeElement as HTMLElement | null;
const idle = (el: Element | null) => !el || el === document.body || el === document.documentElement;
const isText = (el: Element): el is HTMLInputElement | HTMLTextAreaElement => el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !/^(checkbox|radio|button|submit|range|color|file)$/.test(el.type));
const upright = (d: Dir) => d === "up" || d === "down";
const over = () => [...document.querySelectorAll<HTMLElement>(OVER)].filter(e => e.checkVisibility()).at(-1) ?? null;
const zoneOf = (el: Element) => el.closest(ZONES);
const name = (el: Element) => (el.getAttribute("aria-label") ?? el.textContent ?? "").trim();

/** Le curseur est au bord du texte de ce côté : la flèche n'y servirait plus à rien. */
function atEdge(el: HTMLInputElement | HTMLTextAreaElement, dir: Dir): boolean {
  if (!el.value) return true;
  if (upright(dir) && el instanceof HTMLInputElement) return true;
  const a = el.selectionStart, b = el.selectionEnd;
  if (a === null) return !touched; // un nombre ne dit pas où est son curseur
  if (a === 0 && b === el.value.length) return !touched;
  return a === b && a === (dir === "left" || dir === "up" ? 0 : el.value.length);
}

/** Commandes visibles. Hors écran, seulement celles de la liste défilante où l'on est. */
function spots(scope: ParentNode, from: Element | null): Spot[] {
  const clips = new Map<Element, boolean>(), boxes = new Map<Element, Box>();
  const inView = (el: Element, b: Box) => {
    const x = (b.left + b.right) / 2, y = (b.top + b.bottom) / 2;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      let clip = clips.get(p);
      if (clip === undefined) {
        clip = !(from && p.contains(from)) && getComputedStyle(p).overflow !== "visible";
        clips.set(p, clip);
        if (clip) boxes.set(p, p.getBoundingClientRect());
      }
      const c = clip && boxes.get(p);
      if (c && (x < c.left || x > c.right || y < c.top || y > c.bottom)) return false;
    }
    return true;
  };
  const out: Spot[] = [];
  for (const el of scope.querySelectorAll<HTMLElement>(`${CONTROL},${ROW}`)) {
    const row = el.matches(ROW);
    // La recherche (son bouton fait comme Entrée) et sa liste sont un seul endroit : on y revient par la ligne choisie.
    if (!row && (el.matches("#cmd,#q,#send") || el.tabIndex < 0 || el.matches(":disabled") || el.closest("#pages,[inert]"))) continue;
    // Une fenêtre qui s'ouvre part de transparent : là, l'opacité ne dit rien.
    if (!el.checkVisibility({ opacityProperty: scope === document, visibilityProperty: true })) continue;
    // La ligne choisie vaut pour toute sa liste : on y revient de n'importe quelle hauteur.
    const box = (row ? el.parentElement! : el).getBoundingClientRect();
    if (box.width && box.height && (row || inView(el, box))) out.push({ el, box, zone: zoneOf(el), row });
  }
  return out;
}

/** Retour au travail : la saisie de la liste, sinon le plan de travail. */
function home(): void {
  const from = walked && last?.box;
  walked = last = null;
  const to = document.querySelector<HTMLElement>("#cmd") ?? document.querySelector<HTMLElement>("#ws[tabindex]");
  if (to) to.focus({ preventScroll: true }); else active()?.blur();
  const row = document.querySelector<HTMLElement>(ROW);
  if (from && row) glide(from, row, true);
}

/** Retient la commande atteinte, et sa place. */
function note(el: HTMLElement | null): void {
  walked = el;
  if (!el) { last = null; return; }
  const z = zoneOf(el);
  if (z) visited.set(z, el);
  last = { box: el.getBoundingClientRect(), zone: z?.id ? `#${z.id}` : "body", text: name(el) };
}

function reach(s: Spot): void {
  if (s.row) { home(); return; }
  // Sans commande d'où partir, le curseur vient de la ligne choisie.
  const from = walked ? last?.box : document.querySelector(ROW)?.getBoundingClientRect();
  mine = true;
  s.el.focus();
  mine = false;
  // Sans attendre « focusin » : une fenêtre à l'arrière-plan ne l'émet pas.
  note(document.activeElement === s.el ? s.el : null);
  touched = false;
  if (isText(s.el)) s.el.select();
  if (from) glide(from, s.el);
}

const wrap = (list: Spot[]) => list.map(item => ({ box: item.box, item }));

function step(dir: Dir, from: Box, el: Element | null, zone: Element | null): boolean {
  const all = spots(over() ?? document, el).filter(s => s.el !== el);
  const near = zone ? wrap(all.filter(s => s.zone === zone)) : [];
  const to = nearest(from, near, dir, !upright(dir)) ?? nearest(from, wrap(all), dir);
  if (to) reach(to);
  return !!to;
}

/** Zone voisine : on y retrouve la commande qu'on avait quittée, sinon la première. */
function jump(dir: Dir): boolean {
  const el = active(), row = document.querySelector<HTMLElement>(ROW), ws = document.querySelector<HTMLElement>("#ws");
  const on = !idle(el) && !(row && el!.matches("#cmd,#q")) ? el! : row ?? ws;
  if (!on) return false;
  const zones = new Map<Element, Spot[]>();
  for (const s of spots(document, null)) if (s.zone) zones.set(s.zone, [...zones.get(s.zone) ?? [], s]);
  const here = zoneOf(on), canvas = !!ws && !ws.querySelector(ROW) && !zones.has(ws);
  const places = [...zones].filter(([z]) => z !== here).map(([z, list]) => ({ item: z, box: union(list.map(s => s.box)) }));
  if (canvas && here !== ws) places.push({ item: ws, box: ws.getBoundingClientRect() });
  const own = here && zones.get(here);
  const z = nearest(own ? union(own.map(s => s.box)) : on.getBoundingClientRect(), places, dir);
  if (!z) return false;
  const list = zones.get(z);
  if (!list) { home(); return true; }
  reach(list.find(s => s.row) ?? list.find(s => s.el === visited.get(z)) ?? list[0]!);
  return true;
}

/** Quitte ce qu'on faisait sur le plan de travail et montre le curseur ; faux si l'outil n'écoute pas. */
function leave(): boolean {
  if (dispatchEvent(new Event(LEAVE, { cancelable: true }))) return false;
  const all = spots(document, null), to = all.find(s => s.el.matches("[data-home]")) ?? all.find(s => s.zone?.id === "top");
  if (to) reach(to);
  return true;
}

/** L'élément se sert lui-même de cette flèche. */
function owns(el: HTMLElement, dir: Dir): boolean {
  if (el.matches("#cmd,#q") || el.closest(".tbody")) return true;
  if (upright(dir) && el.closest("[data-arrows=y]") && !el.matches("input,select") && !(el instanceof HTMLButtonElement)) return true;
  if (el instanceof HTMLInputElement && el.type === "range") return !upright(dir);
  return isText(el) && !atEdge(el, dir);
}

/** Personne n'a pris la flèche : on part de ce qui a le focus, de la ligne choisie, ou du plan de travail. */
function leftover(e: KeyboardEvent): void {
  if (e.defaultPrevented) return;
  const dir = DIRS[e.key]!, el = active();
  let done = false;
  if (idle(el) || el!.matches("#cmd,#q")) {
    if (el && isText(el) && !upright(dir) && !atEdge(el, dir)) return;
    const row = document.querySelector(ROW);
    if (idle(el) && last) done = step(dir, last.box, null, document.querySelector(last.zone));
    // De côté, on entre dans le détail de la ligne ; en haut ou en bas de la liste, on passe à la commande voisine.
    else if (row) done = upright(dir) ? step(dir, row.getBoundingClientRect(), row, null) : jump(dir);
    else done = jump(dir);
  } else if (el!.matches(CONTROL) && !el!.isContentEditable) {
    // Un champ où l'on a cliqué garde ses flèches ; un nombre, ses pas.
    if (isText(el!) && (!el!.closest(`${ZONES},${OVER}`) || !atEdge(el!, dir) || (el as HTMLInputElement).type === "number")) return;
    if (el instanceof HTMLSelectElement || (el instanceof HTMLInputElement && /range|radio/.test(el.type))) return;
    done = step(dir, el!.getBoundingClientRect(), el, zoneOf(el!));
  }
  if (done) e.preventDefault();
}

const take = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation(); };

/** L'action a redessiné la page et la commande a disparu : on reprend celle qui est à sa place. */
function recover(was: HTMLElement): void {
  const now = active();
  if (opener && !over() && (idle(now) || !now!.checkVisibility())) {
    const back = opener;
    opener = null;
    if (back.isConnected && back.checkVisibility()) { reach({ el: back, box: back.getBoundingClientRect(), zone: zoneOf(back), row: false }); return; }
  }
  if (was.isConnected || !idle(active()) || !last || over()) return;
  const { box, zone, text } = last, far = (b: Box) => Math.hypot(b.left - box.left, b.top - box.top);
  const near = spots(document, null).filter(s => !s.row && !!s.zone?.matches(zone) && far(s.box) < 60);
  const to = near.sort((a, b) => Number(name(b.el) === text) - Number(name(a.el) === text) || far(a.box) - far(b.box))[0];
  if (to) reach(to);
}

function other(e: KeyboardEvent, el: HTMLElement): void {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "Escape") {
    if (over()) for (const ms of [30, 200]) setTimeout(() => recover(el), ms);
    // Un champ annule d'abord sa saisie ; un menu, une fenêtre ou un programme en cours passent avant.
    if (isText(el) || over() || document.querySelector("[role=menu],[data-a=stop]:not(:disabled)")) return;
    take(e);
    home();
  } else if (e.key === "Enter" || e.key === " ") {
    if (e.key === "Enter" && el instanceof HTMLSelectElement) { take(e); el.showPicker(); return; }
    if (el.matches(".logo")) { take(e); el.click(); return; }
    if (e.key === "Enter" && el instanceof HTMLInputElement && /checkbox|radio/.test(el.type)) { take(e); el.click(); }
    // Le bouton s'active seul ; sans cela, l'outil prendrait la touche pour l'objet choisi.
    else if (el.matches("button,a[href],summary,select,input[type=checkbox],input[type=radio],input[type=color]")) e.stopImmediatePropagation();
    for (const ms of [30, 200]) setTimeout(() => recover(el), ms);
  }
}

addEventListener("keydown", e => {
  byKey = true;
  // Une touche arrêtée en route par l'outil n'est pas venue jusqu'ici : l'attente est oubliée.
  removeEventListener("keydown", leftover);
  if (e.isComposing) return;
  const el = active(), dir = DIRS[e.key], walking = !!walked && walked === el;
  if (!dir) { if (walking) other(e, el!); return; }
  if (e.altKey || (e.shiftKey && !e.ctrlKey) || e.metaKey || document.querySelector("#present")) return;
  if (e.ctrlKey && dir === "up" && (el?.closest("[data-leave]") || (!over() && (idle(el) || el!.closest("#ws")))) && leave()) { take(e); return; }
  if (e.shiftKey && el && isText(el)) return; // Ctrl+Maj+flèche étend la sélection d'un champ
  if (e.ctrlKey && dir !== "up" && !e.shiftKey && !over() && (idle(el) || el!.closest("#ws") || (el!.matches(".bf-inline") && atEdge(el as HTMLInputElement, dir))) && !dispatchEvent(new CustomEvent(TOWARD, { cancelable: true, detail: dir }))) { take(e); return; }
  if (el?.isContentEditable) return;
  const scope = over();
  if (el?.closest("[role=menu]:not(body>.menu),[role=listbox]:not(#menu)") && !el.closest("[data-arrows]")) return;
  if (scope && !scope.contains(el)) {
    const first = spots(scope, null)[0];
    if (first) { opener = el?.matches(CONTROL) ? el : null; reach(first); take(e); }
    else if (walking) e.stopImmediatePropagation();
    return;
  }
  if (e.ctrlKey) {
    if (scope || (el && isText(el) && !upright(dir) && !atEdge(el, dir))) return;
    // Pas de zone de ce côté (la barre du haut va d'un bord à l'autre) : la commande voisine, comme sans Ctrl.
    if (jump(dir) || (walking && step(dir, el!.getBoundingClientRect(), el, zoneOf(el!)))) take(e);
    return;
  }
  // La commande a disparu (panneau redessiné) : on repart de sa place, sans que l'outil prenne la flèche pour l'objet choisi.
  if (last && idle(el)) { step(dir, last.box, null, document.querySelector(last.zone)); take(e); return; }
  if (walking && !owns(el!, dir)) {
    const moved = step(dir, el!.getBoundingClientRect(), el, zoneOf(el!));
    // Rien de ce côté : la page peut défiler, mais une liste ou un nombre ne change pas de valeur.
    if (moved || el!.matches("input,select")) take(e); else e.stopImmediatePropagation();
    return;
  }
  // Posée pendant la descente, l'écoute passe après celles de l'outil.
  addEventListener("keydown", leftover, { once: true });
}, true);

addEventListener("focusin", e => {
  const el = e.target as HTMLElement;
  // La fenêtre reprend le focus : la commande atteinte aux flèches le reste.
  if (el === walked) return;
  // Un champ ouvert par l'outil (nom d'un bloc, case) n'est pas une commande qu'on traverse.
  note(el.matches(CONTROL) && (mine || (byKey && !isText(el))) ? el : null);
});
addEventListener("input", () => { touched = true; }, true);
addEventListener("pointerdown", () => { byKey = false; walked = last = null; }, true);
