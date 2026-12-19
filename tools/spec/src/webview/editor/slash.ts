import { Plugin } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";

/**
 * Commande « / » : en tapant « / » au début d'un paragraphe vide, un menu propose de transformer le bloc (titre,
 * liste, bloc de cours, tableau…). La suite de la frappe filtre ; ↑ ↓ choisissent, Entrée ou Tab valident, Échap ferme.
 */

export interface SlashItem {
  label: string;
  hint?: string;
  /** Mots-clés de recherche (en plus du libellé). */
  words?: string;
  /** Exécutée après suppression de « /… ». */
  run(view: EditorView): void;
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function slashMenu(items: SlashItem[]): Plugin {
  const st = { open: false, shown: [] as SlashItem[], index: 0, dismissed: "", apply: (_: SlashItem) => {}, redraw: () => {} };
  return new Plugin({
    view(view) {
      let el: HTMLElement | null = null;
      const close = () => { el?.remove(); el = null; st.open = false; st.shown = []; };
      const query = (): { q: string; text: string } | null => {
        const { selection } = view.state, $f = selection.$from;
        if (!selection.empty || $f.parent.type.name !== "paragraph") return null;
        const text = $f.parent.textContent, m = /^\/(\S*)$/.exec(text);
        return m && $f.parentOffset === text.length ? { q: norm(m[1]!), text } : null;
      };
      st.redraw = () => {
        if (!el) return;
        el.innerHTML = st.shown.map((it, i) => `<div class="si${i === st.index ? " on" : ""}" data-i="${i}"><b>${it.label}</b>${it.hint ? `<i>${it.hint}</i>` : ""}</div>`).join("");
        el.querySelector(".on")?.scrollIntoView({ block: "nearest" });
      };
      st.apply = item => {
        const $f = view.state.selection.$from;
        view.dispatch(view.state.tr.delete($f.start(), $f.pos));
        close();
        item.run(view);
        view.focus();
      };
      const update = () => {
        const q = query();
        if (!q || q.text === st.dismissed) { if (!q) st.dismissed = ""; return close(); }
        const shown = items.filter(it => norm(`${it.label} ${it.words ?? ""}`).includes(q.q));
        if (!shown.length) return close();
        if (shown.length !== st.shown.length || shown.some((it, i) => it !== st.shown[i])) st.index = 0;
        st.shown = shown;
        st.open = true;
        if (!el) {
          el = document.createElement("div");
          el.className = "spec-slash";
          el.addEventListener("mousedown", e => {
            e.preventDefault();
            const i = (e.target as HTMLElement).closest<HTMLElement>("[data-i]")?.dataset.i;
            if (i !== undefined) st.apply(st.shown[Number(i)]!);
          });
          document.body.append(el);
        }
        const c = view.coordsAtPos(view.state.selection.from);
        el.style.left = `${c.left}px`;
        el.style.top = `${c.bottom + 4}px`;
        st.redraw();
      };
      return { update, destroy: close };
    },
    props: {
      handleKeyDown(_view, e) {
        if (!st.open) return false;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          st.index = (st.index + (e.key === "ArrowDown" ? 1 : st.shown.length - 1)) % st.shown.length;
          st.redraw();
          return true;
        }
        if (e.key === "Enter" || e.key === "Tab") { st.apply(st.shown[st.index]!); return true; }
        if (e.key === "Escape") { st.dismissed = _view.state.selection.$from.parent.textContent; st.open = false; _view.dispatch(_view.state.tr); return true; }
        return false;
      }
    }
  });
}
