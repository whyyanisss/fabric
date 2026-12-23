/** Le document `.tracfin.json` : tout ce que l'outil garde. Il reste dans data/, hors du dépôt. */
import type { Category, Goal, Tx } from "./budget.ts";
import type { Day } from "./kelio.ts";
import { DEFAULT_CONTRACT, type Contract } from "./salary.ts";

export interface Balance { account: string; name: string; amount: number; currency: string }
export interface BudgetFile {
  contract: Contract;
  employer: string;
  goal: Goal;
  /** Tous les jours des bilans Kelio importés. */
  days: Day[];
  transactions: Tx[];
  balances: Balance[];
  syncedAt: string;
  overrides: Record<string, Category>;
}

export function parseFile(text: string): BudgetFile {
  const raw = (text.trim() ? JSON.parse(text) : {}) as Partial<BudgetFile>;
  return {
    contract: { ...DEFAULT_CONTRACT, ...raw.contract },
    employer: raw.employer ?? "",
    goal: { label: "", target: 0, saved: 0, deadline: "", ...raw.goal },
    days: raw.days ?? [], transactions: raw.transactions ?? [],
    balances: raw.balances ?? [], syncedAt: raw.syncedAt ?? "", overrides: raw.overrides ?? {}
  };
}

export const writeFile = (f: BudgetFile): string => JSON.stringify(f, null, 1) + "\n";

/** Un nouvel export remplace les jours qu'il couvre. */
export function addSheet(f: BudgetFile, sheet: { days: Day[]; contractHours: number | null }): void {
  if (!f.days.length && !f.contract.rate && sheet.contractHours) f.contract.weeklyHours = sheet.contractHours;
  const dates = new Set(sheet.days.map(d => d.date));
  f.days = [...f.days.filter(d => !dates.has(d.date)), ...sheet.days].sort((a, b) => a.date.localeCompare(b.date));
}

/** La banque ne renvoie qu'une fenêtre récente : ce qui est plus ancien est gardé. */
export function addTransactions(f: BudgetFile, txs: Tx[], since: string): void {
  const accounts = new Set(txs.map(t => t.account));
  const kept = f.transactions.filter(t => t.date < since || !accounts.has(t.account));
  f.transactions = [...kept, ...txs].sort((a, b) => b.date.localeCompare(a.date));
}
