import { $ } from "../app/context.ts";

/**
 * Volet posé en haut à droite de la zone de travail (recherche, vérification) : un seul à la fois, jamais sur le panneau
 * des propriétés, et la page reste utilisable à côté.
 */

let open: { kind: string; el: HTMLElement; closed?: (() => void) | undefined } | null = null;

export const dock = (kind: string): HTMLElement | null => (open?.kind === kind ? open.el : null);

export function openDock(kind: string, label: string, html: string, closed?: () => void): HTMLElement {
  closeDock();
  const el = document.createElement("section");
  el.className = `dock dock-${kind}`;
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", label);
  el.innerHTML = html;
  el.addEventListener("keydown", e => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeDock(); $("#ws").focus({ preventScroll: true }); }
  });
  el.addEventListener("click", e => { if ((e.target as Element).closest("[data-close]")) closeDock(); });
  $("#app").append(el);
  open = { kind, el, closed };
  return el;
}

export function closeDock(): boolean {
  if (!open) return false;
  const o = open;
  open = null;
  o.el.remove();
  o.closed?.();
  return true;
}

export const escapeHtml = (t: string) => t.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
