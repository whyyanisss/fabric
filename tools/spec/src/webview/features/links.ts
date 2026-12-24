import { findTitle, linkTo, readAt, readLink, type At, type Place } from "../../../../../sdk/places.ts";
import { matches } from "../../../../../sdk/text.ts";
import { canMove, hop, lastPlace, move } from "../../../../../sdk/trail.ts";
import { CAPTION_LABEL, captionProps, captions, contentPages, headings } from "../../core/docs/docfields.ts";
import { flowBreakList, isFlow, layoutTextFull } from "../../core/text/textobject.ts";
import { currentPage, flash, fonts, post, sync, workspace, ws } from "../app/context.ts";
import { rendered } from "../app/hooks.ts";
import type { LinkChoice } from "../editor/links.ts";

/**
 * Liens vivants : « [[ » cite un titre, une figure ou un autre cours ; un clic y mène, Alt+← (ou « retour », en bas) en
 * revient. Le document dit aussi où l'on est (« fabric:where ») et va où on lui demande (« fabric:place », `?at=`) :
 * il se rouvre à l'endroit où on l'a laissé.
 */

/** Marge au-dessus de l'endroit visé (px). */
const TOP = 48;

/** Page et ordonnée (mm) d'un endroit ; null s'il n'existe plus. */
function locate(at: At): { page: string; y: number; obj?: string } | null {
  const doc = sync.doc;
  if (!doc) return null;
  const pages = contentPages(doc);
  if (at.kind === "page") { const p = pages[Math.min(at.page, pages.length) - 1]; return p ? { page: p.id, y: at.y } : null; }
  if (at.kind === "caption") {
    const c = captions(doc).find(x => captionProps(x.o).label === at.text);
    // Une figure est au-dessus de sa légende : on la montre avec elle.
    return c ? { page: c.o.page, y: Math.max(0, c.o.y - 70), obj: c.o.id } : null;
  }
  const h = findTitle(headings(doc), at.text), p = h && pages[h.page - 1], o = h && doc.objects[h.obj];
  if (!h || !p || !o) return null;
  const line = fonts ? layoutTextFull(o, fonts).lines.find(l => l.block === h.block) : undefined, breaks = isFlow(o) ? flowBreakList(o) : [];
  const part = breaks.filter(b => b[1] <= h.block).length;
  return { page: p.id, y: line ? (part ? p.margins[0] + line.top - breaks[part - 1]![0] : o.y + line.top) : h.y, obj: o.id };
}

function scrollTo(page: string, y: number, smooth: boolean): void {
  const top = ws.scrollTop + workspace.toClient(page, 0, y).y - ws.getBoundingClientRect().top - TOP;
  ws.scrollTo({ top: Math.max(0, top), behavior: smooth ? "smooth" : "auto" });
}

/** Va à un endroit du document. Renvoie faux s'il a disparu. */
export function goTo(at: string, smooth = true): boolean {
  const a = readAt(at), to = a && locate(a);
  if (!to) return false;
  scrollTo(to.page, to.y, smooth);
  if (a.kind !== "page") setTimeout(() => pulse(to.page, to.y, a.kind === "caption" ? 78 : 8), smooth ? 350 : 80);
  return true;
}

/** Trait qui s'efface en marge de l'endroit atteint. */
function pulse(page: string, y: number, h: number): void {
  const wrap = workspace.wrapOf(page), svg = wrap?.querySelector("svg.page");
  if (!wrap || !svg) return;
  const a = workspace.toClient(page, 0, y), b = workspace.toClient(page, 0, y + h), r = wrap.getBoundingClientRect(), el = document.createElement("div");
  el.className = "arrive";
  Object.assign(el.style, { left: `${a.x - r.left}px`, top: `${a.y - r.top}px`, height: `${b.y - a.y}px` });
  wrap.append(el);
  setTimeout(() => el.remove(), 1400);
}

/** Suit un lien du texte. */
export function follow(href: string): void {
  const l = readLink(href);
  if (l && !l.rel) {
    const a = readAt(l.at);
    if (!a || !locate(a)) { flash("Cet endroit n'existe plus."); return; }
    hop();
    goTo(l.at);
    back();
    return;
  }
  if (l || /^https?:/i.test(href)) post({ type: "follow", href });
}

const back = () => { const b = document.getElementById("st-back"); if (b) b.hidden = !canMove(-1); };

/* ---------- Citer ---------- */

let docs: { rel: string; name: string; places: Place[] }[] = [], asked = 0, waiting: (() => void) | null = null;
export function onPlaces(list: typeof docs): void { docs = list; waiting?.(); }

/** Ce qu'on peut citer : d'abord ce document, puis les autres. */
export function linkChoices(query: string, changed: () => void): LinkChoice[] {
  const doc = sync.doc;
  if (!doc) return [];
  waiting = changed;
  if (Date.now() - asked > 15000) { asked = Date.now(); post({ type: "listPlaces" }); }
  const out: LinkChoice[] = [], add = (find: string, c: LinkChoice) => { if (!query.trim() || matches(find, query)) out.push(c); };
  // Une adresse du web, telle quelle.
  const url = query.trim();
  if (/^(https?:\/\/|www\.)\S+$|^[\w-]+(\.[\w-]+)*\.[a-z]{2,}(\/\S*)?$/i.test(url)) out.push({ label: url, hint: "adresse", text: url.replace(/^https?:\/\/(www\.)?|\/$/gi, ""), href: /^https?:/i.test(url) ? url : `https://${url}` });
  for (const h of headings(doc)) add(h.text, { label: h.text, hint: `p. ${h.page}`, text: h.text, href: linkTo("", `t:${h.text}`) });
  for (const c of captions(doc)) {
    const p = captionProps(c.o), name = `${CAPTION_LABEL[p.kind]} ${p.number ?? ""}`;
    if (p.label) add(`${name} ${p.text}`, { label: `${name}${p.text ? ` · ${p.text}` : ""}`, hint: `p. ${c.page}`, text: `{{ref:${p.label}}}`, href: linkTo("", `c:${p.label}`) });
  }
  for (const d of docs) {
    add(d.name, { label: d.name, hint: d.rel.split("/").slice(1, -1).join(" / ") || "document", text: d.name, href: linkTo(d.rel, "p:1") });
    if (query.trim()) for (const p of d.places) add(`${d.name} ${p.text}`, { label: p.text, hint: `${d.name} · p. ${p.page}`, text: p.kind === "titre" ? p.text : `${d.name}, ${p.text.split(" · ")[0]!.toLowerCase()}`, href: linkTo(d.rel, p.at) });
  }
  return out;
}

/* ---------- Branchements ---------- */

const where = (): string => {
  const doc = sync.doc, p = currentPage();
  if (!doc || !p) return "";
  const n = contentPages(doc).indexOf(p) + 1, y = Math.round(workspace.toPage(p.id, 0, ws.getBoundingClientRect().top + TOP).y);
  return n ? `p:${n}@${Math.max(-20, y)}` : "";
};

export function install(): void {
  addEventListener("fabric:where", e => { (e as CustomEvent<{ at: string }>).detail.at = where(); });
  addEventListener("fabric:place", e => { if (!goTo((e as CustomEvent<string>).detail)) flash("Cet endroit n'existe plus."); back(); });
  document.getElementById("st-back")?.addEventListener("click", () => move(-1));
  // Un lien sur la page : un clic simple le suit ; le texte se choisit partout ailleurs.
  ws.addEventListener("pointerdown", e => {
    const a = (e.target as Element).closest?.("svg.page [data-href]");
    if (!a || e.button !== 0 || e.shiftKey || e.ctrlKey || e.altKey || document.body.classList.contains("editing-text")) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    follow(a.getAttribute("data-href")!);
  }, true);
  // Premier affichage : l'endroit demandé, sinon celui où l'on s'était arrêté.
  const first = () => {
    if (!sync.doc || !fonts) return;
    rendered.delete(first);
    const url = new URL(location.href), file = url.searchParams.get("file"), at = url.searchParams.get("at"), wanted = at ?? (file ? lastPlace(file) : "");
    if (at !== null) { url.searchParams.delete("at"); history.replaceState(null, "", url); }
    back();
    if (wanted) requestAnimationFrame(() => requestAnimationFrame(() => { if (!goTo(wanted, false) && at) flash("Cet endroit n'existe plus."); }));
    // L'aperçu venu de Ctrl+K se pose sur la page.
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => {
      const p = currentPage();
      dispatchEvent(new CustomEvent("fabric:ready", { detail: (p && workspace.wrapOf(p.id)?.querySelector("svg.page")?.getBoundingClientRect()) ?? null }));
    })));
  };
  rendered.add(first);
}
