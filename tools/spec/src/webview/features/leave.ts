import { sel } from "../app/context.ts";
import { closeMenu } from "../dialogs/menu.ts";
import { closePopover } from "../dialogs/pageSetup.ts";
import { closeBitInline } from "./bitfield.ts";
import { closeCrop } from "./crop.ts";
import { closeHelp } from "./help.ts";
import { closeInline } from "./inline.ts";
import { closeMath } from "./mathEdit.ts";
import { closeEditor, codeEditor } from "./text.ts";
import { closeTree } from "./treeEdit.ts";

/** Ctrl+↑ : tout ce qui est en cours sur la page se termine, rien ne reste choisi. Les flèches ne servent plus qu'à l'interface. */
export function leaveTask(): void {
  closeMenu();
  closePopover();
  closeHelp();
  closeInline(true);
  closeBitInline(true);
  codeEditor?.close(true);
  closeEditor(true);
  closeMath();
  closeTree();
  closeCrop();
  sel.cancel();
  sel.tcell = sel.bsel = null;
  if (sel.tool !== "select") sel.setTool("select");
  sel.clear();
}
