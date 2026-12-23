/**
 * Photos envoyées par le téléphone : un petit serveur à part, un par QR code. Il ne s'arrête que sur « Arrêter » (dans
 * SPEC ou sur le téléphone) ou quand l'une des deux pages est fermée.
 *
 * Le serveur de Fabric lit et écrit les fichiers de la machine et reste sur 127.0.0.1. Celui-ci est joignable du
 * réseau : il ne sait que donner la page d'envoi et garder une photo en mémoire, sous une adresse tirée au hasard.
 */
import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { networkInterfaces, type NetworkInterfaceInfo } from "node:os";
import { readFileSync } from "node:fs";
import qrcode from "qrcode-generator";

export interface Photo { mime: string; data: string }

const MAX_BYTES = 25 * 1024 * 1024;
/** Photos gardées en mémoire tant que SPEC ne les a pas prises. */
const MAX_WAITING = 30;

/** Adresse du PC sur le réseau du téléphone : le partage de connexion d'un iPhone (172.20.10.x) passe avant le reste. */
export function lanAddress(all: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces()): string | null {
  const found = Object.entries(all)
    .filter(([name]) => !/vethernet|wsl|virtual|vmware|vbox|docker|tailscale|zerotier|vpn|tap|tun/i.test(name))
    .flatMap(([, list]) => list ?? [])
    .filter(a => a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254."))
    .map(a => a.address);
  return found.find(a => a.startsWith("172.20.10.")) ?? found[0] ?? null;
}

/** Type d'après les octets, jamais d'après ce qu'annonce la requête. */
export function photoMime(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return "image/png";
  return null;
}

/** QR code en un tracé SVG, un module par unité, marge blanche comprise. */
export function qrPath(text: string): { size: number; d: string } {
  const qr = qrcode(0, "M"), quiet = 4;
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + quiet} ${y + quiet}h1v1h-1z`;
  return { size: n + 2 * quiet, d };
}

interface Session { id: string; server: Server; photos: Photo[]; wake: () => void; idle: NodeJS.Timeout | undefined; closed: boolean;
  /** « Terminer » sur le téléphone : SPEC prend les dernières photos, puis tout se ferme. */
  ending: boolean }

/**
 * `host` : adresse d'écoute imposée (essais). `pollMs` : attente d'une photo. `idleMs` : filet, si la page de SPEC a
 * disparu entre deux demandes (sinon, sa demande coupée le dit tout de suite). `lingerMs` : temps pendant lequel une
 * session arrêtée répond encore « terminé », pour que le téléphone ne prenne pas l'arrêt pour une panne de réseau.
 */
export function phoneCommands({ host, pollMs = 20_000, idleMs = 600_000, lingerMs = 8_000 }: { host?: string; pollMs?: number; idleMs?: number; lingerMs?: number } = {}) {
  const sessions = new Map<string, Session>();

  const close = (s: Session) => {
    if (s.closed) return;
    s.closed = true;
    clearTimeout(s.idle);
    sessions.delete(s.id);
    s.wake();
    setTimeout(() => { s.server.close(); s.server.closeAllConnections(); }, lingerMs).unref();
  };
  const alive = (s: Session) => {
    clearTimeout(s.idle);
    s.idle = setTimeout(() => close(s), idleMs);
    s.idle.unref();
  };

  async function receive(s: Session, req: IncomingMessage, res: ServerResponse): Promise<void> {
    const refuse = (code: number, why: string) => { res.writeHead(code, { "content-type": "text/plain; charset=utf-8", connection: "close" }).end(why); };
    if (s.ending || s.closed) { refuse(410, "terminé"); return; }
    if (s.photos.length >= MAX_WAITING) { refuse(503, "trop de photos en attente"); return; }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req as AsyncIterable<Buffer>) {
      size += c.length;
      if (size > MAX_BYTES) { refuse(413, "photo trop lourde"); return; }
      chunks.push(c);
    }
    const bytes = Buffer.concat(chunks), mime = photoMime(bytes);
    if (!mime) { refuse(415, "ni JPEG ni PNG"); return; }
    if (s.closed) { refuse(410, "terminé"); return; }
    s.photos.push({ mime, data: bytes.toString("base64") });
    s.wake();
    res.writeHead(204).end();
  }

  return {
    phone_available: () => true,

    async phone_start(): Promise<{ id: string; url: string; qr: { size: number; d: string } }> {
      const address = host ?? lanAddress();
      if (!address) throw new Error("Aucun réseau : connecte le PC au même Wi-Fi que le téléphone, ou à son partage de connexion.");
      const id = randomBytes(16).toString("base64url");
      const page = readFileSync(new URL("./phone.html", import.meta.url));
      const server = createServer((req, res) => {
        if (req.url === `/${id}/stop` && req.method === "POST") {
          req.resume();
          session.ending = true;
          res.writeHead(204).end();
          session.wake();
          return;
        }
        if (req.url !== `/${id}`) { res.writeHead(404).end(); return; }
        if (req.method === "POST") {
          receive(session, req, res).catch(() => res.destroy());
          return;
        }
        if (session.ending || session.closed) { res.writeHead(410).end(); return; }
        res.writeHead(200, {
          "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff",
          "content-security-policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src blob:; connect-src 'self'; frame-ancestors 'none'"
        }).end(page);
      });
      const session: Session = { id, server, photos: [], wake: () => {}, idle: undefined, closed: false, ending: false };
      await new Promise<void>((done, fail) => { server.once("error", fail); server.listen(0, address, done); });
      sessions.set(id, session);
      alive(session);
      const url = `http://${address}:${(server.address() as { port: number }).port}/${id}`;
      return { id, url, qr: qrPath(url) };
    },

    /** Photos arrivées, en attendant la première si besoin. `open: false` : session terminée. `res` : si la page de SPEC se ferme, sa demande est coupée. */
    async phone_next({ id }: { id: string }, res?: ServerResponse): Promise<{ open: boolean; photos: Photo[] }> {
      const s = sessions.get(id);
      if (!s) return { open: false, photos: [] };
      clearTimeout(s.idle); // une demande en cours : SPEC est là, aussi longtemps que ça dure
      res?.once("close", () => { if (!res.writableFinished) close(s); });
      if (!s.photos.length && !s.ending) {
        await new Promise<void>(done => {
          const t = setTimeout(done, pollMs);
          s.wake = () => { clearTimeout(t); done(); };
        });
        s.wake = () => {};
      }
      const photos = s.photos.splice(0);
      if (s.ending) close(s);
      else if (!s.closed) alive(s);
      return { open: !s.closed, photos };
    },

    phone_stop({ id }: { id: string }): void {
      const s = sessions.get(id);
      if (s) close(s);
    }
  };
}
