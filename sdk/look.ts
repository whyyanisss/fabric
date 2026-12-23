/**
 * Apparence commune à toutes les pages de Fabric : thème clair ou sombre (celui du système tant qu'on n'a pas choisi),
 * bouton pour en changer, et bassin de carpes en caractères derrière l'interface. Chargé en tête de chaque page par
 * scripts/build.mjs, avant les feuilles de style, pour éviter un éclair de la mauvaise couleur.
 */

type Theme = "light" | "dark";

const KEY = "fabric.theme";
const root = document.documentElement;
const system = matchMedia("(prefers-color-scheme: dark)");
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const isHub = !location.pathname.includes("/tools/");

const saved = (): Theme | null => {
  try { const t = localStorage.getItem(KEY); return t === "light" || t === "dark" ? t : null; }
  catch { return null; }
};
const current = (): Theme => saved() ?? (system.matches ? "dark" : "light");

let button: HTMLButtonElement | null = null;
let redraw = () => {};

function apply(): void {
  const theme = current();
  root.dataset.theme = theme;
  // Icône de la fenêtre et de la barre des tâches : claire ou sombre, comme la page.
  const icon = document.querySelector<HTMLLinkElement>("link[rel=icon][data-dark]");
  if (icon) {
    icon.dataset.light ??= icon.getAttribute("href")!;
    icon.setAttribute("href", icon.dataset[theme]!);
  }
  // SPEC choisit ses couleurs d'après la classe que VS Code mettrait sur <body>.
  const body = document.body;
  if (body?.classList.contains("vscode-dark") || body?.classList.contains("vscode-light")) {
    body.classList.toggle("vscode-dark", theme === "dark");
    body.classList.toggle("vscode-light", theme === "light");
  }
  if (button) {
    const next = theme === "dark" ? "Thème clair" : "Thème sombre";
    button.textContent = theme === "dark" ? "☀" : "☾";
    button.title = next;
    button.setAttribute("aria-label", next);
  }
  redraw();
}

/* ---------- Bassin : le corps de chaque carpe suit la trace de sa tête ---------- */

const CELL = 13, LENGTH = 230;
const CHARS = "tXS%#8@$;o:";

/** [fond, taches, part de taches] par variété : Kohaku, Ogon, Sanke, Showa, Tancho. */
type Kind = [string[], string[], number];
function kinds(dark: boolean): Kind[] {
  const white = dark ? ["#4a4a50", "#5a5a61", "#3a3a40"] : ["#d3d2ce", "#c2c1bd", "#e3e2de"];
  const red = ["#c4533a", "#d9684a"];
  return [
    [white, red, .45],
    [["#c79a2b", "#b58a1f", "#d8ae45"], ["#9a7618", "#a9821c"], .3],
    [white, [dark ? "#8e3d2c" : "#3c3c41", "#c4533a"], .4],
    [["#57575d", "#6e6e74", dark ? "#85858d" : "#3c3c41"], ["#c4533a", white[1]!], .3],
    [white, red, 0]
  ];
}

interface Point { x: number; y: number }
interface Koi { fx: number; fy: number; a: number; v: number; p: number; kind: number; trail: Point[]; swim: number }
interface Ring extends Point { at: number; reach: number }
/** Le banc au moment de quitter une page : la suivante le reprend au même endroit. */
interface Saved { width: number; height: number; school: { a: number; swim: number; trail: number[] }[] }
interface Cell { i: number; j: number; koi: number; run: number; soft: boolean }

const hash = (i: number, j: number) => { const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return n - Math.floor(n); };

function pond(canvas: HTMLCanvasElement): void {
  const g = canvas.getContext("2d");
  if (!g) return;
  let width = 0, height = 0;
  const school: Koi[] = ([[.12, .22, 1.2], [.84, .28, 2.6], [.16, .74, -.5], [.8, .8, -2.3], [.5, .94, 3.3]] as const)
    .map(([fx, fy, a], n) => ({ fx, fy, a, v: 1.1 + .14 * n, p: n * 2.3, kind: n, trail: [], swim: n }));
  /** Allure du banc : elle monte d'un coup et retombe doucement. */
  let pace = 1;
  /** Miette jetée d'un clic sur l'eau : les carpes y viennent. */
  let crumb: (Point & { at: number }) | null = null;
  let rings: Ring[] = [];

  const spawn = (k: Koi) => {
    let x = k.fx * width, y = k.fy * height, a = k.a + Math.PI;
    k.trail = [];
    for (let n = 0; n <= LENGTH / 2; n++) {
      k.trail.push({ x, y });
      a += Math.sin(n * .045 + k.p) * .028;
      x += Math.cos(a) * 2;
      y += Math.sin(a) * 2;
    }
  };

  const advance = (k: Koi, t: number) => {
    const head = k.trail[0]!;
    k.a += Math.sin(t * .0006 + k.p * 3) * .022 + Math.sin(t * .0017 + k.p) * .012;
    let want: number | null = null, force = 0;
    // Le lanceur garde son centre dégagé.
    const dx = (head.x - width / 2) / 360, dy = (head.y - height / 2) / 220;
    if (isHub && Math.hypot(dx, dy) < 1) { want = Math.atan2(dy, dx || .01); force = .04; }
    const mx = Math.min(110, width / 6), my = Math.min(90, height / 6);
    if (head.x < mx || head.x > width - mx || head.y < my || head.y > height - my) { want = Math.atan2(height / 2 - head.y, width / 2 - head.x); force = .03; }
    if (want !== null) k.a += Math.atan2(Math.sin(want - k.a), Math.cos(want - k.a)) * force;
    let v = k.v * pace;
    // Seulement les voisines : les autres traverseraient la carte du lanceur.
    if (crumb && Math.hypot(crumb.x - head.x, crumb.y - head.y) < 380) {
      const far = Math.hypot(crumb.x - head.x, crumb.y - head.y);
      if (far < 26) {
        rings.push({ x: crumb.x, y: crumb.y, at: t, reach: 70 });
        crumb = null;
      } else {
        want = Math.atan2(crumb.y - head.y, crumb.x - head.x);
        force = .085;
        // Plus lente en approchant : elle tourne assez court pour l'attraper.
        v *= far > 130 ? 2.4 : 1.5;
      }
    }
    k.trail.unshift({ x: head.x + Math.cos(k.a) * v, y: head.y + Math.sin(k.a) * v });
    let run = 0;
    for (let n = 1; n < k.trail.length; n++) {
      run += Math.hypot(k.trail[n]!.x - k.trail[n - 1]!.x, k.trail[n]!.y - k.trail[n - 1]!.y);
      if (run > LENGTH) { k.trail.length = n + 1; break; }
    }
  };

  const put = (cells: Map<number, Cell>, x: number, y: number, koi: number, run: number, soft: boolean) => {
    const i = Math.floor(x / CELL), j = Math.floor(y / CELL), key = i * 10_000 + j;
    if (!soft || !cells.has(key)) cells.set(key, { i, j, koi, run, soft });
  };

  const shape = (k: Koi, cells: Map<number, Cell>) => {
    // La queue bat, la tête file droit.
    const wave = (u: number) => Math.sin(k.swim - u * 6) * u * u * 13;
    let run = 0, next = 0;
    for (let n = 1; n < k.trail.length; n++) {
      let p = k.trail[n]!, q = k.trail[n - 1]!;
      const step = Math.hypot(p.x - q.x, p.y - q.y) || 1;
      run += step;
      if (run < next) continue;
      next += 6;
      const u = run / LENGTH, nx = -(p.y - q.y) / step, ny = (p.x - q.x) / step, sway = wave(u);
      p = { x: p.x + nx * sway, y: p.y + ny * sway };
      q = { x: q.x + nx * sway, y: q.y + ny * sway };
      const r = u < .12 ? 10 + u * 90 : u < .82 ? 21 * (1 - (u - .12) / .82) + 4 : 5;
      for (let i = -r; i <= r; i += CELL * .7) for (let j = -r; j <= r; j += CELL * .7)
        if (i * i + j * j <= r * r) put(cells, p.x + i, p.y + j, k.kind, run, false);
      if (u > .22 && u < .34) for (const side of [-1, 1]) for (let f = r; f < r + 26; f += 7) {
        const back = (f - r) * .8;
        put(cells, p.x + nx * side * f - (q.x - p.x) / step * back, p.y + ny * side * f - (q.y - p.y) / step * back, k.kind, run, true);
      }
      if (u > .84) for (const side of [-1, -.5, .5, 1]) put(cells, p.x + nx * side * (u - .84) * 190, p.y + ny * side * (u - .84) * 190, k.kind, run, true);
    }
  };

  /** Ronds dans l'eau, sur la même grille que les carpes. */
  const ripple = (t: number, dark: boolean) => {
    rings = rings.filter(r => t - r.at < 900);
    g.fillStyle = dark ? "#5a5a61" : "#b9b8b3";
    for (const r of rings) {
      const life = Math.max(0, (t - r.at) / 900), radius = r.reach * (1 - (1 - life) ** 2), n = Math.ceil(radius / CELL) + 1;
      const ci = Math.floor(r.x / CELL), cj = Math.floor(r.y / CELL);
      g.globalAlpha = (1 - life) * .8;
      for (let i = ci - n; i <= ci + n; i++) for (let j = cj - n; j <= cj + n; j++)
        if (Math.abs(Math.hypot(i - ci, j - cj) * CELL - radius) < CELL * .55) g.fillRect(i * CELL + 1, j * CELL + 1, CELL - 1.5, CELL - 1.5);
    }
    g.globalAlpha = 1;
  };

  const paint = (t: number, move: boolean) => {
    const dark = root.dataset.theme === "dark";
    const palette = kinds(dark);
    const excited = root.classList.contains("busy");
    const cells = new Map<number, Cell>();
    g.clearRect(0, 0, width, height);
    pace += ((excited ? 3 : 1) - pace) * (excited ? .3 : .05);
    if (crumb && t - crumb.at > 7000) crumb = null;
    ripple(t, dark);
    for (const k of school) {
      if (!k.trail.length) spawn(k);
      if (move) { advance(k, t); k.swim += .13 * (crumb ? 2 : pace); }
      shape(k, cells);
    }
    g.font = "bold 10px Consolas,monospace";
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (const { i, j, koi, run, soft } of cells.values()) {
      const [base, spot, share] = palette[koi]!;
      const r = hash((i * 7 + j * 13) % 97, koi * 31 + i - j);
      let colour = hash(Math.floor(run / CELL) >> 2, koi * 17 + ((i + j) & 6)) < share ? spot[r > .5 ? 1 : 0]! : base[Math.floor(r * base.length)]!;
      if (koi === 4 && run > 12 && run < 46) colour = spot[0]!; // Tancho : la tache ronde sur la tête.
      g.globalAlpha = soft ? .45 : .92;
      g.fillStyle = colour;
      g.fillRect(i * CELL + 1, j * CELL + 1, CELL - 1.5, CELL - 1.5);
      g.fillStyle = r > .55 ? (dark ? "#e8e8e6" : "#fff") : (dark ? "#141416" : "#3f3f45");
      g.fillText(CHARS[Math.floor(hash(i + koi, j) * CHARS.length)]!, i * CELL + CELL / 2 + .5, j * CELL + CELL / 2 + 1);
    }
    g.globalAlpha = 1;
  };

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
        if (isHub && Math.hypot((k.trail[0]!.x - width / 2) / 360, (k.trail[0]!.y - height / 2) / 220) < 1) { k.trail = []; return; }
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

  const resize = () => {
    const ratio = devicePixelRatio || 1, before = { width, height };
    width = innerWidth;
    height = innerHeight;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    // Chaque carpe garde sa place dans la fenêtre, d'un seul bloc.
    if (before.width) for (const k of school) shift(k, before);
    paint(performance.now(), false);
  };
  addEventListener("resize", resize);
  width = innerWidth;
  height = innerHeight;
  restore();
  resize();
  redraw = () => paint(performance.now(), false);

  if (still) return;
  addEventListener("pagehide", keep);
  // Seulement sur l'eau : un clic dans l'interface ne la trouble pas.
  addEventListener("pointerdown", e => {
    const on = e.target as Element;
    if (e.button || !(on === root || on === document.body || on.id === "term" || on.id === "app")) return;
    const at = performance.now();
    crumb = { x: e.clientX, y: e.clientY, at };
    rings.push({ x: e.clientX, y: e.clientY, at, reach: 130 });
  });
  // 30 images par seconde suffisent, et laissent le processeur aux outils.
  let last = 0;
  const frame = (t: number) => {
    requestAnimationFrame(frame);
    if (t - last < 32) return;
    last = t;
    paint(t, true);
  };
  requestAnimationFrame(frame);
}

/** Change de thème : le nouveau s'étend en rond depuis le bouton. */
function flip(from: HTMLElement): void {
  if (still || !document.startViewTransition) { apply(); return; }
  const r = from.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  root.classList.add("flip");
  const change = document.startViewTransition(apply);
  change.ready.then(() => root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${reach}px at ${x}px ${y}px)`] },
    { duration: 420, easing: "cubic-bezier(.4,0,.2,1)", pseudoElement: "::view-transition-new(root)" })).catch(() => { /* fenêtre masquée : le thème est déjà changé */ });
  void change.finished.finally(() => root.classList.remove("flip"));
}

// Arrivée des blocs (motion.css) : une fois par page, sans rejouer quand un panneau se rouvre.
root.classList.add("enter");
addEventListener("load", () => setTimeout(() => root.classList.remove("enter"), 1200));

apply();
system.addEventListener("change", apply);
addEventListener("storage", e => { if (e.key === KEY) apply(); });
addEventListener("DOMContentLoaded", () => {
  const canvas = document.createElement("canvas");
  canvas.id = "pond";
  canvas.setAttribute("aria-hidden", "true");
  button = document.createElement("button");
  button.id = "theme";
  button.type = "button";
  button.onclick = () => {
    try { localStorage.setItem(KEY, current() === "dark" ? "light" : "dark"); } catch { /* stockage refusé : rien à retenir */ }
    flip(button!);
  };
  document.body.prepend(canvas);
  document.body.append(button);
  apply();
  pond(canvas);
});
