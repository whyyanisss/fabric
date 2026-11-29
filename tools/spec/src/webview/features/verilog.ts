import { type SpecObject } from "../../core/model/index.ts";
import { fitBlock } from "../../core/blocks/blocks.ts";
import type { SpecDocument } from "../../core/model/types.ts";
import { parseVerilog, type VModule } from "../../core/verilog/parse.ts";
import { diffPorts, importModule, isInSync, sourceOf, syncedProps } from "../../core/verilog/import.ts";
import { openVerilogDialog, type SourceStatus, type VerilogChoice } from "../panels/verilogPanel.ts";
import { $, currentPage, edit, flash, fonts, sel, sync, vscode, workspace } from "../app/context.ts";

/** Pont Verilog (J13) : import d'un module, sources liées, resynchronisation. */

/** Sources Verilog liées (J13) : texte par fichier (null : introuvable), dernière liste demandée à l'hôte. */
export const sourceTexts = new Map<string, string | null>();
let sourcesRequested = "";


/* ---------- Pont Verilog (J13) ---------- */

export const parsedMemo = new Map<string, VModule[]>();
export function modulesOf(text: string): VModule[] {
  let m = parsedMemo.get(text);
  if (!m) {
    m = parseVerilog(text);
    if (parsedMemo.size > 50) parsedMemo.clear();
    parsedMemo.set(text, m);
  }
  return m;
}

/** Blocs liés : l'hôte relit (et surveille) leurs fichiers quand la liste change. */
export function checkSources(doc: SpecDocument): void {
  const files = [...new Set(Object.values(doc.objects).map(o => sourceOf(o)?.file).filter((f): f is string => !!f))].sort();
  const key = files.join("|");
  if (key === sourcesRequested) return;
  sourcesRequested = key;
  if (files.length) vscode.postMessage({ type: "readSources", files });
}

export function sourceStatus(o: SpecObject): SourceStatus | undefined {
  const src = sourceOf(o);
  if (!src) return undefined;
  if (!sourceTexts.has(src.file)) return { kind: "pending" };
  const text = sourceTexts.get(src.file);
  if (text === null || text === undefined) return { kind: "missing-file" };
  const m = modulesOf(text).find(x => x.name === src.module);
  return m ? { kind: "ok", diff: diffPorts(o, m) } : { kind: "missing-module" };
}

export function staleBlocks(doc: SpecDocument): SpecObject[] {
  return Object.values(doc.objects).filter(o => { const s = sourceStatus(o); return s?.kind === "ok" && !isInSync(s.diff); });
}

/** Met à jour les ports des blocs liés (sélection, ou tous ceux qui ont changé). */
export function syncVerilog(ids: string[]): void {
  const f = fonts;
  if (!f || !sync.doc) return;
  let n = 0;
  edit(d => {
    for (const id of ids) {
      const o = d.objects[id], src = o && sourceOf(o), text = src ? sourceTexts.get(src.file) : null;
      const m = text ? modulesOf(text).find(x => x.name === src!.module) : undefined;
      if (!o || !m || isInSync(diffPorts(o, m))) continue;
      o.props = syncedProps(o, m);
      fitBlock(o, f);
      n++;
    }
  });
  flash(n ? `${n} bloc${n > 1 ? "s" : ""} mis à jour.` : "Déjà à jour.");
}

export function onVerilogFile(file: string, text: string): void {
  const modules = parseVerilog(text);
  if (!modules.length) { flash(`Aucun module trouvé dans ${file}.`); return; }
  openVerilogDialog($("#tool-block"), file, modules, c => insertVerilog(file, c));
}

/**
 * Pose ce qui a été choisi sous le contenu de la page courante : bloc, tableau des E/S (suite sur les pages
 * suivantes si long), tableau des paramètres, machine à états. Une page est ajoutée quand la place manque.
 */
export function insertVerilog(file: string, c: VerilogChoice): void {
  const f = fonts, cur = currentPage();
  if (!f || !sync.doc || !cur) return;
  let r: { ids: string[]; page: string } = { ids: [], page: cur.id };
  edit(d => { r = importModule(d, cur.id, file, c, f); }, true);
  sel.select(r.ids.filter(id => sync.doc?.objects[id]?.type !== "connector"));
  requestAnimationFrame(() => workspace.scrollToPage(r.page));
  flash(`${c.module.name} importé.`);
}
