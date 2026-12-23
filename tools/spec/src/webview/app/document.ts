import { fitTiming } from "../../core/timing/timing.ts";
import { fitAsmPipe } from "../../core/asmpipe/asmpipe.ts";
import { fitFileTree } from "../../core/filetree/filetree.ts";
import { fitBitfield } from "../../core/bitfield/bitfield.ts";
import { declutterConnectors } from "../../core/connectors/declutter.ts";
import { layoutTextObject } from "../../core/scene/scene.ts";
import { fitBlock } from "../../core/blocks/blocks.ts";
import { relayoutConnectors } from "../../core/connectors/connectors.ts";
import { fitState } from "../../core/fsm/fsm.ts";
import { fitTable } from "../../core/tables/tables.ts";
import { refreshPlots } from "../../core/plot/fromTable.ts";
import { fitCode } from "../../core/code/code.ts";
import { relayoutDocument } from "../../core/docs/docfields.ts";
import { loadMath, mathReady } from "../services/mathLoader.ts";
import type { SpecDocument } from "../../core/model/types.ts";
import { fonts, sync, vscode } from "./context.ts";

/** Normalisation d'un document chargé (hauteurs, tailles, numéros, fils). */

/** Hauteur des zones de texte = hauteur réelle du texte mis en page (fichiers écrits ailleurs, styles, polices). */
export function normalize(d: SpecDocument): void {
  const f = fonts!;
  for (const o of Object.values(d.objects)) {
    if (o.type === "text") o.h = layoutTextObject(o, f).height;
    else if (o.type === "block") fitBlock(o, f); // bloc trop petit pour ses ports (fichier écrit à la main)
    else if (o.type === "state") fitState(o, f);
    else if (o.type === "table") fitTable(o, f);
    else if (o.type === "code") fitCode(o, f);
    else if (o.type === "timing") fitTiming(o, f);
    else if (o.type === "asmpipe") fitAsmPipe(o, f);
    else if (o.type === "filetree") fitFileTree(o, f);
    else if (o.type === "bitfield") fitBitfield(o, f);
    else if (o.type === "math" && !(o.props as { render?: unknown }).render) {
      // Formule écrite à la main (sans tracé) : composée dès que MathJax est là ; chargé pour l'occasion sinon.
      const rt = mathReady();
      if (rt) rt(o); else void loadMath(m => vscode.postMessage(m)).then(() => sync.setNormalizer(normalize));
    }
  }
  refreshPlots(d);
  relayoutDocument(d, f); // légendes numérotées, sommaires à jour
  relayoutConnectors(d); // fichier modifié ailleurs : les fils rejoignent leurs ports
  declutterConnectors(d, f); // et leurs textes ne chevauchent rien
}
