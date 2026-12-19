// Le même aligneur que la commande « Aligner » de l'extension File Marks + Aligne : un seul code pour les deux.
import { align } from "../../../../../extensions/file-marks/src/align.js";
import { expandTabs, tabWidth } from "./indent.ts";
import { reindent } from "./reindent.ts";

/**
 * Mise en forme d'un programme assembleur en colonnes : étiquettes, mnémoniques, opérandes, puis commentaires alignés
 * entre eux. Le nombre de lignes et le texte des chaînes ne changent pas ; reformater ne change plus rien.
 */

const STEP = 8;
const nextStop = (n: number, step: number) => Math.ceil(n / step) * step;

/** Coupe la ligne aux caractères voulus, hors des chaînes et des caractères entre guillemets. */
function outsideQuotes(line: string, visit: (i: number) => boolean | void): void {
  let quote = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quote) { if (c === "\\") i++; else if (c === quote) quote = ""; }
    else if (c === '"' || c === "'") quote = c;
    else if (visit(i)) return;
  }
}

function splitComment(line: string): [string, string] {
  let at = -1;
  outsideQuotes(line, i => {
    if (line[i] !== "#" && line[i] !== ";" && !line.startsWith("//", i)) return false;
    at = i;
    return true;
  });
  return at < 0 ? [line, ""] : [line.slice(0, at), line.slice(at).trimEnd()];
}

/** « a ,b » → « a, b ». */
function operands(text: string): string {
  const cuts = [-1];
  outsideQuotes(text, i => { if (text[i] === ",") cuts.push(i); });
  cuts.push(text.length);
  return cuts.slice(1).map((end, k) => text.slice(cuts[k]! + 1, end).trim()).join(", ").trimEnd();
}

export function formatAsm(source: string): string {
  const lines = source.split("\n").map(raw => {
    const line = expandTabs(raw, STEP);
    const [code, comment] = splitComment(line);
    const m = /^\s*(?:([\p{L}\p{N}_.$?@]+):)?\s*(\S*)\s*(.*?)\s*$/u.exec(code)!;
    return { label: m[1] ? `${m[1]}:` : "", op: m[2]!, args: operands(m[3]!), comment, indented: /^\s/.test(line) };
  });
  // La colonne des mnémoniques laisse la place à la plus longue étiquette suivie d'une instruction sur sa ligne.
  const column = nextStop(Math.max(STEP - 1, ...lines.filter(l => l.op).map(l => l.label.length)) + 1, STEP);
  const code = lines.map(l => {
    if (!l.op) return l.label;
    const head = l.label.padEnd(column) + l.op;
    return l.args ? l.label.padEnd(column) + l.op.padEnd(Math.max(STEP, l.op.length + 1)) + l.args : head;
  });
  const trailing = code.filter((c, i) => c && lines[i]!.comment).map(c => c.length);
  const commentAt = trailing.length ? nextStop(Math.max(...trailing) + 2, 4) : 0;
  return lines.map((l, i) => {
    if (!l.comment) return code[i]!;
    // Commentaire seul sur sa ligne : au bord s'il y était, sinon avec les instructions.
    if (!code[i]) return (l.indented ? " ".repeat(column) : "") + l.comment;
    return code[i]!.padEnd(commentAt) + l.comment;
  }).join("\n");
}

/** C et C++ : retraits d'après les accolades, puis déclarations en colonnes. Seuls des espaces changent. */
export function formatCpp(source: string): string {
  const lines = reindent(source.split("\n").map(l => expandTabs(l, tabWidth("cpp"))).join("\n")).split("\n");
  for (const change of align(lines.join("\n"))) lines[change.line] = change.text;
  return lines.join("\n");
}

/** Mise en forme du langage, s'il en a une. */
export const formatter = (language: string): ((source: string) => string) | undefined =>
  language === "nasm" ? formatAsm : language === "c" || language === "cpp" ? formatCpp : undefined;
