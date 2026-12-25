import { files, fs, path, toBase64, ui } from "../../../../sdk/index.ts";
import { scan, stem, type Found } from "../../../../sdk/find.ts";
import { draw, open, picture } from "../../../../sdk/pdf.ts";
import { distinct, isPdf, load, search } from "../../../../sdk/pdf-index.ts";
import { filesOf } from "../../../../sdk/subject.ts";
import { fold, matches } from "../../../../sdk/text.ts";
import { codeLanguage } from "../core/code/code.ts";
import type { Entry, Files, Kind } from "../webview/editor/files.ts";
import { addSlides } from "../webview/features/images.ts";
import { placeCode } from "../webview/features/plume.ts";

/** Les dossiers de cours du menu « / » : ceux que visent les pointers, leurs PDF, images et codes. */

const IMAGES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", svg: "image/svg+xml" };
const CODE = new Set("v sv vhd vhdl c h cpp hpp cc py tcl s asm m sql sh java txt md cir spi sp".split(" "));
/** Au-delà, un code n'a rien à faire dans des notes. */
const MOST_CODE = 60_000;
/** Import qui se confirme. */
const MANY = 60;

const ext = (p: string) => /\.([^.\\/]+)$/.exec(p)?.[1]?.toLowerCase() ?? "";
const kindOf = (p: string): Kind | null => { const e = ext(p); return isPdf(p) ? "pdf" : IMAGES[e] ? "image" : CODE.has(e) ? "code" : null; };
const key = (p: string) => path.normalize(p).replaceAll("/", "\\").toLowerCase();
const order = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });

export function courseFiles(doc: string): Files {
  let all: Found[] = [];
  const under = (dir: string) => { const d = `${key(dir)}\\`; return all.filter(f => key(f.path).startsWith(d)); };
  const within = (dir: string, p: string) => p.slice(dir.length).replaceAll("\\", "/").split("/").filter(Boolean).slice(0, -1).join(" / ");
  const entry = (f: Found, dir: string): Entry | null => {
    const kind = f.dir ? "dir" : kindOf(f.path);
    if (!kind || (f.dir && !under(f.path).some(x => !x.dir && kindOf(x.path)))) return null;
    // L'extension d'un code dit ce qu'il est ; celle d'un PDF ou d'une image, le signe le dit déjà.
    return { kind, name: kind === "pdf" || kind === "image" ? stem(f.path) : path.basename(f.path), path: f.path, where: within(dir, f.path) };
  };
  const real = (l: (Entry | null)[]) => l.filter((e): e is Entry => !!e);
  const sorted = (l: Entry[]) => l.sort((a, b) => Number(b.kind === "dir") - Number(a.kind === "dir") || order.compare(a.name, b.name));
  const pdfs = (dir: string) => under(dir).filter(f => !f.dir && isPdf(f.path));

  async function code(p: string): Promise<string> { return (await fs.readText(p)).replace(/\r\n?/g, "\n").replace(/\s+$/, ""); }

  async function bring(e: Entry, pages: number[] | null): Promise<void> {
    if (e.kind === "code") {
      const text = await code(e.path);
      if (text.length > MOST_CODE) { ui.toast(`« ${e.name} » est trop long pour des notes.`, { kind: "warn" }); return; }
      placeCode(text, codeLanguage(ext(e.path)));
      return;
    }
    if (e.kind === "image") { await addSlides([{ mime: IMAGES[ext(e.path)]!, data: toBase64(await fs.readBytes(e.path)) }], true); return; }
    const pdf = await open(e.path), list = pages ?? Array.from({ length: pdf.numPages }, (_, i) => i + 1);
    if (list.length > MANY && await ui.choose({ title: `Importer ${list.length} pages ?`, message: `« ${e.name} » entrera en entier dans ce document.`, buttons: [{ id: "no", label: "Annuler" }, { id: "yes", label: "Importer", primary: true }] }) !== "yes") return;
    const wait = list.length > 3 ? ui.toast(`${e.name}…`, { sticky: true }) : null, out: { mime: string; data: string }[] = [];
    try {
      for (const [i, n] of list.entries()) { wait?.update(`${e.name} : page ${i + 1} / ${list.length}`); out.push(await picture(await pdf.getPage(n))); }
      await addSlides(out, true);
    } finally { wait?.close(); }
  }

  async function roots(): Promise<Entry[]> {
    all = await scan(fs, await files.dataDir());
    const seen = new Set<string>(), out: Entry[] = [];
    for (const p of all.filter(f => f.pointer)) {
      if (seen.has(key(p.path))) continue;
      seen.add(key(p.path));
      const name = path.basename(p.path);
      out.push({ kind: "dir", name, path: p.path, where: "", own: filesOf(all, name).some(f => !f.outside && key(f.path) === key(doc)) });
    }
    return out.sort((a, b) => Number(b.own) - Number(a.own) || order.compare(a.name, b.name));
  }

  // Lus dès l'ouverture du document, pour que « / » réponde aussitôt ; relus ensuite sans faire attendre.
  let at = Date.now(), known = roots();
  known.catch(() => {});
  const refresh = () => { at = Date.now(); void roots().then(l => { known = Promise.resolve(l); }).catch(() => {}); };

  return {
    roots: () => { const now = known; if (Date.now() - at > 15_000) refresh(); return now; },
    list: async dir => sorted(real(under(dir).filter(f => key(path.dirname(f.path)) === key(dir)).map(f => entry(f, dir)))),
    async find(dir, query) {
      const q = fold(query), named = real(under(dir).filter(f => matches(f.path.slice(dir.length), query)).map(f => entry(f, dir)));
      const rank = (e: Entry) => (fold(e.name).startsWith(q) ? 0 : matches(e.name, query) ? 1 : 2);
      const list = named.sort((a, b) => rank(a) - rank(b) || order.compare(a.name, b.name)).slice(0, 30);
      const of = new Map(pdfs(dir).map(f => [f.path, f]));
      const hits = query.trim().length < 3 ? [] : distinct(search(await load(), [...of.keys()], query, 60)).slice(0, 12);
      return { files: list, pages: real(hits.map(x => entry(of.get(x.file)!, dir))).map((file, i) => ({ file, page: hits[i]!.page, line: hits[i]!.line })) };
    },
    async book(p) { const d = await open(p), v = (await d.getPage(1)).getViewport({ scale: 1 }); return { pages: d.numPages, ratio: v.width / v.height }; },
    matching: async (p, query) => search(await load(), [p], query, Infinity).map(x => x.page).sort((a, b) => a - b),
    async preview(e, n, width, stop) {
      if (e.kind === "pdf") return draw(await (await open(e.path)).getPage(n), width, undefined, stop);
      if (e.kind === "image") {
        const im = new Image();
        im.src = `data:${IMAGES[ext(e.path)]};base64,${toBase64(await fs.readBytes(e.path))}`;
        await im.decode();
        return im;
      }
      const pre = document.createElement("pre");
      pre.textContent = (await code(e.path)).split("\n").slice(0, 40).join("\n");
      return pre;
    },
    bring: (e, pages) => void bring(e, pages).catch(err => ui.toast(`« ${e.name} » non importé : ${(err as Error).message ?? err}`, { kind: "error" }))
  };
}
