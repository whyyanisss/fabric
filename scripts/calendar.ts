/**
 * Emploi du temps du master (cal.ufr-info-p6.jussieu.fr), équivalent de src-tauri/src/calendar.rs. Le site public se
 * connecte seul avec un compte de lecture écrit dans sa page de configuration ; on la relit à chaque lancement, sans rien
 * garder de ce compte dans Fabric. Lecture seule, un seul serveur, chemins d'agenda vérifiés.
 */
const SITE = "https://cal.ufr-info-p6.jussieu.fr";
let login: Promise<string> | null = null;

const get = async (url: string, init: RequestInit = {}): Promise<string> => {
  const r = await fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`l'agenda du master répond ${r.status}`);
  return r.text();
};

/** En-tête d'identification du compte public, lu dans la page du site. */
async function visitor(): Promise<string> {
  const m = /userName:\s*'([^']+)',\s*userPassword:\s*'([^']*)'/.exec((await get(`${SITE}/master/config.js`)).replace(/^.*\/\*[\s\S]*?\*\//gm, "").replace(/^\s*(\/\/|Pour pouvoir).*$/gm, ""));
  if (!m) throw new Error("la page de l'agenda a changé");
  return `Basic ${Buffer.from(`${m[1]}:${m[2]}`).toString("base64")}`;
}

/** Séances d'un agenda (« SESI/M1_SESI ») entre deux dates AAAAMMJJ, telles que le serveur les donne. */
export async function masterCalendar({ calendar, from, to }: { calendar: string; from: string; to: string }): Promise<string> {
  if (!/^\w+\/[\w-]+$/.test(calendar) || !/^\d{8}$/.test(from) || !/^\d{8}$/.test(to)) throw new Error("agenda inconnu");
  login ??= visitor();
  try {
    return await get(`${SITE}/caldav.php/${calendar}/`, {
      method: "REPORT", headers: { authorization: await login, depth: "1", "content-type": "application/xml; charset=utf-8" },
      body: `<?xml version="1.0" encoding="utf-8"?><C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><D:prop><C:calendar-data/></D:prop><C:filter><C:comp-filter name="VCALENDAR"><C:comp-filter name="VEVENT"><C:time-range start="${from}T000000Z" end="${to}T000000Z"/></C:comp-filter></C:comp-filter></C:filter></C:calendar-query>`
    });
  } catch (e) { login = null; throw e; }
}
