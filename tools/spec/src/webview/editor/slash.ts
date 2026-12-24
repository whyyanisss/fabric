import { splitBlock } from "prosemirror-commands";
import { Plugin } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { liftListItem, splitListItem } from "prosemirror-schema-list";
import { schema } from "./schema.ts";

/**
 * Commande « / », n'importe où dans un texte (en tête de ligne ou après une espace) : un menu propose titres, listes, blocs
 * de cours, objets, formule, lien. La suite de la frappe filtre ; ↑ ↓ choisissent, Entrée ou Tab valident, Échap ferme.
 * Au milieu d'une phrase, un bloc commence une ligne au curseur : ce qui est déjà écrit avant ne change pas.
 */

export interface SlashItem {
  label: string;
  hint?: string;
  /** Mots-clés de recherche (en plus du libellé). */
  words?: string;
  /** Change la ligne (titre, liste, bloc de cours…) : au milieu d'une phrase, elle est d'abord coupée. */
  block?: boolean;
  /** Exécutée après suppression de « /… ». */
  run(view: EditorView): void;
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const ITEM = schema.nodes.list_item!;

/** Coupe la ligne au curseur s'il y a du texte avant lui ; dans une liste, ouvre l'élément suivant. */
function newLine(view: EditorView): void {
  const $f = view.state.selection.$from;
  if (!$f.parent.textBetween(0, $f.parentOffset, undefined, "\0").trim()) return;
  if (!($f.depth > 1 && $f.node(-1).type === ITEM && splitListItem(ITEM)(view.state, view.dispatch))) splitBlock(view.state, view.dispatch);
}

/** Sort de la liste : un titre, un bloc de code ou de cours n'y ont pas leur place. */
export function leaveList(view: EditorView): void {
  while (liftListItem(ITEM)(view.state, view.dispatch));
}

export function slashMenu(items: SlashItem[], phrase?: (text: string) => SlashItem | null): Plugin {
  const st = { len: 0, open: false, shown: [] as SlashItem[], index: 0, dismissed: -1, apply: (_: SlashItem) => {}, redraw: () => {} };
  return new Plugin({
    view(view) {
      let el: HTMLElement | null = null;
      const close = () => { el?.remove(); el = null; st.open = false; st.shown = []; };
      const query = (): { q: string; at: number; len: number; said?: SlashItem } | null => {
        const { selection } = view.state, $f = selection.$from;
        if (!selection.empty || !$f.parent.isTextblock || $f.parent.type.spec.code) return null;
        const before = $f.parent.textBetween(0, $f.parentOffset, undefined, "\0"), word = /(?:^|[\s\0])(\/[^\s/]*)$/.exec(before);
        if (word) return { q: norm(word[1]!.slice(1)), at: $f.pos - word[1]!.length, len: word[1]!.length };
        // Phrase entière : « /mux 4 », « /chrono clk req ».
        const line = /(?:^|[\s\0])\/([^\s/\0][^/\0]*)$/.exec(before), said = line && phrase?.(line[1]!), len = line ? line[1]!.length + 1 : 0;
        return said ? { q: "", at: $f.pos - len, len, said } : null;
      };
      st.redraw = () => {
        if (!el) return;
        el.innerHTML = st.shown.map((it, i) => `<div class="si${i === st.index ? " on" : ""}" data-i="${i}"><b>${it.label}</b>${it.hint ? `<i>${it.hint}</i>` : ""}</div>`).join("");
        el.querySelector(".on")?.scrollIntoView({ block: "nearest" });
      };
      st.apply = item => {
        const $f = view.state.selection.$from;
        view.dispatch(view.state.tr.delete($f.pos - st.len, $f.pos));
        close();
        if (item.block) newLine(view);
        item.run(view);
        view.focus();
      };
      const update = () => {
        const q = query();
        if (!q || q.at === st.dismissed) { if (!q) st.dismissed = -1; return close(); }
        const shown = q.said ? [q.said] : items.filter(it => norm(`${it.label} ${it.label.replaceAll(" ", "")} ${it.words ?? ""}`).includes(q.q));
        st.len = q.len;
        if (!shown.length) return close();
        if (shown.length !== st.shown.length || q.said || shown.some((it, i) => it !== st.shown[i])) st.index = 0;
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
        st.redraw();
        el.style.left = `${Math.min(c.left, innerWidth - el.offsetWidth - 8)}px`;
        el.style.top = `${c.bottom + 4 + el.offsetHeight > innerHeight ? Math.max(4, c.top - 4 - el.offsetHeight) : c.bottom + 4}px`;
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
        if (e.key === "Escape") { st.dismissed = _view.state.selection.from - st.len; st.open = false; _view.dispatch(_view.state.tr); return true; }
        return false;
      }
    }
  });
}
