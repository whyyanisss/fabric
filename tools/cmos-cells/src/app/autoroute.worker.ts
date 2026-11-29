import { autoLayout, type AutoResult } from "../core/autoroute.ts";
import { circuit, type Schematic } from "../core/schematic.ts";
import type { Rules } from "../core/types.ts";

/**
 * Layout automatique dans un fil à part : le calcul peut durer plusieurs secondes sans figer l'éditeur, et
 * l'abandonner revient à arrêter ce fil.
 */

export interface AutoRequest { schematic: Schematic; bulk: { n: string; p: string }; rules: Rules; name: string }
export type AutoReply = { result: AutoResult } | { error: string };

const scope = self as unknown as { onmessage: (e: MessageEvent<AutoRequest>) => void; postMessage(m: AutoReply): void };

scope.onmessage = e => {
  const { schematic, bulk, rules, name } = e.data;
  try { scope.postMessage({ result: autoLayout(circuit(schematic, bulk), rules, name) }); }
  catch (err) { scope.postMessage({ error: (err as Error).message }); }
};
