/** Lecture de l'édition « Bilan du … au … » de Kelio (PDF) : les jours, les pointages retenus et les temps. */
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";

export interface TextItem { page: number; x: number; y: number; text: string }
export interface Day {
  date: string;
  /** Minutes planifiées (amplitude) et travaillées (pauses retirées). */
  planned: number;
  worked: number;
  /** Présences retenues par Kelio : [entrée, sortie] en minutes depuis minuit. */
  spans: [number, number][];
  events: string;
}
export interface Sheet { from: string; to: string; days: Day[]; total: number | null; contractHours: number | null }

const decoder = new TextDecoder("windows-1252");

/** Chaîne PDF « (…) » → texte : échappements \( \) \\ \n et octaux. */
const unescapePdf = (s: string): string => s.replace(/\\([0-7]{1,3}|[\s\S])/g, (_, c: string) =>
  /^[0-7]/.test(c) ? String.fromCharCode(parseInt(c, 8)) : ({ n: "\n", r: "\r", t: "\t" } as Record<string, string>)[c] ?? c);

/** Opérateurs de texte d'une page (WinAnsi), placés par Tm/Td dans le repère courant (q, Q, cm). */
export function textOps(content: string, page: number): TextItem[] {
  const out: TextItem[] = [];
  const num = "(-?[\\d.]+)";
  const re = new RegExp(`(?:\\((?:\\\\[\\s\\S]|[^\\\\()])*\\)|<[0-9A-Fa-f]*>)\\s*Tj|${num} ${num} ${num} ${num} ${num} ${num} Tm|${num} ${num} Td|${num} ${num} ${num} ${num} ${num} ${num} cm|\\b(?:BT|q|Q)\\b`, "g");
  let x = 0, y = 0;
  // Repère courant [a b c d e f] et sa pile.
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack: number[][] = [];
  const seen = new Set<string>();
  for (const m of content.matchAll(re)) {
    if (m[0] === "BT") { x = 0; y = 0; }
    else if (m[0] === "q") stack.push(ctm);
    else if (m[0] === "Q") ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
    else if (m[0].endsWith("cm")) {
      const [a, b, c, d, e, f] = m.slice(9, 15).map(Number) as [number, number, number, number, number, number];
      const [A, B, C, D, E, F] = ctm as [number, number, number, number, number, number];
      ctm = [a * A + b * C, a * B + b * D, c * A + d * C, c * B + d * D, e * A + f * C + E, e * B + f * D + F];
    }
    else if (m[0].endsWith("Tm")) { x = +m[5]!; y = +m[6]!; }
    else if (m[0].endsWith("Td")) { x += +m[7]!; y += +m[8]!; }
    else {
      // Deux écritures possibles d'une chaîne : (texte) ou <hexadécimal>.
      const raw = m[0][0] === "<"
        ? m[0].slice(1, m[0].indexOf(">")).replace(/../g, h => String.fromCharCode(parseInt(h, 16)))
        : unescapePdf(m[0].slice(1, m[0].lastIndexOf(")")));
      const text = decoder.decode(Uint8Array.from(raw, c => c.charCodeAt(0))).trim();
      const px = ctm[0]! * x + ctm[2]! * y + ctm[4]!, py = ctm[1]! * x + ctm[3]! * y + ctm[5]!;
      // Les fiches de paie écrivent chaque chaîne deux fois au même endroit.
      const id = `${px.toFixed(1)} ${py.toFixed(1)} ${text}`;
      if (text && !seen.has(id)) { seen.add(id); out.push({ page, x: px, y: py, text }); }
    }
  }
  return out;
}

export async function pdfText(bytes: Uint8Array): Promise<TextItem[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().flatMap((p, page) => {
    const contents = p.node.Contents();
    const streams = contents instanceof PDFArray ? contents.asArray().map(r => doc.context.lookup(r)) : [contents];
    const text = streams.map(s => s instanceof PDFRawStream
      ? Array.from(decodePDFRawStream(s).decode(), b => String.fromCharCode(b)).join("") : "").join("\n");
    return textOps(text, page);
  });
}

const minutes = (s: string): number | null => {
  const m = /^(\d{1,3}):([0-5]\d)$/.exec(s);
  return m ? +m[1]! * 60 + +m[2]! : null;
};
const iso = (d: string, m: string, y: string) => `${y}-${m}-${d}`;

/*
 * Colonnes du tableau (points PDF) : date < 54 ≤ horaire < 82 ≤ présences < 315 ≤ planifié < 340 ≤ travaillé < 365 ≤ événements.
 * Chaque jour occupe trois lignes de présences : badgées, corrigées, puis retenues (la plus basse).
 */
export function parseKelio(items: TextItem[]): Sheet {
  const range = items.map(i => /Du (\d\d)\/(\d\d)\/(\d{4}) au (\d\d)\/(\d\d)\/(\d{4})/.exec(i.text)).find(Boolean);
  if (!range) throw new Error("Ce PDF n'est pas un bilan Kelio : la période « Du … au … » est introuvable.");
  const from = iso(range[1]!, range[2]!, range[3]!), to = iso(range[4]!, range[5]!, range[6]!);

  const dayRe = /^(?:lun|mar|mer|jeu|ven|sam|dim)\. (\d\d)\/(\d\d)$/;
  const days: Day[] = [];
  for (const item of items) {
    const m = item.x < 54 ? dayRe.exec(item.text) : null;
    if (!m) continue;
    // Une période à cheval sur deux années : les mois d'avant le début appartiennent à l'année suivante.
    let date = iso(m[1]!, m[2]!, range[3]!);
    if (date < from) date = iso(m[1]!, m[2]!, range[6]!);
    const block = items.filter(i => i.page === item.page && i.y <= item.y + 2 && i.y > item.y - 24);
    const top = block.filter(i => Math.abs(i.y - item.y) < 3);
    const cell = (a: number, b: number) => top.find(i => i.x >= a && i.x < b)?.text ?? "";
    const times = block.filter(i => i.x >= 82 && i.x < 315 && minutes(i.text) !== null);
    const low = Math.min(...times.map(t => t.y));
    const kept = times.filter(t => t.y - low < 3).sort((a, b) => a.x - b.x).map(t => minutes(t.text)!);
    const spans: [number, number][] = [];
    for (let k = 0; k + 1 < kept.length; k += 2) spans.push([kept[k]!, kept[k + 1]!]);
    days.push({
      date, spans,
      planned: minutes(cell(315, 340)) ?? 0,
      worked: minutes(cell(340, 365)) ?? 0,
      events: block.filter(i => i.x >= 365).map(i => i.text).join(" ")
    });
  }
  if (!days.length) throw new Error("Aucun jour trouvé dans ce bilan Kelio.");

  const label = items.find(i => i.text === "Effectif");
  const total = label ? items.filter(i => i.page === label.page && Math.abs(i.y - label.y) < 3 && i.x > label.x)
    .map(i => minutes(i.text)).find(v => v !== null) ?? null : null;
  const sum = days.reduce((s, d) => s + d.worked, 0);
  if (total !== null && sum !== total) throw new Error(`Lecture incomplète : ${sum} minutes lues, ${total} annoncées par Kelio.`);
  const cycle = items.map(i => /- (\d+(?:[.,]\d+)?) ?h -/.exec(i.text)).find(Boolean);
  return { from, to, days, total, contractHours: cycle ? +cycle[1]!.replace(",", ".") : null };
}
