import { blockProps } from "../../core/blocks/blocks.ts";
import { createBlock } from "../../core/blocks/catalog.ts";
import { canGrow, grow, link, type Dir } from "../../core/connectors/grow.ts";
import { createState, fitState, stateProps } from "../../core/fsm/fsm.ts";
import { blockPhrase, makeBlock } from "../../core/library/phrase.ts";
import { newId } from "../../core/model/ids.ts";
import type { SpecDocument, SpecObject } from "../../core/model/types.ts";
import { plainDoc } from "../../core/text/richtext.ts";
import { bloom } from "../canvas/motion.ts";
import { edit, flash, fonts, sel, sync, workspace } from "../app/context.ts";
import { withDefaults } from "./defaults.ts";
import { closeInline, openInline } from "./inline.ts";

/**
 * Schéma au clavier : un objet est choisi, Ctrl+→ ouvre la place du suivant ; on tape son nom, Entrée. Ctrl+→ dans le
 * nom valide et enchaîne. Un nom déjà pris sur la page relie à l'objet qui le porte. Rien n'existe avant d'être nommé :
 * une seule étape d'annulation, et Échap ne laisse rien.
 */

let naming = false;

/** Objet d'où partir : celui qui est choisi, ou le dernier du groupe choisi. */
function source(): SpecObject | null {
  const doc = sync.doc, objs = sel.selectedObjects();
  if (!doc || !sync.editable || sel.cell || sel.tcell || sel.bsel) return null;
  if (objs.length === 1) return canGrow(objs[0]) ? objs[0]! : null;
  const g = objs[0]?.group;
  return g && objs.every(o => o.group === g) ? objs.filter(o => canGrow(o)).at(-1) ?? null : null;
}

/** Objet du même genre que `from`, nommé par la saisie (vide : nom suivant). `label` : condition de la transition. */
function next(doc: SpecDocument, from: SpecObject, text: string): { o: SpecObject; label?: string } {
  const f = fonts!;
  if (from.type === "state") {
    const [name = "", ...cond] = text.split(/\s+/).filter(Boolean), o = createState(doc, from.page, 0, 0, f);
    if (name) o.props = { ...o.props, name };
    withDefaults(o);
    fitState(o, f);
    return { o, ...(cond.length ? { label: cond.join(" ") } : {}) };
  }
  if (from.type === "block") return { o: withDefaults(text ? makeBlock(text, doc, from.page, 0, 0, f) : createBlock(blockProps(from).preset ?? "custom", from.page, 0, 0, f, { doc })) };
  const o: SpecObject = { ...structuredClone(from), id: newId("o"), group: null };
  o.props = { ...o.props, label: plainDoc(text) };
  return { o };
}

const nameOf = (o: SpecObject) => (o.type === "state" ? stateProps(o).name : o.type === "block" ? blockProps(o).title : "");

/** Objet de la page qui porte déjà ce nom ; un mot du catalogue (« alu ») en crée toujours un nouveau. */
function named(doc: SpecDocument, from: SpecObject, text: string): SpecObject | undefined {
  const name = (from.type === "state" ? text.split(/\s+/)[0] ?? "" : text).toLowerCase();
  if (!name || (from.type === "block" && blockPhrase(text))) return undefined;
  return Object.values(doc.objects).find(o => o.page === from.page && o.type === from.type && nameOf(o).toLowerCase() === name);
}

function open(from: SpecObject, dir: Dir): void {
  const doc = sync.doc;
  if (!doc || !fonts) return;
  // Essai sur une copie : la place exacte, sans rien écrire.
  const trial = structuredClone(doc), ghost = next(trial, trial.objects[from.id]!, "").o;
  if (!grow(trial, trial.objects[from.id]!, dir, ghost)) { flash("Plus de place de ce côté."); return; }
  const a = workspace.toClient(from.page, ghost.x, ghost.y), b = workspace.toClient(from.page, ghost.x + ghost.w, ghost.y + ghost.h);
  naming = true;
  openInline({
    rect: { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y }, value: "", minWidth: from.type === "state" ? 130 : 110, always: true,
    placeholder: from.type === "state" ? "état condition" : from.type === "block" ? nameOf(ghost) || "nom, mux 4…" : "texte",
    onClose: () => { naming = false; },
    onCommit: text => {
      let id = "";
      bloom({ x: from.x + from.w / 2, y: from.y + from.h / 2 }, () => edit(d => {
        const s = d.objects[from.id];
        if (!s) return;
        const old = named(d, s, text);
        if (old) {
          const cond = s.type === "state" ? text.split(/\s+/).slice(1).join(" ") : "";
          if (dir === "left" && s.type === "block") link(d, old, s, cond); else link(d, s, old, cond);
          id = old.id;
          return;
        }
        const { o, label } = next(d, s, text);
        const n = d.pages.find(p => p.id === s.page)!.order.length;
        if (!grow(d, s, dir, o)) return;
        id = o.id;
        const wire = label ? d.pages.find(p => p.id === s.page)!.order.slice(n).map(i => d.objects[i]!).find(x => x.type === "connector") : undefined;
        if (wire) wire.props = { ...wire.props, label };
      }));
      if (!id) { flash("Plus de place de ce côté."); return; }
      sel.ids = [id];
      sel.pageId = from.page;
      sel.draw();
      show(id);
    }
  });
}

/** Amène l'objet posé dans la vue, sans bouger s'il y est déjà. */
const show = (id: string) => requestAnimationFrame(() => document.querySelector(`svg.page g.obj[data-id="${id}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" }));

/** Ctrl+flèche sur le plan de travail (ou dans le nom en cours) : vrai si elle a servi au schéma. */
export function growToward(dir: Dir): boolean {
  if (naming) closeInline(true);
  const from = source();
  if (!from) return false;
  open(from, dir);
  return true;
}
