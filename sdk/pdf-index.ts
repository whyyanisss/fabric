import { rewrite } from "./locked.ts";
import * as path from "./path.ts";
import { platform } from "./platform/index.ts";
import { fold } from "./text.ts";

/**
 * Le texte des PDF de cours, page par page, gardé dans `data/.pdf.json` : le lecteur (tools/cours), le lanceur et Ctrl+K
 * y cherchent. L'extraction elle-même est dans tools/cours/src/indexer.ts.
 */
export interface Book { /** Date du fichier lu (ms). */ at: number; pages: string[] }
export type Index = Record<string, Book>;
export interface Hit { file: string; /** À partir de 1. */ page: number; line: string; score: number }

export const isPdf = (file: string): boolean => /\.pdf$/i.test(file);
export const keyOf = (file: string): string => path.normalize(file).toLowerCase();

/** Texte d'une page : ligatures défaites, accents recollés, blancs resserrés ; une ligne par ligne. */
export const tidy = (s: string): string => s.normalize("NFKC").replace(/[´`ˆ¨]\s?(?=\p{L})/gu, "").replace(/[^\S\n]+/g, " ").replace(/ ?\n\s*/g, "\n").trim();

export function parse(json: string): Index {
  const d = JSON.parse(json) as Index;
  if (!d || typeof d !== "object" || Array.isArray(d)) throw new Error("index attendu");
  return d;
}

/** Mots de liaison : ils ne comptent que s'il n'y a qu'eux. */
const LINK = new Set("a au aux ce ces d de des du en et l la le les ou par pour sur un une of the to in".split(" "));
const words = (q: string): string[] => {
  const all = fold(q).split(/[\s'’]+/).filter(Boolean), real = all.filter(w => !LINK.has(w));
  return real.length ? real : all;
};
const flat = new WeakMap<Book, string[]>();
const folded = (b: Book): string[] => { let f = flat.get(b); if (!f) flat.set(b, f = b.pages.map(fold)); return f; };
const starts = (t: string, i: number): boolean => i === 0 || !/[\p{L}\p{N}]/u.test(t[i - 1]!);

/** Pages qui contiennent tous les mots, les plus parlantes d'abord : l'expression exacte, dans le titre, souvent. */
export function search(index: Index, files: string[], query: string, max = 200): Hit[] {
  const ws = words(query), phrase = fold(query).trim().split(/\s+/).join(" "), hits: Hit[] = [];
  if (!ws.length) return hits;
  for (const file of files) {
    const book = index[keyOf(file)];
    if (!book) continue;
    folded(book).forEach((text, n) => {
      let score = 0;
      for (const w of ws) {
        let from = -1, seen = 0, whole = 0;
        while ((from = text.indexOf(w, from + 1)) >= 0 && seen < 8) { seen++; if (starts(text, from)) whole++; }
        // Un mot court au milieu d'un autre (« tas » dans « étasuniens ») n'est pas ce mot.
        if (!seen || (w.length < 4 && !whole)) return;
        score += (whole ? 2 : 1) + .1 * seen;
      }
      const lines = text.split("\n"), title = lines.slice(0, 2).join(" ");
      if (ws.length > 1 && text.replaceAll("\n", " ").includes(phrase)) score += 6;
      score += 5 * ws.filter(w => title.includes(w)).length / ws.length;
      const best = lines.map((l, i) => ({ i, c: ws.filter(w => l.includes(w)).length + (l.includes(phrase) ? 1 : 0) })).reduce((a, b) => (b.c > a.c ? b : a));
      hits.push({ file, page: n + 1, line: book.pages[n]!.split("\n")[best.i]?.trim() ?? "", score });
    });
  }
  return hits.sort((a, b) => b.score - a.score || a.page - b.page).slice(0, max);
}

/** Une diapo qui se dévoile point par point est répétée dans le PDF : une seule réponse par ligne trouvée. */
export const distinct = (hits: Hit[]): Hit[] => {
  const seen = new Set<string>();
  return hits.filter(h => { const k = `${h.file}\n${h.line}`; return !seen.has(k) && !!seen.add(k); });
};

/** Morceaux d'un texte où tombent les mots cherchés : [début, fin[ dans le texte d'origine. */
export function marks(text: string, query: string): [number, number][] {
  const at: number[] = [];
  let f = "";
  for (let i = 0; i < text.length; i++) { const c = fold(text[i]!.normalize("NFKC")); for (let k = 0; k < c.length; k++) at.push(i); f += c; }
  const out: [number, number][] = [];
  for (const w of words(query)) for (let i = f.indexOf(w); i >= 0; i = f.indexOf(w, i + w.length)) if (w.length > 3 || starts(f, i)) out.push([at[i]!, at[i + w.length - 1]! + 1]);
  return out;
}

/* ---------- Sur le disque ---------- */

const file = async () => path.join(await platform.files.dataDir(), ".pdf.json");
let known: { at: number | null; index: Index } | null = null;

/** L'index, relu seulement s'il a changé. */
export async function load(): Promise<Index> {
  const p = await file(), [at] = await platform.fs.mtimes([p]);
  if (at == null) return {};
  if (known?.at !== at) {
    // Illisible : il se refait.
    known = { at, index: await platform.fs.readText(p).then(parse).catch((): Index => ({})) };
  }
  return known.index;
}

export async function add(books: Index): Promise<void> {
  await rewrite("pdf", async () => ({ ...await load() }), i => ({ ...i, ...books }), async i => platform.fs.writeText(await file(), JSON.stringify(i)));
  void platform.bus.emit("pdf");
}

/** Les PDF que l'index ne connaît pas encore, ou dans une autre version. */
export async function missing(files: string[]): Promise<{ file: string; at: number }[]> {
  const index = await load(), times = await platform.fs.mtimes(files);
  return files.flatMap((f, i) => { const at = times[i]; return at != null && index[keyOf(f)]?.at !== at ? [{ file: f, at }] : []; });
}
