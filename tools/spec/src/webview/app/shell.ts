import { editorCss } from "../../core/text/index.ts";
import { fontClassesCss } from "../canvas/render.ts";

/** Coque de l'interface : barre d'outils, panneaux, zone de travail, barre d'état. Construite à l'import (avant tout service). */

const app = document.getElementById("app")!;
app.innerHTML = `
<header id="top">
  <span class="logo"><i></i>SPEC</span>
  <span id="doc" class="doc"></span>
  <span class="sep"></span>
  <button data-a="togglePanel" class="icon" title="Afficher / masquer le panneau des pages" aria-pressed="true">☰</button>
  <button data-a="undo" class="icon" title="Annuler (Ctrl+Z)">↶</button>
  <button data-a="redo" class="icon" title="Rétablir (Ctrl+Y)">↷</button>
  <span class="sep"></span>
  <button data-a="toolSelect" id="tool-select" class="tool" title="Sélection (V)" aria-pressed="true">↖</button>
  <button data-a="toolText" id="tool-text" class="tool" title="Texte (T)" aria-pressed="false">T</button>
  <button data-a="shapes" id="tool-shape" class="tool shape" title="Formes" aria-pressed="false" aria-haspopup="menu"><i></i>▾</button>
  <button data-a="blocks" id="tool-block" class="tool block" title="Blocs (B)" aria-pressed="false" aria-haspopup="menu"><i></i>Blocs ▾</button>
  <button data-a="toolConnector" id="tool-connector" class="tool" title="Connexion (C)" aria-pressed="false">⤳</button>
  <button data-a="toolState" id="tool-state" class="tool" title="État (S)" aria-pressed="false">◯</button>
  <button data-a="insertMenu" id="tool-insert" class="tool" title="Insérer" aria-pressed="false" aria-haspopup="menu">Insérer ▾</button>
  <span class="grow"></span>
  <button data-a="documentMenu" id="docbtn" title="Document" aria-haspopup="menu">Document ▾</button>
  <button class="p" data-a="exportPdf" title="Exporter" aria-haspopup="dialog">Exporter ▾</button>
  <button data-a="toggleProps" id="propsbtn" class="icon" title="Afficher / masquer le panneau de droite" aria-pressed="true">◨</button>
</header>
<aside id="panel"></aside>
<main id="ws" tabindex="-1"><div id="upd" hidden></div><div id="pages"></div><div id="lock" hidden></div></main>
<aside id="props"></aside>
<footer id="status">
  <span class="pnav"><button data-a="prevPage" class="icon" title="Page précédente (Page préc.)">‹</button>Page <input id="pgnum" type="number" min="1" aria-label="Aller à la page"> / <span id="pgcount"></span><button data-a="nextPage" class="icon" title="Page suivante (Page suiv.)">›</button></span>
  <button data-a="pageSetup" id="pagefmt" class="stb" title="Mise en page de la page courante" aria-haspopup="dialog">A4 portrait ▾</button>
  <button data-a="grid" id="gridbtn" class="stb" title="Grille et magnétisme" aria-haspopup="dialog">Grille ▾</button>
  <span id="st-cursor"></span>
  <span class="grow" id="st-hint"></span>
  <span id="st-sync"></span>
  <span class="zoom"><button data-a="zoomOut" class="icon" title="Dézoomer (Ctrl+−, Ctrl+molette)">−</button><button id="zl" data-a="zoomMenu" class="stb" title="Zoom" aria-haspopup="menu">100 %</button><button data-a="zoomIn" class="icon" title="Zoomer (Ctrl++, Ctrl+molette)">+</button><button data-a="fitPage" class="stb" title="Ajuster à la page (Ctrl+1)">Ajuster</button></span>
  <span class="ver">v${document.body.dataset.version ?? ""}</span>
</footer>`;

const style = document.createElement("style");
style.textContent = editorCss() + "\n" + fontClassesCss();
document.head.append(style);
