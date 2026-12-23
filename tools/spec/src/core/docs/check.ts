import type { Id, SpecDocument, SpecObject } from "../model/types.ts";
import { boundsOf } from "../model/objectOps.ts";
import { outsideObjects } from "../model/pageOps.ts";
import { blockProps, type Port } from "../blocks/blocks.ts";
import { connectorProps, isFree, wireLine, type End } from "../connectors/connectors.ts";
import { onWire } from "../connectors/junctions.ts";
import { checkMachine, machineOf } from "../fsm/machine.ts";
import { plainText, type RtDoc } from "../text/richtext.ts";
import { embedsOf } from "../text/textobject.ts";
import { CAPTION_LABEL, brokenRefs, captionProps, captions, contentPages } from "./docfields.ts";

/**
 * Vérification du document avant de le rendre : ce qui serait faux ou manquant sur le papier (renvoi cassé, objet hors
 * page, légende sans texte), et ce qui cloche dans les schémas (fil en l'air, entrée pilotée deux
 * fois, machine à états incomplète). Pur : l'interface affiche la liste et mène à chaque objet.
 */

export type Level = "error" | "warn" | "info";
export type Fix = "inside" | "delete" | "show";
export interface Finding {
  level: Level;
  msg: string;
  /** Objets concernés, à montrer. */
  ids: Id[];
  /** Page (1 = première page du document) ; 0 : tout le document. */
  page: number;
  /** Réparation sans choix à faire. */
  fix?: Fix;
}

const portKey = (e: End) => ("port" in e ? `${e.obj}:${e.port}` : "");
const s = (n: number) => (n > 1 ? "s" : "");
const quote = (o: SpecObject) => `« ${blockProps(o).title.split("\n")[0] || "sans nom"} »`;
/** Bloc numérique : les bornes d'un composant analogique ne se vérifient pas comme des ports. */
const digital = (o: SpecObject) => o.type === "block" && !blockProps(o).symbol && blockProps(o).category !== "analog";

export function checkDocument(doc: SpecDocument): Finding[] {
  const out: Finding[] = [];
  const add = (level: Level, page: number, msg: string, ids: Id[] = [], fix?: Fix) => out.push({ level, page, msg, ids, ...(fix ? { fix } : {}) });

  for (const key of brokenRefs(doc)) {
    const at = Object.values(doc.objects).filter(o => JSON.stringify(o.props).includes(`ref:${key}`));
    add("error", at[0] ? pageOf(doc, at[0]) : 0, `Renvoi vers une légende absente : ${key}`, at.map(o => o.id));
  }
  const labels = new Map<string, SpecObject[]>();
  for (const { o, page } of captions(doc)) {
    const c = captionProps(o);
    labels.set(c.label, [...(labels.get(c.label) ?? []), o]);
    if (!c.text.trim()) add("warn", page, `${CAPTION_LABEL[c.kind]} ${c.number ?? "?"} sans texte de légende`, [o.id]);
  }
  for (const [label, l] of labels) if (l.length > 1) add("error", pageOf(doc, l[0]!), `${l.length} légendes portent la même étiquette : ${label}`, l.map(o => o.id));

  contentPages(doc).forEach((p, i) => {
    const page = i + 1, objs = p.order.map(id => doc.objects[id]!).filter(Boolean), shown = objs.filter(o => !o.hidden);
    const outside = outsideObjects(doc, p);
    if (outside.length) add("error", page, `${outside.length} objet${s(outside.length)} hors de la page`, outside.map(o => o.id), "inside");
    const hidden = objs.filter(o => o.hidden);
    if (hidden.length) add("info", page, `${hidden.length} objet${s(hidden.length)} masqué${s(hidden.length)} : absent${s(hidden.length)} de l'export`, hidden.map(o => o.id), "show");
    const empty = shown.filter(o => o.type === "text" && !!(o.props.content as RtDoc | undefined)?.content && !plainText(o.props.content as RtDoc).trim() && !embedsOf(o).length
      && !(o.props.content as RtDoc).content.some(b => b.type === "rule"));
    if (empty.length) add("info", page, `${empty.length} zone${s(empty.length)} de texte vide${s(empty.length)}`, empty.map(o => o.id), "delete");
    // Copies exactement superposées : un Ctrl+V de trop, invisible à l'œil.
    const seen = new Map<string, Id>(), twins: Id[] = [];
    for (const o of shown) {
      if (o.type === "connector" || o.type === "text" && empty.includes(o)) continue;
      const b = boundsOf(o), k = JSON.stringify([o.type, b, o.rot, o.style, o.type === "block" ? { ...o.props, ports: blockProps(o).ports.map(({ id: _id, ...x }) => x) } : o.props]);
      if (seen.has(k)) twins.push(o.id); else seen.set(k, o.id);
    }
    if (twins.length) add("warn", page, `${twins.length} copie${s(twins.length)} exactement superposée${s(twins.length)}`, twins, "delete");
    checkWires(doc, shown, page, add);
    checkMachines(doc, shown, page, add);
  });
  const rank: Record<Level, number> = { error: 0, warn: 1, info: 2 };
  return out.map((f, i) => ({ f, i })).sort((a, b) => rank[a.f.level] - rank[b.f.level] || a.f.page - b.f.page || a.i - b.i).map(x => x.f);
}

const pageOf = (doc: SpecDocument, o: SpecObject) => contentPages(doc).findIndex(p => p.id === o.page) + 1;
type Add = (level: Level, page: number, msg: string, ids?: Id[], fix?: Fix) => void;

function checkWires(doc: SpecDocument, objs: SpecObject[], page: number, add: Add): void {
  const wires = objs.filter(o => o.type === "connector"), used = new Set<string>(), drivers = new Map<string, Id[]>();
  const portOf = (e: End): Port | undefined => { const b = "port" in e ? doc.objects[e.obj] : undefined; return b?.type === "block" ? blockProps(b).ports.find(x => "port" in e && x.id === e.port) : undefined; };
  for (const w of wires) {
    const c = connectorProps(w);
    for (const e of [c.from, c.to]) if ("port" in e) used.add(portKey(e));
    const a = portOf(c.from), b = portOf(c.to);
    if ((a && isFree(c.to)) || (b && isFree(c.from))) {
      // Un bout posé sur un autre fil est une dérivation, pas un oubli.
      const free = (isFree(c.to) ? c.to : c.from) as { x: number; y: number };
      if (!wires.some(o => o !== w && onWire(wireLine(o), free))) add("warn", page, `Fil en l'air au départ de « ${(a ?? b)!.name || "?"} »`, [w.id]);
    }
    for (const [src, dst, at] of [[a, b, c.to], [b, a, c.from]] as const) if (src?.dir === "out" && dst?.dir === "in") drivers.set(portKey(at), [...(drivers.get(portKey(at)) ?? []), w.id]);
    if (a?.dir === "out" && b?.dir === "out") add("error", page, `Deux sorties reliées ensemble : ${a.name || "?"} et ${b.name || "?"}`, [w.id]);
  }
  for (const [k, l] of drivers) if (l.length > 1) {
    const [obj, port] = k.split(":") as [Id, string], o = doc.objects[obj]!;
    add("error", page, `Entrée « ${blockProps(o).ports.find(x => x.id === port)?.name || "?"} » de ${quote(o)} pilotée ${l.length} fois`, [obj, ...l]);
  }
  for (const o of objs.filter(digital)) {
    const p = blockProps(o);
    if (!p.ports.some(x => used.has(`${o.id}:${x.id}`))) continue; // bloc d'illustration, sans fil : rien à dire
    const open = p.ports.filter(x => x.dir === "in" && !used.has(`${o.id}:${x.id}`));
    if (open.length) add("info", page, `${quote(o)} : entrée${s(open.length)} non reliée${s(open.length)} (${open.map(x => x.name || "?").join(", ")})`, [o.id]);
  }
}

function checkMachines(doc: SpecDocument, objs: SpecObject[], page: number, add: Add): void {
  const left = new Set(objs.filter(o => o.type === "state").map(o => o.id));
  while (left.size) {
    const m = machineOf(doc, [[...left][0]!]);
    for (const st of m.states) left.delete(st.id);
    if (!m.states.length) break;
    if (m.states.length < 2) continue; // une bulle seule illustre, elle ne fait pas une machine
    for (const f of checkMachine(m)) add(f.level, page, `Machine à états : ${f.msg.charAt(0).toLowerCase()}${f.msg.slice(1)}`, f.ids.length ? f.ids : [m.states[0]!.id]);
  }
}
