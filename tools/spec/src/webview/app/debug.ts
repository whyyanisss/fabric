import { objectsOutside } from "../../core/model/index.ts";
import { layoutTextObject } from "../../core/scene/scene.ts";
import { portPlaces } from "../../core/blocks/blocks.ts";
import { renderStatic } from "../editor/textEditor.ts";
import { compareBaselines, compareBreaks, domLines, type FidelityDeps } from "../services/fidelity.ts";
import { renderUpdateBanner } from "./chrome.ts";
import { fonts, objects, panel, props, sel, sync, workspace } from "./context.ts";
import { closeEditor, openEditor } from "../features/text.ts";
import { checkSources } from "../features/verilog.ts";
import { setZoom, zoom } from "../features/zoom.ts";

/** Outils de mesure du banc d'essai et des outils de développement (`window.__spec`). */

/* ---------- Outils de mesure (banc d'essai, outils de développement) ---------- */

export const fidelity: FidelityDeps = {
  doc: () => sync.doc,
  fonts: () => fonts,
  openLive: id => openEditor(id),
  closeLive: () => closeEditor(false)
};

/** Branchements sur le DOM (appelé une fois au démarrage). */
export function install(): void {
  (window as unknown as { __spec: unknown }).__spec = {
    sync, workspace, objects, sel, panel, props, renderUpdateBanner, checkSources: () => sync.doc && checkSources(sync.doc),
    compareBreaks: (live = false) => compareBreaks(fidelity, live),
    compareBaselines: () => compareBaselines(fidelity),
    domLines, renderStatic, layoutTextObject,
    setZoom, get zoom() { return zoom; },
    get fonts() { return fonts; },
    objectsOutside,
    portPlaces
  };
}
