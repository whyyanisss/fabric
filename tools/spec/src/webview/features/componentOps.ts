import { copyObjects, deleteObjects, pasteObjects, type SpecObject } from "../../core/model/index.ts";
import {
  componentFromSelection, componentKeyOf, forgetComponent, idOfKey, instantiate, keyOf, newerVersions, pruneComponents, reresolve, upgradeInstances,
  type ComponentDef, type Scope, type Values
} from "../../core/library/library.ts";
import { findDef, getLibraries, latestVersion, newComponentId, type CreateChoice } from "../panels/components.ts";
import { boundsOf } from "../../core/model/objectOps.ts";
import { edit, flash, fonts, sel, sync, vscode } from "../app/context.ts";

/** Composants de bibliothèque : création depuis la sélection, paramètres, mise à jour, dissociation. */

/* ---------- Composants ---------- */

/** Sélection → composant composite (textes → paramètres), remplacée par une instance ; enregistré dans la bibliothèque choisie. */
export function createComponent(choice: CreateChoice): void {
  const doc = sync.doc, page = sel.pageId, ids = [...sel.ids];
  if (!doc || !page || !ids.length || !fonts) return;
  let id = choice.replace ?? newComponentId(choice.scope, choice.name);
  if (!choice.replace) { let n = 2; const base = id; while (latestVersion(doc, id) > 0) id = `${base}_${n++}`; }
  const version = latestVersion(doc, id) + 1;
  let def: ComponentDef | null = null, inst = "";
  edit(d => {
    const clip = copyObjects(d, ids);
    const boxes = clip.objects.map(boundsOf);
    const x0 = Math.min(...boxes.map(b => b.x)), y0 = Math.min(...boxes.map(b => b.y));
    def = componentFromSelection(d, ids, choice.name, id, version);
    deleteObjects(d, clip.objects.map(o => o.id));
    const o = instantiate(d, def, page, x0, y0, fonts!);
    o.x = Math.round(x0 * 1e4) / 1e4; o.y = Math.round(y0 * 1e4) / 1e4; // pile à la place de la sélection
    d.objects[o.id] = o;
    d.pages.find(p => p.id === page)!.order.push(o.id);
    inst = o.id;
    // Nouvelle version : les autres instances du même composant passent à cette version.
    for (const k of Object.keys(d.components)) if (idOfKey(k) === id && k !== keyOf(def)) upgradeInstances(d, k, def, fonts!);
  });
  sel.select([inst]);
  if (def && choice.scope !== "document") vscode.postMessage({ type: "saveComponent", scope: choice.scope, def });
  flash(`Composant « ${choice.name} » v${version} créé.`);
}

/** Croix du catalogue : le composant quitte sa bibliothèque ; ce qui est déjà posé dans les documents ne change pas. */
export function removeComponent(def: ComponentDef, scope: Scope): void {
  if (!sync.doc || scope === "builtin") return;
  if (sel.tool.startsWith("comp:") && idOfKey(sel.tool.slice(5)) === def.id) sel.setTool("select");
  const free = forgetComponent(structuredClone(sync.doc), def.id);
  if (scope === "document" && !free) { flash(`« ${def.name} » est encore utilisé dans ce document : supprimer d'abord ses exemplaires.`); return; }
  if (Object.keys(sync.doc.components).some(k => idOfKey(k) === def.id)) edit(d => { forgetComponent(d, def.id); });
  if (scope !== "document") vscode.postMessage({ type: "removeComponent", scope, id: def.id });
  else flash(`Composant « ${def.name} » supprimé (Ctrl+Z pour annuler).`);
}

/** Paramètre d'une instance modifié : le composant est résolu à nouveau (position et fils gardés). */
export function setComponentParam(k: string, value: string): void {
  const o = sel.selectedObjects()[0], key = o ? componentKeyOf(o) : null;
  const def = key ? findDef(sync.doc, key)?.def : null;
  if (!o || !def || !fonts) return;
  const p = def.params.find(x => x.key === k);
  const v: string | number = p?.type === "number" ? Number(value) : value;
  edit(d => { const x = d.objects[o.id]!; reresolve(x, def, { ...((x.props.params as Values) ?? {}), [k]: v }, fonts!); });
}

export function updateComponents(onlyKey?: string): void {
  const doc = sync.doc;
  if (!doc || !fonts) return;
  const list = newerVersions(doc, getLibraries()).filter(n => !onlyKey || n.key === onlyKey);
  if (!list.length) return;
  let n = 0;
  edit(d => { for (const u of list) n += upgradeInstances(d, u.key, u.def, fonts!); });
  flash(`${n} instance${n > 1 ? "s mises" : " mise"} à jour`);
}

/** Remplace une instance par ses objets (modifiables) ; un bloc de composant redevient un bloc ordinaire. */
export function dissociate(): void {
  const o = sel.selectedObjects()[0];
  if (!o || !componentKeyOf(o)) return;
  let ids: string[] = [o.id];
  edit(d => {
    const x = d.objects[o.id]!;
    if (x.type === "instance") {
      const objects = ((x.props.objects as SpecObject[]) ?? []).map(c => ({ ...c, page: x.page }));
      ids = pasteObjects(d, { format: "spec-clip", version: 1, objects, groups: [] }, x.page, x.x, x.y);
      deleteObjects(d, [x.id]);
    } else {
      const { component: _c, params: _p, ...rest } = x.props;
      x.props = rest;
    }
    pruneComponents(d);
  });
  sel.select(ids);
  flash("Composant dissocié.");
}

