# 21 — SPEC, outil de saisie de cours : manques et plan

## Constat

SPEC est un éditeur de **mise en page libre** (objets posés en mm sur des pages A4/A3). Il est excellent pour
dessiner un schéma, une fiche de module ou une machine à états ; il n'est pas fait pour **écrire au kilomètre**, ce
qu'on fait en cours. Les briques utiles existent déjà : texte riche (titres 1–3, listes, code), formules TeX,
blocs de code colorés, tableaux, images, sommaire, légendes et renvois, export PDF, schémas (blocs, FSM, chronogrammes,
pipeline MIPS). Ce qui manque, c'est le **flux de saisie** autour.

## Manques constatés (dans le code)

| # | Manque | Constat | Gravité |
|---|--------|---------|---------|
| 1 | **Pas de flux de texte** | Un texte est un objet à position fixe (`props.content`, `h` auto). Quand la page est pleine, il ne continue pas sur la suivante (seuls les tableaux ont `Page.continues`). Il faut créer une boîte par page. | Bloquant |
| 2 | **Saisie lente** | Aucun raccourci Markdown (`# `, `- `, `1. `, `**gras**`) : `textEditor.ts` n'a que `keymap`, pas d'`inputRules`. Aucune commande `/`. Il faut créer chaque objet avec T/K/M/G puis le placer. | Bloquant |
| 3 | **Mise en forme trop pauvre** | Marques : `strong`, `em`, `code`, `color` seulement. Pas de souligné, barré, surlignage, lien, exposant/indice (x², V₍DD₎, H₂O), citation, case à cocher, filet. Titres limités à 3 niveaux. | Fort |
| 4 | **Formules hors du texte** | `M` crée un objet formule séparé ; pas de `$…$` au milieu d'une phrase. | Fort |
| 5 | **Pas de structure de cours** | Seuls modèles : fiche de module, rapport d'architecture, FSM. Rien pour un cours (chapitre, définition, théorème, exemple, remarque, à retenir, exercice/correction). | Fort |
| 6 | **Navigation et recherche** | Le sommaire est un objet à poser ; pas de plan latéral cliquable, pas de recherche dans le document ni entre documents. | Fort |
| 7 | **Entrées/sorties** | Export PDF/SVG/PNG/JSON uniquement. Pas d'import ni d'export Markdown ; pas de collage d'une capture d'écran en image. | Moyen |
| 8 | **Organisation des cours** | Le lanceur ouvre des documents, mais ne connaît pas matière / séance / date ; pas de « cahier » regroupant les séances d'une matière. | Moyen |
| 9 | **Révision** | Rien pour relire : pas de repli des sections, pas de « à retenir » extractible, pas de fiche synthèse. | Faible (après le reste) |

## Principe retenu

Ne pas défaire SPEC : ajouter un **mode « Cours »** (un type de page à flux continu) à côté du mode dessin. Dans ce
mode on tape comme dans un traitement de texte ; on insère un schéma, un tableau ou une formule **dans** le flux.
Un schéma lourd reste un document SPEC normal, inséré par référence ou en image vectorielle.

## Plan par étapes

Chaque étape est livrable seule et testable par `npm run check` + le banc navigateur (`npm run harness`).

### Étape 1 — Saisie rapide dans les textes existants (petit, gros gain) — FAIT en partie
Fait : souligné, barré, surlignage, exposant, indice ; raccourcis `#`, `-`, `1.`, ```, `**`, `*`, `` ` ``, `~~`, `==`. Reste : liens, citation, cases à cocher, filet, titre niveau 4.
- `inputRules` ProseMirror : `# `/`## `/`### `, `- `, `1. `, ` ``` `, `**x**`, `*x*`, `` `x` ``, `> `, `---`.
- Marques en plus : souligné, barré, surlignage, exposant, indice, lien. Mise à jour de `richtext.ts` (types +
  validation), `styles.ts` (CSS éditeur), `layout.ts` (le moteur doit rendre la même chose que l'éditeur), `svg.ts` / `pdf.ts`.
- Titres jusqu'au niveau 4 ; citation ; liste de cases à cocher.
- Test de référence par nouvelle marque (`npm run refs`).

### Étape 2 — Formules en ligne — FAIT
Fait : nœud `math` en ligne (tracé enregistré dans le texte), saisie `$…$`, mise en page, export. Reste : édition du TeX d'une formule déjà composée autrement que par Retour arrière, formules en ligne dans les légendes et sommaires.
- Marque/nœud en ligne `math` (`$…$`) : composition MathJax déjà présente (`core/math`, `services/mathLoader`),
  à mesurer pour la coupure des lignes (`core/text/layout.ts`). Risque principal : la hauteur de ligne.

### Étape 3 — Flux de texte sur plusieurs pages (le cœur du sujet) — FAIT (v1)
Fait : option `props.flow` sur un texte, coupures calculées au recalcul (`flowText`), pages de suite (`continues`), titres jamais orphelins, titres du sommaire sur la bonne page, export PDF. Pages de suite cliquables et éditables (`flowPartAt`). Tableaux ancrés dans le flux (repère `embed`, objet ordinaire posé par le recalcul). Tout objet s'ancre (Ancrer / Détacher, clic droit). Reste : aperçu en direct pendant la frappe, tableaux/images/formules dans le flux, un flux par document imposé.
- Nouvel objet **« zone de flux »** par page (`flow`) : le contenu est un seul document riche, découpé en
  fragments par `layout.ts` selon la hauteur utile de chaque page ; page ajoutée automatiquement quand elle est pleine.
- Réutiliser le mécanisme `Page.continues` des tableaux comme modèle.
- Objets insérables dans le flux : tableau, code, formule, image (nœuds de bloc ; hauteur connue du moteur).
- Règles de coupure : pas de titre orphelin en bas de page, pas de ligne seule.
- Décision à valider (voir questions) : un flux **par document**, ou plusieurs.

### Étape 4 — Commande `/` et insertion dans le flux
- Menu `/` : titre, liste, tableau, code, formule, image, schéma, définition, exemple… Même catalogue que **B**.
- Collage d'image depuis le presse-papiers (capture d'écran) → `assets/`.

### Étape 5 — Modèles et blocs de cours
- Blocs encadrés stylés : **Définition, Théorème, Propriété, Exemple, Remarque, À retenir, Exercice** (cadre coloré
  à gauche, numérotation automatique via les légendes existantes, renvois `{{ref:…}}` utilisables).
- Modèles de documents : « Cours (séance) », « TD / exercices », « Fiche de révision ». Ajout dans `docTemplates.ts`.
- En-tête/pied : matière, séance, date, page (pages modèles existantes).

### Étape 6 — Navigation et recherche
- Panneau **Plan** à gauche (titres du flux, clic = aller, glisser = réordonner une section) ; `tocHeadings` existe déjà.
- Recherche dans le document (Ctrl+F) avec surlignage ; recherche entre documents depuis le lanceur
  (texte brut via `plainText`).
- Repli/dépli des sections.

### Étape 7 — Import / export
- Export Markdown (+ formules `$…$`) ; import Markdown/texte collé en blocs riches.
- Export PDF avec signets par titre (déjà là) ; vérifier le rendu des nouveaux nœuds.

### Étape 8 — Lanceur : matières et séances
- Dans `hub/` : dossier par matière, création « nouvelle séance » (nom daté, modèle de cours), récents.
- Option : un « cahier » = dossier de séances exporté en un seul PDF avec sommaire global.

### Étape 9 — Révision (optionnel)
- Génération d'une fiche à partir des blocs « À retenir » / définitions ; liste des formules du cours.

## Ordre conseillé

1 → 2 → 3 → 4 en priorité : sans le flux (3) et la saisie rapide (1, 4), SPEC reste un outil de mise en page.
Les étapes 5 à 8 viennent après et sont indépendantes les unes des autres.

## Risques

- **Fidélité écran / PDF** : tout nouveau texte doit être mesuré par `core/text/layout.ts`, sinon l'éditeur et
  l'export divergent (principe central de `ARCHITECTURE.md`). Chaque étape ajoute ses tests de référence.
- **Étape 3** touche le modèle (`Page`, nouvel objet) : prévoir une **migration** de format (`version` 2) sans casser
  les `*.spec.json` existants ; le garde-fou « fichier abîmé » de SPEC 1.0.3 doit continuer à protéger.
- Le fichier `textEditor.ts` fait 340 lignes, mais les tests limitent à 900 lignes par fichier : découper en modules.
- Smart App Control bloque les builds natifs : tester via le banc navigateur, pas via Tauri.

## Questions ouvertes

1. Un seul flux par document (comme un cours Word), ou plusieurs zones de flux sur la même page (colonnes, marge de notes) ?
2. Les schémas dans un cours : image vectorielle collée, ou référence vivante vers un autre `.spec.json` ?
3. Priorité aux formules en ligne (étape 2) avant le flux (étape 3), ou l'inverse ?

## État d'avancement (fin de l'itération « tout le reste »)

FAIT (cœur et tests, non vérifié visuellement) : blocs de cours (§5), menu `/`, modèles Cours / TD / Fiche (§4), Markdown copier/coller (§7), Ctrl+F dans le document (§6), fiche de révision (§9), commandes `cours` / `td` du lanceur (§8, version légère : pas de dossier par matière, la matière est le premier mot du nom).
RESTE : liens, cases à cocher, filet, titre 4, collage d'images dans le texte, repli de sections, recherche entre documents, cahier PDF.

## Suite (itération finale)

FAIT : titre 4, filet, liens, cases à cocher (§1) ; collage d'images dans le texte (§4) ; repli de sections depuis le Plan (§6) ; dossier par matière et `chercher` dans le lanceur (§8) ; cahier PDF d'un dossier (§8).
RESTE (assumé) : lien cliquable dans le PDF, marqueur visible d'une section repliée, glisser-déposer d'image dans un texte, `cours` / `chercher` non essayés dans Fabric de bureau (les commandes sont testées sous Node, pas dans la fenêtre Tauri).
