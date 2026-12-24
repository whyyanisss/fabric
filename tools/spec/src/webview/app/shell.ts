import { editorCss } from "../../core/text/index.ts";
import { fontClassesCss } from "../canvas/render.ts";
import { icon } from "./icons.ts";

/** Coque de l'interface : barre d'outils, panneaux, zone de travail, barre d'état. Construite à l'import (avant tout service). */

const app = document.getElementById("app")!;
app.innerHTML = `
<header id="top">
  <span class="isle name"><span class="logo" role="link" tabindex="0" aria-label="Retour au lanceur"><i></i>SPEC</span><span id="doc" class="doc"></span></span>
  <span class="isle">
  <button data-a="togglePanel" class="icon" title="Panneau des pages" aria-label="Afficher ou masquer le panneau des pages" aria-pressed="true">${icon("panel")}</button>
  <button data-a="undo" class="icon" title="Annuler (Ctrl+Z)" aria-label="Annuler">${icon("undo")}</button>
  <button data-a="redo" class="icon" title="Rétablir (Ctrl+Y)" aria-label="Rétablir">${icon("redo")}</button>
  </span>
  <span class="tgroup isle" role="toolbar" aria-label="Créer">
    <button data-a="toolSelect" id="tool-select" data-home class="tool" title="Sélection (V)" aria-label="Sélection" aria-pressed="true">${icon("select")}</button>
    <button data-a="toolText" id="tool-text" class="tool" title="Texte (T)" aria-label="Texte" aria-pressed="false">${icon("text")}</button>
    <button data-a="shapes" id="tool-shape" class="tool shape" title="Formes (R, O, L, D, N)" aria-label="Formes" aria-pressed="false" aria-haspopup="menu"><i></i>${icon("chevron", 12)}</button>
    <button data-a="blocks" id="tool-block" class="tool block" title="Blocs (B)" aria-pressed="false" aria-haspopup="menu"><i></i>${icon("block")}<span>Blocs</span>${icon("chevron", 12)}</button>
    <button data-a="toolConnector" id="tool-connector" class="tool" title="Connexion (C)" aria-label="Connexion" aria-pressed="false">${icon("connector")}</button>
    <button data-a="toolState" id="tool-state" class="tool" title="État de machine (S)" aria-label="État" aria-pressed="false">${icon("state")}</button>
    <button data-a="insertMenu" id="tool-insert" class="tool" title="Insérer un tableau, une image, une formule…" aria-pressed="false" aria-haspopup="menu">${icon("insert")}<span>Insérer</span>${icon("chevron", 12)}</button>
    <button data-a="quickAdd" id="tool-add" class="tool" title="Ajouter n'importe quel objet par son nom (A : sous la souris)" aria-label="Ajouter un objet par son nom" aria-haspopup="menu">${icon("search")}<span>Ajouter…</span><kbd>A</kbd></button>
  </span>
  <span class="grow"></span>
  <span class="tgroup isle doc-group" role="toolbar" aria-label="Document">
    <button data-a="help" id="helpbtn" class="icon" title="Aide-mémoire des gestes et raccourcis (?)" aria-label="Aide-mémoire">${icon("help")}</button>
    <button data-a="present" id="presentbtn" class="icon" title="Présenter en plein écran (F5)" aria-label="Présenter en plein écran">${icon("play")}</button>
    <button data-a="documentMenu" id="docbtn" title="Document : mise en page, polices, grille, pages modèles, JSON" aria-haspopup="menu">${icon("document")}<span>Document</span>${icon("chevron", 12)}</button>
    <button class="p" data-a="exportPdf" title="Exporter : PDF, cahier du dossier, SVG, PNG, JSON, Markdown" aria-haspopup="dialog">${icon("export")}<span>Exporter</span></button>
    <button data-a="toggleProps" id="propsbtn" class="icon" title="Panneau des propriétés" aria-label="Afficher ou masquer le panneau des propriétés" aria-pressed="true">${icon("props")}</button>
  </span>
</header>
<aside id="panel"></aside>
<main id="ws" tabindex="-1"><div id="upd" hidden></div><div id="pages"></div><div id="lock" hidden></div></main>
<aside id="props"></aside>
<footer id="status">
  <span class="pnav"><button data-a="prevPage" class="icon" title="Page précédente (Page préc.)" aria-label="Page précédente">${icon("prev", 14)}</button>Page <input id="pgnum" type="number" min="1" aria-label="Aller à la page"> / <span id="pgcount"></span><button data-a="nextPage" class="icon" title="Page suivante (Page suiv.)" aria-label="Page suivante">${icon("next", 14)}</button></span>
  <button data-a="pageSetup" id="pagefmt" class="stb" title="Mise en page de la page courante" aria-haspopup="dialog">A4 portrait ▾</button>
  <button data-a="grid" id="gridbtn" class="stb" title="Grille et magnétisme" aria-haspopup="dialog">Grille ▾</button>
  <button data-a="autoHelp" id="autobtn" class="stb" title="Aide automatique : écarter les textes des fils qui chevauchent" aria-pressed="true">${icon("magnet", 13)}<span>Aide auto</span></button>
  <button data-a="check" id="checkbtn" class="stb" title="Voir ce qui est à vérifier dans le document" hidden></button>
  <span id="st-sel"></span>
  <span id="st-cursor"></span>
  <button id="st-back" class="stb" title="Revenir au lieu précédent (Alt+←)" hidden>← retour</button>
  <span class="grow" id="st-hint"></span>
  <span id="st-sync"></span>
  <span class="zoom"><button data-a="zoomOut" class="icon" title="Dézoomer (Ctrl+−, Ctrl+molette)" aria-label="Dézoomer">${icon("minus", 14)}</button><button id="zl" data-a="zoomMenu" class="stb" title="Zoom" aria-haspopup="menu">100 %</button><button data-a="zoomIn" class="icon" title="Zoomer (Ctrl++, Ctrl+molette)" aria-label="Zoomer">${icon("plus", 14)}</button><button data-a="fitPage" class="stb" title="Ajuster à la page (Ctrl+1)">Ajuster</button></span>
  <span class="ver" title="Version de SPEC">${(document.body.dataset.version ?? "") === "harness" ? "" : "v" + (document.body.dataset.version ?? "")}</span>
</footer>`;

const style = document.createElement("style");
style.textContent = editorCss() + "\n" + fontClassesCss();
document.head.append(style);
