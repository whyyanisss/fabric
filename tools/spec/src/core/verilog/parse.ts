/**
 * Lecture de Verilog / SystemVerilog pour la documentation (jalon J13). Ce n'est pas un compilateur : on lit ce qui
 * sert à documenter un module, de façon tolérante (un fichier qui ne compile pas encore reste lisible).
 *
 * - en-tête : nom, paramètres (`#(parameter W = 8)` et `parameter` / `localparam` du corps), ports en style ANSI
 *   (`input wire [W-1:0] d`) ou ancien style (noms dans l'en-tête, directions dans le corps) ;
 * - largeur des bus calculée (`[W-1:0]`, `[$clog2(N)-1:0]`, littéraux 8'hFF…) avec les valeurs par défaut des
 *   paramètres ; une largeur incalculable vaut 1 et le texte de l'intervalle est gardé ;
 * - description d'un port ou d'un paramètre : le commentaire `//` de fin de ligne ;
 * - machines à états : `case (state)` dont les étiquettes sont des noms d'états, affectations `next = ETAT` ou
 *   `state <= ETAT` sous des `if` (la condition devient l'étiquette de la transition), état de reset.
 */

export type VDir = "in" | "out" | "inout";

export interface VPort { name: string; dir: VDir; width: number; range?: string; desc?: string; clock?: boolean }
export interface VParam { name: string; value: string; num?: number; local?: boolean; desc?: string }
export interface VTransition { from: string; to: string; cond: string }
export interface VFsm { stateVar: string; nextVar: string; states: string[]; reset?: string; transitions: VTransition[] }
export interface VModule { name: string; line: number; params: VParam[]; ports: VPort[]; fsms: VFsm[] }

/* ---------- Commentaires ---------- */

interface Clean { code: string; lineOf: (pos: number) => number; comment: Map<number, string> }

/** Retire les commentaires (positions et lignes conservées) ; garde le texte des `//` par ligne. */
function clean(src: string): Clean {
  let out = "";
  const comment = new Map<number, string>();
  let line = 0;
  for (let i = 0; i < src.length;) {
    const c = src[i]!, n = src[i + 1];
    if (c === "/" && n === "/") {
      const end = src.indexOf("\n", i);
      const stop = end < 0 ? src.length : end;
      const text = src.slice(i + 2, stop).trim().replace(/^[/!<\s]+/, "");
      if (text) comment.set(line, comment.has(line) ? `${comment.get(line)} ${text}` : text);
      out += " ".repeat(stop - i);
      i = stop;
    } else if (c === "/" && n === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end < 0 ? src.length : end + 2;
      for (let k = i; k < stop; k++) { out += src[k] === "\n" ? "\n" : " "; if (src[k] === "\n") line++; }
      i = stop;
    } else if (c === '"') {
      let k = i + 1;
      while (k < src.length && src[k] !== '"' && src[k] !== "\n") k += src[k] === "\\" ? 2 : 1;
      out += src.slice(i, k + 1);
      i = k + 1;
    } else {
      if (c === "\n") line++;
      out += c;
      i++;
    }
  }
  const starts = [0];
  for (let i = 0; i < out.length; i++) if (out[i] === "\n") starts.push(i + 1);
  const lineOf = (pos: number) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid]! <= pos) lo = mid; else hi = mid - 1; }
    return lo;
  };
  return { code: out, lineOf, comment };
}

/* ---------- Expressions constantes ---------- */

/** Littéral Verilog → nombre : 42, 8'hFF, 'b1010, 4'd9, 1_000. Les bits x / z valent 0. */
export function literal(s: string): number | undefined {
  const t = s.replace(/_/g, "").trim();
  const m = /^(\d+)?\s*'\s*[sS]?\s*([bBoOdDhH])\s*([0-9a-fA-FxXzZ?]+)$/.exec(t);
  if (m) {
    const base = { b: 2, o: 8, d: 10, h: 16 }[m[2]!.toLowerCase() as "b" | "o" | "d" | "h"];
    const v = parseInt(m[3]!.replace(/[xXzZ?]/g, "0"), base);
    return Number.isFinite(v) ? v : undefined;
  }
  if (/^\d+$/.test(t)) return Number(t);
  return undefined;
}

/** Évalue une expression constante (paramètres connus) : + - * / % ** << >> ( ) $clog2 ?: comparaisons. */
export function constEval(expr: string, env: Map<string, number>): number | undefined {
  const toks = expr.match(/\d+\s*'\s*[sS]?\s*[bBoOdDhH]\s*[0-9a-fA-FxXzZ?_]+|'\s*[sS]?\s*[bBoOdDhH]\s*[0-9a-fA-FxXzZ?_]+|\$?\w+|\*\*|<<|>>|<=|>=|==|!=|&&|\|\||[-+*/%()?:<>!~&|^,]/g);
  if (!toks) return undefined;
  let i = 0;
  const peek = () => toks[i], next = () => toks[i++];
  const fail = (): never => { throw new Error("expr"); };
  const primary = (): number => {
    const t = next() ?? fail();
    if (t === "(") { const v = ternary(); if (next() !== ")") fail(); return v; }
    if (t === "-") return -primary();
    if (t === "+") return primary();
    if (t === "!") return primary() ? 0 : 1;
    if (t === "~") return ~primary();
    if (t === "$clog2") { if (next() !== "(") fail(); const v = ternary(); if (next() !== ")") fail(); return v <= 1 ? 0 : Math.ceil(Math.log2(v)); }
    const lit = literal(t);
    if (lit !== undefined) return lit;
    if (/^[A-Za-z_]\w*$/.test(t) && env.has(t)) return env.get(t)!;
    return fail();
  };
  const bin = (ops: string[], sub: () => number) => (): number => {
    let v = sub();
    while (ops.includes(peek() ?? "")) {
      const op = next()!, r = sub();
      v = op === "+" ? v + r : op === "-" ? v - r : op === "*" ? v * r : op === "/" ? (r ? Math.trunc(v / r) : fail()) : op === "%" ? (r ? v % r : fail())
        : op === "<<" ? v * 2 ** r : op === ">>" ? Math.floor(v / 2 ** r) : op === "<" ? +(v < r) : op === ">" ? +(v > r) : op === "<=" ? +(v <= r) : op === ">=" ? +(v >= r)
        : op === "==" ? +(v === r) : op === "!=" ? +(v !== r) : op === "&&" ? +(!!v && !!r) : op === "||" ? +(!!v || !!r) : op === "&" ? v & r : op === "|" ? v | r : v ^ r;
    }
    return v;
  };
  const power = (): number => { const b = primary(); return peek() === "**" ? (next(), b ** power()) : b; };
  const mul = bin(["*", "/", "%"], power), add = bin(["+", "-"], mul), shift = bin(["<<", ">>"], add);
  const rel = bin(["<", ">", "<=", ">="], shift), eq = bin(["==", "!="], rel), band = bin(["&", "^", "|"], eq), land = bin(["&&", "||"], band);
  const ternary = (): number => { const c = land(); if (peek() !== "?") return c; next(); const a = ternary(); if (next() !== ":") fail(); const b = ternary(); return c ? a : b; };
  try {
    const v = ternary();
    return i === toks.length && Number.isFinite(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

/* ---------- Découpage ---------- */

/** Indice de la parenthèse fermante correspondant à `open` (ou -1). */
function matchParen(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") { depth--; if (depth === 0) return i; }
  }
  return -1;
}

/** Découpe aux virgules de premier niveau (hors parenthèses, crochets, accolades). Positions de début conservées. */
function splitTop(s: string, base: number, sep = ","): { text: string; at: number }[] {
  const out: { text: string; at: number }[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i <= s.length; i++) {
    const c = s[i];
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    if (i === s.length || (c === sep && depth === 0)) {
      const part = s.slice(start, i);
      const lead = part.length - part.trimStart().length;
      if (part.trim()) out.push({ text: part.trim(), at: base + start + lead });
      start = i + 1;
    }
  }
  return out;
}

const DIRS: Record<string, VDir> = { input: "in", output: "out", inout: "inout" };
const TYPE_WORDS = new Set(["wire", "reg", "logic", "bit", "signed", "unsigned", "var", "tri", "wand", "wor", "integer", "int", "byte", "shortint", "longint", "supply0", "supply1", "uwire"]);
const CLOCK = /^(clk|clock|i_clk|clk_i|aclk|pclk|hclk)$|^clk_|_clk$|_clock$/i;

/* ---------- Modules ---------- */

export function parseVerilog(src: string): VModule[] {
  const c = clean(src), code = c.code, out: VModule[] = [];
  const re = /\b(?:module|macromodule)\s+(?:automatic\s+|static\s+)?([A-Za-z_]\w*)/g;
  for (let m = re.exec(code); m; m = re.exec(code)) {
    const name = m[1]!;
    let i = m.index + m[0].length;
    const ws = () => { while (/\s/.test(code[i] ?? "")) i++; };
    ws();
    // Imports de paquetages (SystemVerilog) : `import p::*;` entre le nom et les paramètres.
    while (/^import\b/.test(code.slice(i))) { i = code.indexOf(";", i) + 1; ws(); }
    let paramText = "", paramAt = 0, portText = "", portAt = 0;
    if (code[i] === "#") {
      i++; ws();
      const close = matchParen(code, i);
      if (close < 0) continue;
      paramText = code.slice(i + 1, close); paramAt = i + 1; i = close + 1; ws();
    }
    if (code[i] === "(") {
      const close = matchParen(code, i);
      if (close < 0) continue;
      portText = code.slice(i + 1, close); portAt = i + 1; i = close + 1;
    }
    const semi = code.indexOf(";", i);
    const end = code.indexOf("endmodule", semi);
    const bodyAt = semi + 1, body = code.slice(bodyAt, end < 0 ? code.length : end);
    re.lastIndex = end < 0 ? code.length : end;

    const desc = (pos: number) => c.comment.get(c.lineOf(pos));
    // Paramètres : en-tête puis corps (les valeurs peuvent dépendre des précédents).
    const params: VParam[] = [], env = new Map<string, number>();
    const addParam = (decl: string, at: number, local: boolean) => {
      const eq = decl.indexOf("=");
      if (eq < 0) return;
      const lhs = decl.slice(0, eq).trim(), value = decl.slice(eq + 1).trim();
      const nm = /([A-Za-z_]\w*)\s*(?:\[[^\]]*\]\s*)*$/.exec(lhs)?.[1];
      if (!nm || /^(parameter|localparam|type)$/.test(nm)) return;
      const num = constEval(value, env);
      if (num !== undefined) env.set(nm, num);
      params.push({ name: nm, value, ...(num !== undefined ? { num } : {}), ...(local ? { local: true } : {}), ...(desc(at + decl.indexOf(nm)) ? { desc: desc(at + decl.indexOf(nm)) } : {}) });
    };
    let localHead = false;
    for (const part of splitTop(paramText, paramAt)) {
      const kw = /^(parameter|localparam)\b/.exec(part.text);
      if (kw) localHead = kw[1] === "localparam";
      addParam(part.text.replace(/^(parameter|localparam)\b/, ""), part.at, localHead);
    }
    const preg = /\b(parameter|localparam)\b([^;]*);/g;
    for (let pm = preg.exec(body); pm; pm = preg.exec(body)) {
      const text = pm[2]!, at = bodyAt + pm.index + pm[0].indexOf(text);
      // `localparam [1:0] IDLE = 0, SEND = 1;`
      for (const part of splitTop(text, at)) addParam(part.text, part.at, pm[1] === "localparam");
    }
    // typedef enum {IDLE, SEND} state_t; : valeurs = rang (pour les états)
    const enums: string[][] = [];
    const ereg = /\benum\b[^{;]*\{([^}]*)\}/g;
    for (let em = ereg.exec(body); em; em = ereg.exec(body)) enums.push(splitTop(em[1]!, 0).map(p => p.text.split("=")[0]!.trim()).filter(n => /^[A-Za-z_]\w*$/.test(n)));

    // Ports
    const ports: VPort[] = [];
    const width = (range: string | undefined): { width: number; range?: string } => {
      if (!range) return { width: 1 };
      let w = 1;
      for (const r of range.match(/\[[^\]]*\]/g) ?? []) {
        const [msb, lsb] = r.slice(1, -1).split(":");
        if (lsb === undefined) { const n = constEval(msb!, env); if (n === undefined) return { width: 1, range }; w *= n; continue; } // [N] (SystemVerilog)
        const a = constEval(msb!, env), b = constEval(lsb, env);
        if (a === undefined || b === undefined) return { width: 1, range };
        w *= Math.abs(a - b) + 1;
      }
      return { width: Math.max(1, Math.min(4096, w)), range };
    };
    /** `input wire [7:0] a` → direction, intervalle, nom. Les mots omis sont hérités de l'élément précédent. */
    const decl = (text: string, prev: { dir?: VDir; range?: string }) => {
      const words = text.replace(/\[[^\]]*\]/g, m => ` ${m.replace(/\s+/g, "")} `).split(/\s+/).filter(Boolean);
      let dir: VDir | undefined, range: string | undefined, nm: string | undefined, typed = false;
      for (const w of words) {
        if (DIRS[w]) dir = DIRS[w];
        else if (TYPE_WORDS.has(w)) typed = true;
        else if (w.startsWith("[")) { if (!nm) range = (range ?? "") + w; }
        else if (/^[A-Za-z_]\w*$/.test(w)) { if (nm && !dir) { typed = true; } nm = w; }
        else if (w === "=") break;
      }
      const head = !!dir || typed;
      return { dir: dir ?? prev.dir, range: head || range ? range : prev.range, name: nm };
    };
    const ansi = /\b(input|output|inout)\b/.test(portText);
    if (ansi) {
      let prev: { dir?: VDir; range?: string } = {};
      for (const part of splitTop(portText, portAt)) {
        const d = decl(part.text.split("=")[0]!, prev);
        if (!d.name || !d.dir) continue;
        prev = d;
        const at = part.at + part.text.lastIndexOf(d.name);
        ports.push({ name: d.name, dir: d.dir, ...width(d.range), ...(desc(at) ? { desc: desc(at) } : {}), ...(CLOCK.test(d.name) ? { clock: true } : {}) });
      }
    } else {
      const names = splitTop(portText, portAt).map(p => p.text).filter(n => /^[A-Za-z_]\w*$/.test(n));
      const found = new Map<string, VPort>();
      const dreg = /\b(input|output|inout)\b([^;]*);/g;
      for (let dm = dreg.exec(body); dm; dm = dreg.exec(body)) {
        const text = dm[0].slice(0, -1), at = bodyAt + dm.index;
        let prev: { dir?: VDir; range?: string } = {};
        for (const part of splitTop(text, at)) {
          const d = decl(part.text, prev);
          if (!d.name || !d.dir) continue;
          prev = d;
          const pos = part.at + part.text.lastIndexOf(d.name);
          found.set(d.name, { name: d.name, dir: d.dir, ...width(d.range), ...(desc(pos) ? { desc: desc(pos) } : {}), ...(CLOCK.test(d.name) ? { clock: true } : {}) });
        }
      }
      for (const n of names) { const p = found.get(n); if (p) ports.push(p); }
    }
    out.push({ name, line: c.lineOf(m.index) + 1, params, ports, fsms: findFsms(body, params, enums) });
  }
  return out;
}

/* ---------- Machines à états ---------- */

interface Stmt { kind: "assign"; lhs: string; rhs: string; conds: string[] }

/** Négation lisible : `!start`, `cnt != 7`, `x` pour `!x`. */
export function negate(c: string): string {
  const t = c.trim();
  if (/^!\s*[A-Za-z_][\w.]*$/.test(t)) return t.replace(/^!\s*/, "");
  if (/^!\s*\(.*\)$/.test(t) && matchParen(t, t.indexOf("(")) === t.length - 1) return t.replace(/^!\s*\((.*)\)$/, "$1").trim();
  if (/^[A-Za-z_][\w.]*(\[[^\]]*\])?$/.test(t)) return `!${t}`;
  const m = /^([^=!<>]+?)\s*(==|!=|<=|>=|<|>)\s*([^=!<>]+)$/.exec(t);
  if (m && !/&&|\|\|/.test(t)) return `${m[1]!.trim()} ${{ "==": "!=", "!=": "==", "<=": ">", ">=": "<", "<": ">=", ">": "<=" }[m[2]!]} ${m[3]!.trim()}`;
  return `!(${t})`;
}

const join = (conds: string[]) => conds.map(c => (/&&|\|\||\?/.test(c) && conds.length > 1 ? `(${c})` : c)).join(" && ");

/**
 * Lecture des instructions d'un bloc : `if (c) … else …`, `begin … end`, `case … endcase` (ignoré), affectations.
 * Chaque affectation porte la liste des conditions qui la gardent.
 */
function statements(src: string): Stmt[] {
  const toks = src.match(/\b(?:if|else|begin|end|case|casez|casex|endcase|unique|priority|unique0)\b|[A-Za-z_][\w.]*(?:\s*\[[^\]]*\])?|<=|==|!=|>=|&&|\|\||<<|>>|[();:=]|\d*'[sS]?[bodhBODH][\w]+|\d+|\S/g) ?? [];
  let i = 0;
  const out: Stmt[] = [];
  const peek = () => toks[i];
  const until = (stop: (t: string, depth: number) => boolean): string => {
    let depth = 0, s = "";
    while (i < toks.length) {
      const t = toks[i]!;
      if (t === "(") depth++;
      if (stop(t, depth)) break;
      if (t === ")") depth--;
      s += (s && /\w$/.test(s) && /^\w/.test(t) ? " " : /^[=!<>&|+\-*/?:]/.test(t) || /[=!<>&|+\-*/?:]$/.test(s) ? " " : "") + t;
      i++;
    }
    return s.replace(/\s+/g, " ").trim();
  };
  const stmt = (conds: string[]): void => {
    const t = peek();
    if (t === undefined) return;
    if (t === ";") { i++; return; }
    if (t === "begin") {
      i++;
      if (peek() === ":") { i += 2; } // begin : nom
      while (i < toks.length && peek() !== "end") stmt(conds);
      i++;
      if (peek() === ":") i += 2;
      return;
    }
    if (t === "unique" || t === "priority" || t === "unique0") { i++; return; }
    if (t === "if") {
      i++;
      if (peek() !== "(") return;
      i++;
      const c = until((x, d) => x === ")" && d === 0);
      i++;
      stmt([...conds, c]);
      if (peek() === "else") { i++; stmt([...conds, negate(c)]); }
      return;
    }
    if (t === "case" || t === "casez" || t === "casex") {
      // case imbriqué : on le traverse (ses affectations gardent les conditions du niveau courant).
      i++;
      let depth = 1;
      while (i < toks.length && depth) { const x = toks[i++]!; if (/^case[zx]?$/.test(x)) depth++; else if (x === "endcase") depth--; }
      return;
    }
    // Affectation : lhs (= | <=) rhs ;
    const lhs = toks[i]!;
    if (/^[A-Za-z_]/.test(lhs) && (toks[i + 1] === "=" || toks[i + 1] === "<=")) {
      i += 2;
      const rhs = until(x => x === ";");
      i++;
      out.push({ kind: "assign", lhs: lhs.replace(/\s+/g, ""), rhs, conds });
      return;
    }
    i++;
  };
  while (i < toks.length) stmt([]);
  return out;
}

function findFsms(body: string, params: VParam[], enums: string[][]): VFsm[] {
  const fsms: VFsm[] = [];
  const known = new Set([...params.map(p => p.name), ...enums.flat()]);
  const creg = /\b(?:unique\s+|priority\s+)?case[zx]?\s*\(\s*([A-Za-z_]\w*)\s*\)/g;
  for (let m = creg.exec(body); m; m = creg.exec(body)) {
    const v = m[1]!;
    // Corps du case jusqu'au endcase correspondant.
    let depth = 1, j = m.index + m[0].length;
    const kw = /\b(case[zx]?|endcase)\b/g;
    kw.lastIndex = j;
    let stop = body.length;
    for (let k = kw.exec(body); k; k = kw.exec(body)) { if (k[1] === "endcase") { if (--depth === 0) { stop = k.index; break; } } else depth++; }
    const inner = body.slice(j, stop);
    // Étiquettes de premier niveau : `IDLE:` `A, B:` `default:`.
    const items: { labels: string[]; at: number; start: number }[] = [];
    let d = 0;
    const lab = /([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*:(?!:)/y;
    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i]!;
      if (ch === "(" || ch === "[" || ch === "{") d++;
      else if (ch === ")" || ch === "]" || ch === "}") d--;
      const word = /\b(begin|end|case[zx]?|endcase)\b/y;
      word.lastIndex = i;
      const w = word.exec(inner);
      if (w && (i === 0 || !/\w/.test(inner[i - 1]!))) {
        if (w[1] === "begin" || /^case/.test(w[1]!)) d += 10; else d -= 10;
        // `begin : nom` : le nom n'est pas une étiquette
        i += w[0].length - 1;
        continue;
      }
      if (d !== 0 || (i > 0 && /[\w.]/.test(inner[i - 1]!))) continue;
      lab.lastIndex = i;
      const l = lab.exec(inner);
      if (!l) continue;
      // Une étiquette ouvre une branche : début du case, ou après `;` / `end` (pas le `:` d'un ?: ).
      const before = inner.slice(0, i).trimEnd();
      if (before && !/(;|\bend|\bendcase)$/.test(before)) continue;
      items.push({ labels: l[1]!.split(",").map(s => s.trim()), at: i, start: i + l[0].length });
      i += l[0].length - 1;
    }
    if (!items.length) continue;
    const states = [...new Set(items.flatMap(it => it.labels).filter(s => s !== "default"))];
    // Un vrai `case` d'états : au moins deux étiquettes, toutes des noms (paramètres, enum ou identifiants).
    if (states.length < 2 || !states.every(s => /^[A-Za-z_]\w*$/.test(s)) || !states.some(s => known.has(s) || /^[A-Z][A-Z0-9_]*$/.test(s))) continue;
    const transitions: VTransition[] = [];
    let nextVar = "";
    items.forEach((it, k) => {
      const clipped = inner.slice(it.start, k + 1 < items.length ? items[k + 1]!.at : inner.length);
      // `next = go ? SEND : IDLE;` → deux affectations gardées par la condition et sa négation.
      const flat = statements(clipped).flatMap(s => {
        const t = /^(.+?)\s*\?\s*([A-Za-z_]\w*)\s*:\s*([A-Za-z_]\w*)$/.exec(s.rhs);
        return t ? [{ ...s, rhs: t[2]!, conds: [...s.conds, t[1]!.replace(/^\((.*)\)$/, "$1")] }, { ...s, rhs: t[3]!, conds: [...s.conds, negate(t[1]!.replace(/^\((.*)\)$/, "$1"))] }] : [s];
      });
      for (const s of flat) {
        if (!states.includes(s.rhs)) continue;
        if (s.lhs !== v && nextVar && s.lhs !== nextVar) continue;
        if (!nextVar && s.lhs !== v) nextVar = s.lhs;
        for (const from of it.labels.filter(l => l !== "default")) {
          const cond = join(s.conds);
          if (from === s.rhs && !cond) continue; // maintien implicite
          if (!transitions.some(t => t.from === from && t.to === s.rhs && t.cond === cond)) transitions.push({ from, to: s.rhs, cond });
        }
      }
    });
    if (!transitions.length) continue;
    nextVar ||= v;
    // État de reset : `v <= ETAT` sous une condition qui parle de reset.
    let reset: string | undefined;
    for (const s of statements(body)) {
      if (s.lhs === v && states.includes(s.rhs) && s.conds.some(c => /rst|reset|clr/i.test(c))) { reset = s.rhs; break; }
    }
    if (!fsms.some(f => f.stateVar === v)) fsms.push({ stateVar: v, nextVar, states, ...(reset ? { reset } : {}), transitions });
  }
  return fsms;
}
