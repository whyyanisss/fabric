/**
 * Géométrie de manipulation (mm, repère de la page). PURE : utilisée par l'interface et testée sous Node.
 * Boîtes, guides d'alignement, magnétisme (guides prioritaires sur la grille), redimensionnement, alignement et
 * répartition.
 */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export const right = (b: Box) => b.x + b.w;
export const bottom = (b: Box) => b.y + b.h;
export const cx = (b: Box) => b.x + b.w / 2;
export const cy = (b: Box) => b.y + b.h / 2;

/** Boîte englobante (null pour une liste vide). */
export function union(boxes: Box[]): Box | null {
  if (!boxes.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of boxes) {
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Rectangle normalisé à partir de deux coins quelconques. */
export function rectFrom(x0: number, y0: number, x1: number, y1: number): Box {
  return { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
}

/** La boîte touche-t-elle le rectangle (sélection au lasso « qui touche », comme Venturi) ? */
export const intersects = (a: Box, b: Box) => a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;

/* ---------- Guides et magnétisme ---------- */

/** Ligne candidate : position (mm) et source (pour l'affichage). */
export interface Guide {
  at: number;
  /** Étendue de la source le long de la ligne, pour dessiner un guide qui relie les objets alignés. */
  from: number;
  to: number;
  kind: "edge" | "center" | "margin" | "page";
}

export interface GuideSet {
  x: Guide[]; // lignes verticales (positions en x), triées
  y: Guide[]; // lignes horizontales, triées
  /** Boîtes des autres objets, pour les écarts égaux. */
  boxes?: Box[];
}

/**
 * Lignes d'alignement d'une page : bords et centres des autres objets, marges, centre et bords de la page.
 * Calculé UNE fois au début d'un geste, puis interrogé par recherche dichotomique : coût indépendant du nombre
 * d'objets pendant le glisser.
 */
export function buildGuides(page: { w: number; h: number; margins: [number, number, number, number] }, others: Box[]): GuideSet {
  const [mt, mr, mb, ml] = page.margins;
  const x: Guide[] = [
    { at: 0, from: 0, to: page.h, kind: "page" }, { at: page.w, from: 0, to: page.h, kind: "page" },
    { at: page.w / 2, from: 0, to: page.h, kind: "page" },
    { at: ml, from: 0, to: page.h, kind: "margin" }, { at: page.w - mr, from: 0, to: page.h, kind: "margin" }
  ];
  const y: Guide[] = [
    { at: 0, from: 0, to: page.w, kind: "page" }, { at: page.h, from: 0, to: page.w, kind: "page" },
    { at: page.h / 2, from: 0, to: page.w, kind: "page" },
    { at: mt, from: 0, to: page.w, kind: "margin" }, { at: page.h - mb, from: 0, to: page.w, kind: "margin" }
  ];
  for (const b of others) {
    for (const [at, kind] of [[b.x, "edge"], [cx(b), "center"], [right(b), "edge"]] as const) x.push({ at, from: b.y, to: bottom(b), kind });
    for (const [at, kind] of [[b.y, "edge"], [cy(b), "center"], [bottom(b), "edge"]] as const) y.push({ at, from: b.x, to: right(b), kind });
  }
  x.sort((a, b) => a.at - b.at);
  y.sort((a, b) => a.at - b.at);
  return { x, y, boxes: others };
}

/** Guide le plus proche de `v` à moins de `tol`, par dichotomie. */
export function nearestGuide(lines: Guide[], v: number, tol: number): Guide | null {
  let lo = 0, hi = lines.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid]!.at < v) lo = mid + 1; else hi = mid;
  }
  let best: Guide | null = null, bd = tol;
  for (const k of [lo - 1, lo, lo + 1]) {
    const g = lines[k];
    if (g && Math.abs(g.at - v) <= bd) { best = g; bd = Math.abs(g.at - v); }
  }
  return best;
}

export interface SnapOptions {
  /** Distance d'attraction des guides (mm). */
  tol: number;
  /** Pas de grille (mm) et origine (coin de la zone utile) ; absent = pas de grille. */
  grid?: { step: number; ox: number; oy: number };
}

export interface SnapResult {
  dx: number;
  dy: number;
  /** Guides retenus (pour l'affichage) ; vides si la grille ou rien n'a agi. */
  gx: Guide[];
  gy: Guide[];
  /** Écarts égaux retenus. */
  gaps?: Gap[];
}

/** Écart entre deux objets voisins : de `from` à `to` sur l'axe, dessiné à la hauteur `at` de l'autre axe. */
export interface Gap { axis: "x" | "y"; from: number; to: number; at: number }

/**
 * Écart égal sur un axe : la boîte se place à mi-chemin de ses deux voisins, ou à la même distance du dernier que les
 * deux précédents entre eux. Ne regarde que les objets de la même rangée (ou colonne). Null si rien n'est à portée.
 */
export function equalGap(box: Box, others: Box[], axis: "x" | "y", tol: number): { at: number; gaps: Gap[] } | null {
  const X = axis === "x", lo = (b: Box) => (X ? b.x : b.y), len = (b: Box) => (X ? b.w : b.h), hi = (b: Box) => lo(b) + len(b);
  const clo = (b: Box) => (X ? b.y : b.x), chi = (b: Box) => clo(b) + (X ? b.h : b.w);
  const row = others.filter(b => clo(b) < chi(box) - 1e-6 && chi(b) > clo(box) + 1e-6);
  const mid = lo(box) + len(box) / 2;
  const before = row.filter(b => hi(b) <= mid).sort((a, b) => hi(b) - hi(a)), after = row.filter(b => lo(b) >= mid).sort((a, b) => lo(a) - lo(b));
  /** Hauteur commune aux deux boîtes, où tracer la cote. */
  const level = (a: Box, b: Box) => (Math.max(clo(a), clo(b)) + Math.min(chi(a), chi(b))) / 2;
  const cand: { at: number; gaps: Gap[] }[] = [], at = (v: number): Box => (X ? { ...box, x: v } : { ...box, y: v });
  const [p, q] = before, [n, m] = after;
  if (p && n && lo(n) - hi(p) > len(box)) {
    const v = (hi(p) + lo(n) - len(box)) / 2;
    cand.push({ at: v, gaps: [{ axis, from: hi(p), to: v, at: level(p, at(v)) }, { axis, from: v + len(box), to: lo(n), at: level(at(v), n) }] });
  }
  if (p && q && lo(p) - hi(q) > 1e-6) {
    const g = lo(p) - hi(q), v = hi(p) + g;
    cand.push({ at: v, gaps: [{ axis, from: hi(q), to: lo(p), at: level(q, p) }, { axis, from: hi(p), to: v, at: level(p, at(v)) }] });
  }
  if (n && m && lo(m) - hi(n) > 1e-6) {
    const g = lo(m) - hi(n), v = lo(n) - g - len(box);
    cand.push({ at: v, gaps: [{ axis, from: v + len(box), to: lo(n), at: level(at(v), n) }, { axis, from: hi(n), to: lo(m), at: level(n, m) }] });
  }
  const best = cand.filter(c => Math.abs(c.at - lo(box)) <= tol).sort((a, b) => Math.abs(a.at - lo(box)) - Math.abs(b.at - lo(box)))[0];
  return best ?? null;
}

const snapToGrid = (v: number, step: number, origin: number) => origin + Math.round((v - origin) / step) * step;

/**
 * Déplacement magnétique d'une boîte : sur chaque axe, l'un de ses trois repères (bord, centre, bord) se colle au
 * guide le plus proche ; à défaut, son coin haut-gauche se cale sur la grille.
 */
export function snapMove(box: Box, dx: number, dy: number, guides: GuideSet, o: SnapOptions): SnapResult {
  const axis = (lines: Guide[], start: number, size: number, d: number, origin: number | undefined): [number, Guide[]] => {
    const pts = [start + d, start + d + size / 2, start + d + size];
    let best: { delta: number; g: Guide } | null = null;
    for (const p of pts) {
      const g = nearestGuide(lines, p, o.tol);
      if (g && (!best || Math.abs(g.at - p) < Math.abs(best.delta))) best = { delta: g.at - p, g };
    }
    if (best) {
      const nd = d + best.delta;
      // Tous les guides qui coïncident avec la position retenue (bord, centre…) sont montrés.
      const shown = [start + nd, start + nd + size / 2, start + nd + size]
        .map(p => nearestGuide(lines, p, 1e-6)).filter((g): g is Guide => !!g);
      return [nd, shown];
    }
    if (o.grid && origin !== undefined) return [snapToGrid(start + d, o.grid.step, origin) - start, []];
    return [d, []];
  };
  const [ndx, gx] = axis(guides.x, box.x, box.w, dx, o.grid?.ox);
  const [ndy, gy] = axis(guides.y, box.y, box.h, dy, o.grid?.oy);
  // Aucun alignement sur un axe : un écart égal entre voisins vaut mieux que la grille.
  let fx = ndx, fy = ndy;
  const gaps: Gap[] = [], others = guides.boxes ?? [];
  if (!gx.length) { const e = equalGap({ ...box, x: box.x + dx, y: box.y + ndy }, others, "x", o.tol); if (e) { fx = e.at - box.x; gaps.push(...e.gaps); } }
  if (!gy.length) { const e = equalGap({ ...box, x: box.x + fx, y: box.y + dy }, others, "y", o.tol); if (e) { fy = e.at - box.y; gaps.push(...e.gaps); } }
  return { dx: fx, dy: fy, gx, gy, ...(gaps.length ? { gaps } : {}) };
}

/* ---------- Redimensionnement ---------- */

export interface ResizeOptions {
  /** Garder les proportions (Maj). */
  keepRatio?: boolean;
  /** Redimensionner depuis le centre (Alt). */
  fromCenter?: boolean;
  /** Taille minimale (mm). */
  min?: number;
  /** Minimums propres à chaque axe (blocs : place des ports et des noms), prioritaires sur `min`. */
  minW?: number;
  minH?: number;
  /** Bords à magnétiser : renvoie la position corrigée d'un bord vertical / horizontal. */
  snapX?: (x: number) => number;
  snapY?: (y: number) => number;
}

/** Nouvelle boîte après le glisser d'une poignée de (dx, dy) mm. Jamais de taille négative (pas de retournement). */
export function resizeBox(b: Box, h: Handle, dx: number, dy: number, o: ResizeOptions = {}): Box {
  const min = o.min ?? 1;
  let x0 = b.x, y0 = b.y, x1 = b.x + b.w, y1 = b.y + b.h;
  const k = o.fromCenter ? 2 : 1;
  if (h.includes("w")) x0 = o.snapX ? o.snapX(x0 + dx) : x0 + dx;
  if (h.includes("e")) x1 = o.snapX ? o.snapX(x1 + dx) : x1 + dx;
  if (h.includes("n")) y0 = o.snapY ? o.snapY(y0 + dy) : y0 + dy;
  if (h.includes("s")) y1 = o.snapY ? o.snapY(y1 + dy) : y1 + dy;
  let w = x1 - x0, hh = y1 - y0;
  if (o.fromCenter) {
    const dw = (w - b.w) * k, dh = (hh - b.h) * k;
    w = b.w + (h.includes("e") || h.includes("w") ? dw : 0);
    hh = b.h + (h.includes("n") || h.includes("s") ? dh : 0);
  }
  w = Math.max(o.minW ?? min, w);
  hh = Math.max(o.minH ?? min, hh);
  if (o.keepRatio && b.w > 0 && b.h > 0) {
    const r = b.w / b.h;
    if (h === "e" || h === "w") hh = w / r;
    else if (h === "n" || h === "s") w = hh * r;
    else if (w / hh > r) hh = w / r; else w = hh * r;
  }
  if (o.minW) w = Math.max(o.minW, w);
  if (o.minH) hh = Math.max(o.minH, hh);
  if (o.fromCenter) return { x: cx(b) - w / 2, y: cy(b) - hh / 2, w, h: hh };
  const x = h.includes("w") ? b.x + b.w - w : b.x;
  const y = h.includes("n") ? b.y + b.h - hh : b.y;
  return { x, y, w, h: hh };
}

/* ---------- Alignement et répartition ---------- */

export type AlignMode = "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom";

/** Positions alignées (même ordre que `boxes`) sur la boîte englobante de la sélection. */
export function align(boxes: Box[], mode: AlignMode): Box[] {
  const u = union(boxes);
  if (!u || boxes.length < 2) return boxes.map(b => ({ ...b }));
  return boxes.map(b => {
    const n = { ...b };
    if (mode === "left") n.x = u.x;
    else if (mode === "right") n.x = right(u) - b.w;
    else if (mode === "hcenter") n.x = cx(u) - b.w / 2;
    else if (mode === "top") n.y = u.y;
    else if (mode === "bottom") n.y = bottom(u) - b.h;
    else n.y = cy(u) - b.h / 2;
    return n;
  });
}

/** Répartition à espaces égaux (les extrêmes restent en place). Au moins trois boîtes. */
export function distribute(boxes: Box[], axis: "h" | "v"): Box[] {
  const out = boxes.map(b => ({ ...b }));
  if (out.length < 3) return out;
  const hz = axis === "h";
  const pos = (b: Box) => (hz ? b.x : b.y), size = (b: Box) => (hz ? b.w : b.h);
  const order = out.map((_, i) => i).sort((a, b) => pos(out[a]!) - pos(out[b]!));
  const first = out[order[0]!]!, last = out[order[order.length - 1]!]!;
  const span = pos(last) + size(last) - pos(first);
  const gap = (span - order.reduce((s, i) => s + size(out[i]!), 0)) / (order.length - 1);
  let cur = pos(first);
  for (const i of order) {
    const b = out[i]!;
    if (hz) b.x = cur; else b.y = cur;
    cur += size(b) + gap;
  }
  return out;
}

/* ---------- Rotation ---------- */

/** Rotation d'un point autour d'un centre, angle en degrés, sens horaire à l'écran (axe y vers le bas). */
export function rotatePoint(x: number, y: number, cx0: number, cy0: number, deg: number): { x: number; y: number } {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), dx = x - cx0, dy = y - cy0;
  return { x: cx0 + dx * c - dy * s, y: cy0 + dx * s + dy * c };
}

/** Angle ramené dans ]-180, 180]. */
export const normAngle = (deg: number): number => {
  let a = ((deg % 360) + 360) % 360;
  if (a > 180) a -= 360;
  return Math.abs(a) < 1e-9 ? 0 : a;
};

/** Boîte englobante (alignée sur les axes) d'une boîte tournée autour de son centre. */
export function aabb(b: Box, rot = 0): Box {
  if (!normAngle(rot)) return { ...b };
  const ccx = cx(b), ccy = cy(b);
  const pts = [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]].map(([x, y]) => rotatePoint(x!, y!, ccx, ccy, rot));
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  return { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
}

/**
 * Redimensionnement d'une boîte tournée : le déplacement du pointeur est exprimé dans le repère de l'objet, la
 * boîte est redimensionnée dans ce repère, puis replacée pour que le côté (ou le coin) opposé à la poignée reste
 * immobile à l'écran.
 */
export function resizeRotated(b: Box, rot: number, h: Handle, dx: number, dy: number, o: ResizeOptions = {}): Box {
  if (!normAngle(rot)) return resizeBox(b, h, dx, dy, o);
  const local = rotatePoint(dx, dy, 0, 0, -rot);
  const nb = resizeBox(b, h, local.x, local.y, { ...o, snapX: undefined, snapY: undefined });
  // Décalage du centre dans le repère de l'objet, ramené dans le repère de la page.
  const d = rotatePoint(cx(nb) - cx(b), cy(nb) - cy(b), 0, 0, rot);
  const ncx = cx(b) + d.x, ncy = cy(b) + d.y;
  return { x: ncx - nb.w / 2, y: ncy - nb.h / 2, w: nb.w, h: nb.h };
}

/** Angle de la poignée de rotation : 0° vers le haut ; Maj → multiples de 15° ; aimantation douce à 0/90/180/270. */
export function rotationAngle(ccx: number, ccy: number, px: number, py: number, step15: boolean): number {
  let a = (Math.atan2(px - ccx, -(py - ccy)) * 180) / Math.PI;
  if (step15) a = Math.round(a / 15) * 15;
  else for (const t of [-180, -90, 0, 90, 180]) if (Math.abs(a - t) < 3) a = t;
  return normAngle(Math.round(a * 10) / 10);
}
