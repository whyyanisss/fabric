import { onClipboardImage } from "../features/export.ts";
import { onMathCode } from "../services/mathLoader.ts";
import { setLibraries } from "../panels/components.ts";
import type { HostMessage } from "../../shared/protocol.ts";
import { renderUpdateBanner, setFileState } from "./chrome.ts";
import { fileName, props, sel, setFileName, sync, workspace } from "./context.ts";
import { applyFonts, onFontList } from "../features/docFonts.ts";
import { resume } from "../features/plume.ts";
import { onAssetData, onAssetSaved, onPhoto } from "../features/images.ts";
import { onPdfPages, onPdfText } from "../features/pdf.ts";
import { closeEditor, editor } from "../features/text.ts";
import { dropMath, mathHistory } from "../features/mathEdit.ts";
import { dropTree, treeHistory } from "../features/treeEdit.ts";
import { onVerilogFile, sourceTexts } from "../features/verilog.ts";
import { redo, undo } from "../features/objects.ts";
import { onPlaces } from "../features/links.ts";
import { setDefaults } from "../features/defaults.ts";

/** Messages de l'hôte. */

/* ---------- Messages de l'hôte ---------- */

/** Branchements sur le DOM (appelé une fois au démarrage). */
export function install(): void {
  addEventListener("message", (e: MessageEvent<HostMessage>) => {
    const m = e.data;
    if (m?.type === "fileState") { setFileState(m.state); return; }
    if (m?.type === "library") {
      setLibraries(m.libraries);
      renderUpdateBanner();
      props.render(true);
      return;
    }
    if (m?.type === "fontList") {
      onFontList(m.families);
      return;
    }
    if (m?.type === "fonts") { void applyFonts(m); return; }
    if (m?.type === "defaults") { setDefaults(m.defaults); props.render(true); return; }
    if (m?.type === "places") { onPlaces(m.docs); return; }
    if (m?.type === "undo" || m?.type === "redo") {
      // Ctrl+Z / Ctrl+Y relayés par VS Code. Dans un champ du panneau : annulation du champ ; dans l'éditeur de
      // texte riche : déjà traitée par lui (son propre historique) ; sinon : historique du document.
      if (mathHistory(m.type) || treeHistory(m.type)) return; // formule en cours de saisie : son propre historique
      const a = document.activeElement;
      if (a?.matches("input,textarea")) document.execCommand(m.type);
      else if (!editor && !a?.closest("[contenteditable]")) { if (m.type === "undo") undo(); else redo(); }
      return;
    }
    if (m?.type === "verilogFile") { onVerilogFile(m.file, m.text); return; }
    if (m?.type === "mathCode") { onMathCode(m.code); return; }
    if (m?.type === "clipboardImage") { onClipboardImage(m.data); return; }
    if (m?.type === "assetSaved") { void onAssetSaved(m); return; }
    if (m?.type === "photo") { onPhoto(m); return; }
    if (m?.type === "resume") { resume(); return; }
    if (m?.type === "pdfPages") { void onPdfPages(m); return; }
    if (m?.type === "pdfText") { onPdfText(m); return; }
    if (m?.type === "assetData") { onAssetData(m.data); return; }
    if (m?.type === "sources") {
      for (const [k, v] of Object.entries(m.texts)) sourceTexts.set(k, v);
      renderUpdateBanner();
      props.render(true);
      return;
    }
    if (m?.type === "load") {
      const first = !fileName;
      setFileName(m.fileName);
      if (!sync.knows(m.text)) {
        // Une modification externe l'emporte sur la saisie en cours.
        if (editor) closeEditor(false);
        dropMath();
        dropTree();
        sel.cancel();
      }
      sync.receive(m.text, m.fileName);
      if (first) requestAnimationFrame(() => { const p = sync.doc?.pages[0]; if (p) workspace.centerHorizontally(p.id); });
    }
  });
  addEventListener("blur", () => { sync.flush(); sel.cancel(); });
}
