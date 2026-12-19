import { textScale } from "../../core/text/styles.ts";
import { cycleAt, cyclesOf, timingProps } from "../../core/timing/timing.ts";
import { bitfieldDown, bitfieldHandle, bitfieldMove, bitfieldUp } from "./bitfieldGestures.ts";
import { flowDown, portMagnet, portMoveDown, portMoveMove, portMoveUp } from "./portGestures.ts";
import { bitfieldProps, layoutBitfield, sizeBitfield } from "../../core/bitfield/bitfield.ts";
import type { Id, SpecObject } from "../../core/model/types.ts";
import {
  boundsOf, boxOf, containedObjects, deleteObjects, duplicateObjects, expandGroups, moveObjects, moveToPage, setBox, setProps,
  setRotation, type Clip
} from "../../core/model/objectOps.ts";
import {
  buildGuides, intersects, nearestGuide, rectFrom, resizeBox, resizeRotated, rotationAngle, snapMove, union, type Box, type Guide, type Handle
} from "../../core/geometry/geometry.ts";
import { DEFAULT_SIZE, lineEnds, lineFromPoints, shapeProps, snapAngle45, type Point } from "../../core/shapes/shapes.ts";
import { newId } from "../../core/model/ids.ts";
import { presetById, type ShapePreset } from "./shapeTools.ts";
import { blockMinSize } from "../../core/blocks/blocks.ts";
import { createConnectorFor } from "./connect.ts";
import { groupDown, groupMove, groupUp } from "./groupScale.ts";
import { layoutCode } from "../../core/code/code.ts";
import { connectorProps, connectorsOf, createTransition, nearestT, resolveEnd } from "../../core/connectors/connectors.ts";
import { circleOf } from "../../core/fsm/fsm.ts";
import {
  MIN_COL, TABLE_TEMPLATES, anchorOf, blankTable, cellAt, insertCol, insertRow, layoutTable, scaleCols, setColWidth, tableProps, type TableProps
} from "../../core/tables/tables.ts";
import { attachAt, bendFor, fixedAngle, moveSegment, pagePoints, rerouted, sameAttach, stateRingAt, type Attach } from "./wires.ts";

import { DRAG_THRESHOLD, SNAP_PX, SVG_NS, type Gesture, type HandleId, type InteractContext, type Tool } from "./gesture.ts";
import {
  createText, createShape, createBlockAt, createTableAt, createComponentAt, createCodeAt, createTimingAt, createBitfieldAt, createAsmPipeAt, createFileTreeAt, createDocObjectAt, createMathAt, createPlotAt, createStateAt
} from "./creation.ts";
import { drawOverlay } from "./overlay.ts";
export type { Tool, TimingEdit, InteractContext } from "./gesture.ts";

/**
 * Manipulation directe sur le canevas : sélection (clic, Maj, lasso), déplacement magnétique (guides puis grille),
 * copie par Alt+glisser, changement de page par glisser, redimensionnement (y compris d'objets tournés), rotation,
 * extrémités des traits, outils de création (texte, formes).
 *
 * Garanties d'ergonomie :
 * - seuil de 3 px avant tout glisser : un clic ne déplace jamais rien ;
 * - pendant un geste, le document n'est PAS modifié (aperçu seulement) ; une seule étape d'annulation au relâcher ;
 * - Échap annule le geste en cours ; Alt désactive le magnétisme ; Maj contraint (axe, proportions, 45°, 15°).
 */

export class Interaction {
  /** Sélection : objets d'une seule page. */
  pageId: Id | null = null;
  ids: Id[] = [];
  tool: Tool = "select";
  /** @internal Utilisé par creation.ts / overlay.ts. */
  g: Gesture | null = null;
  /** Pendant un déplacement : dessin de la sélection construit une fois, puis seulement translaté. */
  /** @internal Utilisé par creation.ts / overlay.ts. */
  moving: { layer: SVGGElement; extra: SVGGElement } | null = null;
  /** Connexions reliées aux objets d'un geste : leur tracé est prévisualisé à chaque image. */
  wires: SpecObject[] = [];
  /** Bloc survolé (noms de ports) et port visé. */
  hover: { pageId: Id; block: Id | null; port: string | null; ring?: Id; obj?: Id } | null = null;
  private hoverKey = "";
  /** Cellules sélectionnées d'un tableau (le tableau seul étant sélectionné) : plage de cellules maîtresses. */
  cell: { id: Id; r1: number; c1: number; r2: number; c2: number } | null = null;
  /** Cycles choisis dans un chronogramme sélectionné (J16) : signaux r1..r2, cycles c1..c2. */
  tcell: { id: Id; r1: number; c1: number; r2: number; c2: number } | null = null;
  /** Bits choisis dans des champs de bits sélectionnés : de a (ancre) à b. */
  bsel: { id: Id; a: number; b: number } | null = null;
  /** @internal Utilisé par creation.ts / overlay.ts. */
  readonly ctx: InteractContext;

  constructor(ctx: InteractContext) {
    this.ctx = ctx;
  }

  get busy(): boolean {
    return this.g !== null && this.g.kind !== "pending";
  }

  /* ---------- Sélection ---------- */

  select(ids: Id[], pageId?: Id | null): void {
    const doc = this.ctx.doc();
    if (!doc) return;
    const all = expandGroups(doc, ids);
    if (!(all.length === 1 && this.cell?.id === all[0])) this.cell = null;
    if (!(all.length === 1 && this.tcell?.id === all[0])) this.tcell = null;
    if (!(all.length === 1 && this.bsel?.id === all[0])) this.bsel = null;
    this.ids = all;
    this.pageId = all.length ? doc.objects[all[0]!]!.page : pageId ?? null;
    this.ctx.changed();
    this.draw();
  }

  clear(): void {
    this.cell = null;
    if (!this.ids.length && !this.pageId) return;
    this.ids = [];
    this.pageId = null;
    this.ctx.changed();
    this.draw();
  }

  /** Retire de la sélection ce qui n'existe plus (annuler, modification externe, suppression). */
  prune(): void {
    const doc = this.ctx.doc();
    const ids = doc ? this.ids.filter(id => doc.objects[id] && doc.objects[id]!.page === this.pageId) : [];
    if (ids.length !== this.ids.length) { this.ids = ids; this.ctx.changed(); }
    if (!ids.length && this.pageId && !doc?.pages.some(p => p.id === this.pageId)) this.pageId = null;
  }

  selectedObjects(): SpecObject[] {
    const doc = this.ctx.doc();
    return doc ? this.ids.map(id => doc.objects[id]!).filter(Boolean) : [];
  }

  setTool(t: Tool): void {
    this.tool = t;
    document.body.classList.toggle("tool-create", t !== "select");
    this.ctx.changed();
  }

  /* ---------- Pointeur ---------- */

  /** Retourne true si l'événement a été pris en charge. */
  down(e: PointerEvent): boolean {
    if (e.button !== 0 || !this.ctx.doc()) return false;
    const target = e.target as Element;
    const W = this.ctx.workspace, doc = this.ctx.doc()!;
    const hit = W.pageAt(e.clientX, e.clientY);
    if (this.tool === "connector") {
      if (!hit || !this.ctx.editable()) return false;
      const from = this.attach(hit.pageId, hit.x, hit.y, e.altKey);
      if (!from) return false;
      this.g = { kind: "wire", pageId: hit.pageId, from, to: null, cx0: e.clientX, cy0: e.clientY, moved: false };
      return true;
    }
    if (this.tool !== "select") {
      if (!hit || !this.ctx.editable()) return false;
      const p = this.snapPoint(hit.pageId, hit.x, hit.y, e.altKey);
      this.g = { kind: "create", pageId: hit.pageId, tool: this.tool, x0: p.x, y0: p.y, x1: p.x, y1: p.y, moved: false, shift: e.shiftKey };
      return true;
    }
    const handle = target.closest?.("[data-handle]")?.getAttribute("data-handle") as HandleId | null;
    // Point d'accroche d'un objet survolé : une flèche part du milieu de ce bord.
    const linkEl = target.closest?.("[data-handle^='link:']");
    if (linkEl && this.ctx.editable()) {
      const [, sd, tt] = linkEl.getAttribute("data-handle")!.split(":");
      const obj = linkEl.getAttribute("data-obj")!, side = sd as "top" | "right" | "bottom" | "left";
      const o = doc.objects[obj], end = { obj, anchor: { side, t: tt !== undefined ? Number(tt) : 0.5 } };
      const p = o ? resolveEnd(id => doc.objects[id], end) : null;
      if (o && p) {
        this.g = { kind: "wire", pageId: o.page, from: { end, x: p.x, y: p.y, kind: "anchor", obj }, to: null, cx0: e.clientX, cy0: e.clientY, moved: false };
        return true;
      }
    }
    if (handle?.startsWith("grp:")) return groupDown(this, handle);
    if (handle && this.ids.length === 1 && this.ctx.editable()) {
      const o = this.selectedObjects()[0]!;
      if (o.locked) return false;
      if (o.type === "table") {
        if (handle === "addrow" || handle === "addcol") {
          const p = tableProps(o);
          this.ctx.edit(d => { d.objects[o.id]!.props = (handle === "addrow" ? insertRow(p, p.cells.length) : insertCol(p, p.cols.length)) as unknown as Record<string, unknown>; });
          this.ctx.flash(handle === "addrow" ? "Ligne ajoutée." : "Colonne ajoutée.");
          return true;
        }
        if (handle.startsWith("col:")) {
          const cols = [...tableProps(o).cols];
          this.g = { kind: "colw", pageId: o.page, id: o.id, i: Number(handle.slice(4)), cx0: e.clientX, start: cols, cols };
          return true;
        }
      }
      if (o.type === "bitfield" && bitfieldHandle(this, o, handle)) return true;
      if (o.type === "block" && handle.startsWith("addport:")) { this.ctx.addPort(o.id, handle.slice(8) as "left"); return true; }
      if (o.type === "timing" && (handle === "taddcyc" || handle === "taddsig")) {
        this.ctx.timingEdit(o.id, handle === "taddcyc" ? { op: "cycles", k: 1 } : { op: "addSignal" });
        return true;
      }
      if (o.type === "connector") {
        if (handle.startsWith("wp:") || handle.startsWith("mid:")) {
          this.g = { kind: "wp", pageId: o.page, id: o.id, index: Number(handle.split(":")[1]), insert: handle.startsWith("mid:"), wps: null };
          return true;
        }
        if (handle === "c1" || handle === "c2") {
          this.g = { kind: "ctrl", pageId: o.page, id: o.id, which: handle === "c1" ? 0 : 1, ctrl: null };
          return true;
        }
        if (handle === "lab") {
          this.g = { kind: "label", pageId: o.page, id: o.id };
          return true;
        }
        if (handle === "cfrom" || handle === "cto") {
          this.g = { kind: "rewire", pageId: o.page, id: o.id, which: handle === "cfrom" ? "from" : "to", to: null };
        } else if (handle === "bend") {
          this.g = { kind: "bend", pageId: o.page, id: o.id, value: null };
        } else if (handle.startsWith("seg:")) {
          this.g = { kind: "segment", pageId: o.page, id: o.id, index: Number(handle.slice(4)), cx0: e.clientX, cy0: e.clientY, pts: pagePoints(o), d: 0 };
        } else return false;
        return true;
      }
      this.wires = connectorsOf(doc, [o.id]);
      const page = doc.pages.find(p => p.id === o.page)!;
      const guides = buildGuides({ ...page.size, margins: page.margins }, this.othersBoxes(o.page, [o.id]));
      if (handle === "rot") {
        this.g = { kind: "rotate", pageId: o.page, id: o.id, start: o.rot, rot: o.rot };
      } else if (handle === "p1" || handle === "p2") {
        const [a, b] = lineEnds(o).map(q => ({ x: o.x + q.x, y: o.y + q.y }));
        this.g = { kind: "endpoint", pageId: o.page, id: o.id, which: handle, fixed: handle === "p1" ? b! : a!, guides, obj: o };
      } else {
        this.g = { kind: "resize", pageId: o.page, id: o.id, handle: handle as Handle, start: boxOf(o), rot: o.rot, cx0: e.clientX, cy0: e.clientY, guides, box: boxOf(o) };
      }
      return true;
    }

    // Glisser depuis un port (sans outil) : un fil part de ce port, comme dans Venturi.
    if (hit && this.ctx.editable()) {
      const port = attachAt(doc, hit.pageId, hit.x, hit.y, this.portTol(), { portsOnly: true });
      if (port && e.altKey && port.kind === "port" && portMoveDown(this, port, hit.pageId)) return true;
      if (port) {
        this.g = { kind: "wire", pageId: hit.pageId, from: port, to: null, cx0: e.clientX, cy0: e.clientY, moved: false };
        return true;
      }
      // Bord d'un état : une transition en part (le centre sert à déplacer l'état).
      const ring = stateRingAt(doc, hit.pageId, hit.x, hit.y, this.portTol());
      if (ring) {
        const c = circleOf(ring);
        const from: Attach = { end: { obj: ring.id, angle: null }, x: c.cx, y: c.cy, kind: "state", obj: ring.id, label: String(ring.props.name ?? "") };
        this.g = { kind: "wire", pageId: hit.pageId, from, to: null, cx0: e.clientX, cy0: e.clientY, moved: false };
        return true;
      }
    }

    const objEl = target.closest?.("svg.page g.obj");
    const id = objEl?.getAttribute("data-id") ?? null;
    // Chronogramme déjà sélectionné : clic ou glisser dans les formes d'onde = choix de cycles (Maj : étendre) ;
    // la colonne des noms sert à le déplacer.
    const tobj = id && hit && this.ids.length === 1 && this.ids[0] === id ? doc.objects[id] : undefined;
    // Tableau déjà sélectionné : glisser à l'intérieur choisit une plage de cases (Maj : étendre) ; près du bord
    // extérieur (8 px), on déplace le tableau.
    if (tobj?.type === "table" && !tobj.locked && this.ctx.editable()) {
      const m = 8 / W.scale, lx = hit!.x - tobj.x, ly = hit!.y - tobj.y;
      if (lx > m && ly > m && lx < tobj.w - m && ly < tobj.h - m) {
        const c = cellAt(layoutTable(tobj, this.ctx.fonts()!), tableProps(tobj), lx, ly);
        if (c) {
          this.cell = e.shiftKey && this.cell?.id === tobj.id ? { ...this.cell, r2: c.r, c2: c.c } : { id: tobj.id, r1: c.r, c1: c.c, r2: c.r, c2: c.c };
          this.g = { kind: "csel", pageId: hit!.pageId, id: tobj.id };
          this.ctx.changed(); this.draw();
          return true;
        }
      }
    }
    // Champs de bits déjà sélectionnés : clic sur un champ = le champ entier, glisser = plage de bits (Maj : étendre).
    // La ligne des indices et le nom du bus servent à le déplacer.
    // Champs de bits : un clic choisit la case et le glisser déplace l'objet ; Alt : couper ; Maj : plage de bits.
    const bobj = id && hit ? doc.objects[id] : undefined;
    if (bobj?.type === "bitfield" && this.ctx.editable() && bitfieldDown(this, bobj, hit!.x, hit!.y, { shift: e.shiftKey, alt: e.altKey, selected: tobj === bobj })) return true;
    if (tobj?.type === "timing" && !tobj.locked && this.ctx.editable()) {
      const c = cycleAt(timingProps(tobj), this.ctx.fonts()!, (hit!.x - tobj.x) / textScale(tobj), (hit!.y - tobj.y) / textScale(tobj));
      if (c && c.c >= 0) {
        this.tcell = e.shiftKey && this.tcell?.id === id ? { ...this.tcell, r2: c.r, c2: c.c } : { id: tobj.id, r1: c.r, c1: c.c, r2: c.r, c2: c.c };
        this.g = { kind: "tsel", pageId: hit!.pageId, id: tobj.id };
        this.ctx.changed();
        this.draw();
        return true;
      }
    }
    if (!id && hit && flowDown(this, hit)) return true; // suite d'un texte de cours : sélectionne le texte d'origine
    if (id && hit) {
      const toggle = e.shiftKey || e.ctrlKey || e.metaKey;
      const inSel = this.ids.includes(id);
      if (!inSel) {
        const unit = expandGroups(doc, [id]);
        if (toggle && this.pageId === hit.pageId) this.select([...this.ids, ...unit]);
        else this.select(unit);
      }
      this.g = { kind: "pending", pageId: hit.pageId, x0: hit.x, y0: hit.y, cx0: e.clientX, cy0: e.clientY, hitId: id, toggle: toggle && inSel, alt: e.altKey, inSel, shift: e.shiftKey };
      return true;
    }

    if (hit) {
      const add = e.shiftKey || e.ctrlKey || e.metaKey;
      if (!add) this.clear();
      this.g = { kind: "marquee", pageId: hit.pageId, x0: hit.x, y0: hit.y, x1: hit.x, y1: hit.y, add, base: add && this.pageId === hit.pageId ? [...this.ids] : [] };
      return true;
    }
    this.clear();
    return false;
  }

  move(e: PointerEvent): void {
    const g = this.g;
    if (!g) { this.hoverAt(e); return; }
    const W = this.ctx.workspace, k = W.scale;
    if (g.kind === "gscale") return groupMove(this, g, e);
    if (g.kind === "portmove") { portMoveMove(this, g, e.clientX, e.clientY, e.shiftKey); return; }
    if (g.kind === "wire" || g.kind === "rewire") {
      const pt = W.toPage(g.pageId, e.clientX, e.clientY);
      const doc = this.ctx.doc()!;
      const self = g.kind === "rewire" ? doc.objects[g.id] : undefined;
      const fixedObj = g.kind === "wire" ? g.from.obj : undefined;
      g.to = this.attach(g.pageId, pt.x, pt.y, e.altKey, fixedObj && g.kind === "wire" && g.from.kind === "anchor" ? fixedObj : undefined);
      // Alignement (comme draw.io) : une extrémité sur un bord glisse pour être exactement en face de l'autre bout
      // quand elle en est à moins de 4 mm — la flèche est droite au lieu d'être légèrement penchée. Alt : sans.
      if (!e.altKey && g.to?.kind === "anchor" && g.to.obj) {
        const other = g.kind === "wire" ? { x: g.from.x, y: g.from.y } : (() => { const q = self ? pagePoints(self) : []; return g.which === "from" ? q[q.length - 1] : q[0]; })();
        const o = doc.objects[g.to.obj], a = g.to.end as { obj: string; anchor: { side: "left" | "right" | "top" | "bottom"; t: number } };
        if (other && o && !o.rot && "anchor" in a) {
          const vertical = a.anchor.side === "left" || a.anchor.side === "right";
          const d = vertical ? other.y - g.to.y : other.x - g.to.x, len = vertical ? o.h : o.w;
          const t = vertical ? (other.y - o.y) / o.h : (other.x - o.x) / o.w;
          if (Math.abs(d) > 1e-6 && Math.abs(d) < 4 && len > 0 && t > 0 && t < 1) {
            const end = { obj: o.id, anchor: { side: a.anchor.side, t: Math.round(t * 1e4) / 1e4 } };
            const q = resolveEnd(id => doc.objects[id], end);
            if (q) g.to = { ...g.to, end, x: q.x, y: q.y };
          }
        }
      }
      // Extrémité d'une transition déplacée à la main : angle fixé là où on la pose.
      if (g.kind === "rewire" && g.to?.kind === "state") g.to = fixedAngle(doc, g.to, pt.x, pt.y);
      if (g.kind === "wire") g.moved ||= Math.hypot(e.clientX - g.cx0, e.clientY - g.cy0) >= DRAG_THRESHOLD;
      if (self && g.kind === "rewire") {
        // Aperçu : la connexion elle-même, l'extrémité déplacée suivant le pointeur.
        const tmp = { ...self, props: { ...self.props, [g.which]: g.to?.end ?? connectorProps(self)[g.which] } };
        W.preview(rerouted(doc, tmp, new Map()));
      }
      this.draw();
      return;
    }
    if (g.kind === "colw") {
      const doc = this.ctx.doc()!, o = doc.objects[g.id]!;
      const raw = g.start[g.i - 1]! + (e.clientX - g.cx0) / k;
      let w = Math.max(MIN_COL, e.altKey ? Math.round(raw * 10) / 10 : Math.round(raw));
      let p: TableProps = setColWidth(tableProps(o), g.i - 1, w);
      if (e.shiftKey && g.i < g.start.length) {
        // Maj : la colonne voisine compense, la largeur du tableau ne change pas.
        const total = g.start[g.i - 1]! + g.start[g.i]!;
        w = Math.min(w, total - MIN_COL);
        p = setColWidth(setColWidth(tableProps(o), g.i - 1, w), g.i, total - w);
      }
      g.cols = p.cols;
      const tmp = { ...o, props: p as unknown as Record<string, unknown> };
      const l = layoutTable(tmp, this.ctx.fonts()!);
      W.preview({ ...tmp, w: l.width, h: l.height });
      this.draw();
      return;
    }
    if (g.kind === "bend") {
      const doc = this.ctx.doc()!, o = doc.objects[g.id]!, pt = W.toPage(g.pageId, e.clientX, e.clientY);
      g.value = bendFor(doc, o, pt.x, pt.y, e.altKey);
      W.preview(rerouted(doc, { ...o, props: { ...o.props, bend: g.value } }, new Map()));
      this.draw();
      return;
    }
    if (g.kind === "segment") {
      const a = g.pts[g.index]!, b = g.pts[g.index + 1]!, horizontal = Math.abs(a.y - b.y) < 1e-6;
      let d = horizontal ? (e.clientY - g.cy0) / k : (e.clientX - g.cx0) / k;
      if (!e.altKey) { const base = horizontal ? a.y : a.x; d = Math.round((base + d) / 5) * 5 - base; } // sur la grille
      g.d = d;
      const doc = this.ctx.doc()!, o = doc.objects[g.id]!;
      W.preview(rerouted(doc, { ...o, props: { ...o.props, waypoints: moveSegment(g.pts, g.index, d) } }, new Map()));
      this.draw();
      return;
    }
    if (g.kind === "wp") {
      const doc = this.ctx.doc()!, o = doc.objects[g.id];
      if (!o) return;
      let pt = W.toPage(g.pageId, e.clientX, e.clientY);
      const cur = (connectorProps(o).waypoints ?? []).map(([x, y]) => [x, y] as [number, number]);
      const wps = g.insert ? [...cur.slice(0, g.index), [0, 0] as [number, number], ...cur.slice(g.index)] : cur;
      const at = g.index;
      // Grille (sauf Alt), puis alignement sur les voisins : un segment presque droit le devient.
      if (!e.altKey) {
        pt = this.snapPoint(g.pageId, pt.x, pt.y, false);
        const ends = pagePoints(o), prev = at === 0 ? ends[0]! : { x: wps[at - 1]![0], y: wps[at - 1]![1] }, next = at === wps.length - 1 ? ends[ends.length - 1]! : { x: wps[at + 1]![0], y: wps[at + 1]![1] };
        for (const q of [prev, next]) { if (Math.abs(pt.x - q.x) < 2) pt = { ...pt, x: q.x }; if (Math.abs(pt.y - q.y) < 2) pt = { ...pt, y: q.y }; }
      }
      wps[at] = [Math.round(pt.x * 100) / 100, Math.round(pt.y * 100) / 100];
      g.wps = wps;
      W.preview(rerouted(doc, { ...o, props: { ...o.props, waypoints: wps } }, new Map()));
      this.draw();
      return;
    }
    if (g.kind === "ctrl") {
      const doc = this.ctx.doc()!, o = doc.objects[g.id];
      if (!o) return;
      const pt = W.toPage(g.pageId, e.clientX, e.clientY), pts = pagePoints(o);
      const c = connectorProps(o), base = c.ctrl ?? [[pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y], [pts[2]!.x - pts[3]!.x, pts[2]!.y - pts[3]!.y]];
      const end = g.which === 0 ? pts[0]! : pts[3]!;
      const r2 = (v: number) => Math.round(v * 100) / 100;
      const ctrl: [[number, number], [number, number]] = [[r2(base[0][0]), r2(base[0][1])], [r2(base[1][0]), r2(base[1][1])]];
      ctrl[g.which] = [Math.round((pt.x - end.x) * 100) / 100, Math.round((pt.y - end.y) * 100) / 100];
      g.ctrl = ctrl;
      W.preview(rerouted(doc, { ...o, props: { ...o.props, ctrl } }, new Map()));
      this.draw();
      return;
    }
    if (g.kind === "label") {
      const o = this.ctx.doc()!.objects[g.id], pt = W.toPage(g.pageId, e.clientX, e.clientY);
      if (!o) return;
      let t = nearestT(o, pt.x, pt.y);
      if (!e.altKey) for (const snap of [0.1, 0.25, 0.5, 0.75, 0.9]) if (Math.abs(t - snap) < 0.03) t = snap; // positions usuelles
      if (t !== connectorProps(o).labelT) this.ctx.edit(d => setProps(d, [g.id], { labelT: t }));
      return;
    }
    if (g.kind === "csel") {
      const o = this.ctx.doc()!.objects[g.id], pt = W.toPage(g.pageId, e.clientX, e.clientY);
      if (!o || !this.cell) return;
      const c = cellAt(layoutTable(o, this.ctx.fonts()!), tableProps(o), Math.max(0, Math.min(o.w - 0.01, pt.x - o.x)), Math.max(0, Math.min(o.h - 0.01, pt.y - o.y)));
      if (c && (c.r !== this.cell.r2 || c.c !== this.cell.c2)) { this.cell = { ...this.cell, r2: c.r, c2: c.c }; this.ctx.changed(); this.draw(); }
      return;
    }
    if (g.kind === "bsel" || g.kind === "bfedge") { bitfieldMove(this, g, e.clientX, e.clientY); return; }
    if (g.kind === "tsel") {
      const o = this.ctx.doc()!.objects[g.id], pt = W.toPage(g.pageId, e.clientX, e.clientY);
      if (!o || !this.tcell) return;
      const p = timingProps(o), c = cycleAt(p, this.ctx.fonts()!, (pt.x - o.x) / textScale(o), Math.max(0, Math.min(o.h - 0.01, pt.y - o.y)) / textScale(o));
      if (c) {
        const c2 = Math.max(0, Math.min(cyclesOf(p) - 1, c.c < 0 ? 0 : c.c));
        if (c.r !== this.tcell.r2 || c2 !== this.tcell.c2) { this.tcell = { ...this.tcell, r2: c.r, c2 }; this.ctx.changed(); this.draw(); }
      }
      return;
    }
    if (g.kind === "pending") {
      if (Math.hypot(e.clientX - g.cx0, e.clientY - g.cy0) < DRAG_THRESHOLD) return;
      this.startMove(g, e);
      return;
    }
    if (g.kind === "move") {
      let dx = (e.clientX - g.cx0) / k, dy = (e.clientY - g.cy0) / k;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      const over = W.pageAt(e.clientX, e.clientY);
      g.target = over && over.pageId !== g.pageId ? over.pageId : null;
      const r = g.target || e.altKey ? { dx, dy, gx: [], gy: [] } : snapMove(g.start, dx, dy, g.guides, this.snapOptions(g.pageId, k));
      g.dx = r.dx; g.dy = r.dy; g.gx = r.gx; g.gy = r.gy;
      // Position d'arrivée en millimètres entiers (Alt : libre).
      if (!e.altKey && !g.target) { g.dx = Math.round(g.start.x + g.dx) - g.start.x; g.dy = Math.round(g.start.y + g.dy) - g.start.y; }
      if (!e.altKey && !g.target) portMagnet(this, g, SNAP_PX / k, e.shiftKey, dx, dy);
      W.dragTo(g.dx, g.dy);
      // Les fils reliés aux objets déplacés les suivent en direct.
      if (this.wires.length && !g.copy && !g.target) {
        const doc = this.ctx.doc()!;
        this.previewWires(new Map(g.ids.map(id => [id, { ...doc.objects[id]!, x: doc.objects[id]!.x + g.dx, y: doc.objects[id]!.y + g.dy }])));
      }
      this.draw();
      return;
    }
    const doc = this.ctx.doc()!;
    if (g.kind === "resize") {
      const dx = (e.clientX - g.cx0) / k, dy = (e.clientY - g.cy0) / k;
      const tol = SNAP_PX / k, grid = this.gridOf(g.pageId);
      const snapX = e.altKey ? undefined : (x: number) => snapCoord(g.guides.x, x, tol, grid?.step, grid?.ox);
      const snapY = e.altKey ? undefined : (y: number) => snapCoord(g.guides.y, y, tol, grid?.step, grid?.oy);
      const o = doc.objects[g.id]!;
      // Bloc : jamais plus petit que la place de ses ports et de leurs noms.
      const bm = o.type === "block" ? blockMinSize(o, this.ctx.fonts()!) : null;
      const opts = { keepRatio: (o.type === "image") !== e.shiftKey || o.type === "state", fromCenter: e.altKey, min: 1, minW: bm?.w, minH: bm?.h, snapX, snapY };
      const box0 = g.rot ? resizeRotated(g.start, g.rot, g.handle, dx, dy, opts) : resizeBox(g.start, g.handle, dx, dy, opts);
      // Millimètres entiers (Alt : précision libre) — pas de 26,46 mm dans les champs.
      const box = e.altKey ? box0 : { x: Math.round(box0.x), y: Math.round(box0.y), w: Math.max(1, Math.round(box0.w)), h: Math.max(1, Math.round(box0.h)) };
      // Texte : seule la largeur se règle, la hauteur suit le contenu.
      const tmp = { ...o, ...box };
      if (o.type === "text") { tmp.y = g.rot ? box.y : o.y; tmp.h = this.ctx.objects.get(tmp, this.ctx.fonts()!)?.h ?? o.h; }
      if (o.type === "code") { tmp.y = o.y; tmp.h = layoutCode(tmp, this.ctx.fonts()!).height; }
      if (o.type === "caption" || o.type === "toc") tmp.y = o.y;
      if (o.type === "table") {
        // Tableau : les colonnes sont mises à l'échelle, la hauteur suit le contenu.
        tmp.props = scaleCols(tableProps(o), box.w / g.start.w) as unknown as Record<string, unknown>;
        const l = layoutTable(tmp, this.ctx.fonts()!);
        tmp.y = o.y; tmp.w = l.width; tmp.h = l.height;
      }
      if (o.type === "bitfield") {
        const p = sizeBitfield(bitfieldProps(o), this.ctx.fonts()!, box0.w, box0.h), l = layoutBitfield(p, this.ctx.fonts()!);
        tmp.props = p as unknown as Record<string, unknown>;
        // Le côté opposé à la poignée reste en place.
        if (g.handle.includes("w")) tmp.x = g.start.x + g.start.w - l.w;
        if (g.handle.includes("n")) tmp.y = g.start.y + g.start.h - l.h;
        tmp.w = l.w; tmp.h = l.h;
      }
      g.box = { x: tmp.x, y: tmp.y, w: tmp.w, h: tmp.h };
      W.preview(tmp);
      this.previewWires(new Map([[g.id, tmp]]));
      this.draw();
      return;
    }
    if (g.kind === "rotate") {
      const o = doc.objects[g.id]!, pt = W.toPage(g.pageId, e.clientX, e.clientY);
      g.rot = rotationAngle(o.x + o.w / 2, o.y + o.h / 2, pt.x, pt.y, e.shiftKey);
      W.preview({ ...o, rot: g.rot });
      this.previewWires(new Map([[g.id, { ...o, rot: g.rot }]]));
      this.draw();
      return;
    }
    if (g.kind === "endpoint") {
      let pt: Point = W.toPage(g.pageId, e.clientX, e.clientY);
      if (e.shiftKey) pt = snapAngle45(g.fixed, pt);
      else if (!e.altKey) {
        const tol = SNAP_PX / k, grid = this.gridOf(g.pageId);
        pt = { x: snapCoord(g.guides.x, pt.x, tol, grid?.step, grid?.ox), y: snapCoord(g.guides.y, pt.y, tol, grid?.step, grid?.oy) };
      }
      const [a, b] = g.which === "p1" ? [pt, g.fixed] : [g.fixed, pt];
      const l = lineFromPoints(a, b);
      g.obj = { ...doc.objects[g.id]!, x: l.x, y: l.y, w: l.w, h: l.h, props: { ...doc.objects[g.id]!.props, from: l.from } };
      W.preview(g.obj);
      this.draw();
      return;
    }
    const pt = W.toPage(g.pageId, e.clientX, e.clientY);
    if (g.kind === "marquee") { g.x1 = pt.x; g.y1 = pt.y; this.draw(); return; }
    if (g.kind === "create") {
      let p = this.snapPoint(g.pageId, pt.x, pt.y, e.altKey);
      g.shift = e.shiftKey;
      const preset = g.tool.startsWith("shape:") ? presetById(g.tool.slice(6)) : undefined;
      if (preset?.kind === "line" && e.shiftKey) p = snapAngle45({ x: g.x0, y: g.y0 }, pt);
      g.x1 = p.x; g.y1 = p.y;
      g.moved ||= Math.hypot(g.x1 - g.x0, g.y1 - g.y0) * k > DRAG_THRESHOLD;
      this.draw();
    }
  }

  up(e: PointerEvent): void {
    const g = this.g;
    this.g = null;
    this.wires = [];
    if (!g) return;
    const W = this.ctx.workspace;
    if (g.kind === "wire") { this.finishWire(g); return; }
    if (g.kind === "portmove") { portMoveUp(this, g); return; }
    if (g.kind === "gscale") return groupUp(this, g);
    if (g.kind === "rewire") {
      if (g.to) {
        const to = g.to;
        this.ctx.edit(d => setProps(d, [g.id], { [g.which]: to.end }));
        if (to.kind === "port") this.ctx.flash(`Extrémité accrochée au port « ${to.label} ».`);
      }
      this.draw();
      return;
    }
    if (g.kind === "colw") {
      const cols = g.cols;
      if (cols.some((w, i) => w !== g.start[i])) this.ctx.edit(d => { const t = d.objects[g.id]!; t.props = { ...t.props, cols }; });
      this.draw();
      return;
    }
    if (g.kind === "bend") {
      if (g.value !== null) { const v = g.value; this.ctx.edit(d => setProps(d, [g.id], { bend: v })); }
      this.draw();
      return;
    }
    if (g.kind === "segment") {
      if (g.d) this.ctx.edit(d => setProps(d, [g.id], { waypoints: moveSegment(g.pts, g.index, g.d) }));
      this.draw();
      return;
    }
    if (g.kind === "tsel" || g.kind === "csel") { this.ctx.changed(); this.draw(); return; }
    if (g.kind === "bsel" || g.kind === "bfedge") { bitfieldUp(this, g); return; }
    if (g.kind === "label") { this.draw(); return; }
    if (g.kind === "wp") { const w = g.wps; if (w) this.ctx.edit(d => setProps(d, [g.id], { waypoints: w })); this.draw(); return; }
    if (g.kind === "ctrl") { const c = g.ctrl; if (c) this.ctx.edit(d => setProps(d, [g.id], { ctrl: c })); this.draw(); return; }
    if (g.kind === "pending") {
      // Clic dans un tableau déjà sélectionné : sélection de cellule (Maj : plage).
      const doc = this.ctx.doc()!, t = g.hitId ? doc.objects[g.hitId] : undefined;
      if (t?.type === "table" && g.inSel && this.ids.length === 1) {
        const c = cellAt(layoutTable(t, this.ctx.fonts()!), tableProps(t), g.x0 - t.x, g.y0 - t.y);
        if (c) {
          this.cell = g.shift && this.cell?.id === t.id ? { ...this.cell, r2: c.r, c2: c.c } : { id: t.id, r1: c.r, c1: c.c, r2: c.r, c2: c.c };
          this.ctx.changed();
          this.draw();
        }
        return;
      }
      // Clic sans glisser sur un objet déjà sélectionné avec Maj : on le retire de la sélection.
      if (g.toggle && g.hitId) {
        const unit = expandGroups(this.ctx.doc()!, [g.hitId]);
        this.select(this.ids.filter(id => !unit.includes(id)));
      }
      return;
    }
    if (g.kind === "move") {
      W.endDrag();
      const { ids, dx, dy, target, copy } = g;
      if (target) {
        // Nouvelle page : la position suit le pointeur (même décalage par rapport au point saisi).
        const pt = W.toPage(target, e.clientX, e.clientY);
        let moved = ids;
        this.ctx.edit(d => {
          if (copy) moved = duplicateObjects(d, ids, 0, 0);
          moveToPage(d, moved, target, pt.x - g.p0.x, pt.y - g.p0.y);
        });
        this.select(moved);
        this.ctx.flash(copy ? "Objets copiés vers une autre page." : "Objets déplacés vers une autre page.");
      } else if (copy) {
        let copies: Id[] = [];
        this.ctx.edit(d => { copies = duplicateObjects(d, ids, dx, dy); });
        this.select(copies);
      } else if (dx !== 0 || dy !== 0) {
        this.ctx.edit(d => moveObjects(d, ids, dx, dy));
      }
      this.draw();
      return;
    }
    if (g.kind === "resize") {
      const b = g.box;
      const isTable = this.ctx.doc()!.objects[g.id]?.type === "table";
      if (this.ctx.doc()!.objects[g.id]?.type === "bitfield") {
        if (b.w !== g.start.w || b.h !== g.start.h) this.ctx.edit(d => { const t = d.objects[g.id]!; t.props = sizeBitfield(bitfieldProps(t), this.ctx.fonts()!, b.w, b.h) as unknown as Record<string, unknown>; t.x = b.x; t.y = b.y; });
        this.draw();
        return;
      }
      if (isTable && (b.x !== g.start.x || b.w !== g.start.w)) {
        const k0 = b.w / g.start.w;
        this.ctx.edit(d => { const t = d.objects[g.id]!; t.x = Math.round(b.x * 1e4) / 1e4; t.props = scaleCols(tableProps(t), k0) as unknown as Record<string, unknown>; });
      } else if (!isTable && (b.x !== g.start.x || b.w !== g.start.w || b.y !== g.start.y || b.h !== g.start.h)) this.ctx.edit(d => setBox(d, g.id, b));
      this.draw();
      return;
    }
    if (g.kind === "rotate") {
      if (g.rot !== g.start) this.ctx.edit(d => setRotation(d, [g.id], g.rot));
      this.draw();
      return;
    }
    if (g.kind === "endpoint") {
      const o = g.obj;
      this.ctx.edit(d => { setBox(d, g.id, { x: o.x, y: o.y, w: o.w, h: o.h }); setProps(d, [g.id], { from: (o.props as { from?: string }).from }); });
      this.draw();
      return;
    }
    if (g.kind === "marquee") {
      const doc = this.ctx.doc()!, page = doc.pages.find(p => p.id === g.pageId);
      const r = rectFrom(g.x0, g.y0, g.x1, g.y1);
      if (page && (r.w > 0.5 || r.h > 0.5)) {
        const hits = page.order.filter(id => { const o = doc.objects[id]; return o && !o.hidden && intersects(boundsOf(o), r); });
        this.select([...g.base, ...hits]);
      } else this.draw();
      return;
    }
    if (g.kind === "create") {
      if (g.tool === "text") createText(this, g);
      else if (g.tool.startsWith("block:")) createBlockAt(this, g);
      else if (g.tool === "state") createStateAt(this, g, e.shiftKey);
      else if (g.tool.startsWith("table:")) createTableAt(this, g);
      else if (g.tool.startsWith("comp:")) createComponentAt(this, g);
      else if (g.tool === "code") createCodeAt(this, g);
      else if (g.tool === "timing") createTimingAt(this, g);
      else if (g.tool === "asmpipe") createAsmPipeAt(this, g);
      else if (g.tool === "filetree") createFileTreeAt(this, g);
      else if (g.tool === "bitfield") createBitfieldAt(this, g);
      else if (g.tool.startsWith("caption:") || g.tool.startsWith("toc:")) createDocObjectAt(this, g);
      else if (g.tool === "math") createMathAt(this, g);
      else if (g.tool === "plot") createPlotAt(this, g);
      else createShape(this, g);
    }
  }

  /** Annule le geste en cours (Échap). */
  cancel(): boolean {
    const g = this.g;
    if (!g) return false;
    this.g = null;
    if (g.kind === "move") this.ctx.workspace.endDrag();
    this.ctx.workspace.refresh(); // efface les aperçus
    this.draw();
    return true;
  }

  /* ---------- Connexions ---------- */

  /** Tolérance de visée d'un port (mm) : 8 px à l'écran, au moins 1,5 mm. */
  private portTol(): number {
    return Math.max(1.5, 8 / this.ctx.workspace.scale);
  }

  /** Accroche sous un point de page : port, bord d'objet, ou point libre aimanté par la grille. */
  private attach(pageId: Id, x: number, y: number, alt: boolean, exclude?: Id): Attach | null {
    const doc = this.ctx.doc();
    if (!doc) return null;
    return attachAt(doc, pageId, x, y, this.portTol(), { exclude, fine: alt, fonts: this.ctx.fonts(), contactTol: 14 / this.ctx.workspace.scale, snap: p => this.snapPoint(pageId, p.x, p.y, alt) });
  }

  /** Fin du tracé d'un fil : création (sortie → entrée), ou rien pour un simple clic. */
  private finishWire(g: Extract<Gesture, { kind: "wire" }>): void {
    let from = g.from, to = g.to;
    // Relâcher sur l'état de départ : boucle (transition vers lui-même).
    const loop = from.kind === "state" && to?.kind === "state" && from.obj === to.obj;
    if (!g.moved || !to || (sameAttach(from, to) && !loop) || (from.kind === "free" && to.kind === "free" && Math.hypot(to.x - from.x, to.y - from.y) < 2)) {
      this.draw();
      return;
    }
    // Un fil va d'une sortie vers une entrée : tiré à l'envers, il est retourné (la flèche arrive sur l'entrée).
    if (from.dir === "in" && to.dir === "out") [from, to] = [to, from];
    const id = newId("o");
    this.ctx.edit(d => {
      const c = from.kind === "state" && to.kind === "state" ? createTransition(d, id, g.pageId, from.obj!, to.obj!) : createConnectorFor(d, id, g.pageId, from, to);
      d.objects[id] = this.ctx.withDefaults(c);
      d.pages.find(p => p.id === g.pageId)!.order.push(id); 
    });
    this.select([id]);
    if (from.kind === "state" && to.kind === "state") this.ctx.flash(loop ? "Boucle créée." : "Transition créée.");
    else this.ctx.flash("Connexion créée.");
  }

  /** Aperçu des fils reliés à des objets modifiés (déplacement, redimensionnement, rotation en cours). */
  /** @internal Aussi utilisé par portGestures.ts. */
  previewWires(overrides: Map<Id, SpecObject>): void {
    const doc = this.ctx.doc();
    if (!doc) return;
    for (const c of this.wires) this.ctx.workspace.preview(rerouted(doc, c, overrides));
  }

  /** Survol : bloc sous le pointeur (noms de ports) et port visé. Ne redessine que si la cible change. */
  private hoverAt(e: PointerEvent): void {
    // Sur un point d'accroche : on garde l'objet survolé (sinon les points disparaîtraient sous le pointeur).
    if ((e.target as Element).closest?.("[data-handle^='link:']")) return;
    const W = this.ctx.workspace, doc = this.ctx.doc();
    const hit = doc ? W.pageAt(e.clientX, e.clientY) : null;
    let next: typeof this.hover = null;
    if (hit && doc) {
      const port = attachAt(doc, hit.pageId, hit.x, hit.y, this.portTol(), { portsOnly: true });
      const el = (e.target as Element).closest?.("svg.page g.obj.block");
      const block = port?.obj ?? el?.getAttribute("data-id") ?? null;
      if (block) next = { pageId: hit.pageId, block, port: port && "port" in port.end ? port.end.port : null };
      else if (this.ctx.editable()) {
        const ring = stateRingAt(doc, hit.pageId, hit.x, hit.y, this.portTol());
        if (ring) next = { pageId: hit.pageId, block: null, port: null, ring: ring.id };
      }
      // Tout objet survolé (sauf fils et états) : points d'accroche pour tirer une flèche sans changer d'outil.
      const any = (e.target as Element).closest?.("svg.page g.obj")?.getAttribute("data-id");
      const ao = any ? doc.objects[any] : undefined;
      if (ao && ao.type !== "connector" && ao.type !== "state" && !next?.port && this.ctx.editable()) next = { ...(next ?? { pageId: hit.pageId, block: null, port: null }), obj: ao.id };
      // Le pointeur quitte l'objet pour atteindre un point d'accroche (posé juste dehors) : l'objet reste « survolé »
      // tant qu'on est à moins de 20 px de lui, sinon les points disparaîtraient avant d'être atteints.
      const prev = !next?.obj && this.hover?.obj && this.hover.pageId === hit.pageId ? doc.objects[this.hover.obj] : undefined;
      if (prev) {
        const b = boundsOf(prev), m = 20 / W.scale;
        if (hit.x > b.x - m && hit.x < b.x + b.w + m && hit.y > b.y - m && hit.y < b.y + b.h + m) next = { ...(next ?? { pageId: hit.pageId, block: null, port: null }), obj: prev.id };
      }
    }
    const key = next ? `${next.pageId}|${next.block}|${next.port}|${next.ring ?? ""}|${next.obj ?? ""}` : "";
    if (key === this.hoverKey) return;
    this.hoverKey = key;
    this.hover = next;
    document.body.classList.toggle("over-port", !!next?.port || !!next?.ring);
    this.draw();
  }

  /* ---------- Gestes ---------- */

  private startMove(g: Extract<Gesture, { kind: "pending" }>, e: PointerEvent): void {
    const doc = this.ctx.doc();
    if (!doc || !this.ctx.editable()) { this.g = null; return; }
    // Alt+glisser : on glisse une copie (créée au relâcher, en une seule étape) ; l'original reste en place et
    // peut être verrouillé.
    let ids = g.alt ? [...this.ids] : this.ids.filter(id => !doc.objects[id]?.locked);
    if (!ids.length) { this.g = null; this.ctx.flash("Verrouillé (Ctrl+L)."); return; }
    // Un conteneur emporte les objets posés dedans.
    const extra = new Set<Id>();
    for (const id of ids) {
      if (doc.objects[id]?.type === "shape" && shapeProps(doc.objects[id]!).shape === "container") {
        for (const c of containedObjects(doc, id)) if (!ids.includes(c) && (g.alt || !doc.objects[c]!.locked)) extra.add(c);
      }
    }
    if (extra.size) ids = [...ids, ...expandGroups(doc, [...extra]).filter(id => !ids.includes(id))];
    const page = doc.pages.find(p => p.id === g.pageId)!;
    const start = union(ids.map(id => boundsOf(doc.objects[id]!)))!;
    this.g = {
      kind: "move", pageId: g.pageId, ids, copy: g.alt, start, cx0: g.cx0, cy0: g.cy0, p0: { x: g.x0, y: g.y0 },
      guides: buildGuides({ ...page.size, margins: page.margins }, this.othersBoxes(g.pageId, ids)),
      dx: 0, dy: 0, gx: [], gy: [], target: null
    };
    this.wires = g.alt ? [] : connectorsOf(doc, ids);
    this.ctx.workspace.beginDrag(g.pageId, ids, g.alt);
    this.move(e);
  }

  /** Déplace la cellule sélectionnée (flèches) ; Maj : étend la plage. */
  moveCell(dr: number, dc: number, extend: boolean): boolean {
    const doc = this.ctx.doc(), c = this.cell, t = c ? doc?.objects[c.id] : undefined;
    if (!c || !t || t.type !== "table") return false;
    const p = tableProps(t);
    const fromR = extend ? c.r2 : c.r1, fromC = extend ? c.c2 : c.c1;
    const span = anchorOf(p, fromR, fromC);
    const r = Math.max(0, Math.min(p.cells.length - 1, dr > 0 ? span.r + span.rs : fromR + dr));
    const k = Math.max(0, Math.min(p.cols.length - 1, dc > 0 ? span.c + span.cs : fromC + dc));
    const a = anchorOf(p, Math.min(r, p.cells.length - 1), Math.min(k, p.cols.length - 1));
    this.cell = extend ? { ...c, r2: a.r, c2: a.c } : { id: c.id, r1: a.r, c1: a.c, r2: a.r, c2: a.c };
    this.ctx.changed();
    this.draw();
    return true;
  }

  /* ---------- Magnétisme ---------- */

  gridOf(pageId: Id): { step: number; ox: number; oy: number } | undefined {
    const doc = this.ctx.doc();
    const page = doc?.pages.find(p => p.id === pageId);
    if (!doc || !page || !doc.settings.grid.snap) return undefined;
    return { step: doc.settings.grid.size, ox: page.margins[3], oy: page.margins[0] };
  }

  private snapOptions(pageId: Id, k: number) {
    return { tol: SNAP_PX / k, grid: this.gridOf(pageId) };
  }

  private snapPoint(pageId: Id, x: number, y: number, off: boolean): Point {
    const g = this.gridOf(pageId);
    if (off) return { x, y };
    if (!g) return { x: Math.round(x), y: Math.round(y) }; // sans grille : au millimètre
    return { x: g.ox + Math.round((x - g.ox) / g.step) * g.step, y: g.oy + Math.round((y - g.oy) / g.step) * g.step };
  }

  private othersBoxes(pageId: Id, exclude: Id[]): Box[] {
    const doc = this.ctx.doc()!, page = doc.pages.find(p => p.id === pageId);
    const ex = new Set(exclude);
    // Les fils ne servent pas de guides (ils suivent les objets).
    return page ? page.order.filter(id => !ex.has(id) && !doc.objects[id]?.hidden && doc.objects[id]?.type !== "connector").map(id => boundsOf(doc.objects[id]!)) : [];
  }

  /* ---------- Calque d'interface ---------- */

  /** Redessine le calque d'interface (sélection, poignées, aperçus). */
  draw(): void {
    drawOverlay(this);
  }

}

/** Nouvelle forme à partir du geste de création (glisser, ou clic = taille par défaut). */

export function shapeFromGesture(preset: ShapePreset, g: { x0: number; y0: number; x1: number; y1: number; moved: boolean; shift: boolean }): SpecObject {
  const base = { id: newId("o"), page: "", type: "shape", rot: 0, locked: false, hidden: false, group: null,
    props: { shape: preset.kind, ...(preset.props ? structuredClone(preset.props) : {}) }, style: { ...(preset.style ?? {}) } } as const;
  const def = DEFAULT_SIZE[preset.kind];
  if (preset.kind === "line") {
    const b = g.moved ? { x: g.x1, y: g.y1 } : { x: g.x0 + def.w, y: g.y0 };
    const l = lineFromPoints({ x: g.x0, y: g.y0 }, b);
    return { ...base, x: l.x, y: l.y, w: l.w, h: l.h, props: { ...base.props, from: l.from } } as SpecObject;
  }
  if (preset.kind === "separator") {
    const w = g.moved ? Math.abs(g.x1 - g.x0) : def.w;
    return { ...base, x: g.moved ? Math.min(g.x0, g.x1) : g.x0, y: g.y0, w: Math.max(5, w), h: 0 } as SpecObject;
  }
  if (!g.moved) return { ...base, x: g.x0, y: g.y0, w: def.w, h: preset.square ? def.w : def.h } as SpecObject;
  let w = Math.abs(g.x1 - g.x0), h = Math.abs(g.y1 - g.y0);
  if (preset.square || g.shift) w = h = Math.max(w, h);
  const x = g.x1 < g.x0 ? g.x0 - w : g.x0, y = g.y1 < g.y0 ? g.y0 - h : g.y0;
  return { ...base, x, y, w: Math.max(2, w), h: Math.max(2, h) } as SpecObject;
}

/** Poignées d'un objet : texte → largeur et rotation ; trait → extrémités ; séparateur → longueur ; formes → 8 + rotation. */
export function handlesFor(o: SpecObject): HandleId[] {
  if (o.type === "text") return ["w", "e", "rot"];
  // Bloc : pas de poignée de rotation (les côtés des ports ont un sens) ; le champ Rotation reste disponible.
  if (o.type === "block") return ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
  // État : un cercle, redimensionné par ses coins (proportions conservées).
  if (o.type === "state") return ["nw", "ne", "se", "sw"];
  // Tableau : largeur seulement (colonnes mises à l'échelle) ; la hauteur suit le contenu.
  if (o.type === "table") return ["w", "e"];
  // Instance de composant composite : contenu figé par la définition, on la déplace seulement.
  if (o.type === "instance") return [];
  // Chronogramme, pipeline assembleur : taille donnée par leur contenu (panneau).
  if (o.type === "timing" || o.type === "asmpipe" || o.type === "filetree") return [];
  // Champs de bits : la largeur règle celle d'un bit, la hauteur l'échelle (textes compris).
  if (o.type === "bitfield") return ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
  // Code : largeur seulement (hauteur = lignes) ; formule : taille réglée par son corps (panneau).
  if (o.type === "code" || o.type === "caption" || o.type === "toc") return ["w", "e"];
  if (o.type === "math") return [];
  if (o.type === "plot") return ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
  const k = shapeProps(o).shape;
  if (k === "line") return ["p1", "p2"];
  if (k === "separator") return ["w", "e", "rot"];
  return ["nw", "n", "ne", "e", "se", "s", "sw", "w", "rot"];
}

/** Curseur d'une poignée de redimensionnement, tourné avec l'objet (par pas de 45°). */
export function cursorFor(h: Handle, rot: number): string {
  const order: Handle[] = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];
  const i = (order.indexOf(h) + Math.round(rot / 45) + 800) % 8;
  return order[i]!;
}

/** Bord magnétique : guide le plus proche, sinon grille. */
export function snapCoord(lines: Guide[], v: number, tol: number, step?: number, origin?: number): number {
  const g = nearestGuide(lines, v, tol);
  if (g) return g.at;
  if (step && origin !== undefined) return origin + Math.round((v - origin) / step) * step;
  return v;
}

export const fmt = (v: number) => (Math.round(v * 10) / 10).toFixed(1).replace(".", ",");

export type { Clip };
export { SVG_NS, deleteObjects };

/** Propriétés du tableau d'un outil « table:<modèle> » ou « table:<lignes>x<colonnes> ». */
export function tableFromTool(tool: string, width: number): TableProps {
  const spec = tool.slice(6), m = /^(\d+)x(\d+)$/.exec(spec);
  if (m) return blankTable(Number(m[1]), Number(m[2]), width);
  return TABLE_TEMPLATES.find(t => t.id === spec)?.props ?? blankTable(3, 3, width);
}

