import { platform, ui } from "../../../../sdk/index.ts";

/** Photos du téléphone : seuls « Arrêter », ici ou sur le téléphone, et la fermeture d'une des deux pages coupent l'adresse. */

const NS = "http://www.w3.org/2000/svg";

function qrCode(qr: { size: number; d: string }): SVGSVGElement {
  const svg = document.createElementNS(NS, "svg"), path = document.createElementNS(NS, "path");
  svg.setAttribute("viewBox", `0 0 ${qr.size} ${qr.size}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "QR code à scanner avec le téléphone");
  svg.setAttribute("shape-rendering", "crispEdges");
  // Noir sur blanc dans les deux thèmes : un QR code inversé se lit mal.
  svg.style.cssText = "display:block;width:min(260px,100%);margin:6px auto;background:#fff;border-radius:10px";
  path.setAttribute("d", qr.d);
  path.setAttribute("fill", "#000");
  svg.append(path);
  return svg;
}

/** Session en cours : la redemander remontre son QR code. */
let show: (() => void) | null = null;
let starting = false;

export async function receivePhotos(onPhoto: (p: { mime: string; data: string; docked: boolean }) => void): Promise<void> {
  if (show) { show(); return; }
  if (starting) return;
  starting = true;
  try {
    const s = await platform.phone.start();
    const code = qrCode(s.qr), count = document.createElement("div"), content = document.createElement("div");
    count.style.cssText = "text-align:center;min-height:1.5em";
    count.title = s.url;
    count.setAttribute("role", "status");
    count.textContent = "même Wi-Fi ou partage de connexion";
    content.append(code, count);

    let open = true, box: { close(): void } | null = null, chip: { close(): void } | null = null;
    const stop = () => { open = false; void platform.phone.stop(s.id).catch(() => {}); };
    const expand = () => {
      if (box) return;
      chip?.close();
      chip = null;
      const b = ui.showNode("Photo du téléphone", content, "Arrêter la connexion");
      box = b;
      void b.closed.then(stopped => {
        box = null;
        if (stopped) stop();
        else if (open) dock();
      });
    };
    // Échap ou clic à côté : le QR code se replie, la connexion reste.
    const dock = () => {
      chip = ui.toast("Photos du téléphone", { pinned: true, actions: [{ label: "QR code", run: () => { chip = null; expand(); } }, { label: "Arrêter", run: stop }] });
    };
    show = expand;
    expand();
    try {
      let received = 0;
      while (open) {
        const r = await platform.phone.next(s.id);
        for (const p of r.photos) onPhoto({ ...p, docked: !box });
        received += r.photos.length;
        if (received) count.textContent = `${received} photo${received > 1 ? "s" : ""} reçue${received > 1 ? "s" : ""}`;
        if (!r.open) break;
      }
    } finally {
      open = false;
      show = null;
      (box as { close(): void } | null)?.close();
      (chip as { close(): void } | null)?.close();
    }
  } catch (e) {
    ui.toast(e instanceof Error ? e.message : String(e), { kind: "error" });
  } finally { starting = false; }
}
