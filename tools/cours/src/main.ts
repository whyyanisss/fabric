import type { PDFPageProxy } from "pdfjs-dist";
import { addRecent, bus, files, fs, listTools, path, shell, ui, win, toBase64, toolUrl } from "../../../sdk/index.ts";
import { scan, stem, type Found } from "../../../sdk/find.ts";
import { isPdf, keyOf, load, search, type Hit, type Index } from "../../../sdk/pdf-index.ts";
import { send } from "../../../sdk/slides.ts";
import * as shuttle from "../../../sdk/shuttle.ts";
import { filesOf } from "../../../sdk/subject.ts";
import { fold } from "../../../sdk/text.ts";
import { arrive, depart, lastPlace } from "../../../sdk/trail.ts";
import { update } from "./indexer.ts";
import { draw, found, layer, open } from "./pdf.ts";
import { below, rowsOf } from "./wall.ts";

/**
 * Lecteur de cours. Le mur montre toutes les pages d'un PDF ; taper cherche dans tous ceux de la matière et ne garde sur
 * le mur que les pages trouvées. Entrée agrandit une page, Échap revient au mur, Ctrl+Entrée la pose dans ses
 * notes et y va, Ctrl+J fait l'aller-retour.
 */

interface Doc { path: string; name: string; dir: string }
interface Tile { file: string; page: number; el: HTMLElement }

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", ...content: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...content);
  return e;
};
const params = () => new URLSearchParams(location.search);

const logo = h("span", "logo", "COURS"), title = h("span", "doc"), box = h("input"), outside = h("button", "quiet", "ouvrir dans Windows"), pen = h("button", "", "mes notes"), top = h("header", "", logo, title, h("span", "grow"), box, outside, pen);
const list = h("nav"), wall = h("div"), sheet = h("div"), ws = h("main", "", wall, sheet), count = h("span"), reading = h("span"), keys = h("span"), status = h("footer", "", count, reading, h("span", "grow"), keys);
top.id = "top"; list.id = "panel"; ws.id = "ws"; wall.id = "wall"; sheet.id = "sheet"; status.id = "status"; box.id = "q";
box.type = "search"; box.placeholder = "Chercher dans la matière"; box.spellcheck = false; box.setAttribute("aria-label", box.placeholder);
list.setAttribute("aria-label", "Documents");
sheet.hidden = true;

let docs: Doc[] = [], notes: Found[] = [], scope = "", /** Le dossier de l'UE, « ARCHI ». */ subject = "";
let file = "", query = "", /** Recherche limitée à un document. */ only = "";
let index: Index = {}, hits: Hit[] = [];
let tiles: Tile[] = [], sel = 0;
/** Page agrandie. */
let big: { file: string; page: number } | null = null;

const same = (a: string, b: string) => keyOf(a) === keyOf(b);
const nameOf = (f: string) => docs.find(d => same(d.path, f))?.name ?? stem(f);

/* ---------- Le mur ---------- */

const SIZE = "fabric.cours.taille";
let width = Number(localStorage.getItem(SIZE)) || 250;
const resize = (w: number) => { width = Math.round(Math.min(900, Math.max(110, w))); localStorage.setItem(SIZE, String(width)); wall.style.setProperty("--tile", `${width}px`); };

const running = new Map<HTMLElement, AbortController>();
const waiting = new Set<Tile>();
let busy = 0;
const tileOf = new WeakMap<Element, Tile>();

/** Seules les pages proches de l'écran sont dessinées ; les autres rendent leur mémoire. */
const eye = new IntersectionObserver(seen => {
  for (const s of seen) {
    const t = tileOf.get(s.target);
    if (!t) continue;
    if (s.isIntersecting) { if (!t.el.querySelector("canvas") && !running.has(t.el)) waiting.add(t); }
    else { waiting.delete(t); running.get(t.el)?.abort(); t.el.querySelector(".paper")!.replaceChildren(); }
  }
  pump();
}, { root: ws, rootMargin: "700px 0px" });

function pump(): void {
  while (busy < 3 && waiting.size) {
    // Le plus près du milieu de l'écran d'abord.
    const mid = ws.getBoundingClientRect().top + ws.clientHeight / 2;
    const far = (t: Tile) => { const r = t.el.getBoundingClientRect(); return Math.abs((r.top + r.bottom) / 2 - mid); };
    const t = [...waiting].reduce((a, b) => (far(b) < far(a) ? b : a));
    waiting.delete(t);
    busy++;
    void paint(t).finally(() => { busy--; pump(); });
  }
}

const markup = (boxes: { x: number; y: number; w: number; h: number }[]) => boxes.map(b => {
  const m = h("i", "hit");
  m.style.cssText = `left:${b.x * 100}%;top:${b.y * 100}%;width:${b.w * 100}%;height:${b.h * 100}%`;
  return m;
});

async function paint(t: Tile): Promise<void> {
  const stop = new AbortController(), paper = t.el.querySelector<HTMLElement>(".paper")!, asked = query;
  running.set(t.el, stop);
  try {
    const page = await (await open(t.file)).getPage(t.page), v = page.getViewport({ scale: 1 });
    paper.style.aspectRatio = `${v.width} / ${v.height}`;
    if (stop.signal.aborted) return;
    const c = await draw(page, Math.max(200, paper.clientWidth) * Math.min(2, devicePixelRatio), undefined, stop.signal), marks = await found(page, asked);
    if (!stop.signal.aborted) paper.replaceChildren(c, ...markup(marks));
  } catch (e) {
    if (!stop.signal.aborted && t.el.isConnected) paper.replaceChildren(h("span", "none", (e as Error).message));
  } finally { running.delete(t.el); }
}

function tile(f: string, page: number, ratio: number): Tile {
  const paper = h("div", "paper"), el = h("div", "tile", paper, h("span", "n", String(page))), t = { file: f, page, el };
  paper.style.aspectRatio = String(ratio);
  el.setAttribute("role", "option");
  el.onclick = () => { select(tiles.indexOf(t)); grow(t); };
  tileOf.set(el, t);
  return t;
}

let drawing = 0;
async function show(at = 0): Promise<void> {
  const turn = ++drawing;
  let next: Tile[] = [];
  const content: Node[] = [];
  if (query) {
    hits = search(index, docs.map(d => d.path), query, Infinity);
    const shown = (only ? hits.filter(x => same(x.file, only)) : hits).slice(0, SHOWN), by = new Map<string, Hit[]>();
    for (const x of shown) by.set(x.file, [...by.get(x.file) ?? [], x]);
    // Le document qui en parle le plus d'abord : sa meilleure page, et combien il en a.
    const weight = (x: Hit[]) => x[0]!.score + Math.min(5, x.length * .6), order = [...by].sort((a, b) => weight(b[1]) - weight(a[1])), best = order[0]?.[1][0];
    for (const [f, found] of order) {
      const group = found.sort((a, b) => a.page - b.page).map(x => tile(f, x.page, 4 / 3));
      const all = hits.filter(x => x.file === f).length;
      content.push(h("h2", "", nameOf(f), h("small", "", String(all))), h("div", "row", ...group.map(t => t.el)));
      next.push(...group);
    }
    at = Math.max(0, next.findIndex(t => t.file === best?.file && t.page === best.page));
    if (!next.length) content.push(h("p", "none", "Aucune page"));
  } else {
    hits = [];
    try {
      const doc = await open(file), v = (await doc.getPage(1)).getViewport({ scale: 1 });
      if (turn !== drawing) return;
      next = Array.from({ length: doc.numPages }, (_, i) => tile(file, i + 1, v.width / v.height));
      content.push(h("div", "row", ...next.map(t => t.el)));
    } catch (e) {
      if (turn !== drawing) return;
      content.push(h("p", "none", `« ${nameOf(file)} » : ${(e as Error).message}`));
    }
  }
  eye.disconnect();
  waiting.clear();
  for (const c of running.values()) c.abort();
  tiles = next;
  wall.replaceChildren(...content);
  ws.scrollTop = 0;
  select(Math.min(at, tiles.length - 1), query ? "nearest" : "center");
  for (const t of tiles) eye.observe(t.el);
  drawList();
  tell();
}
/** Pages montrées pour une recherche : au-delà, le mot est trop courant. */
const SHOWN = 150;

function select(i: number, block: ScrollLogicalPosition = "nearest"): void {
  tiles[sel]?.el.setAttribute("aria-selected", "false");
  sel = Math.max(0, i);
  const t = tiles[sel];
  if (!t) return;
  t.el.setAttribute("aria-selected", "true");
  if (block !== "center" || sel > 0) t.el.scrollIntoView({ block });
}

/* ---------- La liste des documents ---------- */

function drawList(): void {
  const n = new Map<string, number>();
  for (const x of hits) n.set(x.file, (n.get(x.file) ?? 0) + 1);
  const out: Node[] = [];
  let dir: string | null = null;
  for (const d of docs) {
    if (d.dir !== dir) { dir = d.dir; if (dir) out.push(h("h3", "", dir)); }
    const seen = n.get(d.path) ?? 0, book = index[keyOf(d.path)], scanned = !!book && !book.pages.some(Boolean);
    const b = h("button", query && !seen ? "off" : "", h("span", "", d.name), h("small", "", query ? (seen ? String(seen) : scanned ? "scan" : "") : ""));
    b.title = d.name;
    b.dataset.path = d.path;
    if (same(d.path, query ? only : file)) b.setAttribute("aria-current", "true");
    b.onclick = () => void pick(d.path);
    out.push(b);
  }
  const at = document.activeElement instanceof HTMLElement && list.contains(document.activeElement) ? document.activeElement.dataset.path : undefined;
  list.replaceChildren(...out);
  if (at) button(at)?.focus();
}
const button = (p: string) => [...list.querySelectorAll<HTMLElement>("button")].find(b => b.dataset.path === p);

/** Un document choisi : ses pages ; pendant une recherche, seulement ses pages trouvées. */
async function pick(p: string): Promise<void> {
  shut();
  if (query) { only = same(only, p) ? "" : p; await show(); return; }
  await turnTo(p);
  await show(placed(lastPlace(p)) - 1);
}

/** Passe à un autre document : un lieu de plus pour Alt+←. */
async function turnTo(p: string): Promise<void> {
  if (!same(p, file)) {
    depart();
    file = p;
    history.replaceState(null, "", `?file=${encodeURIComponent(p)}`);
    arrive();
    addRecent(p, "cours");
  }
  title.textContent = nameOf(p);
  document.title = nameOf(p);
  void win.setTitle(document.title).catch(() => {});
  button(p)?.scrollIntoView({ block: "nearest" });
}

/* ---------- Une page en grand ---------- */

let zoom = 0, turning = 0;
let near: { key: string; canvas: Promise<HTMLCanvasElement> } | null = null;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

/** Largeur (px CSS) : la page entière, ou, pour une feuille en hauteur, une largeur qui se lit. */
function fit(page: PDFPageProxy): number {
  const v = page.getViewport({ scale: 1 }), W = ws.clientWidth - 48, H = ws.clientHeight - 32, whole = Math.min(W, H * v.width / v.height);
  return Math.round(Math.min(5000, (zoom || (v.height > v.width ? Math.min(1.5, W / whole) : 1)) * whole));
}
const fine = (w: number) => w * Math.min(2, Math.max(1, devicePixelRatio));

function grow(t: { file: string; page: number }, from: HTMLElement | null = tiles.find(x => x.page === t.page && same(x.file, t.file))?.el ?? null): void {
  void turn(t, from?.querySelector<HTMLElement>(".paper") ?? null).catch(e => ui.toast(String((e as Error).message ?? e), { kind: "error" }));
}

async function turn(t: { file: string; page: number }, from: HTMLElement | null = null): Promise<void> {
  const id = ++turning, first = !big;
  big = { file: t.file, page: t.page };
  await turnTo(t.file);
  const doc = await open(t.file), page = await doc.getPage(t.page), v = page.getViewport({ scale: 1 }), w = fit(page), key = `${t.file} ${t.page} ${w}`;
  if (id !== turning) return;
  const paper = h("div", "paper"), small = from?.querySelector("canvas");
  paper.style.cssText = `width:${w}px;aspect-ratio:${v.width} / ${v.height}`;
  // La vignette agrandie, le temps que la page soit dessinée.
  if (small) { const c = h("canvas"); c.width = small.width; c.height = small.height; c.getContext("2d")!.drawImage(small, 0, 0); paper.append(c); }
  const put = () => { sheet.hidden = false; sheet.replaceChildren(paper); sheet.scrollTop = 0; tell(); };
  if (small || first) put();
  if (from && first && !calm.matches) {
    const a = from.getBoundingClientRect(), b = paper.getBoundingClientRect();
    paper.animate([{ transformOrigin: "0 0", transform: `translate(${a.left - b.left}px,${a.top - b.top}px) scale(${a.width / b.width})` }, { transformOrigin: "0 0", transform: "none" }], { duration: 190, easing: "cubic-bezier(.2,.8,.2,1)" });
  }
  const canvas = await (near?.key === key ? near.canvas : draw(page, fine(w))), marks = await found(page, query), text = h("div", "textLayer");
  if (id !== turning) return;
  text.style.setProperty("--total-scale-factor", String(w / v.width));
  paper.replaceChildren(canvas, ...markup(marks), text);
  if (!small && !first) put();
  await layer(page, w / v.width, text).catch(() => {});
  if (id !== turning) return;
  // La suivante d'avance.
  const n = neighbour(1);
  if (n) {
    const p = await (await open(n.file)).getPage(n.page), nw = fit(p);
    if (id === turning) { near = { key: `${n.file} ${n.page} ${nw}`, canvas: draw(p, fine(nw)) }; near.canvas.catch(() => { near = null; }); }
  }
}

function neighbour(way: 1 | -1): Tile | undefined {
  const i = big ? tiles.findIndex(t => t.page === big!.page && same(t.file, big!.file)) : -1;
  return i < 0 ? undefined : tiles[i + way];
}
function step(way: 1 | -1): void {
  const t = neighbour(way);
  if (!t) return;
  select(tiles.indexOf(t));
  void turn(t).catch(() => {});
}
/** Retour au mur. */
function shut(): void {
  if (!big) return;
  big = null;
  turning++;
  sheet.hidden = true;
  sheet.replaceChildren();
  tiles[sel]?.el.scrollIntoView({ block: "nearest" });
  tell();
}

/* ---------- Vers les notes ---------- */

const NOTES = "fabric.cours.notes";
const chosen = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(NOTES) ?? "{}") as Record<string, string>; } catch { return {}; } };

/** Le document SPEC de la matière ; demandé une fois s'il y en a plusieurs. */
async function target(again = false): Promise<string | null> {
  const known = chosen()[scope];
  if (!again && known && notes.some(n => same(n.path, known))) return known;
  const own = filesOf(notes, subject), from = own.length ? own : notes;
  if (!from.length) { ui.toast("Aucun document SPEC où l'envoyer.", { kind: "warn" }); return null; }
  const to = from.length === 1 && !again ? from[0]!.path : await ui.pick({ title: "Dans quelles notes ?", items: (again ? notes : from).map(n => ({ id: n.path, label: stem(n.path), description: n.rel.split("/").slice(1, -1).join(" / ") })) });
  if (to) localStorage.setItem(NOTES, JSON.stringify({ ...chosen(), [scope]: to }));
  return to;
}

/** Où revenir : le document, la page, la recherche. */
function placeNow(): string {
  const t = current(), q = new URLSearchParams({ file: t?.file ?? file });
  if (t) q.set("at", `${big ? "p" : "m"}:${t.page}`);
  if (query) q.set("q", query);
  if (query && only) q.set("seul", "1");
  return `${location.pathname}?${q}`;
}

/** Dans mes notes, là où j'écrivais ; déjà ouvertes à côté, elles y restent et le mur aussi. */
async function goNotes(doc: string | null = null): Promise<void> {
  doc ??= await target();
  const tool = doc && (await listTools()).find(x => x.id === "spec");
  if (!doc || !tool) return;
  if (await shuttle.elsewhere(doc)) { ui.toast(`« ${stem(doc)} » est déjà ouvert dans une autre fenêtre.`); return; }
  shuttle.toNotes(doc, placeNow());
  await win.go(toolUrl(tool, { file: doc }).href);
}

let sending = false;
/** Une page, ou un morceau (en fractions de la page) ; puis on va écrire dessous, sauf si on reste (`stay`). */
async function toNotes(t: { file: string; page: number }, part = { x: 0, y: 0, w: 1, h: 1 }, stay = false): Promise<void> {
  // Une touche tenue n'envoie qu'une fois.
  if (sending) return;
  sending = true;
  try { await copy(t, part, stay); } finally { sending = false; }
}
async function copy(t: { file: string; page: number }, part: { x: number; y: number; w: number; h: number }, stay: boolean): Promise<void> {
  const doc = await target();
  if (!doc) return;
  const page = await (await open(t.file)).getPage(t.page), full = await draw(page, Math.min(5000, 1600 / Math.max(part.w, .3)));
  const c = h("canvas");
  c.width = Math.max(1, Math.round(full.width * part.w));
  c.height = Math.max(1, Math.round(full.height * part.h));
  c.getContext("2d")!.drawImage(full, -Math.round(full.width * part.x), -Math.round(full.height * part.y));
  const blob = (mime: string) => new Promise<Blob>((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error("image vide"))), mime, .92));
  let b = await blob("image/png");
  // Une page numérisée pèse dix fois moins en JPEG.
  if (b.size > 1_500_000) b = await blob("image/jpeg");
  await send({ doc, mime: b.type, data: toBase64(new Uint8Array(await b.arrayBuffer())) });
  if (!stay && !(await shuttle.elsewhere(doc))) { await goNotes(doc); return; }
  ui.toast(`p. ${t.page} → ${stem(doc)}`, { kind: "ok", actions: notes.length > 1 ? [{ label: "Autres notes…", run: () => void target(true) }] : [] });
}
const current = () => big ?? tiles[sel] ?? null;
const guard = (p: Promise<unknown>) => void p.catch(e => ui.toast(String((e as Error).message ?? e), { kind: "error" }));

/* Maj+glisser : un morceau de la page. */
sheet.addEventListener("pointerdown", e => {
  const paper = sheet.querySelector<HTMLElement>(".paper");
  if (!e.shiftKey || e.button !== 0 || !paper || !big) return;
  e.preventDefault();
  const at = { ...big }, r = paper.getBoundingClientRect(), frac = (v: number, a: number, s: number) => Math.min(1, Math.max(0, (v - a) / s));
  const x0 = frac(e.clientX, r.left, r.width), y0 = frac(e.clientY, r.top, r.height), frame = h("div", "frame");
  paper.append(frame);
  let part = { x: x0, y: y0, w: 0, h: 0 };
  const move = (m: PointerEvent) => {
    const x = frac(m.clientX, r.left, r.width), y = frac(m.clientY, r.top, r.height);
    part = { x: Math.min(x, x0), y: Math.min(y, y0), w: Math.abs(x - x0), h: Math.abs(y - y0) };
    frame.style.cssText = `left:${part.x * 100}%;top:${part.y * 100}%;width:${part.w * 100}%;height:${part.h * 100}%`;
  };
  const end = (ok: boolean) => {
    for (const [k, f] of [["pointermove", move], ["pointerup", up], ["pointercancel", cancel]] as const) removeEventListener(k, f as EventListener);
    frame.remove();
    if (ok && part.w * r.width > 8 && part.h * r.height > 8) guard(toNotes(at, part));
  };
  const up = () => end(true), cancel = () => end(false);
  addEventListener("pointermove", move);
  addEventListener("pointerup", up);
  addEventListener("pointercancel", cancel);
}, true);

/* ---------- Barre du bas ---------- */

function tell(): void {
  const t = current();
  count.textContent = big ? `${big.page} / ${query ? `${tiles.length} pages trouvées` : tiles.length}` : query ? `${hits.length} page${hits.length > 1 ? "s" : ""}` : `${tiles.length} page${tiles.length > 1 ? "s" : ""}`;
  if (big && query) count.textContent = `p. ${big.page} · ${tiles.findIndex(x => x.page === big!.page && same(x.file, big!.file)) + 1} / ${tiles.length}`;
  keys.textContent = !t ? "" : big ? "← → page · Ctrl+Entrée copier et noter (Maj : copier et rester) · Maj+glisser un morceau · Ctrl+J mes notes · Échap mur" : "Entrée agrandir · Ctrl+Entrée copier et noter (Maj : copier et rester) · Ctrl+J mes notes · Ctrl+molette taille";
}

/* ---------- Clavier et souris ---------- */

const rects = () => tiles.map(t => t.el.getBoundingClientRect());
function arrow(key: string): void {
  if (key === "ArrowRight") { select(Math.min(tiles.length - 1, sel + 1)); return; }
  if (key === "ArrowLeft") {
    const row = rowsOf(rects()).find(r => r.includes(sel));
    if (row?.[0] === sel) (list.querySelector<HTMLElement>("[aria-current]") ?? button(tiles[sel]!.file) ?? list.querySelector<HTMLElement>("button"))?.focus();
    else select(sel - 1);
    return;
  }
  select(below(rects(), sel, key === "ArrowDown" ? 1 : -1));
}

addEventListener("keydown", e => {
  if (e.defaultPrevented || document.querySelector("dialog[open],.fx-modal")) return;
  const at = document.activeElement as HTMLElement | null, inBox = at === box, inList = !!at && list.contains(at), take = () => { e.preventDefault(); e.stopPropagation(); };
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key === "Enter") { take(); const t = current(); if (t && !e.repeat) guard(toNotes(t, undefined, e.shiftKey)); return; }
  if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "j") { take(); if (!e.repeat) guard(goNotes()); return; }
  if (mod && !e.altKey && e.key.toLowerCase() === "f") { take(); shut(); box.focus(); box.select(); return; }
  if (mod && (e.key === "+" || e.key === "=" || e.key === "-")) { take(); scale(e.key === "-" ? 1 / 1.2 : 1.2); return; }
  if (mod || e.altKey) return;
  if (e.key === "Escape") {
    if (big) { take(); shut(); }
    else if (query || box.value) { take(); box.value = ""; void ask(); }
    else if (inBox || inList) { take(); at!.blur(); }
    return;
  }
  if (big) {
    const tall = sheet.scrollHeight > sheet.clientHeight + 4, wide = sheet.scrollWidth > sheet.clientWidth + 4;
    const down = sheet.scrollTop + sheet.clientHeight < sheet.scrollHeight - 4, up = sheet.scrollTop > 4;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") { take(); if (wide && e.shiftKey) sheet.scrollBy({ left: e.key === "ArrowRight" ? 120 : -120 }); else step(e.key === "ArrowRight" ? 1 : -1); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { take(); const fwd = e.key === "ArrowDown"; if (tall && (fwd ? down : up)) sheet.scrollBy({ top: fwd ? 90 : -90 }); else step(fwd ? 1 : -1); }
    else if (e.key === " " || e.key === "PageDown" || e.key === "PageUp") { take(); const fwd = e.key !== "PageUp" && !e.shiftKey; if (tall && (fwd ? down : up)) sheet.scrollBy({ top: (fwd ? .85 : -.85) * sheet.clientHeight, behavior: "smooth" }); else step(fwd ? 1 : -1); }
    else if (e.key.length === 1) { shut(); box.focus(); box.select(); }
    return;
  }
  if (inList && /^Arrow|^Enter$/.test(e.key)) {
    const all = [...list.querySelectorAll<HTMLElement>("button")], i = all.indexOf(at!);
    if (e.key === "ArrowRight") { take(); at!.blur(); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { take(); all[i + (e.key === "ArrowDown" ? 1 : -1)]?.focus(); }
    else if (e.key === "Enter") { take(); const p = at!.dataset.path!; at!.blur(); void pick(p); }
    return;
  }
  // Une autre commande de la barre garde ses touches.
  if (at && !inBox && at !== document.body && at.matches("button,select,a")) return;
  if (e.key.startsWith("Arrow") && !e.shiftKey && tiles.length) { take(); arrow(e.key); }
  else if (e.key === "Enter") { take(); if (box.value.trim() !== query) void ask(); else if (tiles[sel]) grow(tiles[sel]!); }
  else if (!inBox && e.key.length === 1 && e.key !== " ") box.focus();
});

function scale(k: number): void {
  if (!big) { resize(width * k); again(); return; }
  const paper = sheet.querySelector<HTMLElement>(".paper"), t = big;
  if (!paper) return;
  void (async () => {
    const page = await (await open(t.file)).getPage(t.page);
    zoom = 0;
    const v = page.getViewport({ scale: 1 }), whole = Math.min(ws.clientWidth - 48, (ws.clientHeight - 32) * v.width / v.height), now = paper.clientWidth / whole;
    zoom = Math.min(6, Math.max(.5, now * k));
    // Revenir près de la page entière la remet entière.
    if (Math.abs(zoom - 1) < .06) zoom = 1;
    const y = (sheet.scrollTop + sheet.clientHeight / 2) / sheet.scrollHeight;
    await turn(t, paper);
    sheet.scrollTop = y * sheet.scrollHeight - sheet.clientHeight / 2;
  })().catch(() => {});
}
/** Vignettes à la nouvelle taille : étirées d'abord, redessinées quand la molette s'arrête. */
let settle: ReturnType<typeof setTimeout> | undefined;
function again(): void {
  clearTimeout(settle);
  tiles[sel]?.el.scrollIntoView({ block: "nearest" });
  settle = setTimeout(() => {
    const r = ws.getBoundingClientRect();
    for (const t of tiles) { const b = t.el.getBoundingClientRect(); if (b.bottom > r.top - 700 && b.top < r.bottom + 700 && !running.has(t.el)) waiting.add(t); }
    pump();
  }, 220);
}

let rolled = 0;
ws.addEventListener("wheel", e => {
  if (e.ctrlKey) { e.preventDefault(); scale(e.deltaY < 0 ? 1.12 : 1 / 1.12); return; }
  if (!big || sheet.scrollHeight > sheet.clientHeight + 4) return;
  rolled += e.deltaY;
  if (Math.abs(rolled) > 90) { step(rolled > 0 ? 1 : -1); rolled = 0; }
}, { passive: false });
sheet.addEventListener("click", e => { if (e.target === sheet) shut(); });
let sized: ReturnType<typeof setTimeout> | undefined;
addEventListener("resize", () => { clearTimeout(sized); sized = setTimeout(() => { if (big) void turn(big).catch(() => {}); else again(); }, 200); });

async function ask(): Promise<void> {
  const next = box.value.trim();
  if (next === query) return;
  query = next.length > 1 ? next : "";
  only = "";
  shut();
  const back = tiles[sel];
  if (!query && back && !same(back.file, file)) await turnTo(back.file);
  await show(!query && back ? back.page - 1 : 0);
}
let typing: ReturnType<typeof setTimeout> | undefined;
box.addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(() => void ask(), 140); });
pen.title = "Là où j'écrivais (Ctrl+J)";
pen.onclick = () => guard(goNotes());
outside.onclick = () => guard(shell.open(current()?.file ?? file));

/* ---------- Lieux et commandes (Alt+←, Ctrl+K) ---------- */

/** `p:12` : la page en grand ; `m:12` : le mur, sur cette page. */
const placed = (at: string): number => Math.max(1, Number(/^[pm]:(\d+)/.exec(at)?.[1] ?? 1));
addEventListener("fabric:where", e => {
  const t = current();
  (e as CustomEvent<{ at: string }>).detail.at = big ? `p:${big.page}` : t && same(t.file, file) ? `m:${t.page}` : "";
});
addEventListener("fabric:place", e => {
  const at = (e as CustomEvent<string>).detail, n = placed(at) - 1;
  void (async () => {
    if (query) { box.value = ""; query = ""; only = ""; await show(n); } else select(n);
    if (at.startsWith("p:")) { if (tiles[sel]) grow(tiles[sel]!); } else shut();
  })();
});
addEventListener("fabric:commands", e => {
  const t = current();
  (e as CustomEvent<{ name: string; detail: string; run: () => void }[]>).detail.push(
    ...(t ? [{ name: `page ${t.page} dans mes notes`, detail: "Ctrl+Entrée", run: () => guard(toNotes(t)) }] : []),
    { name: "mes notes", detail: "Ctrl+J", run: () => guard(goNotes()) },
    { name: "choisir d'autres notes", detail: "où vont les pages", run: () => guard(target(true)) },
    { name: "ouvrir dans Windows", detail: "", run: () => guard(shell.open(file)) }
  );
});

/* ---------- Démarrage ---------- */

/** Les PDF de la matière : tout le dossier visé par le pointer, sinon ceux du même dossier. */
async function gather(): Promise<void> {
  const all = await scan(fs, await files.dataDir()).catch((): Found[] => []), me = all.find(f => f.outside && same(f.path, file));
  notes = all.filter(f => !f.outside && !f.dir && /\.spec\.json$/i.test(f.path));
  if (me?.behind) {
    scope = me.behind;
    subject = path.basename(all.find(f => f.pointer && f.rel === scope)?.path ?? scope);
    docs = all.filter(f => f.behind === me.behind && !f.dir && isPdf(f.path)).map(f => ({ path: f.path, name: stem(f.path), dir: f.rel.split("/").slice(scope.split("/").length, -1).join(" / ") }));
  } else {
    const dir = path.dirname(file), near = await fs.listDir(dir).catch(() => []);
    scope = dir;
    subject = path.basename(dir);
    docs = near.filter(f => !f.dir && isPdf(f.name)).map(f => ({ path: path.join(dir, f.name), name: stem(f.name), dir: "" }));
  }
  if (!docs.some(d => same(d.path, file))) docs.unshift({ path: file, name: stem(file), dir: "" });
  const order = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });
  docs.sort((a, b) => order.compare(fold(a.dir), fold(b.dir)) || order.compare(a.name, b.name));
}

async function refresh(): Promise<void> {
  index = await load();
  // Pendant une recherche, les pages qui viennent d'être lues s'ajoutent, sans déranger une lecture.
  if (query && !big) { const t = tiles[sel]; await show(); const i = t ? tiles.findIndex(x => x.page === t.page && x.file === t.file) : -1; if (i >= 0) select(i); } else drawList();
}

async function main(): Promise<void> {
  const q = params(), at = q.get("at");
  file = q.get("file") ?? "";
  if (!file) { await win.close(); return; }
  document.querySelector("#app")!.append(top, list, ws, status);
  resize(width);
  addRecent(file, "cours");
  history.replaceState(null, "", `?file=${encodeURIComponent(file)}`);
  title.textContent = stem(file);
  const from = shuttle.fromNotes();
  const ready = Promise.all([gather().then(() => {
    // Venu de ces notes : c'est là que vont les pages.
    if (from && notes.some(n => same(n.path, from))) localStorage.setItem(NOTES, JSON.stringify({ ...chosen(), [scope]: from }));
  }), load().then(i => { index = i; })]);
  box.value = query = (q.get("q") ?? "").trim();
  if (query) { await ready; if (q.get("seul")) only = file; }
  const n = placed(at ?? lastPlace(file));
  if (at?.startsWith("p:")) {
    await show(n - 1);
    const i = tiles.findIndex(t => t.page === n && same(t.file, file));
    if (i >= 0) select(i, "center");
    grow({ file, page: n }, null);
  } else {
    await show(n - 1);
    // De retour pendant une recherche : la page quittée, et non la meilleure.
    const i = query && at ? tiles.findIndex(t => t.page === n && same(t.file, file)) : -1;
    if (i >= 0) select(i, "center");
  }
  await ready;
  await turnTo(file);
  drawList();
  button(file)?.scrollIntoView({ block: "center" });
  void bus.listen("pdf", () => void refresh());
  await update(docs.map(d => d.path), left => { reading.textContent = left ? `lecture du texte : encore ${left} PDF` : ""; });
  await refresh();
}

main().catch(e => { console.error("[cours]", e); void ui.alertBox("Lecture impossible", String((e as Error).message ?? e)); });
