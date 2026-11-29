# Architecture de SPEC

SPEC est un éditeur VS Code (« custom editor ») pour les fichiers `*.spec.json`. Ce document décrit comment le code
est découpé, qui a le droit de dépendre de qui, et les choix faits pour la mémoire et la vitesse. Les fichiers
`docs/NN-*.md` racontent les jalons un par un ; celui-ci décrit le résultat.

## 1. Vue d'ensemble

```
                 ┌──────────────── processus de l'extension (Node) ────────────────┐
 *.spec.json ◄──►│ host/  editorProvider : fichier, annulation VS Code, messages   │
                 │        exporter (chargé au 1er export) ─► export/ (PDF, SVG, PNG)│
                 └──────────────▲──────────────────────────────────────────────────┘
                                │ postMessage (shared/protocol.ts, types stricts)
                 ┌──────────────▼──────────────── webview (navigateur) ─────────────┐
                 │ main.ts ─► app/ (contexte, coque, entrées, messages)             │
                 │            features/ (une fonctionnalité par fichier)            │
                 │            canvas/ panels/ dialogs/ editor/ services/            │
                 └──────────────────────────────┬───────────────────────────────────┘
                                                │ (les deux côtés utilisent)
                          core/  — modèle, mise en page, géométrie, rendu en liste d'affichage
```

Le **cœur** (`src/core`) est du TypeScript pur : il ne connaît ni le DOM, ni Node, ni VS Code. Tout ce qui doit
donner le même résultat à l'écran et dans le PDF (coupure des lignes, routage des fils, tracé des formes) y vit,
une seule fois.

## 2. Couches et règles de dépendance

| Couche      | Rôle                                                      | Peut importer                            |
|-------------|-----------------------------------------------------------|------------------------------------------|
| `core/`     | modèle de document, opérations, mise en page, scène       | `core/` (+ ProseMirror, MathJax, Prism)  |
| `shared/`   | protocole des messages hôte ↔ webview                     | `core/`                                  |
| `export/`   | PDF (pdf-lib), SVG, PNG (resvg), polices côté Node        | `core/`, Node                            |
| `host/`     | extension VS Code : fichier, commandes, bibliothèque      | `core/`, `shared/`, `export/`, `vscode`  |
| `webview/`  | interface d'édition                                       | `core/`, `shared/`, DOM                  |

Ces règles sont **vérifiées par les tests** (`test/architecture.test.ts`) : un import interdit, un accès à
`document` ou `process` depuis le cœur, ou un fichier source de plus de 900 lignes fait échouer `npm test`.

## 3. Le cœur (`src/core`)

| Dossier       | Contenu                                                                                   |
|---------------|-------------------------------------------------------------------------------------------|
| `model/`      | types du document, validation, migration, opérations sur pages et objets, historique     |
| `text/`       | texte riche (ProseMirror), polices et métriques, coupure des lignes, mise en page        |
| `scene/`      | **liste d'affichage** : chaque objet → chemins + fragments de texte + images              |
| `geometry/`   | boîtes, guides magnétiques, redimensionnement (même tourné), chemins                      |
| `shapes/`, `blocks/`, `fsm/`, `tables/`, `code/`, `math/`, `timing/`, `images/` | un type d'objet chacun |
| `connectors/` | fils : accroches, routage orthogonal / courbe, sauts, têtes, étiquettes                   |
| `docs/`       | champs de document : légendes numérotées, sommaires, renvois, pages modèles               |
| `library/`    | composants réutilisables (versions, paramètres), modèles de documents                     |
| `verilog/`    | analyse d'un module Verilog et import (bloc, tableaux, machines à états)                  |

**Une seule liste d'affichage.** L'écran (SVG dans la webview), le PDF, le SVG et le PNG exportés dessinent la
même liste produite par `scene/`. Un objet n'a donc qu'un seul code de tracé ; les tests de référence
(`test/references/`) comparent les sorties octet par octet.

**Données immuables.** Un objet modifié reçoit de nouveaux `props` / `style` ; les caches (tracés, routes des fils,
mise en page du texte) sont indexés par **identité d'objet** (`WeakMap`) et se libèrent seuls. Le compteur
`fontEpoch` invalide ce qui dépend des polices quand elles changent.

## 4. L'hôte (`src/host`)

- `extension.ts` : activation, commandes, modèles de documents.
- `editorProvider.ts` : un `CustomTextEditor` par fichier. Le texte JSON reste la source de vérité ; chaque
  modification de la webview devient une modification du `TextDocument` (annulation, sauvegarde, diff Git
  natives). Répond aux demandes de la webview : polices, images, sources Verilog, code MathJax.
- `exporter.ts` / `loadExporter.ts` : le moteur d'export (pdf-lib, fontkit, resvg : 1,5 Mo) est un paquet séparé,
  `dist/exporter.cjs`, **chargé au premier export seulement**. L'activation de l'extension ne charge que 120 Ko.

## 5. La webview (`src/webview`)

```
main.ts              point d'entrée : branche les modules, demande le document, charge les polices
app/
  context.ts         canal vers l'hôte, document synchronisé, polices, et les 4 services de l'interface
  shell.ts           la coque HTML (barre d'outils, panneaux, zone de travail, barre d'état)
  chrome.ts          rendu global, barre d'outils, bandeau de mise à jour, panneau de droite
  actions.ts         boutons `data-a`            input.ts     pointeur, molette, clavier, menu contextuel
  messages.ts        messages de l'hôte          document.ts  normalisation d'un document chargé
  debug.ts           `window.__spec` (banc d'essai)
features/            une fonctionnalité par fichier : pages, objects, clipboard, images, text, tables,
                     timing, docFonts, componentOps, verilog, menus, zoom, export
canvas/              zone de travail (pages en SVG), cache des objets, rendu, interaction directe
                     (interact.ts : gestes ; creation.ts : outils de création ; overlay.ts : poignées)
panels/              panneau des pages, panneau de droite et ses sections (bloc, fil, tableau, …)
dialogs/             fenêtres : export, polices, mise en page, choix de tableau, menus
editor/              éditeur de texte riche (ProseMirror) posé sur le canevas
services/            synchronisation avec l'hôte, chargement des polices et de MathJax, contrôle de fidélité
```

**Règle d'état.** Une variable modifiable vit dans le module qui la modifie (ex. `zoom` dans `features/zoom.ts`,
`editor` dans `features/text.ts`). Les autres la lisent (liaison ESM en direct) mais passent par une fonction pour
la changer (`setFonts`, `busState`, `armPasteFallback`…). TypeScript refuse toute affectation d'un import : la
règle ne peut pas être contournée par accident.

**Ordre de démarrage.** `app/context.ts` importe `app/shell.ts` en premier : la coque existe avant que les services
ne la cherchent. Les modules qui posent des écouteurs exposent `install()`, appelé une fois par `main.ts` ; en
dehors de la coque et du contexte, aucun module n'agit sur le DOM au moment de son import.

**Synchronisation.** `services/sync.ts` (`DocSync`) tient le document courant. Chaque action passe par
`edit(fn)` : `fn` modifie une copie, puis les objets dépendants sont recalculés (`afterEdit` : hauteur des
tableaux, numéros de légendes, fils), une étape d'annulation est créée, et le texte est envoyé à l'hôte
(regroupé, avec un diff pour ne pas renvoyer un document inchangé).

## 6. Mémoire et performances

Mesures sur un document de 570 objets (300 formes, 270 fils), banc d'essai Chromium :

| Poste                               | Avant (0.18.3)  | Après        |
|-------------------------------------|-----------------|--------------|
| Script de la webview                | 3,1 Mo          | 1,5 Mo       |
| Polices chargées (FontFace)         | 22              | 10           |
| Tas JavaScript réel                 | ≈ 49 Mo         | ≈ 23 Mo      |
| Routage des fils, rien n'a bougé    | 28 ms           | 3 ms         |
| Routage, un objet déplacé           | 28 ms           | ≈ 5,5 ms     |
| Activation de l'extension (hôte)    | 1,6 Mo chargés  | 120 Ko       |

Ce qui a été fait :

- **MathJax à la demande** (`services/mathLoader.ts`) : 1,6 Mo chargé seulement si le document contient une
  formule ou si l'on en insère une. L'hôte envoie le code, injecté avec le `nonce` de la page (CSP intacte).
- **Polices dédupliquées** (`export/fontFiles.ts` → `FontPayload`) : chaque fichier n'est envoyé, décodé et
  analysé qu'une fois, même s'il sert à plusieurs styles ou familles.
- **Routage incrémental** (`connectors.ts`, `relayoutConnectors`) : un fil n'est recalculé que si sa clé change
  (page, identité de ses `props`, extrémités, obstacles de la page) ; les sauts ne sont recalculés que sur les
  pages touchées.
- **Export séparé** côté hôte (voir §4).

Les seuils sont tenus par `npm run bench` (`test/bench/perf.bench.ts`), lancé à part car sensible à la charge de la
machine.

Choix assumé : `retainContextWhenHidden` reste activé, pour que l'historique d'annulation de la webview survive quand
l'onglet est masqué. Cela garde la webview en mémoire tant que le fichier est ouvert.

## 7. Dépôt

```
src/           code (voir ci-dessus)
test/          tests unitaires (`npm test`), références d'export, bancs de mesure (`test/bench`)
tools/dev/     banc d'essai hors VS Code (harness, serveur), outils de mesure, mise à jour des références
tools/samples/ planches de démonstration (`npm run samples` → out/)
library/       composants livrés avec l'extension
media/         CSS, polices embarquées, icône
docs/          conception, jalons, ce document
dist/          paquets construits (généré)      out/       planches (généré)      releases/  .vsix (généré)
```

## 8. Commandes

```
npm run check      # types + tests + build
npm test           # tests unitaires et règles d'architecture
npm run bench      # seuils de performance
npm run harness    # webview dans un navigateur : http://localhost:5178/harness.html
npm run samples    # planches de démonstration dans out/
npm run refs       # régénère test/references/ après un changement de rendu voulu
npm run package    # releases/spec-<version>.vsix
```
