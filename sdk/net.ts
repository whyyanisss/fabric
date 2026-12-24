/**
 * Requêtes des outils vers des sites tiers. La fenêtre refuse les sites qui n'autorisent pas CORS (Workday, Phenom,
 * Talentsoft…) : la requête passe donc par Fabric (`http_fetch`, serveur Node ou coque Tauri), qui n'accepte que les
 * hôtes de `src-tauri/job-hosts.json`, en HTTPS. Sans Fabric derrière (version web), repli sur `fetch`.
 */
import { invoke } from "@tauri-apps/api/core";

export interface WebInit { method: "POST"; headers: Record<string, string>; body: string }
export interface WebReply { ok: boolean; status: number; json: () => Promise<unknown>; text: () => Promise<string> }

const hasFabric = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export async function webFetch(url: string, init?: WebInit): Promise<WebReply> {
  if (hasFabric()) {
    try {
      const r = await invoke<{ status: number; body: string }>("http_fetch", { url, method: init?.method ?? "GET", body: init?.body ?? null });
      return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => JSON.parse(r.body) as unknown, text: async () => r.body };
    } catch (e) {
      // Commande absente (ancienne coque, version web) : repli. Toute autre erreur est celle du site.
      if (!/commande inconnue|refusé|not found/i.test(String(e))) throw new Error(String(e));
    }
  }
  const r = await fetch(url, init);
  return { ok: r.ok, status: r.status, json: () => r.json() as Promise<unknown>, text: () => r.text() };
}

/** Agenda du master (« SESI/M1_SESI ») entre deux dates AAAAMMJJ, lu par Fabric : le site n'est pas joignable d'une page. */
export async function masterCalendar(calendar: string, from: string, to: string): Promise<string> {
  if (!hasFabric()) throw new Error("l'emploi du temps se lit depuis Fabric, pas depuis le navigateur");
  return invoke<string>("master_calendar", { calendar, from, to });
}
