/**
 * Comptes bancaires (lecture seule) : commandes servies par le serveur Node de Fabric (`npm start`), qui seul lit la clé.
 * Absentes de la version web et de la coque Tauri.
 */
import { invoke } from "@tauri-apps/api/core";

export interface BankStatus { configured: boolean; appId: string; redirectUrl: string; accounts: string[]; validUntil: string; pending: boolean }
export interface BankData {
  transactions: { id: string; account: string; date: string; amount: number; label: string }[];
  balances: { account: string; name: string; amount: number; currency: string }[];
}

export const bank = {
  status: () => invoke<BankStatus>("tracfin_bank_status"),
  configure: (keyPath: string) => invoke<BankStatus>("tracfin_bank_configure", { keyPath }),
  banks: () => invoke<{ name: string; validity: number }[]>("tracfin_bank_aspsps"),
  connect: (name: string, validity: number) => invoke<{ url: string }>("tracfin_bank_connect", { name, validity }),
  finish: (redirected: string) => invoke<BankStatus>("tracfin_bank_finish", { redirected }),
  sync: (since: string) => invoke<BankData>("tracfin_bank_sync", { since })
};
