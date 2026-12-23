import { currentPage, sel, sync } from "../app/context.ts";
import { paged, rendered } from "../app/hooks.ts";

/** Page vide : trois gestes pour commencer, écrits en clair sur la page. Disparaît au premier objet ; jamais exporté. */

const hint = document.createElement("div");
hint.className = "empty-hint";
hint.innerHTML = `<span><kbd>T</kbd> écrire</span><span><kbd>B</kbd> poser un bloc</span><span><kbd>A</kbd> tout le reste</span>`;

function update(): void {
  const p = currentPage(), wrap = p && document.querySelector(`.pagewrap[data-page="${p.id}"]`);
  if (!p || !wrap || !sync.editable || p.kind === "master" || p.order.length || sel.tool !== "select") { hint.remove(); return; }
  if (hint.parentElement !== wrap) wrap.append(hint);
}

export function install(): void {
  rendered.add(update);
  paged.add(update);
  const set = sel.setTool.bind(sel);
  sel.setTool = t => { set(t); update(); };
}
