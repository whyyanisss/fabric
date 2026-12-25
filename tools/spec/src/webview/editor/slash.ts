import { splitBlock } from "prosemirror-commands";
import { Plugin } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { liftListItem, splitListItem } from "prosemirror-schema-list";
import { nearest, type Dir } from "../../../../../sdk/spatial.ts";
import { readPages, sayPages, type Entry, type Files, type PageHit } from "./files.ts";
import { schema } from "./schema.ts";

/**
 * Commande « / », n'importe où dans un texte (en tête de ligne ou après une espace). Trois écrans dans le même panneau :
 *   le menu      titres, listes, encadrés, objets, et les dossiers de cours (pointers) ; la frappe filtre ;
 *   un dossier   ses fichiers, à côté de l'aperçu ; la frappe cherche dans leurs noms et dans le texte des PDF ;
 *   un PDF       ses pages ; la frappe les choisit (« 5-7, 12 ») ou les cherche.
 * Le texte ne porte que « / » et ce qu'on tape : le chemin se lit dans le panneau. Au milieu d'une phrase, un bloc commence
 * une ligne au curseur : ce qui est déjà écrit avant ne change pas.
 */

export interface SlashItem {
  label: string;
  hint?: string;
  /** Ce que la commande fait, en un signe ; une couleur : le filet d'un encadré. */
  sign?: string;
  /** Titre sous lequel elle est rangée. */
  group?: string;
  /** Mots-clés de recherche (en plus du libellé). */
  words?: string;
  /** Change la ligne (titre, liste, bloc de cours…) : au milieu d'une phrase, elle est d'abord coupée. */
  block?: boolean;
  /** Exécutée après suppression de « /… ». */
  run(view: EditorView): void;
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const ITEM = schema.nodes.list_item!;

/** Coupe la ligne au curseur s'il y a du texte avant lui ; dans une liste, ouvre l'élément suivant. */
function newLine(view: EditorView): void {
  const $f = view.state.selection.$from;
  if (!$f.parent.textBetween(0, $f.parentOffset, undefined, "\0").trim()) return;
  if (!($f.depth > 1 && $f.node(-1).type === ITEM && splitListItem(ITEM)(view.state, view.dispatch))) splitBlock(view.state, view.dispatch);
}

/** Sort de la liste : un titre, un bloc de code ou de cours n'y ont pas leur place. */
export function leaveList(view: EditorView): void {
  while (liftListItem(ITEM)(view.state, view.dispatch));
}

const h = (tag: string, cls = "", ...content: (Node | string)[]): HTMLElement => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...content);
  return e;
};

type Row = { item: SlashItem } | { entry: Entry } | { hit: PageHit } | { page: number };
const DIRS: Record<string, Dir> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
const SIGNS = { dir: "→", pdf: "▤", image: "▧", code: "{}" };
const PREVIEW = 300, TILE = 190;

/** Les commandes qui répondent à la frappe : d'abord celles dont un mot commence ainsi. */
export function answers(items: SlashItem[], q: string): SlashItem[] {
  const rank = (it: SlashItem) => {
    const label = norm(it.label), all = norm(`${it.label} ${it.label.replaceAll(" ", "")} ${it.words ?? ""}`);
    return !q ? 0 : label.startsWith(q) ? 0 : all.split(" ").some(w => w.startsWith(q)) ? 1 : all.includes(q) ? 2 : 3;
  };
  return items.map((it, i) => ({ it, i, r: rank(it) })).filter(x => x.r < 3).sort((a, b) => a.r - b.r || a.i - b.i).map(x => x.it);
}

class Panel {
  private el: HTMLElement | null = null;
  /** Position du « / » ; -1 : fermé. */
  private at = -1;
  /** « / » que l'on a refermé (Échap). */
  private dismissed = -1;
  /** Dossiers ouverts, puis le PDF. */
  private path: Entry[] = [];
  private rows: Row[] = [];
  private els: HTMLElement[] = [];
  private index = 0;
  private q = "";
  private roots: Entry[] = [];
  private book = { pages: 0, ratio: 4 / 3 };
  private picked: number[] = [];
  /** On vient de se déplacer aux flèches : Espace choisit la page au lieu de s'écrire. */
  private moved = false;
  /** Réponse attendue ; Entrée tapée entre-temps. */
  private waiting = false;
  private left = "";
  private queued = false;
  private turn = 0;
  private asked = false;
  private stop = new AbortController();
  private eye: IntersectionObserver | null = null;
  private readonly view: EditorView;
  private readonly items: SlashItem[];
  private readonly phrase: ((text: string) => SlashItem | null) | undefined;
  private readonly files: Files | null;

  constructor(view: EditorView, items: SlashItem[], phrase?: (text: string) => SlashItem | null, files?: Files | null) {
    this.view = view;
    this.items = items;
    this.phrase = phrase;
    this.files = files ?? null;
    this.read();
  }

  /** Lit les dossiers de cours : à l'ouverture du texte, puis de temps en temps (un pointer ajouté entre-temps). */
  private read(): void {
    if (!this.files || this.asked) return;
    this.asked = true;
    void this.files.roots().then(l => {
      const fresh = l.map(x => x.path).join() !== this.roots.map(x => x.path).join();
      this.roots = l;
      if (fresh && !this.path.length) { this.q = "\0"; this.update(); }
    }).catch(() => {}).finally(() => setTimeout(() => { this.asked = false; }, 20_000));
  }

  private get top(): Entry | undefined { return this.path.at(-1); }
  private get mode(): "menu" | "dir" | "book" { return !this.top ? "menu" : this.top.kind === "pdf" ? "book" : "dir"; }

  close(): void {
    this.turn++;
    document.body.classList.remove("slash-alone");
    this.waiting = this.queued = false;
    this.stop.abort();
    this.eye?.disconnect();
    this.el?.remove();
    this.el = null;
    this.at = -1;
    this.path = [];
    this.rows = [];
  }

  /** Ce qui est tapé après « / » ; null : rien à proposer ici. */
  private query(): { q: string; at: number; said?: SlashItem; into?: Entry; rest?: string } | null {
    const { selection } = this.view.state, $f = selection.$from;
    if (!selection.empty || !$f.parent.isTextblock || $f.parent.type.spec.code) return null;
    const before = $f.parent.textBetween(0, $f.parentOffset, undefined, "\0"), from = $f.pos - before.length;
    if (this.path.length) {
      const text = this.at >= from ? before.slice(this.at - from) : "";
      return text.startsWith("/") ? { q: text.slice(1), at: this.at } : null;
    }
    const word = /(?:^|[\s\0])(\/[^\s/]*)$/.exec(before);
    if (word) return { q: norm(word[1]!.slice(1)), at: $f.pos - word[1]!.length };
    // « /archi/ » : on entre.
    const open = /(?:^|[\s\0])\/([^\s/]+)\/([^\s/]*)$/.exec(before), into = open && this.roots.find(r => norm(r.name).startsWith(norm(open[1]!)));
    if (into) return { q: "", at: $f.pos - open[1]!.length - open[2]!.length - 2, into, rest: open[2]! };
    // Phrase entière : « /mux 4 », « /chrono clk req ».
    const line = /(?:^|[\s\0])\/([^\s/\0][^/\0]*)$/.exec(before), said = line && this.phrase?.(line[1]!);
    return said ? { q: "", at: $f.pos - line[1]!.length - 1, said } : null;
  }

  update(): void {
    const q = this.query();
    if (!q || q.at === this.dismissed) { if (!q) this.dismissed = -1; if (this.el) this.close(); return; }
    if (q.into) { this.at = q.at; this.enter(q.into, q.rest); return; }
    const same = this.el && q.at === this.at && q.q === this.q && !q.said;
    this.at = q.at;
    this.q = q.q;
    if (same) { this.place(); return; }
    this.moved = this.queued = false;
    if (this.mode === "menu") this.showMenu(q.said);
    else if (this.mode === "dir") void this.showDir();
    else void this.showBook();
  }

  /* ---------- Les trois écrans ---------- */

  private open(cls: string, ...content: Node[]): void {
    if (!this.el) {
      this.el = h("div", "spec-slash");
      this.el.addEventListener("mousedown", e => this.click(e));
      this.el.addEventListener("dblclick", e => { if ((e.target as HTMLElement).closest(".sp")) this.go(); });
      document.body.append(this.el);
    }
    this.el.className = `spec-slash ${cls}`;
    document.body.classList.toggle("slash-alone", this.alone());
    this.el.replaceChildren(...content);
    this.place();
  }

  /** Lignes d'une liste, avec leurs titres de groupe. */
  private list(groups: [string, Row[]][]): HTMLElement[] {
    this.rows = [];
    this.els = [];
    return groups.filter(([, rows]) => rows.length).map(([name, rows]) => h("section", "", ...(name ? [h("h6", "", name)] : []), ...rows.map(r => {
      const el = this.row(r);
      el.dataset.i = String(this.rows.length);
      this.rows.push(r);
      this.els.push(el);
      return el;
    })));
  }

  private row(r: Row): HTMLElement {
    if ("item" in r) {
      const { sign = "", label, hint } = r.item, mark = h("em", "");
      if (sign.startsWith("#") && /^#[\dA-F]{6}$/i.test(sign)) { mark.className = "bar"; mark.style.setProperty("--c", sign); } else mark.textContent = sign;
      return h("div", "si", mark, h("b", "", label), ...(hint ? [h("i", "", hint)] : []));
    }
    if ("entry" in r) return h("div", `si k-${r.entry.kind}`, h("em", "", SIGNS[r.entry.kind]), h("b", "", r.entry.name), ...(r.entry.where ? [h("i", "", r.entry.where)] : []));
    if ("hit" in r) return h("div", "si k-hit", h("em", "", String(r.hit.page)), h("b", "", r.hit.line), h("i", "", r.hit.file.name));
    return h("div");
  }

  private showMenu(said?: SlashItem): void {
    this.read();
    const q = this.q, dirs: Row[] = this.roots.filter(r => !q || norm(r.name).split(/\s+/).some(w => w.startsWith(q)) || norm(r.name).startsWith(q)).map(entry => ({ entry }));
    const shown = said ? [said] : answers(this.items, q);
    let content: HTMLElement[];
    if (q || said) content = this.list([["", [...(said ? [] : dirs), ...shown.map(item => ({ item }))]]]);
    else {
      const by = new Map<string, Row[]>();
      for (const item of shown) by.set(item.group ?? "", [...by.get(item.group ?? "") ?? [], { item }]);
      content = this.list([["cours", dirs], ...by]);
    }
    if (!this.rows.length) { this.el?.remove(); this.el = null; document.body.classList.remove("slash-alone"); return; }
    this.index = this.start();
    this.open(q || said ? "" : "all", ...content);
    this.mark();
  }

  /** Chemin, en tête ; chaque dossier y ramène. */
  private head(...right: Node[]): HTMLElement {
    return h("header", "", ...this.path.map((p, i) => { const b = h("button", "", p.name); b.dataset.up = String(i + 1); return b; }), h("span", "grow"), ...right);
  }

  private async showDir(): Promise<void> {
    const turn = ++this.turn, dir = this.top!, q = this.q.trim();
    if (q.endsWith("/")) {
      const r = this.rows[this.index];
      if (r && "entry" in r && this.canEnter(r.entry)) { this.enter(r.entry); return; }
    }
    this.waiting = true;
    const found = q ? await this.files!.find(dir.path, q) : { files: await this.files!.list(dir.path), pages: [] };
    if (turn !== this.turn) return;
    this.waiting = false;
    const lists = this.list([["", found.files.map(entry => ({ entry }))], ["dans le texte", found.pages.map(hit => ({ hit }))]]);
    const side = h("aside");
    side.style.width = `${PREVIEW}px`;
    this.index = this.start();
    this.open("wide", this.head(), h("div", "rows", ...(lists.length ? lists : [h("p", "", q ? "Rien à ce nom" : "Aucun PDF, image ni code")])), side);
    this.mark();
    this.answer();
  }

  private answer(): void {
    if (!this.queued) return;
    this.queued = false;
    this.go();
  }

  private async showBook(): Promise<void> {
    const turn = ++this.turn, book = this.top!, q = this.q.trim(), typed = readPages(q, this.book.pages), was = this.rows[this.index];
    this.waiting = true;
    const pages = q && !typed ? await this.files!.matching(book.path, q) : Array.from({ length: this.book.pages }, (_, i) => i + 1);
    if (turn !== this.turn) return;
    this.waiting = false;
    if (typed) this.picked = typed;
    // Seules les pages montrées changent : les vignettes déjà dessinées restent.
    const grid = this.el?.querySelector<HTMLElement>(".pages"), key = pages.join();
    if (!grid || grid.dataset.key !== key || grid.dataset.path !== book.path) {
      this.rows = pages.map(page => ({ page }));
      this.els = pages.map((n, i) => { const t = h("div", "sp", h("div", "paper"), h("small", "", String(n))); (t.firstChild as HTMLElement).style.aspectRatio = String(this.book.ratio); t.dataset.i = String(i); return t; });
      const next = h("div", "pages", ...(this.els.length ? this.els : [h("p", "", "Aucune page")]));
      next.dataset.key = key;
      next.dataset.path = book.path;
      this.open("wide book", this.head(), next);
      this.watch(next, book);
      this.index = Math.max(0, was && "page" in was ? pages.indexOf(was.page) : 0);
    }
    if (typed?.length) this.index = Math.max(0, pages.indexOf(typed.at(-1)!));
    this.mark();
    this.answer();
  }

  /** Les vignettes se dessinent quand elles approchent de l'écran, trois à la fois. */
  private watch(grid: HTMLElement, book: Entry): void {
    this.eye?.disconnect();
    this.stop.abort();
    const stop = this.stop = new AbortController(), queue: HTMLElement[] = [];
    let busy = 0;
    const pump = () => {
      while (busy < 3 && queue.length && !stop.signal.aborted) {
        const t = queue.shift()!, r = this.rows[Number(t.dataset.i)];
        if (!r || !("page" in r)) continue;
        busy++;
        void this.files!.preview(book, r.page, TILE * Math.min(2, devicePixelRatio), stop.signal)
          .then(c => { if (!stop.signal.aborted) t.querySelector(".paper")!.replaceChildren(c); }).catch(() => {}).finally(() => { busy--; pump(); });
      }
    };
    this.eye = new IntersectionObserver(seen => {
      for (const s of seen) if (s.isIntersecting) { this.eye!.unobserve(s.target); queue.push(s.target as HTMLElement); }
      pump();
    }, { root: grid, rootMargin: "300px 0px" });
    for (const t of this.els) this.eye.observe(t);
  }

  /* ---------- Choix ---------- */

  private mark(scroll = true): void {
    this.els.forEach((el, i) => {
      el.classList.toggle("on", i === this.index);
      const r = this.rows[i]!;
      if ("page" in r) el.classList.toggle("in", this.picked.includes(r.page));
    });
    if (scroll) this.els[this.index]?.scrollIntoView({ block: "nearest" });
    const r = this.rows[this.index], side = this.el?.querySelector("aside"), head = this.el?.querySelector("header");
    if (side) this.peek(side, r);
    if (head && this.mode === "book") {
      head.querySelectorAll("[data-do]").forEach(b => b.remove());
      const all = h("button", "", `tout (${this.book.pages})`), some = h("button", "main", `importer ${this.picked.length ? `p. ${sayPages(this.picked)}` : r && "page" in r ? `p. ${r.page}` : ""}`);
      all.dataset.do = "all";
      all.title = "Tout le document (Ctrl+Entrée)";
      some.dataset.do = "some";
      some.title = "Entrée ; Espace ou un clic choisit plusieurs pages";
      head.append(all, ...(r || this.picked.length ? [some] : []));
    }
  }

  private peeked = "";
  private peek(side: Element, r: Row | undefined): void {
    const [entry, page] = r && "hit" in r ? [r.hit.file, r.hit.page] : r && "entry" in r && r.entry.kind !== "dir" ? [r.entry, 1] : [null, 0], key = entry ? `${entry.path}#${page}` : "";
    if (key === this.peeked && side.childElementCount) return;
    this.peeked = key;
    this.stop.abort();
    const stop = this.stop = new AbortController();
    if (!entry) { side.replaceChildren(); return; }
    void this.files!.preview(entry, page, PREVIEW * Math.min(2, devicePixelRatio), stop.signal).then(e => { if (!stop.signal.aborted) side.replaceChildren(e); }).catch(() => { if (!stop.signal.aborted) side.replaceChildren(); });
  }

  private canEnter(e: Entry): boolean { return e.kind === "dir" || e.kind === "pdf"; }

  /** Entre dans un dossier ou un PDF : « / » reste seul, le chemin passe dans le panneau. */
  private enter(e: Entry, rest = ""): void {
    const go = () => {
      if (this.at < 0) return;
      this.path.push(e);
      this.clear(rest);
    };
    this.picked = [];
    if (e.kind === "dir") { go(); return; }
    const at = this.at, turn = ++this.turn;
    void this.files!.book(e.path).then(b => { if (turn === this.turn && at === this.at) { this.book = b; go(); } })
      .catch(err => { if (turn === this.turn) this.el?.querySelector("aside")?.replaceChildren(h("p", "", (err as Error).message)); });
  }
  /** Retire ce qui est tapé après « / », et redessine l'écran où l'on est. */
  private clear(rest = ""): void {
    const to = this.view.state.selection.from;
    this.q = "\0";
    this.turn++;
    if (to > this.at + 1) this.view.dispatch(rest ? this.view.state.tr.insertText(rest, this.at + 1, to) : this.view.state.tr.delete(this.at + 1, to)); else this.update();
    this.view.focus();
  }
  private up(n = this.path.length - 1): void {
    this.left = this.path[n]?.path ?? "";
    this.path.length = n;
    this.picked = [];
    this.clear();
  }

  /** Au retour, la ligne du dossier ou du PDF qu'on vient de quitter ; sinon la première. */
  private start(): number {
    const i = this.rows.findIndex(r => "entry" in r && r.entry.path === this.left);
    this.left = "";
    return Math.max(0, i);
  }

  /** Le texte ne contient que la commande. */
  private alone(): boolean {
    const { doc, selection } = this.view.state;
    return this.at >= 0 && doc.childCount === 1 && this.at === selection.$from.start() && selection.from === selection.$from.end();
  }

  /** Retire « /… » du texte. */
  private wipe(): void {
    const to = this.view.state.selection.from, at = this.at;
    this.close();
    this.view.dispatch(this.view.state.tr.delete(at, to));
  }
  private bring(entry: Entry, pages: number[] | null): void {
    this.wipe();
    this.files!.bring(entry, pages);
    this.view.focus();
  }

  /** Entrée : la commande, le dossier, le fichier, les pages. */
  private go(): void {
    if (this.waiting) { this.queued = true; return; }
    const r = this.rows[this.index];
    if (this.mode === "book") {
      const pages = this.picked.length ? this.picked : r && "page" in r ? [r.page] : [];
      if (pages.length) this.bring(this.top!, pages);
      return;
    }
    if (!r) return;
    if ("item" in r) {
      const { item } = r;
      this.wipe();
      if (item.block) newLine(this.view);
      item.run(this.view);
      if (!this.view.isDestroyed) this.view.focus();
    } else if ("entry" in r) { if (this.canEnter(r.entry)) this.enter(r.entry); else this.bring(r.entry, null); }
    else if ("hit" in r) this.bring(r.hit.file, [r.hit.page]);
  }
  /** Le document entier, sans passer par ses pages. */
  private whole(): boolean {
    const r = this.rows[this.index], e = this.mode === "book" ? this.top : r && "entry" in r && r.entry.kind !== "dir" ? r.entry : null;
    if (e) this.bring(e, null);
    return !!e;
  }

  private toggle(i = this.index): void {
    const r = this.rows[i];
    if (!r || !("page" in r)) return;
    this.index = i;
    this.picked = this.picked.includes(r.page) ? this.picked.filter(p => p !== r.page) : [...this.picked, r.page].sort((a, b) => a - b);
    this.mark();
  }

  private click(e: MouseEvent): void {
    e.preventDefault();
    const t = e.target as HTMLElement, i = t.closest<HTMLElement>("[data-i]")?.dataset.i, up = t.closest<HTMLElement>("[data-up]")?.dataset.up, act = t.closest<HTMLElement>("[data-do]")?.dataset.do;
    if (act === "all") this.whole();
    else if (act) this.go();
    else if (up !== undefined) { if (Number(up) < this.path.length) this.up(Number(up)); }
    else if (i !== undefined && this.mode === "book") { if (e.detail < 2) this.toggle(Number(i)); else if (!this.picked.length) this.picked = [(this.rows[Number(i)] as { page: number }).page]; }
    else if (i !== undefined) { this.index = Number(i); this.go(); }
  }

  /** La voisine dans la direction ; en haut et en bas, on boucle. */
  private move(dir: Dir): void {
    const all = this.els.map((el, item) => ({ box: el.getBoundingClientRect(), item })), here = all[this.index];
    if (!here) return;
    const n = this.els.length;
    if (this.mode === "book" && (dir === "left" || dir === "right")) this.index = Math.min(n - 1, Math.max(0, this.index + (dir === "right" ? 1 : -1)));
    else {
      const others = all.filter(x => x.item !== this.index), to = nearest(here.box, others, dir, true)
        // Dernière rangée incomplète : la page la plus proche.
        ?? (this.mode === "book" ? nearest(here.box, others, dir) : null);
      if (to !== null) this.index = to;
      else if (this.mode !== "book" && (dir === "up" || dir === "down")) this.index = (this.index + (dir === "down" ? 1 : n - 1)) % n;
    }
    this.moved = true;
    this.mark();
  }

  /** Vrai si la touche est prise. */
  key(e: KeyboardEvent): boolean {
    if (e.isComposing) return false;
    // Le dossier s'ouvre : Entrée vaut pour ce qui va s'afficher.
    if (!this.el && this.path.length && this.waiting && (e.key === "Enter" || e.key === "Tab")) { this.queued = true; return true; }
    if (!this.el) return false;
    const mod = e.ctrlKey || e.metaKey, dir = DIRS[e.key], r = this.rows[this.index];
    if (e.key === "Escape") {
      // Rien d'autre d'écrit : la commande annulée ne laisse pas de texte derrière elle.
      if (this.alone()) { this.wipe(); return false; }
      if (this.path.length) { this.wipe(); return true; }
      this.dismissed = this.at;
      this.close();
      return true;
    }
    if (mod && e.key === "Enter") return this.whole();
    if (mod && !e.altKey && e.key.toLowerCase() === "a" && this.mode === "book") { this.picked = this.rows.flatMap(x => ("page" in x ? [x.page] : [])); this.mark(); return true; }
    if (mod || e.altKey) return false;
    if (e.key === "Enter" || e.key === "Tab") { this.go(); return true; }
    if (e.key === "Backspace" && this.path.length && !this.q) { this.up(); return true; }
    if (e.key === " " && this.mode === "book" && (this.moved || !this.q)) { this.toggle(); return true; }
    if (!dir) return false;
    if (e.shiftKey && this.mode === "book") {
      // Maj+flèche : la page quittée et celle où l'on arrive.
      const add = () => { const x = this.rows[this.index]; if (x && "page" in x && !this.picked.includes(x.page)) this.picked = [...this.picked, x.page].sort((a, b) => a - b); };
      const from = this.index;
      add();
      this.move(dir);
      for (let i = Math.min(from, this.index), to = Math.max(from, this.index), keep = this.index; i <= to; i++) { this.index = i; add(); if (i === to) this.index = keep; }
      this.mark();
      return true;
    }
    // Comme au lanceur : → entre, ← remonte.
    if (this.mode !== "book" && dir === "right" && r && "entry" in r && this.canEnter(r.entry) && (this.mode === "dir" || !!this.q)) { this.enter(r.entry); return true; }
    if (dir === "left" && this.path.length && (this.mode === "dir" || this.index === 0)) { this.up(); return true; }
    this.move(dir);
    return true;
  }

  /** Sous le « / », au-dessus s'il n'y a pas la place. */
  private place(): void {
    if (!this.el) return;
    const c = this.view.coordsAtPos(this.at), w = this.el.offsetWidth, tall = this.el.offsetHeight, below = innerHeight - c.bottom - 8, above = c.top - 8;
    this.el.style.left = `${Math.max(8, Math.min(c.left, innerWidth - w - 8))}px`;
    this.el.style.top = `${tall <= below ? c.bottom + 4 : tall <= above ? c.top - 4 - tall : Math.max(8, innerHeight - tall - 8)}px`;
  }
}

export function slashMenu(items: SlashItem[], phrase?: (text: string) => SlashItem | null, files?: Files | null): Plugin {
  let panel: Panel | null = null;
  return new Plugin({
    view(view) {
      panel = new Panel(view, items, phrase, files);
      return { update: () => panel?.update(), destroy: () => { panel?.close(); panel = null; } };
    },
    props: { handleKeyDown: (_view, e) => panel?.key(e) ?? false }
  });
}
