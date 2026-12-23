import { contentPages } from "../../core/docs/docfields.ts";
import { currentPage, fonts, objects, sync, workspace } from "../app/context.ts";
import { commitPending } from "./pending.ts";

/**
 * Présentation plein écran (F5), depuis la page courante : une page à la fois, ajustée à l'écran. Flèches, espace, clic
 * ou molette pour avancer ; Échap pour revenir, à la page où l'on s'est arrêté.
 */

/** VS Code garde F5 et le plein écran pour lui. */
export const IN_VSCODE = location.protocol === "vscode-webview:";
let view: HTMLElement | null = null;
let at = 0, wheel = 0, idle: ReturnType<typeof setTimeout> | undefined, full = false;

const pages = () => (sync.doc ? contentPages(sync.doc) : []);

export function present(): void {
  if (view || !sync.doc || !fonts) return;
  commitPending();
  at = Math.max(0, pages().findIndex(p => p.id === currentPage()?.id));
  view = document.createElement("div");
  view.id = "present";
  view.tabIndex = -1;
  view.setAttribute("role", "dialog");
  view.setAttribute("aria-label", "Présentation");
  view.innerHTML = `<div class="pr-page"></div><span class="pr-n" aria-live="polite"></span>`;
  view.addEventListener("click", e => move(e.clientX < innerWidth * 0.25 ? -1 : 1));
  view.addEventListener("contextmenu", e => { e.preventDefault(); move(-1); });
  view.addEventListener("wheel", e => { e.preventDefault(); if (e.timeStamp - wheel > 250) { wheel = e.timeStamp; move(e.deltaY > 0 ? 1 : -1); } }, { passive: false });
  view.addEventListener("pointermove", wake);
  document.body.append(view);
  view.focus();
  draw();
  // Refusé (fenêtre sans plein écran) : la présentation remplit la fenêtre.
  view.requestFullscreen?.().then(() => { full = true; }, () => {});
}

export function endPresent(): boolean {
  if (!view) return false;
  const p = pages()[at];
  view.remove();
  view = null;
  clearTimeout(idle);
  if (document.fullscreenElement) void document.exitFullscreen();
  full = false;
  if (p) workspace.scrollToPage(p.id, false);
  return true;
}

function move(d: number): void {
  const n = Math.max(0, Math.min(pages().length - 1, at + d));
  if (n !== at) { at = n; draw(); }
  wake();
}

function wake(): void {
  view?.classList.remove("idle");
  clearTimeout(idle);
  idle = setTimeout(() => view?.classList.add("idle"), 1800);
}

function draw(): void {
  const doc = sync.doc, p = pages()[at];
  if (!view || !doc || !p || !fonts) return;
  view.querySelector(".pr-page")!.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${p.size.w} ${p.size.h}" role="img" aria-label="Page ${at + 1}"><rect width="${p.size.w}" height="${p.size.h}" fill="#fff"/>${objects.pageSvg(doc, p, fonts)}</svg>`;
  view.querySelector(".pr-n")!.textContent = `${at + 1} / ${pages().length}`;
  wake();
}

export function install(): void {
  if (IN_VSCODE) document.getElementById("presentbtn")!.hidden = true;
  addEventListener("keydown", e => {
    if (!view) {
      if (e.key === "F5" && !e.ctrlKey && !e.metaKey && !e.altKey && !IN_VSCODE) { e.preventDefault(); present(); }
      return;
    }
    e.stopImmediatePropagation();
    const k = e.key;
    if (k === "Escape" || k === "F5") { e.preventDefault(); endPresent(); }
    else if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(k)) { e.preventDefault(); move(1); }
    else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(k)) { e.preventDefault(); move(-1); }
    else if (k === "Home") { e.preventDefault(); move(-Infinity); }
    else if (k === "End") { e.preventDefault(); move(Infinity); }
  }, true);
  // Échap en plein écran est pris par le navigateur : quitter le plein écran quitte la présentation.
  document.addEventListener("fullscreenchange", () => { if (full && !document.fullscreenElement) endPresent(); });
}
