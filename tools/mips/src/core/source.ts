/** Fichier source ↔ tableau à quatre colonnes : lecture d'une ligne, mise en forme. */

export interface Line { label: string; op: string; params: string; comment: string }

export const emptyLine = (): Line => ({ label: "", op: "", params: "", comment: "" });
export const isEmpty = (l: Line): boolean => !(l.label.trim() || l.op.trim() || l.params.trim() || l.comment.trim());

/** Position du « ; » qui ouvre le commentaire : celui d'une chaîne ou d'un caractère ne compte pas. */
function commentStart(line: string): number {
  let quote = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
    } else if (c === '"' || c === "'") quote = c;
    else if (c === ";") return i;
  }
  // Guillemet jamais refermé (apostrophe isolée) : le premier « ; » fait foi.
  return quote ? line.indexOf(";") : -1;
}

export function parseLine(source: string): Line {
  let rest = source, comment = "";
  const at = commentStart(source);
  if (at >= 0) {
    rest = source.slice(0, at);
    comment = source.slice(at + 1).trim();
  }
  rest = rest.trim();
  let label = "";
  const m = /^([^\s:]+)\s*:\s*(.*)$/.exec(rest);
  if (m) {
    label = m[1]!;
    rest = m[2]!.trim();
  }
  const parts = /^(\S*)\s*(.*)$/s.exec(rest)!;
  return { label, op: parts[1]!, params: parts[2]!.trim(), comment };
}

/** Lignes d'un fichier ou d'un collage, sans les lignes vides finales. */
export function splitLines(text: string): string[] {
  const lines = text.replace(/^﻿/, "").split(/\r\n|\r|\n/);
  while (lines.length && !lines.at(-1)!.trim()) lines.pop();
  return lines;
}

export function parseSource(text: string): Line[] {
  const lines = splitLines(text).map(parseLine);
  return lines.length ? lines : [emptyLine()];
}

export type SegmentKind = keyof Line;
export interface Segment { text: string; kind: SegmentKind }

/** Chaque ligne mise en forme, découpée en morceaux colorables. */
export function formatLines(lines: readonly Line[], aligned: boolean): Segment[][] {
  const data = lines.map(l => ({ label: l.label.trim(), op: l.op.trim(), params: l.params.trim(), comment: l.comment.trim() }));
  const widest = (values: number[]) => values.reduce((a, b) => Math.max(a, b), 0);
  const lw = widest(data.map(l => (l.label ? l.label.length + 1 : 0)));
  const ow = widest(data.map(l => l.op.length));
  const pw = widest(data.map(l => (l.comment ? l.params.length : 0)));

  return data.map(({ label, op, params, comment }) => {
    const out: Segment[] = [];
    const add = (text: string, kind: SegmentKind) => out.push({ text, kind });
    if (!(label || op || params)) {
      if (comment) add(`; ${comment}`, "comment");
    } else if (aligned) {
      add((label ? `${label}:` : "").padEnd(lw) + (lw ? "  " : ""), "label");
      add(`${op.padEnd(ow)} `, "op");
      add(comment ? params.padEnd(pw) : params, "params");
      if (comment) add(` ; ${comment}`, "comment");
    } else {
      if (label) add(`${label}: `, "label");
      if (op) add(op, "op");
      if (params) add(` ${params}`, "params");
      if (comment) add(` ; ${comment}`, "comment");
    }
    // Pas d'espaces en fin de ligne.
    while (out.length && !out.at(-1)!.text.trim()) out.pop();
    const last = out.at(-1);
    if (last) last.text = last.text.trimEnd();
    return out;
  });
}

/** Une ligne telle qu'elle est écrite, espaces compris, découpée en morceaux colorables (aperçu de Ctrl+K). */
export function segments(source: string): Segment[] {
  const at = commentStart(source), code = at < 0 ? source : source.slice(0, at);
  const m = /^(\s*[^\s:]+\s*:)?(\s*\S*)(.*)$/s.exec(code)!;
  const all: Segment[] = [
    { text: m[1] ?? "", kind: "label" }, { text: m[2]!, kind: "op" }, { text: m[3]!, kind: "params" },
    { text: at < 0 ? "" : source.slice(at), kind: "comment" }
  ];
  return all.filter(s => s.text);
}

/** Contenu du fichier `.asm` ; vide si le tableau l'est. */
export function writeSource(lines: readonly Line[], aligned: boolean): string {
  const text = formatLines(lines, aligned).map(l => l.map(s => s.text).join("")).join("\n");
  return text.trim() ? `${text}\n` : "";
}
