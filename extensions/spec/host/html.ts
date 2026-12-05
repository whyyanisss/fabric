/**
 * HTML de la webview. Fonction PURE (aucune dépendance à VS Code) : testée directement sous Node.
 *
 * Comme Venturi, le CSS et le script sont de préférence écrits DANS la page : aucune requête de ressource, donc
 * rien que le chargeur de VS Code puisse bloquer (WSL, Remote, Codespaces). Repli sur des liens si la lecture
 * des fichiers a échoué. Les polices sont toujours inlinées (base64) : la webview en a besoin à la fois pour
 * l'affichage et pour la mesure du texte.
 */
import type { FontPayload } from "../../../tools/spec/src/core/text/fonts.ts";

export interface HtmlOptions {
  nonce: string;
  cspSource: string;
  version: string;
  /** Contenus à inliner ; absent → liens vers `uris`. */
  inline?: { css: string; js: string };
  uris: { css: string; js: string };
  /** Polices : fichiers (base64, chacun une fois) et fichier de chaque clé. */
  fonts?: FontPayload;
}

/** Empêche un `</script>` ou `</style>` contenu dans le code de fermer la balise prématurément. */
const guard = (code: string, tag: "script" | "style"): string => code.replace(new RegExp(`</${tag}`, "gi"), `<\\/${tag}`);

const escAttr = (s: string): string => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

export function buildHtml({ nonce, cspSource, version, inline, uris, fonts }: HtmlOptions): string {
  const csp = [
    "default-src 'none'",
    `style-src ${cspSource} 'unsafe-inline'`,
    `script-src 'nonce-${nonce}'`,
    `img-src ${cspSource} data: blob:`,
    `font-src ${cspSource} data: blob:`
  ].join("; ");
  const css = inline ? `<style>${guard(inline.css, "style")}</style>` : `<link rel="stylesheet" href="${escAttr(uris.css)}">`;
  const js = inline
    ? `<script nonce="${nonce}">${guard(inline.js, "script")}</script>`
    : `<script nonce="${nonce}" src="${escAttr(uris.js)}"></script>`;
  // Bloc de données (non exécuté) : JSON de chaînes base64, sans « < » possible.
  const fontData = fonts ? `<script type="application/json" id="spec-fonts">${JSON.stringify(fonts)}</script>` : "";
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
${css}
</head>
<body data-version="${escAttr(version)}">
<div id="app">
  <div id="boot">⚠ L'éditeur SPEC n'a pas pu démarrer : son script n'a pas été chargé. Recharge la fenêtre
  (Ctrl+Maj+P ▸ « Developer: Reload Window ») ; si le problème persiste, ouvre « Developer: Toggle Developer Tools ».</div>
</div>
${fontData}
${js}
</body>
</html>`;
}
