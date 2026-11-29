import type { Id, SpecDocument, SpecObject } from "../model/types.ts";
import { newId } from "../model/ids.ts";
import { insertPage, setupOf } from "../model/pageOps.ts";
import type { FontSet } from "../text/fonts.ts";
import type { RtDoc } from "../text/richtext.ts";
import { PITCH, blockNaturalSize, blockProps, type BlockProps, type Port, type Side } from "../blocks/blocks.ts";
import { createTable, type TableProps } from "../tables/tables.ts";
import { createState, stateMinD } from "../fsm/fsm.ts";
import { createTransition } from "../connectors/connectors.ts";
import type { VFsm, VModule, VPort } from "./parse.ts";

/**
 * Du Verilog au document (jalon J13) : un module devient un bloc (vrais ports et largeurs), un tableau des entrées /
 * sorties, un tableau des paramètres, et ses machines à états un diagramme. Le bloc garde le lien vers sa source
 * (`props.source` : fichier relatif au document + module) pour être resynchronisé quand le code change.
 */

export interface SourceLink { file: string; module: string }
export const sourceOf = (o: SpecObject): SourceLink | undefined => (o.type === "block" ? (o.props.source as SourceLink | undefined) : undefined);

const snap = (v: number) => Math.round(v / PITCH) * PITCH;
const sideOf = (p: VPort): Side => (p.dir === "in" ? "left" : "right");
const toPort = (p: VPort): Port => ({ id: newId("pt"), name: p.name, dir: p.dir, width: p.width, side: sideOf(p), ...(p.clock ? { clock: true } : {}) });

/** Bloc d'un module : entrées à gauche (horloges en premier), sorties et bidirectionnels à droite. */
export function moduleBlock(m: VModule, page: Id, x: number, y: number, fonts: FontSet, source?: SourceLink): SpecObject {
  const ins = m.ports.filter(p => p.dir === "in"), outs = m.ports.filter(p => p.dir !== "in");
  const ports = [...ins.filter(p => p.clock), ...ins.filter(p => !p.clock), ...outs].map(toPort);
  const props: BlockProps & { source?: SourceLink } = {
    title: m.name, category: "processing", variant: "solid", form: "rect", ports,
    ...(m.params.some(p => !p.local) ? { subtitle: m.params.filter(p => !p.local).slice(0, 3).map(p => `${p.name}=${p.value.replace(/_/g, "")}`).join(" ") } : {}),
    ...(source ? { source } : {})
  };
  const o: SpecObject = { id: newId("o"), page, type: "block", x: snap(x), y: snap(y), w: 0, h: 0, rot: 0, locked: false, hidden: false, group: null, props: props as unknown as Record<string, unknown>, style: {} };
  const n = blockNaturalSize(o, fonts);
  o.w = Math.max(n.w, 40); o.h = n.h;
  return o;
}

const code = (s: string): RtDoc => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: s, marks: [{ type: "code" }] }] }] });
const plain = (s: string): RtDoc => (s ? { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: s }] }] } : { type: "doc", content: [{ type: "paragraph" }] });
const bold = (s: string): RtDoc => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: s, marks: [{ type: "strong" }] }] }] });
const DIR_LABEL = { in: "entrée", out: "sortie", inout: "bidir." } as const;

/** Tableau des entrées / sorties : signal, sens, largeur (et intervalle), description (commentaire de fin de ligne). */
export function moduleIoTable(m: VModule, page: Id, x: number, y: number, fonts: FontSet): SpecObject {
  const props: TableProps = {
    cols: [32, 18, 40, 90], headerRows: 1, borders: "all", zebra: true, template: "io",
    cells: [
      ["Signal", "Sens", "Largeur", "Description"].map(h => ({ text: bold(h) })),
      ...m.ports.map(p => [
        { text: code(p.name) }, { text: plain(DIR_LABEL[p.dir]) },
        { text: p.range && p.width > 1 ? code(`${p.width}  ${p.range}`) : plain(String(p.width)) },
        { text: plain(p.desc ?? "") }
      ])
    ]
  };
  return createTable(page, x, y, props, fonts);
}

/** Paramètres du module (hors `localparam` et codes d'états) : nom, valeur par défaut, valeur calculée, description. */
export function moduleParamTable(m: VModule, page: Id, x: number, y: number, fonts: FontSet): SpecObject | null {
  const states = new Set(m.fsms.flatMap(f => f.states));
  const list = m.params.filter(p => !p.local && !states.has(p.name));
  if (!list.length) return null;
  const props: TableProps = {
    cols: [34, 44, 102], headerRows: 1, borders: "all", zebra: true,
    cells: [
      ["Paramètre", "Défaut", "Description"].map(h => ({ text: bold(h) })),
      ...list.map(p => [{ text: code(p.name) }, { text: code(p.value + (p.num !== undefined && String(p.num) !== p.value.replace(/_/g, "") ? ` (= ${p.num})` : "")) }, { text: plain(p.desc ?? "") }])
    ]
  };
  return createTable(page, x, y, props, fonts);
}

/**
 * Diagramme d'une machine à états : états sur un cercle (dans l'ordre du `case`), état de reset initial, une
 * transition par affectation, sa condition en étiquette. Renvoie les objets à ajouter (états puis transitions).
 */
export function fsmObjects(doc: SpecDocument, f: VFsm, page: Id, cx: number, cy: number, fonts: FontSet): SpecObject[] {
  const n = f.states.length;
  const r = n <= 2 ? 20 : Math.max(22, (n * 22) / (2 * Math.PI));
  const out: SpecObject[] = [], byName = new Map<string, SpecObject>();
  const scratch: SpecDocument = { ...doc, objects: { ...doc.objects } };
  // L'état de reset en premier (en haut), puis l'ordre du case.
  const order = f.reset ? [f.reset, ...f.states.filter(s => s !== f.reset)] : f.states;
  order.forEach((name, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
    const s = createState(scratch, page, snap(cx + r * Math.cos(a)), snap(cy + r * Math.sin(a)), fonts);
    s.props = { name, ...(i === 0 ? { initial: true } : {}) };
    const d = Math.max(s.w, stateMinD(s, fonts));
    s.x = snap(cx + r * Math.cos(a)) - d / 2; s.y = snap(cy + r * Math.sin(a)) - d / 2; s.w = d; s.h = d;
    scratch.objects[s.id] = s;
    out.push(s); byName.set(name, s);
  });
  for (const t of f.transitions) {
    const a = byName.get(t.from), b = byName.get(t.to);
    if (!a || !b) continue;
    const c = createTransition(scratch, newId("o"), page, a.id, b.id, t.cond || undefined);
    scratch.objects[c.id] = c;
    out.push(c);
  }
  return out;
}

/* ---------- Import dans une page ---------- */

export interface ImportChoice { module: VModule; block: boolean; io: boolean; params: boolean; fsm: boolean }

/**
 * Pose ce qui a été choisi SOUS le contenu de la page : bloc (lié à `file`), tableau des E/S (suite sur les pages
 * suivantes s'il est long), tableau des paramètres, machines à états. Quand la place manque, une page est insérée
 * après (même format, même page modèle). Renvoie les objets créés et la dernière page utilisée.
 */
export function importModule(d: SpecDocument, pageId: Id, file: string, c: ImportChoice, fonts: FontSet): { ids: Id[]; page: Id } {
  let page = d.pages.find(p => p.id === pageId) ?? d.pages[0]!;
  if (page.kind === "master") page = d.pages.find(p => p.kind !== "master") ?? page;
  const [mt, , mb, ml] = page.margins;
  const ids: Id[] = [];
  let y = Math.max(mt, ...page.order.map(id => d.objects[id]).filter((o): o is SpecObject => !!o && !o.hidden).map(o => o.y + o.h + 8));
  const room = (h: number) => {
    if (y + h <= page.size.h - mb || y <= mt + 1) return;
    const np = insertPage(d, d.pages.indexOf(page) + 1, setupOf(page));
    if (page.master) np.master = page.master;
    page = np; y = mt;
  };
  const add = (o: SpecObject) => { o.page = page.id; d.objects[o.id] = o; page.order.push(o.id); ids.push(o.id); };
  const m = c.module;
  if (c.block) {
    const b = moduleBlock(m, page.id, ml + 5, y, fonts, { file, module: m.name });
    room(b.h); b.y = snap(y); add(b); y = b.y + b.h + 10;
  }
  if (c.io) {
    const t = moduleIoTable(m, page.id, ml, y, fonts);
    t.props = { ...t.props, split: true };
    room(Math.min(t.h, 40)); t.y = y; add(t); y += t.h + 10;
  }
  if (c.params) {
    const t = moduleParamTable(m, page.id, ml, y, fonts);
    if (t) { room(Math.min(t.h, 40)); t.y = y; add(t); y += t.h + 10; }
  }
  if (c.fsm) for (const f of m.fsms) {
    const n = f.states.length, r = n <= 2 ? 20 : Math.max(22, (n * 22) / (2 * Math.PI)), h = 2 * r + 40;
    room(h);
    for (const o of fsmObjects(d, f, page.id, snap(ml + r + 30), y + r + 18, fonts)) add(o);
    y += h + 10;
  }
  return { ids, page: page.id };
}

/* ---------- Resynchronisation ---------- */

export interface PortDiff { added: VPort[]; removed: Port[]; changed: { port: Port; to: VPort; what: string }[] }

/** Différences entre les ports d'un bloc et ceux de son module (par nom). Vide si tout correspond. */
export function diffPorts(o: SpecObject, m: VModule): PortDiff {
  const ports = blockProps(o).ports, d: PortDiff = { added: [], removed: [], changed: [] };
  for (const v of m.ports) {
    const p = ports.find(x => x.name === v.name);
    if (!p) { d.added.push(v); continue; }
    const what = [p.dir !== v.dir ? `${DIR_LABEL[p.dir]} → ${DIR_LABEL[v.dir]}` : "", p.width !== v.width ? `${p.width} → ${v.width} bits` : ""].filter(Boolean).join(", ");
    if (what) d.changed.push({ port: p, to: v, what });
  }
  for (const p of ports) if (!m.ports.some(v => v.name === p.name)) d.removed.push(p);
  return d;
}

export const isInSync = (d: PortDiff) => !d.added.length && !d.removed.length && !d.changed.length;

/** Résumé court : « +2 −1 ~1 » / « à jour ». */
export function diffSummary(d: PortDiff): string {
  if (isInSync(d)) return "à jour";
  return [d.added.length ? `+${d.added.length}` : "", d.removed.length ? `−${d.removed.length}` : "", d.changed.length ? `~${d.changed.length}` : ""].filter(Boolean).join(" ");
}

/**
 * Nouvelles propriétés du bloc d'après le module : les ports gardés conservent leur identifiant (les fils restent
 * attachés) et leur côté — sauf si leur sens change d'entrée à sortie ; les nouveaux sont ajoutés de leur côté ; les
 * disparus sont retirés (leurs fils deviennent libres).
 */
export function syncedProps(o: SpecObject, m: VModule): Record<string, unknown> {
  const p = blockProps(o);
  const ports: Port[] = m.ports.map(v => {
    const old = p.ports.find(x => x.name === v.name);
    if (!old) return toPort(v);
    const flipped = (old.dir === "in") !== (v.dir === "in");
    return { ...old, dir: v.dir, width: v.width, side: flipped ? sideOf(v) : old.side, ...(v.clock ? { clock: true } : {}) };
  });
  return { ...o.props, ports };
}
