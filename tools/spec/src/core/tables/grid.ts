import { plainDoc, plainText } from "../text/richtext.ts";
import type { FontSet } from "../text/fonts.ts";
import { MIN_COL, PAD_X, anchorOf, deleteRow, gridSpan, insertCol, insertRow, isBooktabs, layoutCell, mergeAt, mergeCells, setCells, type Cell, type TableProps } from "./tables.ts";
import { textScale } from "../text/styles.ts";

/** Échanges avec un tableur (Excel, LibreOffice, Google Sheets) et tri des lignes. */

/** Valeurs séparées par un caractère, guillemets compris (une case peut contenir un retour à la ligne). */
function separated(text: string, sep: string): string[][] {
  const rows: string[][] = [[]];
  let cur = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) { if (c !== '"') cur += c; else if (text[i + 1] === '"') { cur += c; i++; } else quoted = false; }
    else if (c === '"' && !cur) quoted = true;
    else if (c === sep) { rows.at(-1)!.push(cur); cur = ""; }
    else if (c === "\n") { rows.at(-1)!.push(cur); cur = ""; rows.push([]); }
    else cur += c;
  }
  rows.at(-1)!.push(cur);
  return rows;
}

/**
 * Tableau collé : cases séparées par des tabulations (tableur), ou tableau Markdown. Null si le texte n'en est pas un ;
 * `csv` accepte aussi le point-virgule et la virgule, trop ambigus pour un collage ordinaire.
 */
export function parseGrid(text: string, csv = false): string[][] | null {
  const t = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  if (!t.trim()) return null;
  const lines = t.split("\n");
  let rows: string[][] | null = null;
  if (lines.length > 1 && lines.every(l => /^\s*\|.*\|\s*$/.test(l)) && /^[\s|:-]+$/.test(lines[1]!)) {
    rows = lines.filter((_, i) => i !== 1).map(l => l.trim().slice(1, -1).split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, "|")));
  } else if (t.includes("\t")) {
    rows = separated(t, "\t");
    // Du code ou un texte indenté contient aussi des tabulations : un vrai tableau en a autant sur chaque ligne.
    if (rows.some(r => r.length !== rows![0]!.length) || rows.every(r => !r[0]!.trim())) return null;
  } else if (csv) {
    const sep = [";", ","].find(c => lines[0]!.includes(c));
    if (sep) rows = separated(t, sep);
  }
  if (!rows || (rows.length < 2 && rows[0]!.length < 2)) return null;
  const n = Math.max(...rows.map(r => r.length));
  return rows.map(r => Array.from({ length: n }, (_, i) => (r[i] ?? "").trim()));
}

/** Nouveau tableau : première ligne en en-tête, colonnes à la mesure de leur contenu, dans `width` mm au plus. */
export function gridTable(rows: string[][], width: number): TableProps {
  const want = rows[0]!.map((_, c) => Math.min(80, Math.max(14, Math.max(...rows.map(r => Math.max(...r[c]!.split("\n").map(l => l.length)))) * 1.9 + 5)));
  const k = Math.min(1, width / want.reduce((a, b) => a + b, 0));
  return {
    cols: want.map(w => Math.max(MIN_COL, Math.round(w * k * 10) / 10)), headerRows: rows.length > 1 ? 1 : 0, borders: "booktabs",
    cells: rows.map(r => r.map((v): Cell => ({ text: lines(v) })))
  };
}

const lines = (v: string): Cell["text"] => (v.includes("\n") ? { type: "doc", content: v.split("\n").map(l => plainDoc(l).content[0]!) } : plainDoc(v));

/** Colle des valeurs à partir de la case (r, c) ; le tableau s'agrandit s'il le faut. L'aspect des cases reste. */
export function pasteGrid(p: TableProps, r: number, c: number, rows: string[][]): TableProps {
  let q = p;
  while (q.cells.length < r + rows.length || (r < gridSpan(p)[1] && gridSpan(q)[1] < r + rows.length)) q = insertRow(q, gridSpan(q)[1]);
  while (q.cols.length < c + rows[0]!.length) q = insertCol(q, q.cols.length);
  return { ...q, cells: q.cells.map((row, i) => row.map((cell, k) => { const v = rows[i - r]?.[k - c]; return v === undefined ? cell : { ...cell, text: lines(v) }; })) };
}

/** Cases en texte séparé par des tabulations, à coller dans un tableur. */
export function gridText(p: TableProps, r1 = 0, c1 = 0, r2 = p.cells.length - 1, c2 = p.cols.length - 1): string {
  const cell = (c: Cell) => { const t = plainText(c.text); return /[\t\n"]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  return p.cells.slice(Math.min(r1, r2), Math.max(r1, r2) + 1).map(row => row.slice(Math.min(c1, c2), Math.max(c1, c2) + 1).map(cell).join("\t")).join("\n");
}

/** Nombre écrit dans une case : décimal (point ou virgule), ou hexadécimal. */
function numeric(t: string): number | null {
  if (/^0x[0-9a-f_]+$/i.test(t)) return parseInt(t.slice(2).replace(/_/g, ""), 16);
  const m = /^[-+]?\d[\d\s\u202f\u00a0]*(?:[.,]\d+)?(?:e[-+]?\d+)?/i.exec(t.replace("−", "-"));
  return m ? Number(m[0].replace(/[\s\u202f\u00a0]/g, "").replace(",", ".")) : null;
}

/** Trie les lignes sous l'en-tête selon une colonne ; null si des cases fusionnées sur plusieurs lignes l'empêchent. */
export function sortRows(p: TableProps, col: number, dir: 1 | -1): TableProps | null {
  const end = gridSpan(p)[1];
  if (p.merges?.some(m => m.r + m.rs > p.headerRows && m.r < end)) return null;
  const head = p.cells.slice(0, p.headerRows), body = p.cells.slice(p.headerRows, end).map((row, i) => ({ row, i, t: plainText(row[col]!.text).trim() }));
  const numbers = body.every(b => !b.t || numeric(b.t) !== null);
  body.sort((a, b) => {
    if (!a.t || !b.t) return Number(!a.t) - Number(!b.t) || a.i - b.i; // cases vides à la fin, dans les deux sens
    const d = numbers ? numeric(a.t)! - numeric(b.t)! : a.t.localeCompare(b.t, "fr", { numeric: true, sensitivity: "base" });
    return d * dir || a.i - b.i;
  });
  return { ...p, cells: [...head, ...body.map(b => b.row), ...p.cells.slice(end)] };
}

/** Colonnes de même largeur, sans changer celle du tableau. */
export const evenCols = (p: TableProps): TableProps => {
  const w = Math.round((p.cols.reduce((a, b) => a + b, 0) / p.cols.length) * 100) / 100;
  return { ...p, cols: p.cols.map(() => w) };
};

/** Largeur d'une colonne juste assez grande pour que rien n'y revienne à la ligne (au plus `max` mm). */
export function fitCol(p: TableProps, c: number, style: Record<string, unknown>, fonts: FontSet, max = 140): TableProps {
  const [top, end] = gridSpan(p), k = textScale({ style }), book = isBooktabs(p);
  const pad = (book && c === 0 ? 0 : PAD_X) + (book && c === p.cols.length - 1 ? 0 : PAD_X);
  const texts = p.cells.slice(top, end).flatMap((row, i) => { const a = anchorOf(p, top + i, c); return a.cs === 1 && a.r === top + i && row[c] && plainText(row[c]!.text) ? [row[c]!.text] : []; });
  if (!texts.length) return p;
  let need = MIN_COL;
  for (const t of texts) {
    const h = (w: number) => layoutCell(t, w - pad, fonts, "left", "#000000", k).height, h0 = h(max);
    if (h(need) <= h0 + 1e-6) continue;
    let lo = need, hi = max;
    while (hi - lo > 0.05) { const m = (lo + hi) / 2; if (h(m) <= h0 + 1e-6) hi = m; else lo = m; }
    need = hi;
  }
  const w = Math.ceil(need * 10 + 1) / 10;
  return w === p.cols[c] ? p : { ...p, cols: p.cols.map((v, i) => (i === c ? w : v)) };
}

/** Toutes les colonnes à la mesure de leur contenu ; un tableau devenu plus large que `width` est resserré sur ses plus larges. */
export function fitCols(p: TableProps, style: Record<string, unknown>, fonts: FontSet, width: number): TableProps {
  let q = p;
  for (let c = 0; c < p.cols.length; c++) q = fitCol(q, c, style, fonts);
  const cols = [...q.cols];
  for (let i = 0, over = cols.reduce((a, b) => a + b, 0) - width; i < 200 && over > 0.05; i++) {
    const big = Math.max(...cols), next = Math.max(MIN_COL, ...cols.filter(w => w < big - 1e-6)), n = cols.filter(w => w >= big - 1e-6).length;
    const cut = Math.min(big - next || over, over / n);
    if (big - cut < MIN_COL) break;
    cols.forEach((w, c) => { if (w >= big - 1e-6) cols[c] = Math.round((w - cut) * 1000) / 1000; });
    over -= cut * n;
  }
  return { ...q, cols };
}

/** Ajoute (ou ôte, s'il y est) le titre centré au-dessus du tableau, ou la note en dessous. */
export function toggleOutside(p: TableProps, which: "title" | "note"): TableProps {
  const [top, end] = gridSpan(p), n = p.cols.length;
  if (which === "title" ? top : end < p.cells.length) {
    let q = p;
    if (which === "title") for (let i = 0; i < top; i++) q = deleteRow(q, 0);
    else for (let i = p.cells.length; i > end; i--) q = deleteRow(q, i - 1);
    return q;
  }
  const text = (s: string, mark: object): Cell => ({ text: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: s, marks: [mark] }] }] } as Cell["text"] });
  const row = [which === "title" ? text("Titre du tableau", { type: "title", attrs: { level: 3 } }) : text("Source : …", { type: "size", attrs: { size: 9 } }), ...Array.from({ length: n - 1 }, (): Cell => ({ text: plainDoc() }))];
  const merges = (p.merges ?? []).map(m => (which === "title" ? { ...m, r: m.r + 1 } : m));
  if (n > 1) merges.push({ r: which === "title" ? 0 : p.cells.length, c: 0, rs: 1, cs: n });
  return which === "title"
    ? { ...p, cells: [row, ...p.cells], merges, headerRows: p.headerRows + 1, titleRows: 1 }
    : { ...p, cells: [...p.cells, row], merges, noteRows: 1 };
}

/**
 * Réunit des colonnes sous un titre commun, dans une ligne au-dessus de l'en-tête (créée au besoin). Renvoie aussi la
 * ligne de ce titre, à remplir.
 */
export function groupCols(p: TableProps, c1: number, c2: number): { props: TableProps; row: number; col: number } {
  const [top] = gridSpan(p), a = Math.min(c1, c2), b = Math.max(c1, c2);
  const free = (c: number) => !mergeAt(p, top, c) && !plainText(p.cells[top]![c]!.text).trim();
  const range = Array.from({ length: b - a + 1 }, (_, i) => a + i);
  // Une ligne de groupes existe déjà (une fusion en largeur, au-dessus d'une autre ligne d'en-tête) : on la complète.
  const has = top < p.headerRows - 1 && !!p.merges?.some(m => m.r === top && m.rs === 1 && m.cs > 1);
  let q = p;
  if (!has || !range.every(free)) {
    q = insertRow(p, top);
    if (q.headerRows === p.headerRows) q = { ...q, headerRows: q.headerRows + 1 };
  }
  q = mergeCells(setCells(q, top, a, top, a, { text: plainDoc("Groupe") }), top, a, top, b);
  return { props: q, row: top, col: a };
}
