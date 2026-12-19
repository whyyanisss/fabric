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
interface Koi { fx: number; fy: number; a: number; v: number; p: number; kind: number; trail: Point[] }
interface Cell { i: number; j: number; koi: number; run: number; soft: boolean }

const hash = (i: number, j: number) => { const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return n - Math.floor(n); };

function pond(canvas: HTMLCanvasElement): void {
  const g = canvas.getContext("2d");
  if (!g) return;
  let width = 0, height = 0;
  const school: Koi[] = ([[.12, .22, 1.2], [.84, .28, 2.6], [.16, .74, -.5], [.8, .8, -2.3], [.5, .94, 3.3]] as const)
    .map(([fx, fy, a], n) => ({ fx, fy, a, v: 1.1 + .14 * n, p: n * 2.3, kind: n, trail: [] }));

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

  const advance = (k: Koi, t: number, excited: boolean) => {
    const head = k.trail[0]!;
    k.a += Math.sin(t * .0006 + k.p * 3) * .022 + Math.sin(t * .0017 + k.p) * .012;
    let want: number | null = null, force = 0;
    // Le lanceur garde son centre dégagé.
    const dx = (head.x - width / 2) / 360, dy = (head.y - height / 2) / 220;
    if (isHub && Math.hypot(dx, dy) < 1) { want = Math.atan2(dy, dx || .01); force = .04; }
    const mx = Math.min(110, width / 6), my = Math.min(90, height / 6);
    if (head.x < mx || head.x > width - mx || head.y < my || head.y > height - my) { want = Math.atan2(height / 2 - head.y, width / 2 - head.x); force = .03; }
    if (want !== null) k.a += Math.atan2(Math.sin(want - k.a), Math.cos(want - k.a)) * force;
    const v = k.v * (excited ? 3 : 1);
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
    let run = 0, next = 0;
    for (let n = 1; n < k.trail.length; n++) {
      const p = k.trail[n]!, q = k.trail[n - 1]!, step = Math.hypot(p.x - q.x, p.y - q.y) || 1;
      run += step;
      if (run < next) continue;
      next += 6;
      const u = run / LENGTH, nx = -(p.y - q.y) / step, ny = (p.x - q.x) / step;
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

  const paint = (t: number, move: boolean) => {
    const dark = root.dataset.theme === "dark";
    const palette = kinds(dark);
    const excited = root.classList.contains("busy");
    const cells = new Map<number, Cell>();
    g.clearRect(0, 0, width, height);
    for (const k of school) {
      if (!k.trail.length) spawn(k);
      if (move) advance(k, t, excited);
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

  const resize = () => {
    const ratio = devicePixelRatio || 1;
    width = innerWidth;
    height = innerHeight;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    for (const k of school) k.trail = [];
    paint(0, false);
  };
  addEventListener("resize", resize);
  resize();
  redraw = () => paint(performance.now(), false);

  if (still) return;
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
    apply();
  };
  document.body.prepend(canvas);
  document.body.append(button);
  apply();
  pond(canvas);
});
