import { blockProps, type Port, type Side } from "../../core/blocks/blocks.ts";
import { movePort, orderedPorts } from "../../core/blocks/portOrder.ts";
import type { SpecObject } from "../../core/model/types.ts";
import { icon } from "../app/icons.ts";

/**
 * Liste des ports d'un bloc (panneau Propriétés) : une ligne par port, dans l'ordre du dessin. La poignée se glisse
 * pour changer l'ordre sur son côté ; au clavier, ↑ et ↓ sur la poignée. Le côté se choisit dans sa colonne. Horloge et suppression apparaissent au survol.
 */

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
const SIDE_LABEL: [Side, string, string][] = [["left", "G", "Gauche"], ["right", "D", "Droite"], ["top", "H", "Haut"], ["bottom", "B", "Bas"]];
const DIRS: Port["dir"][] = ["in", "out", "inout"];

export function portSection(ports: Port[], dis: string): string {
  let s = `<section><h5>Ports <span>${ports.length}</span></h5><div class="pp-ports">
    <div class="pp-port head"><span>Nom</span><span>Côté</span><span>Sens</span><span title="Largeur du bus (bits)">Bits</span></div>`;
  let side: Side | null = null;
  for (const pt of orderedPorts(ports)) {
    const name = esc(pt.name);
    s += `<div class="pp-port${side && side !== pt.side ? " newside" : ""}" data-i="${ports.indexOf(pt)}" data-port="${esc(pt.id)}">
      <button class="pp-grip" title="Glisser pour changer l'ordre sur ce côté (clavier : ↑ ↓)" aria-label="Déplacer le port ${name}"${dis}>${icon("grip", 12)}</button>
      <span class="pp-pname${pt.clock ? " clk" : ""}"><input data-pf="name" value="${name}" title="${name}" aria-label="Nom du port" spellcheck="false"${dis}><button data-pa="clock" class="${pt.clock ? "on" : ""}" title="Entrée d'horloge (triangle)" aria-label="Entrée d'horloge" aria-pressed="${!!pt.clock}"${dis}>▷</button></span>
      <select data-pf="side" aria-label="Côté" title="${SIDE_LABEL.find(([v]) => v === pt.side)?.[2] ?? ""}"${dis}>${SIDE_LABEL.map(([v, l, t]) => `<option value="${v}" title="${t}"${v === pt.side ? " selected" : ""}>${l}</option>`).join("")}</select>
      <select data-pf="dir" aria-label="Sens"${dis}>${DIRS.map(v => `<option${v === pt.dir ? " selected" : ""}>${v}</option>`).join("")}</select>
      <input data-pf="width" type="number" min="1" max="4096" step="1" value="${pt.width}" aria-label="Largeur en bits"${dis}>
      <button data-pa="del" class="pp-pdel" title="Supprimer le port" aria-label="Supprimer le port ${name}"${dis}>✕</button>
    </div>`;
    side = pt.side;
  }
  return s + `</div><div class="pp-row"><button data-pa="add"${dis}>+ Ajouter un port</button>`
    + `<button data-p="fitblock"${dis} title="Taille confortable : place des ports, de leurs noms et du titre. À la souris, le bloc peut être réduit jusqu'à la place de ses seuls ports.">Ajuster au contenu</button></div></section>`;
}

interface Ctx { selection(): SpecObject[]; editable(): boolean; setBlock(patch: Record<string, unknown>): void }

export function installPortList(root: HTMLElement, ctx: Ctx): void {
  const rows = () => [...root.querySelectorAll<HTMLElement>(".pp-port[data-port]")];
  /** Lignes des ports du même côté que `row` : le port ne se déplace que parmi elles. */
  const sameSide = (row: HTMLElement) => {
    const side = (r: HTMLElement) => r.querySelector<HTMLSelectElement>('[data-pf="side"]')!.value;
    return rows().filter(r => side(r) === side(row));
  };
  const rowOf = (id: string) => rows().find(r => r.dataset.port === id);
  const ports = () => { const o = ctx.selection(); return ctx.editable() && o.length === 1 && o[0]!.type === "block" ? blockProps(o[0]!).ports : null; };
  const move = (id: string, to: number) => {
    const list = ports(), next = list && movePort(list, id, to);
    if (next) ctx.setBlock({ ports: next });
  };

  root.addEventListener("keydown", e => {
    const row = (e.target as HTMLElement).closest<HTMLElement>(".pp-grip")?.closest<HTMLElement>("[data-port]"), list = ports();
    if (!row || !list || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    e.stopPropagation(); // sinon la flèche déplace le bloc
    const id = row.dataset.port!, i = sameSide(row).indexOf(row);
    move(id, e.key === "ArrowUp" ? i - 1 : i + 1);
  });

  root.addEventListener("pointerdown", e => {
    const grip = (e.target as HTMLElement).closest<HTMLButtonElement>(".pp-grip");
    if (!grip || grip.disabled || e.button !== 0) return;
    e.preventDefault();
    const id = grip.closest<HTMLElement>("[data-port]")!.dataset.port!, object = ctx.selection()[0]?.id, y0 = e.clientY;
    // Champ en cours : validé avant le geste (`preventDefault` lui laisserait le curseur).
    if (document.activeElement instanceof HTMLElement && root.contains(document.activeElement)) document.activeElement.blur();
    const line = document.createElement("div");
    line.className = "pp-drop";
    let to = -1, moved = false;

    const step = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId || (!moved && Math.abs(ev.clientY - y0) < 4)) return;
      const row = rowOf(id);
      if (!row) return;
      moved = true;
      row.classList.add("dragging");
      document.body.classList.add("port-drag");
      const view = root.getBoundingClientRect();
      if (ev.clientY > view.bottom - 24) root.scrollTop += 12; else if (ev.clientY < view.top + 24) root.scrollTop -= 12;
      const all = sameSide(row), others = all.filter(r => r !== row);
      to = others.filter(r => { const b = r.getBoundingClientRect(); return ev.clientY > b.top + b.height / 2; }).length;
      if (to === all.indexOf(row)) { line.remove(); return; }
      const box = row.parentElement!, after = others[to - 1], ref = after ?? others[0]!; // `to` diffère : il y a au moins un autre port
      box.append(line);
      line.style.top = `${after ? ref.offsetTop + ref.offsetHeight : ref.offsetTop - 3}px`;
    };
    const end = (drop: boolean) => {
      removeEventListener("pointermove", step);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", cancel);
      removeEventListener("keydown", key, true);
      line.remove();
      rowOf(id)?.classList.remove("dragging");
      document.body.classList.remove("port-drag");
      if (drop && moved && to >= 0 && ctx.selection()[0]?.id === object) move(id, to);
      else if (!moved) rowOf(id)?.querySelector<HTMLElement>(".pp-grip")?.focus();
    };
    const up = (ev: PointerEvent) => { if (ev.pointerId === e.pointerId) end(true); };
    const cancel = (ev: PointerEvent) => { if (ev.pointerId === e.pointerId) end(false); };
    const key = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); end(false); } };
    addEventListener("pointermove", step);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", cancel);
    addEventListener("keydown", key, true);
  });
}
