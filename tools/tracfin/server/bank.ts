/**
 * Enable Banking, côté serveur Node de Fabric (jamais dans la page) : la clé privée ne sort pas de cette machine et
 * n'est pas copiée. Lecture seule : soldes et opérations, aucun paiement.
 * Réglages et session : `<AppData>/com.fabric.launcher/tracfin-bank.json`, hors du dépôt.
 */
import { createHash, randomUUID, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { writeAtomic } from "../../../scripts/atomic.ts";

interface Account { uid: string; key: string; name: string }
interface State {
  appId?: string;
  keyPath?: string;
  redirectUrl?: string;
  pending?: { state: string };
  accounts?: Account[];
  validUntil?: string;
}

const API = "https://api.enablebanking.com";

/** Ce qu'il y a à faire, plutôt que la réponse brute (codes : enablebanking.com/docs/api/reference, « ErrorCode »). */
function explain(status: number, text: string): string {
  if (/(EXPIRED|CLOSED|REVOKED)_SESSION|SESSION_DOES_NOT_EXIST/.test(text)) return "L'accès à ta banque est terminé : refais l'étape « Ta banque » de l'onglet Banque.";
  if (text.includes("EXPIRED_AUTHORIZATION_CODE")) return "Cette adresse de retour a expiré : recommence la connexion.";
  if (status === 429 || text.includes("RATE_LIMIT")) return "Ta banque limite le nombre de lectures par jour : réessaie demain.";
  if (text.includes("PSU_ACTION_REQUIRED")) return "Ta banque attend une action de ta part : ouvre son application ou son site, puis réessaie.";
  if (status === 408 || status >= 500 || /ASPSP_(ERROR|TIMEOUT)/.test(text)) return "Ta banque ne répond pas pour l'instant : réessaie plus tard.";
  if (status === 401) return "Enable Banking refuse ta clé : vérifie que le fichier .pem est bien celui de ton application.";
  return `Enable Banking (${status}) : ${text.slice(0, 300)}`;
}

export function bankCommands(stateFile: string, request: typeof fetch = fetch, now: () => Date = () => new Date()) {
  const load = (): State => { try { return JSON.parse(readFileSync(stateFile, "utf8")) as State; } catch { return {}; } };
  const save = (s: State) => writeAtomic(stateFile, JSON.stringify(s, null, 2), 0o600);
  const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");

  function token(s: State): string {
    if (!s.appId || !s.keyPath) throw new Error("Choisis d'abord le fichier de ta clé Enable Banking.");
    const iat = Math.floor(now().getTime() / 1000);
    const head = `${b64({ typ: "JWT", alg: "RS256", kid: s.appId })}.${b64({ iss: "enablebanking.com", aud: "api.enablebanking.com", iat, exp: iat + 3600 })}`;
    let key: string;
    try { key = readFileSync(s.keyPath, "utf8"); }
    catch { throw new Error(`Le fichier de ta clé est introuvable : ${s.keyPath}. Choisis-le à nouveau dans l'onglet Banque.`); }
    return `${head}.${sign("sha256", Buffer.from(head), key).toString("base64url")}`;
  }

  async function api<T>(s: State, path: string, body?: object): Promise<T> {
    const headers = { authorization: `Bearer ${token(s)}`, ...body ? { "content-type": "application/json" } : {} };
    const r = await request(API + path, {
      method: body ? "POST" : "GET", headers, signal: AbortSignal.timeout(60_000), ...body ? { body: JSON.stringify(body) } : {}
    }).catch(() => { throw new Error("Enable Banking est injoignable : vérifie ta connexion à Internet, puis réessaie."); });
    if (!r.ok) throw new Error(explain(r.status, await r.text()));
    return await r.json() as T;
  }

  const status = () => {
    const s = load();
    return { configured: !!(s.appId && s.keyPath), appId: s.appId ?? "", redirectUrl: s.redirectUrl ?? "", accounts: (s.accounts ?? []).map(a => a.name), validUntil: s.validUntil ?? "", pending: !!s.pending };
  };

  return {
    tracfin_bank_status: status,

    /** La clé téléchargée par Enable Banking s'appelle `<identifiant de l'application>.pem`. */
    async tracfin_bank_configure({ keyPath, appId }: { keyPath: string; appId?: string }) {
      const s: State = { ...load(), keyPath, appId: appId?.trim() || basename(keyPath).replace(/\.pem$/i, "") };
      const app = await api<{ redirect_urls?: string[] }>(s, "/application");
      s.redirectUrl = app.redirect_urls?.[0] ?? s.redirectUrl;
      save(s);
      return status();
    },

    async tracfin_bank_aspsps() {
      const { aspsps } = await api<{ aspsps: { name: string; country: string; maximum_consent_validity?: number }[] }>(load(), "/aspsps?country=FR&psu_type=personal");
      return aspsps.map(a => ({ name: a.name, validity: a.maximum_consent_validity ?? 90 * 86400 }));
    },

    /** Renvoie l'adresse de la banque à ouvrir : c'est là, et seulement là, que se saisissent les identifiants. */
    async tracfin_bank_connect({ name, validity }: { name: string; validity: number }) {
      const s = load();
      if (!s.redirectUrl) throw new Error("Aucune adresse de redirection n'est déclarée dans ton application Enable Banking.");
      s.pending = { state: randomUUID() };
      // Une minute de marge : la banque refuse une durée qui dépasse son maximum.
      const until = new Date(now().getTime() + (Math.min(validity, 180 * 86400) - 60) * 1000).toISOString();
      const { url } = await api<{ url: string }>(s, "/auth", {
        access: { valid_until: until }, aspsp: { name, country: "FR" }, state: s.pending.state, redirect_url: s.redirectUrl, psu_type: "personal"
      });
      if (!url.startsWith("https://")) throw new Error("Adresse de banque inattendue.");
      save(s);
      return { url };
    },

    /** `redirected` : l'adresse sur laquelle la banque a renvoyé le navigateur (`…?code=…&state=…`). */
    async tracfin_bank_finish({ redirected }: { redirected: string }) {
      const s = load();
      let q: URLSearchParams;
      try { q = new URL(redirected.trim()).searchParams; } catch { throw new Error("Colle l'adresse complète, en entier."); }
      if (q.get("error")) throw new Error(`La banque a refusé : ${q.get("error_description") ?? q.get("error")}`);
      const code = q.get("code");
      if (!code || !s.pending || q.get("state") !== s.pending.state) throw new Error("Cette adresse ne correspond pas à la demande en cours : recommence la connexion.");
      const r = await api<{ accounts: { uid: string; identification_hash?: string; account_id?: { iban?: string }; name?: string; product?: string }[]; access?: { valid_until?: string } }>(s, "/sessions", { code });
      s.accounts = r.accounts.map(a => {
        const iban = a.account_id?.iban ?? "";
        const key = createHash("sha256").update(a.identification_hash ?? (iban || a.uid)).digest("hex").slice(0, 16);
        return { uid: a.uid, key, name: [a.product ?? a.name ?? "Compte", iban && `…${iban.slice(-4)}`].filter(Boolean).join(" ") };
      });
      s.validUntil = r.access?.valid_until ?? "";
      delete s.pending;
      save(s);
      return status();
    },

    async tracfin_bank_sync({ since }: { since: string }) {
      const s = load();
      if (!s.accounts?.length) throw new Error("Aucun compte relié : connecte ta banque.");
      interface Raw {
        entry_reference?: string; transaction_amount: { amount: string; currency: string }; credit_debit_indicator: "CRDT" | "DBIT";
        booking_date?: string; value_date?: string; transaction_date?: string; status?: string;
        remittance_information?: string[]; creditor?: { name?: string }; debtor?: { name?: string };
      }
      const transactions: { id: string; account: string; date: string; amount: number; label: string }[] = [];
      const balances: { account: string; name: string; amount: number; currency: string }[] = [];
      for (const a of s.accounts) {
        const b = await api<{ balances: { balance_amount: { amount: string; currency: string }; balance_type: string }[] }>(s, `/accounts/${encodeURIComponent(a.uid)}/balances`);
        // Solde comptable de préférence, sinon le premier donné.
        const best = ["CLBD", "ITBD", "XPCD"].map(t => b.balances.find(x => x.balance_type === t)).find(Boolean) ?? b.balances[0];
        if (best) balances.push({ account: a.key, name: a.name, amount: +best.balance_amount.amount, currency: best.balance_amount.currency });
        const seen = new Map<string, number>();
        let next = "";
        for (let page = 0; page < 50; page++) {
          const r = await api<{ transactions: Raw[]; continuation_key?: string }>(s, `/accounts/${encodeURIComponent(a.uid)}/transactions?date_from=${encodeURIComponent(since)}${next && `&continuation_key=${encodeURIComponent(next)}`}`);
          for (const t of r.transactions) {
            const date = t.booking_date ?? t.transaction_date ?? t.value_date;
            // Les opérations en attente changent d'identité une fois passées : on attend.
            if (!date || t.status === "PDNG") continue;
            const out = t.credit_debit_indicator === "DBIT";
            const amount = Math.abs(+t.transaction_amount.amount) * (out ? -1 : 1);
            const label = [(out ? t.creditor : t.debtor)?.name, ...t.remittance_information ?? []].filter(Boolean).join(" ").replace(/\s+/g, " ").trim() || "Opération";
            const base = `${a.key}|${t.entry_reference ?? `${date}|${amount}|${label}`}`;
            const n = seen.get(base) ?? 0;
            seen.set(base, n + 1);
            transactions.push({ id: n ? `${base}|${n}` : base, account: a.key, date, amount, label });
          }
          next = r.continuation_key ?? "";
          if (!next) break;
        }
      }
      return { transactions, balances };
    }
  };
}
