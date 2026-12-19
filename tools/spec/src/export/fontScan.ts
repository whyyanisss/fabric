import { closeSync, openSync, readFileSync, readSync, readdirSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { homedir, platform } from "node:os";
import { inflateSync } from "node:zlib";
import { FONT_KEYS, chooseFaces, type Family, type FontKey } from "../core/text/fonts.ts";

/**
 * Polices de la machine et du dossier du document (jalon J12). On ne lit que l'en-tête des fichiers (tables `name`,
 * `OS/2`, `post`) : quelques Ko par fichier, une analyse complète de C:\Windows\Fonts prend moins d'une seconde.
 *
 * Sont écartées : les collections (.ttc, que pdf-lib ne sait pas incorporer), le WOFF2, et les polices VARIABLES —
 * le navigateur appliquerait l'axe de graisse alors que la mesure et le PDF utilisent l'instance par défaut :
 * les retours à la ligne ne seraient plus les mêmes à l'écran et dans le PDF.
 */

export interface FaceFile {
  path: string;
  family: string;
  style: string;
  weight: number;
  italic: boolean;
  /** Chasse fixe (table `post`). */
  mono: boolean;
  variable: boolean;
}

export interface FamilyInfo {
  name: string;
  faces: FaceFile[];
  mono: boolean;
}

/** Dossiers de polices du système et de l'utilisateur. */
export function systemFontDirs(): string[] {
  const home = homedir();
  switch (platform()) {
    case "win32": {
      const win = process.env.WINDIR ?? "C:\\Windows", local = process.env.LOCALAPPDATA ?? join(home, "AppData", "Local");
      return [join(win, "Fonts"), join(local, "Microsoft", "Windows", "Fonts")];
    }
    case "darwin":
      return ["/System/Library/Fonts", "/Library/Fonts", join(home, "Library", "Fonts")];
    default:
      return ["/usr/share/fonts", "/usr/local/share/fonts", join(home, ".local", "share", "fonts"), join(home, ".fonts")];
  }
}

const EXT = new Set([".ttf", ".otf", ".woff"]);

/** Fichiers de police d'une liste de dossiers (sous-dossiers compris, profondeur limitée). */
export function fontFiles(dirs: string[], depth = 4): string[] {
  const out: string[] = [];
  const walk = (d: string, n: number) => {
    let names: string[];
    try { names = readdirSync(d); } catch { return; }
    for (const name of names) {
      const p = join(d, name);
      if (EXT.has(extname(name).toLowerCase())) out.push(p);
      else if (n > 0 && !name.includes(".")) { try { if (statSync(p).isDirectory()) walk(p, n - 1); } catch { /* inaccessible */ } }
    }
  };
  for (const d of dirs) walk(d, depth);
  return out;
}

/** Familles trouvées (clé : nom en minuscules), polices variables exclues. */
export function scanFonts(dirs: string[]): Map<string, FamilyInfo> {
  const fams = new Map<string, FamilyInfo>();
  for (const p of fontFiles(dirs)) {
    const f = readFaceInfo(p);
    if (!f || f.variable || !f.family) continue;
    const k = f.family.toLowerCase();
    let fam = fams.get(k);
    if (!fam) { fam = { name: f.family, faces: [], mono: f.mono }; fams.set(k, fam); }
    // Même style en double (installation utilisateur + système) : le premier gagne.
    if (!fam.faces.some(x => x.weight === f.weight && x.italic === f.italic)) fam.faces.push(f);
  }
  return fams;
}

/* ---------- Lecture de l'en-tête sfnt / WOFF ---------- */

interface TableRef { offset: number; length: number; compLength: number }

function readAt(fd: number, offset: number, length: number): Buffer {
  const b = Buffer.alloc(length);
  const n = readSync(fd, b, 0, length, offset);
  return n === length ? b : b.subarray(0, n);
}

/** Nom, style, graisse et italique d'un fichier (.ttf, .otf, .woff), ou null s'il n'est pas lisible. */
export function readFaceInfo(path: string): FaceFile | null {
  let fd: number;
  try { fd = openSync(path, "r"); } catch { return null; }
  try {
    const head = readAt(fd, 0, 12);
    if (head.length < 12) return null;
    const tag = head.toString("latin1", 0, 4);
    const woff = tag === "wOFF";
    if (!woff && tag !== "OTTO" && tag !== "true" && head.readUInt32BE(0) !== 0x00010000) return null;
    const tables = new Map<string, TableRef>();
    if (woff) {
      const h = readAt(fd, 0, 44), n = h.readUInt16BE(12), dir = readAt(fd, 44, n * 20);
      for (let i = 0; i < n; i++) {
        const o = i * 20;
        tables.set(dir.toString("latin1", o, o + 4), { offset: dir.readUInt32BE(o + 4), compLength: dir.readUInt32BE(o + 8), length: dir.readUInt32BE(o + 12) });
      }
    } else {
      const n = head.readUInt16BE(4), dir = readAt(fd, 12, n * 16);
      for (let i = 0; i < n; i++) {
        const o = i * 16, length = dir.readUInt32BE(o + 12);
        tables.set(dir.toString("latin1", o, o + 4), { offset: dir.readUInt32BE(o + 8), length, compLength: length });
      }
    }
    const table = (t: string): Buffer | null => {
      const r = tables.get(t);
      if (!r || r.length > 4_000_000) return null;
      const raw = readAt(fd, r.offset, r.compLength);
      return woff && r.compLength < r.length ? inflateSync(raw) : raw;
    };
    const name = table("name");
    if (!name) return null;
    const names = readNames(name);
    const family = (names.get(16) ?? names.get(1) ?? "").trim();
    const style = (names.get(17) ?? names.get(2) ?? "Regular").trim();
    const os2 = table("OS/2"), post = table("post");
    let weight = os2 && os2.length >= 6 ? os2.readUInt16BE(4) : 0;
    let italic = os2 && os2.length >= 64 ? (os2.readUInt16BE(62) & 0x201) !== 0 : false;
    if (!weight || weight > 1000) weight = /black|heavy/i.test(style) ? 900 : /extra ?bold/i.test(style) ? 800 : /semi ?bold|demi/i.test(style) ? 600 : /bold/i.test(style) ? 700 : /medium/i.test(style) ? 500 : /light/i.test(style) ? 300 : 400;
    if (/italic|oblique/i.test(style)) italic = true;
    const mono = !!post && post.length >= 16 && post.readUInt32BE(12) !== 0;
    return { path, family, style, weight, italic, mono, variable: tables.has("fvar") };
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

/** Table `name` : premier nom de chaque identifiant, Windows anglais d'abord, puis Windows, puis Mac Roman. */
function readNames(b: Buffer): Map<number, string> {
  const count = b.readUInt16BE(2), strings = b.readUInt16BE(4);
  const rank = new Map<number, number>(), out = new Map<number, string>();
  for (let i = 0; i < count; i++) {
    const o = 6 + i * 12;
    if (o + 12 > b.length) break;
    const platformId = b.readUInt16BE(o), lang = b.readUInt16BE(o + 4), id = b.readUInt16BE(o + 6);
    const len = b.readUInt16BE(o + 8), off = strings + b.readUInt16BE(o + 10);
    if (![1, 2, 4, 16, 17].includes(id) || off + len > b.length) continue;
    const r = platformId === 3 ? (lang === 0x409 ? 3 : 2) : platformId === 1 && lang === 0 ? 1 : 0;
    if (!r || r <= (rank.get(id) ?? 0)) continue;
    const raw = b.subarray(off, off + len);
    out.set(id, platformId === 3 ? utf16be(raw) : raw.toString("latin1"));
    rank.set(id, r);
  }
  return out;
}

function utf16be(b: Buffer): string {
  let s = "";
  for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(b.readUInt16BE(i));
  return s;
}

/* ---------- Octets d'une famille ---------- */

/**
 * Octets des clés d'une famille (`sans` : 6 clés, `mono` : 4), d'après les fichiers trouvés. Null si la famille est
 * introuvable : l'appelant garde alors les polices embarquées. Le WOFF est décompressé (pdf-lib et resvg veulent du
 * TrueType / OpenType brut).
 */
export function familyBytes(fam: FamilyInfo | undefined, family: Family, read: (p: string) => Uint8Array = cachedRead): Partial<Record<FontKey, Uint8Array>> | null {
  if (!fam?.faces.length) return null;
  const chosen = chooseFaces(fam.faces, family);
  if (!Object.keys(chosen).length) return null;
  const out: Partial<Record<FontKey, Uint8Array>> = {};
  for (const k of FONT_KEYS) { const f = chosen[k]; if (f) out[k] = read(f.path); }
  return out;
}

const bytesCache = new Map<string, Uint8Array>();
function cachedRead(p: string): Uint8Array {
  let b = bytesCache.get(p);
  if (!b) {
    b = sfntFromWoff(new Uint8Array(readFileSync(p)));
    if (bytesCache.size > 40) bytesCache.delete(bytesCache.keys().next().value!);
    bytesCache.set(p, b);
  }
  return b;
}

/** WOFF 1 → sfnt (tables décompressées, alignées sur 4 octets). Les autres formats sont rendus tels quels. */
export function sfntFromWoff(bytes: Uint8Array): Uint8Array {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (b.length < 44 || b.toString("latin1", 0, 4) !== "wOFF") return bytes;
  const flavor = b.readUInt32BE(4), n = b.readUInt16BE(12);
  const tables: { tag: Buffer; checksum: number; data: Buffer }[] = [];
  for (let i = 0; i < n; i++) {
    const o = 44 + i * 20, off = b.readUInt32BE(o + 4), comp = b.readUInt32BE(o + 8), orig = b.readUInt32BE(o + 12);
    const raw = b.subarray(off, off + comp);
    tables.push({ tag: b.subarray(o, o + 4), checksum: b.readUInt32BE(o + 16), data: comp < orig ? inflateSync(raw) : raw });
  }
  let pow = 1, log = 0;
  while (pow * 2 <= n) { pow *= 2; log++; }
  const headLen = 12 + n * 16;
  const total = headLen + tables.reduce((s, t) => s + ((t.data.length + 3) & ~3), 0);
  const out = Buffer.alloc(total);
  out.writeUInt32BE(flavor, 0); out.writeUInt16BE(n, 4); out.writeUInt16BE(pow * 16, 6); out.writeUInt16BE(log, 8); out.writeUInt16BE(n * 16 - pow * 16, 10);
  let at = headLen;
  tables.forEach((t, i) => {
    const o = 12 + i * 16;
    t.tag.copy(out, o); out.writeUInt32BE(t.checksum, o + 4); out.writeUInt32BE(at, o + 8); out.writeUInt32BE(t.data.length, o + 12);
    t.data.copy(out, at);
    at += (t.data.length + 3) & ~3;
  });
  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
}
