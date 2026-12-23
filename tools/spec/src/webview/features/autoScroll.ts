import { edgeSpeed } from "../../core/geometry/edgeScroll.ts";
import { sel, ws } from "../app/context.ts";

/**
 * Défilement automatique : pendant un geste (déplacer, redimensionner, tirer un fil, lasso…), approcher le pointeur
 * d'un bord de la zone de travail la fait défiler, lentement puis de plus en plus vite vers le bord.
 */

let last: PointerEvent | null = null;
let from = { x: 0, y: 0 };
let raf = 0, prev = 0;
/** Fractions de pixel non encore défilées (la position de défilement peut être arrondie). */
let rest = { x: 0, y: 0 };
let seen = { x: 0, y: 0 };

/** Rejoue le geste au dernier point du pointeur : la page a bougé dessous. */
export function replayGesture(): void {
  if (last && sel.busy) sel.move(last);
}

/** Reporte sur le geste le défilement survenu depuis le dernier appel. */
function follow(): void {
  const dx = ws.scrollLeft - seen.x, dy = ws.scrollTop - seen.y;
  seen = { x: ws.scrollLeft, y: ws.scrollTop };
  if (last && (dx || dy)) sel.scrolled(dx, dy);
}

function tick(now: number): void {
  raf = 0;
  if (!last || !sel.busy) { prev = 0; return; }
  const dt = prev ? Math.min(50, now - prev) / 1000 : 0;
  prev = now;
  const r = ws.getBoundingClientRect();
  rest.x += edgeSpeed(last.clientX, from.x, r.left, r.left + ws.clientWidth) * dt;
  rest.y += edgeSpeed(last.clientY, from.y, r.top, r.top + ws.clientHeight) * dt;
  const dx = Math.trunc(rest.x), dy = Math.trunc(rest.y);
  rest.x -= dx; rest.y -= dy;
  // Tout de suite, sans attendre l'événement « scroll » : relâcher maintenant pose l'objet sous le pointeur.
  if (dx || dy) { ws.scrollBy(dx, dy); follow(); replayGesture(); }
  raf = requestAnimationFrame(tick);
}

/** Branchements sur le DOM (appelé une fois au démarrage). */
export function install(): void {
  ws.addEventListener("pointerdown", e => {
    last = e; from = { x: e.clientX, y: e.clientY }; rest = { x: 0, y: 0 };
    seen = { x: ws.scrollLeft, y: ws.scrollTop };
  });
  ws.addEventListener("pointermove", e => {
    if (!last) return;
    last = e;
    if (sel.busy && !raf) { prev = 0; raf = requestAnimationFrame(tick); }
  });
  const stop = () => { last = null; };
  ws.addEventListener("pointerup", stop);
  ws.addEventListener("pointercancel", stop);
  ws.addEventListener("scroll", follow, { passive: true });
}
