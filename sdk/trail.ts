/**
 * Lieux visités : Alt+← revient au précédent, d'un outil à l'autre comme à l'intérieur d'un document, Alt+→ repart.
 * La suite des lieux vaut pour la fenêtre (sessionStorage) ; le dernier endroit de chaque document vaut pour toutes
 * (localStorage) : un cours se rouvre à la page où on l'a laissé.
 *
 * Un outil qui sait dire où il est écoute « fabric:where » (il remplit `detail.at`) et « fabric:place » (il y va).
 */
interface Stop { url: string; at: string }
interface Trail { stops: Stop[]; i: number; /** Lieu demandé par Alt+← ou Alt+→, le temps du chargement. */ to?: number }
const KEY = "fabric.trail", PLACES = "fabric.places", MAX = 60;

const load = <T>(store: () => Storage, key: string, none: T): T => { try { return (JSON.parse(store().getItem(key) ?? "null") as T | null) ?? none; } catch { return none; } };
const save = (store: () => Storage, key: string, v: unknown): void => { try { store().setItem(key, JSON.stringify(v)); } catch { /* stockage indisponible */ } };
const session = () => sessionStorage, local = () => localStorage;
const read = (): Trail => load<Trail>(session, KEY, { stops: [], i: -1 });
const write = (t: Trail): void => save(session, KEY, t);

/** Adresse de la page, sans l'endroit visé. */
export function here(): string {
  const u = new URL(location.href);
  u.searchParams.delete("at");
  return u.pathname + u.search;
}
/** L'endroit regardé, dit par l'outil ; vide s'il ne le dit pas. */
function where(): string {
  const detail = { at: "" };
  dispatchEvent(new CustomEvent("fabric:where", { detail }));
  return detail.at;
}

const fileKey = (file: string) => file.replaceAll("\\", "/").toLowerCase();
/** Dernier endroit regardé dans un document. */
export const lastPlace = (file: string): string => load<Record<string, string>>(local, PLACES, {})[fileKey(file)] ?? "";
function keepPlace(file: string, at: string): void {
  const { [fileKey(file)]: _old, ...rest } = load<Record<string, string>>(local, PLACES, {});
  save(local, PLACES, Object.fromEntries([...Object.entries(rest).slice(-300), [fileKey(file), at]]));
}

/** La page s'affiche : un nouveau lieu, sauf si on y revient. */
export function arrive(): void {
  const t = read(), url = here();
  if (t.to !== undefined && t.stops[t.to]?.url === url) t.i = t.to;
  else if (t.stops[t.i]?.url !== url) { t.stops = [...t.stops.slice(0, t.i + 1), { url, at: "" }].slice(-MAX); t.i = t.stops.length - 1; }
  delete t.to;
  write(t);
}

/** La page s'en va : on retient l'adresse (un document neuf a reçu son nom entre-temps) et l'endroit. */
export function depart(): void {
  const t = read(), at = where(), file = new URLSearchParams(location.search).get("file");
  if (t.stops[t.i]) { t.stops[t.i] = { url: here(), at }; write(t); }
  if (file && at) keepPlace(file, at);
}

/** Saut dans le même document (lien, titre) : l'endroit quitté devient un lieu où revenir. À appeler avant le saut. */
export function hop(): void {
  const t = read();
  if (!t.stops[t.i]) return;
  t.stops[t.i] = { url: here(), at: where() };
  t.stops = [...t.stops.slice(0, t.i + 1), { url: here(), at: "" }].slice(-MAX);
  t.i = t.stops.length - 1;
  write(t);
}

export const canMove = (way: -1 | 1): boolean => { const t = read(); return !!t.stops[t.i + way]; };

/** Lieu précédent (-1) ou suivant (1) ; faux s'il n'y en a pas. */
export function move(way: -1 | 1): boolean {
  const t = read(), stop = t.stops[t.i + way];
  if (!stop) return false;
  if (t.stops[t.i]) t.stops[t.i] = { url: here(), at: where() };
  if (stop.url === here()) {
    t.i += way;
    write(t);
    dispatchEvent(new CustomEvent("fabric:place", { detail: stop.at }));
    return true;
  }
  t.to = t.i + way;
  write(t);
  const url = new URL(stop.url, location.href);
  if (stop.at) url.searchParams.set("at", stop.at);
  dispatchEvent(new CustomEvent("fabric:go", { detail: { url: url.href } }));
  return true;
}
