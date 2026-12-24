/**
 * Un pointer dans une liste : le nom, une file de carreaux, puis l'endroit visé, aligné à droite. Sur la ligne choisie,
 * les carreaux avancent vers la flèche.
 */
import { fold } from "./text.ts";

export const lead = (): HTMLElement => {
  const e = document.createElement("i");
  e.className = "lead";
  e.setAttribute("aria-hidden", "true");
  return e;
};

/** Fin d'un chemin, « M1 / Cours » ; « M1 » seul si le dernier dossier répète le nom affiché. */
export function tail(p: string, name = ""): string {
  const parts = p.split(/[\\/]+/).filter(Boolean);
  const same = parts.length > 2 && fold(parts.at(-1)!) === fold(name);
  return (same ? parts.slice(-2, -1) : parts.slice(-2)).join(" / ");
}

export const leadCss = (list: string): string => `
${list} .to{display:flex;align-items:center;gap:1.2ch}
${list} .to>.dest{color:var(--dim,var(--t-dim));font-weight:400}
${list} .lead{flex:1;align-self:center;display:flex;align-items:center;gap:.8ch;min-width:5ch;height:11px;color:var(--line2,var(--t-line));font-style:normal;transition:color .2s}
${list} .lead::before{content:"";flex:1;height:3px;background:repeating-linear-gradient(90deg,currentColor 0 3px,transparent 3px 9px)}
${list} .lead::after{content:"→";color:var(--dim,var(--t-dim));line-height:11px}
${list} [aria-selected=true] .lead{color:var(--sel,var(--t-sel))}
${list} [aria-selected=true] .lead::before{animation:fx-lead .5s linear infinite;-webkit-mask:linear-gradient(90deg,transparent,#000);mask:linear-gradient(90deg,transparent,#000)}
${list} [aria-selected=true] .lead::after{color:inherit}
${list} [aria-selected=true] .to>.dest{color:var(--fg,var(--t-fg))}
@keyframes fx-lead{to{background-position:9px 0}}
@media (prefers-reduced-motion:reduce){${list} [aria-selected=true] .lead::before{animation:none}}
`;
