import { Plugin } from "prosemirror-state";

/** Clic sur un objet ancré ; `u`, `v` : le point visé, en fraction de son dessin. */
export type EmbedClick = (ref: string, kind: string, u: number, v: number) => void;

/** Un clic simple sur le dessin d'un objet ancré le désigne (avec Maj ou Ctrl, ou à côté du dessin : le texte garde le clic). */
export const embedClick = (open: EmbedClick): Plugin => new Plugin({
  props: {
    handleClickOn(_view, _pos, node, _at, e) {
      if (node.type.name !== "embed" || e.shiftKey || e.ctrlKey || e.metaKey) return false;
      const r = (e.target as Element).closest(".spec-embed.drawn")?.firstElementChild?.getBoundingClientRect();
      if (!r || e.clientX < r.left || e.clientX > r.right) return false;
      const { ref, kind } = node.attrs as { ref: string; kind: string }, u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
      setTimeout(() => open(ref, kind, u, v)); // ProseMirror finit d'abord son clic : l'éditeur va se fermer
      return true;
    }
  }
});
