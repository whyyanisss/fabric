/**
 * Apparence commune à toutes les pages de Fabric : thème clair ou sombre (celui du système tant qu'on n'a pas choisi),
 * bouton pour en changer, et bassin de carpes derrière l'interface (sdk/pond.ts). Chargé en tête de chaque page par
 * scripts/build.mjs, avant les feuilles de style, pour éviter un éclair de la mauvaise couleur.
 */

import { pond } from "./pond.ts";

type Theme = "light" | "dark";

const KEY = "fabric.theme";
const root = document.documentElement;
const system = matchMedia("(prefers-color-scheme: dark)");
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const isHub = !location.pathname.includes("/tools/");

const saved = (): Theme | null => {
  try { const t = localStorage.getItem(KEY); return t === "light" || t === "dark" ? t : null; }
  catch { return null; }
};
const current = (): Theme => saved() ?? (system.matches ? "dark" : "light");

let button: HTMLButtonElement | null = null;
let redraw = () => {};

function apply(): void {
  const theme = current();
  root.dataset.theme = theme;
  // Icône de la fenêtre et de la barre des tâches : claire ou sombre, comme la page.
  const icon = document.querySelector<HTMLLinkElement>("link[rel=icon][data-dark]");
  if (icon) {
    icon.dataset.light ??= icon.getAttribute("href")!;
    icon.setAttribute("href", icon.dataset[theme]!);
  }
  // SPEC choisit ses couleurs d'après la classe que VS Code mettrait sur <body>.
  const body = document.body;
  if (body?.classList.contains("vscode-dark") || body?.classList.contains("vscode-light")) {
    body.classList.toggle("vscode-dark", theme === "dark");
    body.classList.toggle("vscode-light", theme === "light");
  }
  if (button) {
    const next = theme === "dark" ? "Thème clair" : "Thème sombre";
    button.textContent = theme === "dark" ? "☀" : "☾";
    button.title = next;
    button.setAttribute("aria-label", next);
  }
  redraw();
}

/** Change de thème : le nouveau s'étend en rond depuis le bouton. */
function flip(from: HTMLElement): void {
  if (still || !document.startViewTransition) { apply(); return; }
  const r = from.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  root.classList.add("flip");
  const change = document.startViewTransition(apply);
  change.ready.then(() => root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${reach}px at ${x}px ${y}px)`] },
    { duration: 420, easing: "cubic-bezier(.4,0,.2,1)", pseudoElement: "::view-transition-new(root)" })).catch(() => { /* fenêtre masquée : le thème est déjà changé */ });
  void change.finished.finally(() => root.classList.remove("flip"));
}

// Arrivée des blocs (motion.css) : une fois par page, sans rejouer quand un panneau se rouvre.
root.classList.add("enter");
addEventListener("load", () => setTimeout(() => root.classList.remove("enter"), 1200));

apply();
system.addEventListener("change", apply);
addEventListener("storage", e => { if (e.key === KEY) apply(); });
addEventListener("DOMContentLoaded", () => {
  const canvas = document.createElement("canvas");
  canvas.id = "pond";
  canvas.setAttribute("aria-hidden", "true");
  button = document.createElement("button");
  button.id = "theme";
  button.type = "button";
  button.onclick = () => {
    try { localStorage.setItem(KEY, current() === "dark" ? "light" : "dark"); } catch { /* stockage refusé : rien à retenir */ }
    flip(button!);
  };
  document.body.prepend(canvas);
  document.body.append(button);
  apply();
  redraw = pond(canvas, { dark: () => root.dataset.theme === "dark", busy: () => root.classList.contains("busy"), hub: isHub, still });
});
