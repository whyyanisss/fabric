/**
 * Mouvement commun à Fabric, pour ce que le CSS ne sait pas faire seul (le reste est dans motion.css) : les listes sont
 * reconstruites à chaque touche, donc c'est ici qu'on se souvient d'où vient chaque ligne. Rien ne retarde une action :
 * l'état est déjà le bon, seul l'affichage le rattrape. Tout est coupé si le système demande moins d'animations.
 */

export const POP = "cubic-bezier(.34,1.56,.64,1)";
export const OUT = "cubic-bezier(.2,.9,.25,1)";

const still = (): boolean => typeof matchMedia !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches;

interface Seen { on?: string; onTop: number; onLeft?: number; tops: Map<string, number>; entry?: { at: number; dir: number } }
const lists = new WeakMap<Element, Seen>();

const STEP = 16, ENTER = 260, MOST = 14, TRACKED = 80;
/** Au-delà, un trajet se lit comme un saut : la ligne apparaît à sa place. */
const FAR = 160;

/** Les prochaines lignes de `list` arrivent en cascade : 1 en entrant dans un dossier, -1 en sortant, 0 à l'ouverture. */
export function cascade(list: Element, dir: -1 | 0 | 1): void {
  lists.set(list, { onTop: 0, tops: new Map(), entry: { at: performance.now(), dir } });
}

/** À appeler après avoir redessiné `list` : le fond de la ligne choisie glisse, les lignes connues (data-key, data-id) rejoignent leur place. */
export function settle(list: Element): void {
  if (still()) return;
  const rows = [...list.children] as HTMLElement[], base = rows[0]?.offsetTop ?? 0;
  const before = lists.get(list), now = performance.now();
  const entry = before?.entry && now - before.entry.at < ENTER + MOST * STEP ? before.entry : undefined;
  const seen: Seen = { onTop: 0, tops: new Map(), ...entry ? { entry } : {} };

  rows.forEach((li, n) => {
    if (li.getAttribute("aria-selected") === "true") { seen.on = li.dataset.key ?? li.dataset.id ?? `#${n}`; seen.onTop = li.offsetTop - base; seen.onLeft = li.offsetLeft; }
    // Une liste redessinée pendant la cascade la reprend où elle en était.
    if (entry && n < 40) {
      const from = entry.dir ? `${entry.dir * 14}px 0` : "0 8px";
      const a = li.animate([{ opacity: 0, translate: from }, { opacity: 1, translate: "0 0" }], { duration: ENTER, delay: Math.min(n, MOST) * STEP, easing: OUT, fill: "backwards" });
      a.currentTime = now - entry.at;
    }
    const key = li.dataset.key ?? li.dataset.id;
    if (!key || n >= TRACKED) return;
    const top = li.offsetTop - base, was = before?.tops.get(key);
    seen.tops.set(key, top);
    if (entry || !before?.tops.size) return;
    if (was === undefined) li.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: "ease-out" });
    else if (was !== top && Math.abs(was - top) < FAR) li.animate([{ translate: `0 ${was - top}px` }, { translate: "0 0" }], { duration: 220, easing: OUT });
  });
  lists.set(list, seen);

  const on = rows.find(li => li.getAttribute("aria-selected") === "true");
  const d = before?.on !== undefined && !entry ? before.onTop - seen.onTop : 0;
  // Même ligne déplacée : elle emporte son fond avec elle.
  if (!on || !d || before!.on === seen.on || before!.onLeft !== seen.onLeft || Math.abs(d) > FAR) return;
  // Le bord de tête part d'abord, l'autre le rattrape : le fond s'étire puis se pose.
  const lead = { duration: 130, easing: OUT }, trail = { duration: 250, easing: POP };
  on.animate([{ top: `${d}px` }, { top: "0px" }], { ...d < 0 ? trail : lead, pseudoElement: "::after" });
  on.animate([{ bottom: `${-d}px` }, { bottom: "0px" }], { ...d < 0 ? lead : trail, pseudoElement: "::after" });
  const mark = [{ translate: "-5px 0" }, { translate: "0 0" }], nudge = { duration: 240, easing: POP };
  const span = on.querySelector(".mark");
  if (span) span.animate(mark, nudge); else on.animate(mark, { ...nudge, pseudoElement: "::before" });
}

type Edges = Pick<DOMRect, "left" | "top" | "right" | "bottom">;
/** Contour en route, et ce qu'il faut remettre en place quand il arrive. */
let flight: { ring: HTMLElement; stop: () => void } | null = null;

/** D'où part le contour : de sa place à l'écran s'il est encore en route, sinon de `at`. */
export const inFlight = (at: Edges): Edges => flight?.ring.getBoundingClientRect() ?? at;

/**
 * Le curseur va de `from` à `to` : son bord de tête part d'abord, l'autre le rattrape et se pose avec du ressort.
 * `to` porte déjà le focus ; son propre contour se tait pendant le trajet. `fade` : l'arrivée n'a pas de contour à elle.
 */
export function glide(from: Edges, to: HTMLElement, fade = false): void {
  const a = inFlight(from);
  flight?.stop();
  if (still()) return;
  const b = to.getBoundingClientRect(), look = getComputedStyle(to);
  if (!b.width || !b.height) return;
  const ring = document.createElement("div");
  ring.className = "fx-ring";
  ring.setAttribute("aria-hidden", "true");
  ring.style.borderRadius = parseFloat(look.borderTopLeftRadius) ? look.borderRadius : "9px";
  (to.closest("dialog[open]") ?? document.body).append(ring);
  // Dans une fenêtre animée, « fixed » se mesure depuis elle.
  const o = ring.getBoundingClientRect();
  const inset = (r: Edges) => ({ left: r.left - o.left, top: r.top - o.top, right: o.right - r.right, bottom: o.bottom - r.bottom });
  const s = inset(a), e = inset(b), px = (n: number) => `${n}px`;
  Object.assign(ring.style, { left: px(e.left), top: px(e.top), right: px(e.right), bottom: px(e.bottom) });
  const far = Math.min(90, Math.hypot(b.left - a.left, b.top - a.top) * .12);
  const lead = { duration: 130 + far, easing: OUT }, trail = { duration: 230 + far, easing: POP };
  const right = b.left + b.right > a.left + a.right, down = b.top + b.bottom > a.top + a.bottom;
  const edge = (k: keyof Edges, first: boolean) => ring.animate([{ [k]: px(s[k]) }, { [k]: px(e[k]) }], first ? lead : trail);
  edge("left", !right); edge("right", right); edge("top", !down); edge("bottom", down);
  const stop = () => { if (flight?.ring !== ring) return; flight = null; ring.remove(); to.classList.remove("fx-hush"); };
  flight = { ring, stop };
  if (fade) ring.animate([{ opacity: 1 }, { opacity: 1, offset: .55 }, { opacity: 0 }], { duration: trail.duration, easing: "linear" });
  else to.classList.add("fx-hush");
  setTimeout(stop, trail.duration);
}

/** Remplace un titre ; s'il change, le nouveau monte à sa place. */
export function retitle(el: Element, text: string): void {
  if (el.textContent === text) return;
  const first = !el.textContent;
  el.textContent = text;
  if (!first && !still()) el.animate([{ opacity: 0, translate: "0 .22em" }, { opacity: 1, translate: "0 0" }], { duration: 260, easing: POP });
}

/** Refus : rien à faire de ce qui est tapé. */
export function shake(el: Element): void {
  if (!still()) el.animate({ translate: ["0", "-7px", "6px", "-4px", "2px", "0"] }, { duration: 280, easing: "ease-out" });
}

/** Colonnes d'un graphique : elles poussent l'une après l'autre. */
export function grow(columns: Iterable<Element>): void {
  if (still()) return;
  let n = 0;
  for (const c of columns) c.animate([{ clipPath: "inset(100% 0 0 0)", translate: "0 6px" }, { clipPath: "inset(0 -40px 0 0)", translate: "0 0" }], { duration: 340, delay: n++ * 11, easing: OUT, fill: "backwards" });
}

/** Retire un élément après sa sortie. Il ne reçoit plus rien entre-temps. */
export function leave(el: HTMLElement, frames: Keyframe[], ms = 140): void {
  if (still() || !el.isConnected) { el.remove(); return; }
  el.inert = true;
  el.style.pointerEvents = "none";
  const done = () => el.remove();
  el.animate(frames, { duration: ms, easing: "ease-in", fill: "forwards" }).finished.then(done, done);
}
