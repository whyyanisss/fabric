import { Plugin } from "prosemirror-state";

/** Coller une image (capture d'écran) : le fichier part vers l'éditeur de pages, qui l'ancre dans le texte. */
export function pasteImages(onImage?: (f: File) => void): Plugin {
  return new Plugin({
    props: {
      handlePaste(_view, event) {
        const f = [...(event.clipboardData?.files ?? [])].find(x => x.type.startsWith("image/"));
        if (!f || !onImage) return false;
        event.preventDefault();
        onImage(f);
        return true;
      }
    }
  });
}
