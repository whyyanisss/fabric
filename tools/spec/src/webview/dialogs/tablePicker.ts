import { TABLE_TEMPLATES } from "../../core/tables/tables.ts";
import { closePopover, popover } from "./pageSetup.ts";

/**
 * Choix d'un tableau (bouton « Tableau ▾ », touche G) : une grille 8 × 8 où l'on survole le nombre de lignes et de
 * colonnes (conception : « glisser = choisir lignes × colonnes »), et les modèles techniques. Le choix active l'outil
 * `table:<lignes>x<colonnes>` ou `table:<modèle>` ; un clic sur la page pose le tableau.
 */
export function openTablePicker(anchor: HTMLElement, choose: (tool: string, label: string) => void): void {
  const el = popover(anchor, "tables");
  const N = 8;
  el.innerHTML = `<h6>Tableau vide</h6><div class="tgrid">${"<i></i>".repeat(N * N)}</div><div class="tsize">lignes × colonnes</div>
    <h6>Modèles</h6>${TABLE_TEMPLATES.map(t => `<button class="tpl" data-tpl="${t.id}">${t.label}</button>`).join("")}`;
  const cells = [...el.querySelectorAll<HTMLElement>(".tgrid i")];
  const size = el.querySelector<HTMLElement>(".tsize")!;
  let cur: [number, number] = [3, 3];
  const show = (r: number, c: number) => {
    cur = [r, c];
    cells.forEach((x, i) => x.classList.toggle("on", Math.floor(i / N) < r && i % N < c));
    size.textContent = `${r} ligne${r > 1 ? "s" : ""} × ${c} colonne${c > 1 ? "s" : ""} (dont 1 d'en-tête)`;
  };
  show(3, 3);
  cells.forEach((x, i) => {
    x.addEventListener("pointerenter", () => show(Math.floor(i / N) + 1, (i % N) + 1));
    x.addEventListener("click", () => { closePopover(); choose(`table:${cur[0]}x${cur[1]}`, `Tableau ${cur[0]} × ${cur[1]}`); });
  });
  el.querySelectorAll<HTMLButtonElement>("[data-tpl]").forEach(b => b.addEventListener("click", () => {
    closePopover();
    choose(`table:${b.dataset.tpl}`, b.textContent ?? "Tableau");
  }));
}
