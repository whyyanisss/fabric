import { closePopover, popover } from "./pageSetup.ts";

/**
 * Fenêtre « Exporter » (jalon J10) : format (PDF, SVG, PNG, JSON), étendue (document, page courante, sélection),
 * texte du SVG (polices embarquées ou tracés), résolution et fond du PNG. Le choix est mémorisé pour la session.
 */
export interface ExportChoice {
  format: "pdf" | "svg" | "png" | "json";
  scope: "document" | "page" | "selection";
  textMode: "text" | "paths";
  dpi: number;
  transparent: boolean;
}

let last: ExportChoice = { format: "pdf", scope: "page", textMode: "text", dpi: 150, transparent: false };

export function openExportDialog(anchor: HTMLElement, hasSelection: boolean, submit: (c: ExportChoice) => void): void {
  const el = popover(anchor, "exportdlg");
  const c: ExportChoice = { ...last, scope: last.scope === "selection" && !hasSelection ? "page" : last.scope };
  const seg = (name: string, opts: [string, string, boolean?][], cur: string) =>
    `<div class="pp-seg" data-x="${name}">${opts.map(([v, l, dis]) => `<button data-v="${v}" class="${v === cur ? "on" : ""}"${dis ? " disabled" : ""}>${l}</button>`).join("")}</div>`;
  const draw = () => {
    const img = c.format === "svg" || c.format === "png";
    el.innerHTML = `<h6>Exporter</h6>
      ${seg("format", [["pdf", "PDF"], ["svg", "SVG"], ["png", "PNG"], ["json", "JSON"]], c.format)}
      <p class="cd-sub">${{
        pdf: "Toutes les pages, vectoriel, texte sélectionnable et cherchable, polices embarquées, signets des pages et des titres.",
        svg: "Vectoriel, unités physiques (mm). Une image par page pour le document entier.",
        png: "Image matricielle, rendu identique sur toutes les machines. Une image par page pour le document entier.",
        json: "Copie du document source, autonome : les composants utilisés y sont déjà embarqués."
      }[c.format]}</p>
      ${img ? `<div class="cd-row"><span>Étendue</span>${seg("scope", [["document", "Document"], ["page", "Page courante"], ["selection", "Sélection", !hasSelection]], c.scope)}</div>` : ""}
      ${c.format === "svg" ? `<div class="cd-row"><span>Texte</span>${seg("textMode", [["text", "Texte + polices"], ["paths", "Tracés"]], c.textMode)}</div>` : ""}
      ${c.format === "png" ? `<div class="cd-row"><span>Résolution</span>${seg("dpi", [["96", "96"], ["150", "150"], ["300", "300"], ["600", "600 dpi"]], String(c.dpi))}</div>
        <div class="cd-row"><span>Fond</span>${seg("transparent", [["0", "Blanc"], ["1", "Transparent"]], c.transparent ? "1" : "0")}</div>` : ""}
      <div class="actions"><button data-go="cancel">Annuler</button><button class="p" data-go="ok">Exporter…</button></div>`;
  };
  draw();
  el.addEventListener("click", e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!b || b.disabled) return;
    const group = b.closest<HTMLElement>("[data-x]")?.dataset.x;
    if (group) {
      const v = b.dataset.v!;
      if (group === "format") c.format = v as ExportChoice["format"];
      else if (group === "scope") c.scope = v as ExportChoice["scope"];
      else if (group === "textMode") c.textMode = v as ExportChoice["textMode"];
      else if (group === "dpi") c.dpi = Number(v);
      else if (group === "transparent") c.transparent = v === "1";
      draw();
      return;
    }
    if (b.dataset.go === "cancel") { closePopover(); return; }
    if (b.dataset.go === "ok") { last = { ...c }; closePopover(); submit(c); }
  });
}
