# Fabric

Fabric est un lanceur d'outils de conception (application de bureau **Tauri 2 + TypeScript**). Un hub liste les
outils installés, et chaque document s'ouvre dans sa propre fenêtre.

```
fabric/
  src-tauri/        coque native (Rust, minimale) : fichiers, polices de la machine, ouverture dans le système
  sdk/              API commune aux outils : native (fichiers, polices), path, ui (toasts, modales), tools, window
  hub/              lanceur : outils, fichiers récents, ouverture / glisser-déposer
  tools/
    spec/           SPEC : éditeur de documentation technique (migré de l'extension VS Code)
    cmos-cells/     générateur de cellules CMOS + éditeur de layout (cahier des charges dans docs/)
  scripts/
    build.mjs       construit le hub et chaque outil dans dist/
    dev-browser.mjs lance Fabric sans Tauri (npm start) ou sert de banc d'essai (commandes natives par Node)
```

## Ajouter un outil

Il suffit de créer un dossier `tools/<id>/` avec :

- `tool.json` : le manifeste (id, nom, version, description, couleur, icône, types de fichiers, actions, taille de
  fenêtre). Ajoute `"preview": true` pour un outil visible dans le hub mais pas encore lançable.
- `build.mjs` : son export par défaut renvoie les options esbuild de l'outil, qui doit produire
  `dist/tools/<id>/index.html`.

L'outil reçoit `?file=<chemin>` ou `?action=<id>` dans son URL. Il n'accède au système que par `sdk/`.

## Lancer Fabric

Prérequis : Node.js 24 ou plus récent, et Microsoft Edge.

```
npm install     # une seule fois
npm start
```

Fabric s'ouvre dans sa propre fenêtre, avec les boîtes de dialogue de Windows. Fermer ses fenêtres (ou Ctrl+C dans
le terminal) arrête l'application. Dans ce mode, la fenêtre est Edge et les accès aux fichiers passent par un petit
serveur Node local (`scripts/dev-browser.mjs`), qui n'écoute que sur `127.0.0.1`.

La coque native Tauri (`npm run dev`, `npm run app`) demande Rust. Elle n'a **pas encore été compilée** : sous
Windows, Smart App Control bloque les exécutables compilés localement.

## Version web (GitHub Pages)

La même construction (`dist/`) tourne dans un navigateur, sans rien installer : le SDK détecte qu'il n'y a pas de
coque native et utilise les API du navigateur (`sdk/platform/web/`). Rien n'est envoyé sur le réseau.

- **Chrome et Edge** : les documents sont lus et écrits directement sur le disque. Pour les images et les sources
  Verilog rangées à côté d'un document SPEC, le navigateur demande l'accès à son dossier. Les polices de la machine
  sont proposées après autorisation.
- **Firefox et Safari** : pas d'écriture sur le disque. Les documents sont gardés dans le navigateur et se
  téléchargent ; les exports se téléchargent.
- Ctrl+N et Ctrl+W sont réservés par le navigateur.

```
npm run web            # essai local, comme sur Pages : http://localhost:5181/fabric/
```

Publication : `.github/workflows/pages.yml` construit et publie à chaque mise à jour de `main`. À activer une fois :
Settings ▸ Pages ▸ Source : **GitHub Actions**.

## Compilation sur GitHub

`.github/workflows/build.yml` lance à chaque push, sous Windows : types et tests, puis `cargo test` et la
construction de l'installeur NSIS (artefact `fabric-installeur-windows` de l'exécution). L'installeur n'est pas signé.

## Autres commandes

```
npm run build          # construit dist/
npm run watch          # reconstruction continue (F5 dans la fenêtre pour recharger)
npm run dev:browser    # banc d'essai : http://localhost:5179 (dialogues remplacés par une saisie de chemin)
npm test               # tests du SDK, de SPEC et des cellules CMOS
npm run typecheck
```

## SPEC dans Fabric

L'interface d'édition (`tools/spec/src/webview`), le cœur (`core`) et les exports (`export`) n'ont pas changé.
Seul l'hôte VS Code (`src/host`) a été remplacé par `src/desktop`, qui reprend ce que VS Code fournissait :

- ouverture et enregistrement (Ctrl+S, Ctrl+Maj+S), avec écriture atomique ;
- état « modifié » (● dans le titre) et confirmation à la fermeture ;
- détection des modifications externes, y compris des sources Verilog liées ;
- notifications et boîtes de dialogue ;
- bibliothèques de composants : intégrée, personnelle, et celle du dossier du document (`.spec/library`).

Le moteur d'export (pdf-lib, fontkit, resvg) n'est chargé qu'au premier export. Les polices de la machine sont
analysées par la coque Rust (`ttf-parser`).

## Cellules CMOS dans Fabric

`tools/cmos-cells` génère INV, NAND N, NOR N et TGATE à partir de paramètres (W, L en λ, compensation série,
bulk), avec les règles de `rules/demo.rules.json` (ou un autre fichier de règles chargé dans l'outil) :

- `src/core` : topologie, placement, DRC (largeur, espacement), netlist SPICE, rapport — TypeScript pur, testé ;
- `src/app` : éditeur de layout (sélection, déplacement, redimensionnement, dessin de rectangles par couche,
  annulation, DRC en direct), exports JSON `layout-lambda`, SVG, `.cir` / `.spice`, rapport ;
- `tools/render.ts` : rendu de cellules en SVG + netlists hors de l'application.

Un fichier `*.cell.json` contient les paramètres, les règles utilisées et le layout (retouché ou non).
