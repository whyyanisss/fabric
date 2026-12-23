import { layoutTextObject } from "../../core/scene/scene.ts";
import type { HostMessage } from "../../shared/protocol.ts";
import { swapFonts } from "../services/fontLoader.ts";
import type { SpecDocument } from "../../core/model/types.ts";
import { openFontDialog, type FontFamilyEntry } from "../dialogs/fontDialog.ts";
import { followDocFonts, ownFontTexts } from "../../core/model/docFont.ts";
import { DEFAULT_FAMILIES, EXTRA_FAMILIES, docFamilies, familiesKey, type ExtraFamily } from "../../core/text/fonts.ts";
import { render } from "../app/chrome.ts";
import { $, edit, flash, fonts, objects, sel, sync, vscode } from "../app/context.ts";
import { normalize } from "../app/document.ts";
import { closeEditor, editor } from "./text.ts";

/** Polices du document (J12) et police d'une zone de texte (J15). */

/** Polices du document (J12) : couple de familles chargé, et dernier demandé à l'hôte. */
export let fontsLoaded = familiesKey(DEFAULT_FAMILIES), fontsRequested = fontsLoaded;
export let fontList: FontFamilyEntry[] | null = null, fontDialogWanted = false;


/* ---------- Polices du document (J12) ---------- */

/**
 * Police d'une zone de texte (J15) : la police du document, ou l'une des 3 polices supplémentaires (`meta.fonts.extra`,
 * emplacements x1 à x3). Un emplacement que plus aucune zone n'utilise est réemployé.
 */
export function setTextFont(name: string): void {
  const doc = sync.doc;
  if (!doc) return;
  const n = name.trim(), fam = docFamilies(doc);
  const canon = (fontList ?? []).find(f => f.name.toLowerCase() === n.toLowerCase())?.name ?? n;
  let ok = true;
  edit(d => {
    let slot: ExtraFamily | undefined;
    if (n && canon.toLowerCase() !== fam.sans.toLowerCase()) {
      const extra = [...(d.meta.fonts?.extra ?? [])];
      let i = extra.findIndex(e => e.toLowerCase() === canon.toLowerCase());
      if (i < 0) {
        const used = new Set(Object.values(d.objects).filter(o => o.type === "text" && !sel.ids.includes(o.id)).map(o => (o.style as { font?: string }).font));
        i = extra.length < 3 ? extra.length : EXTRA_FAMILIES.findIndex(x => !used.has(x));
        if (i < 0) { ok = false; return; }
        extra[i] = canon;
      }
      d.meta.fonts = { ...d.meta.fonts, extra };
      slot = EXTRA_FAMILIES[i];
    }
    for (const id of sel.ids) {
      const o = d.objects[id];
      if (o?.type !== "text") continue;
      const { font: _f, ...rest } = o.style as Record<string, unknown>;
      o.style = slot ? { ...rest, font: slot } : rest;
      o.h = layoutTextObject(o, fonts!).height;
    }
  });
  if (!ok) flash("3 polices supplémentaires au plus.");
}

/**
 * Emplacement d'une police supplémentaire pour une nouvelle zone de texte, et liste à enregistrer avec elle ; null : c'est
 * la police du document, ou les 3 emplacements servent déjà.
 */
export function fontSlot(d: SpecDocument, name: string): { slot: ExtraFamily; extra: string[] } | null {
  if (name.toLowerCase() === docFamilies(d).sans.toLowerCase()) return null;
  const extra = [...(d.meta.fonts?.extra ?? [])];
  let i = extra.findIndex(e => e.toLowerCase() === name.toLowerCase());
  if (i < 0) {
    const used = new Set(Object.values(d.objects).filter(o => o.type === "text").map(o => (o.style as { font?: string }).font));
    i = extra.length < 3 ? extra.length : EXTRA_FAMILIES.findIndex(x => !used.has(x));
    if (i < 0) return null;
    extra[i] = name;
  }
  return { slot: EXTRA_FAMILIES[i]!, extra };
}

/**
 * Polices chargées avant que le document ne les demande : le texte qui les emploie est mesuré juste.
 * `releaseFonts` une fois le document modifié (ou l'action abandonnée).
 */
type DocFonts = NonNullable<SpecDocument["meta"]["fonts"]>;
let ahead: DocFonts | null = null;
let loaded: (() => void)[] = [];

export async function loadFonts(f: DocFonts): Promise<void> {
  if (!sync.doc) return;
  ahead = { ...sync.doc.meta.fonts, ...f };
  checkFonts(sync.doc);
  if (fontsLoaded !== fontsRequested) await Promise.race([new Promise<void>(res => loaded.push(res)), new Promise(res => setTimeout(res, 5000))]);
}
export function releaseFonts(): void { ahead = null; }

/** Le document demande d'autres familles que celles chargées : l'hôte envoie leurs octets (message « fonts »). */
export function checkFonts(doc: SpecDocument): void {
  const own = ahead ?? doc.meta.fonts;
  const want = docFamilies({ meta: { ...(own ? { fonts: own } : {}) } }), key = familiesKey(want);
  if (key === fontsRequested) return;
  fontsRequested = key;
  vscode.postMessage({ type: "needFonts", sans: want.sans, mono: want.mono, extra: own?.extra ?? [] });
}

export function openFonts(): void {
  fontDialogWanted = true;
  if (fontList) showFontDialog();
  vscode.postMessage({ type: "listFonts" }); // liste relue à chaque ouverture (police installée entre-temps)
}

export function showFontDialog(): void {
  const doc = sync.doc;
  fontDialogWanted = false;
  if (!doc) return;
  const own = ownFontTexts(doc).length, texts = Object.values(doc.objects).filter(o => o.type === "text").length;
  openFontDialog($("#docbtn"), docFamilies(doc), fontList, { n: own, on: own * 2 > texts }, f => {
    edit(d => {
      if (f.all) followDocFonts(d, name => fontList?.find(x => x.name === name)?.mono ?? /mono|courier|consol/i.test(name));
      const sans = f.sans !== DEFAULT_FAMILIES.sans ? f.sans : undefined, mono = f.mono !== DEFAULT_FAMILIES.mono ? f.mono : undefined;
      const extra = d.meta.fonts?.extra;
      if (!sans && !mono && !extra?.length) delete d.meta.fonts;
      else d.meta.fonts = { ...(sans ? { sans } : {}), ...(mono ? { mono } : {}), ...(extra?.length ? { extra } : {}) };
    });
    flash(`Polices : ${f.sans}, ${f.mono}.`);
  });
}

export async function applyFonts(m: Extract<HostMessage, { type: "fonts" }>): Promise<void> {
  if (!fonts || m.key !== fontsRequested) return; // réponse périmée : un autre choix a suivi
  await swapFonts(fonts, m.fonts);
  fontsLoaded = m.key;
  objects.clear();
  if (editor) closeEditor(true);
  sync.flush();
  // Hauteurs des textes, tableaux, blocs… remesurées avec les nouvelles polices (sans étape d'annulation).
  sync.setNormalizer(normalize);
  render();
  for (const f of loaded.splice(0)) f();
  if (m.missing.length) flash(`${m.missing.join(", ")} introuvable, ou pas à chasse fixe pour le code : police embarquée utilisée.`);
}


/** Liste des familles de la machine reçue de l'hôte ; ouvre la fenêtre si elle l'attendait. */
export function onFontList(list: FontFamilyEntry[]): void {
  fontList = list;
  if (fontDialogWanted) showFontDialog();
}
