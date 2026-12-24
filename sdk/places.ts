import type { FindDisk } from "./find.ts";
import { fold } from "./text.ts";

/**
 * Endroits d'un document SPEC où l'on peut aller : ses titres et ses légendes. Pur (la lecture passe par `disk`) :
 * partagé par Ctrl+K, le lanceur et les liens entre cours.
 *
 * Adresse d'un endroit (`at`, dans l'adresse de la page et dans les liens) :
 *   t:<titre>       un titre, retrouvé par son texte
 *   c:<étiquette>   une légende (« fig1 »), qui garde son étiquette quand les numéros changent
 *   p:<n>[@<y>]     une page, à y mm du haut
 */
export interface Place { kind: "titre" | "figure" | "tableau" | "équation"; text: string; page: number; level: number; at: string }

interface Obj { type?: string; hidden?: boolean; x?: number; y?: number; props?: { content?: { content?: Node[] }; kind?: string; text?: string; label?: string; breaks?: [number, number][]; flow?: boolean } }
interface Node { type?: string; text?: string; attrs?: { level?: number }; content?: Node[] }
interface Doc { pages?: { id?: string; kind?: string; order?: string[]; continues?: string }[]; objects?: Record<string, Obj> }

const plain = (n: Node): string => n.text ?? (n.content ?? []).map(plain).join("");
const CAPTION = { figure: ["figure", "Figure"], table: ["tableau", "Tableau"], equation: ["équation", "Équation"] } as const;

export function placesOf(json: string): Place[] {
  let d: Doc;
  try { d = JSON.parse(json) as Doc; } catch { return []; }
  const pages = (d.pages ?? []).filter(p => p.kind !== "master"), out: Place[] = [], count = { figure: 0, table: 0, equation: 0 };
  pages.forEach((p, i) => {
    const objs = (p.order ?? []).map(id => ({ id, o: d.objects?.[id] })).filter((x): x is { id: string; o: Obj } => !!x.o && !x.o.hidden)
      .sort((a, b) => (a.o.y ?? 0) - (b.o.y ?? 0) || (a.o.x ?? 0) - (b.o.x ?? 0));
    for (const { id, o } of objs) {
      if (o.type === "caption") {
        const kind = (o.props?.kind ?? "figure") as keyof typeof CAPTION, c = CAPTION[kind];
        if (!c) continue;
        const text = (o.props?.text ?? "").trim();
        out.push({ kind: c[0], text: `${c[1]} ${++count[kind]}${text ? ` · ${text}` : ""}`, page: i + 1, level: 4, at: `c:${o.props?.label ?? ""}` });
      }
      if (o.type !== "text") continue;
      // Texte de cours : ses titres tombent sur la page de la suite qui les porte.
      const suites = pages.flatMap((q, n) => (q.continues === id ? [n + 1] : []));
      (o.props?.content?.content ?? []).forEach((b, bi) => {
        if (b.type !== "heading") return;
        const text = plain(b).trim(), part = (o.props?.breaks ?? []).filter(k => k[1] <= bi).length;
        if (text && !text.includes("{{")) out.push({ kind: "titre", text, page: part ? suites[part - 1] ?? i + 1 : i + 1, level: b.attrs?.level ?? 1, at: `t:${text}` });
      });
    }
  });
  return out;
}

export type At = { kind: "title" | "caption"; text: string } | { kind: "page"; page: number; y: number };

export function readAt(at: string): At | null {
  const m = /^([tcp]):(.+)$/s.exec(at);
  if (!m) return null;
  if (m[1] !== "p") return { kind: m[1] === "t" ? "title" : "caption", text: m[2]! };
  const p = /^(\d+)(?:@(-?\d+))?$/.exec(m[2]!);
  return p ? { kind: "page", page: +p[1]!, y: +(p[2] ?? 0) } : null;
}

/** Le titre visé : le même texte, sinon à la casse et aux accents près, sinon le premier qui le contient. */
export function findTitle<T extends { text: string }>(list: T[], text: string): T | undefined {
  const f = fold(text).trim();
  return list.find(x => x.text === text) ?? list.find(x => fold(x.text).trim() === f) ?? list.find(x => fold(x.text).includes(f));
}

/* ---------- Liens entre documents ---------- */

/** Lien vers un endroit : `fabric:S1/ARCHI.spec.json#t:Caches`, ou `fabric:#c:fig1` dans le document même. */
export const linkTo = (rel: string, at: string): string => `fabric:${rel.split("/").map(encodeURIComponent).join("/")}#${encodeURIComponent(at)}`;
export function readLink(href: string): { rel: string; at: string } | null {
  const m = /^fabric:([^#]*)#?(.*)$/.exec(href);
  if (!m) return null;
  try { return { rel: decodeURIComponent(m[1]!), at: decodeURIComponent(m[2]!) }; } catch { return null; }
}

/** Endroits de tous les documents, relus seulement quand un fichier a changé. */
export class Places {
  private readonly cache = new Map<string, { at: number | null; places: Place[] }>();
  private readonly disk: Pick<FindDisk, "readText" | "mtimes">;
  constructor(disk: Pick<FindDisk, "readText" | "mtimes">) { this.disk = disk; }

  async of(files: string[]): Promise<Map<string, Place[]>> {
    const list = files.filter(f => f.toLowerCase().endsWith(".spec.json")), times = await this.disk.mtimes(list), out = new Map<string, Place[]>();
    await Promise.all(list.map(async (file, i) => {
      const at = times[i] ?? null;
      let known = this.cache.get(file);
      if (!known || known.at !== at) {
        try { known = { at, places: placesOf(await this.disk.readText(file)) }; } catch { return; }
        this.cache.set(file, known);
      }
      out.set(file, known.places);
    }));
    return out;
  }
}
