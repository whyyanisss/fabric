import { $, sel, sync, workspace, ws } from "../app/context.ts";
import { PX_PER_MM } from "../canvas/workspace.ts";
import { editor } from "./text.ts";
import { refit } from "./zoom.ts";

/**
 * Place laissée à la page selon la largeur de la fenêtre.
 *  - Large : les deux panneaux, comme on les a laissés.
 *  - Étroite (la page passerait sous 80 %) : le panneau des pages se range ; son bouton le rouvre.
 *  - Très étroite : le panneau de droite flotte sur la page, seulement quand un objet est choisi, du côté opposé au
 *    clic. La page ne change ni de place ni de taille quand il apparaît.
 */

/** Largeur (px) qu'il faut à une page A4 debout à 80 %, marges et barre de défilement comprises. */
const NEED = 0.8 * 210 * PX_PER_MM + 41;

/** Choix en fenêtre large ; celui du panneau de droite est gardé d'une ouverture à l'autre. */
let pagesWanted = true, propsWanted = true;
/** Choix fait en fenêtre étroite : il ne vaut que pour elle. */
let pagesOpen = false, propsForced: boolean | null = null;
let tight = false, floating = false;
let picked = "", pressX: number | null = null, pressed = false;

const widthOf = (name: "lw" | "rw", base: number) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(`--${name}-user`)) || base;
const propsShown = () => (floating ? propsForced ?? (propsWanted && sel.ids.length > 0 && !editor) : propsWanted);

function apply(): void {
  const lw = widthOf("lw", 196), rw = widthOf("rw", 232), was = tight;
  if (floating !== innerWidth - rw < NEED) { floating = !floating; propsForced = null; }
  tight = floating || innerWidth - lw - (propsWanted ? rw : 0) < NEED;
  if (tight !== was) pagesOpen = false;
  const pages = tight ? pagesOpen : pagesWanted, body = document.body.classList;
  body.toggle("nopanel", !pages);
  $('[data-a="togglePanel"]').setAttribute("aria-pressed", String(pages));
  body.toggle("floatprops", floating);
  place();
}

/** Montre ou range le panneau de droite. */
function place(): void {
  const show = propsShown(), el = $("#props");
  document.body.classList.toggle("noprops", !show);
  $("#propsbtn").setAttribute("aria-pressed", String(show));
  if (!floating) { el.style.left = ""; return; }
  // Le clic est sous le panneau s'il s'ouvre à droite : il s'ouvre à gauche.
  const r = ws.getBoundingClientRect();
  el.style.left = show && pressX !== null && pressX > r.right - widthOf("rw", 232) - 24 ? `${r.left}px` : "";
}

/** La sélection a pu changer. */
function follow(): void {
  if (!floating || pressed) return;
  const now = sel.ids.join();
  if (now !== picked) { picked = now; if (propsForced) propsForced = null; place(); pressX = null; }
  else if (propsShown() === document.body.classList.contains("noprops")) place();
}

export function toggleProps(): void {
  if (floating) {
    const want = !propsShown();
    propsForced = null; // revenir à ce qu'il ferait de lui-même : rien à forcer
    if (propsShown() !== want) propsForced = want;
    place();
    return;
  }
  propsWanted = !propsWanted;
  try { localStorage.setItem("spec.props", propsWanted ? "1" : "0"); } catch { /* stockage indisponible */ }
  apply();
}

export function togglePages(): void {
  if (tight) pagesOpen = !pagesOpen; else pagesWanted = !pagesWanted;
  apply();
}

export function install(): void {
  try { propsWanted = localStorage.getItem("spec.props") !== "0"; } catch { /* stockage indisponible */ }
  apply();
  addEventListener("resize", apply);
  // La zone de travail change de largeur (fenêtre, panneau montré ou tiré) : la page s'y ajuste, une fois le geste fini.
  let timer: ReturnType<typeof setTimeout> | undefined;
  new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(() => { refit(); if (sync.doc) workspace.refresh(); }, 80); }).observe(ws);
  const draw = sel.draw.bind(sel);
  sel.draw = () => { draw(); follow(); };
  // Le panneau n'apparaît qu'au relâcher : jamais sous un objet qu'on commence à glisser.
  ws.addEventListener("pointerdown", e => { pressed = true; pressX = e.clientX; }, true);
  for (const end of ["pointerup", "pointercancel"]) addEventListener(end, () => { if (pressed) { pressed = false; setTimeout(follow); } });
  document.addEventListener("focusin", () => follow());
}
