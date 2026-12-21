import { ARITY, GRIDS, atom, closerOf, cmd, fence, formulaTex, grid, parseTex, pathTo, eachRow, rowTex, script, text, type Item, type Place, type Row } from "./tree.ts";
import { CHARS, TEXT_WORDS, WORDS, isBigOperator, isFunction, isOperator } from "./symbols.ts";

/**
 * Saisie d'une formule au clavier, sans dessin ni DOM : un arbre, un curseur (ligne + position) et une sélection dans
 * une même ligne.
 *
 * On tape comme sur une calculatrice et la formule se construit : `1/(1+x^2)` donne la fraction, `sqrt`, `pi`, `<=`
 * deviennent √, π, ≤. Une case ouverte par `/`, `^` ou `_` est « automatique » : l'opérateur suivant en sort
 * (`x^2+1` = x² + 1), et ses parenthèses, devenues inutiles, disparaissent (`e^(-t/2)`). Une case ouverte par un bouton,
 * un clic ou les flèches ne l'est pas : on y tape ce qu'on veut, Tab ou → en sort. Le TeX (`\frac{1}{2}`) marche aussi.
 */
interface Snapshot { root: Row; path: [number, number][]; at: number; tex: string }

const FONTS = new Set(["mathbb", "mathcal", "mathbf", "mathfrak", "boldsymbol", "mathsf"]);
const HISTORY_MAX = 300;
/** Ligne d'un tableau sans rien d'écrit (le « = » posé d'avance dans un calcul aligné ne compte pas). */
const blankLine = (g: Item, r: number): boolean =>
  g.slots.slice(r * g.cols!, (r + 1) * g.cols!).every(s => !s.length || (g.tex === "aligned" && s.length === 1 && s[0]!.tex === "="));

const isSpace = (i: Item | undefined): boolean => i?.kind === "atom" && /^\\(?: |quad )$/.test(i.tex);
const isSquare = (i: Item): boolean => i.kind === "atom" && i.tex.trim() === "\\square";

export class FormulaEditor {
  root: Row;
  /** Ligne du curseur (la racine, ou la case d'un élément) et position dans cette ligne. */
  row: Row;
  at: number;
  /** Autre bout de la sélection, dans la même ligne. */
  anchor: number | null = null;
  /** Commande TeX en cours de frappe après `\` (sans la barre), ou null. */
  entry: string | null = null;
  /** `\mathbb` et autres : la lettre suivante prend cette police. */
  private font: string | null = null;
  private readonly autos = new Set<Row>();
  /** Case ouverte par un mot (« sqrt ») : « sqrt(t) » y met t, sans les parenthèses, et en sort. */
  private worded: Row | null = null;
  private spaced = false;
  private undos: Snapshot[] = [];
  private redos: Snapshot[] = [];

  constructor(tex: string) {
    this.root = this.row = parseTex(tex);
    this.at = this.root.length;
  }

  get tex(): string { return formulaTex(this.root); }
  get empty(): boolean { return this.root.length === 0; }

  /* ---------- Repères ---------- */

  /** Chemin de la racine à la ligne du curseur. */
  get path(): Place[] { return pathTo(this.root, this.row) ?? []; }
  private parent(): Place | undefined { return this.path.at(-1); }

  /** Bornes de la sélection, ou null. */
  get selection(): [number, number] | null {
    return this.anchor === null || this.anchor === this.at ? null : [Math.min(this.anchor, this.at), Math.max(this.anchor, this.at)];
  }

  /** Tableau qui contient le curseur (matrice, morceaux), et la case. */
  get grid(): Place | undefined { return this.path.filter(p => p.item.kind === "grid").at(-1); }

  /* ---------- Historique ---------- */

  private snapshot(): Snapshot {
    return { root: structuredClone(this.root), path: this.path.map(p => [p.index, p.slot]), at: this.at, tex: this.tex };
  }

  private restore(s: Snapshot): void {
    this.root = this.row = s.root;
    for (const [i, k] of s.path) this.row = this.row[i]!.slots[k]!;
    this.at = s.at;
    this.anchor = null;
    this.entry = this.font = null;
    this.autos.clear();
  }

  /** Exécute une modification et l'ajoute à l'historique si la formule a changé. */
  private change(fn: () => void): void {
    const before = this.snapshot();
    fn();
    if (this.tex === before.tex) return;
    this.undos.push(before);
    if (this.undos.length > HISTORY_MAX) this.undos.shift();
    this.redos = [];
  }

  undo(): void { this.swap(this.undos, this.redos); }
  redo(): void { this.swap(this.redos, this.undos); }
  private swap(from: Snapshot[], to: Snapshot[]): void {
    if (this.entry !== null) { this.entry = null; return; }
    const s = from.pop();
    if (!s) return;
    to.push(this.snapshot());
    this.restore(s);
  }

  /* ---------- Frappe ---------- */

  type(s: string): void {
    for (const c of s.normalize("NFC")) this.key(c);
  }

  private key(c: string): void {
    if (this.entry !== null && this.entryKey(c)) return;
    if (this.font) {
      if (c === "{") return;
      const f = this.font;
      this.font = null;
      if (/[A-Za-z0-9]/.test(c)) { this.change(() => this.put(atom(`\\${f}{${c}}`))); return; }
    }
    if (this.parent()?.item.kind === "text") {
      if (c === '"') this.exit(); else this.change(() => this.put(atom(c)));
      return;
    }
    const spaced = this.spaced;
    this.spaced = c === " ";
    if (c === "\\") { this.entry = ""; return; }
    if (c === " ") { this.change(() => this.space()); return; }
    if (c === '"') { this.structure("text"); return; }
    if (c === "^" || c === "_") { this.change(() => this.script(c, true)); return; }
    if (c === "/") { this.change(() => this.fraction()); return; }
    if (c === "²" || c === "³") { this.type(c === "²" ? "^2" : "^3"); this.change(() => this.breakOut()); return; }
    // « ^ » est une touche morte : « ^ » puis « e » arrive en « ê ».
    if (/[âêîôûÂÊÎÔÛ]/.test(c)) { this.type(`^${c.normalize("NFD")[0]!}`); return; }
    if (/\p{L}/u.test(c) && /[^\x00-\x7f]/.test(c) && !CHARS[c]) { this.change(() => this.toText(c)); return; }
    if (c === "{" && this.texBrace()) return;
    if ("([{".includes(c)) { this.change(() => this.open(c === "{" ? "\\{" : c)); return; }
    if (")]}".includes(c)) { this.change(() => this.close(c === "}" ? "\\}" : c)); return; }
    if (c === "|") { this.change(() => this.bar()); return; }
    if (c === "&" && this.grid) { this.change(() => this.nextCell()); return; }
    if (c === "&" || c === "$" || c === "\n") return;
    if (/[A-Za-z]/.test(c)) this.change(() => this.put(atom(c, c)));
    else if (/[0-9]/.test(c)) this.change(() => this.digit(c, spaced));
    else if (c === "'") this.change(() => this.prime());
    else if (c in CHARS || /[\x21-\x7e]/.test(c)) this.change(() => this.operator(c));
    else return;
    // Étape à part : Ctrl+Z rend les lettres tapées.
    this.change(() => this.autoWord());
  }

  /** Insère à la place de la sélection. */
  private put(...items: Item[]): void {
    this.cut();
    // Espace avant un opérateur : la frappe habituelle « x = 1 », déjà espacée par la mise en page.
    const first = items[0];
    if (first?.kind === "atom" && !isSpace(first) && isOperator(first.tex) && this.parent()?.item.kind !== "text") this.dropSpace();
    this.row.splice(this.at, 0, ...items);
    this.at += items.length;
  }

  /** Retire la sélection et la renvoie. */
  private cut(): Row {
    const s = this.selection;
    this.anchor = null;
    if (!s) return [];
    this.at = s[0];
    return this.row.splice(s[0], s[1] - s[0]);
  }

  private digit(c: string, spaced: boolean): void {
    this.cut();
    // Virgule entre deux chiffres : décimale, sans l'espace d'une énumération.
    const comma = this.row[this.at - 1], before = this.row[this.at - 2];
    if (!spaced && comma?.tex === "," && before && /^\d$/.test(before.tex)) { comma.tex = "{,}"; delete comma.typed; }
    this.put(atom(c, c));
  }

  private operator(c: string): void {
    if (!"!.".includes(c) && !(this.row.length === 0 && "+-*".includes(c))) this.breakOut();
    const v = CHARS[c] ?? c;
    if (v.startsWith("#")) { this.build(v.slice(1)); return; }
    this.cut();
    if (v.startsWith("^")) { this.script("^", false); this.put(atom(v.slice(1))); this.exit(); return; }
    this.put(atom(v, c));
  }

  /** Retire l'espace simple laissée juste avant le curseur. */
  private dropSpace(): void {
    if (this.row[this.at - 1]?.tex === "\\ ") this.row.splice(--this.at, 1);
  }

  private prime(): void {
    this.breakOut();
    const prev = this.row[this.at - 1];
    // Prime après un exposant : dans l'exposant (TeX refuse x^2').
    if (prev?.kind === "script" && prev.tex.includes("^")) prev.slots[prev.tex.indexOf("^")]!.push(atom("\\prime "));
    else this.put(atom("'"));
  }

  private space(): void {
    if (this.selection) { this.at = this.selection[1]; this.anchor = null; return; }
    if (this.autos.has(this.row)) { this.exit(); return; }
    const run = this.letters();
    if (TEXT_WORDS.has(run.word)) {
      this.row.splice(run.from, this.at - run.from, text(`${run.from ? " " : ""}${run.word} `));
      this.at = run.from + 1;
      if (isSpace(this.row[run.from - 1])) { this.row.splice(run.from - 1, 1); this.at--; }
      return;
    }
    const prev = this.row[this.at - 1];
    // Rien à ajouter après un opérateur, un texte ou un mot converti (« pi » puis espace, comme en TeX).
    if (!prev || prev.kind === "text" || (prev.typed?.length ?? 0) > 1 || (prev.kind === "atom" && !isSpace(prev) && (isOperator(prev.tex) || isFunction(prev.tex)))) return;
    if (isSpace(prev)) prev.tex = "\\quad ";
    else this.put(atom("\\ "));
  }

  /** Lettres tapées juste avant le curseur (« sin » converti compte pour ses trois lettres). */
  private letters(): { from: number; word: string } {
    let from = this.at, word = "";
    while (from > 0 && /^[A-Za-z]+$/.test(this.row[from - 1]!.typed ?? "")) word = this.row[--from]!.typed! + word;
    return { from, word };
  }

  /** Lettre accentuée : le mot commencé est du texte. */
  private toText(c: string): void {
    this.cut();
    const run = this.letters(), t = text(run.word + c);
    this.row.splice(run.from, this.at - run.from, t);
    this.row = t.slots[0]!;
    this.at = this.row.length;
  }

  /** Remplace le plus long mot connu qui se termine au curseur. */
  private autoWord(): void {
    let from = this.at, len = 0;
    while (from > 0 && this.row[from - 1]!.typed !== undefined && len < 12) len += this.row[--from]!.typed!.length;
    const bounds = this.path.some(p => p.item.kind === "script" && p.item.tex[p.slot] === "_");
    for (; from < this.at; from++) {
      const word = this.row.slice(from, this.at).map(i => i.typed).join(""), v = WORDS.get(word);
      if (!v || (from === this.at - 1 && this.row[from]!.tex !== word)) continue;
      if (bounds && /^#(int|sum|prod|lim)$/.test(v)) continue; // V_int, x_lim
      this.row.splice(from, this.at - from);
      this.at = from;
      if (v.startsWith("#")) this.build(v.slice(1)); else this.put(atom(v, word));
      if (v === "#sqrt" || v === "#vec") this.worded = this.row;
      return;
    }
  }

  /* ---------- Commande TeX tapée ---------- */

  /** Touche pendant la frappe d'une commande ; true si elle est consommée. */
  private entryKey(c: string): boolean {
    const e = this.entry!;
    if (e.includes("{")) {
      if (c !== "}") { this.entry = e + c; return true; }
      this.entry = null;
      const [what, env] = e.split("{") as [string, string];
      if (what === "end") { const g = this.grid; if (g) this.place(g.row, g.index + 1); }
      else if (GRIDS.has(env)) this.change(() => this.table(env));
      return true;
    }
    if (/[A-Za-z]/.test(c) || (c === "{" && /^(begin|end)$/.test(e))) { this.entry = e + c; return true; }
    if (e === "") {
      this.entry = null;
      if (c === "{" || c === "|") this.change(() => this.open(`\\${c}`));
      else if (c === "}") this.change(() => this.close("\\}"));
      else if (c === "\\") this.newline();
      else if (",;:! %#&$_".includes(c)) this.change(() => this.put(atom(`\\${c}`)));
      return true;
    }
    this.finishEntry();
    return c === " ";
  }

  /** Termine la commande en cours (`\alpha` puis espace, Entrée, Tab ou un autre signe). */
  finishEntry(): void {
    const e = this.entry;
    this.entry = null;
    if (!e || e.includes("{") || e === "left" || e === "right") return;
    if (FONTS.has(e)) { this.font = e; return; }
    this.change(() => {
      const name = `\\${e}`;
      if (e === "text" || e === "mbox" || e === "mathrm") this.build("text");
      else if (GRIDS.has(e)) this.table(e);
      else if (ARITY[name] && name !== "\\root") this.command(name);
      else this.put(atom(`${name} `));
    });
  }

  /* ---------- Structures ---------- */

  /** Bouton de la palette : structure (`#frac`…) ou signe TeX. */
  insert(what: string): void {
    if (this.entry !== null) this.finishEntry();
    if (what.startsWith("#")) { this.structure(what.slice(1)); return; }
    this.change(() => {
      this.settle();
      if (what.startsWith("^")) { this.script("^", false); this.put(atom(what.slice(1))); this.exit(); } else this.put(atom(what));
    });
  }

  private structure(name: string): void {
    this.change(() => { if (name !== "text") this.settle(); this.build(name); });
  }

  private build(name: string): void {
    switch (name) {
      case "frac": this.command("\\frac"); return;
      case "sup": case "sub": this.script(name === "sup" ? "^" : "_", false); return;
      case "sum": case "prod": case "int": case "lim": {
        this.anchor = null;
        const bounds: Row[] = name === "lim" ? [[]] : [[], []];
        this.put(atom(`\\${name} `), script(name === "lim" ? "_" : "_^", bounds));
        this.enter(bounds[0]!, 0);
        return;
      }
      case "paren": this.open("("); return;
      case "bracket": this.open("["); return;
      case "abs": this.open("|"); return;
      case "cases": this.table("cases"); return;
      case "matrix": this.table("bmatrix"); return;
      case "text": {
        const t = text("");
        this.anchor = null;
        if (this.row.length) this.breakOut();
        this.put(t);
        this.enter(t.slots[0]!, 0);
        return;
      }
      default: this.command(`\\${name}`);
    }
  }

  /** Commande à cases ; la sélection remplit la première. */
  private command(name: string): void {
    const body = this.cut(), n = ARITY[name] ?? 1, slots = Array.from({ length: n }, (_, k): Row => (k === (name === "\\root" ? 1 : 0) ? body : []));
    this.put(cmd(name, slots));
    const k = body.length ? slots.findIndex(r => !r.length) : 0;
    if (k >= 0) this.enter(slots[k]!, 0); else this.enter(slots[0]!, body.length);
  }

  private table(env: string): void {
    const body = this.cut(), g = grid(env, 2, [body, [], [], []]);
    this.put(g);
    this.enter(g.slots[body.length ? 1 : 0]!, 0);
  }

  private enter(row: Row, at: number): void { this.row = row; this.at = at; this.anchor = null; }

  /** Un « / » prend ce qui précède au numérateur, jusqu'à l'opérateur d'avant. */
  private fraction(): void {
    let num = this.cut();
    if (!num.length) {
      this.breakOut();
      let k = this.at;
      while (k > 0 && this.operand(k - 1)) k--;
      num = this.row.splice(k, this.at - k);
      this.at = k;
    }
    const den: Row = [];
    this.put(cmd("\\frac", [this.unwrap(num), den]));
    if (num.length) { this.enter(den, 0); this.autos.add(den); }
    else this.enter(num, 0);
  }

  private operand(k: number): boolean {
    const i = this.row[k]!;
    if (i.kind === "script") return !isBigOperator(this.row[k - 1]?.tex ?? "");
    return i.kind !== "text" && !(i.kind === "atom" && isOperator(i.tex));
  }

  /** « (…) » seul : son contenu. */
  private unwrap(r: Row): Row {
    const f = r[0];
    return r.length === 1 && f!.kind === "fence" && f!.open === "(" && f!.close === ")" ? f!.slots[0]! : r;
  }

  private script(c: "^" | "_", auto: boolean): void {
    if (this.selection) { this.at = this.selection[1]; this.anchor = null; }
    const p = this.parent();
    if (p?.item.kind === "script") {
      const k = p.item.tex.indexOf(c), target = p.item.slots[k];
      if (target === this.row && !this.row.length) { if (auto) this.autos.add(this.row); return; } // « sum » puis « _ »
      if (this.autos.has(this.row) || (this.at === this.row.length && isBigOperator(p.row[p.index - 1]?.tex ?? ""))) {
        // x_i^2 : l'autre case du même élément. x^2^3 reste une puissance de puissance.
        if (target && target !== this.row && !target.length) { this.strip(p); this.enter(target, 0); if (auto) this.autos.add(target); return; }
        if (!target) this.exit();
      }
    }
    let s = this.row[this.at - 1];
    if (s?.kind !== "script") s = this.row[this.at]?.kind === "script" ? this.row[this.at] : undefined;
    if (!s) { s = script(c, [[]]); this.put(s); }
    else if (!s.tex.includes(c)) { s.slots = c === "^" ? [s.slots[0]!, []] : [[], s.slots[0]!]; s.tex = "_^"; }
    const slot = s.slots[s.tex.indexOf(c)]!;
    this.enter(slot, slot.length);
    if (auto && !slot.length) this.autos.add(slot);
  }

  /* ---------- Délimiteurs ---------- */

  /** « ^{ », « \frac{ » : l'accolade TeX ouvre la case, elle ne s'écrit pas. */
  private texBrace(): boolean {
    const kind = this.parent()?.item.kind;
    if (this.row.length || (kind !== "cmd" && kind !== "script")) return false;
    this.autos.delete(this.row);
    return true;
  }

  private open(o: string): void {
    const picked = this.cut();
    if (picked.length) { this.put(fence(o, closerOf(o), picked)); return; }
    // Devant une expression, la parenthèse prend la suite ; la fermante tapée ensuite la coupe où l'on veut.
    const f = fence(o, closerOf(o), this.row.splice(this.at));
    this.put(f);
    this.enter(f.slots[0]!, 0);
  }

  private close(c: string): void {
    this.cut();
    const path = this.path;
    let k = path.length - 1;
    while (k >= 0 && path[k]!.item.kind !== "fence" && path[k]!.item.kind !== "grid") k--;
    const f = path[k]?.item.kind === "fence" ? path[k]!.item : null;
    if (c === "\\}" && f?.open !== "\\{") { this.next(); return; } // fin d'une case TeX
    if (!f) { this.breakOut(); this.put(atom(c, c)); return; }
    while (this.parent()!.item !== f) this.exit();
    this.dropSpace();
    const rest = this.row.splice(this.at);
    f.close = c;
    this.exit();
    this.row.splice(this.at, 0, ...rest);
    if (this.row === this.worded && this.unwrap(this.row) !== this.row) { this.autos.add(this.row); this.exit(); }
  }

  /** « | » ouvre une valeur absolue, ou ferme celle qui est ouverte. */
  private bar(): void {
    const f = this.path.filter(p => p.item.kind === "fence").at(-1);
    if (f?.item.open === "|" && f.item.slots[0]!.length && !this.selection) this.close("|");
    else { if (this.row.length) this.breakOut(); this.open("|"); }
  }

  /* ---------- Tableaux ---------- */

  private nextCell(): void {
    const g = this.grid!, k = g.slot + 1;
    if (k % g.item.cols! !== 0) this.enter(g.item.slots[k]!, 0);
    else { this.column(1); this.enter(this.grid!.item.slots[this.grid!.slot + 1]!, 0); }
  }

  /** Ajoute (1) ou retire (-1) une ligne après celle du curseur. */
  line(d: 1 | -1): void {
    this.change(() => {
      const g = this.grid;
      if (!g) return;
      const { cols, slots } = g.item as Required<Item>, r = Math.floor(g.slot / cols);
      if (d > 0) { slots.splice((r + 1) * cols, 0, ...Array.from({ length: cols }, (): Row => [])); this.enter(slots[(r + 1) * cols]!, 0); return; }
      if (slots.length <= cols) return;
      slots.splice(r * cols, cols);
      const to = slots[Math.min(slots.length / cols - 1, r) * cols]!;
      this.enter(to, to.length);
    });
  }

  /** Ajoute (1) ou retire (-1) une colonne après celle du curseur. */
  column(d: 1 | -1): void {
    this.change(() => {
      const g = this.grid;
      if (!g || (d < 0 && g.item.cols! < 2)) return;
      const { cols, slots } = g.item as Required<Item>, c = g.slot % cols, r = Math.floor(g.slot / cols);
      const rows = Array.from({ length: slots.length / cols }, (_, i) => slots.slice(i * cols, (i + 1) * cols));
      for (const x of rows) if (d > 0) x.splice(c + 1, 0, []); else x.splice(c, 1);
      g.item.slots = rows.flat();
      g.item.cols = cols + d;
      const to = rows[r]![d > 0 ? c + 1 : Math.max(0, c - 1)]!;
      this.enter(to, to.length);
    });
  }

  /**
   * Entrée dans un tableau : ligne suivante, créée si elle n'est pas déjà là, vide ; sur une dernière ligne laissée
   * vide, elle la retire et sort du tableau. false hors d'un tableau (la formule est finie).
   */
  enterKey(): boolean {
    if (this.entry !== null) { this.finishEntry(); return true; }
    const g = this.grid;
    if (!g) return false;
    const { cols, slots } = g.item as Required<Item>, r = Math.floor(g.slot / cols), rows = slots.length / cols;
    if (r > 0 && r === rows - 1 && blankLine(g.item, r)) {
      this.change(() => { this.settle(); slots.splice(r * cols, cols); this.enter(g.row, g.index + 1); });
    } else if (r + 1 < rows && blankLine(g.item, r + 1)) this.change(() => { this.settle(); this.enter(slots[(r + 1) * cols]!, 0); });
    else this.line(1);
    return true;
  }

  /** Maj+Entrée : calcul sur plusieurs lignes, aligné sur le signe égal. */
  newline(): void {
    if (this.grid) { this.line(1); return; }
    this.change(() => {
      this.settle();
      const all = this.root.splice(0), k = all.findIndex(i => i.tex === "=");
      const g = grid("aligned", 2, [k < 0 ? all : all.slice(0, k), k < 0 ? [] : all.slice(k), [], k < 0 ? [] : [atom("=")]]);
      this.root.push(g);
      const to = g.slots[k < 0 ? 2 : 3]!;
      this.enter(to, to.length);
    });
  }

  /* ---------- Déplacements ---------- */

  /** Retire les parenthèses d'une case automatique qu'on quitte, et l'espace laissée au bout. */
  private strip(p: Place): void {
    const r = p.item.slots[p.slot]!;
    if (p.item.kind !== "text") while (isSpace(r.at(-1))) r.pop();
    if (this.autos.delete(r)) {
      const inner = this.unwrap(r);
      if (inner !== r) { if (this.row === r) { this.at = this.at ? inner.length : 0; this.row = inner; } p.item.slots[p.slot] = inner; }
    }
    this.at = Math.min(this.at, this.row.length);
  }

  /** Sort de la case, à droite de l'élément. */
  private exit(): boolean {
    const p = this.parent();
    if (!p) return false;
    this.strip(p);
    this.enter(p.row, p.index + 1);
    return true;
  }

  /** Sort des cases automatiques : la frappe reprend au niveau d'où elles ont été ouvertes. */
  private breakOut(): void {
    while (this.autos.has(this.row)) this.exit();
  }

  /** Déplacement volontaire : plus aucune case n'est automatique. */
  private settle(): void {
    for (const r of [...this.autos]) { const p = pathTo(this.root, r)?.at(-1); if (p) this.strip(p); }
    this.autos.clear();
  }

  /** Case suivante de l'élément, sinon la sortie. */
  private next(): void {
    const p = this.parent();
    if (!p) return;
    const to = p.item.slots[p.slot + 1];
    if (!to) { this.exit(); return; }
    this.strip(p);
    this.enter(p.item.slots[p.slot + 1]!, 0);
  }

  move(dir: 1 | -1, extend = false): void {
    if (this.entry !== null) this.finishEntry();
    if (extend) {
      this.anchor ??= this.at;
      const to = this.at + dir;
      if (to >= 0 && to <= this.row.length) { this.at = to; return; }
      const p = this.parent(); // au bout de la case : tout l'élément
      if (p) { this.row = p.row; this.anchor = dir > 0 ? p.index : p.index + 1; this.at = dir > 0 ? p.index + 1 : p.index; }
      return;
    }
    const s = this.selection;
    this.anchor = null;
    if (s) { this.at = dir > 0 ? s[1] : s[0]; return; }
    this.change(() => {
      const i = this.row[dir > 0 ? this.at : this.at - 1];
      if (i) {
        if (!i.slots.length) this.at += dir;
        else { const to = dir > 0 ? i.slots[0]! : i.slots.at(-1)!; this.enter(to, dir > 0 ? 0 : to.length); }
      } else if (dir > 0) this.next();
      else {
        const p = this.parent();
        if (!p) return;
        const to = p.item.slots[p.slot - 1];
        if (to) this.enter(to, to.length); else this.enter(p.row, p.index);
      }
    });
    this.autos.clear();
  }

  /** Début ou fin de la ligne ; déjà au bout : de la formule. */
  edge(dir: 1 | -1, extend = false): void {
    if (extend) this.anchor ??= this.at; else this.anchor = null;
    const to = dir > 0 ? this.row.length : 0;
    if (this.at === to && !extend) { this.change(() => this.settle()); this.row = this.root; }
    this.at = dir > 0 ? this.row.length : 0;
  }

  /** Tab : case vide suivante (ou précédente) ; aucune : sortie de la case. */
  tab(back = false): void {
    if (this.entry !== null) { this.finishEntry(); return; }
    this.change(() => {
      const from = this.row;
      const holes: Row[] = [], order: Row[] = [];
      const squares: { row: Row; at: number }[] = [];
      eachRow(this.root, r => { order.push(r); if (!r.length && r !== this.root) holes.push(r); r.forEach((i, at) => { if (isSquare(i)) squares.push({ row: r, at }); }); });
      const rank = (r: Row) => order.indexOf(r), here = rank(from);
      const list = holes.filter(r => (back ? rank(r) < here : rank(r) > here)), to = back ? list.at(-1) : list[0];
      if (to) { this.settle(); this.enter(to, 0); return; }
      const sq = back ? undefined : squares.find(q => rank(q.row) > here || (q.row === from && q.at >= this.at)) ?? squares[0];
      if (sq) { this.settle(); this.enter(sq.row, sq.at + 1); this.anchor = sq.at; return; }
      const p = this.parent();
      if (!p) this.at = back ? 0 : this.root.length;
      else if (back) this.enter(p.row, p.index);
      else if (p.item.kind === "grid") this.next();
      else this.exit();
    });
    this.autos.clear();
  }

  /** Place le curseur (clic, flèches haut et bas). */
  place(row: Row, at: number, extend = false): void {
    if (this.entry !== null) this.finishEntry();
    if (extend && this.extendTo(row, at)) return;
    this.enter(row, at);
    this.change(() => this.settle());
  }

  /** Étend la sélection jusqu'à un autre endroit : dans la plus petite ligne qui contient les deux. */
  private extendTo(row: Row, at: number): boolean {
    const a = pathTo(this.root, this.row), b = pathTo(this.root, row);
    if (!a || !b) return false;
    const start = this.anchor ?? this.at;
    let k = 0;
    while (k < a.length && k < b.length && a[k]!.item === b[k]!.item && a[k]!.slot === b[k]!.slot) k++;
    const common = k < a.length ? a[k]!.row : k < b.length ? b[k]!.row : row;
    // Un bout plus profond compte pour l'élément entier, du côté qui l'englobe.
    const pa = a[k], pb = b[k], to = pb ? pb.index : at, from = pa ? pa.index : start;
    const forward = pb && pa ? to >= from : pb ? to >= start : pa ? at > from : at >= start;
    this.row = common;
    this.anchor = pa ? (forward ? from : from + 1) : start;
    this.at = pb ? (forward ? to + 1 : to) : at;
    return true;
  }

  /** Fin de la saisie : commande en cours terminée, parenthèses devenues inutiles retirées. */
  finish(): void {
    this.finishEntry();
    this.change(() => {
      this.settle();
      // Lignes vides laissées au bas d'un tableau ; calcul aligné d'une seule ligne : une formule ordinaire.
      const grids: Item[] = [];
      eachRow(this.root, row => { for (const i of row) if (i.kind === "grid") grids.push(i); });
      for (const g of grids) while (g.slots.length > g.cols! && blankLine(g, g.slots.length / g.cols! - 1)) g.slots.splice(-g.cols!);
      const only = this.root.length === 1 ? this.root[0]! : null;
      if (only?.kind === "grid" && only.tex === "aligned" && only.slots.length === only.cols) this.root.splice(0, 1, ...only.slots.flat());
      this.enter(this.root, this.root.length);
    });
  }

  /** Toute la case du curseur. */
  selectRow(): void {
    this.anchor = 0;
    this.at = this.row.length;
  }

  selectAll(): void {
    this.settle();
    this.row = this.root;
    this.anchor = 0;
    this.at = this.root.length;
  }

  /* ---------- Effacer, copier ---------- */

  backspace(): void {
    if (this.entry !== null) { this.entry = this.entry ? this.entry.slice(0, -1) : null; return; }
    this.font = null;
    this.change(() => {
      if (this.selection) { this.cut(); return; }
      const prev = this.row[this.at - 1];
      if (!prev) { this.backOut(); return; }
      if (!prev.slots.some(r => r.length)) { this.row.splice(--this.at, 1); return; }
      // Élément rempli : le curseur y entre, on efface son contenu avant lui.
      const to = prev.slots.filter(r => r.length).at(-1)!;
      this.enter(to, to.length);
      if (prev.kind === "text") { to.pop(); this.at--; }
    });
  }

  /** Retour arrière au début d'une case. */
  private backOut(): void {
    const p = this.parent();
    if (!p) return;
    const { item, slot, row, index } = p;
    this.autos.delete(this.row);
    if (item.kind === "grid") {
      const cols = item.cols!, r = Math.floor(slot / cols), line = item.slots.slice(r * cols, (r + 1) * cols);
      if (line.every(x => !x.length) && item.slots.length > cols) {
        item.slots.splice(r * cols, cols);
        const to = item.slots[Math.max(0, r * cols - 1)]!;
        this.enter(to, to.length);
      } else if (slot > 0) this.enter(item.slots[slot - 1]!, item.slots[slot - 1]!.length);
      else if (item.slots.every(x => !x.length)) { row.splice(index, 1); this.enter(row, index); }
      else this.enter(row, index);
      return;
    }
    if (item.kind === "text" && this.row.length) { this.enter(row, index); return; }
    if (item.kind === "script") {
      // La case disparaît ; ce qu'elle contenait revient sur la ligne.
      const body = item.slots[slot]!, left = item.slots.filter((_, k) => k !== slot);
      item.tex = [...item.tex].filter((_, k) => k !== slot).join("");
      item.slots = left;
      const at = left.length ? index + 1 : index;
      row.splice(at, left.length ? 0 : 1, ...body);
      this.enter(row, at);
      return;
    }
    // Fraction, racine, parenthèses : l'enveloppe disparaît, le contenu reste.
    const before = item.slots.slice(0, slot).flat();
    row.splice(index, 1, ...item.slots.flat());
    this.enter(row, index + before.length);
  }

  del(): void {
    if (this.selection) { this.change(() => this.cut()); return; }
    const i = this.row[this.at];
    if (!i) { this.move(1); return; }
    if (i.slots.some(r => r.length)) { this.move(1); return; }
    this.change(() => this.row.splice(this.at, 1));
  }

  /** TeX de la sélection, ou de toute la formule. */
  copy(): string {
    const s = this.selection;
    return s ? rowTex(this.row.slice(...s)).trim() : this.empty ? "" : this.tex;
  }

  cutSelection(): string {
    if (!this.selection) return "";
    const t = this.copy();
    this.change(() => this.cut());
    return t;
  }

  /** Colle du TeX (les `$` et `\[ \]` qui l'entourent sont retirés). */
  paste(tex: string): void {
    const src = tex.trim().replace(/^(\$\$?|\\\[|\\\()([\s\S]*?)(\$\$?|\\\]|\\\))$/, "$2");
    if (this.parent()?.item.kind === "text") { this.change(() => this.put(...text(src).slots[0]!)); return; }
    this.change(() => this.put(...parseTex(src)));
  }
}
