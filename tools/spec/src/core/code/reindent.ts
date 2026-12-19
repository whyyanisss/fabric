// Retraits d'un code C ou C++ d'après ses accolades. Seuls les espaces en début de ligne changent.
// Les retraits des classes et des espaces de noms sont ceux qu'attend l'aligneur (align.js).
import { mask } from "../../../../../extensions/file-marks/src/align.js";

const STEP = 4;
const ACCESS = /^(?:public|private|protected)\s*(?:slots\s*)?:(?!:)/;
const CASE = /^(?:case\b.*?(?<!:):(?!:)|default\s*:)/;

interface Scope {
  kind: "file" | "block" | "class" | "namespace" | "switch" | "list";
  /** Retrait de la ligne qui ouvre le bloc, repris par son « } ». */
  base: number;
  /** Retrait des lignes du bloc. */
  inner: number;
  /** Parenthèses ouvertes autour du bloc (lambda passée en argument). */
  parens: number;
  /** switch : un « case » a été rencontré. */
  inCase?: boolean;
  /** Instruction interrompue par le bloc (liste entre accolades au milieu d'une expression). */
  outer: { text: string; indent: number; delta: number };
}

const width = (line: string) => line.length - line.trimStart().length;

/** La classe ouverte par la première accolade de `rest` a-t-elle des « public: » à elle ? */
function hasAccess(rest: string[]): boolean {
  let depth = 0;
  for (const line of rest) {
    if (depth === 1 && ACCESS.test(line.trim())) return true;
    for (const c of line) {
      if (c === "{") depth++;
      else if (c === "}" && --depth === 0) return false;
    }
  }
  return false;
}

/** « if (…) », « else »… sans accolade : la ligne suivante est leur corps. */
function isControlHeader(text: string): boolean {
  if (/^(?:\}\s*)?else$|^do$/.test(text)) return true;
  if (!/^(?:\}\s*)?(?:else\s+)?(?:if|for|while)\b/.test(text) || !text.endsWith(")")) return false;
  let depth = 0;
  for (let i = text.indexOf("("); i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")" && --depth === 0) return i === text.length - 1;
  }
  return false;
}

/** `source` sans tabulations ; renvoie le même nombre de lignes. */
export function reindent(source: string): string {
  const lines = source.split("\n");
  const codes = mask(source).split("\n");

  // Lignes qui commencent à l'intérieur d'un commentaire ou d'une chaîne brute, avec la ligne où il s'ouvre.
  const inside = new Map<number, { from: number; raw: boolean }>();
  for (const m of source.matchAll(/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|R"([^(\s]*)\([\s\S]*?\)\1"|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g)) {
    const parts = m[0].split("\n").length;
    if (parts === 1) continue;
    const from = source.slice(0, m.index).split("\n").length - 1;
    for (let n = 1; n < parts; n++) inside.set(from + n, { from, raw: m[0].startsWith("R") });
  }

  const stack: Scope[] = [{ kind: "file", base: 0, inner: 0, parens: 0, outer: { text: "", indent: 0, delta: 0 } }];
  const out: string[] = [];
  const deltas: number[] = [];
  let text = "";      // instruction en cours
  let indent = 0;     // retrait donné à sa première ligne
  let delta = 0;      // décalage subi par cette première ligne
  let parens = 0;
  let extra = 0;      // corps sans accolade d'un if, for, while, else
  let directive = false;

  lines.forEach((line, n) => {
    const code = codes[n]!.trim();
    const trimmed = line.trim();
    const old = width(line);
    const place = (to: number) => { out[n] = trimmed ? " ".repeat(Math.max(0, to)) + line.trimStart() : ""; deltas[n] = Math.max(0, to) - old; };

    const comment = inside.get(n);
    // Directives du préprocesseur et chaînes brutes : laissées telles quelles.
    if (directive || (!comment && trimmed.startsWith("#")) || comment?.raw) {
      directive = !comment?.raw && trimmed.endsWith("\\");
      out[n] = line;
      deltas[n] = 0;
      return;
    }

    const scope = stack[stack.length - 1]!;
    const atLabel = (s: string): number | null =>
      scope.kind === "class" && ACCESS.test(s) ? scope.base : scope.kind === "switch" && CASE.test(s) ? scope.base + STEP : null;
    const level = () => scope.inner + (scope.inCase ? STEP : 0) + extra;

    if (comment) place(old + deltas[comment.from]!);
    else if (!code) {
      // Commentaire seul : avec l'instruction ou l'étiquette qui le suit.
      const next = codes.slice(n + 1).find(c => c.trim())?.trim() ?? "";
      place(atLabel(next) ?? (text ? indent + STEP : level()));
    } else if (code.startsWith("}")) place(scope.base);
    else if (atLabel(code) !== null && parens === scope.parens) {
      indent = atLabel(code)!;
      delta = indent - old;
      place(indent);
    } else if (text || parens > scope.parens) {
      // Suite d'une instruction : son écart avec la première ligne est conservé.
      let to = old + delta;
      if (code.startsWith("{")) to = indent;
      else if (to <= indent && !/^[)\]]/.test(code)) to = indent + STEP;
      place(to);
    } else {
      if (code.startsWith("{") && extra) extra -= STEP;
      indent = level();
      delta = indent - old;
      place(indent);
    }

    const lineIndent = width(out[n]!);
    for (let i = 0; i < code.length; i++) {
      const c = code[i]!;
      const top = stack[stack.length - 1]!;
      if (c === "{") {
        const head = text.trim();
        const kind: Scope["kind"] =
          /\bswitch\s*\(/.test(head) ? "switch"
          : /\benum\b/.test(head) || /[=,({[]$|\breturn$/.test(head) || top.kind === "list" ? "list"
          : /\b(?:class|struct|union)\s+[A-Za-z_]\w*[^()=]*$/.test(head) ? "class"
          : /\bnamespace\b|^extern\s+_+$/.test(head) ? "namespace"
          : "block";
        const base = head && parens === top.parens ? indent : lineIndent;
        const inner = base + (kind === "namespace" ? 2 : kind === "class" && hasAccess([code.slice(i), ...codes.slice(n + 1)]) ? 2 : STEP);
        stack.push({ kind, base, inner, parens, outer: { text: `${text}{}`, indent, delta } });
        text = "";
        extra = 0;
      } else if (c === "}") {
        if (stack.length === 1) continue;
        const done = stack.pop()!;
        // Après un bloc, l'instruction est finie ; après une liste, elle continue jusqu'au « ; ».
        ({ indent, delta } = done.outer);
        text = done.kind === "list" || parens > stack[stack.length - 1]!.parens ? done.outer.text : "";
        extra = 0;
      } else if (c === "(" || c === "[") { parens++; text += c; }
      else if (c === ")" || c === "]") { parens--; text += c; }
      else if (parens === top.parens && (c === ";" || (c === "," && top.kind === "list"))) { text = ""; extra = 0; }
      else {
        text += c;
        if (c === ":" && ((top.kind === "class" && ACCESS.test(text.trim())) || (top.kind === "switch" && CASE.test(text.trim())))) {
          if (top.kind === "switch") top.inCase = true;
          text = "";
        }
      }
      if (!text.trim()) text = "";
    }

    const head = text.trim();
    if (head && parens === stack[stack.length - 1]!.parens) {
      if (isControlHeader(head)) { text = ""; extra = indent - stack[stack.length - 1]!.inner - (stack[stack.length - 1]!.inCase ? STEP : 0) + STEP; }
      else if (/^template\s*<.*>$/.test(head)) text = "";
    }
    if (text) text += " ";
  });

  return out.join("\n");
}
