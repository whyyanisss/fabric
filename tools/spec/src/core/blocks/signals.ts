import type { RtDoc, RtMark } from "../text/index.ts";
import type { TableProps } from "../tables/tables.ts";
import type { BlockProps, Port } from "./blocks.ts";

/**
 * Tableau des signaux d'un bloc : une ligne par port (entrées, puis bidirectionnels, puis sorties), colonnes Signal et
 * Description. La description est vide, sauf pour les sorties d'une extraction de bits (`a[7:4]`).
 */

const para = (s: string, marks?: RtMark[]): RtDoc => (s ? { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: s, ...(marks ? { marks } : {}) }] }] } : { type: "doc", content: [{ type: "paragraph" }] });
const head = (s: string) => ({ text: para(s, [{ type: "strong" }]) });
const code = (s: string) => ({ text: para(s, s ? [{ type: "code" }] : undefined) });
const txt = (s: string) => ({ text: para(s) });

const ORDER: Record<Port["dir"], number> = { in: 0, inout: 1, out: 2 };

export function signalTableProps(p: BlockProps): TableProps {
  const ports = [...p.ports].sort((a, b) => ORDER[a.dir] - ORDER[b.dir]);
  const input = p.ports.find(x => x.dir === "in")?.name ?? "a";
  const desc = (pt: Port) => (pt.bits ? (pt.bits[0] === pt.bits[1] ? `${input}[${pt.bits[0]}]` : `${input}[${pt.bits[0]}:${pt.bits[1]}]`) : "");
  const nameW = Math.min(60, Math.max(22, Math.ceil(Math.max(0, ...ports.map(x => x.name.length)) * 1.75 + 6)));
  return {
    cols: [nameW, 100],
    headerRows: 1, borders: "all", template: "signals",
    cells: [
      ["Signal", "Description"].map(head),
      ...ports.map(pt => [code(pt.name), desc(pt) ? code(desc(pt)) : txt("")])
    ]
  };
}
