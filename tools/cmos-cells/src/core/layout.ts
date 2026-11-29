import { isInternal } from "./topology.ts";
import type { CellParams, Label, Layer, Layout, Row, Rules, Shape, Topology } from "./types.ts";

/**
 * F2 : placement. Cellule « standard » à une couche de métal, de haut en bas :
 *
 *   rail VDD (métal 1)                       ┐
 *   diffusion P+ dans le caisson N            │ caisson N-Well
 *   barre Y côté P                            ┘
 *   pistes d'entrée (une par entrée)          ← contacts poly des grilles, pistes vers le bord GAUCHE
 *   barre Y côté N
 *   diffusion N+
 *   rail GND (métal 1)
 *
 * Les grilles en polysilicium sont des colonnes verticales communes aux deux rangées. Les contacts reliés à un rail
 * montent (VDD) ou descendent (GND) vers lui ; ceux reliés à Y rejoignent une barre horizontale, et les deux barres
 * se rejoignent par une colonne de métal au bord DROIT (port Y). Rien ne se croise en métal : les pistes d'entrée
 * partent vers la gauche, la colonne Y est à droite de toutes les grilles.
 *
 * TGATE : les deux grilles sont distinctes (CMD sur le NMOS, CMD_bar sur le PMOS) ; elles rejoignent le bord gauche
 * par une piste en polysilicium (qui passe sous la colonne de métal du port A).
 */

interface Dim {
  c: number; cs: number; pad: number; ppad: number; mw: number; ms: number; padExt: number;
}

function dims(r: Rules, l: number): Dim {
  const t = r.transistor, c = r.layers.contact.width;
  const pad = c + 2 * t.metalOverContact, ppad = c + 2 * t.polyOverContact;
  return {
    c, cs: r.layers.contact.spacing, pad, ppad,
    mw: Math.max(r.layers.metal1.width, pad), ms: r.layers.metal1.spacing,
    padExt: Math.max(0, Math.ceil((ppad - l) / 2))
  };
}

export function generateLayout(p: CellParams, t: Topology, r: Rules): Layout {
  const T = r.transistor, d = dims(r, p.l), L = p.l, edge = r.cell.edgeMargin;
  const shapes: Shape[] = [], labels: Label[] = [];
  let seq = 0;
  const add = (layer: Layer, x: number, y: number, w: number, h: number, net?: string) => {
    if (w > 0 && h > 0) shapes.push({ id: `s${++seq}`, layer, x, y, w, h, ...(net ? { net } : {}) });
  };
  const tgate = p.type === "TGATE";
  const n = t.p.gates.length;

  /* ---------- Colonnes (x) ---------- */
  const contacted = (k: number) => !isInternal(t.p.nodes[k]!) || !isInternal(t.n.nodes[k]!);
  const colW = (k: number) => {
    if (!contacted(k)) return Math.max(r.layers.poly.spacing + 2 * d.padExt, r.layers.pdiff.width, r.layers.ndiff.width);
    if (k === 0) return T.diffOverContact + d.c + T.contactToGate;
    if (k === n) return T.contactToGate + d.c + T.diffOverContact;
    return Math.max(2 * T.contactToGate + d.c, r.layers.poly.spacing + 2 * d.padExt);
  };
  // Bord gauche : caisson autour de la diffusion P ; TGATE : place pour les plots de CMD / CMD_bar.
  const x0 = Math.max(T.wellOverDiff, edge + d.ms, tgate ? edge + d.pad + d.ms : 0);
  const nodeX: number[] = [], gateX: number[] = [];
  let x = x0;
  for (let k = 0; k <= n; k++) {
    nodeX.push(x);
    x += colW(k);
    if (k < n) { gateX.push(x); x += L; }
  }
  const diffRight = x;
  const contactX = (k: number) => (k === 0 ? nodeX[0]! + T.diffOverContact : k === n ? nodeX[k]! + T.contactToGate : nodeX[k]! + Math.floor((colW(k) - d.c) / 2));
  const yCol = diffRight + d.ms; // colonne Y (bord droit)
  const width = Math.max(yCol + d.mw + edge, diffRight + T.wellOverDiff);

  /* ---------- Rangées (y) ---------- */
  const railH = r.cell.railWidth;
  const yP = railH + r.cell.railToDiff, pBottom = yP + t.p.w;
  const strapP = pBottom + d.ms;
  const tracks = tgate ? 2 : n;
  const tracksTop = strapP + d.mw + d.ms;
  const trackY = (i: number) => tracksTop + i * (d.mw + d.ms);
  const strapN = trackY(tracks - 1) + d.mw + d.ms;
  const yN = strapN + d.mw + d.ms, nBottom = yN + t.n.w;
  const gndTop = nBottom + r.cell.railToDiff;
  const height = gndTop + railH;

  /* ---------- Rails, caisson, diffusions ---------- */
  add("metal1", 0, 0, width, railH, "VDD");
  add("metal1", 0, gndTop, width, railH, "GND");
  add("nwell", 0, 0, width, pBottom + T.wellOverDiff);
  add("pdiff", x0, yP, diffRight - x0, t.p.w);
  add("ndiff", x0, yN, diffRight - x0, t.n.w);

  /* ---------- Contacts de diffusion et liaisons ---------- */
  const yPads: number[] = [];
  const nPads: number[] = [];
  const passPad = new Map<number, { x: number; top: number }>(); // TGATE : nœud A, relié d'une rangée à l'autre
  const contacts = (row: Row, rowY: number, isP: boolean) => {
    for (let k = 0; k <= n; k++) {
      const net = row.nodes[k]!;
      if (isInternal(net)) continue;
      const avail = row.w - 2 * T.diffOverContact;
      const count = Math.max(1, Math.floor((avail + d.cs) / (d.c + d.cs)));
      const span = count * d.c + (count - 1) * d.cs;
      const cy = rowY + T.diffOverContact + Math.floor((avail - span) / 2), cx = contactX(k);
      for (let i = 0; i < count; i++) add("contact", cx, cy + i * (d.c + d.cs), d.c, d.c, net);
      const px = cx - T.metalOverContact, top = cy - T.metalOverContact, bottom = cy + span + T.metalOverContact;
      add("metal1", px, top, d.pad, bottom - top, net);
      if (net === "VDD") add("metal1", px, railH, d.pad, top - railH, net);
      else if (net === "GND") add("metal1", px, bottom, d.pad, gndTop - bottom, net);
      else if (net === t.output) {
        if (isP) { add("metal1", px, bottom, d.pad, strapP + d.mw - bottom, net); yPads.push(px); }
        else { add("metal1", px, strapN, d.pad, top - strapN, net); nPads.push(px); }
      } else if (isP) passPad.set(k, { x: px, top: bottom });
      else {
        const pp = passPad.get(k);
        if (pp) {
          add("metal1", px, pp.top, d.pad, top - pp.top, net);
          labels.push({ text: net, x: px + d.pad / 2, y: (strapP + strapN + d.mw) / 2, port: true });
        }
      }
    }
  };
  contacts(t.p, yP, true);
  contacts(t.n, yN, false);

  // Barres Y et colonne Y au bord droit.
  if (yPads.length) add("metal1", Math.min(...yPads), strapP, yCol + d.mw - Math.min(...yPads), d.mw, t.output);
  if (nPads.length) add("metal1", Math.min(...nPads), strapN, yCol + d.mw - Math.min(...nPads), d.mw, t.output);
  add("metal1", yCol, strapP, d.mw, strapN + d.mw - strapP, t.output);
  labels.push({ text: t.output, x: yCol + d.mw / 2, y: (strapP + strapN + d.mw) / 2, port: true });

  /* ---------- Grilles et entrées ---------- */
  const ext = T.polyExtension, polyW = r.layers.poly.width;
  const polyPad = (gx: number, ty: number, net: string) => {
    const px = gx - d.padExt, pw = L + 2 * d.padExt;
    add("poly", px, ty + Math.floor((d.mw - d.ppad) / 2), pw, d.ppad, net);
    add("contact", px + Math.floor((pw - d.c) / 2), ty + Math.floor((d.mw - d.c) / 2), d.c, d.c, net);
    return px + pw;
  };
  if (!tgate) {
    t.p.gates.forEach((g, i) => {
      const gx = gateX[i]!, ty = trackY(i);
      add("poly", gx, yP - ext, L, nBottom + ext - (yP - ext), g);
      const right = polyPad(gx, ty, g);
      add("metal1", edge, ty, right - edge, d.mw, g);
      labels.push({ text: g, x: edge + 1, y: ty + d.mw / 2, port: true });
    });
  } else {
    const gx = gateX[0]!;
    // CMD_bar (PMOS) sur la piste du haut, CMD (NMOS) sur celle du bas, plots au bord gauche.
    for (const [i, net, fromTop] of [[0, t.p.gates[0]!, true], [1, t.n.gates[0]!, false]] as const) {
      const ty = trackY(i), py = ty + Math.floor((d.mw - polyW) / 2);
      if (fromTop) add("poly", gx, yP - ext, L, py + polyW - (yP - ext), net);
      else add("poly", gx, py, L, nBottom + ext - py, net);
      add("poly", edge, py, gx + L - edge, polyW, net);
      add("poly", edge, ty + Math.floor((d.mw - d.ppad) / 2), d.ppad, d.ppad, net);
      add("contact", edge + Math.floor((d.ppad - d.c) / 2), ty + Math.floor((d.mw - d.c) / 2), d.c, d.c, net);
      add("metal1", edge, ty, d.pad, d.mw, net);
      labels.push({ text: net, x: edge + d.pad / 2, y: ty + d.mw / 2, port: true });
    }
  }

  labels.push({ text: "VDD", x: 2, y: railH / 2, port: true }, { text: "GND", x: 2, y: gndTop + railH / 2, port: true });
  return { format: "layout-lambda", version: 1, cell: t.name, lambda_um: r.lambda_um, width, height, shapes, labels };
}

/** Lecture d'un layout `layout-lambda` v1 (réouverture, critère T7). Lève une erreur explicite si invalide. */
export function parseLayout(text: string): Layout {
  let o: Layout;
  try { o = JSON.parse(text) as Layout; } catch (e) { throw new Error(`JSON invalide : ${(e as Error).message}`); }
  if (o?.format !== "layout-lambda" || o.version !== 1) throw new Error("format « layout-lambda » version 1 attendu");
  if (!Array.isArray(o.shapes)) throw new Error("liste « shapes » manquante");
  for (const [i, s] of o.shapes.entries()) {
    if (typeof s.id !== "string" || !["nwell", "pdiff", "ndiff", "poly", "contact", "metal1"].includes(s.layer)
      || ![s.x, s.y, s.w, s.h].every(v => typeof v === "number" && Number.isFinite(v)) || s.w <= 0 || s.h <= 0)
      throw new Error(`forme n° ${i + 1} invalide`);
  }
  return { ...o, labels: Array.isArray(o.labels) ? o.labels : [] };
}

export const serializeLayout = (l: Layout): string => JSON.stringify(l, null, 2) + "\n";
