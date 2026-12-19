/**
 * Ports des fichiers de version 1. Leur place dépendait de la taille du bloc par crans (grille de 5, 2,5 ou 1 mm), et
 * un port déplacé à la main était noté en millimètres (`at`). Depuis la version 2 un port garde sa FRACTION du côté
 * (`t`) : à l'ouverture d'un ancien fichier, ceux qui changeraient de place reçoivent la fraction de leur place
 * d'origine, pour que le dessin reste le même. Ne sert qu'à la lecture : ne pas modifier l'ancien calcul.
 */
import { PITCH, portFraction } from "../blocks/blocks.ts";

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);

const snapNear = (v: number) => Math.round(v / PITCH) * PITCH;

function symmetric(n: number, len: number): number[] {
  const s = (n - 1) * 2 * PITCH + 2 * PITCH <= len ? 2 * PITCH : PITCH;
  return Array.from({ length: n }, (_, i) => snapNear(len / 2 + (i - (n - 1) / 2) * s));
}

function symmetricLen(n: number): number {
  const need = n % 2 === 0 ? n * 2 * PITCH : (n - 1) * PITCH + 2 * PITCH;
  return Math.ceil(need / (2 * PITCH)) * 2 * PITCH;
}

function evenAt(n: number, len: number, step: number): number[] | null {
  const G = len / (n + 1), unit = n % 2 === 0 ? 2 * step : step;
  const g = Math.max(unit, Math.round(G / unit) * unit), c = Math.round(len / 2 / step) * step;
  const s = Array.from({ length: n }, (_, i) => c + (i - (n - 1) / 2) * g);
  return s.every(v => v > 1e-6 && v < len - 1e-6) ? s.map(v => Math.round(v * 100) / 100) : null;
}

function even(n: number, len: number, nMax: number): number[] {
  for (const step of [PITCH, 2.5, 1]) {
    if (!evenAt(Math.max(n, nMax), len, step)) continue;
    const s = evenAt(n, len, step);
    if (s) return s;
  }
  return Array.from({ length: n }, (_, i) => Math.round((((i + 1) * len) / (n + 1)) * 100) / 100);
}

const OPPOSITE: Record<string, string> = { left: "right", right: "left", top: "bottom", bottom: "top" };

/** Met un bloc de version 1 au format 2 (sur place). `freeze` faux : seules les positions `at` sont converties. */
export function upgradeBlockPorts(o: unknown, freeze = true): void {
  if (!isObj(o) || o.type !== "block" || !isObj(o.props) || o.props.symbol !== undefined || !Array.isArray(o.props.ports)) return;
  const ports = o.props.ports.filter(isObj);
  const count = (side: unknown) => ports.filter(p => p.side === side).length;
  for (const side of ["left", "right", "top", "bottom"]) {
    const list = ports.filter(p => p.side === side), n = list.length;
    const len = Number(side === "left" || side === "right" ? o.h : o.w);
    if (!n || !(len > 0)) continue;
    const na = count(side), nb = count(OPPOSITE[side]);
    const need = Math.max(symmetricLen(na), nb ? symmetricLen(nb) : 0);
    const auto = len >= need - 1e-6 ? symmetric(n, len) : even(n, len, Math.max(na, nb));
    list.forEach((p, i) => {
      const at = typeof p.at === "number" ? Math.max(0, Math.min(len, p.at)) : null;
      const old = at ?? auto[i]!;
      delete p.at;
      if (at !== null || (freeze && Math.abs(old - portFraction(i, n) * len) > 0.005))
        p.t = Math.max(0, Math.min(1, Math.round((old / len) * 1e6) / 1e6));
    });
  }
}

/** Document de version 1 → 2 : blocs de la page, et ceux des composants composites (définitions et instances). */
export function upgradeDocumentPorts(doc: Obj): Obj {
  const visit = (o: unknown) => {
    upgradeBlockPorts(o);
    if (isObj(o) && o.type === "instance" && isObj(o.props) && Array.isArray(o.props.objects)) o.props.objects.forEach(visit);
  };
  if (isObj(doc.objects)) Object.values(doc.objects).forEach(visit);
  if (isObj(doc.components)) for (const c of Object.values(doc.components))
    if (isObj(c) && isObj(c.composite) && Array.isArray(c.composite.objects)) c.composite.objects.forEach(visit);
  doc.version = 2;
  return doc;
}
