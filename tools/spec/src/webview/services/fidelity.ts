import { codeGrid, textCode } from "../../core/code/code.ts";
import type { SpecDocument } from "../../core/model/types.ts";
import { TEXT_SIZE, layoutTextObject, textBoxStyle, textContent } from "../../core/scene/scene.ts";
import { CSS_FAMILY, type FontSet } from "../../core/text/fonts.ts";
import { leadCss } from "../../core/text/styles.ts";
import { textLead } from "../../core/text/textobject.ts";
import { renderStatic } from "../editor/textEditor.ts";
import { PX_PER_MM } from "../canvas/workspace.ts";

/**
 * Mesures de fidélité moteur ↔ navigateur (banc d'essai et outils de développement ; voir docs/02).
 */

export interface FidelityDeps {
  doc(): SpecDocument | null;
  fonts(): FontSet | null;
  /** Ouvre la surcouche d'édition réelle d'un objet et retourne sa racine, ou null. */
  openLive(id: string): HTMLElement | null;
  closeLive(): void;
}

/** Rendu statique : le code y est coupé par la grille du moteur, comme le font les décorations de l'éditeur (codeBlock.ts). */
function wrapCode(root: HTMLElement, fonts: FontSet): void {
  for (const pre of root.querySelectorAll<HTMLElement>("pre")) {
    const code = pre.firstElementChild as HTMLElement, g = codeGrid(textCode(JSON.parse(pre.dataset.code ?? "{}"), code.textContent ?? ""), pre.getBoundingClientRect().width / PX_PER_MM, fonts);
    const text = g.rows.map(r => (r.no === null ? "  " : "") + r.runs.map(c => c.text).join("")).join("\n");
    code.textContent = /(^|\n)$/.test(text) ? text + "\n" : text; // dernière ligne vide : visible, comme sous ProseMirror
  }
}

/** Une ligne telle qu'on la compare : une tabulation du navigateur vaut les espaces du moteur. */
const norm = (s: string) => s.replace(/\s+/g, " ").trimEnd();

/**
 * Compare, pour chaque zone de texte, les lignes du moteur SPEC à celles que le navigateur produit avec le CSS
 * de l'éditeur (rendu statique, ou la surcouche ProseMirror réelle avec `live`). Retourne les écarts.
 */
export function compareBreaks(d: FidelityDeps, live = false) {
  const doc = d.doc(), fonts = d.fonts();
  if (!doc || !fonts) return { objects: 0, lines: 0, mismatches: [] as unknown[] };
  const mismatches: unknown[] = [];
  let lines = 0, objects = 0;
  for (const o of Object.values(doc.objects)) {
    if (o.type !== "text") continue;
    objects++;
    const engine = layoutTextObject(o, fonts).lines.map(l => norm(l.text)).filter(Boolean);
    let el: HTMLElement | null, cleanup: () => void;
    if (live) {
      el = d.openLive(o.id);
      cleanup = () => d.closeLive();
    } else {
      // Zone de texte en corps ou police propres (J15) : mise en page à la largeur / k, police de la zone.
      const st = textBoxStyle(o), k = (st.textSize ?? TEXT_SIZE) / TEXT_SIZE;
      const box = document.createElement("div");
      box.style.cssText = `position:absolute;left:-20000px;top:0;width:${o.w / k}mm${st.font ? `;--spec-sans:"${CSS_FAMILY[st.font]}"` : ""}${leadCss(textLead(o))}`;
      el = renderStatic(textContent(o));
      if (textLead(o)) el.classList.add("lead");
      box.append(el);
      document.body.append(box);
      wrapCode(el, fonts);
      cleanup = () => box.remove();
    }
    if (!el) continue;
    const dom = domLines(el).map(norm).filter(Boolean);
    cleanup();
    lines += engine.length;
    const n = Math.max(engine.length, dom.length);
    for (let i = 0; i < n; i++) if (engine[i] !== dom[i]) mismatches.push({ object: o.id, line: i, engine: engine[i], dom: dom[i] });
  }
  return { objects, lines, mismatches };
}

/**
 * Compare la position verticale : ligne de base de la 1re ligne de chaque bloc (marqueur de hauteur nulle aligné
 * sur la ligne de base) et hauteur totale, entre le navigateur et le moteur. Écarts en mm.
 */
export function compareBaselines(d: FidelityDeps) {
  const doc = d.doc(), fonts = d.fonts();
  if (!doc || !fonts) return null;
  let maxBaseline = 0, maxHeight = 0, blocks = 0;
  for (const o of Object.values(doc.objects)) {
    if (o.type !== "text") continue;
    // Même échelle et même police que la zone, comme dans `compareBreaks`.
    const st = textBoxStyle(o), k = (st.textSize ?? TEXT_SIZE) / TEXT_SIZE;
    const box = document.createElement("div");
    box.style.cssText = `position:absolute;left:-20000px;top:0;width:${o.w / k}mm${st.font ? `;--spec-sans:"${CSS_FAMILY[st.font]}"` : ""}${leadCss(textLead(o))}`;
    const el = renderStatic(textContent(o));
    if (textLead(o)) el.classList.add("lead");
    box.append(el);
    document.body.append(box);
    wrapCode(el, fonts);
    const top0 = el.getBoundingClientRect().top;
    const lay = layoutTextObject(o, fonts);
    for (const b of el.querySelectorAll<HTMLElement>("p,h1,h2,h3,pre")) {
      const host = b.tagName === "PRE" ? ((b.firstElementChild as HTMLElement | null) ?? b) : b;
      const m = document.createElement("span");
      m.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
      host.insertBefore(m, host.firstChild);
      const y = (m.getBoundingClientRect().bottom - top0) / PX_PER_MM * k;
      m.remove();
      let best = Infinity;
      for (const l of lay.lines) if (Math.abs(y - l.baseline) < Math.abs(best)) best = y - l.baseline;
      maxBaseline = Math.max(maxBaseline, Math.abs(best));
      blocks++;
    }
    maxHeight = Math.max(maxHeight, Math.abs(el.getBoundingClientRect().height / PX_PER_MM * k - lay.height));
    box.remove();
  }
  return { blocks, maxBaselineMm: +maxBaseline.toFixed(4), maxHeightMm: +maxHeight.toFixed(4) };
}

/** Lignes visuelles d'un rendu DOM : regroupement des caractères par ligne, bloc par bloc. */
export function domLines(root: HTMLElement): string[] {
  const out: string[] = [];
  let cur = "", bottom = -Infinity, block: Element | null = null;
  const range = document.createRange();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const push = () => { out.push(cur); cur = ""; };
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const b = t.parentElement?.closest("p,h1,h2,h3,pre") ?? null;
    const s = t.textContent ?? "";
    let i = 0;
    for (const ch of Array.from(s)) {
      range.setStart(t, i);
      range.setEnd(t, i + ch.length);
      i += ch.length;
      if (ch === "\n") { push(); bottom = -Infinity; continue; }
      // Les espaces suspendus ont des boîtes peu fiables (hors de la ligne, hauteur nulle) : ils suivent la ligne courante.
      if (ch === " ") {
        if (b !== block) { push(); bottom = -Infinity; block = b; }
        cur += ch;
        continue;
      }
      const rects = range.getClientRects();
      const r = rects[rects.length - 1] ?? range.getBoundingClientRect();
      const mid = (r.top + r.bottom) / 2;
      if (b !== block) { push(); block = b; bottom = r.bottom; }
      else if (bottom === -Infinity) bottom = r.bottom; // début de ligne : garde les espaces de tête déjà lus
      else if (mid > bottom) { push(); bottom = r.bottom; }
      cur += ch;
    }
  }
  push();
  return out;
}
