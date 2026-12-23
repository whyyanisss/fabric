import fontkit from "@pdf-lib/fontkit";
import { normalizePath } from "../../core/geometry/paths.ts";
import { CSS_FAMILY, FONT_FACES, FONT_FEATURES, FONT_KEYS, fontEpoch, fontkitMetrics, pickFont, type FontKey, type FontMetrics, type FontPayload, type FontSet } from "../../core/text/fonts.ts";

/**
 * Polices de la webview. Les octets sont écrits DANS la page par l'hôte (`<script type="application/json"
 * id="spec-fonts">`, base64) : aucune requête réseau, et les MÊMES octets servent à l'affichage (FontFace) et à la
 * mesure (fontkit) — c'est ce qui garantit que l'écran et le moteur de mise en page voient les mêmes glyphes.
 *
 * Mémoire : chaque FICHIER est décodé et analysé une seule fois, quel que soit le nombre de styles qui l'utilisent.
 * Un emplacement de police supplémentaire (x1…x3) resté à la police par défaut ne charge rien : la pile CSS « SPEC X1, SPEC
 * Sans » retombe sur la police du texte, et sa mesure est celle du texte.
 */
const faces = new Map<FontKey, FontFace>();

/** Fichier du texte demi-gras en cours, pour les pages de garde qui dessinent des lettres. */
let titleFile: Uint8Array | null = null;

interface Outliner { unitsPerEm: number; layout(t: string, f: Record<string, boolean>): { glyphs: { path: { toSVG(): string } }[]; positions: { xAdvance: number; xOffset: number; yOffset: number }[] } }

/** Contours d'un titre (mm, posé en (0, 0) sur sa ligne de base), avec les avances de la mise en page. */
export function titleOutline(): ((text: string, size: number) => string) | undefined {
  if (!titleFile) return undefined;
  const font = fontkit.create(titleFile) as unknown as Outliner;
  return (text, size) => {
    const run = font.layout(text, { ...FONT_FEATURES }), k = size / font.unitsPerEm;
    let x = 0, d = "";
    run.glyphs.forEach((g, i) => {
      const p = run.positions[i]!, glyph = g.path.toSVG();
      // Repère de la police : y vers le haut → y vers le bas de l'écran.
      if (glyph) d += normalizePath(glyph, [k, 0, 0, -k, (x + p.xOffset) * k, -p.yOffset * k]);
      x += p.xAdvance;
    });
    return d;
  };
}

async function install(set: FontSet, payload: FontPayload): Promise<void> {
  const bytes = new Map<string, Uint8Array<ArrayBuffer>>(), metrics = new Map<string, FontMetrics>();
  const fileOf = (k: FontKey) => payload.keys[k];
  const get = (id: string) => {
    let b = bytes.get(id);
    if (!b) { b = decode(payload.files[id] ?? ""); bytes.set(id, b); }
    return b;
  };
  titleFile = get(fileOf("sans-semibold"));
  const fresh = new Map<FontKey, FontFace | null>();
  const next = {} as FontSet;
  await Promise.all(FONT_KEYS.map(async k => {
    const info = FONT_FACES[k], id = fileOf(k);
    let m = metrics.get(id);
    if (!m) { m = fontkitMetrics(fontkit.create(get(id)) as never); metrics.set(id, m); }
    next[k] = m;
    // Emplacement supplémentaire identique au style correspondant du texte : pas de FontFace (repli CSS).
    if (info.family !== "sans" && info.family !== "mono" && id === fileOf(pickFont("sans", info.weight, info.italic))) { fresh.set(k, null); return; }
    const face = new FontFace(CSS_FAMILY[info.family], get(id), { weight: String(info.weight), style: info.italic ? "italic" : "normal" });
    fresh.set(k, await face.load());
  }));
  // Remplacement d'un seul coup, une fois tout chargé : jamais d'écran à moitié dans l'ancienne police.
  for (const [k, f] of fresh) {
    const old = faces.get(k);
    if (old) document.fonts.delete(old);
    if (f) { document.fonts.add(f); faces.set(k, f); } else faces.delete(k);
  }
  Object.assign(set, next);
}

export async function loadFonts(): Promise<FontSet> {
  const el = document.getElementById("spec-fonts");
  if (!el?.textContent) throw new Error("polices absentes de la page");
  const set = {} as FontSet;
  await install(set, JSON.parse(el.textContent) as FontPayload);
  el.remove(); // base64 inutile une fois décodé
  return set;
}

/**
 * Remplace les polices EN PLACE (toutes les références au FontSet restent valables) et incrémente la génération :
 * les mises en page mémorisées sont recalculées.
 */
export async function swapFonts(set: FontSet, payload: FontPayload): Promise<void> {
  await install(set, payload);
  fontEpoch.n++;
}

function decode(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
