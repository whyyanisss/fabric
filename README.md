# Fabric

Fabric est un lanceur d'outils de conception (application de bureau **Tauri 2 + TypeScript**). Un hub liste les
outils installés, et l'outil choisi s'ouvre dans la même
fenêtre (retour au lanceur : le logo de l'outil, ou Alt+Origine).

Sur le bureau, choisir un outil montre ses fichiers dans la même liste : les ouvrir, en créer, les renommer (F2), les
ranger dans des dossiers (clic droit ou glisser), les supprimer (`data/.corbeille/`, Ctrl+Z pour annuler). Un document
SPEC emmène ses images et garde ses liens vers les sources Verilog.

- **Pointer** : « + pointer », ou clic droit sur un dossier. Un dossier de Fabric pointe vers un dossier du disque, un seul
  (une UE : cours, TD, TP). On y entre comme ailleurs ; taper son nom ne montre que lui (→), un autre mot cherche
  dedans ; un PDF s'ouvre dans le lecteur de cours. Rien n'y est
  modifié : F2 et Suppr ne touchent que le pointer. Il est noté dans `.pointer.json` et suit le dossier.
- **Chercher** : la liste filtre sur les noms ; à partir de trois lettres, elle cherche aussi dans le texte des documents.
- **Première ligne** : le dossier du cours du moment, ou du prochain de la journée. Taper le nom d'une matière mène à sa page :
  documents, tâches, prochaines séances, examen, fichiers du pointer.
- **Sur place**, au lanceur comme dans Ctrl+K : `tâche rendre TD vendredi`, `24/7*3`, `0x3F en binaire`, `64Ki/64` (Entrée copie le
  résultat).
- **Ctrl+K**, dans un outil : aller à un autre document (nom ou mots du contenu ; ceux du même dossier d'abord), à un titre, une
  figure ou une page de n'importe quel cours (`archi p12`), à un outil ou aux versions, sans repasser par le lanceur. À droite, l'aperçu : la page (SPEC), le schéma (CMOS) ou le code (MIPS), à l'endroit des mots cherchés. Maj+Entrée ouvre dans une nouvelle fenêtre.
- **Alt+← / Alt+→** : lieu précédent, suivant, d'un document ou d'un outil à l'autre.
- **Alt maintenu** : une lettre sur chaque commande ; la taper l'active (pas dans MIPS, CMOS et Elastic Search).
- **Épingler** : clic droit sur un fichier ; il reste en tête de l'accueil.
- **Bin** (la corbeille) : la ligne « bin » apparaît quand il contient quelque chose ; Entrée remet un fichier à sa place.
  « flush bin » supprime tout pour de bon, après confirmation. Les fichiers sont dans `data/.corbeille/`.
- **Versions** : à l'ouverture, puis au plus toutes les dix minutes pendant le travail, Fabric garde une copie du document
  dans `data/.versions/` (40 au plus par fichier). Clic droit ▸ Versions…, ou Ctrl+K puis « versions » : comparer,
  restaurer, ouvrir une copie.
- MIPS32 et Cellules CMOS s'enregistrent seuls, comme SPEC, dès que le document a un fichier.

```
fabric/
  src-tauri/        coque native (Rust, minimale) : fichiers, polices de la machine, ouverture dans le système
  sdk/              API commune aux outils : native (fichiers, polices), path, ui (toasts, modales), tools, window
                    theme.css : style commun (celui de SPEC) des outils
                    studio.css : coque « comme le lanceur » de SPEC, CMOS et MIPS ; console.css : celle de Tracfin et Elastic
                    motion.css, motion.ts : animations communes à toutes les pages (coupées si Windows les désactive)
  hub/              lanceur : outils et leurs fichiers (data/<outil>/), fichiers épinglés
  tools/
    spec/           SPEC : éditeur de documentation technique (migré de l'extension VS Code)
    cmos-cells/     générateur de cellules CMOS + éditeur de layout (cahier des charges dans docs/)
    mips/           atelier MIPS32 : assembleur, simulateur, pipeline (réécriture d'un outil Python)
    elastic-search/  recherche de stages et CDI junior (profil SESI) : plein texte, filtres, suivi
    cours/           lecteur des PDF de cours (mur de pages, recherche, envoi vers SPEC)
    tracfin/         comptes bancaires, salaire estimé depuis Kelio, objectif financier
  scripts/
    build.mjs       construit le hub et chaque outil dans dist/
    atomic.ts       écriture sûre des fichiers côté Node (temporaire, puis renommage)
    dev-browser.mjs lance Fabric sans Tauri (npm start) ou sert de banc d'essai (commandes natives par Node)
```

## Flèches

Dans le lanceur comme dans les outils, **Ctrl+flèches** passe d'une zone à l'autre (barre, panneaux, plan de travail) et les
**flèches** vont d'une commande à sa voisine. Entrée active, Échap revient au travail. Ce que les flèches font déjà passe avant :
listes, objets choisis, cases des tableaux. Au bout d'une liste ou au bord du tableau MIPS, elles continuent vers les boutons ; tout en haut, « fabric » ramène au lanceur.
Dans SPEC, **Ctrl+↑** depuis la page termine d'abord ce qui est en cours (saisie, sélection), puis pose le curseur dans la barre.

## Tâches

**Ctrl+Espace**, dans le lanceur comme dans les outils, ouvre la liste de tâches (dans le lanceur, aussi par la ligne
« tâches » ou le bas de la fenêtre) : Entrée ajoute, ↑↓ va des tâches au champ puis à la barre du haut, Entrée coche,
F2 modifie, Suppr retire (Ctrl+Z reprend). Échap ou « ← », en haut, ramène au document ou au dossier d'où l'on vient. Elle est gardée dans `data/.taches.json`.

Une échéance s'écrit dans la tâche : « pour vendredi », « avant le 12/01 », « @demain ». Les tâches datées passent devant, et
la ligne « tâches » du lanceur résume la journée : retards, échéances du jour, prochain bloc de la semaine.

Un premier mot en majuscules est le tag de la tâche (« ARCHI | Exam et TD ») : même couleur que les blocs du planning qui commencent par ce
mot, dont les heures sont comptées ensemble. Un bloc nommé « ARCHI » place toutes les tâches de ce tag.

L'onglet **Semaine** planifie semaine par semaine (← →). Chaque semaine commence vide : « partir de la semaine type » la
remplit avec le modèle, « copier sur la suivante » la reporte, « vider » ôte ses blocs, Ctrl+Z annule. Tout est dans `data/.semaine.json`.

Une tâche se glisse sur la grille ; une fois posée, elle passe dans « déjà placées » avec son horaire. Au clavier : ↑↓ choisit
un bloc, Maj + flèches le déplace, Alt + ↑↓ change sa fin, F2 le renomme, Suppr l'ôte.

L'onglet **Maintenant** montre le bloc en cours, le dossier et les tâches de sa matière, la suite de la journée et les examens.

L'emploi du temps du master (cal.ufr-info-p6.jussieu.fr) est relu avec `npm start`, toutes les trois heures au plus, et gardé dans
`data/.cours.json`. « mes cours » choisit les parcours, les matières et les groupes suivis ; ces blocs se lisent, ils ne se déplacent pas.

## Cours

Un PDF s'ouvre sur un mur : toutes ses pages d'un coup, à côté de la liste des PDF de l'UE (le dossier visé par le pointer).

- **Taper** cherche dans tous les PDF de l'UE : le mur ne garde que les pages trouvées, mots surlignés. Un clic dans la liste limite
  la recherche à un document ; Échap l'efface et montre le document entier, à la page choisie.
- **Entrée** agrandit une page, ← → passe à la suivante (la page trouvée suivante pendant une recherche), Échap revient au mur,
  Ctrl+molette change la taille.
- **Ctrl+Entrée** copie la page dans les notes SPEC de la matière et y va ; **Maj+glisser** fait de même avec un morceau,
  **Ctrl+Maj+Entrée** copie sans quitter le mur. C'est une simple image, sous ce que porte la page où l'on en était ; dans un texte
  de cours, qui coule de page en page, elle s'ancre au curseur.
- **Ctrl+J** passe du mur aux notes et des notes au mur, chacun comme on l'a laissé (page, recherche, curseur). Si les notes sont
  ouvertes dans une autre fenêtre, le mur reste en place et les pages y arrivent.
- Le lanceur et Ctrl+K trouvent aussi ces pages, et les ouvrent.

Le texte des PDF est lu en fond par le lanceur et gardé dans `data/.pdf.json`. Un PDF numérisé ou manuscrit n'a pas de texte : il
se feuillette, mais la recherche ne le voit pas (« scan » dans la liste).

## Tracfin

Avec `npm start` seulement (la banque passe par le serveur local).

- **Banque** : crée une application sur [enablebanking.com](https://enablebanking.com), relie-y tes comptes (mode
  « restricted production »), puis choisis dans l'outil le fichier `.pem` téléchargé. Lecture seule. La clé reste où
  elle est ; les réglages sont dans `%APPDATA%\com.fabric.launcher\tracfin-bank.json`.
- **Clavier** : taper cherche dans toutes les opérations ; ↑↓ choisit une ligne, dont le détail est à droite ; ←→ change de
  mois ; Alt+1 à 4 change de vue.
- **Mois** : « tout » montre la dépense cumulée jour par jour. Le trait rouge est la moyenne des mois précédents, l'ambre ce
  qui la dépasse ; sur une catégorie, un dépassement net (plus de 25 % et de 20 €). « Fin du mois » : le solde, moins les
  prélèvements et virements vers un livret attendus, plus la paie estimée, sauf si ses heures sont incomplètes.
- **Catégories** : changer celle d'une opération vaut pour toutes celles du même commerçant, passées et à venir. Les
  règles automatiques sont dans `src/core/budget.ts`.
- **Salaire** : « + bilan kelio ou fiche de paie » reconnaît seul le PDF. Les heures d'un mois civil sont payées avec la
  fiche du mois suivant. Le montant reste une estimation : primes exceptionnelles, retards et jours fériés ne sont pas comptés.
- Les données sont dans `data/tracfin/`, hors du dépôt.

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
coque native et utilise les API du navigateur (`sdk/platform/web/`). Rien n'est envoyé sur le réseau, sauf quand tu
cliques « Actualiser » dans Elastic Search (lecture des API publiques d'annonces). Dans la version web, seuls les
sites qui autorisent CORS répondent (SmartRecruiters, Lever, Ashby, Recruitee) : les autres (Workday, Eightfold,
Talentsoft, Phenom…) passent par la commande `http_fetch` de Fabric, absente du navigateur seul.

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
npm test               # tests du SDK et de chaque outil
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

`tools/cmos-cells` conduit une cellule du schéma au layout :

1. **Schéma** en transistors (NMOS, PMOS, VDD, GND, entrées, sorties, noms de nœuds, fils), ou un modèle INV, NAND,
   NOR, TGATE ; contrôle électrique (ERC) ; netlist SPICE tirée du schéma.
   L'onglet **Logique** simule la cellule au niveau des interrupteurs : expression, table de vérité, et niveaux colorés
   sur le schéma, où un clic sur une entrée change sa valeur. Z, conflits, niveaux dégradés et mémoire d'une bascule sont
   signalés ; W, L et délais ne comptent pas (`core/logic.ts`).
2. **Placement** : les transistors sont posés (diffusions partagées quand c'est possible), avec les rails et les plots.
3. **Routage à la main** (fils, contacts, vias, métal 1 et 2), guidé par les liaisons manquantes — ou **Auto layout**,
   qui place et route tout seul (`core/autoroute.ts` ; au-delà d'une vingtaine de transistors, il peut laisser des
   liaisons à terminer).
4. **Vérification** : DRC (largeur, espacement) et LVS (le layout correspond-il au schéma ?).

- `src/core` : schéma, placement, extraction, LVS, DRC, modèles, netlist, rapport — TypeScript pur, testé ;
- `src/app` : éditeurs de schéma et de layout ;
- `tools/render.ts` : rendu des modèles en SVG + netlists hors de l'application.

Règles : `rules/demo.rules.json` (ou un autre fichier chargé dans l'outil). Exports : netlist `.cir` / `.spice`,
schéma SVG, layout JSON `layout-lambda` et SVG, rapport. Limite : les prises de substrat ne sont ni dessinées ni
vérifiées.

Un fichier `*.cell.json` contient les paramètres, les règles utilisées et le layout (retouché ou non).

## Atelier MIPS32 dans Fabric

`tools/mips` reprend en TypeScript l'assembleur, le simulateur et l'éditeur en tableau d'un outil Python/Tkinter :

- **Saisie** en colonnes Label / Opcode / Paramètres / Commentaires (`;` ouvre un commentaire), avec référence des
  instructions, aperçu du fichier et annulation.
- **Exemples** à la création : somme, factorielle récursive, longueur d'une chaîne, tri, aléas du pipeline.
- **Exécution** continue ou pas à pas (F7), retour en arrière (Maj+F7, dans les 20 000 premières instructions), points d'arrêt, delay slot au choix ; registres r0..r31, mémoire, code
  machine, console avec saisies ; export `.hex` du code et des données (`$readmemh`).
- **Pipeline** à 5 étages (IFC, DEC, EXE, MEM, WBK) ou 7 (IFC1, IFC2, DEC, EXE, MEM1, MEM2, WBK) : chronogramme des
  instructions exécutées, suspensions, bypass, annulations, nombre de cycles avec et sans bypass et d'un pipeline à
  l'autre. « Branchements non pris » ou « pris » dessine le code tel qu'il est écrit, sans l'exécuter, comme le bloc
  « Pipeline assembleur » de SPEC. Les cycles se comptent de l'IFC de la première instruction à celui de la suivante
  (la cible, pour une boucle) ; en superscalaire, le buffer d'instructions est montré à chaque cycle. Hypothèses du modèle (branchements décidés dans DEC, un seul delay slot, mémoire et multiplication sans
  attente) : en tête de `src/core/pipeline.ts`.

Différences avec l'outil d'origine : un `;` entre guillemets reste dans la chaîne, et un label seul sur sa ligne suit
l'alignement du `.word` ou `.half` qui vient après.

- `src/core` : assembleur, désassembleur, simulateur, pipeline, lecture des fichiers — TypeScript pur, testé ;
- `src/app` : interface.

## Extensions VS Code

`extensions/spec` (hôte VS Code ; le code de l'éditeur reste dans `tools/spec/src`), `extensions/venturi` et
`extensions/file-marks`.

```powershell
npm run ext
```

Les paquets sortent dans `extensions/<id>/releases/` ; dans VS Code, « Installer à partir d'un VSIX… » les installe. Dans le
lanceur (`npm start`), Ctrl+Entrée ouvre un fichier dans VS Code ; la coque Tauri ne fournit pas encore cette commande.
L'empaquetage utilise `vsce` (celui de `../SPEC/node_modules`, ou `VSCE=<chemin>`).

Venturi : Ctrl+Alt+D dans un fichier `.v` ouvre un tableau pour déclarer d'un coup les input, output, wire et reg.

File Marks : clic droit dans l'Explorateur ▸ Marquer (ne pas toucher, à modifier, à vérifier), un badge sans
déplacer les fichiers. La même extension aligne les déclarations C++ en colonnes (clic droit dans le fichier ▸ Aligner),
et sa vue « Classe » liste les attributs et méthodes de la classe de l'onglet actif.
