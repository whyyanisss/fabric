import { terminals, type Device, type Pin, type Point, type Schematic } from "./schematic.ts";

/**
 * Dessin SVG d'un schéma (unités : pas de grille). Le même code sert à l'écran et à l'export ; seules les teintes
 * changent : en couleur à l'écran, noir sur blanc à l'export (document à imprimer ou à insérer dans un rapport).
 */

export interface Theme {
  ink: string;
  /** Textes secondaires (W/L). */
  mute: string;
  wire: string;
  /** Remplissage des ports d'entrée et de sortie. */
  input: string;
  output: string;
  /** Repère des bornes en l'air (aide à la saisie) ; null : aucun. */
  open: string | null;
}

export const SCREEN: Theme = { ink: "#1F2937", mute: "#6B7280", wire: "#1D4ED8", input: "#E6F4F1", output: "#FDE2CF", open: "#DC2626" };
export const PRINT: Theme = { ink: "#000000", mute: "#000000", wire: "#000000", input: "none", output: "none", open: null };

const SEL = "#E8590C";
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const stroke = (color: string, width = 0.14) => `fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"`;
const text = (x: number, y: number, content: string, o: { anchor?: "start" | "middle" | "end"; size?: number; color?: string; bold?: boolean } = {}) =>
  `<text x="${x}" y="${y}" text-anchor="${o.anchor ?? "start"}" dominant-baseline="central" font-size="${o.size ?? 0.95}" fill="${o.color ?? SCREEN.ink}"${o.bold ? ' font-weight="700"' : ""}>${esc(content)}</text>`;

export function deviceSvg(d: Device, color = SCREEN.ink, mute = SCREEN.mute): string {
  const p = d.kind === "pmos";
  // Grille à gauche, canal vertical, bornes en haut et en bas à x = 1.
  const body = [
    p ? "M-2 0H-1.15" : "M-2 0H-0.6",
    "M-0.6 -1.1V1.1", "M0 -1.25V1.25",
    "M0 -0.9H1V-2", "M0 0.9H1V2",
    p ? "" : "M0.55 0.62L0.95 0.9L0.55 1.18"
  ].join(" ");
  const bubble = p ? `<circle cx="-0.88" cy="0" r="0.27" ${stroke(color)}/>` : "";
  const horizontal = d.rot === 90 || d.rot === 270;
  const tx = horizontal ? d.x : d.x + (terminals(d).g.x > d.x ? -1.2 : 1.6);
  const anchor = horizontal ? "middle" : terminals(d).g.x > d.x ? "end" : "start";
  const ty = horizontal ? (d.rot === 90 ? d.y + 2.3 : d.y - 3.1) : d.y - 0.45;
  return `<g transform="translate(${d.x} ${d.y}) rotate(${d.rot})${d.flip ? " scale(-1 1)" : ""}"><path d="${body}" ${stroke(color)}/>${bubble}</g>`
    + text(tx, ty, d.name, { anchor, bold: true, color })
    + text(tx, ty + 1.05, `${d.w}/${d.l}`, { anchor, size: 0.8, color: mute });
}

export function pinSvg(p: Pin, color = SCREEN.ink, theme: Theme = SCREEN): string {
  const at = (d: string, fill = "none") => `<path transform="translate(${p.x} ${p.y})" d="${d}" ${stroke(color).replace('fill="none"', `fill="${fill}"`)}/>`;
  switch (p.kind) {
    case "vdd": return at("M0 0V-0.8 M-0.9 -0.8H0.9") + text(p.x, p.y - 1.55, "VDD", { anchor: "middle", bold: true, color });
    case "gnd": return at("M0 0V0.5 M-0.8 0.5H0.8 M-0.5 0.85H0.5 M-0.2 1.2H0.2") + text(p.x + 1.2, p.y + 0.8, "GND", { bold: true, color });
    case "input": return at("M0 0L-0.55 -0.55H-1.7V0.55H-0.55Z", theme.input) + text(p.x - 2.1, p.y, p.name, { anchor: "end", bold: true, color });
    case "output": return at("M0 0L0.55 -0.55H1.7V0.55H0.55Z", theme.output) + text(p.x + 2.1, p.y, p.name, { bold: true, color });
    case "label": return `<circle cx="${p.x}" cy="${p.y}" r="0.22" fill="${color}"/>` + text(p.x, p.y - 0.85, p.name, { anchor: "middle", color });
  }
}

/** Points de jonction (au moins trois branches) et bornes de transistor restées en l'air. */
export function marks(s: Schematic): { junctions: Point[]; open: Point[] } {
  const degree = new Map<string, { p: Point; n: number }>();
  const hit = (p: Point, n = 1) => {
    const k = `${p.x},${p.y}`, e = degree.get(k) ?? { p, n: 0 };
    e.n += n;
    degree.set(k, e);
  };
  for (const w of s.wires) w.points.forEach((p, i) => hit(p, (i > 0 ? 1 : 0) + (i < w.points.length - 1 ? 1 : 0)));
  for (const d of s.devices) for (const p of Object.values(terminals(d))) hit(p);
  for (const p of s.pins) hit(p);
  // Un sommet posé au milieu d'un segment y ajoute deux branches.
  for (const { p } of [...degree.values()])
    for (const w of s.wires)
      for (let i = 1; i < w.points.length; i++) {
        const a = w.points[i - 1]!, b = w.points[i]!;
        const inside = (a.x === b.x && p.x === a.x && p.y > Math.min(a.y, b.y) && p.y < Math.max(a.y, b.y))
          || (a.y === b.y && p.y === a.y && p.x > Math.min(a.x, b.x) && p.x < Math.max(a.x, b.x));
        if (inside) hit(p, 2);
      }
  const named = new Map<string, number>();
  for (const p of s.pins) { const n = p.kind === "vdd" ? "VDD" : p.kind === "gnd" ? "GND" : p.name; named.set(n, (named.get(n) ?? 0) + 1); }
  const bornes = s.devices.flatMap(d => Object.values(terminals(d)));
  return {
    junctions: [...degree.values()].filter(e => e.n >= 3).map(e => e.p),
    open: bornes.filter(p => degree.get(`${p.x},${p.y}`)!.n < 2)
  };
}

export function schematicBounds(s: Schematic): { x: number; y: number; w: number; h: number } {
  const xs: number[] = [], ys: number[] = [];
  const add = (x: number, y: number) => { xs.push(x); ys.push(y); };
  for (const d of s.devices) { add(d.x - 3, d.y - 3.5); add(d.x + 5, d.y + 3.5); }
  for (const p of s.pins) { add(p.x - (p.kind === "input" ? 6 : 2), p.y - 2); add(p.x + (p.kind === "output" ? 6 : 3), p.y + 2); }
  for (const w of s.wires) for (const p of w.points) add(p.x, p.y);
  if (!xs.length) return { x: 0, y: 0, w: 40, h: 30 };
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Corps du dessin ; `selected` : éléments surlignés ; `tint` : teinte des fils par leur nœud (simulation logique). */
export function schematicBody(s: Schematic, selected: Set<string> = new Set(), theme: Theme = SCREEN, tint?: (p: Point) => { color: string; dash: boolean } | null): string {
  const color = (id: string, base: string) => (selected.has(id) ? SEL : base);
  const out: string[] = [];
  for (const w of s.wires) {
    const t = tint?.(w.points[0]!);
    out.push(`<polyline points="${w.points.map(p => `${p.x},${p.y}`).join(" ")}" ${stroke(color(w.id, t?.color ?? theme.wire), selected.has(w.id) || t ? 0.24 : 0.14)}${t?.dash ? ' stroke-dasharray="0.5 0.45"' : ""}/>`);
  }
  for (const d of s.devices) out.push(deviceSvg(d, color(d.id, theme.ink), theme.mute));
  for (const p of s.pins) out.push(pinSvg(p, color(p.id, theme.ink), theme));
  const m = marks(s);
  for (const p of m.junctions) out.push(`<circle cx="${p.x}" cy="${p.y}" r="0.24" fill="${tint?.(p)?.color ?? theme.wire}"/>`);
  if (theme.open) for (const p of m.open) out.push(`<rect x="${p.x - 0.25}" y="${p.y - 0.25}" width="0.5" height="0.5" ${stroke(theme.open, 0.1)}/>`);
  return out.join("");
}

/** Export SVG du schéma : noir sur fond blanc. */
export function schematicSvg(s: Schematic, title: string, scale = 14): string {
  const b = schematicBounds(s), pad = 2;
  const w = b.w + 2 * pad, h = b.h + 2 * pad;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w * scale}" height="${h * scale}" viewBox="${b.x - pad} ${b.y - pad} ${w} ${h}" font-family="Consolas,'Cascadia Code',monospace">
<title>${esc(title)} — schéma</title>
<rect x="${b.x - pad}" y="${b.y - pad}" width="${w}" height="${h}" fill="#ffffff"/>
${schematicBody(s, new Set(), PRINT)}
</svg>
`;
}
