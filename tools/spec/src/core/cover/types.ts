import type { Palette } from "./paint.ts";

export const SCHOOL = "Master SESI, Sorbonne Université";

export interface CoverInfo { title: string; subtitle?: string; author: string; date: string; seed: number; /** Type de document ; encadrant et version : « Tranche », absents si vides. */ kind?: string; supervisor?: string; version?: string; /** Absente : celle du modèle. */ palette?: string; /** Contours d'un texte gras, posé en (0, 0) sur sa ligne de base (mm) : « Verre » les déforme. */ outline?: (text: string, size: number) => string }

export interface Line {
  /** Point de départ (ou milieu, ou fin, selon `align`) de la première ligne de base, en mm. */
  x: number; y: number;
  /** Corps en mm. */
  mm: number;
  text: string;
  color?: string;
  align?: "left" | "center" | "right";
  /** Texte vertical, lu de bas en haut. */
  up?: boolean;
  /** Largeur maximale (mm) ; le corps est réduit pour tenir en `rows` lignes. */
  max?: number;
  rows?: number;
  bold?: boolean;
  /** `y` est la ligne de base de la dernière ligne : un titre de deux lignes grandit vers le haut. */
  bottom?: boolean;
  /** Interligne serré des grands titres (aspect H1). */
  tight?: boolean;
}

export interface Design { art: string; lines: Line[] }

export interface CoverModel { id: string; label: string; /** Palette proposée par défaut. */ palette: string; design(info: CoverInfo, palette: Palette): Design }

/** Où poser les textes d'une page de garde, et avec quelles couleurs. */
interface Layout {
  /** En-tête (établissement) et texte principal. */
  head: string; ink: string;
  /** Ligne de base du bas du titre, du sous-titre et du bas de page (auteur, date). */
  title: number; sub: number; foot: number;
  mm: number; max?: number;
  /** Colonne de la date ; par défaut au bord droit. */
  date?: number;
}

/** Les mentions d'une page de garde, dans le même ordre de lecture pour tous les modèles. */
export function texts({ title, subtitle, author, date, kind }: CoverInfo, l: Layout): Line[] {
  const max = l.max ?? 184, right = l.date === undefined;
  return [
    { x: 13, y: 17, mm: 4, text: SCHOOL, color: l.head, bold: true },
    /* Le type de document se pose juste au-dessus du titre, d’une ou deux lignes (estimation). */
    { x: 13, y: l.title - l.mm * (title.length * l.mm * .52 <= max ? 1.15 : 2.6), mm: 4.4, text: kind || "Rapport de projet", color: l.ink, bold: true },
    { x: 13, y: l.title, mm: l.mm, text: title, color: l.ink, max, rows: 2, bold: true, bottom: true },
    { x: 13, y: l.sub, mm: 5, text: subtitle || "Sous-titre ou sujet du projet", color: l.ink, max, rows: 1 },
    { x: 13, y: l.foot, mm: 3.2, text: "Auteur", color: l.ink, bold: true },
    { x: 13, y: l.foot + 7, mm: 4, text: author, color: l.ink },
    { x: l.date ?? 197, y: l.foot, mm: 3.2, text: "Date", color: l.ink, bold: true, align: right ? "right" : "left" },
    { x: l.date ?? 197, y: l.foot + 7, mm: 4, text: date, color: l.ink, align: right ? "right" : "left" }
  ];
}
