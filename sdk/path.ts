/**
 * Chemins de fichiers dans la WebView (pas de `node:path`). Fonctionne avec les chemins Windows (`C:\a\b`) et POSIX
 * (`/a/b`) ; le séparateur du chemin d'origine est conservé.
 */

const SPLIT = /[\\/]+/;
const sepOf = (p: string): string => (p.includes("\\") || /^[a-zA-Z]:/.test(p) ? "\\" : "/");
const isWin = (p: string): boolean => /^[a-zA-Z]:/.test(p) || p.startsWith("\\\\");

export function basename(p: string): string {
  const parts = p.split(SPLIT).filter(Boolean);
  return parts[parts.length - 1] ?? "";
}

export function dirname(p: string): string {
  const i = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
  if (i < 0) return ".";
  if (i === 0) return p[0]!;
  const d = p.slice(0, i);
  return /^[a-zA-Z]:$/.test(d) ? d + "\\" : d;
}

/** Extension en minuscules, point compris (`.png`), ou "". */
export function extname(p: string): string {
  const b = basename(p), i = b.lastIndexOf(".");
  return i > 0 ? b.slice(i).toLowerCase() : "";
}

/** Normalise `.` et `..`. La racine d'un chemin virtuel (`web:/<volume>`) n'est jamais remontée. */
export function normalize(p: string): string {
  const sep = sepOf(p);
  const unc = p.startsWith("\\\\") || p.startsWith("//");
  const abs = unc || /^[\\/]/.test(p);
  const out: string[] = [];
  const floor = p.startsWith("web:") ? 2 : 0;
  for (const part of p.split(SPLIT)) {
    if (!part || part === ".") continue;
    if (part === ".." && out.length > floor && out[out.length - 1] !== ".." && !/^[a-zA-Z]:$/.test(out[out.length - 1]!)) out.pop();
    else out.push(part);
  }
  const body = out.join(sep);
  return unc ? sep + sep + body : abs ? sep + body : /^[a-zA-Z]:$/.test(body) ? body + sep : body;
}

export function join(base: string, ...parts: string[]): string {
  const sep = sepOf(base);
  return normalize([base, ...parts].join(sep));
}

/** `rel` (séparateurs / ou \) résolu par rapport au dossier `dir`, sauf s'il est déjà absolu. */
export function resolve(dir: string, rel: string): string {
  if (/^[a-zA-Z]:[\\/]/.test(rel) || /^[\\/]/.test(rel)) return normalize(rel);
  return join(dir, rel);
}

/** Chemin relatif de `from` (dossier) vers `to`, séparateur `/` (format stocké dans les documents). */
export function relative(from: string, to: string): string {
  const win = isWin(from) || isWin(to);
  const eq = (a: string, b: string) => (win ? a.toLowerCase() === b.toLowerCase() : a === b);
  const a = normalize(from).split(SPLIT).filter(Boolean), b = normalize(to).split(SPLIT).filter(Boolean);
  let i = 0;
  while (i < a.length && i < b.length && eq(a[i]!, b[i]!)) i++;
  if (i === 0 && win) return b.join("/"); // autre lecteur : chemin absolu
  return [...Array(a.length - i).fill(".."), ...b.slice(i)].join("/");
}

/** Deux chemins désignent-ils le même fichier ? (casse ignorée sous Windows) */
export function samePath(a: string, b: string): boolean {
  const x = normalize(a), y = normalize(b);
  return isWin(x) ? x.toLowerCase() === y.toLowerCase() : x === y;
}
