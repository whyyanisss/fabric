/** Petits outils d'affichage de Tracfin : éléments, montants, dates et graphiques en carreaux. */

import { ui } from "../../../../sdk/index.ts";

export const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
export type Child = Node | string;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}

export function button(label: string, run: () => unknown, attrs: Record<string, string> = {}): HTMLButtonElement {
  const b = el("button", { type: "button", ...attrs }, label);
  // Un bouton ne peut pas être relancé tant que son action (réseau) n'est pas finie.
  b.onclick = async () => {
    const focused = document.activeElement === b;
    b.disabled = true;
    try { await run(); }
    catch (e) { ui.toast(e instanceof Error ? e.message : String(e), { kind: "error" }); }
    finally { b.disabled = false; if (focused && document.activeElement === document.body) b.focus(); }
  };
  return b;
}

export function options(all: [value: string, label: string][], value: string, set: (v: string) => void, label: string): HTMLSelectElement {
  const s = el("select", { "aria-label": label }, ...all.map(([v, l]) => el("option", { value: v }, l)));
  s.value = value;
  s.onchange = () => set(s.value);
  return s;
}

const MINUS = "\u2212";
const money = (v: number, digits: number) => v.toLocaleString("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: digits, maximumFractionDigits: digits }).replace("-", MINUS);
/** Au centime : une opération. */
export const euro = (v: number) => money(v, 2);
/** À l'euro : une synthèse. */
export const round = (v: number) => money(Math.round(v) || 0, 0);
export const signed = (v: number) => (Math.round(v) > 0 ? "+" : "") + round(v);
export const hours = (minutes: number) => { const m = Math.round(minutes); return `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, "0")}` : ""}`; };
export const clock = (minutes: number) => `${Math.floor(minutes / 60)}:${String(Math.round(minutes) % 60).padStart(2, "0")}`;
export const count = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
/** « A00:00 » en temps universel : le jour écrit est le jour montré, quel que soit le fuseau. */
const show = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleDateString("fr-FR", { ...o, timeZone: "UTC" });
export const day = (iso: string) => show(iso, { day: "numeric", month: "short", year: "numeric" });
export const shortDay = (iso: string) => show(iso, { weekday: "short", day: "numeric" });
export const dayMonth = (iso: string) => show(iso, { day: "numeric", month: "short" });
export const monthName = (ym: string) => show(`${ym}-15`, { month: "long" });
export const monthShort = (ym: string) => show(`${ym}-15`, { month: "short" });
export const monthYear = (ym: string) => show(`${ym}-15`, { month: "long", year: "numeric" });

/** Jauge du lanceur : ■ pleins, puis ■ éteints. */
export function meter(part: number, size = 12): HTMLElement {
  const n = part > 0 ? Math.max(1, Math.min(size, Math.round(part * size))) : 0;
  return el("span", { class: "meter" }, "■".repeat(n), el("i", {}, "■".repeat(size - n)));
}

export interface Column {
  /** Hauteur pleine. Absente : à venir. */
  value?: number;
  /** Repère : l'habitude, ou le chemin à suivre. Ce qui le dépasse est en ambre si `over`. */
  mark?: number;
  /** Lu au survol. */
  text: string;
  /** Sous la colonne. */
  tick?: string;
  run?: () => void;
  on?: boolean;
}

/** Graphique en carreaux, au pas de la grille du fond (13 px). La ligne du dessus dit la colonne survolée, sinon `caption`. */
export function cells(columns: Column[], o: { rows?: number; caption: string; over?: boolean; tint?: string; wide?: number }): HTMLElement {
  const rows = o.rows ?? 8, wide = o.wide ?? 1;
  const top = Math.max(1, ...columns.flatMap(c => [c.value ?? 0, c.mark ?? 0]));
  const height = (v: number | undefined) => v && v > 0 ? Math.max(1, Math.round(v / top * rows)) : 0;
  const caption = el("p", { class: "caption" }, o.caption);
  const box = el("div", { class: "cells" }, ...columns.map(c => {
    const full = height(c.value), mark = height(c.mark);
    const col = el(c.run ? "button" : "div", { class: `col${c.on ? " on" : ""}`, "aria-label": c.text, ...c.run ? { type: "button", tabindex: "-1" } : { role: "img" } });
    for (let r = rows; r > 0; r--) {
      const cls = [r <= full ? "f" : "", o.over && mark && r <= full && r > mark ? "o" : "", r === mark ? "m" : ""].filter(Boolean).join(" ");
      for (let w = 0; w < wide; w++) col.append(el("i", cls ? { class: cls } : {}));
    }
    col.append(el("small", {}, c.tick ?? ""));
    col.style.setProperty("--wide", String(wide));
    if (c.run) col.onclick = c.run;
    col.onpointerenter = () => { caption.textContent = c.text; };
    return col;
  }));
  box.onpointerleave = () => { caption.textContent = o.caption; };
  return el("figure", { class: `chart ${o.tint ?? ""}` }, caption, box);
}
