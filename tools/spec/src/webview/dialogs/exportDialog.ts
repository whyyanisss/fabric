import { parsePages } from "../../core/docs/objects.ts";
import { closePopover, popover } from "./pageSetup.ts";

/**
 * Fenêtre « Exporter » (jalon J10) : format (PDF, SVG, PNG, JSON, Markdown), étendue (document, page courante, sélection ; cahier du dossier en PDF),
 * texte du SVG (polices embarquées ou tracés), résolution et fond du PNG. Le choix est mémorisé pour la session.
 */
export interface ExportChoice {
  format: "pdf" | "svg" | "png" | "json" | "md";
  /** PDF : ce document, ou tous ceux de son dossier mis bout à bout. */
  book: boolean;
  /** PDF : pages voulues (« 1-3, 5 ») ; vide : toutes. */
  pages: string;
  scope: "document" | "page" | "selection";
  textMode: "text" | "paths";
  dpi: number;
  transparent: boolean;
}

let last: ExportChoice = { format: "pdf", book: false, pages: "", scope: "page", textMode: "text", dpi: 150, transparent: false };

export function openExportDialog(anchor: HTMLElement, hasSelection: boolean, pageCount: number, submit: (c: ExportChoice) => void): void {
  const el = popover(anchor, "exportdlg");
  const c: ExportChoice = { ...last, scope: last.scope === "selection" && !hasSelection ? "page" : last.scope, pages: "" };
  const seg = (name: string, opts: [string, string, boolean?][], cur: string) =>
    `<div class="pp-seg" data-x="${name}">${opts.map(([v, l, dis]) => `<button data-v="${v}" class="${v === cur ? "on" : ""}"${dis ? " disabled" : ""}>${l}</button>`).join("")}</div>`;
  const draw = () => {
    const img = c.format === "svg" || c.format === "png";
    el.innerHTML = `<h6>Exporter</h6>
      ${seg("format", [["pdf", "PDF"], ["svg", "SVG"], ["png", "PNG"], ["json", "JSON"], ["md", "Markdown"]], c.format)}
      <p class="cd-sub">${{
        pdf: c.book ? "Tous les documents SPEC du dossier, bout à bout par ordre de nom, un signet par document (dans Fabric seulement)." : "Toutes les pages, vectoriel, texte sélectionnable et cherchable, polices embarquées, signets des pages et des titres.",
        svg: "Vectoriel, unités physiques (mm). Une image par page pour le document entier.",
        png: "Image matricielle, rendu identique sur toutes les machines. Une image par page pour le document entier.",
        json: "Copie du document source, autonome : les composants utilisés y sont déjà embarqués.",
        md: "Texte du document (titres, listes, code, formules), mis dans le presse-papiers."
      }[c.format]}</p>
      ${c.format === "pdf" ? `<div class="cd-row"><span>Étendue</span>${seg("book", [["0", "Document"], ["1", "Cahier du dossier"]], c.book ? "1" : "0")}</div>
        ${c.book || pageCount < 2 ? "" : `<label class="cd-row"><span>Pages</span><input data-pages value="${c.pages.replace(/"/g, "&quot;")}" placeholder="toutes (ex. 1-3, 5)" spellcheck="false"></label><p class="cd-err" hidden></p>`}` : ""}
      ${img ? `<div class="cd-row"><span>Étendue</span>${seg("scope", [["document", "Document"], ["page", "Page courante"], ["selection", "Sélection", !hasSelection]], c.scope)}</div>` : ""}
      ${c.format === "svg" ? `<div class="cd-row"><span>Texte</span>${seg("textMode", [["text", "Texte + polices"], ["paths", "Tracés"]], c.textMode)}</div>` : ""}
      ${c.format === "png" ? `<div class="cd-row"><span>Résolution</span>${seg("dpi", [["96", "96"], ["150", "150"], ["300", "300"], ["600", "600 dpi"]], String(c.dpi))}</div>
        <div class="cd-row"><span>Fond</span>${seg("transparent", [["0", "Blanc"], ["1", "Transparent"]], c.transparent ? "1" : "0")}</div>` : ""}
      <div class="actions"><button data-go="cancel">Annuler</button><button class="p" data-go="ok">${c.format === "md" ? "Copier" : "Exporter…"}</button></div>`;
  };
  draw();
  const invalid = () => c.format === "pdf" && !c.book && !parsePages(c.pages, pageCount);
  const go = () => { if (!invalid()) { last = { ...c }; closePopover(); submit(c); } };
  el.addEventListener("input", e => {
    const f = e.target as HTMLInputElement, bad = (c.pages = f.value, invalid()), note = el.querySelector<HTMLElement>(".cd-err")!;
    f.setAttribute("aria-invalid", String(bad));
    note.hidden = !bad;
    note.textContent = `Numéros de 1 à ${pageCount}, par exemple « 1-3, 5 ».`;
    el.querySelector<HTMLButtonElement>('[data-go="ok"]')!.disabled = bad;
  });
  el.addEventListener("keydown", e => { if (e.key === "Enter" && (e.target as Element).matches("[data-pages]")) { e.preventDefault(); go(); } });
  el.addEventListener("click", e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!b || b.disabled) return;
    const group = b.closest<HTMLElement>("[data-x]")?.dataset.x;
    if (group) {
      const v = b.dataset.v!;
      if (group === "format") c.format = v as ExportChoice["format"];
      else if (group === "book") c.book = v === "1";
      else if (group === "scope") c.scope = v as ExportChoice["scope"];
      else if (group === "textMode") c.textMode = v as ExportChoice["textMode"];
      else if (group === "dpi") c.dpi = Number(v);
      else if (group === "transparent") c.transparent = v === "1";
      draw();
      return;
    }
    if (b.dataset.go === "cancel") { closePopover(); return; }
    if (b.dataset.go === "ok") go();
  });
}
