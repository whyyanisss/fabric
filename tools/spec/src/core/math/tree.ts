/**
 * Formule sous forme d'arbre, pour la saisie sur la page : une ligne (`Row`) est une suite d'éléments, et un élément
 * (fraction, racine, exposant, parenthèses, matrice…) contient des cases qui sont elles-mêmes des lignes.
 *
 * Le TeX reste le format enregistré. `parseTex` le lit, `rowTex` l'écrit ; ce que l'arbre ne sait pas découper
 * (commande inconnue, environnement rare) est gardé tel quel dans un seul élément, jamais perdu.
 */

export type Row = Item[];

export interface Item {
  id: number;
  /**
   * - atom : un signe ou une commande sans case (`tex`) ;
   * - text : texte droit, un atome par caractère dans `slots[0]` ;
   * - cmd : commande à cases (`tex` = `\frac`, `\sqrt`…) ; `\root` : racine n-ième [n, x] ;
   * - script : indice et/ou exposant de ce qui précède (`tex` = "_", "^" ou "_^", cases dans cet ordre) ;
   * - fence : délimiteurs `open` / `close` autour de `slots[0]` ;
   * - grid : tableau (`tex` = environnement), `cols` colonnes, cases ligne par ligne.
   */
  kind: "atom" | "text" | "cmd" | "script" | "fence" | "grid";
  tex: string;
  slots: Row[];
  open?: string;
  close?: string;
  cols?: number;
  /** Ce qui a été tapé au clavier pour l'obtenir (« pi » pour π) : permet de reconnaître un mot plus long. */
  typed?: string;
}

let next = 1;
const make = (kind: Item["kind"], tex: string, slots: Row[] = [], more: Partial<Item> = {}): Item => ({ id: next++, kind, tex, slots, ...more });
export const atom = (tex: string, typed?: string): Item => make("atom", tex, [], typed === undefined ? {} : { typed });
export const cmd = (tex: string, slots: Row[]): Item => make("cmd", tex, slots);
export const script = (tex: "_" | "^" | "_^", slots: Row[]): Item => make("script", tex, slots);
export const fence = (open: string, close: string, body: Row = []): Item => make("fence", "", [body], { open, close });
export const grid = (env: string, cols: number, slots: Row[]): Item => make("grid", env, slots, { cols });
export const text = (s: string): Item => make("text", "\\text", [[...s].map(c => atom(c))]);

/** Case vide : elle s'affiche en carré et s'enregistre `{\square}`. */
export const EMPTY = "{\\square}";

/** Nombre de cases des commandes découpées. */
export const ARITY: Record<string, number> = {
  "\\frac": 2, "\\dfrac": 2, "\\tfrac": 2, "\\binom": 2, "\\sqrt": 1, "\\root": 2, "\\overset": 2, "\\underset": 2, "\\stackrel": 2,
  "\\overline": 1, "\\underline": 1, "\\bar": 1, "\\vec": 1, "\\hat": 1, "\\widehat": 1, "\\tilde": 1, "\\widetilde": 1, "\\dot": 1, "\\ddot": 1,
  "\\overrightarrow": 1, "\\underbrace": 1, "\\overbrace": 1, "\\boxed": 1
};

export const GRIDS = new Set(["matrix", "pmatrix", "bmatrix", "Bmatrix", "vmatrix", "Vmatrix", "cases", "aligned"]);
const OPENERS: Record<string, string> = { "(": ")", "[": "]", "\\{": "\\}", "|": "|", "\\|": "\\|", "\\langle": "\\rangle", "\\lfloor": "\\rfloor", "\\lceil": "\\rceil" };
const CLOSERS = new Set([")", "]", "\\}", "\\rangle", "\\rfloor", "\\rceil"]);
export const closerOf = (open: string): string => OPENERS[open] ?? ")";

/** Commandes qui agissent sur la suite ou ne dessinent rien seules : jamais isolées pour repérer leur position. */
const UNMARKED = /^\\(limits|nolimits|displaystyle|textstyle|scriptstyle|scriptscriptstyle|rm|bf|it|cal|sf|tt|mathstrut|left|right|middle|color|over|atop|choose|not|nonumber|notag|tag|label|hline|[mhk]?kern|[mhv]?skip|[hv]space|def|let|newcommand|renewcommand|[bB]igg?[lrm]?|\\)(?![A-Za-z])/;

/* ---------- Écriture ---------- */

export interface Marks { item(i: Item): string; hole(i: Item | null, slot: number): string }

const isCommandWord = (s: string) => /^\\[A-Za-z]+$/.test(s);
const TEXT_ESCAPE: Record<string, string> = { "{": "\\{", "}": "\\}", "%": "\\%", "$": "\\$", "#": "\\#", "&": "\\&", "_": "\\_" };
/** Contenu haut : les délimiteurs doivent s'étirer. */
const tall = (r: Row): boolean => r.some(i =>
  (i.kind === "cmd" && /frac|binom|sqrt|root|brace|set|stackrel/.test(i.tex)) || i.kind === "grid"
  || (i.kind === "atom" && /^\\(sum|int|iint|oint|prod|begin|frac|dfrac)(?![A-Za-z])/.test(i.tex))
  || ((i.kind === "fence" || i.kind === "cmd") && i.slots.some(tall)));

/** TeX d'une ligne. `marks` : chaque élément est entouré d'une classe, pour retrouver sa place dans le dessin. */
export function rowTex(row: Row, marks?: Marks): string {
  let s = "";
  for (const i of row) {
    const t = itemTex(i, marks);
    // Une commande ne doit pas avaler la lettre qui suit.
    if (/\\[A-Za-z]+$/.test(s) && /^[A-Za-z]/.test(t)) s += " ";
    s += t;
  }
  return s;
}

function itemTex(i: Item, marks?: Marks): string {
  const cls = marks ? (t: string) => `\\class{${marks.item(i)}}{${t}}` : (t: string) => t;
  const slot = (k: number, blank = false): string => {
    const r = i.slots[k]!;
    if (r.length) return rowTex(r, marks);
    if (marks) return `\\class{${marks.hole(i, k)}}{\\square}`;
    return blank ? "" : EMPTY;
  };
  switch (i.kind) {
    case "atom": return UNMARKED.test(i.tex) || /^\\?\s+$/.test(i.tex) || i.tex === "'" ? i.tex : cls(i.tex);
    case "text": {
      const chars = i.slots[0]!;
      if (!marks) return `\\text{${chars.map(c => TEXT_ESCAPE[c.tex] ?? c.tex).join("")}}`;
      return chars.length ? chars.map(c => `\\class{${marks.item(c)}}{\\text{${TEXT_ESCAPE[c.tex] ?? c.tex}}}`).join("") : slot(0);
    }
    case "cmd":
      if (i.tex === "\\root") return cls(`\\sqrt[${slot(0)}]{${slot(1)}}`);
      return cls(i.tex + i.slots.map((_, k) => `{${slot(k)}}`).join(""));
    case "script":
      return [...i.tex].map((c, k) => { const t = slot(k); return !marks && t.length === 1 ? c + t : `${c}{${t}}`; }).join("");
    case "fence": {
      const body = i.slots[0]!, [open, close] = [i.open!, i.close!];
      const word = (t: string) => (isCommandWord(t) ? `${t} ` : t);
      // Simples signes quand ils suffisent ; étirés autour d'un contenu haut, d'un intervalle ouvert `[0, 1[`, ou d'un
      // signe en tête entre barres (sinon « |−x| » est espacé comme une soustraction).
      const bar = open === "|" || open === "\\|";
      const plain = bar ? close === open && !/^(?:[-+=<>]|\\(?:pm|mp|le|ge)\b)/.test(body[0]?.tex ?? "") && !body.some(i => i.kind === "fence" && i.open === open) : OPENERS[open] && CLOSERS.has(close);
      if (!plain || tall(body)) return `{${cls(`\\left${word(open)}${body.length ? rowTex(body, marks) : slot(0)}\\right${word(close)}`)}}`;
      return cls(word(open)) + slot(0) + cls(word(close));
    }
    case "grid": {
      const cols = i.cols!, blank = i.tex === "aligned", rows: string[] = [];
      for (let k = 0; k < i.slots.length; k += cols) rows.push(Array.from({ length: cols }, (_, c) => slot(k + c, blank)).join(" & "));
      return `\\begin{${i.tex}} ${rows.join(" \\\\ ")} \\end{${i.tex}}`;
    }
  }
}

/** TeX enregistré d'une formule entière. */
export const formulaTex = (root: Row): string => (root.length ? rowTex(root).trim() : EMPTY);

/* ---------- Lecture ---------- */

class Reader {
  i = 0;
  /** Délimiteurs déjà reconnus sans partenaire : relus comme de simples signes. */
  private readonly alone = new Set<number>();
  private readonly s: string;
  constructor(s: string) { this.s = s; }

  private skip(): void { while (/\s/.test(this.s[this.i] ?? "")) this.i++; }

  /** Prochain signe ou commande, sans l'avancer. */
  private peek(): string {
    this.skip();
    const s = this.s, i = this.i;
    if (i >= s.length) return "";
    if (s[i] !== "\\") return String.fromCodePoint(s.codePointAt(i)!);
    return /^\\(?:[A-Za-z]+\*?|[\s\S]|$)/.exec(s.slice(i))![0];
  }

  private take(): string { const t = this.peek(); this.i += t.length; return t; }

  /** Contenu brut d'un groupe `{…}` (le curseur est sur l'accolade). */
  private group(): string {
    this.skip();
    const start = ++this.i;
    let depth = 1;
    for (; this.i < this.s.length; this.i++) {
      const c = this.s[this.i]!;
      if (c === "\\") { this.i++; continue; }
      if (c === "{") depth++;
      else if (c === "}" && --depth === 0) return this.s.slice(start, this.i++);
    }
    throw new Error("accolade non fermée");
  }

  /** Toute la source. */
  all(): Row {
    const r = this.row(() => false);
    if (this.peek()) throw new Error("accolade fermante en trop");
    return r;
  }

  row(stop: (t: string) => boolean): Row {
    const out: Row = [];
    for (;;) {
      const t = this.peek();
      if (!t || t === "}" || stop(t)) return out;
      this.one(t, out);
    }
  }

  /** Argument d'une commande : un groupe, ou le signe suivant. */
  private arg(): Row {
    if (this.peek() === "{") return parseSlot(this.group());
    const out: Row = [], t = this.peek();
    if (!t || t === "}" || t === "&") return out;
    this.one(t, out);
    return out;
  }

  private delimited(open: string, stop: (t: string) => boolean): Item | null {
    const start = this.i;
    if (!this.alone.has(start)) {
      this.take();
      const body = this.row(t => stop(t) || t === "&" || t === "\\\\" || t === "\\right" || t === "\\end");
      if (stop(this.peek())) return fence(open, this.take(), body);
      this.alone.add(start);
    }
    this.i = start;
    return null;
  }

  private one(t: string, out: Row): void {
    if (t === "{") { out.push(...groupItems(this.group())); return; }
    if (t === "^" || t === "_") {
      this.take();
      const body = this.arg(), last = out.at(-1);
      if (last?.kind === "script" && !last.tex.includes(t)) {
        last.slots = t === "^" ? [last.slots[0]!, body] : [body, last.slots[0]!];
        last.tex = "_^";
      } else out.push(script(t, [body]));
      return;
    }
    if (OPENERS[t]) {
      const bar = t === "|" || t === "\\|";
      const f = this.delimited(t, x => (bar ? x === t : CLOSERS.has(x)));
      if (f) { out.push(f); return; }
    }
    if (t === "\\left") {
      this.take();
      const open = this.take(), body = this.row(x => x === "\\right");
      if (this.take() !== "\\right") throw new Error("\\left sans \\right");
      out.push(fence(open, this.take(), body));
      return;
    }
    if (t === "\\begin") { out.push(this.environment()); return; }
    this.take();
    if (t === "\\text" || t === "\\mbox") {
      const raw = this.peek() === "{" ? this.group() : this.take(), plain = raw.replace(/\\([{}%$#&_])/g, "$1");
      // Commandes ou formules dans le texte : gardées telles quelles.
      out.push(/\\[A-Za-z(]|(?<!\\)\$/.test(raw) ? atom(`${t}{${raw}}`) : text(plain));
      return;
    }
    if (t === "\\sqrt") {
      if (this.peek() !== "[") { out.push(cmd(t, [this.arg()])); return; }
      this.take();
      const n = this.row(x => x === "]");
      this.take();
      out.push(cmd("\\root", [n, this.arg()]));
      return;
    }
    if (ARITY[t] && t !== "\\root") { out.push(cmd(t, Array.from({ length: ARITY[t]! }, () => this.arg()))); return; }
    if (!isCommandWord(t)) { out.push(atom(t)); return; }
    // Commande inconnue : avec ses groupes, en un seul élément.
    let raw = t, args = false;
    while (!SYMBOLIC.has(t) && this.s[this.i] === "{") { raw += `{${this.group()}}`; args = true; }
    out.push(atom(args ? raw : `${t} `));
  }

  private environment(): Item {
    const start = this.i;
    this.take();
    const env = this.group();
    if (!GRIDS.has(env)) {
      // Environnement non découpé : gardé tel quel jusqu'à sa fin.
      const re = new RegExp(`\\\\(begin|end)\\{${env.replace(/[^\w]/g, "\\$&")}\\}`, "g");
      re.lastIndex = start;
      let depth = 0;
      for (let m = re.exec(this.s); m; m = re.exec(this.s)) if ((depth += m[1] === "begin" ? 1 : -1) === 0) { this.i = re.lastIndex; return atom(this.s.slice(start, this.i)); }
      throw new Error(`\\end{${env}} manquant`);
    }
    const rows: Row[][] = [[]];
    for (;;) {
      rows.at(-1)!.push(slotOf(this.row(t => t === "&" || t === "\\\\" || t === "\\end")));
      const t = this.take();
      if (t === "\\\\") rows.push([]);
      else if (t === "\\end") { this.group(); break; }
      else if (t !== "&") throw new Error(`\\end{${env}} manquant`);
    }
    // « \\ » final : pas de ligne vide en plus.
    if (rows.length > 1 && rows.at(-1)!.length === 1 && !rows.at(-1)![0]!.length) rows.pop();
    const cols = Math.max(...rows.map(r => r.length));
    return grid(env, cols, rows.flatMap(r => [...r, ...Array.from({ length: cols - r.length }, (): Row => [])]));
  }
}

/** Commandes sans argument suivies parfois d'un groupe (`\sum{…}`, `\pi{…}`). */
const SYMBOLIC = new Set(("alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi varphi chi psi omega "
  + "Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega sum prod int iint oint infty partial nabla sin cos tan ln log exp lim max min det arg quad qquad "
  + "cdot times to in le ge leq geq ne neq approx equiv").split(" ").map(s => `\\${s}`));

const isHole = (r: Row) => r.length === 1 && r[0]!.kind === "atom" && r[0]!.tex.trim() === "\\square";
/** Une case qui ne contient que ▢ est vide. */
const slotOf = (r: Row): Row => (isHole(r) ? [] : r);
const parseSlot = (tex: string): Row => slotOf(new Reader(tex).all());

/** Groupe `{…}` hors argument : ses éléments, sauf s'il porte un réglage local ou isole un signe (`{,}`). */
function groupItems(raw: string): Row {
  const t = raw.trim();
  if (/^\\(rm|bf|it|cal|sf|tt|displaystyle|textstyle|scriptstyle|color)(?![A-Za-z])/.test(t) || /\\(over|atop|choose)(?![A-Za-z])/.test(t) || (t && /^(?:[^A-Za-z0-9\\{]|\\[,;:!%])$/.test(t))) return [atom(`{${raw}}`)];
  return new Reader(raw).all();
}

/** Lit une source TeX. Source que l'arbre ne comprend pas : un seul élément qui la contient telle quelle. */
export function parseTex(tex: string): Row {
  const src = tex.trim();
  if (!src) return [];
  try { return parseSlot(src); } catch { return [atom(src)]; }
}

/* ---------- Parcours ---------- */

/** Visite toutes les lignes, dans l'ordre de lecture. */
export function eachRow(root: Row, fn: (row: Row, parent: Item | null, slot: number, depth: number) => void): void {
  const walk = (row: Row, parent: Item | null, slot: number, depth: number) => {
    fn(row, parent, slot, depth);
    for (const i of row) i.slots.forEach((r, k) => walk(r, i, k, depth + 1));
  };
  walk(root, null, 0, 0);
}

export interface Place { row: Row; index: number; item: Item; slot: number }

/** Chemin de la racine à une ligne : élément traversé et case empruntée à chaque niveau. */
export function pathTo(root: Row, target: Row): Place[] | null {
  if (root === target) return [];
  for (let index = 0; index < root.length; index++) {
    const item = root[index]!;
    for (let slot = 0; slot < item.slots.length; slot++) {
      const p = pathTo(item.slots[slot]!, target);
      if (p) return [{ row: root, index, item, slot }, ...p];
    }
  }
  return null;
}
