# SPEC

Éditeur graphique de documentation technique pour VS Code : pages A4/A3, blocs fonctionnels, machines à états,
connexions, tableaux techniques, export PDF/SVG/PNG. Thème clair, pensé pour l'impression.

> État : **1.0** (interface corrigée après audit : thème de VS Code, système de design, une règle par surface, aide intégrée — `docs/20`) (V2 : chronogrammes, images, code réorganisé et allégé, machines à états outillées, champs de bits). Conception : `docs/01-conception.md` · comptes rendus des jalons : `docs/02` à `docs/15` · machines à états : `docs/16` · champs de bits : `docs/17` · styles par défaut, tableau des signaux, fils droits : `docs/18` · barre d'outils, édition sur le dessin, textes sans chevauchement : `docs/19` · organisation du code : `docs/ARCHITECTURE.md`.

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
- **S** : état de machine à états (Maj : final ; initial et final en double cercle) · glisser depuis le bord d'un état : transition (relâcher sur lui-même : boucle) · condition (barre en travers de la flèche) / action, courbure dans le panneau · sorties actives une par ligne, écrites hors de la bulle (côté automatique ou choisi) · section **Machine** : vérification, tableau des transitions, tableau des sorties, squelette Verilog.
- **F** (Insérer ▸ Champs de bits) : barre de bits stylisée (cases colorées, indices dessous, accroches en haut et en bas de chaque case) ou registre · glisser : déplacer · double-clic : renommer sur place, Tab : case suivante · Alt+clic : couper · double-clic sur une frontière : fusionner · découpage d'un bus, d'un registre ou d'un format d'instruction · glisser sur des bits puis Entrée + nom : nouveau champ · clic : choisir un champ (nom, valeur, couleur) · frontières à glisser · Suppr : réservé · poignées : taille libre (largeur d'un bit, échelle) · texte des champs en option
- **★ Définir comme style par défaut** (Actions) : les objets du même genre créés ensuite prennent cet aspect, dans tous les documents · **▦ Tableau des signaux** (section Bloc du panneau, ou clic droit sur un bloc) : tableau Signal · Description posé sous le bloc.
- **[:]** (catalogue **B**) : sélecteur de bits compact façon Venturi · sorties à plages `[h:l]` colorées · parts égales, octets, bit par bit, compléter le reste, barre des bits dans le panneau · bits non couverts hachurés · rangées de 8 à 64 bits · modèles MIPS, RISC-V, adresse de cache, registre.
- **Barre d'outils** au-dessus de la sélection (actions de l'objet) · double-clic sur un port ou un bloc : renommer sur place · « + » sur un côté : ajouter un port · Ctrl+Alt+C / Ctrl+Alt+V : pinceau de style · Ctrl+V : coller sous la souris · textes des fils décalés automatiquement s'ils chevauchent quelque chose · champs ({{page}}, {{author}}, champs personnalisés du panneau Document) : clic droit ▸ Insérer un champ.
- **Fils droits** : clic droit sur un bloc ▸ Redresser les fils (déplacer les ports ou le bloc), sur un fil ▸ Redresser ce fil · Alt+glisser un port : le déplacer le long de son côté.
- **Fils** : glisser depuis un port, ou outil **C** (port, bord ou point libre) · tracé orthogonal automatique · segments déplaçables · étiquette, pointes, bus.
- **Formes ▾** ou **R** rectangle, **O** ellipse, **L** trait, **A** flèche, **N** note : clic ou glisser · double-clic sur une forme : son étiquette · poignée ronde : rotation (Maj : 15°).
- Ctrl+C/X/V/D, Ctrl+G, Ctrl+L, Ctrl+]/[, flèches, Suppr ; panneau Propriétés à droite.
- Enregistrer et l’état « modifié » sont ceux de VS Code ; Ctrl+Z / Ctrl+Y annulent pas à pas dans l'historique de SPEC (0.21.1 : VS Code n'annule plus en même temps sa propre écriture du fichier).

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

## Pipeline assembleur

Insérer ▸ Pipeline assembleur : un code MIPS32 et son schéma d'exécution. C'est un outil de dessin : rien n'est assemblé, exécuté ni vérifié (étiquettes, adresses), chaque ligne est placée une fois, telle qu'écrite. Règles de timing de l'Atelier MIPS32 : branchements et sauts par registre ont besoin de leurs registres dans DEC (ils attendent avant DEC) ; calculs, chargements et rangements dans EXE ; avec bypass, un résultat est prêt après EXE et une donnée chargée après MEM. 5 ou 7 étages, avec ou sans bypass, et en plus le superscalaire à 2 voies. Le code se tape dans le tableau de l'Atelier (sélection, glisser des lignes, Alt+↑↓, clic droit), le schéma se dessine à côté, « Générer » (F5) le pose sur la page et un double-clic rouvre la fenêtre.
