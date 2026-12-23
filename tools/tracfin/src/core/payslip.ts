/** Lecture d'une fiche de paie (PDF) : les taux qui servent au calcul. Ni adresse ni numéro ne sont gardés. */
import type { TextItem } from "./kelio.ts";
import type { Contract } from "./salary.ts";

export interface Payslip { month: string; gross: number; netBeforeTax: number; contract: Partial<Contract> }

/* Colonnes (points PDF) : libellé, puis base ≈ 275–320, taux ≈ 320–370, montant ≈ 370–420. */
const value = (s: string | undefined) => s && /^\d[\d ]*,\d+$/.test(s) ? Number(s.replace(/ /g, "").replace(",", ".")) : null;
const round = (v: number, n = 3) => Math.round(v * 10 ** n) / 10 ** n;

export function parsePayslip(items: TextItem[]): Payslip {
  const period = items.map(i => /Période de paie du\s+\d+\/(\d\d?)\/(\d{4})/.exec(i.text)).find(Boolean);
  if (!period) throw new Error("Ce PDF n'est pas une fiche de paie reconnue : la « Période de paie » est introuvable.");

  /** La ligne dont le libellé commence ainsi : ses colonnes base, taux et montant. */
  const row = (label: RegExp) => {
    const head = items.find(i => i.x < 230 && label.test(i.text));
    if (!head) return null;
    const cells = items.filter(i => i.page === head.page && Math.abs(i.y - head.y) < 4);
    const at = (a: number, b: number) => value(cells.find(i => i.x >= a && i.x < b)?.text) ?? undefined;
    return { label: head.text, base: at(270, 318), rate: at(318, 368), amount: at(368, 421) };
  };

  const base = row(/^1010 /), gross = row(/^9990 BRUT/), net = row(/^29100 /);
  if (!base?.rate || !base.base || !gross?.amount || !net?.amount) throw new Error("Fiche de paie illisible : salaire de base, brut ou net introuvable.");
  const contract: Partial<Contract> = { rate: base.rate };

  const pause = row(/^2770 /);
  const paid = pause?.base ? Math.round(pause.base / base.base * 100) : 0;
  contract.paidBreak = paid;
  contract.weeklyHours = Math.round(base.base * (1 + paid / 100) * 12 / 52 * 4) / 4;

  const sunday = row(/^1728 /)?.label.match(/(\d+)\s*%/);
  if (sunday) contract.sunday = +sunday[1]!;
  const perHour = row(/^1956 /)?.rate;
  if (perHour) contract.perHour = perHour;
  const extra = row(/^2510 /)?.rate;
  if (extra) contract.extraRate = round(extra / 1.1);
  const seniority = row(/^8810 /)?.rate;
  if (seniority) contract.seniority = round(seniority * 100, 1);
  const relief = row(/^Réduction cotisations salariales/);
  if (relief?.rate) contract.extraRelief = relief.rate;
  // « Charges Salariales » est net de la réduction sur les heures complémentaires.
  const charges = items.find(i => i.text === "Charges Salariales");
  const total = charges && value(items.find(i => i.page === charges.page && Math.abs(i.y - charges.y) < 4 && i.x > 150 && i.x < 222)?.text);
  if (total) contract.contributions = round((total + (relief?.amount ?? 0)) / gross.amount * 100, 2);
  const meal = row(/^19915 /)?.rate;
  if (meal) contract.mealShare = meal;
  const laundry = row(/^24066 /)?.amount;
  if (laundry) contract.netExtra = laundry;

  return { month: `${period[2]}-${period[1]!.padStart(2, "0")}`, gross: gross.amount, netBeforeTax: net.amount, contract };
}
