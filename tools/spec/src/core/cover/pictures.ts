/**
 * Modèles « à image » : les illustrations de l'utilisateur, chacune avec sa composition (débord, lignes prolongées,
 * titre posé là où regarde le personnage). Les images ne sont pas dans le dépôt : la construction les lit dans
 * `data/couvertures/` (voir `build.mjs`) ; un nom sans composition reçoit la mise en page simple.
 */

import { H, W } from "./paint.ts";
import { SCHOOL, type CoverInfo, type CoverModel, type Design, type Line } from "./types.ts";

export interface CoverPicture { name: string; /** URL `data:` d'une image JPEG ou PNG (le PDF ne lit pas le WebP). */ data: string }

const n = (v: number) => Math.round(v * 100) / 100;
const paper = `<path fill="#ffffff" d="M0 0h${W}v${H}H0z"/>`;
const sub = (i: CoverInfo) => i.subtitle || "Sous-titre ou sujet du projet";
const stroke = (d: string, width: number, color = "#141414", opacity = 1) =>
  `<path fill="none" stroke="${color}" stroke-width="${n(width)}" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}" d="${d}"/>`;

/** L'image entière, de largeur `w` (mm) ; la hauteur suit ses proportions d'origine `sw × sh`. */
const img = (data: string, x: number, y: number, w: number, [sw, sh]: [number, number]) =>
  `<image href="${data}" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(w * sh / sw)}" preserveAspectRatio="xMidYMid meet"/>`;

type Compose = (data: string, info: CoverInfo) => Design;

/** Auteur et date sur une ligne, l'établissement au-dessus. */
const credits = (i: CoverInfo, x: number, y: number, color = "#141414", align: Line["align"] = "left"): Line[] => [
  { x, y, mm: 3.4, text: SCHOOL, color, align, bold: true },
  { x, y: y + 6, mm: 3.4, text: `${i.author} · ${i.date}`, color, align }
];

const simple: Compose = (data, i) => ({
  art: paper + `<image href="${data}" x="12" y="76" width="186" height="184" preserveAspectRatio="xMidYMid meet"/>`,
  lines: [
    { x: 105, y: 52, mm: 11, text: i.title, align: "center", max: 180, rows: 2, bottom: true },
    { x: 105, y: 63, mm: 4.4, text: sub(i), align: "center", max: 160, rows: 1 },
    ...credits(i, 105, 276, "#141414", "center")
  ]
});

/** Le dessin seul, petit, dans le coin en bas à droite ; les textes à l'opposé. */
const bare = (size: [number, number], w: number): Compose => (d, i) => ({
  art: paper + img(d, W - 9 - w, H - 9 - w * size[1] / size[0], w, size),
  lines: [
    { x: 14, y: 36, mm: 20, text: i.title, bold: true, max: 182, rows: 3 },
    { x: 14, y: 96, mm: 7, text: sub(i), max: 182, rows: 1 },
    { x: 14, y: 274, mm: 5, text: SCHOOL, bold: true },
    { x: 14, y: 284, mm: 5, text: `${i.author} · ${i.date}` }
  ]
});

const COMPOSITIONS: Record<string, Compose> = {
  /* L'ours déborde en bas et à droite ; le titre tient au-dessus de ses oreilles. */
  "Ours à lunettes": (d, i) => ({
    art: paper + img(d, -2, 85, 214, [1170, 1165]),
    lines: [
      { x: 14, y: 59, mm: 21, text: i.title, color: "#7d2412", bold: true, max: 182, rows: 2, bottom: true },
      { x: 14, y: 71, mm: 4.6, text: sub(i), color: "#141414", max: 182, rows: 1 },
      ...credits(i, 46, 281, "#ffffff")
    ]
  }),
  /* La route traverse toute la page ; le scooter roule dessus, le titre part derrière lui. */
  "Scooter": (d, i) => ({
    art: paper + img(d, 14, 72, 214, [1200, 1355])
      + stroke("M-5 263C60 261.500 130 263.500 215 262", 1.6, "#2a2522")
      + stroke("M8 270h22M48 270h22M88 270h22M128 270h22M168 270h22", 1.1, "#c9c2bb"),
    lines: [
      { x: 14, y: 54, mm: 20, text: i.title, color: "#d9492b", bold: true, max: 170, rows: 3 },
      { x: 14, y: 28, mm: 4.4, text: sub(i), color: "#141414", max: 180, rows: 1 },
      ...credits(i, 14, 281)
    ]
  }),
  /* Le chien sort du coin bas droit et détourne le museau : le titre reste de son côté. */
  "Chien": (d, i) => ({
    art: paper + img(d, 4, 91, 206, [640, 640]),
    lines: [
      { x: 14, y: 36, mm: 22, text: i.title, color: "#141414", bold: true, max: 150, rows: 3 },
      { x: 197, y: 22, mm: 4.2, text: sub(i), color: "#141414", align: "right", max: 110, rows: 1 },
      ...credits(i, 14, 281)
    ]
  }),
  /* L'ours lève les yeux vers un titre immense. */
  "Grand ours": (d, i) => ({
    art: paper + img(d, 22, 70, 166, [1080, 1342]),
    lines: [
      { x: 105, y: 56, mm: 22, text: i.title, color: "#a8481a", bold: true, align: "center", max: 190, rows: 2, bottom: true },
      { x: 105, y: 67, mm: 4.6, text: sub(i), color: "#141414", align: "center", max: 180, rows: 1 },
      ...credits(i, 14, 283)
    ]
  }),
  /* Affiche d'exposition : le portrait coupé par le bas, le titre monte le long de la marge. */
  "Perle": (d, i) => ({
    art: paper + img(d, 26, 33, 206, [736, 981]),
    lines: [
      { x: 27, y: 282, mm: 17, text: i.title, color: "#23409a", bold: true, up: true, max: 255, rows: 1 },
      { x: 42, y: 20, mm: 4.6, text: sub(i), color: "#141414", max: 150, rows: 1 },
      ...credits(i, 42, 281)
    ]
  }),
  /* Tout le monde regarde en l'air : le titre est en haut, seul. */
  "Canards": (d, i) => ({
    art: paper + img(d, -2, 78, 214, [640, 641]),
    lines: [
      { x: 105, y: 54, mm: 20, text: i.title, color: "#5a3420", align: "center", max: 184, rows: 2, bottom: true },
      { x: 105, y: 66, mm: 4.4, text: sub(i), color: "#141414", align: "center", max: 180, rows: 1 },
      ...credits(i, 105, 281, "#141414", "center")
    ]
  }),
  /* Les oies continuent leur chemin : quelques-unes, reprises du dessin, descendent la page. */
  "Oies": (d, i) => {
    const goose = (x: number, y: number, w: number, flip = false) =>
      `<g transform="translate(${n(x)} ${n(y)}) scale(${n((flip ? -w : w) / 132)} ${n(w / 132)})"><svg width="132" height="88" viewBox="416 466 132 88" overflow="hidden"><use href="#oies"/></svg></g>`;
    return {
      art: paper + `<defs><image id="oies" href="${d}" width="669" height="600"/></defs>`
        + `<svg x="0" y="4" width="210" height="184.5" viewBox="0 0 669 588" overflow="hidden"><use href="#oies"/></svg>`
        + goose(118, 196, 40) + goose(62, 205, 43) + goose(150, 224, 46) + goose(92, 238, 50),
      lines: [
        { x: 197, y: 28, mm: 15, text: i.title, color: "#2c2a2d", bold: true, align: "right", max: 100, rows: 4 },
        { x: 14, y: 240, mm: 4.4, text: sub(i), color: "#141414", max: 66, rows: 2 },
        ...credits(i, 14, 281)
      ]
    };
  },
  /* La page entière est le dessin : le titre prend le ciel, à droite du lecteur. */
  "Lecteur": (d, i) => ({
    art: paper + `<image href="${d}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/>`,
    lines: [
      { x: 198, y: 34, mm: 14, text: i.title, color: "#3a1c14", bold: true, align: "right", max: 86, rows: 5 },
      { x: 198, y: 122, mm: 4.2, text: sub(i), color: "#141414", align: "right", max: 84, rows: 3 },
      ...credits(i, 198, 281, "#141414", "right")
    ]
  }),
  /* Face à face : les deux occupent toute la largeur, le titre passe au-dessus du chapeau. */
  "Pieuvre": (d, i) => ({
    art: paper + img(d, 0, 84, 210, [1199, 1181]),
    lines: [
      { x: 14, y: 40, mm: 20, text: i.title, color: "#7a3b28", bold: true, max: 182, rows: 2 },
      { x: 14, y: 82, mm: 4.4, text: sub(i), color: "#141414", max: 182, rows: 1 },
      ...credits(i, 14, 281)
    ]
  }),
  /* Il regarde vers la marge : le titre y est, et sa table file jusqu'au bord. */
  "Accoudé": (d, i) => ({
    art: paper + img(d, 24, 96, 186, [1000, 1000]) + stroke("M184 223.500C192 225 200 223 215 226", 1.3),
    lines: [
      { x: 14, y: 40, mm: 24, text: i.title, color: "#0d0d0d", bold: true, max: 150, rows: 3 },
      { x: 14, y: 270, mm: 4.6, text: sub(i), color: "#141414", max: 180, rows: 1 },
      ...credits(i, 14, 281)
    ]
  }),
  /* La table traverse la page, le titre posé dessous comme une légende. */
  "Main": (d, i) => ({
    art: paper + img(d, 0, 28, 210, [1200, 1200]) + stroke("M-5 210.500C14 212 30 211 45 211.200M175 219C188 218 200 222 215 221", 1.3),
    lines: [
      { x: 105, y: 240, mm: 19, text: i.title, color: "#0d0d0d", bold: true, align: "center", max: 184, rows: 2 },
      { x: 105, y: 22, mm: 4.6, text: sub(i), color: "#141414", align: "center", max: 180, rows: 1 },
      ...credits(i, 105, 283, "#141414", "center")
    ]
  }),
  /* Monochrome bleu nuit : le portrait déborde à droite, il baisse les yeux sur le titre. */
  "Lunettes": (d, i) => ({
    art: paper + img(d, 24, -6, 222, [1200, 1200]),
    lines: [
      { x: 14, y: 259, mm: 20, text: i.title, color: "#1b1747", bold: true, max: 182, rows: 2, bottom: true },
      { x: 14, y: 269, mm: 4.6, text: sub(i), color: "#1b1747", max: 180, rows: 1 },
      ...credits(i, 14, 281, "#1b1747")
    ]
  }),
  /* Il s'est installé sur le titre : les roulettes reposent sur les lettres. */
  "Fauteuil": (d, i) => ({
    art: paper + img(d, -3, 43, 220, [1200, 1200]),
    lines: [
      { x: 14, y: 231, mm: 30, text: i.title, color: "#141414", bold: true, max: 186, rows: 2 },
      { x: 14, y: 28, mm: 4.6, text: sub(i), color: "#141414", max: 180, rows: 1 },
      ...credits(i, 14, 281)
    ]
  }),
  /* Les petits personnages restent tels quels : c'est leur air de rien qui est drôle. */
  "Fantôme lecteur": bare([393, 445], 68),
  "Cravate": bare([389, 539], 58),
  "Cartable": bare([341, 421], 58),
  /* Affiche-réaction : titre énorme, le bureau prolongé jusqu'au bas de la page. */
  "Écran": (d, i) => ({
    art: paper + img(d, 0, 152, 210, [957, 576]) + stroke("M194.500 275V302", 2.7, "#000000"),
    lines: [
      { x: 14, y: 45, mm: 28, text: i.title, color: "#000000", bold: true, max: 186, rows: 4 },
      { x: 197, y: 150, mm: 4.8, text: sub(i), color: "#141414", align: "right", max: 100, rows: 2 },
      ...credits(i, 14, 281)
    ]
  })
};

export function pictureCover({ name, data }: CoverPicture, index: number): CoverModel {
  return { id: `image-${index}`, label: name, palette: "origine", design: info => (COMPOSITIONS[name] ?? simple)(data, info) };
}
