import { CURRENT_VERSION, FORMAT } from "./types.ts";
import { upgradeDocumentPorts } from "./legacyPorts.ts";

/**
 * Cadre de migration du format.
 *
 * Règle : `MIGRATIONS[n]` transforme un document de version `n` en document de version `n + 1`. On n'écrit
 * jamais qu'en version courante ; on lit toutes les versions passées. Une migration est une fonction pure qui
 * reçoit une copie (elle peut donc la modifier) et ne doit jamais supprimer d'information sans équivalent.
 *
 * Version 2 : la place d'un port est une fraction de son côté (voir legacyPorts.ts).
 */
export type Migration = (doc: Record<string, unknown>) => Record<string, unknown>;

export const MIGRATIONS: Readonly<Record<number, Migration>> = { 1: upgradeDocumentPorts };

export type MigrateResult =
  | { status: "ok"; doc: Record<string, unknown>; from: number }
  | { status: "newer"; version: number }
  | { status: "error"; error: string };

export function migrate(
  raw: unknown,
  migrations: Readonly<Record<number, Migration>> = MIGRATIONS,
  target: number = CURRENT_VERSION
): MigrateResult {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { status: "error", error: "le document n'est pas un objet JSON" };
  const src = raw as Record<string, unknown>;
  if (src.format !== FORMAT) return { status: "error", error: `ce fichier n'est pas un document SPEC (format "${String(src.format)}")` };
  const from = src.version;
  if (typeof from !== "number" || !Number.isInteger(from) || from < 1) return { status: "error", error: `version invalide (${String(from)})` };
  if (from > target) return { status: "newer", version: from };

  let doc = structuredClone(src);
  for (let v = from; v < target; v++) {
    const step = migrations[v];
    if (!step) return { status: "error", error: `aucune migration de la version ${v} vers ${v + 1}` };
    try {
      doc = step(doc);
    } catch (e) {
      return { status: "error", error: `échec de la migration ${v} → ${v + 1} : ${(e as Error).message}` };
    }
    if (doc.version !== v + 1) return { status: "error", error: `la migration ${v} → ${v + 1} n'a pas mis à jour le numéro de version` };
  }
  return { status: "ok", doc, from };
}
