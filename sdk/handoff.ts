/**
 * L'aperçu de Ctrl+K grandit jusqu'à devenir le document : l'image est confiée à la page suivante (sessionStorage), qui
 * la montre à la même place dès qu'elle s'affiche, puis la mène sur la page du document quand l'outil est prêt
 * (« fabric:ready », avec le cadre de cette page). Sans réponse, elle s'efface.
 */
const KEY = "fabric.handoff", MOST = 3_000_000, WAIT = 1500;
interface Carried { svg: string; at: { left: number; top: number; width: number; height: number }; time: number }

export async function carry(img: HTMLImageElement): Promise<void> {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  try {
    const { left, top, width, height } = img.getBoundingClientRect(), svg = await (await fetch(img.src)).text();
    if (svg.length < MOST) sessionStorage.setItem(KEY, JSON.stringify({ svg, at: { left, top, width, height }, time: Date.now() } satisfies Carried));
  } catch { /* trop lourd ou plus là : le document s'ouvre sans transition */ }
}

/** Au tout début de la page (keys.ts). */
export function receive(): void {
  let c: Carried;
  try {
    c = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Carried;
    sessionStorage.removeItem(KEY);
  } catch { return; }
  if (!c || Date.now() - c.time > 5000) return;
  const img = document.createElement("img"), url = URL.createObjectURL(new Blob([c.svg], { type: "image/svg+xml" }));
  img.src = url;
  img.alt = "";
  img.style.cssText = `position:fixed;z-index:2147482000;pointer-events:none;left:${c.at.left}px;top:${c.at.top}px;width:${c.at.width}px;height:${c.at.height}px;transform-origin:0 0;border-radius:3px;box-shadow:0 8px 24px rgba(20,20,30,.16)`;
  // Le corps de la page n'existe pas encore.
  document.documentElement.append(img);
  const end = () => { img.remove(); URL.revokeObjectURL(url); };
  const fade = () => { img.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: "forwards" }).onfinish = end; };
  const late = setTimeout(fade, WAIT);
  addEventListener("fabric:ready", e => {
    clearTimeout(late);
    const to = (e as CustomEvent<DOMRect | null>).detail;
    if (!to) { fade(); return; }
    img.animate([{ transform: "none" }, { transform: `translate(${to.left - c.at.left}px,${to.top - c.at.top}px) scale(${to.width / c.at.width},${to.height / c.at.height})` }],
      { duration: 240, easing: "cubic-bezier(.2,.9,.25,1)", fill: "forwards" }).onfinish = fade;
  }, { once: true });
}
