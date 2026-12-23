import { HIGHLIGHTS } from "../../core/text/styles.ts";

/** Barre de format posée au-dessus du texte en cours d'édition. */

const INKS = ["#64748B", "#B91C1C", "#E8590C", "#B45309", "#15803D", "#0F766E", "#1D4ED8", "#7C3AED", "#DB2777"];

export function toolbar(): HTMLElement {
  const bar = document.createElement("div");
  bar.className = "spec-fmt";
  const b = (cmd: string, label: string, title: string, cls = "") => `<button data-cmd="${cmd}" title="${title}" class="${cls}">${label}</button>`;
  const dot = (cmd: string, c: string) => `<button data-cmd="${cmd}:${c}" class="dot" style="--c:${c}" title="${c}" aria-label="Couleur ${c}"></button>`;
  const sep = `<span class="sep"></span>`;
  // Une palette s'ouvre sous son bouton ; la frappe ou un choix la referme.
  const pop = (id: string, label: string, title: string, body: string) => `<span class="fmt-drop"><button data-pop="${id}" class="${id}" title="${title}" aria-haspopup="true" aria-expanded="false">${label}</button><span class="fmt-pop" hidden>${body}</span></span>`;
  bar.innerHTML = [
    b("strong", "B", "Gras (Ctrl+B)", "b"), b("em", "I", "Italique (Ctrl+I)", "i"),
    b("underline", "U", "Souligné (Ctrl+U)", "u"), b("strike", "S", "Barré (Ctrl+Maj+X)", "s"), b("code", "&lt;/&gt;", "Code en ligne (Ctrl+`)"),
    b("sup", "x²", "Exposant (Ctrl+.)"), b("sub", "x₂", "Indice (Ctrl+,)"),
    sep,
    pop("ink", "A", "Couleur des mots choisis", b("ink:", "Auto", "Couleur d'origine") + INKS.map(c => dot("ink", c)).join("")),
    pop("mark", "ab", "Surligner les mots choisis (Ctrl+Maj+H)", b("mark:none", "Aucun", "Ôter le surlignage") + HIGHLIGHTS.map(c => dot("mark", c)).join("")),
    b("smaller", "A−", "Mots plus petits (Ctrl+Maj+,)"), `<span class="fmt-size" title="Corps des mots choisis, en points"></span>`, b("bigger", "A+", "Mots plus grands (Ctrl+Maj+.)"),
    b("clear", "Effacer", "Ôter la mise en forme des mots choisis (Ctrl+\\)"),
    sep,
    b("p", "¶", "Paragraphe, sur les mots choisis ou la ligne (Ctrl+Alt+0)"),
    ...[1, 2, 3].map(n => b(`h${n}`, `H${n}`, `Titre ${n}, sur les mots choisis ou la ligne (Ctrl+Alt+${n})`)),
    b("pre", "{ }", "Code : les mots choisis, ou un bloc entier (Ctrl+Alt+C)"),
    sep,
    b("ul", "•", "Liste à puces (Ctrl+Maj+8)"), b("ol", "1.", "Liste numérotée (Ctrl+Maj+7)"),
    sep,
    b("left", "⇤", "Aligner à gauche"), b("center", "↔", "Centrer"), b("right", "⇥", "Aligner à droite"), b("justify", "☰", "Justifier")
  ].join("");
  return bar;
}

/** Ouvre ou ferme une palette ; sans nom, les ferme toutes. */
export function togglePop(bar: HTMLElement, id?: string): void {
  bar.querySelectorAll<HTMLElement>("[data-pop]").forEach(b => {
    const body = b.nextElementSibling as HTMLElement, open = b.dataset.pop === id && body.hidden;
    body.hidden = !open;
    b.setAttribute("aria-expanded", String(open));
  });
}
