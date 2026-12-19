import { $, workspace } from "../app/context.ts";

/** Barres latérales réglables : on tire leur bord ; double-clic : largeur d'origine. Choix gardé d'une fois à l'autre. */
const SIDES = [
  { id: "lw", label: "Largeur du panneau des pages", min: 150, max: 460, base: 196, width: (x: number) => x },
  { id: "rw", label: "Largeur du panneau des propriétés", min: 200, max: 560, base: 232, width: (x: number) => window.innerWidth - x }
];

export function installPanelResize(): void {
  for (const s of SIDES) {
    const key = `spec.${s.id}`, root = document.documentElement.style;
    const set = (w: number | null) => {
      if (w === null) root.removeProperty(`--${s.id}-user`);
      else root.setProperty(`--${s.id}-user`, `${Math.round(Math.max(s.min, Math.min(s.max, w)))}px`);
      try { if (w === null) localStorage.removeItem(key); else localStorage.setItem(key, String(w)); } catch { /* stockage indisponible */ }
      workspace.refresh();
    };
    const handle = document.createElement("div");
    handle.className = "rsz";
    handle.id = `rsz-${s.id}`;
    handle.title = `${s.label} (double-clic : d'origine)`;
    handle.setAttribute("role", "separator");
    handle.addEventListener("pointerdown", e => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      handle.classList.add("on");
    });
    handle.addEventListener("pointermove", e => { if (handle.classList.contains("on")) set(Math.max(s.min, Math.min(s.max, s.width(e.clientX)))); });
    for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) handle.addEventListener(end, () => handle.classList.remove("on"));
    handle.addEventListener("dblclick", () => set(null));
    $("#app").append(handle);
    let saved = 0;
    try { saved = Number(localStorage.getItem(key)); } catch { /* stockage indisponible */ }
    if (saved > 0) set(saved);
  }
}
