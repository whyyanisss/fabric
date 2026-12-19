/**
 * Point d'entrée de la webview SPEC. L'ordre compte : la coque (`app/shell.ts`) est construite à l'import du
 * contexte, puis chaque module branche ses écouteurs, enfin le document est demandé à l'hôte.
 *
 *  - `app/`       : contexte partagé, coque, rendu du chrome, entrées (pointeur, clavier), messages de l'hôte ;
 *  - `features/`  : une fonctionnalité par fichier (pages, objets, texte, tableaux, polices, Verilog…) ;
 *  - `canvas/`, `panels/`, `dialogs/`, `editor/`, `services/` : composants réutilisés par les fonctionnalités.
 */

import { $, HINT, post, setFonts, sync } from "./app/context.ts";
import { render, showProps, updateToolButtons } from "./app/chrome.ts";
import { normalize } from "./app/document.ts";
import * as actions from "./app/actions.ts";
import * as input from "./app/input.ts";
import * as messages from "./app/messages.ts";
import * as debug from "./app/debug.ts";
import * as clipboard from "./features/clipboard.ts";
import * as images from "./features/images.ts";
import * as quickbar from "./features/quickbar.ts";
import * as help from "./features/help.ts";
import * as notes from "./features/notes.ts";
import { installPanelResize } from "./features/resize.ts";
import { loadFonts } from "./services/fontLoader.ts";

for (const m of [actions, input, messages, debug, clipboard, images, quickbar, help, notes]) m.install();
installPanelResize();

$("#st-hint").textContent = HINT;
try { if (localStorage.getItem("spec.props") === "0") showProps(false); } catch { /* stockage indisponible */ }
updateToolButtons();
document.getElementById("boot")?.remove();
post({ type: "ready" });
loadFonts()
  .then(f => {
    setFonts(f);
    sync.setNormalizer(normalize);
    render();
  })
  .catch(err => {
    $("#st-sync").textContent = `Polices indisponibles : ${(err as Error).message}`;
    console.error("[spec] polices", err);
  });
