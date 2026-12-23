import { canvas, H, mix, tools, variant, W, type Palette } from "./paint.ts";
import { SCHOOL, type CoverInfo, type CoverModel, type Line } from "./types.ts";

/** Page de garde « Tranche » : une galette de silicium et ses puces, un grand titre dessous. Une mention laissée vide disparaît. */

const n = (v: number) => String(Math.round(v * 100) / 100);
const disc = (x: number, y: number, r: number) => `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0z`;
const fill = (d: string, color: string) => `<path fill="${color}" d="${d}"/>`;

const meta = (i: CoverInfo): [string, string][] => ([
  ["Auteur", i.author], ["Date", i.date], ["Encadrant", i.supervisor ?? ""], ["Version", i.version ?? ""]
] as [string, string][]).filter(([, value]) => value);

/** Corps et nombre de lignes d'un titre qui doit tenir dans `max` × `rows` (caractère gras : environ .53 corps). */
function fit(text: string, mm: number, max: number, rows: number): { mm: number; rows: number } {
  for (;; mm *= .95) {
    let used = 1, line = 0, wide = false;
    for (const w of text.split(" ")) {
      const l = w.length * mm * .53;
      wide ||= l > max;
      if (line && line + mm * .25 + l > max) { used++; line = l; } else line += (line ? mm * .25 : 0) + l;
    }
    if ((used <= rows && !wide) || mm < 7) return { mm, rows: Math.min(used, rows) };
  }
}
function wafer({ seed }: CoverInfo, p: Palette): string {
  const { hash, noise } = tools(seed, p), { v: vary } = variant(seed), c = canvas();
  const cx = vary(1, 142, 60, 160), cy = vary(2, 62, 40, 66), R = 128, dw = 11.6, dh = 14.4, phase = vary(3, .9, 0, 6.3), steps = 18;
  const tone = (t: number) => mix(mix(p.night, p.base, .28), p.paper, Math.round(Math.min(1, Math.max(0, t)) * steps) / steps);
  for (let a = -12; a <= 12; a++) for (let b = -10; b <= 10; b++) {
    const x = cx + a * dw, y = cy + b * dh;
    if (Math.hypot(Math.abs(a * dw + dw / 2) + dw / 2, Math.abs(b * dh + dh / 2) + dh / 2) > R - 3.5) continue;
    /* Reflet tournant, comme la lumière sur une galette polie. */
    const angle = Math.atan2(b * dh + dh / 2, a * dw + dw / 2), far = Math.hypot(a * dw, b * dh) / R;
    const v = (.5 + .5 * Math.cos(angle * 2 + phase + far * 1.6)) ** 2.2 * .9 + (noise(a / 3, b / 3, 90) - .5) * .16 + .06;
    if (hash(a, b, 91) < .022) { c.rect(p.accent2, x + .35, y + .35, dw - .7, dh - .7); continue; }
    c.rect(tone(v), x + .35, y + .35, dw - .7, dh * .56);
    c.rect(tone(v * .8), x + .35, y + .65 + dh * .56, dw * .42, dh * .44 - 1);
    c.rect(tone(v * 1.18), x + .65 + dw * .42, y + .65 + dh * .56, dw * .58 - 1, dh * .44 - 1);
  }
  return fill(`M0 0h${W}v${H}H0z`, p.night) + fill(disc(cx, cy, R), mix(p.night, p.base, .3)) + `<path fill="none" stroke="${mix(p.night, p.paper, .5)}" stroke-width=".35" d="${disc(cx, cy, R - 1.4)}"/>` + c.svg();
}

export const TRANCHE: CoverModel = {
  id: "tranche", label: "Tranche", palette: "ardoise",
  design(i, p) {
    const ink = p.paper, soft = mix(p.paper, p.night, .3), f = fit(i.title, 19, 184, 3);
    const lines: Line[] = [
      /* Le titre grandit vers le haut : sa dernière ligne reste à la même place. */
      { x: 13, y: 249 - (f.rows - 1) * f.mm * 1.25, mm: f.mm, text: i.title, color: ink, bold: true, tight: true, max: 184, rows: f.rows },
      ...(i.subtitle ? [{ x: 13, y: 266, mm: 4.8, text: i.subtitle, color: ink, max: 84, rows: 1 }] : []),
      { x: 13, y: 284, mm: 3.4, text: `${i.kind || "Rapport de projet"} · ${SCHOOL}`, color: soft, max: 94, rows: 1 },
      ...meta(i).flatMap(([label, value], k): Line[] => {
        const x = 112 + (k % 2) * 45, y = 264 + Math.floor(k / 2) * 14;
        return [{ x, y, mm: 2.9, text: label, color: soft }, { x, y: y + 5.4, mm: 3.8, text: value, color: ink, max: 40, rows: 1 }];
      })
    ];
    return { art: wafer(i, p), lines };
  }
};
