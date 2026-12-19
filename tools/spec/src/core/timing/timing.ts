import { textScale } from "../text/styles.ts";
import type { Id, SpecObject } from "../model/types.ts";
import { newId } from "../model/ids.ts";
import type { FontKey, FontSet } from "../text/fonts.ts";
import type { TextFragment } from "../text/layout.ts";
import { PT_MM } from "../text/styles.ts";
import type { ScenePath } from "../shapes/shapes.ts";

/**
 * Chronogrammes (jalon J16) : horloges, signaux logiques et bus avec valeurs, dans la notation de WaveDrom (un
 * caractère par cycle) pour qu'un chronogramme WaveDrom se recopie tel quel.
 *
 *   p n P N  horloge (front montant / descendant en début de cycle)     0 l L  niveau bas      1 h H  niveau haut
 *   x        inconnu (hachuré)          z  haute impédance (trait au milieu)          = 2…9  valeur de bus (`data`)
 *   .        prolonge le cycle précédent                                        |  coupure (le cycle continue)
 */

export interface TimingSignal { name: string; wave: string; data?: string[] }
export interface TimingProps {
  signals: TimingSignal[];
  /** Largeur d'un cycle (mm). */
  cycleW?: number;
  /** Traits verticaux pointillés à chaque cycle. */
  grid?: boolean;
  /** Numéros des cycles au-dessus. */
  numbers?: boolean;
}
export const timingProps = (o: { props: Record<string, unknown> }) => o.props as unknown as TimingProps;

export const ROW_H = 7;
const AMP = 1.6, SLEW = 0.7, NAME_FONT: FontKey = "sans-regular", NAME_SIZE = 8 * PT_MM, DATA_FONT: FontKey = "mono-regular", DATA_SIZE = 6.5 * PT_MM;
const INK = "#111827", LINE = 0.3, NUM_H = 4;
/** Fond des valeurs de bus selon le caractère (comme WaveDrom : = et 2 blancs, 3 jaune, 4 orange, 5 bleu…). */
const BUS_FILL: Record<string, string> = { "=": "#FFFFFF", "2": "#FFFFFF", "3": "#FEF9C3", "4": "#FFEDD5", "5": "#DBEAFE", "6": "#DCFCE7", "7": "#F3E8FF", "8": "#FCE7F3", "9": "#E0F2FE" };
const WAVE_CHARS = /^[pnPNlLhH01xzXZ=2-9.|ud]*$/;

export const SAMPLE_TIMING: TimingSignal[] = [
  { name: "clk", wave: "p........" },
  { name: "rst_n", wave: "01......." },
  { name: "valid", wave: "0.1..0.1." },
  { name: "data", wave: "x.3.4.x5.", data: ["A5", "3C", "7F"] },
  { name: "ready", wave: "1...0.1.." }
];

const f = (n: number) => +n.toFixed(3);
const width = (fonts: FontSet, key: FontKey, size: number, s: string) => (fonts[key].advance(s) / fonts[key].unitsPerEm) * size;

export const cyclesOf = (p: TimingProps) => Math.max(1, ...p.signals.map(s => s.wave.length));
const nameWidth = (p: TimingProps, fonts: FontSet) => Math.ceil(Math.max(8, ...p.signals.map(s => width(fonts, NAME_FONT, NAME_SIZE, s.name))) + 4);

/** Taille du chronogramme : colonne des noms + cycles × largeur, une rangée par signal. */
export function timingSize(p: TimingProps, fonts: FontSet): { w: number; h: number; nameW: number } {
  const nameW = nameWidth(p, fonts);
  return { w: f(nameW + cyclesOf(p) * (p.cycleW ?? 8) + 1), h: f(p.signals.length * ROW_H + (p.numbers ? NUM_H : 0) + 1), nameW };
}

export function fitTiming(o: SpecObject, fonts: FontSet): void {
  const s = timingSize(timingProps(o), fonts);
  o.w = f(s.w * textScale(o)); o.h = f(s.h * textScale(o));
}

export function createTiming(page: Id, x: number, y: number, fonts: FontSet, signals: TimingSignal[] = SAMPLE_TIMING): SpecObject {
  const o: SpecObject = { id: newId("o"), page, type: "timing", x, y, w: 0, h: 0, rot: 0, locked: false, hidden: false, group: null, props: { signals: structuredClone(signals), cycleW: 8, grid: true }, style: {} };
  fitTiming(o, fonts);
  return o;
}

/* ---------- Lecture de la forme d'onde ---------- */

type Kind = "hi" | "lo" | "z" | "x" | "data" | "clk";
interface Region { kind: Kind; from: number; to: number; ch: string; label?: string; gaps: number[] }

/** Forme d'onde → régions (un « . » prolonge, une horloge forme une région par cycle). */
export function regions(s: TimingSignal): Region[] {
  const out: Region[] = [];
  let di = 0;
  for (let i = 0; i < s.wave.length; i++) {
    const c = s.wave[i]!;
    const last = out[out.length - 1];
    if (c === "." || c === "|") {
      if (!last) continue;
      if (c === "|") last.gaps.push(i);
      if (last.kind === "clk") out.push({ ...last, from: i, to: i + 1, gaps: c === "|" ? [i] : [] });
      else last.to = i + 1;
      continue;
    }
    const kind: Kind = "pnPN".includes(c) ? "clk" : "1hHu".includes(c) ? "hi" : "0lLd".includes(c) ? "lo" : "zZ".includes(c) ? "z" : "xX".includes(c) ? "x" : "data";
    out.push({ kind, from: i, to: i + 1, ch: c, gaps: [], ...(kind === "data" ? { label: s.data?.[di++] ?? "" } : {}) });
  }
  return out;
}

/* ---------- Scène ---------- */

const stroke = (d: string, w = LINE, color = INK, dash: number[] | null = null): ScenePath => ({ d, fill: null, fillOpacity: 1, stroke: color, width: w, dash, cap: "round", opacity: 1 });
const fill = (d: string, color: string): ScenePath => ({ d, fill: color, fillOpacity: 1, stroke: null, width: 0, dash: null, cap: "butt", opacity: 1 });

export function timingScene(o: SpecObject, fonts: FontSet): { paths: ScenePath[]; fragments: TextFragment[]; height: number } {
  const p = timingProps(o), cw = p.cycleW ?? 8, n = cyclesOf(p), { nameW } = timingSize(p, fonts);
  const paths: ScenePath[] = [], fragments: TextFragment[] = [];
  const top0 = p.numbers ? NUM_H : 0;
  const X = (c: number) => nameW + c * cw;
  // Grille et numéros de cycles
  if (p.grid) {
    let d = "";
    for (let c = 0; c <= n; c++) d += `M${f(X(c))} ${f(top0)}L${f(X(c))} ${f(top0 + p.signals.length * ROW_H)}`;
    paths.push(stroke(d, 0.15, "#CBD5E1", [0.6, 0.8]));
  }
  if (p.numbers) for (let c = 0; c < n; c++) {
    const t = String(c), s = 5.5 * PT_MM;
    fragments.push({ text: t, font: NAME_FONT, size: s, color: "#94A3B8", x: X(c) + cw / 2 - width(fonts, NAME_FONT, s, t) / 2, y: NUM_H - 1.2 });
  }
  const m = fonts[NAME_FONT], asc = m.ascent / m.unitsPerEm;
  p.signals.forEach((s, row) => {
    const top = top0 + row * ROW_H, mid = top + ROW_H / 2, hi = mid - AMP, lo = mid + AMP;
    if (s.name) fragments.push({ text: s.name, font: NAME_FONT, size: NAME_SIZE, color: INK, x: 1, y: mid + (asc * NAME_SIZE) * 0.36 });
    const rs = regions(s);
    const yOf = (r: Region) => (r.kind === "hi" ? hi : r.kind === "lo" ? lo : mid);
    const level = (r: Region | undefined) => !!r && (r.kind === "hi" || r.kind === "lo" || r.kind === "z");
    let d = "";
    rs.forEach((r, i) => {
      const x0 = X(r.from), x1 = X(r.to), prev = rs[i - 1], next = rs[i + 1];
      if (r.kind === "clk") {
        const pos = r.ch === "p" || r.ch === "P", a = pos ? lo : hi, b = pos ? hi : lo, xm = (x0 + x1) / 2;
        d += `M${f(x0)} ${f(a)}L${f(x0)} ${f(b)}L${f(xm)} ${f(b)}L${f(xm)} ${f(a)}L${f(x1)} ${f(a)}`;
        if (r.ch === "P" || r.ch === "N") { const ay = (a + b) / 2, k = 0.6 * (pos ? -1 : 1); d += `M${f(x0 - 0.5)} ${f(ay - k)}L${f(x0)} ${f(ay + k * 0.2)}L${f(x0 + 0.5)} ${f(ay - k)}`; }
        return;
      }
      if (level(r)) {
        // Entrée : depuis la fin de la région précédente (pente) ; sortie : jusqu'à la suivante.
        const y = yOf(r);
        const sx = prev ? x0 + SLEW / 2 : x0, ex = next ? x1 - SLEW / 2 : x1;
        if (prev && (level(prev) || prev.kind === "clk")) d += `M${f(x0 - SLEW / 2)} ${f(prev.kind === "clk" ? (prev.ch === "p" || prev.ch === "P" ? lo : hi) : yOf(prev))}L${f(sx)} ${f(y)}`;
        else if (prev) d += `M${f(x0)} ${f(mid)}L${f(sx)} ${f(y)}`;
        d += `M${f(sx)} ${f(y)}L${f(ex)} ${f(y)}`;
        if (next && !level(next) && next.kind !== "clk") d += `L${f(x1)} ${f(mid)}`;
        if (r.kind === "z") paths.push(stroke(`M${f(sx)} ${f(y)}L${f(ex)} ${f(y)}`, LINE, "#2563EB"));
        return;
      }
      // Bus et inconnu : hexagone (les hexagones voisins se croisent en X).
      const l = prev ? x0 : x0 - SLEW, rr = next ? x1 : x1 + SLEW;
      const hex = `M${f(l)} ${f(mid)}L${f(l + SLEW)} ${f(hi)}L${f(rr - SLEW)} ${f(hi)}L${f(rr)} ${f(mid)}L${f(rr - SLEW)} ${f(lo)}L${f(l + SLEW)} ${f(lo)}Z`;
      if (r.kind === "x") {
        paths.push(fill(hex, "#F3F4F6"));
        let h = "";
        // Hachures à 45° découpées dans la partie rectangulaire [xa, xb] de l'hexagone.
        const xa = l + SLEW, xb = rr - SLEW, H = lo - hi;
        for (let x = xa + 0.9; x < xb + H; x += 1.2) {
          const x0 = Math.min(x, xb), y0 = hi + (x - x0), x1 = Math.max(x - H, xa), y1 = hi + (x - x1);
          if (x0 - x1 > 0.05) h += `M${f(x0)} ${f(y0)}L${f(x1)} ${f(y1)}`;
        }
        if (h) paths.push(stroke(h, 0.15, "#9CA3AF"));
      } else paths.push(fill(hex, BUS_FILL[r.ch] ?? "#FFFFFF"));
      paths.push(stroke(hex));
      if (r.label) {
        const room = rr - l - 2 * SLEW - 0.6, tw = width(fonts, DATA_FONT, DATA_SIZE, r.label);
        const size = tw > room ? Math.max(DATA_SIZE * 0.6, DATA_SIZE * room / tw) : DATA_SIZE;
        const dm = fonts[DATA_FONT], da = dm.ascent / dm.unitsPerEm;
        fragments.push({ text: r.label, font: DATA_FONT, size, color: INK, x: (l + rr) / 2 - width(fonts, DATA_FONT, size, r.label) / 2, y: mid + da * size * 0.36 });
      }
    });
    if (d) paths.push(stroke(d));
    // Coupures « | » : deux traits obliques sur fond blanc au milieu du cycle.
    for (const r of rs) for (const g of r.gaps) {
      const x = X(g) + cw / 2;
      paths.push(fill(`M${f(x - 0.9)} ${f(lo + 0.8)}L${f(x + 0.1)} ${f(hi - 0.8)}L${f(x + 0.9)} ${f(hi - 0.8)}L${f(x - 0.1)} ${f(lo + 0.8)}Z`, "#FFFFFF"));
      paths.push(stroke(`M${f(x - 0.9)} ${f(lo + 0.8)}L${f(x + 0.1)} ${f(hi - 0.8)}M${f(x - 0.1)} ${f(lo + 0.8)}L${f(x + 0.9)} ${f(hi - 0.8)}`, 0.2));
    }
  });
  return { paths, fragments, height: timingSize(p, fonts).h };
}

/* ---------- Texte du panneau et WaveDrom ---------- */

/** « nom | forme | valeurs » par ligne ; une ligne vide = rangée vide. */
export function signalsToText(signals: TimingSignal[]): string {
  const w = Math.max(4, ...signals.map(s => s.name.length));
  return signals.map(s => (s.name || s.wave ? `${s.name.padEnd(w)} | ${s.wave}${s.data?.length ? ` | ${s.data.join(" ")}` : ""}` : "")).join("\n");
}

export function textToSignals(text: string): TimingSignal[] {
  return text.split(/\r?\n/).map(line => {
    if (!line.trim()) return { name: "", wave: "" };
    const [name = "", wave = "", data = ""] = line.split("|").map(s => s.trim());
    const d = data.split(/\s+/).filter(Boolean);
    return { name, wave: wave.replace(/\s+/g, ""), ...(d.length ? { data: d } : {}) };
  });
}

/**
 * JSON de WaveDrom (souvent écrit en JSON5 : clés sans guillemets, apostrophes, virgules finales) → signaux.
 * Les groupes `["nom", {…}, …]` sont aplatis ; `{}` donne une rangée vide.
 */
export function parseWaveDrom(src: string): TimingSignal[] {
  const json = src
    .replace(/\/\/[^\n]*/g, "")
    .replace(/'((?:[^'\\]|\\.)*)'/g, (_, s: string) => JSON.stringify(s.replace(/\\'/g, "'")))
    .replace(/([{,]\s*)([A-Za-z_]\w*)\s*:/g, '$1"$2":')
    .replace(/,\s*([}\]])/g, "$1");
  const root = JSON.parse(json) as { signal?: unknown[] };
  const out: TimingSignal[] = [];
  const walk = (items: unknown[]) => {
    for (const it of items) {
      if (Array.isArray(it)) { walk(it.slice(typeof it[0] === "string" ? 1 : 0)); continue; }
      if (!it || typeof it !== "object") continue;
      const s = it as { name?: unknown; wave?: unknown; data?: unknown };
      const data = typeof s.data === "string" ? s.data.split(/\s+/).filter(Boolean) : Array.isArray(s.data) ? s.data.map(String) : undefined;
      out.push({ name: String(s.name ?? ""), wave: String(s.wave ?? "").replace(/[^pnPNlLhH01xzXZ=2-9.|ud]/g, "."), ...(data?.length ? { data } : {}) });
    }
  };
  if (!Array.isArray(root.signal)) throw new Error("WaveDrom : clé « signal » attendue");
  walk(root.signal);
  return out;
}

export function validateTiming(o: { props: Record<string, unknown> }, path: string): string[] {
  const e: string[] = [], p = o.props;
  if (!Array.isArray(p.signals)) return [`${path}.props.signals : liste attendue`];
  (p.signals as Record<string, unknown>[]).forEach((s, i) => {
    const sp = `${path}.props.signals[${i}]`;
    if (!s || typeof s !== "object") return void e.push(`${sp} : objet attendu`);
    if (typeof s.name !== "string") e.push(`${sp}.name : texte attendu`);
    if (typeof s.wave !== "string" || !WAVE_CHARS.test(s.wave) || s.wave.length > 512) e.push(`${sp}.wave : forme d'onde attendue (p n 0 1 x z = 2-9 . |)`);
    if (s.data !== undefined && (!Array.isArray(s.data) || !s.data.every(v => typeof v === "string"))) e.push(`${sp}.data : liste de textes attendue`);
  });
  if (p.cycleW !== undefined && (typeof p.cycleW !== "number" || p.cycleW < 2 || p.cycleW > 60)) e.push(`${path}.props.cycleW : largeur de 2 à 60 mm attendue`);
  for (const k of ["grid", "numbers"]) if (p[k] !== undefined && typeof p[k] !== "boolean") e.push(`${path}.props.${k} : booléen attendu`);
  return e;
}

/* ---------- Édition visuelle (cycle par cycle) ---------- */

/** Valeur d'un cycle : caractère résolu (jamais « . »), valeur de bus, prolongation de la région précédente. */
export interface Cycle { ch: string; label?: string; cont: boolean; gap?: boolean }
const isData = (c: string) => c === "=" || /[2-9]/.test(c);
const isClock = (c: string) => "pnPN".includes(c);

/** Forme d'onde → un élément par cycle (sur `n` cycles : au-delà, le dernier état se prolonge). */
export function expandWave(s: TimingSignal, n: number): Cycle[] {
  const out: Cycle[] = [];
  let di = 0, prev: Cycle | null = null;
  for (let i = 0; i < n; i++) {
    const c = s.wave[i] ?? ".";
    let cell: Cycle;
    if (c === "." || c === "|") cell = prev ? { ch: prev.ch, ...(prev.label !== undefined ? { label: prev.label } : {}), cont: true, ...(c === "|" ? { gap: true } : {}) } : { ch: "x", cont: false };
    else cell = { ch: c, ...(isData(c) ? { label: s.data?.[di++] ?? "" } : {}), cont: false };
    out.push(cell);
    prev = cell;
  }
  return out;
}

/** Cycles → forme d'onde compacte (« . » pour prolonger) et valeurs de bus dans l'ordre. */
export function compressWave(cells: Cycle[]): { wave: string; data?: string[] } {
  let wave = "";
  const data: string[] = [];
  cells.forEach((c, i) => {
    const prev = cells[i - 1];
    const same = !!prev && prev.ch === c.ch && (prev.label ?? "") === (c.label ?? "");
    if (c.gap && i > 0) wave += "|";
    else if (i > 0 && (c.cont || (same && !isData(c.ch) && !"xX".includes(c.ch) && !isClock(c.ch)) || (same && isClock(c.ch)))) wave += ".";
    else { wave += c.ch; if (isData(c.ch)) data.push(c.label ?? ""); }
  });
  return { wave, ...(data.length ? { data } : {}) };
}

/** Plage de cycles (signaux r1..r2, cycles c1..c2, bornes incluses). */
export interface CycleRange { r1: number; r2: number; c1: number; c2: number }
const norm = (r: CycleRange) => ({ r1: Math.min(r.r1, r.r2), r2: Math.max(r.r1, r.r2), c1: Math.min(r.c1, r.c2), c2: Math.max(r.c1, r.c2) });

/**
 * Remplit une plage : niveau, inconnu, haute impédance, horloge ou valeur de bus (une seule région par signal), ou
 * « prolonger » (la plage reprend l'état du cycle qui la précède). Le cycle suivant garde son état d'avant.
 */
export function setCycles(p: TimingProps, range: CycleRange, v: { ch: string; label?: string } | "continue"): TimingProps {
  const r = norm(range), n = Math.max(cyclesOf(p), r.c2 + 1);
  const signals = p.signals.map((s, row) => {
    if (row < r.r1 || row > r.r2 || (!s.name && !s.wave)) return s;
    const cells = expandWave(s, n), after = cells[r.c2 + 1];
    if (after?.cont) cells[r.c2 + 1] = { ...after, cont: false, gap: false }; // la suite devient une région à part
    for (let k = r.c1; k <= r.c2; k++) {
      if (v === "continue") { const prev = cells[k - 1]; cells[k] = prev ? { ch: prev.ch, ...(prev.label !== undefined ? { label: prev.label } : {}), cont: true } : cells[k]!; }
      else cells[k] = { ch: v.ch, ...(isData(v.ch) ? { label: v.label ?? "" } : {}), cont: k > r.c1 && !isClock(v.ch) };
    }
    return { name: s.name, ...compressWave(cells) };
  });
  return { ...p, signals };
}

/** Ajoute un signal (niveau bas sur tous les cycles) après la rangée `at` (-1 : en tête). */
export function addSignal(p: TimingProps, at: number, name = "sig"): TimingProps {
  const signals = [...p.signals];
  signals.splice(at + 1, 0, { name, wave: "0" + ".".repeat(Math.max(0, cyclesOf(p) - 1)) });
  return { ...p, signals };
}

export function removeSignals(p: TimingProps, r1: number, r2: number): TimingProps {
  const a = Math.min(r1, r2), b = Math.max(r1, r2);
  const signals = p.signals.filter((_, i) => i < a || i > b);
  return { ...p, signals: signals.length ? signals : [{ name: "sig", wave: "0" }] };
}

/** Ajoute `k` cycles à la fin (chaque signal se prolonge) ; k < 0 en retire (au moins un cycle reste). */
export function resizeCycles(p: TimingProps, k: number): TimingProps {
  const n = Math.max(1, cyclesOf(p) + k);
  return { ...p, signals: p.signals.map(s => (!s.name && !s.wave ? s : { name: s.name, ...compressWave(expandWave(s, n)) })) };
}

export function renameSignal(p: TimingProps, row: number, name: string): TimingProps {
  return { ...p, signals: p.signals.map((s, i) => (i === row ? { ...s, name } : s)) };
}

/** Cycle sous un point du repère du chronogramme : rangée, cycle (-1 : colonne des noms), ou null. */
export function cycleAt(p: TimingProps, fonts: FontSet, x: number, y: number): { r: number; c: number } | null {
  const { nameW } = timingSize(p, fonts), top0 = p.numbers ? NUM_H : 0, cw = p.cycleW ?? 8;
  const r = Math.floor((y - top0) / ROW_H);
  if (r < 0 || r >= p.signals.length) return null;
  const c = x < nameW ? -1 : Math.min(cyclesOf(p) - 1, Math.floor((x - nameW) / cw));
  return { r, c };
}

/** Rectangle (repère du chronogramme) d'une plage de cycles, pour la surbrillance. */
export function rangeBox(p: TimingProps, fonts: FontSet, range: CycleRange): { x: number; y: number; w: number; h: number } {
  const r = norm(range), { nameW } = timingSize(p, fonts), top0 = p.numbers ? NUM_H : 0, cw = p.cycleW ?? 8;
  return { x: nameW + r.c1 * cw, y: top0 + r.r1 * ROW_H, w: (r.c2 - r.c1 + 1) * cw, h: (r.r2 - r.r1 + 1) * ROW_H };
}
