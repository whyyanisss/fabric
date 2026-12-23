# SPEC — Dossier de conception (étapes 1 à 3)

> Statut : proposition à valider avant tout développement.
> Référence analysée : `venturi-0.9.0.vsix` (24 fichiers, ~3 300 lignes JS, licence MIT).
> Maquette visuelle associée : [`maquette-ui.html`](maquette-ui.html).

---

## Étape 1 — Analyse de Venturi 0.9.0

### 1.1 Architecture technique observée

| Élément | Ce que fait Venturi | Fichier |
|---|---|---|
| Point d'entrée | `activate()` enregistre un **CustomTextEditor** sur `*.venturi.json`, des commandes et des hooks de sauvegarde | `src/extension.js` |
| Éditeur | `resolveCustomTextEditor` : la webview reçoit `load(text)`, renvoie `edit(text)` (JSON complet). L'hôte applique un `WorkspaceEdit` qui remplace tout le document. Une modification externe (git, éditeur texte) est renvoyée à la webview. | `src/editor.js` |
| HTML | Page générée par une fonction **pure** (testable sans VS Code). CSS et JS **inlinés** avec nonce CSP : aucune requête de ressource, donc robuste en WSL/Remote. | `src/html.js` |
| Logique pure | Modules UMD sans DOM ni VS Code (`wire`, `kinds`, `layout`, `group`, `pipeline`), chargés dans la webview **et** testés sous `node --test`. | `media/*.js` |
| Rendu | Un seul `<svg>` reconstruit entièrement via `innerHTML` à chaque changement, regroupé par `requestAnimationFrame`. | `media/editor.js` (`draw()`) |
| Historique | Pile de **snapshots JSON** (100 max), écriture différée de 200 ms (`commit → flush`), l'undo/redo ne crée pas d'étape. | `media/editor.js` |
| Format | JSON versionné (`version: 2`) avec **migration à la lecture** (v1 → v2 pour les extractions de bits). JSON invalide → éditeur **verrouillé**, rien n'est écrasé. | `load()` |
| Export | SVG reconstruit sans sélection, cadré sur la boîte englobante, envoyé à l'hôte qui ouvre un `showSaveDialog`. | `svgString()` |

### 1.2 Principes d'interaction observés

- **Grille de 20 px stricte** : si un bloc est sur la grille, tous ses ports le sont aussi (hauteurs multiples de 40). Deux ports à la même hauteur → fil parfaitement droit, sans « aimant » approximatif.
- **Fils orthogonaux** H → V → H ; le segment central est déplaçable et mémorisé dans le lien (`mx`, `my`). Contournement automatique quand la cible est derrière la source.
- **Guides d'alignement** affichés pendant le glissement ; magnétisme sur les ports voisins.
- Sélection : clic, Maj+clic, **rectangle** ; alignement (6 modes) et **répartition** ; Ctrl+C/V/D copient les blocs *avec leurs liens internes* (renommage des instances).
- Flèches = 1 pas de grille, Alt+flèches = 1 px. Espace+glisser = déplacement de la vue, molette = zoom, « Ajuster ».
- Menu « Ajouter » avec **champ de recherche** et catégories ; panneau de propriétés flottant, contextuel au type sélectionné.
- Ligne d'aide permanente en bas à gauche (raccourcis), qui devient rouge en cas d'erreur.

### 1.3 Identité visuelle observée

| Trait | Venturi | Intérêt pour SPEC |
|---|---|---|
| Typographie | Monospace partout (`Cascadia Code`, Consolas), 13 px, titres de blocs en gras 12 px, méta 10 px | **Conserver** la monospace pour l'interface et les étiquettes techniques |
| Blocs | **Aplats de couleur pleins** par catégorie, texte en contraste automatique (`ink()` : noir ou blanc selon la luminance), coins quasi droits (`rx=2`) | **Conserver** le principe ; adapter les teintes au fond blanc |
| Couleurs de catégorie | registre `#065b07`, additionneur `#f97316`, mux `#112f5f`, custom `#dc2626`, E/S `#0d9488` / `#db2777`, sous-schéma hachuré | Base de la palette SPEC |
| Symboles | Mux en trapèze, E/S en pentagone-flèche, constante en cercle, triangle d'horloge foncé (`dark()`), registres empilés « ×N » | Reprendre le vocabulaire : forme = nature, couleur = catégorie |
| Ports | Petits disques blancs cerclés, largeur de bus en exposant atténué | Conserver |
| Sélection | Jaune `#ffd24a`, guides ambre pointillés, outil spécial cyan | Adapter (le jaune est illisible sur blanc) |
| Chrome | Fond noir, bordures 1 px `#2a2a2a`, rayon 3–4 px, bouton principal **inversé** (blanc sur noir) | Inverser : fond blanc, bouton principal noir |

### 1.4 Ce qu'il faut reprendre

1. CustomTextEditor sur un fichier JSON lisible et diffable (git), synchronisation bidirectionnelle hôte ↔ webview.
2. Séparation **logique pure / rendu / hôte**, testée sans navigateur.
3. HTML inliné + CSP à nonce.
4. Format versionné + migrations + verrouillage en cas de JSON invalide.
5. Grille garantissant l'alignement exact des ports, connexions orthogonales à segments éditables.
6. Vocabulaire d'interaction : rectangle de sélection, guides, alignement/répartition, copier avec liens internes, recherche dans la bibliothèque.
7. Identité : monospace, aplats par catégorie, contraste automatique du texte, formes symboliques.

### 1.5 Ce qu'il faut concevoir différemment

| Limite Venturi | Pourquoi c'est bloquant pour SPEC | Réponse SPEC |
|---|---|---|
| Reconstruction complète du SVG par `innerHTML` | Détruit le focus, l'édition de texte en place, ne tient pas des centaines d'objets sur plusieurs pages | **Rendu retenu** : un nœud par objet, mis à jour uniquement quand l'objet change ; pages hors écran non rendues |
| Unités en pixels, canevas fixe 3000×2000 | Aucune notion de page physique | Unités en **millimètres**, pages A4/A3/personnalisées, conversion à l'export |
| Modèle spécifique Verilog (`blocks`, `links`, ports typés) | SPEC est un éditeur documentaire générique | Modèle d'**objets typés** + système de **composants définis par l'utilisateur** |
| Liens identifiés par `"inst.port"` | Renommer une instance casse les références | **Identifiants stables** (`id` aléatoire), le nom affiché est une propriété |
| Historique par snapshots complets | Coûteux sur un document multipage avec tableaux et images | Historique par **opérations inverses** (patches), regroupées en transactions |
| Export SVG = copie du canevas | Le cahier des charges exclut la « capture d'écran » ; PDF/PNG absents | **Liste d'affichage** unique, consommée par trois moteurs de sortie (SVG, PDF, PNG) |
| Pas de texte riche | Cœur du besoin documentaire | Moteur de mise en page du texte propre à SPEC |

---

## Étape 2 — Architecture

### 2.1 Choix technologiques proposés

| Domaine | Choix | Justification |
|---|---|---|
| Langage | **TypeScript** strict | Le modèle de données est riche ; les types protègent le format |
| Build | **esbuild** (2 bundles : hôte Node, webview navigateur) | Rapide, sans configuration lourde ; sortie inlinable comme Venturi |
| Interface (panneaux) | **Preact + signals** (~5 ko) | Panneaux contextuels nombreux ; Venturi en vanilla atteint ses limites à ~900 lignes |
| Canevas | **Rendu SVG maison, retenu** (pas de framework) | Contrôle total des performances et du rendu vectoriel |
| Édition de texte riche | **ProseMirror** (MIT) dans une surcouche HTML pendant l'édition seulement | Éditeur fiable (sélection, IME, listes) sans le réécrire |
| Mesure des polices | **fontkit** (hôte et webview) | Mêmes métriques à l'écran et dans le PDF → mêmes retours à la ligne |
| PDF | **pdf-lib** (+ fontkit) côté hôte | Texte sélectionnable (polices embarquées en sous-ensemble), vectoriel, multipage |
| PNG | **resvg-wasm** côté hôte | Rastérisation déterministe à n'importe quelle résolution |
| Formules | **MathJax** sortie SVG (tracés) | Vectoriel, indépendant des polices, exportable partout |
| Coloration de code | Tokeniseur (**Prism** : Verilog, SystemVerilog, VHDL, C, C++, Python, Tcl, asm) | Jetons → segments de texte colorés dans le moteur de mise en page |
| Polices embarquées | **IBM Plex Sans** (texte), **IBM Plex Mono** (interface, signaux, code) — licence OFL | Identité technique, cohérente partout, embarquable dans le PDF |
| Tests | `node --test` + jsdom pour le cœur et le rendu ; tests d'export par comparaison de sorties de référence | Même approche que Venturi |

### 2.2 Organisation des modules

```
spec/
├─ package.json                 contributions VS Code (customEditor *.spec.json, commandes, réglages)
├─ src/
│  ├─ core/                     ← TypeScript PUR : aucun DOM, aucun vscode (testé sous Node)
│  │  ├─ model/                 types, schéma, validation, ids
│  │  ├─ migrate/               v1 → v2 → … (une fonction par version)
│  │  ├─ ops/                   opérations atomiques + inverses, transactions, historique
│  │  ├─ geometry/              unités, rectangles, rotation, index spatial (grille de hachage)
│  │  ├─ snap/                  grille, guides d'alignement, distribution
│  │  ├─ route/                 tracé des connexions (droit, orthogonal, courbe, boucle FSM)
│  │  ├─ text/                  mise en page du texte (fontkit + coupure de lignes UAX#14)
│  │  ├─ table/                 grille, fusions, largeurs, bordures
│  │  ├─ components/            définitions, paramètres, instanciation, liaisons {{champ}}
│  │  └─ scene/                 MODÈLE → LISTE D'AFFICHAGE (formes, tracés, segments de texte positionnés)
│  ├─ host/                     ← extension VS Code (Node)
│  │  ├─ extension.ts           activation, commandes
│  │  ├─ editorProvider.ts      CustomTextEditor, synchronisation, verrouillage
│  │  ├─ library.ts             bibliothèques intégrée / personnelle / d'espace de travail
│  │  └─ export/                pdf.ts, svg.ts, png.ts (consomment la liste d'affichage)
│  └─ webview/                  ← navigateur
│     ├─ app/                   état, outils, raccourcis, presse-papiers
│     ├─ canvas/                renderer SVG retenu, viewport, pages, poignées, guides
│     ├─ tools/                 select, text, block, state, connector, shape, table, annotate
│     ├─ editors/               surcouche ProseMirror, éditeur de cellules
│     └─ ui/                    barre, rail d'outils, panneaux (Preact)
├─ library/                     composants et modèles intégrés (*.speclib.json)
├─ fonts/                       IBM Plex (OFL)
└─ test/
```

**Règle d'or héritée de Venturi :** tout ce qui peut être pur l'est. Le renderer écran et les trois exports consomment **la même liste d'affichage** produite par `core/scene` : c'est ce qui garantit qu'un PDF est fidèle à l'écran sans être une capture.

```
 Document JSON ──► core/model ──► core/scene (liste d'affichage, en mm)
                                     │
            ┌────────────────────────┼─────────────────────────┐
            ▼                        ▼                         ▼
   webview/canvas (SVG DOM)   export/svg (chaîne SVG)   export/pdf (pdf-lib)
                                     │
                                     └──► export/png (resvg, DPI au choix)
```

### 2.3 Modèle de données (format `*.spec.json`)

```jsonc
{
  "format": "spec",
  "version": 1,
  "meta": { "title": "Contrôleur UART", "author": "", "created": "…", "modified": "…" },
  "settings": {
    "units": "mm",
    "grid": { "size": 5, "subdivisions": 5, "snap": true, "visible": true },
    "defaultPage": { "size": "A4", "orientation": "portrait", "margins": [15, 15, 15, 15] }
  },
  "styles": {                                    // styles nommés (texte, couleurs de catégorie)
    "text":   { "h1": { "font": "sans", "size": 18, "weight": 600 }, "body": { … }, "caption": { … } },
    "categories": { "processing": "#1D4ED8", "memory": "#B45309", … }
  },
  "components": {                                // copie des définitions utilisées → document autonome
    "lib:uart_tx@3": { … définition complète … }
  },
  "pages": [
    { "id": "p_7f3a", "name": "Architecture", "kind": "page",            // "page" ou "board" (planche infinie)
      "size": { "w": 210, "h": 297 }, "margins": [15, 15, 15, 15],
      "order": ["o_12", "o_13", "c_4"] }                                  // ordre = ordre d'empilement (z)
  ],
  "objects": {
    "o_12": { "id": "o_12", "page": "p_7f3a", "type": "block",
              "x": 20, "y": 40, "w": 50, "h": 30, "rot": 0,
              "locked": false, "hidden": false, "group": null,
              "component": "lib:uart_tx@3",
              "props": { "title": "UART TX", "desc": "8N1, 115200 bauds" },
              "ports": [ { "id": "pt_1", "name": "clk", "dir": "in", "width": 1, "side": "left", "pos": 0.25, "role": "clock" } ],
              "style": { "fill": "category", "variant": "solid" } },
    "c_4":  { "id": "c_4", "page": "p_7f3a", "type": "connector",
              "from": { "obj": "o_12", "port": "pt_2" },
              "to":   { "obj": "o_13", "anchor": { "side": "left", "t": 0.5 } },
              "route": "orthogonal", "waypoints": [[95, 55]],            // segments déplacés par l'utilisateur
              "head": { "start": "none", "end": "arrow" },
              "labels": [ { "text": "tx_data[7:0]", "t": 0.5, "dx": 0, "dy": -3 } ],
              "style": { "stroke": "#1F2937", "width": 0.35, "dash": null } }
  },
  "groups": { "g_2": { "id": "g_2", "members": ["o_12", "o_13"], "locked": false } },
  "assets": { "img_1": { "mime": "image/png", "path": "uart.assets/img_1.png" } }
}
```

Décisions clés :

- **Objets dans une table plate `objects` indexée par id**, l'ordre d'empilement vit dans `page.order`. Les références (connexions, groupes) survivent aux renommages et aux déplacements de page.
- **Coordonnées en mm, locales à la page**, origine en haut à gauche. Précision arrondie à 0,01 mm à l'écriture (fichiers stables pour git).
- **Les connexions sont des objets** comme les autres : sélectionnables, stylables, avec étiquettes ; leurs extrémités référencent un objet + un port nommé, une ancre (côté + position relative), un angle (périmètre d'un cercle) ou un point libre.
- **Composants embarqués** : le document contient une copie des définitions qu'il utilise (`id@version`). Il s'ouvre donc ailleurs sans la bibliothèque ; un bandeau signale qu'une version plus récente existe.
- **Images externes** dans un dossier `<nom>.assets/` à côté du fichier (le JSON reste léger et diffable), option « tout embarquer » à l'export JSON.
- **Migrations** : `migrate[v](doc) → doc(v+1)`, appliquées à la lecture ; l'écriture se fait toujours dans la dernière version. Un fichier d'une version **plus récente** que l'extension ouvre l'éditeur en lecture seule (jamais d'écrasement), comme le verrouillage de Venturi.

### 2.4 Types d'objets

| Type | Rôle | Propriétés spécifiques |
|---|---|---|
| `text` | Zone de texte riche | `content` (document ProseMirror JSON), `autoHeight`, colonnes |
| `shape` | rect, ellipse, losange, ligne, flèche, zone, séparateur | `shape`, `fill`, `stroke`, `radius`, `dash` |
| `container` | Cadre titré qui contient des objets (sous-système, zone) | `title`, `children` (déplacés avec lui) |
| `block` | Bloc fonctionnel (instance d'un composant) | `component`, `props`, `ports`, `variant` |
| `fsm.state` | État (cercle) | `name`, `initial`, `final`, `outputs` (Moore), `radius` |
| `connector` | Flèche / fil / transition | `from`, `to`, `route`, `waypoints`, `curvature`, `labels`, `head` |
| `table` | Tableau technique | `cols[]` (largeurs mm), `rows[]`, `cells`, `merges`, `headerRows`, `borders` |
| `code` | Bloc de code | `language`, `source`, `lineNumbers`, `theme` |
| `math` | Formule | `tex`, `display` |
| `image` | Image | `asset`, `fit` |
| `boardView` | Vue d'une planche placée sur une page | `board`, `viewport`, `scale` |
| `instance` | Composant composite (sélection transformée en composant) | `component`, `props` |

Une **transition FSM** n'est pas un type à part : c'est un `connector` avec `variant: "transition"`, ce qui lui donne gratuitement tout le système de connexions (attache, routage, étiquettes, styles).

### 2.5 Moteur graphique

**Système de coordonnées.** Modèle en mm → *viewport* (zoom × facteur px/mm, défilement). Le zoom ne touche que la transformation du groupe racine ; aucune coordonnée du modèle ne dépend du zoom. Épaisseurs de traits en mm (0,25 / 0,35 / 0,5 / 0,7, normes du dessin technique), poignées et guides en pixels écran constants.

**Rendu retenu.**
- Un `<g>` par objet, clé = id. Une opération marque les objets touchés (et les connexions qui y sont attachées) comme « sales » ; seule leur liste d'affichage est recalculée et leur `<g>` remplacé.
- Pendant un glissement, seul un `transform` est appliqué (aucun recalcul du modèle) ; l'opération est validée au relâchement → une seule étape d'historique, aucun déplacement involontaire.
- **Virtualisation** : les pages hors de la zone visible ne sont pas montées.
- **Index spatial** (grille de hachage par page) pour le survol, la sélection rectangle, le magnétisme et les guides : coût indépendant du nombre d'objets.
- Calques fixes : `pages` → `objets` → `connexions` (au-dessus par défaut, réglable) → `sélection/poignées/guides` (hors modèle, jamais exporté).

**Texte.** Le moteur `core/text` coupe les lignes avec les métriques fontkit et produit des segments positionnés (`x`, `y`, police, taille, couleur). L'écran les affiche en `<text>` SVG, le PDF les écrit en texte réel. Pendant l'édition (double-clic), une surcouche ProseMirror avec les mêmes polices et interlignes se superpose exactement ; à la sortie, le contenu est revalidé et remis en page. *Risque principal du projet → prototype dédié au jalon 1 (voir §4).*

**Historique.** Chaque action produit une **transaction** = liste d'opérations `{op, path, before, after}`. Undo = appliquer les inverses. Fusion des transactions continues (frappe, flèches répétées < 500 ms). L'historique vit dans la webview (comme Venturi) ; Ctrl+Z est intercepté pour ne pas mélanger avec l'undo texte de VS Code. Le document VS Code reçoit le JSON complet, différé de 200 ms (mécanisme Venturi conservé, suffisant jusqu'à quelques Mo).

### 2.6 Connexions et routage

| Mode | Comportement |
|---|---|
| Droit | Segment direct entre ancres, coupé au bord des formes |
| Orthogonal | Généralisation de Venturi : sortie perpendiculaire au côté, segments H/V ; chaque segment est saisissable et déplaçable, mémorisé dans `waypoints` |
| Courbe | Bézier cubique, poignées de contrôle éditables |
| Boucle | Auto-transition FSM : arc sur le cercle, `angle` et `taille` réglables |

Attache : ports (blocs), 4 ancres médianes + périmètre continu (formes), **angle sur le cercle** (états FSM, l'utilisateur fait glisser le point d'attache autour de l'état). Quand une transition A→B et B→A coexistent, une courbure opposée est appliquée par défaut pour qu'elles ne se superposent pas. Les étiquettes sont positionnées par `t` (0–1 le long du tracé) + décalage, et restent déplaçables.

### 2.7 Pages et planches

- Pages empilées verticalement dans un défilement continu (comme Google Docs), avec ombre portée légère sur fond gris.
- Panneau « Pages » : vignettes, glisser pour réordonner, dupliquer, supprimer, réglages (format, orientation, marges).
- **Planche** (`kind: "board"`) : canevas infini pour les grands schémas. On la place sur une ou plusieurs pages via un objet `boardView` (cadrage + échelle 1:1, 1:2, ajusté). Option « répartir sur N pages » pour imprimer un schéma A3 sur deux A4. La planche reste la source unique : la modifier met à jour toutes ses vues.
- Glisser un objet d'une page à une autre le rattache à la page d'arrivée.

### 2.8 Bibliothèque de composants

Trois niveaux, même format `*.speclib.json` :

| Niveau | Emplacement | Usage |
|---|---|---|
| Intégrée | dans l'extension (`library/`) | Processor, Memory, Register, Controller, ALU, FIFO, Interface, Mux, états FSM, modèles de tableaux, modèles de documents |
| Personnelle | `globalStorageUri` de VS Code (option : dossier choisi) | Composants de l'utilisateur, toutes machines |
| Espace de travail | `.spec/library/` dans le projet | Partagée par l'équipe via git |

Une **définition de composant** :

```jsonc
{ "id": "user:fifo_async", "version": 2, "name": "FIFO asynchrone", "category": "memory",
  "size": { "w": 40, "h": 50 }, "resizable": true,
  "params": [                                    // champs éditables dans le panneau Propriétés
    { "key": "depth", "label": "Profondeur", "type": "number", "default": 16 },
    { "key": "width", "label": "Largeur", "type": "number", "default": 8 } ],
  "ports": [ { "name": "wr_clk", "dir": "in", "side": "left", "role": "clock" },
             { "name": "din", "dir": "in", "side": "left", "width": "{{width}}" } ],
  "appearance": { "template": "block",           // "block" (titre + champs + ports) ou "composite"
                  "title": "{{name}}", "subtitle": "{{depth}} × {{width}} bits", "variant": "solid" }
}
```

- `template: "composite"` : la définition contient une liste d'objets primitifs (formes, textes) dont les champs utilisent des liaisons `{{param}}`. C'est ainsi qu'une **sélection devient un composant** : clic droit ▸ « Créer un composant » → les textes deviennent des paramètres, les ancres libres des ports.
- Créer/dupliquer/modifier un composant ouvre un **éditeur de composant** (même canevas, page unique, panneau des paramètres et des ports).
- **Modèles** : modèles de tableaux (I/O d'un module, carte de registres, brochage, caractéristiques temporelles, historique des révisions) et modèles de documents (fiche de module, rapport d'architecture, spécification FSM).

### 2.9 Exportation

| Format | Moteur | Détails |
|---|---|---|
| PDF | pdf-lib (hôte) | Multipage, dimensions exactes (A4 = 595,28 × 841,89 pt), polices embarquées en sous-ensemble → texte sélectionnable et cherchable, tracés vectoriels, couleurs RVB exactes, marges/fond perdu réglables, signets = titres |
| SVG | générateur de chaîne (hôte) | Unités physiques (`width="210mm"`), une page par fichier ou une page / une planche / une sélection ; texte conservé (polices en `@font-face` embarquées) ou converti en tracés |
| PNG | resvg-wasm (hôte) | Page, planche, sélection ; 96 / 150 / 300 / 600 dpi ; fond blanc ou transparent |
| JSON | — | Le document source, avec option d'embarquer images et composants |

Aucune sortie ne passe par le canevas affiché : les poignées, la grille et la sélection n'existent pas dans la liste d'affichage d'export.

---

## Étape 3 — UX / UI

### 3.1 Disposition

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ SPEC │ ↶ ↷ │ Page A4 ▾ │ Grille ▣ Magnétisme ▣ │      − 100 % + Ajuster │ Exporter ▾ ■ PDF │  barre supérieure 40 px
├──┬───────────────┬───────────────────────────────────────────┬───────────────┤
│▸ │ Pages │ Biblio │                                           │ PROPRIÉTÉS    │
│T │───────────────│      ┌───────────────────────┐            │ Bloc · Memory │
│▭ │ 🔍 Chercher…  │      │  page blanche A4       │            │ X  Y  L  H  ⟳ │
│● │ TRAITEMENT    │      │                        │            │ Titre …       │
│↗ │  ▭ Processor  │      │   objets               │            │ Ports …       │
│◇ │  ▭ ALU        │      │                        │            │ Apparence …   │
│▦ │ MÉMOIRE       │      └───────────────────────┘            │               │
│✎ │  ▭ FIFO …     │          zone de travail gris clair       │               │
├──┴───────────────┴───────────────────────────────────────────┴───────────────┤
│ Page 2/5 · x 84,0 y 112,5 mm · 3 objets · Glisser pour déplacer · Maj : multi  │  barre d'état 24 px
└──────────────────────────────────────────────────────────────────────────────┘
 rail d'outils 44 px · panneau gauche 248 px (repliable) · panneau droit 280 px (contextuel)
```

### 3.2 Système visuel

**Couleurs de l'interface**

| Jeton | Valeur | Usage |
|---|---|---|
| `--ws` | `#EEF0F3` | Zone de travail |
| `--page` | `#FFFFFF` | Pages (ombre `0 1px 2px rgba(15,23,42,.10), 0 0 0 1px #E3E6EA`) |
| `--chrome` | `#FBFBFC` | Barres et panneaux |
| `--line` | `#E3E6EA` / `--line-2` `#CDD2D9` | Séparateurs / bordures de champs |
| `--fg` | `#111827` | Texte principal |
| `--mut` | `#6B7280` | Texte secondaire, en-têtes de catégories (majuscules 10 px, comme Venturi) |
| `--sel` | `#E8590C` | **Sélection** : héritière du jaune Venturi, assombrie en orange signal pour rester visible sur blanc |
| `--guide` | `#DB2777` | Guides d'alignement et cotes |
| `--wire` | `#1F2937` | Connexions par défaut |
| `--grid` | `#E5E7EB` | Points de grille (dans la page uniquement) |

**Couleurs de catégorie** (contraste ≥ 4,5:1 avec du blanc, lisibles en impression couleur et distinctes en niveaux de gris) :

| Catégorie | Couleur | Origine Venturi |
|---|---|---|
| Traitement (Processor, CPU, DSP) | `#1D4ED8` | mux `#112f5f` éclairci |
| Arithmétique (ALU, MAC) | `#C2410C` | additionneur `#f97316` assombri |
| Mémoire (RAM, ROM, FIFO, cache) | `#B45309` | RAM `#b45309` |
| Séquentiel (Register, compteur) | `#15803D` | registre `#065b07` éclairci |
| Contrôle (Controller, FSM, arbitre) | `#6D28D9` | logique `#7c3aed` |
| Interface / E-S (UART, SPI, bus) | `#0F766E` | entrée `#0d9488` |
| Personnalisé | `#B91C1C` | custom `#dc2626` |
| Sous-système | hachures `#64748B` | sous-schéma hachuré |
| Annotation | fond `#FEF3C7`, bord `#D97706` | — |

**Deux variantes de bloc** (réglage par bloc ou par document) :
- **Plein** (identité Venturi) : aplat de la couleur, texte en contraste automatique.
- **Document** (économie d'encre) : noir et blanc, sans couleur : corps blanc, coins vifs, bordure noire de 0,35 mm.

**Typographie**
- Interface : IBM Plex Mono 12 px (identité Venturi, chiffres tabulaires pour les coordonnées).
- Document : IBM Plex Sans (titres 600, corps 400) ; signaux, ports, conditions et code en IBM Plex Mono.
- Échelle typographique du document en points : 22 / 16 / 13 / 10,5 / 9 / 8.

**Vocabulaire de formes** (forme = nature, couleur = catégorie)
- Bloc fonctionnel : rectangle `rx = 0,5 mm`, titre gras, sous-titre atténué, ports en disques blancs cerclés, largeur de bus en exposant (`din ⁸`).
- Entrée d'horloge : triangle ▷ sur le bord (convention électronique), comme le triangle d'horloge de Venturi.
- Mux : trapèze ; E/S de schéma : pentagone-flèche ; sous-système : hachures — repris de Venturi.
- État FSM : cercle bordé 0,5 mm, nom en gras ; **initial** = flèche entrante depuis un point noir ; **final** = double cercle ; sorties Moore sous une ligne fine dans le cercle.
- Transition : trait 0,35 mm, pointe pleine, étiquette en monospace `condition / action`, fond blanc pour couper le trait.

### 3.3 Outils et raccourcis

| Outil | Touche | Geste |
|---|---|---|
| Sélection | `V` | clic, Maj+clic, rectangle ; Alt+glisser = dupliquer |
| Main | `H` / Espace maintenu | déplacer la vue |
| Texte | `T` | clic = zone auto, glisser = zone de largeur fixe |
| Bloc | `B` | ouvre la recherche de la bibliothèque (comme le menu « Ajouter » de Venturi) |
| État FSM | `S` | clic = nouvel état ; `S` puis double-clic = état final |
| Connecteur | `C` | tirer d'une ancre à une autre ; le mode (droit/orthogonal/courbe) se règle dans la barre contextuelle |
| Formes | `R` rect, `O` ellipse, `D` losange, `L` ligne | Maj = proportions / 45° |
| Tableau | `G` | glisser = choisir lignes × colonnes |
| Annotation | `N` | note, cote, légende |

Raccourcis globaux : Ctrl+Z / Ctrl+Maj+Z, Ctrl+C/X/V, Ctrl+D (dupliquer avec connexions internes), Ctrl+G / Ctrl+Maj+G (grouper / dégrouper), Ctrl+L (verrouiller), Ctrl+] / Ctrl+[ (avant / arrière), Ctrl+Maj+] / [ (premier / dernier plan), flèches = 1 pas de grille, Alt+flèches = 0,1 mm, Ctrl+molette = zoom, molette = défiler les pages, Ctrl+0 = 100 %, Ctrl+1 = ajuster à la page, Entrée = éditer le texte de l'objet, Échap = sortir / désélectionner.

### 3.4 Interactions détaillées

- **Survol** : contour fin `--sel` à 40 %, ancres visibles uniquement avec l'outil Connecteur ou en survolant un port.
- **Sélection** : cadre orange 1 px écran, 8 poignées carrées blanches cerclées, poignée de rotation au-dessus (si pertinent), dimensions affichées en mm sous la sélection pendant le redimensionnement.
- **Seuil de démarrage** de 3 px écran avant tout glissement → aucun déplacement involontaire au clic.
- **Objets verrouillés** : sélectionnables (pour les propriétés), jamais déplacés ; cadenas affiché au survol.
- **Superposition** : clic = objet le plus haut ; Alt+clic = cycle vers l'objet en dessous ; Ctrl+clic = entrer dans un groupe.
- **Guides intelligents** : bords et centres des voisins, espacements égaux (affichés avec leur cote), marges de page.
- **Barre contextuelle** flottante au-dessus de la sélection pour les 4–6 actions les plus fréquentes du type (ex. connecteur : mode de tracé, pointes, épaisseur) ; le reste dans le panneau Propriétés et le menu contextuel.
- **Tableaux** : clic = sélection du tableau, double-clic = édition de cellule ; Tab / Maj+Tab entre cellules ; glisser une bordure = redimensionner la colonne (cote en mm) ; Maj+clic = plage de cellules → fusionner ; poignées « + » au survol des bords pour insérer ligne/colonne.
- **FSM** : glisser depuis le bord d'un état crée une transition ; relâcher sur le même état crée une boucle ; double-clic sur une transition édite la condition ; le point d'attache glisse autour du cercle ; la poignée centrale règle la courbure.

### 3.5 Panneau de propriétés (contextuel)

Sections communes : **Position** (X, Y, L, H en mm, rotation, verrou), **Apparence** (remplissage, bordure, épaisseur, pointillés, opacité). Sections spécifiques :

| Sélection | Sections |
|---|---|
| Bloc | Titre, description, paramètres du composant, **ports** (liste éditable : nom, sens, largeur, côté, rôle), variante plein/document |
| État FSM | Nom, initial, final, sorties Moore, rayon |
| Transition | Condition, action, mode de tracé, courbure, position de l'étiquette, pointes |
| Tableau | Lignes d'en-tête, bordures (extérieur / intérieur / aucun), zébrage, alignement, largeurs de colonnes, « Enregistrer comme modèle » |
| Texte | Style de paragraphe, police, taille, couleur, alignement, interligne, colonnes |
| Code | Langage, numéros de ligne, thème clair |
| Multi-sélection | Aligner (6), répartir (H/V), même largeur/hauteur, grouper, « Créer un composant » |

---

## 4. Plan de développement

Chaque jalon se termine par des tests automatiques et une démonstration manuelle.

| Jalon | Contenu | Critère de validation |
|---|---|---|
| **J0 — Socle** | Projet TS + esbuild, CustomTextEditor `*.spec.json`, HTML inliné + CSP, synchronisation hôte ↔ webview, verrouillage JSON invalide, schéma v1 + validateur + cadre de migration | Ouvrir, modifier, enregistrer, annuler côté git ; tests du validateur |
| **J1 — Prototype texte (risque)** | `core/text` avec fontkit, rendu SVG, surcouche ProseMirror, export PDF d'une page de texte | Mêmes retours à la ligne à l'écran, en édition et dans le PDF |
| **J2 — Pages** | Multipage, formats, marges, zoom/défilement, virtualisation, panneau Pages, grille | 50 pages fluides, réordonner/dupliquer |
| **J3 — Moteur d'objets** | Renderer retenu, sélection, poignées, déplacement/redimensionnement/rotation, guides, magnétisme, historique par opérations, presse-papiers, groupes, verrou, ordre z | 2 000 objets à 60 i/s pendant un glissement |
| **J4 — Texte & formes** | Zones de texte riches, formes, annotations | — |
| **J5 — Blocs** | Composants « block », ports, catégories, variantes | — |
| **J6 — Connexions** | Ancres, routage droit/orthogonal/courbe, segments éditables, étiquettes | Connexions attachées après déplacement, undo exact |
| **J7 — FSM** | États, initial/final, transitions, boucles, courbure auto des paires | Spécification FSM complète d'un contrôleur |
| **J8 — Tableaux** | Éditeur, fusions, bordures, modèles | Tableau I/O de l'exemple, modifiable |
| **J9 — Bibliothèque** | Bibliothèques personnelle/espace de travail, éditeur de composants, sélection → composant, modèles de documents | Composant réutilisé dans un second document |
| **J10 — Export** | PDF, SVG, PNG, JSON ; code coloré, formules | Comparaison aux sorties de référence |

## 5. Points à valider

1. **Pile technique** : TypeScript + esbuild + Preact, ProseMirror, fontkit, pdf-lib, resvg-wasm, MathJax, Prism (toutes MIT/Apache/OFL).
2. **Extension de fichier** : `*.spec.json` (lisible, diffable) — ou `*.spec` si tu préfères un nom plus court.
3. **Unité de travail** : mm, grille par défaut 5 mm (sous-grille 1 mm).
4. **Accent de sélection** orange `#E8590C` (héritage du jaune Venturi) plutôt qu'un bleu générique.
5. **Polices** IBM Plex Sans / Mono embarquées.
6. **Ordre des jalons**, avec le prototype texte (J1) avancé pour lever le risque principal tôt.
