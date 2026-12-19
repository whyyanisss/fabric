import { blockProps } from "../../core/blocks/blocks.ts";
import { connectorProps, createConnector, isFree, type Route } from "../../core/connectors/connectors.ts";
import { onWire } from "../../core/connectors/junctions.ts";
import type { Id, SpecDocument, SpecObject } from "../../core/model/types.ts";
import type { Attach } from "./wires.ts";

/**
 * Connexion entre deux accroches : fil orthogonal entre ports de blocs, flèche libre (droite) sinon. Un fil de schéma
 * analogique (sur un composant, ou en dérivation d'un autre fil) est orthogonal et sans pointe : il n'a pas de sens.
 */
export function createConnectorFor(doc: SpecDocument, id: Id, page: Id, from: Attach, to: Attach): SpecObject {
  const ends = [onSinglePin(doc, from), onSinglePin(doc, to)] as const;
  const analog = ends.some(a => !!symbolAt(doc, a) || tapsWire(doc, page, a));
  const route: Route = analog || from.kind === "port" || to.kind === "port" ? "orthogonal" : "straight";
  return createConnector(doc, id, page, ends[0].end, ends[1].end, { route, ...(analog ? { heads: { start: "none", end: "none" } } : {}) });
}

function symbolAt(doc: SpecDocument, a: Attach): SpecObject | null {
  const o = "obj" in a.end ? doc.objects[a.end.obj] : undefined;
  return o?.type === "block" && blockProps(o).symbol ? o : null;
}

/** Borne, masse, alimentation : le bord visé ne veut rien dire, le fil va sur leur unique patte. */
function onSinglePin(doc: SpecDocument, a: Attach): Attach {
  const o = symbolAt(doc, a), ports = o ? blockProps(o).ports : [];
  return o && ports.length === 1 ? { ...a, end: { obj: o.id, port: ports[0]!.id }, kind: "port" } : a;
}

/** Bout libre posé sur un fil sans pointe de la page. */
function tapsWire(doc: SpecDocument, page: Id, a: Attach): boolean {
  const p = a.end;
  if (!isFree(p)) return false;
  return Object.values(doc.objects).some(o => {
    if (o.page !== page || o.type !== "connector") return false;
    const c = connectorProps(o);
    return c.heads?.start === "none" && c.heads?.end === "none" && onWire((c.points ?? []).map(([x, y]) => ({ x: x + o.x, y: y + o.y })), p);
  });
}
