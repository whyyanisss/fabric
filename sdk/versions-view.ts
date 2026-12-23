import { diffLines, facts, readable } from "./doc-text.ts";
import * as path from "./path.ts";
import { platform } from "./platform/index.ts";
import { available, keepVersion, listVersions, readVersion } from "./versions-store.ts";
import type { Version } from "./versions.ts";

/**
 * Fenêtre « Versions » d'un document (lanceur et Ctrl+K) : à gauche les dates, à droite ce qui changerait en revenant
 * à la version choisie. Restaurer garde d'abord l'état actuel : on peut toujours revenir en arrière.
 */

const CSS = `
.fx-versions{--t-bg:#fff;--t-fg:#17171a;--t-mut:#73737a;--t-line:#e7e7e4;--t-hover:#f0f0ee;--t-sel:#b4472f;--t-add:#1a7a3c;--t-del:#b4342a;
  width:min(860px,calc(100vw - 32px));height:min(560px,calc(100vh - 64px));margin:auto;padding:0;border:0;border-radius:12px;background:var(--t-bg);color:var(--t-fg);
  box-shadow:0 12px 40px rgba(0,0,0,.28);font:12px/1.5 var(--mono,Consolas,monospace);overflow:hidden}
:root[data-theme=dark] .fx-versions{--t-bg:#161618;--t-fg:#e8e8e6;--t-mut:#8b8b92;--t-line:#27272b;--t-hover:#222225;--t-sel:#d97c66;--t-add:#6cc986;--t-del:#e5786d}
.fx-versions[open]{display:grid;grid-template:auto minmax(0,1fr) auto/210px minmax(0,1fr)}
.fx-versions::backdrop{background:rgba(10,10,12,.32)}
.fx-versions header{grid-column:1/-1;padding:12px 16px;border-bottom:1px solid var(--t-line);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fx-versions header span{color:var(--t-mut)}
.fx-versions ul{list-style:none;margin:0;padding:6px;overflow:auto;border-right:1px solid var(--t-line);outline:none}
.fx-versions li{padding:4px 10px;border-radius:8px;cursor:pointer}
.fx-versions li small{display:block;color:var(--t-mut);font-size:11px}
.fx-versions li:hover,.fx-versions li[aria-selected=true]{background:var(--t-hover)}
.fx-versions li[aria-selected=true] b{color:var(--t-sel)}
.fx-versions li b{font-weight:600}
.fx-versions .v-diff{overflow:auto;padding:10px 16px}
.fx-versions .v-diff p{margin:0 0 8px;color:var(--t-mut)}
.fx-versions .v-diff div{white-space:pre-wrap;word-break:break-word;padding-left:2ch;text-indent:-2ch}
.fx-versions .add{color:var(--t-add)}.fx-versions .del{color:var(--t-del)}.fx-versions .gap{color:var(--t-mut)}
.fx-versions footer{grid-column:1/-1;display:flex;gap:8px;align-items:center;padding:10px 16px;border-top:1px solid var(--t-line)}
.fx-versions footer span{flex:1;color:var(--t-mut);font-size:11px}
.fx-versions button{font:inherit;color:var(--t-fg);background:none;border:1px solid var(--t-line);border-radius:8px;padding:4px 12px;cursor:pointer}
.fx-versions button:hover{background:var(--t-hover)}
.fx-versions button.primary{background:var(--t-fg);color:var(--t-bg);border-color:var(--t-fg)}
.fx-versions button:disabled{opacity:.4;cursor:default}
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const HOUR = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });
const DAY = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short" });
const FULL = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });
export function dayLabel(at: number, now = Date.now()): string {
  const start = new Date(now).setHours(0, 0, 0, 0);
  return at >= start ? "aujourd'hui" : at >= start - 86_400_000 ? "hier" : now - at < 300 * 86_400_000 ? DAY.format(at) : FULL.format(at);
}

/** Lignes changées, avec deux lignes de contexte ; le reste est résumé. */
function renderDiff(box: HTMLElement, a: string[], b: string[]): boolean {
  const all = diffLines(a, b), near = new Set<number>();
  all.forEach((l, i) => { if (l.kind !== "same") for (let k = -2; k <= 2; k++) near.add(i + k); });
  if (!near.size) return false;
  let hidden = 0, drawn = 0;
  const flush = () => { if (hidden) box.append(el("div", "gap", `  ⋯ ${hidden} ligne${hidden > 1 ? "s" : ""} identique${hidden > 1 ? "s" : ""}`)); hidden = 0; };
  for (const [i, l] of all.entries()) {
    if (!near.has(i)) { hidden++; continue; }
    if (++drawn > 1500) { box.append(el("div", "gap", "  ⋯ suite non affichée")); return true; }
    flush();
    box.append(el("div", l.kind, `${l.kind === "add" ? "+" : l.kind === "del" ? "−" : " "} ${l.text}`));
  }
  flush();
  return true;
}

let style: HTMLStyleElement | null = null;

/** `changed` : appelé après une restauration ou une copie, avec le fichier écrit. */
export async function openVersions(file: string, changed: (file: string, copy: boolean) => void = () => {}): Promise<void> {
  if (!style?.isConnected) { style = el("style"); style.textContent = CSS; document.head.append(style); }
  const box = el("dialog", "fx-versions");
  box.setAttribute("aria-label", "Versions précédentes");
  const title = el("header"), menu = el("ul"), diff = el("div", "v-diff"), foot = el("footer");
  title.append(el("b", "", path.basename(file)), el("span", "", " · versions précédentes"));
  menu.tabIndex = 0;
  menu.dataset.arrows = "y";
  menu.setAttribute("role", "listbox");
  menu.setAttribute("aria-label", "Dates");
  const hint = el("span", "", "↑↓ choisir · ↵ restaurer · échap fermer");
  const copy = el("button", "", "Ouvrir une copie"), back = el("button", "primary", "Restaurer"), quit = el("button", "", "Fermer");
  for (const b of [copy, back, quit]) b.type = "button";
  foot.append(hint, quit, copy, back);
  box.append(title, menu, diff, foot);
  document.body.append(box);

  let versions: Version[] = [], index = 0, shown = 0, text: string | null = null;
  const fail = (e: unknown) => { hint.textContent = `Impossible : ${(e as Error).message ?? e}`; };

  async function show(n: number): Promise<void> {
    index = n;
    const turn = ++shown, v = versions[n]!;
    [...menu.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === n)));
    menu.children[n]?.scrollIntoView({ block: "nearest" });
    text = null;
    copy.disabled = back.disabled = true;
    try {
      const [old, now] = await Promise.all([readVersion(file, v), platform.fs.readText(file).catch(() => "")]);
      if (turn !== shown) return;
      diff.replaceChildren();
      text = old;
      copy.disabled = false;
      back.disabled = old === now;
      const was = facts(file, old), is = facts(file, now);
      diff.append(el("p", "", old === now ? `Identique au document actuel (${is}).` : `Cette version : ${was}. Document actuel : ${is}.`));
      if (old === now) return;
      const a = readable(file, now), b = readable(file, old);
      if (!a || !b || !renderDiff(diff, a, b)) diff.append(el("p", "", "Le texte est le même ; le dessin ou la mise en page a changé. « Ouvrir une copie » la montre à côté."));
      else diff.children[0]!.after(el("p", "", "En restaurant : + revient, − disparaît."));
    } catch (e) { if (turn === shown) { diff.replaceChildren(); fail(e); } }
  }

  back.onclick = async () => {
    if (text === null || back.disabled) return;
    try {
      await keepVersion(file, await platform.fs.readText(file).catch(() => ""), true);
      await platform.fs.writeText(file, text);
      box.close();
      changed(file, false);
    } catch (e) { fail(e); }
  };
  copy.onclick = async () => {
    if (text === null) return;
    try {
      const name = path.basename(file), dot = /(\.(spec|cell|jobs|tracfin))?\.[A-Za-z0-9]+$/.exec(name)?.index ?? name.length;
      const at = new Date(versions[index]!.at), two = (n: number) => String(n).padStart(2, "0");
      const base = `${name.slice(0, dot)} (${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}h${two(at.getMinutes())}`;
      let target = "";
      for (let n = 1; !target || await platform.fs.exists(target); n++) target = path.join(path.dirname(file), `${base}${n > 1 ? ` ${n}` : ""})${name.slice(dot)}`);
      await platform.fs.writeText(target, text);
      box.close();
      changed(target, true);
    } catch (e) { fail(e); }
  };
  quit.onclick = () => box.close();
  const before = document.activeElement as HTMLElement | null;
  box.addEventListener("close", () => { box.remove(); before?.focus?.(); });
  // Ni l'outil ni le lanceur ne reçoivent ce qui se passe ici.
  for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "contextmenu", "wheel", "copy", "paste", "input"]) box.addEventListener(type, e => e.stopPropagation());
  box.addEventListener("click", e => { if (e.target === box) box.close(); });
  box.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Escape") { e.preventDefault(); box.close(); }
    else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && versions.length) { e.preventDefault(); void show(Math.max(0, Math.min(versions.length - 1, index + (e.key === "ArrowDown" ? 1 : -1)))); }
    else if (e.key === "Enter" && e.target === menu) { e.preventDefault(); back.click(); }
  });
  box.showModal();
  menu.focus();

  copy.disabled = back.disabled = true;
  try { versions = await listVersions(file); } catch (e) { fail(e); return; }
  if (!versions.length) {
    diff.append(el("p", "", available ? "Aucune version gardée pour l'instant. Fabric en garde une à chaque ouverture, puis toutes les dix minutes pendant le travail." : "Les versions ne sont gardées que par Fabric sur le bureau."));
    return;
  }
  menu.append(...versions.map((v, i) => {
    const li = el("li");
    li.setAttribute("role", "option");
    li.append(el("b", "", HOUR.format(v.at)), el("small", "", dayLabel(v.at)));
    li.onclick = () => void show(i);
    return li;
  }));
  await show(0);
}
