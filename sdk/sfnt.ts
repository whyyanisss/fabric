import type { FaceFile } from "./platform/types.ts";

/**
 * Nom, graisse et style d'une police TrueType / OpenType, en ne lisant que son répertoire et trois tables (`name`,
 * `OS/2`, `post`). Mêmes règles que `export/fontScan.ts` de SPEC et `src-tauri/src/fonts.rs`, pour le navigateur.
 * Null : format non pris en charge (collection .ttc, WOFF…) ou fichier illisible.
 */
export async function readFace(file: Blob): Promise<Omit<FaceFile, "path"> | null> {
  const view = async (start: number, length: number) => new DataView(await file.slice(start, start + length).arrayBuffer());
  try {
    const head = await view(0, 12);
    const tag = head.getUint32(0);
    if (tag !== 0x00010000 && tag !== 0x4f54544f /* OTTO */ && tag !== 0x74727565 /* true */) return null;
    const n = head.getUint16(4), dir = await view(12, n * 16);
    const tables = new Map<string, { offset: number; length: number }>();
    for (let i = 0; i < n; i++) {
      const o = i * 16;
      const name = String.fromCharCode(dir.getUint8(o), dir.getUint8(o + 1), dir.getUint8(o + 2), dir.getUint8(o + 3));
      tables.set(name, { offset: dir.getUint32(o + 8), length: dir.getUint32(o + 12) });
    }
    const table = async (t: string) => {
      const r = tables.get(t);
      return r && r.length <= 4_000_000 ? view(r.offset, r.length) : null;
    };
    const name = await table("name");
    if (!name) return null;
    const names = readNames(name);
    const family = (names.get(16) ?? names.get(1) ?? "").trim();
    if (!family) return null;
    const style = (names.get(17) ?? names.get(2) ?? "Regular").trim();
    const os2 = await table("OS/2"), post = await table("post");
    let weight = os2 && os2.byteLength >= 6 ? os2.getUint16(4) : 0;
    let italic = !!os2 && os2.byteLength >= 64 && (os2.getUint16(62) & 0x201) !== 0;
    if (!weight || weight > 1000) weight = /black|heavy/i.test(style) ? 900 : /extra ?bold/i.test(style) ? 800 : /semi ?bold|demi/i.test(style) ? 600 : /bold/i.test(style) ? 700 : /medium/i.test(style) ? 500 : /light/i.test(style) ? 300 : 400;
    if (/italic|oblique/i.test(style)) italic = true;
    const mono = !!post && post.byteLength >= 16 && post.getUint32(12) !== 0;
    return { family, style, weight, italic, mono, variable: tables.has("fvar") };
  } catch {
    return null;
  }
}

/** Table `name` : premier nom de chaque identifiant, Windows anglais d'abord, puis Windows, puis Mac Roman. */
function readNames(b: DataView): Map<number, string> {
  const count = b.getUint16(2), strings = b.getUint16(4);
  const rank = new Map<number, number>(), out = new Map<number, string>();
  for (let i = 0; i < count; i++) {
    const o = 6 + i * 12;
    if (o + 12 > b.byteLength) break;
    const platform = b.getUint16(o), lang = b.getUint16(o + 4), id = b.getUint16(o + 6);
    const length = b.getUint16(o + 8), at = strings + b.getUint16(o + 10);
    if (![1, 2, 16, 17].includes(id) || at + length > b.byteLength) continue;
    const r = platform === 3 ? (lang === 0x409 ? 3 : 2) : platform === 1 && lang === 0 ? 1 : 0;
    if (!r || r <= (rank.get(id) ?? 0)) continue;
    const raw = new Uint8Array(b.buffer, b.byteOffset + at, length);
    out.set(id, new TextDecoder(platform === 3 ? "utf-16be" : "windows-1252").decode(raw));
    rank.set(id, r);
  }
  return out;
}
