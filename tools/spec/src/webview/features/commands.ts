import { actions } from "../app/actions.ts";
import { currentPage, sel, sync } from "../app/context.ts";
import { showTab } from "../panels/objectList.ts";
import { arrangeDiagram, canArrange, selectSimilar } from "./arrange.ts";
import { openCheck } from "./check.ts";
import { exportPdf } from "./export.ts";
import { openFind } from "./find.ts";
import { hasPhone, requestPhonePhotos } from "./images.ts";
import { hasPdf, requestPdf } from "./pdf.ts";
import { copyMarkdown, makeRevisionSheet, pasteMarkdown } from "./notes.ts";
import { deleteSelection, selectAll, toggleLock } from "./objects.ts";
import { MASTER_LABEL, type MasterKind } from "../../core/docs/docfields.ts";
import { insertPageAt, newMaster } from "./pages.ts";
import { openCoverPicker } from "./cover.ts";
import { openFonts } from "./docFonts.ts";
import { IN_VSCODE, present } from "./present.ts";
import { allBooktabs, fitColumns, gridTables, outsideRow, runTableOp } from "./tables.ts";
import { fit } from "./zoom.ts";

/** Commandes de SPEC dans la palette de Fabric (Ctrl+K) : elle les demande par « fabric:commands » quand on tape. */

interface Command { name: string; detail: string; run: () => void }

function commands(): Command[] {
  if (!sync.doc) return [];
  const ed = sync.editable, some = sel.ids.length > 0, out: Command[] = [];
  const add = (when: boolean, name: string, detail: string, run: () => void) => { if (when) out.push({ name, detail, run }); };
  add(true, "rechercher dans le document", "Ctrl+F", () => openFind());
  add(ed, "remplacer dans le document", "Ctrl+H", () => openFind(true));
  add(true, "vérifier le document", "renvois, fils, objets hors page", openCheck);
  add(canArrange(), "ranger le schéma", "blocs et états, de gauche à droite", arrangeDiagram);
  add(!IN_VSCODE, "présenter", "plein écran, F5", present);
  const table = ed && sel.ids.length === 1 && sync.doc!.objects[sel.ids[0]!]?.type === "table";
  add(table, "titre du tableau", "au-dessus des filets", () => outsideRow("title"));
  add(table, "note du tableau", "source, sous les filets", () => outsideRow("note"));
  add(table, "graphique du tableau", "ou des cases choisies", () => runTableOp("plot"));
  add(table, "colonnes à la mesure du contenu", "tableau choisi", () => fitColumns());
  add(ed && gridTables().length > 0, "tous les tableaux à filets", "style booktabs, tout le document", allBooktabs);
  add(ed, "exporter", "PDF, SVG, PNG, Markdown", exportPdf);
  add(true, "copier en Markdown", "tout le document", () => void copyMarkdown());
  add(ed, "coller du Markdown", "comme texte", () => void pasteMarkdown());
  add(ed && hasPhone(), "photo du téléphone", "QR code à scanner", () => requestPhonePhotos(null));
  add(ed && hasPdf(), "reprendre un PDF", "TD, sujet : ses pages, modifiables", requestPdf);
  add(ed, "nouvelle page", "après la page courante", () => { const i = sync.doc!.pages.findIndex(p => p.id === currentPage()?.id); insertPageAt(i + 1); });
  add(ed, "page de garde", "modèles", openCoverPicker);
  for (const k of Object.keys(MASTER_LABEL) as MasterKind[]) add(ed, "en-tête et pied de page", MASTER_LABEL[k], () => newMaster(currentPage()?.id ?? "", k));
  add(ed, "polices du document", "texte et code", openFonts);
  add(ed, "fiche de révision", "à retenir, définitions", makeRevisionSheet);
  add(true, "liste des objets de la page", "masquer, verrouiller, ordonner", () => { if (document.body.classList.contains("nopanel")) actions.togglePanel!(document.body); showTab("objs"); });
  add(true, "tout sélectionner", "Ctrl+A", selectAll);
  add(some, "sélectionner les objets du même genre", "Ctrl+Maj+A", selectSimilar);
  add(some && ed, "verrouiller la sélection", "Ctrl+L", toggleLock);
  add(some && ed, "supprimer la sélection", "Suppr", deleteSelection);
  add(true, "page entière", "Ctrl+1", () => fit("page"));
  add(true, "largeur de page", "Ctrl+2", () => fit("width"));
  add(true, "aide-mémoire", "?", () => actions.help!(document.body));
  return out;
}

export function install(): void {
  addEventListener("fabric:commands", e => { (e as CustomEvent<Command[]>).detail.push(...commands()); });
}
