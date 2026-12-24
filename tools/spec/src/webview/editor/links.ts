import { Plugin } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { schema } from "./schema.ts";

const LINK = schema.marks.link!;

/**
 * « [[ » : citer un titre, une figure ou un autre cours. La suite de la frappe filtre ; ↑ ↓ choisissent, Entrée ou Tab
 * insèrent, Échap ferme. Un clic sur le texte inséré y mène (features/links.ts).
 */
export interface LinkChoice { label: string; hint: string; /** Texte écrit : peut contenir un champ, « {{ref:fig1}} ». */ text: string; href: string }

export function linkMenu(find: (query: string, changed: () => void) => LinkChoice[]): Plugin {
  let el: HTMLElement | null = null, shown: LinkChoice[] = [], index = 0, len = 0, dismissed = false;
  const close = () => { el?.remove(); el = null; shown = []; };
  const query = (view: EditorView): string | null => {
    const { selection } = view.state, $f = selection.$from;
    if (!selection.empty || !$f.parent.isTextblock || $f.parent.type.spec.code) return null;
    const m = /\[\[([^\]\[]*)$/.exec($f.parent.textBetween(0, $f.parentOffset, undefined, "\0"));
    if (m) len = m[0].length;
    return m ? m[1]! : null;
  };
  const apply = (view: EditorView, c: LinkChoice) => {
    const to = view.state.selection.from, at = to - len, marks = view.state.doc.resolve(at).marks().filter(m => m.type !== LINK);
    const tr = view.state.tr.replaceWith(at, to, schema.text(c.text, [...marks, LINK.create({ href: c.href })]));
    close();
    view.dispatch(tr.setStoredMarks(marks).scrollIntoView());
    view.focus();
  };
  const update = (view: EditorView): void => {
    const q = query(view);
    if (q === null) { dismissed = false; close(); return; }
    if (dismissed) return;
    const next = find(q, () => { if (el || query(view) !== null) update(view); }).slice(0, 40);
    if (next.map(c => c.href).join() !== shown.map(c => c.href).join()) index = 0;
    shown = next;
    if (!shown.length) { close(); return; }
    if (!el) {
      el = document.createElement("div");
      el.className = "spec-slash";
      el.addEventListener("mousedown", e => {
        e.preventDefault();
        const i = (e.target as HTMLElement).closest<HTMLElement>("[data-i]")?.dataset.i;
        if (i !== undefined) apply(view, shown[+i]!);
      });
      document.body.append(el);
    }
    el.replaceChildren(...shown.map((c, i) => {
      const row = document.createElement("div"), b = document.createElement("b"), h = document.createElement("i");
      row.className = `si${i === index ? " on" : ""}`;
      row.dataset.i = String(i);
      b.textContent = c.label;
      h.textContent = c.hint;
      row.append(b, h);
      return row;
    }));
    const at = view.coordsAtPos(view.state.selection.from);
    el.style.left = `${Math.min(at.left, innerWidth - 340)}px`;
    el.style.top = `${at.bottom + 4 + 260 > innerHeight ? Math.max(4, at.top - 4 - el.offsetHeight) : at.bottom + 4}px`;
    el.querySelector(".on")?.scrollIntoView({ block: "nearest" });
  };
  return new Plugin({
    view: () => ({ update, destroy: close }),
    props: {
      handleKeyDown(view, e) {
        if (!el) return false;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") { index = (index + (e.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length; update(view); return true; }
        if (e.key === "Enter" || e.key === "Tab") { apply(view, shown[index]!); return true; }
        if (e.key === "Escape") { dismissed = true; close(); return true; }
        return false;
      }
    }
  });
}
