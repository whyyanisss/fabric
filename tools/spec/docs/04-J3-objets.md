# J3 — Moteur d'objets : compte rendu

**Critère du jalon :** 2 000 objets à 60 images/s pendant un glisser. **Atteint.**

## Ce que fait J3

| Fonction | Comment |
|---|---|
| Sélection | Clic, Maj+clic (ajouter ou retirer), lasso sur la page, Ctrl+A (page), Tab / Maj+Tab (objet suivant), Échap. Cliquer sur un membre d'un groupe sélectionne tout le groupe. |
| Déplacer | Glisser, avec un seuil de 3 px : un clic ne déplace jamais rien. Maj contraint l'axe ; Alt désactive le magnétisme. Glisser sur une autre page y rattache les objets. |
| Copier en glissant | Alt+glisser : la copie est créée au relâcher, en une seule étape d'annulation ; l'original reste en place, même verrouillé. |
| Magnétisme | Guides prioritaires (bords et centres des autres objets, marges, centre et bords de la page), affichés pendant le geste ; à défaut, grille. Activé ou désactivé dans « Grille ▾ ». |
| Redimensionner | Poignées. Une zone de texte se règle en largeur, sa hauteur suit le contenu, et le texte est remis en page en direct. Les autres types auront 8 poignées, avec Maj pour garder les proportions et Alt pour partir du centre. |
| Clavier | Flèches : un pas de grille (1 mm par défaut) ; Maj×10 ; Alt 0,1 mm. Les répétitions forment une seule étape. Suppr, Entrée (éditer), Ctrl+D (dupliquer). |
| Presse-papiers | Ctrl+C / X / V, par le presse-papiers du système : on peut copier d'un document à l'autre, et coller du texte brut crée une zone de texte. Chaque collage sur la page d'origine est décalé de 5 mm. Un presse-papiers interne sert de repli. |
| Groupes | Ctrl+G / Ctrl+Maj+G. Grouper des objets déjà groupés fusionne les groupes. |
| Verrou | Ctrl+L. Un objet verrouillé reste sélectionnable mais ne peut être ni déplacé ni redimensionné ; une icône 🔒 le signale. |
| Ordre d'empilement | Ctrl+] / Ctrl+[ pour un cran, avec Maj pour aller au premier plan ou à l'arrière-plan. |
| Aligner, répartir | Panneau Propriétés : 6 alignements ; répartition horizontale ou verticale à partir de 3 objets. |
| Outil Texte | T, puis un clic (zone jusqu'à la marge) ou un glisser (largeur choisie). Une zone laissée vide est supprimée. |
| Panneau Propriétés | X, Y, L, H en mm (application à la validation), verrou, ordre, actions. Il dépend du type et du nombre d'objets sélectionnés. |
| Menus contextuels | Sur un objet : couper, copier, coller, dupliquer, grouper, verrou, ordre, supprimer. Sur la page : coller, tout sélectionner, mise en page. |
| Historique | Par différences : chaque étape ne contient que les objets, pages et sections modifiés (avant / après). |

## Architecture

- **Opérations pures** : `core/model/objectOps.ts` et `core/geometry/geometry.ts`. Le document reste valide après chaque
  appel ; les guides sont interrogés par recherche dichotomique, avec un coût indépendant du nombre d'objets.
- **Historique** (`core/model/history.ts`). Les fonctions de modification mutent librement le document ; le `Tracker`
  compare ensuite l'état courant à sa base, objet par objet, et produit une étape immuable. Il remplace les
  instantanés de J2 : moins de 10 Ko pour déplacer 10 objets parmi 2 000, contre un instantané complet auparavant.
- **Sérialisation canonique** : objets dans l'ordre des pages puis de l'empilement, groupes et ressources triés.
  Annuler redonne exactement le texte d'origine, et les diffs git restent stables.
- **Rendu retenu par objet** (`webview/workspace.ts`, `webview/objectCache.ts`). Chaque objet est un `<g>` qui porte sa
  position dans un `transform` ; son contenu est mis en cache selon sa clé de rendu (type, largeur, propriétés,
  style), indépendante de la position. Déplacer un objet ne relance ni la mise en page de son texte ni son SVG.
- **Glisser** : les objets saisis passent dans un calque dont seule la translation change à chaque image, une seule
  écriture d'attribut quel que soit leur nombre. Le dessin de la sélection est construit une fois, puis translaté.
- **Calque d'interface** (`svg.overlay`) superposé à chaque page : sélection, poignées, guides, lasso. Il n'est
  jamais exporté.
- **Normalisation au chargement** : la hauteur des zones de texte est recalculée depuis la mise en page, sans étape
  d'annulation ni écriture ; la correction part avec la prochaine modification. Cela lève la limite notée en J2.

## Mesures (Chromium ; page A3 portant 2 000 zones de texte)

| Mesure | 1 objet parmi 2 000 | 2 000 objets ensemble |
|---|---|---|
| Traitement d'un mouvement de pointeur (médiane / p95 / max) | 5,3 / 7,6 / 8,6 ms | 3,8 / 5,8 / 7,3 ms |
| Début du geste (guides, calque de glisser) | 15 ms | 66 ms |
| Relâcher (document, rendu, vignettes, panneaux) | 36 ms | 85 ms |
| Écriture du fichier (différée de 200 ms) | 58 ms | 82 ms |
| Ouverture du document de 2 000 objets | 241 ms | |

Le budget d'une image à 60 images/s est de 16,7 ms : chaque mouvement tient largement dedans, même avec les
2 000 objets déplacés ensemble.

La fidélité du texte (J1) est intacte : 0 écart sur 1 244 lignes, dont 320 dans l'éditeur réel ; ligne de base à
0,01 mm.

## Défauts trouvés et corrigés pendant les tests

1. **Annuler changeait l'ordre des objets dans le fichier.** Un objet supprimé puis restauré revenait en fin de table,
   d'où la sérialisation canonique.
2. **Hauteurs de texte périmées** (fichier écrit ailleurs) : la boîte de sélection et les poignées étaient décalées.
   Elles sont désormais normalisées au chargement.
3. **Alt+glisser comptait deux étapes d'annulation** (dupliquer, puis déplacer). La copie est maintenant créée au
   relâcher, en une seule étape.
4. **Panneau Propriétés placé dans la colonne centrale**, à cause du placement automatique de la grille CSS ; les
   colonnes sont désormais explicites.
5. **Vignettes noires** (rectangle de clic non transparent hors des pages) ; le correctif s'applique maintenant
   partout.
6. **Coût de l'interface pendant un glisser de 2 000 objets** (jusqu'à 42 ms par mouvement) et au relâcher (jusqu'à
   270 ms). Correctifs : dessin de la sélection construit une fois puis translaté, clés de rendu mémorisées par
   objet, signature légère du panneau Propriétés.

## Limites connues

- **Rotation** : le modèle la prévoit (`rot`), mais la poignée et le rendu arriveront avec les formes (J4), là où
  elle a un sens.
- **Redimensionnement d'une sélection multiple** : pas encore (seul le déplacement est possible) ; à définir avec les
  formes.
- **Guides d'espacement égal** (« même distance que les voisins ») : prévus dans la conception, pas encore faits.
- **Écriture du fichier** : 60 à 80 ms pour 2 000 objets, en une fois après chaque action. Pistes : diff incrémental
  (objets marqués comme modifiés) et sérialisation en tâche de fond.
- **Alt+glisser non testable par l'automate de navigateur**, qui n'envoie pas la touche Alt pendant un glisser. Le
  geste a été vérifié par les fonctions de geste elles-mêmes.
