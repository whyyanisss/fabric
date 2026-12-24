/**
 * Clavier commun à toutes les pages (chargé en tête par scripts/build.mjs) :
 *   Alt maintenu     une lettre apparaît sur chaque commande visible ; la taper l'active.
 *   Alt+← →          lieu précédent, suivant (trail.ts) — sauf dans un champ, ou si l'outil s'est servi de la touche.
 * AltGr (Ctrl+Alt) n'est pas concerné : il sert à écrire.
 */
import { receive } from "./handoff.ts";
import { arrive, depart, move } from "./trail.ts";

const CONTROL = "button,a[href],select,summary,input:not([type=hidden]),textarea,[role=tab]";
/** Ouvert par-dessus la page : seules ses commandes comptent. */
const OVER = "dialog[open],.fx-modal,.sheet-back>.box,.popover,.ctxmenu:not([hidden])";
/** Ces outils gardent leur clavier tel quel. */
const PLAIN = /\/tools\/(mips|cmos-cells|elastic-search)\//;
/** Attente avant de montrer : un Alt+quelque chose tapé vite n'affiche rien. */
const WAIT = 280;
/** Lettres des codes seuls ; les suivantes commencent un code de deux lettres. */
const SINGLE = "ASDFGHJKLQERTUIOPCVBNM", LEAD = "WXYZ";

interface Hint { code: string; el: HTMLElement; tag: HTMLElement }
let hints: Hint[] = [], typed = "", timer: ReturnType<typeof setTimeout> | undefined, layer: HTMLElement | null = null;

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();

/** Un code par commande : une lettre de son nom si elle est libre, sinon la première qui l'est, sinon deux lettres. */
export function codes(names: string[]): string[] {
  const free = new Set(SINGLE), out: (string | undefined)[] = [];
  names.forEach((n, i) => {
    const words = plain(n).split(/[^A-Z]+/).filter(Boolean), l = [...words.map(w => w[0]!), ...words.join("")].find(c => free.has(c));
    if (l) { free.delete(l); out[i] = l; }
  });
  const pairs = [...LEAD].flatMap(a => [...SINGLE].map(b => a + b));
  return names.map((_, i) => {
    if (out[i]) return out[i]!;
    const [l] = free;
    if (l) { free.delete(l); return l; }
    return pairs.shift() ?? "";
  });
}

function targets(): HTMLElement[] {
  const over = [...document.querySelectorAll<HTMLElement>(OVER)].filter(e => e.checkVisibility()).at(-1), seen = new Set<string>();
  return [...(over ?? document).querySelectorAll<HTMLElement>(CONTROL)].filter(el => {
    if (el.matches(":disabled") || el.closest("[inert],[aria-hidden=true]") || !el.checkVisibility({ opacityProperty: !over, visibilityProperty: true })) return false;
    const r = el.getBoundingClientRect(), x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;
    if (r.width < 8 || r.height < 8 || x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false;
    // Recouverte, ou défilée hors de son panneau : on ne la voit pas.
    const top = document.elementFromPoint(x, y), key = `${Math.round(x)}:${Math.round(y)}`;
    if (!top || !(el.contains(top) || top.contains(el)) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function show(): void {
  if (layer || document.querySelector("#present")) return;
  const els = targets(), list = codes(els.map(e => e.getAttribute("aria-label") ?? (e.textContent?.trim() || e.title || "")));
  layer = document.createElement("div");
  layer.className = "fx-keys";
  hints = els.flatMap((el, i) => {
    if (!list[i]) return [];
    const r = el.getBoundingClientRect(), tag = document.createElement("kbd");
    tag.textContent = list[i]!;
    // Sur le coin bas gauche, sans cacher le nom ni l'icône.
    tag.style.left = `${Math.max(1, r.left - 4)}px`;
    tag.style.top = `${Math.min(innerHeight - 17, r.bottom - 11)}px`;
    layer!.append(tag);
    return [{ code: list[i]!, el, tag }];
  });
  // Une fenêtre modale est au-dessus de tout : les lettres s'affichent dedans.
  (document.querySelector("dialog[open]") ?? document.body).append(layer);
}

function hide(): void {
  clearTimeout(timer);
  timer = undefined;
  layer?.remove();
  layer = null;
  hints = [];
  typed = "";
}

function press(letter: string): void {
  typed += letter;
  const hit = hints.find(h => h.code === typed);
  if (hit) {
    const { el } = hit;
    hide();
    if (el.matches("input:not([type=checkbox],[type=radio],[type=button],[type=submit]),textarea")) { el.focus(); (el as HTMLInputElement).select?.(); }
    else if (el instanceof HTMLSelectElement) { el.focus(); try { el.showPicker(); } catch { /* geste refusé : le champ a le focus */ } }
    else el.click();
    return;
  }
  const rest = hints.filter(h => h.code.startsWith(typed));
  if (!rest.length) { hide(); return; }
  for (const h of hints) h.tag.hidden = !rest.includes(h);
}

const back = (e: KeyboardEvent): void => {
  if (!e.defaultPrevented && move(e.key === "ArrowLeft" ? -1 : 1)) e.preventDefault();
};

if (typeof document !== "undefined") {
  const letters = !PLAIN.test(location.pathname);
  addEventListener("keydown", e => {
    if (e.key === "Alt" && !e.ctrlKey && !e.shiftKey && !e.metaKey) {
      if (letters && !e.repeat && !layer) { clearTimeout(timer); timer = setTimeout(show, WAIT); }
      return;
    }
    clearTimeout(timer);
    if (layer) {
      // Le reste d'un raccourci Alt déjà connu passe à l'outil.
      if (e.altKey && !e.ctrlKey && /^Key[A-Z]$/.test(e.code) && /^\p{L}$/u.test(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); press(plain(e.key)); return; }
      hide();
    }
    if (!e.altKey || e.ctrlKey || e.shiftKey || e.metaKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    const t = e.target as Element | null;
    if (t?.matches?.("input:not([type=checkbox],[type=radio]),textarea,select") && (t as HTMLInputElement).value) return;
    // Posée pendant la descente : l'écoute passe après celles de l'outil (déplacer un objet de 0,1 mm).
    removeEventListener("keydown", back);
    addEventListener("keydown", back, { once: true });
  }, true);
  addEventListener("keyup", e => {
    if (e.key !== "Alt") return;
    // Alt seul donnerait la main au menu de la fenêtre.
    if (layer) e.preventDefault();
    hide();
  }, true);
  for (const type of ["blur", "resize"]) addEventListener(type, hide);
  addEventListener("pointerdown", hide, true);

  receive();
  arrive();
  addEventListener("pagehide", depart);
  addEventListener("pageshow", e => { if (e.persisted) arrive(); });
}
