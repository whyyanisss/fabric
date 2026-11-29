# SPEC — Technical Visual Documentation Editor

Éditeur graphique de documentation technique pour VS Code : pages A4/A3, blocs fonctionnels, machines à états,
connexions, tableaux techniques, export PDF/SVG/PNG. Thème clair, pensé pour l'impression.

> État : **0.20** (V2 : chronogrammes, images, code réorganisé et allégé, machines à états outillées). Conception : `docs/01-conception.md` · comptes rendus des jalons : `docs/02` à `docs/15` · machines à états : `docs/16` · organisation du code : `docs/ARCHITECTURE.md`.

## Utilisation

- **SPEC: Nouveau document** (palette de commandes ou clic droit sur un dossier) crée `<nom>.spec.json` et l'ouvre ; **SPEC: Nouveau document depuis un modèle** : fiche de module, rapport d'architecture, spécification de machine à états.
- Tout fichier `*.spec.json` s'ouvre dans l'éditeur SPEC ; **SPEC: Voir le JSON du document** l'ouvre en texte.
- Ctrl+molette : zoom · Ctrl+0 : taille réelle · Ctrl+1 : ajuster · Espace+glisser : déplacer la vue.
- **T** : outil Texte (clic ou glisser sur la page) · clic : sélectionner · glisser : déplacer · double-clic : éditer.
- **B** ou **Blocs ▾** : catalogue avec recherche — blocs de base façon Venturi (+, ×, &, ==, <<, [:], registre, entrée, sortie, constante, mux) et blocs détaillés (processeur, RAM, FIFO…) · noms des ports au survol.
- **Composants** : bibliothèques intégrée, personnelle et d'espace de travail (`.spec/library/`) dans le catalogue **B** · paramètres dans le panneau · clic droit ▸ « Créer un composant… » (les textes deviennent des paramètres) · copie embarquée dans le document, mise à jour des versions.
- **§** : légendes numérotées (figure, tableau, équation) et renvois `{{ref:…}}`, sommaire et listes des figures / tableaux, champs `{{page}}` `{{pages}}` `{{title}}` `{{date}}` `{{section}}`, pages modèles (en-tête, pied numéroté) via le menu d'une page.
- **K** ou **{ }** : bloc de code coloré (Verilog, VHDL, C, C++, Python, Tcl, asm) · **M** ou **∑** : formule TeX (MathJax) · **Exporter ▾** : PDF (signets), SVG (texte ou tracés), PNG (96–600 dpi), JSON — document, page ou sélection.
- **G** ou **▦** : tableau (taille à la souris ou modèle : E/S, registres, brochage, timings, révisions) · double-clic : éditer la cellule · Tab : suivante · bordures de colonnes à glisser · fusion, lignes, colonnes au menu contextuel.
- **S** : état de machine à états (Maj : final ; initial et final en double cercle) · glisser depuis le bord d'un état : transition (relâcher sur lui-même : boucle) · condition / action, courbure dans le panneau · sorties actives une par ligne, écrites hors de la bulle (côté automatique ou choisi) · section **Machine** : vérification, tableau des transitions, tableau des sorties, squelette Verilog.
- **Fils** : glisser depuis un port, ou outil **C** (port, bord ou point libre) · tracé orthogonal automatique · segments déplaçables · étiquette, pointes, bus.
- **Formes ▾** ou **R** rectangle, **O** ellipse, **L** trait, **A** flèche, **N** note : clic ou glisser · double-clic sur une forme : son étiquette · poignée ronde : rotation (Maj : 15°).
- Ctrl+C/X/V/D, Ctrl+G, Ctrl+L, Ctrl+]/[, flèches, Suppr ; panneau Propriétés à droite.
- Enregistrer, Annuler/Rétablir et l’état « modifié » sont ceux de VS Code.

## Format

JSON versionné (`"format": "spec", "version": 1`), longueurs en millimètres, identifiants stables.
Un fichier illisible, non conforme ou d'une version plus récente ouvre l'éditeur **verrouillé** : rien n'est écrit.

## Développement

```
npm install
npm run check      # types + tests + build
npm run bench      # seuils de performance
npm run harness    # la webview dans un navigateur, sans VS Code (http://localhost:5178/harness.html)
npm run samples    # planches de démonstration dans out/
npm run package    # releases/spec-<version>.vsix
npm run refs       # régénère les sorties de référence (test/references/) après un changement de rendu voulu
```

Le cœur (`src/core`) est du TypeScript pur, testé directement par `node --test` (Node ≥ 22.18).
Organisation du code, règles de dépendance et choix de performance : `docs/ARCHITECTURE.md` (dans le dépôt).
