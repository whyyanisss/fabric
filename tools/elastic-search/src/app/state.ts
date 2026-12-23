/** État partagé de la fenêtre, petits outils DOM et écriture du fichier. */

import { type DocumentSession } from "../../../../sdk/index.ts";
import { writeFile, type JobFile } from "../core/file.ts";
import { today, type Offer, type Status } from "../core/offers.ts";
import { Index, type Sort } from "../core/search.ts";
import { matchOffer, mySkills, type Level, type Match, type Track } from "../core/sesi.ts";

export const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}

export function button(label: string, run: () => void, attrs: Record<string, string> = {}): HTMLButtonElement {
  const b = el("button", attrs, label);
  b.onclick = run;
  return b;
}

/** Jauge du lanceur : ■ pleins, puis ■ éteints. */
export function meter(part: number, size = 5): HTMLElement {
  const n = part > 0 ? Math.max(1, Math.min(size, Math.round(part * size))) : 0;
  return el("span", { class: "meter" }, "■".repeat(n), el("i", {}, "■".repeat(size - n)));
}

/** « 1 offre », « 3 offres ». */
export const count = (n: number, word: string): string => `${n} ${word}${n > 1 ? "s" : ""}`;

/** Choix exclusif, en une rangée de boutons. */
export function seg(all: [value: string, label: string][], value: string, set: (v: string) => void, label: string): HTMLElement {
  const box = el("span", { class: "seg", role: "group", "aria-label": label });
  box.append(...all.map(([v, name]) => {
    const b = button(name, () => { for (const x of box.children) x.setAttribute("aria-pressed", String(x === b)); set(v); }, { "data-value": v, "aria-pressed": String(v === value) });
    return b;
  }));
  return box;
}

/** Menu sous un bouton. Échap, un clic ailleurs ou un choix le ferment ; un second clic sur le bouton aussi. */
export type MenuItem = { label: string; key?: string; run: () => void; danger?: boolean } | null;
let closeMenu: (() => void) | null = null;
export function menu(anchor: HTMLElement, items: MenuItem[]): void {
  const again = anchor.getAttribute("aria-expanded") === "true";
  closeMenu?.();
  if (again) return;
  const box = el("div", { class: "ctxmenu", role: "menu" }, ...items.map(i => {
    if (!i) return el("hr");
    const b = button(i.label, () => { closeMenu?.(); i.run(); }, { role: "menuitem", ...i.danger ? { class: "danger" } : {} });
    if (i.key) b.append(el("kbd", {}, i.key));
    return b;
  }));
  const outside = (e: Event) => { if (!box.contains(e.target as Node) && !anchor.contains(e.target as Node)) closeMenu?.(); };
  const keys = (e: KeyboardEvent) => {
    const all = [...box.querySelectorAll("button")], at = all.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") { closeMenu?.(); anchor.focus(); }
    else if (e.key === "ArrowDown") all[(at + 1) % all.length]!.focus();
    else if (e.key === "ArrowUp") all[(at - 1 + all.length) % all.length]!.focus();
    else if (e.key === "Tab") { closeMenu?.(); return; }
    else if (e.key === "Enter" || e.key === " ") { e.stopPropagation(); return; }
    e.preventDefault();
    e.stopPropagation();
  };
  closeMenu = () => {
    closeMenu = null;
    box.remove();
    anchor.setAttribute("aria-expanded", "false");
    removeEventListener("pointerdown", outside, true);
    removeEventListener("keydown", keys, true);
  };
  anchor.setAttribute("aria-expanded", "true");
  document.body.append(box);
  const at = anchor.getBoundingClientRect();
  box.style.top = `${Math.min(at.bottom + 4, innerHeight - box.offsetHeight - 8)}px`;
  box.style.left = `${Math.max(8, Math.min(at.left, innerWidth - box.offsetWidth - 8))}px`;
  addEventListener("pointerdown", outside, true);
  addEventListener("keydown", keys, true);
  box.querySelector("button")?.focus();
}

/** Bouton encore enfoncé : refaire la fiche maintenant lui ferait perdre son clic. On attend qu'il soit relâché. */
let pressed = false;
addEventListener("pointerdown", () => { pressed = true; }, true);
for (const e of ["pointerup", "pointercancel"]) addEventListener(e, () => { pressed = false; }, true);
export function afterPointer(run: () => void): void {
  setTimeout(() => { if (pressed) addEventListener("pointerup", () => setTimeout(run), { once: true }); else run(); });
}

export type View = "offres" | "candidatures" | "entreprises";

/** Tout ce que les vues lisent et changent. Un seul objet : les modules ES ne réassignent pas les variables des autres. */
export const st = {
  doc: null as unknown as DocumentSession,
  data: null as unknown as JobFile,
  index: new Index([]),
  matches: new Map<string, Match>(),
  /** Offres de la liste, dans l'ordre affiché. */
  shown: [] as Offer[],
  /** Nombre de cartes construites : la suite vient par « Afficher plus » ou en défilant. */
  limit: 150,
  selected: null as string | null,
  /** Niveau d'expérience montré (offres pas encore suivies). */
  level: "2" as Level,
  /** Doublons regroupés sous chaque carte : id de l'offre montrée → les autres (autres villes). */
  twins: new Map<string, Offer[]>(),
  view: "offres" as View,
  /** Ligne choisie dans la vue Entreprises. */
  company: "",
  /** Offre dont le formulaire de correction est ouvert. */
  editing: null as string | null,
  /** Profil des entreprises montrées ; "" : tous. */
  track: "" as Track | "",
  sort: "adequation" as Sort,
  refreshing: false,
  chosen: new Map<string, Set<string>>(),
  /** Filtres dépliés : les plus utiles au départ, plus tout filtre déjà choisi. */
  opened: new Set(["contract"])
};

/** Fonctions de main.ts appelées par les vues (pas d'import circulaire). */
export const app = {
  render: () => {},
  renderList: () => {},
  renderDetail: () => {},
  select: (_id: string) => {},
  search: (_q: string) => {}
};

export const query = () => $<HTMLInputElement>("#q").value;
export const current = () => st.data.offers.find(o => o.id === st.selected) ?? null;
export const match = (o: Offer) => st.matches.get(o.id)!;
export const isNew = (o: Offer) => o.addedAt === today() && o.status === "a-voir";

/** Index et notes, remis à jour dès qu'une offre ou le profil change (seul ce qui a changé est recalculé). */
export function analyse(): void {
  const mine = mySkills(st.data.profile);
  st.matches = new Map(st.data.offers.map(o => [o.id, matchOffer(o, st.data.profile, mine)]));
  st.index.update(st.data.offers);
}

let typing: ReturnType<typeof setTimeout> | undefined;

/** Texte du document à jour, sans écrire le fichier : appelé aussi par le SDK juste avant d'enregistrer ou de fermer. */
export function flush(): void {
  clearTimeout(typing);
  typing = undefined;
  st.doc.setText(writeFile(st.data));
}

/** Une modification est écrite tout de suite : un suivi de candidatures ne doit pas se perdre. */
export function commit(): void {
  flush();
  void st.doc.save();
  analyse();
}

/** Frappe en attente d'écriture : écrite tout de suite (fenêtre qui se ferme). */
export function commitPending(): void {
  if (typing !== undefined) commit();
}

/** Pendant la frappe : écrit après une pause, sans reconstruire l'affichage. */
export function commitSoon(): void {
  clearTimeout(typing);
  typing = setTimeout(() => { typing = undefined; commit(); app.renderList(); }, 700);
}

export function setStatus(o: Offer, status: Status): void {
  if (status !== o.status) o.history = [...o.history ?? [], { on: today(), status }];
  o.status = status;
  // Passé directement à « Entretien » ou « Acceptée » : la candidature a bien été envoyée.
  if ((status === "postule" || status === "entretien" || status === "accepte") && !o.appliedOn) o.appliedOn = today();
  // Candidature envoyée sans CV noté : le dernier CV envoyé pour une offre du même axe.
  if (status === "postule" && !o.cv) o.cv = lastCvFor(o);
  commit();
  app.render();
}

/* ---------- Candidatures : étapes ---------- */

/** Étapes d'une candidature, dans l'ordre d'affichage : ce qui demande une action d'abord. */
export const STAGES: Status[] = ["entretien", "interesse", "postule", "accepte", "refuse"];
export const isApplication = (o: Offer) => STAGES.includes(o.status);

/** Dernier CV envoyé pour une offre du même axe (circuits, embarqué…), ou aucun. */
export function lastCvFor(o: Offer): string | undefined {
  const axis = st.matches.get(o.id)?.axis;
  return st.data.offers.filter(x => x !== o && x.cv && st.matches.get(x.id)?.axis === axis)
    .sort((a, b) => b.appliedOn.localeCompare(a.appliedOn))[0]?.cv;
}

/** Nom affiché d'un CV : son étiquette, sinon le nom du fichier. */
export const cvName = (file: string, base: (f: string) => string): string => st.data.cvLabels[file] || base(file);

/* ---------- Fenêtres de l'outil ---------- */

/**
 * Fenêtre modale : Échap ou un clic à côté la ferment, Tab reste dedans, le focus revient où il était.
 * Rend la fonction de fermeture.
 */
export function sheet(box: HTMLElement, opts: { label: string; onEnter?: (e: KeyboardEvent) => void; focus?: HTMLElement; onClose?: () => void } = { label: "" }): () => void {
  const back = el("div", { class: "sheet-back" });
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  if (opts.label) box.setAttribute("aria-label", opts.label);
  back.append(box);
  const before = document.activeElement as HTMLElement | null;
  const close = () => { if (!back.isConnected) return; back.remove(); before?.focus?.(); opts.onClose?.(); };
  back.onmousedown = e => { if (e.target === back) close(); };
  back.onkeydown = e => {
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "Tab") {
      const items = [...box.querySelectorAll<HTMLElement>("button, input, select, textarea, a[href], summary")].filter(x => !x.hasAttribute("disabled") && x.offsetParent !== null);
      const first = items[0], last = items.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    } else if (e.key === "Enter") opts.onEnter?.(e);
    // Les raccourcis de la liste (i, p, x…) ne passent pas sous la fenêtre.
    e.stopPropagation();
  };
  document.body.append(back);
  (opts.focus ?? box.querySelector<HTMLElement>("input, textarea, select, button"))?.focus();
  return close;
}
