# Ergonomie : manipulation directe et dessin propre (0.26)

## Barre d'outils au-dessus de la sélection

Une petite barre sombre apparaît au-dessus de ce qui est sélectionné, avec les seules actions utiles pour cet objet :

| Sélection | Actions |
|---|---|
| Bloc | ✎ renommer · ▦ tableau des signaux · ⇹ redresser les fils |
| Barre de bits (case choisie) | ✎ renommer · ✂ couper · ⇥ fusionner · ▨ réserver |
| Fil | ✎ étiquette · ⇹ redresser · ⇄ inverser |
| Tableau | ✎ cellule · +≡ ligne · +⫴ colonne |
| Plusieurs objets | aligner (6 façons) · répartir · → relier (2 objets) · grouper |
| Toujours | 🖌 copier le style · 🖍 coller le style · ⧉ dupliquer · ✕ supprimer |

Elle se cache pendant un geste ou une saisie.

## Éditer sur le dessin

- **Double-clic sur un port** (ou son nom) : le renommer sur place ; **Tab** / **Maj+Tab** : port suivant / précédent.
- **Double-clic sur un bloc** : renommer son titre (ou son nom d'instance) sur place.
- **« + »** au bout de chaque côté d'un bloc sélectionné : un port de plus (entrée à gauche, en haut et en bas ; sortie
  à droite), nommé aussitôt.
- **Alt+glisser un port** : le faire coulisser le long de son côté, ou l'emmener sur un autre côté.

## Fils droits automatiques

Quand on lâche un bloc déplacé à la souris, ses ports reliés se mettent en face des fils qui leur font face (si le port
reste sur son côté et à 2 mm au moins de ses voisins) : un fil qui pouvait être droit le devient. Ctrl+Z annule.

## Textes sans chevauchement

Après chaque modification, la largeur de bus et l'étiquette (ou la condition d'une transition) de chaque fil sont
décalées de 1,5 à 6 mm si elles chevauchent un nom de port, le texte d'un autre fil, un objet ou un autre fil. Le
décalage est enregistré dans le fil (`nudge`) : écran et exports identiques.

## Pinceau de style

**Ctrl+Alt+C** sur un objet copie son aspect ; **Ctrl+Alt+V** l'applique aux objets sélectionnés (aussi dans la barre
et au clic droit ▸ Style). Le style passe toujours ; les réglages de présentation seulement entre objets du même genre.

## Coller à l'endroit de la souris

**Ctrl+V** centre la copie sous le pointeur (s'il est sur une page) ; clic droit ▸ **Coller ici** à l'endroit du clic.

## Interface allégée

- **Clic droit** : les actions propres à l'objet en tête, puis le presse-papiers ; le reste dans des sous-menus
  (Tableau, Fils et ports, Style, Disposition, Composant).
- **Panneau** : plus de sections Aligner, Ordre, Actions (barre et clic droit) ; chaque section se replie d'un clic sur
  son titre (état retenu), « Position et taille » est repliée par défaut.

## Code

`src/webview/features/quickbar.ts`, `inline.ts`, `blockInline.ts`, `align.ts` ; `src/webview/canvas/portGestures.ts` ;
`src/core/connectors/declutter.ts` ; `src/webview/dialogs/menu.ts` (sous-menus). Tests : `test/declutter.test.ts`,
`test/align.test.ts`.

## Champs (0.26.1)

- **Insérer un champ** marche toujours : dans le texte en cours d'édition (au curseur), sinon dans la zone de texte
  sélectionnée (à la fin), sinon comme nouvelle zone de texte sous la souris. Menu **Insérer ▸ Champ ▸**, ou **clic
  droit** sur la page ou sur un texte ▸ **Insérer un champ ▸**.
- Champs intégrés : `{{page}}`, `{{pages}}`, `{{title}}`, `{{author}}`, `{{date}}`, `{{section}}`, renvois
  `{{ref:…}}`.
- **Champs personnalisés** : panneau Document (rien de sélectionné) ▸ section **Champs** ▸ « + Ajouter un champ » :
  nom (`projet`, `version`, `encadrant`…) et valeur ; ils s'emploient comme `{{projet}}`, dans les textes et les
  pages modèles (en-tête, pied de page), et figurent dans les menus d'insertion.
