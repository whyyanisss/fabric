/**
 * Le bassin : des carpes en caractères qui nagent derrière l'interface (posé par sdk/look.ts). Le corps suit la trace de
 * la tête. Tout tombe sur la grille du papier : une case de 13 px porte un caractère, et se divise en quatre carreaux
 * pour que la silhouette, les nageoires et la robe restent lisibles.
 */

const CELL = 13, SUB = CELL / 2;
/** Longueur et demi-largeur d'une carpe de taille 1, queue comprise ; part du corps sans la nageoire caudale. */
const LENGTH = 262, GIRTH = 25, BODY = .82;
const CHARS = "tXS%#8@$;o:";

/** Du dos (clair) au flanc (sombre), puis l'encre des caractères. */
type Tones = readonly [string, string, string, string];
type Dye = "white" | "red" | "black" | "gold";
const DYES: Record<"light" | "dark", Record<Dye, Tones>> = {
  light: {
    white: ["#dddcd7", "#cbcac4", "#aeada7", "#7d7c76"], red: ["#dd6a4a", "#cf583b", "#b34830", "#ffe3d8"],
    black: ["#5a5a60", "#47474d", "#36363b", "#c9c9cd"], gold: ["#ddb653", "#cba034", "#ad8522", "#fff3cf"]
  },
  dark: {
    white: ["#8b8b92", "#73737a", "#56565d", "#d6d6d9"], red: ["#cf5f42", "#b64f35", "#8f3e2a", "#ffd9cb"],
    black: ["#3f3f45", "#323237", "#28282c", "#8d8d94"], gold: ["#c39b3c", "#a9842b", "#83661f", "#f7e6b4"]
  }
};

/** Tache : place le long du corps (0 la tête, 1 la queue) et en travers (-1 à 1), demi-axes, couleur. */
type Spot = readonly [number, number, number, number, Dye];
interface Coat { base: Dye; spots: readonly Spot[] }
/** Kohaku, Ogon, Sanke, Showa, Tancho. */
export const COATS: readonly Coat[] = [
  { base: "white", spots: [[.13, 0, .085, .85, "red"], [.4, .2, .13, 1, "red"], [.72, -.15, .1, 1.1, "red"]] },
  { base: "gold", spots: [] },
  { base: "white", spots: [[.3, .55, .035, .4, "black"], [.52, -.5, .045, .5, "black"], [.74, .3, .04, .6, "black"], [.17, 0, .1, .8, "red"], [.5, .2, .14, .95, "red"]] },
  { base: "black", spots: [[.1, .1, .07, .9, "red"], [.42, -.4, .1, .8, "red"], [.26, .5, .07, .6, "white"], [.62, .4, .09, .7, "white"], [.86, -.1, .07, 1, "white"]] },
  { base: "white", spots: [[.115, 0, .05, .62, "red"]] }
];

/** Demi-largeur du corps à `u` (0 le museau, 1 l'attache de la queue), pour une largeur maximale de 1. */
export function girth(u: number): number {
  if (u < 0 || u > 1) return 0;
  if (u < .3) return Math.sin((u + .035) / .335 * Math.PI / 2) ** .7;
  return .25 + .75 * ((1 + Math.cos((u - .3) / .7 * Math.PI)) / 2) ** .8;
}

/** Couleur de la robe : la première tache qui couvre le point, sinon le fond. Les bords des taches ondulent un peu. */
export function dye(coat: Coat, u: number, q: number): Dye {
  const wave = .16 * Math.sin(u * 47 + q * 4);
  for (const [su, sq, ru, rq, colour] of coat.spots) if (Math.hypot((u - su) / ru, (q - sq) / rq) + wave < 1) return colour;
  return coat.base;
}

interface Point { x: number; y: number }
interface Koi { fx: number; fy: number; a: number; v: number; p: number; size: number; coat: Coat; trail: Point[]; swim: number }
interface Ring extends Point { at: number; reach: number }
/** Le banc au moment de quitter une page : la suivante le reprend au même endroit. */
interface Saved { width: number; height: number; school: { a: number; swim: number; trail: number[] }[] }
/** Un point de l'arête : sa place, sa direction (vers la queue) et sa distance au museau. */
interface Bone extends Point { tx: number; ty: number; u: number }
/** Un carreau : position sur la demi-grille, place dans le corps, distance à l'arête ; `fin` : nageoire. */
interface Tile { i: number; j: number; u: number; q: number; d: number; fin: boolean }

const hash = (i: number, j: number) => { const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return n - Math.floor(n); };
const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const key = (i: number, j: number) => i * 10_000 + j;

export interface PondOptions { dark: () => boolean; busy: () => boolean; hub: boolean; still: boolean }

/** Anime le bassin dans `canvas` ; renvoie de quoi le redessiner (changement de thème). */
export function pond(canvas: HTMLCanvasElement, o: PondOptions): () => void {
  const g = canvas.getContext("2d");
  if (!g) return () => {};
  let width = 0, height = 0, scale = 1;
  const school: Koi[] = ([[.12, .22, 1.2, 1], [.84, .28, 2.6, .86], [.16, .74, -.5, 1.12], [.8, .8, -2.3, 1.04], [.5, .94, 3.3, .78]] as const)
    .map(([fx, fy, a, size], n) => ({ fx, fy, a, size, v: 1.25 - .25 * (size - .78), p: n * 2.3, coat: COATS[n]!, trail: [], swim: n }));
  /** Allure du banc : elle monte d'un coup et retombe doucement. */
  let pace = 1;
  /** Miette jetée d'un clic sur l'eau : les carpes y viennent. */
  let crumb: (Point & { at: number }) | null = null;
  let hand: Point | null = null;
  let rings: Ring[] = [], gulp = 5000;
  /** Titres posés à même le papier : les carpes y passent en transparence. */
  let titles: DOMRect[] = [], looked = -1e9;

  const long = (k: Koi) => LENGTH * k.size * scale;

  const spawn = (k: Koi) => {
    let x = k.fx * width, y = k.fy * height, a = k.a + Math.PI;
    k.trail = [];
    for (let n = 0; n <= long(k) / 2 + 4; n++) {
      k.trail.push({ x, y });
      a += Math.sin(n * .045 + k.p) * .02;
      x += Math.cos(a) * 2;
      y += Math.sin(a) * 2;
    }
  };

  /* ---------- Nage ---------- */

  const advance = (k: Koi, t: number) => {
    const head = k.trail[0]!, was = k.a;
    k.a += Math.sin(t * .0006 + k.p * 3) * .014 + Math.sin(t * .0017 + k.p) * .008;
    const steer = (to: number, force: number) => { k.a += turn(k.a, to) * force; };
    // Un coup de queue, puis elle se laisse glisser.
    const push = Math.max(0, Math.sin(t * .0008 + k.p * 1.7)) ** 2;
    let v = k.v * scale * pace * (.6 + .75 * push);

    // Chacune garde ses distances, sauf autour d'une miette.
    if (!crumb) for (const other of school) {
      if (other === k || !other.trail.length) continue;
      for (const at of [0, .35, .7]) {
        const p = other.trail[Math.floor(at * (other.trail.length - 1))]!, far = Math.hypot(head.x - p.x, head.y - p.y);
        if (far < 105 * scale && far > 0) steer(Math.atan2(head.y - p.y, head.x - p.x), .035 * (1 - far / (105 * scale)));
      }
    }
    // Le lanceur garde son centre dégagé : elle regarde devant elle pour tourner à temps.
    const ahead = 80 * scale, dx = (head.x + Math.cos(k.a) * ahead - width / 2) / 430, dy = (head.y + Math.sin(k.a) * ahead - height / 2) / 290;
    if (o.hub && Math.hypot(dx, dy) < 1) steer(Math.atan2(head.y - height / 2, head.x - width / 2 || .01), .07);
    const mx = Math.min(110, width / 6), my = Math.min(90, height / 6);
    if (head.x < mx || head.x > width - mx || head.y < my || head.y > height - my) steer(Math.atan2(height / 2 - head.y, width / 2 - head.x), .03);

    if (crumb) {
      const far = Math.hypot(crumb.x - head.x, crumb.y - head.y);
      if (far < 26) {
        rings.push({ x: crumb.x, y: crumb.y, at: t, reach: 70 });
        crumb = null;
      } else if (far < 420) { // Seulement les voisines : les autres traverseraient la carte du lanceur.
        steer(Math.atan2(crumb.y - head.y, crumb.x - head.x), .085);
        // Plus lente en approchant : elle tourne assez court pour l'attraper.
        v = k.v * (far > 130 ? 2.4 : 1.5);
      }
    } else if (hand) {
      const far = Math.hypot(head.x - hand.x, head.y - hand.y);
      if (far < 80) { steer(Math.atan2(head.y - hand.y, head.x - hand.x), .06); v *= 1.7; }
    }
    // Un corps ne se plie pas : le virage a un rayon, plus court pour attraper une miette.
    const most = v / ((crumb ? 42 : 78) * k.size * scale);
    k.a = was + Math.max(-most, Math.min(most, turn(was, k.a)));
    k.swim += .035 + .085 * v;
    k.trail.unshift({ x: head.x + Math.cos(k.a) * v, y: head.y + Math.sin(k.a) * v });
    let run = 0;
    for (let n = 1; n < k.trail.length; n++) {
      run += Math.hypot(k.trail[n]!.x - k.trail[n - 1]!.x, k.trail[n]!.y - k.trail[n - 1]!.y);
      if (run > long(k) + 8) { k.trail.length = n + 1; break; }
    }
  };

  /* ---------- Dessin ---------- */

  /** L'arête, tous les 4 px : la queue bat, la tête file droit. */
  const spine = (k: Koi): Bone[] => {
    const bones: Bone[] = [], length = long(k), body = length * BODY;
    let run = 0, next = 0;
    for (let n = 1; n < k.trail.length; n++) {
      const p = k.trail[n]!, q = k.trail[n - 1]!, step = Math.hypot(p.x - q.x, p.y - q.y) || 1e-6;
      for (; next <= run + step && next <= length; next += 4) {
        const f = (next - run) / step, all = next / length, sway = Math.sin(k.swim - all * 5.5) * all * all * 17 * k.size * scale;
        const tx = (p.x - q.x) / step, ty = (p.y - q.y) / step;
        bones.push({ x: q.x + tx * f * step - ty * sway, y: q.y + ty * f * step + tx * sway, tx, ty, u: next / body });
      }
      run += step;
    }
    // La direction suit l'arête ondulée, pas la trace.
    bones.forEach((b, n) => {
      const a = bones[Math.max(0, n - 2)]!, c = bones[Math.min(bones.length - 1, n + 2)]!, d = Math.hypot(c.x - a.x, c.y - a.y) || 1;
      b.tx = (c.x - a.x) / d;
      b.ty = (c.y - a.y) / d;
    });
    return bones;
  };

  const tiles = (k: Koi, bones: Bone[]): Map<number, Tile> => {
    const out = new Map<number, Tile>(), wide = GIRTH * k.size * scale;
    const around = (x: number, y: number, r: number, visit: (i: number, j: number, x: number, y: number) => void) => {
      for (let i = Math.floor((x - r) / SUB); i <= (x + r) / SUB; i++) for (let j = Math.floor((y - r) / SUB); j <= (y + r) / SUB; j++) visit(i, j, (i + .5) * SUB, (j + .5) * SUB);
    };
    for (const b of bones) {
      const t = (b.u - 1) / (1 / BODY - 1), tail = t > 0;
      const r = tail ? wide * (.25 + .85 * t ** .8) : wide * girth(b.u);
      around(b.x, b.y, r, (i, j, x, y) => {
        const d = Math.hypot(x - b.x, y - b.y), s = (y - b.y) * b.tx - (x - b.x) * b.ty;
        // La caudale : une tranche à la fois, échancrée au milieu.
        if (tail ? Math.abs(s) > r || Math.abs((x - b.x) * b.tx + (y - b.y) * b.ty) > 3.5 || Math.abs(s) < (t - .5) * r * .85 : d > r) return;
        const old = out.get(key(i, j));
        if (!old || (old.fin && !tail) || (old.fin === tail && d < old.d)) out.set(key(i, j), { i, j, u: b.u, q: s / r, d, fin: tail });
      });
    }
    // Pectorales, puis pelviennes : des ellipses en arrière du corps, qui battent doucement.
    for (const [at, size, back] of [[.27, 1, .75], [.6, .58, .95]] as const) {
      const b = bones.find(b => b.u >= at);
      if (!b) continue;
      for (const side of [-1, 1]) {
        const lean = back + .16 * Math.sin(k.swim * .5 + side), out1 = Math.cos(lean), out2 = Math.sin(lean);
        const ax = -b.ty * side * out1 + b.tx * out2, ay = b.tx * side * out1 + b.ty * out2;
        const root = wide * girth(at) * .75, reach = wide * .74 * size;
        const cx = b.x - b.ty * side * root + ax * reach, cy = b.y + b.tx * side * root + ay * reach;
        around(cx, cy, reach, (i, j, x, y) => {
          const along = (x - cx) * ax + (y - cy) * ay, across = (y - cy) * ax - (x - cx) * ay;
          if ((along / reach) ** 2 + (across / (reach * .52)) ** 2 < 1 && !out.has(key(i, j))) out.set(key(i, j), { i, j, u: at, q: side, d: 0, fin: true });
        });
      }
    }
    return out;
  };

  /** Presque effacé sur un titre, entier à 50 px de là. */
  const veil = (x: number, y: number) => {
    let a = 1;
    for (const r of titles) a = Math.min(a, .1 + Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)) / 50);
    return a;
  };

  /** Un carreau, moins le filet qui sépare deux cases. */
  const square = (i: number, j: number) => {
    const x = i * SUB, y = j * SUB, left = i & 1 ? 0 : 1, top = j & 1 ? 0 : 1;
    g.fillRect(x + left, y + top, SUB - left + (i & 1 ? 0 : .2), SUB - top + (j & 1 ? 0 : .2));
  };

  const draw = (k: Koi, dark: boolean) => {
    const bones = spine(k), body = tiles(k, bones), palette = DYES[dark ? "dark" : "light"];
    if (!dark) {
      g.fillStyle = "#26262c";
      for (const { i, j } of body.values()) if (!body.has(key(i + 2, j + 3))) { g.globalAlpha = .035 * veil(i * SUB, j * SUB); square(i + 2, j + 3); }
    }
    const full = new Map<number, { n: number; ink: string }>();
    for (const c of body.values()) {
      const tones = palette[c.fin ? (k.coat.base === "black" ? "white" : k.coat.base) : dye(k.coat, c.u, c.q)];
      // Le dos accroche la lumière, l'arête de la dorsale fait un trait sombre.
      const ridge = !c.fin && c.u > .36 && c.u < .7 && c.d < SUB * .55;
      const side = Math.abs(c.q) + (hash(c.i, c.j) - .5) * .3;
      g.fillStyle = tones[c.fin ? 1 : ridge || side > .74 ? 2 : side > .4 ? 1 : 0];
      g.globalAlpha = (c.fin ? .55 : .96) * veil(c.i * SUB, c.j * SUB);
      square(c.i, c.j);
      if (c.fin) continue;
      const cell = key(c.i >> 1, c.j >> 1), seen = full.get(cell);
      if (seen) seen.n++; else full.set(cell, { n: 1, ink: tones[3] });
    }
    for (const [cell, { n, ink }] of full) {
      if (n < 4) continue;
      const i = Math.round(cell / 10_000), j = cell - i * 10_000, r = hash(i, j);
      if (r > .8) continue;
      g.globalAlpha = .85 * veil(i * CELL, j * CELL);
      g.fillStyle = ink;
      g.fillText(CHARS[Math.floor(r / .8 * CHARS.length)]!, i * CELL + CELL / 2 + .5, j * CELL + CELL / 2 + 1);
    }
    const eye = bones.find(b => b.u >= .1);
    if (eye) for (const side of [-1, 1]) {
      const r = GIRTH * k.size * scale * girth(.1) * .72, x = eye.x - eye.ty * side * r, y = eye.y + eye.tx * side * r;
      g.globalAlpha = veil(x, y);
      g.fillStyle = dark ? "#0c0c0e" : k.coat.base === "black" ? "#101012" : "#2a2a2f";
      square(Math.floor(x / SUB), Math.floor(y / SUB));
    }
  };

  /** Ronds dans l'eau, sur la même grille que les carpes : une onde, et son écho. */
  const ripple = (t: number, dark: boolean) => {
    rings = rings.filter(r => t - r.at < 1300);
    g.fillStyle = dark ? "#5a5a61" : "#b9b8b3";
    for (const r of rings) for (const [late, strength] of [[0, .75], [260, .35]] as const) {
      const life = (t - r.at - late) / 1040;
      if (life <= 0 || life >= 1) continue;
      const radius = r.reach * (1 - (1 - life) ** 2), n = Math.ceil(radius / SUB) + 1, ci = Math.floor(r.x / SUB), cj = Math.floor(r.y / SUB);
      for (let i = ci - n; i <= ci + n; i++) for (let j = cj - n; j <= cj + n; j++) {
        if (Math.abs(Math.hypot(i - ci, j - cj) * SUB - radius) > SUB * .6) continue;
        g.globalAlpha = (1 - life) * strength * veil(i * SUB, j * SUB);
        square(i, j);
      }
    }
  };

  const paint = (t: number, move: boolean) => {
    const dark = o.dark(), excited = o.busy();
    if (t - looked > 500 || !move) { looked = t; titles = [...document.querySelectorAll("h1")].map(e => e.getBoundingClientRect()).filter(r => r.width); }
    g.clearRect(0, 0, width, height);
    pace += ((excited ? 3 : 1) - pace) * (excited ? .3 : .05);
    if (crumb && t - crumb.at > 7000) crumb = null;
    for (const k of school) {
      if (!k.trail.length) spawn(k);
      if (move) advance(k, t);
    }
    // De temps en temps, l'une d'elles vient gober en surface.
    if (move && t > gulp) {
      const head = school[Math.floor(hash(t, 1) * school.length)]!.trail[0]!;
      rings.push({ x: head.x, y: head.y, at: t, reach: 46 });
      gulp = t + 6000 + hash(t, 2) * 7000;
    }
    ripple(t, dark);
    g.font = "bold 9px Consolas,monospace";
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (const k of school) draw(k, dark);
    g.globalAlpha = 1;
  };

  /* ---------- D'une page et d'une taille à l'autre ---------- */

  const shift = (k: Koi, from: { width: number; height: number }) => {
    const head = k.trail[0];
    if (!head) return;
    const dx = head.x * (width / from.width - 1), dy = head.y * (height / from.height - 1);
    k.trail = k.trail.map(p => ({ x: p.x + dx, y: p.y + dy }));
  };

  const POND = "fabric.pond";
  const restore = () => {
    try {
      const s = JSON.parse(sessionStorage.getItem(POND) ?? "") as Saved;
      if (!(s.width > 0 && s.height > 0) || s.school.length !== school.length) return;
      school.forEach((k, n) => {
        const { a, swim, trail } = s.school[n]!;
        if (trail.length < 4) return;
        k.trail = Array.from({ length: trail.length >> 1 }, (_, i) => ({ x: trail[2 * i]!, y: trail[2 * i + 1]! }));
        shift(k, s);
        // Dans un outil elles nagent partout ; au lanceur, pas derrière la liste.
        if (o.hub && Math.hypot((k.trail[0]!.x - width / 2) / 400, (k.trail[0]!.y - height / 2) / 250) < 1) { k.trail = []; return; }
        k.a = a;
        k.swim = swim;
      });
    } catch { /* première page, ou stockage refusé : chacune part de sa place */ }
  };
  const keep = () => {
    const round = (v: number) => Math.round(v * 10) / 10;
    const s: Saved = { width, height, school: school.map(k => ({ a: k.a, swim: k.swim, trail: k.trail.flatMap(p => [round(p.x), round(p.y)]) })) };
    try { sessionStorage.setItem(POND, JSON.stringify(s)); } catch { /* rien à retenir */ }
  };

  const measure = () => {
    width = innerWidth;
    height = innerHeight;
    // Une petite fenêtre a de plus petites carpes.
    scale = Math.min(1, Math.max(.7, Math.min(width / 1200, height / 700)));
  };
  const resize = () => {
    const ratio = devicePixelRatio || 1, before = { width, height };
    measure();
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    // Chaque carpe garde sa place dans la fenêtre, d'un seul bloc.
    if (before.width) for (const k of school) shift(k, before);
    paint(performance.now(), false);
  };
  addEventListener("resize", resize);
  measure();
  restore();
  resize();
  const redraw = () => paint(performance.now(), false);
  if (o.still) return redraw;

  addEventListener("pagehide", keep);
  const water = (e: Event) => { const on = e.target as Element; return on === document.documentElement || on === document.body || on.id === "term" || on.id === "app"; };
  // Seulement sur l'eau : un geste dans l'interface ne la trouble pas.
  addEventListener("pointermove", e => { hand = water(e) ? { x: e.clientX, y: e.clientY } : null; }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => { hand = null; });
  addEventListener("pointerdown", e => {
    if (e.button || !water(e)) return;
    const at = performance.now();
    crumb = { x: e.clientX, y: e.clientY, at };
    rings.push({ x: e.clientX, y: e.clientY, at, reach: 130 });
  });
  // 30 images par seconde suffisent, et laissent le processeur aux outils. Bassin masqué (CMOS, MIPS) : rien à dessiner.
  let last = 0;
  const frame = (t: number) => {
    requestAnimationFrame(frame);
    if (t - last < 32 || !canvas.offsetWidth) return;
    last = t;
    paint(t, true);
  };
  requestAnimationFrame(frame);
  return redraw;
}
