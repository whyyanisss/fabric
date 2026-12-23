import type { SpecDocument, SpecObject } from "../../core/model/types.ts";
import { CATEGORIES } from "../../core/blocks/blocks.ts";
import {
  SCOPE_LABEL, componentKeyOf, keyOf, newerVersions, paramValues, type ComponentDef, type LibraryEntry, type Scope, type Values
} from "../../core/library/library.ts";
import type { MenuItem } from "../dialogs/menu.ts";
import { closePopover, popover } from "../dialogs/pageSetup.ts";

/**
 * Bibliothèques côté webview : état reçu de l'hôte, entrées du catalogue (touche B), fenêtre « Créer un composant »,
 * section « Composant » du panneau Propriétés.
 */

let libraries: LibraryEntry[] = [];
export const setLibraries = (l: LibraryEntry[]) => { libraries = l; };
export const getLibraries = () => libraries;

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

/** Définition d'une clé « id@version » : bibliothèques d'abord, sinon la copie du document. */
export function findDef(doc: SpecDocument | null, key: string): { def: ComponentDef; scope: Scope } | null {
  for (const l of libraries) for (const d of l.components) if (keyOf(d) === key) return { def: d, scope: l.scope };
  const d = doc?.components[key] as ComponentDef | undefined;
  return d ? { def: d, scope: "document" } : null;
}

/** Dernière version connue d'un identifiant (bibliothèques et document). */
export function latestVersion(doc: SpecDocument | null, id: string): number {
  let v = 0;
  for (const l of libraries) for (const d of l.components) if (d.id === id) v = Math.max(v, d.version);
  for (const d of Object.values(doc?.components ?? {}) as ComponentDef[]) if (d.id === id) v = Math.max(v, d.version);
  return v;
}

const chip = (color: string, composite: boolean) => `<svg viewBox="0 0 18 14" width="18" height="14"><rect x="2" y="2" width="14" height="10" rx="1" fill="${composite ? "#fff" : color}" stroke="${color}" stroke-width="${composite ? 1.4 : 0}"${composite ? ' stroke-dasharray="2 1.5"' : ""}/></svg>`;

/** Entrées du catalogue : composants des bibliothèques (dernière version de chaque) puis ceux propres au document. */
export function componentMenuItems(doc: SpecDocument | null, tool: string, choose: (key: string, def: ComponentDef) => void, remove?: (def: ComponentDef, scope: Scope) => void): (MenuItem | "-")[] {
  const out: (MenuItem | "-")[] = [];
  const seen = new Set<string>();
  const item = (def: ComponentDef, scope: Scope): MenuItem => {
    const key = keyOf(def);
    return {
      label: def.name, icon: chip(CATEGORIES[def.category]?.color ?? "#64748B", def.template === "composite"),
      hint: `${SCOPE_LABEL[scope]}${def.params.length ? ` · ${def.params.length} param.` : ""}`,
      keywords: `${def.description ?? ""} ${def.id} composant bibliothèque ${SCOPE_LABEL[scope]}`, checked: tool === `comp:${key}`,
      run: () => choose(key, def),
      ...(remove && scope !== "builtin" && !def.id.startsWith("builtin:") ? { remove: () => remove(def, scope) } : {})
    };
  };
  for (const scope of ["builtin", "workspace", "personal"] as Scope[]) {
    const best = new Map<string, ComponentDef>();
    for (const l of libraries) if (l.scope === scope) for (const d of l.components) { const b = best.get(d.id); if (!b || d.version > b.version) best.set(d.id, d); }
    const list = [...best.values()].sort((a, b) => a.name.localeCompare(b.name));
    if (!list.length) continue;
    if (out.length) out.push("-");
    for (const d of list) { out.push(item(d, scope)); seen.add(d.id); }
  }
  const own = (Object.values(doc?.components ?? {}) as ComponentDef[]).filter(d => !seen.has(d.id));
  if (own.length) { if (out.length) out.push("-"); for (const d of own) out.push(item(d, "document")); }
  return out;
}

/* ---------- Créer un composant ---------- */

export interface CreateChoice { name: string; scope: "personal" | "workspace" | "document"; replace: string | null }

/**
 * Fenêtre « Créer un composant » : nom, bibliothèque de destination, et (si des composants composites existent)
 * « nouvelle version de… » pour remplacer une définition existante — c'est ainsi qu'on modifie un composant :
 * Dissocier, modifier les objets, puis recréer en nouvelle version.
 */
export function openCreateComponent(anchor: HTMLElement, doc: SpecDocument | null, count: number, submit: (c: CreateChoice) => void): void {
  const el = popover(anchor, "compdlg");
  const existing = new Map<string, string>();
  for (const l of libraries) if (l.scope !== "builtin") for (const d of l.components) if (d.template === "composite") existing.set(d.id, d.name);
  for (const d of Object.values(doc?.components ?? {}) as ComponentDef[]) if (d.template === "composite" && !d.id.startsWith("builtin:")) existing.set(d.id, d.name);
  el.innerHTML = `<h6>Créer un composant</h6>
    <p class="cd-sub">${count} objet${count > 1 ? "s" : ""} → composant réutilisable.</p>
    <label class="cd-row"><span>Nom</span><input data-cd="name" value="Mon composant" spellcheck="false"></label>
    <label class="cd-row"><span>Bibliothèque</span><select data-cd="scope">
      <option value="personal">Personnelle (tous tes documents)</option>
      <option value="workspace">Espace de travail (partagée par git)</option>
      <option value="document">Ce document seulement</option></select></label>
    ${existing.size ? `<label class="cd-row"><span>Version</span><select data-cd="replace"><option value="">Nouveau composant</option>${[...existing].map(([id, n]) => `<option value="${esc(id)}">Nouvelle version de « ${esc(n)} »</option>`).join("")}</select></label>` : ""}
    <div class="actions"><button data-cd="cancel">Annuler</button><button class="p" data-cd="ok">Créer</button></div>`;
  const name = el.querySelector<HTMLInputElement>('[data-cd="name"]')!;
  const replace = el.querySelector<HTMLSelectElement>('[data-cd="replace"]');
  replace?.addEventListener("change", () => { if (replace.value) name.value = existing.get(replace.value) ?? name.value; });
  const ok = () => {
    const n = name.value.trim();
    if (!n) { name.focus(); return; }
    closePopover();
    submit({ name: n, scope: el.querySelector<HTMLSelectElement>('[data-cd="scope"]')!.value as CreateChoice["scope"], replace: replace?.value || null });
  };
  el.querySelector('[data-cd="ok"]')!.addEventListener("click", ok);
  el.querySelector('[data-cd="cancel"]')!.addEventListener("click", () => closePopover());
  el.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); ok(); } e.stopPropagation(); });
  name.focus();
  name.select();
}

/** Identifiant d'un nouveau composant : origine selon la bibliothèque, nom réduit à [a-z0-9_]. */
export function newComponentId(scope: CreateChoice["scope"], name: string): string {
  const slug = name.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "composant";
  return `${scope === "personal" ? "user" : scope === "workspace" ? "ws" : "doc"}:${slug}`;
}

/* ---------- Panneau : section « Composant » ---------- */

export function componentSection(doc: SpecDocument | null, o: SpecObject | null, dis: string): string {
  const key = o ? componentKeyOf(o) : null;
  if (!o || !key) return "";
  const found = findDef(doc, key);
  const def = found?.def ?? (doc?.components[key] as ComponentDef | undefined);
  if (!def) return "";
  const values = paramValues(def, (o.props.params as Values) ?? {});
  const newer = doc ? newerVersions(doc, libraries).find(n => n.key === key) : undefined;
  let s = `<section><h5>Composant <span>v${def.version}</span></h5>
    <div class="pp-ends"><span>${esc(def.name)}</span><i>${esc(SCOPE_LABEL[found?.scope ?? "document"])}</i></div>
    ${def.description ? `<p class="pp-desc">${esc(def.description)}</p>` : ""}`;
  for (const p of def.params) {
    const v = values[p.key];
    s += `<label class="pp-text"><span>${esc(p.label)}</span><input data-cp="${esc(p.key)}" ${p.type === "number" ? 'type="number" step="1"' : ""} value="${esc(String(v))}"${dis}></label>`;
  }
  if (newer) s += `<button data-cu="${esc(key)}" class="pp-add p"${dis}>⟳ Mettre à jour vers la v${newer.def.version}</button>`;
  s += `<button data-cdis class="pp-add"${dis} title="Remplacer l'instance par ses objets, modifiables (puis « Créer un composant » pour une nouvelle version)">Dissocier</button>`;
  return s + `</section>`;
}

