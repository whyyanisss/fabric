/**
 * Chemins SVG : analyse de TOUTES les commandes (M L H V C S Q T Z, absolues et relatives) et réécriture en
 * M / L / C / Z absolues, après une transformation affine. C'est le seul vocabulaire de la liste d'affichage :
 * l'écran, pdf-lib, l'export SVG et la rastérisation PNG l'interprètent à l'identique.
 * Utilisé pour les formules (sortie SVG de MathJax) et les contours de glyphes (texte converti en tracés).
 * Les arcs elliptiques (A) ne sont pas pris en charge : ni MathJax ni les polices n'en produisent.
 */

/** Matrice affine [a b c d e f] : x' = a·x + c·y + e, y' = b·x + d·y + f (convention SVG). */
export type Matrix = [number, number, number, number, number, number];
export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

export function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]
  ];
}

/** Attribut `transform` SVG (translate, scale, matrix, rotate sans centre) → matrice. */
export function parseTransform(t: string | null | undefined): Matrix {
  let m: Matrix = IDENTITY;
  if (!t) return m;
  for (const [, fn, args] of t.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const a = (args ?? "").split(/[\s,]+/).filter(Boolean).map(Number);
    let n: Matrix = IDENTITY;
    if (fn === "translate") n = [1, 0, 0, 1, a[0] ?? 0, a[1] ?? 0];
    else if (fn === "scale") n = [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0];
    else if (fn === "matrix" && a.length === 6) n = a as Matrix;
    else if (fn === "rotate") { const r = ((a[0] ?? 0) * Math.PI) / 180; n = [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]; }
    m = multiply(m, n);
  }
  return m;
}

const f = (n: number) => +n.toFixed(4);

/** Réécrit un chemin en M/L/C/Z absolues, transformé par `m`. */
export function normalizePath(d: string, m: Matrix = IDENTITY): string {
  const toks = d.match(/[MmLlHhVvCcSsQqTtZz]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? [];
  const P = (x: number, y: number) => `${f(m[0] * x + m[2] * y + m[4])} ${f(m[1] * x + m[3] * y + m[5])}`;
  let i = 0, cmd = "", out = "";
  let x = 0, y = 0, sx = 0, sy = 0;
  let cx = 0, cy = 0; // dernier point de contrôle (S, T)
  let prev = "";
  const num = () => Number(toks[i++]);
  const isNum = () => i < toks.length && !/^[A-Za-z]$/.test(toks[i]!);
  while (i < toks.length) {
    if (/^[A-Za-z]$/.test(toks[i]!)) cmd = toks[i++]!;
    else if (!cmd) { i++; continue; }
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    switch (C) {
      case "M": {
        x = ox + num(); y = oy + num(); sx = x; sy = y;
        out += `M${P(x, y)}`;
        cmd = rel ? "l" : "L"; // paires suivantes : lignes
        break;
      }
      case "L": x = ox + num(); y = oy + num(); out += `L${P(x, y)}`; break;
      case "H": x = ox + num(); out += `L${P(x, y)}`; break;
      case "V": y = oy + num(); out += `L${P(x, y)}`; break;
      case "C": {
        const x1 = ox + num(), y1 = oy + num(), x2 = ox + num(), y2 = oy + num();
        x = ox + num(); y = oy + num(); cx = x2; cy = y2;
        out += `C${P(x1, y1)} ${P(x2, y2)} ${P(x, y)}`;
        break;
      }
      case "S": {
        const x1 = "CS".includes(prev) ? 2 * x - cx : x, y1 = "CS".includes(prev) ? 2 * y - cy : y;
        const x2 = ox + num(), y2 = oy + num();
        x = ox + num(); y = oy + num(); cx = x2; cy = y2;
        out += `C${P(x1, y1)} ${P(x2, y2)} ${P(x, y)}`;
        break;
      }
      case "Q":
      case "T": {
        const qx = C === "Q" ? ox + num() : "QT".includes(prev) ? 2 * x - cx : x;
        const qy = C === "Q" ? oy + num() : "QT".includes(prev) ? 2 * y - cy : y;
        const ex = ox + num(), ey = oy + num();
        // Quadratique → cubique (exacte) : contrôles aux 2/3.
        out += `C${P(x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y))} ${P(ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey))} ${P(ex, ey)}`;
        cx = qx; cy = qy; x = ex; y = ey;
        break;
      }
      case "Z": out += "Z"; x = sx; y = sy; break;
      default: i++;
    }
    prev = C;
    if (C === "Z" && isNum()) cmd = "";
  }
  return out;
}

/** Rectangle (barre de fraction, racine) → chemin fermé transformé. */
export function rectPath(x: number, y: number, w: number, h: number, m: Matrix = IDENTITY): string {
  return normalizePath(`M${x} ${y}H${x + w}V${y + h}H${x}Z`, m);
}

/** Rectangle aux coins arrondis de rayon `r` (0 : coins droits). */
export function roundRect(x: number, y: number, w: number, h: number, r = 0): string {
  if (!r) return `M${x} ${y}L${x + w} ${y}L${x + w} ${y + h}L${x} ${y + h}Z`;
  const f = (n: number) => +n.toFixed(3), k = 0.5522847498 * r, R = x + w, B = y + h, p = (a: number, b: number) => `${f(a)} ${f(b)}`;
  return `M${p(x + r, y)}L${p(R - r, y)}C${p(R - r + k, y)} ${p(R, y + r - k)} ${p(R, y + r)}L${p(R, B - r)}C${p(R, B - r + k)} ${p(R - r + k, B)} ${p(R - r, B)}L${p(x + r, B)}C${p(x + r - k, B)} ${p(x, B - r + k)} ${p(x, B - r)}L${p(x, y + r)}C${p(x, y + r - k)} ${p(x + r - k, y)} ${p(x + r, y)}Z`;
}
