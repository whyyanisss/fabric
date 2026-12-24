import { rerouted } from "./wires.ts";
import type { Id, SpecDocument, SpecObject } from "../../core/model/types.ts";
import { sync, workspace } from "../app/context.ts";

/**
 * Mouvements de la page qui disent ce qui vient de se passer : un ajout sort du curseur, les blocs qu'on range glissent
 * et leurs fils les suivent. Le document est déjà le bon : seul l'affichage le rattrape, et tout nouveau changement coupe court.
 */
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const TIME = 240, MANY = 120;

/** Fait `change`, puis fait sortir du point (x, y), en mm, les objets qu'il a créés. */
export function bloom(at: { x: number; y: number }, change: () => void): void {
  const before = new Set(Object.keys(sync.doc?.objects ?? {}));
  change();
  if (still()) return;
  const fresh = Object.keys(sync.doc?.objects ?? {}).filter(id => !before.has(id));
  if (!fresh.length || fresh.length > MANY) return;
  requestAnimationFrame(() => {
    for (const id of fresh) {
      const g = document.querySelector<SVGGElement>(`svg.page g.obj[data-id="${CSS.escape(id)}"]`);
      if (!g) continue;
      g.style.transformOrigin = `${at.x}px ${at.y}px`;
      const a = g.animate([{ scale: ".55", opacity: 0 }, { scale: "1", opacity: 1 }], { duration: 200, easing: "cubic-bezier(.2,.9,.25,1)" });
      a.onfinish = a.oncancel = () => g.style.removeProperty("transform-origin");
    }
  });
}

/** Fait `change`, puis mène les objets de leur ancienne place à la nouvelle ; leurs fils sont recalculés en route. */
export function flow(change: () => void): void {
  const old = sync.doc?.objects ?? {}, from = new Map(Object.values(old).map(o => [o.id, { x: o.x, y: o.y, page: o.page }]));
  change();
  const doc: SpecDocument | null = sync.doc;
  if (!doc || still()) return;
  const moved = Object.values(doc.objects).filter(o => { const f = from.get(o.id); return o.type !== "connector" && f?.page === o.page && (f.x !== o.x || f.y !== o.y); });
  if (!moved.length || moved.length > MANY) return;
  const ids = new Set(moved.map(o => o.id)), linked = (end: unknown) => ids.has((end as { obj?: Id } | undefined)?.obj ?? "");
  const wires = Object.values(doc.objects).filter(o => o.type === "connector" && (linked(o.props.from) || linked(o.props.to)));
  const start = performance.now();
  const frame = (now: number) => {
    // Le document a changé entre-temps : l'affichage est déjà celui du nouveau.
    if (sync.doc !== doc) return;
    const t = Math.min(1, (now - start) / TIME), k = 1 - (1 - t) ** 3;
    if (t === 1) { for (const o of [...moved, ...wires]) workspace.preview(o); return; }
    const at = new Map<Id, SpecObject>(moved.map(o => { const f = from.get(o.id)!; return [o.id, { ...o, x: f.x + (o.x - f.x) * k, y: f.y + (o.y - f.y) * k }]; }));
    for (const o of at.values()) workspace.preview(o);
    for (const w of wires) workspace.preview(rerouted(doc, w, at));
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
