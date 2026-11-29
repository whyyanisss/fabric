# J4 — Formes, rotation et styles : compte rendu

**Critère du jalon :** toutes les formes de base, éditables à la souris et au panneau, identiques à l'écran et dans le
PDF, rotation comprise. **Atteint.**

## Ce que fait J4

| Fonction | Comment |
|---|---|
| Formes | Rectangle (droit ou arrondi), ellipse, cercle, losange, trait, flèche, double flèche, séparateur, zone colorée, conteneur titré, note. Bouton « Formes ▾ » ou raccourcis **R** (rectangle), **O** (ellipse), **L** (trait), **A** (flèche), **N** (note). Échap revient à la sélection. |
| Créer | Clic : taille par défaut. Glisser : dessiner. Maj : carré ou cercle (traits : angle par pas de 45°). Le conteneur et la note ouvrent directement la saisie de leur texte. |
| Étiquettes | Double-clic ou Entrée sur une forme : texte riche dans la forme. Il est centré (rectangle, ellipse, losange, zone), dans le bandeau (conteneur) ou en haut à gauche (note). Une étiquette vidée est supprimée. L'éditeur suit la rotation de la forme ; sa barre de format reste horizontale. |
| Redimensionner | 8 poignées pour les formes. Maj garde les proportions, Alt part du centre. Sur une forme tournée, le côté opposé reste immobile. |
| Traits | Les deux extrémités se déplacent séparément (Maj : pas de 45°). Pointes de début et de fin : aucune, flèche pleine, flèche ouverte ou point. |
| Rotation | Poignée au-dessus de l'objet (Maj : pas de 15°), ou champ « Rotation » du panneau. Elle s'applique aussi aux zones de texte et aux séparateurs. |
| Conteneur | Le déplacer emporte les objets posés dedans : ceux qui sont au-dessus de lui dans l'empilement et entièrement à l'intérieur. |
| Styles (panneau Propriétés) | Fond (nuancier, aucun ou couleur libre) et opacité du fond ; contour (épaisseurs normalisées de 0,18 à 1,4 mm) et type de trait (continu, tirets, pointillés) ; rayon des coins ; opacité générale ; couleur de l'étiquette. Chaque réglage forme une étape d'annulation. |
| Débordement, alignement | Ils utilisent l'encombrement réel d'un objet tourné. |

## Architecture

- **`core/shapes/shapes.ts`** contient tout ce qui est propre aux formes : styles par défaut, tracés, étiquette et
  validation. Les tracés n'utilisent que les commandes M, L, C et Z, que l'écran (SVG) et pdf-lib (`drawSvgPath`)
  interprètent à l'identique. Les coins arrondis et l'ellipse sont faits de courbes de Bézier, et les pointes de
  flèche sont de vrais tracés pleins. Le trait est raccourci sous une pointe, qui reste ainsi nette même épaisse.
- **Repère local** (`core/scene/scene.ts`). Chaque élément de scène est dessiné dans son propre repère (0,0 = coin de
  la boîte) et porte `x, y, w, h, rot`.
  - L'écran applique `translate(x y) rotate(rot w/2 h/2)`.
  - Le PDF applique la matrice affine équivalente (`itemMatrix`), calculée à partir de trois points de `toPage`.
  - Un test vérifie que l'origine locale tombe au même endroit dans les deux cas.
- **Étiquettes** : elles passent par le même moteur de texte que les zones de texte, avec deux options (`color`,
  `align`), et restent du texte réel et sélectionnable dans le PDF.
- **Géométrie de la rotation** (`core/geometry/geometry.ts`) : `rotatePoint`, `aabb` (encombrement), `resizeRotated`
  (redimensionner sans déplacer le côté opposé) et `rotationAngle`.
- **Interactions** (`webview/interact.ts`). La machine à gestes reçoit cinq nouveaux gestes : créer, rotation,
  extrémité, redimensionnement tourné et déplacement d'un conteneur avec son contenu. Les poignées dépendent du type
  d'objet (`handlesFor`).
- **Coordonnées arrondies** au 1/10 000 mm à chaque déplacement ou redimensionnement : le fichier ne contient pas de
  résidus comme `171.99999999999997`.

## Vérifications

- **Tests** : 158 réussis.
  - 12 portent sur les formes : tracés, styles, Bézier, traits, étiquettes, validation, rotation, redimensionnement
    tourné, matrice PDF, conteneur, encombrement, et PDF avec étiquettes extraites par `pdftotext`.
  - Un test couvre l'arrondi des coordonnées.
- **Banc d'essai** (`npm run harness`), dans le navigateur :
  - création de chaque forme ;
  - étiquette d'un rectangle tourné de 30°, avec une surcouche centrée au pixel près sur la forme ;
  - rotation à la poignée (48,3°) ;
  - redimensionnement d'une forme tournée, dont le coin opposé reste fixe au millième de mm ;
  - extrémité de flèche, déplacement d'un conteneur avec son contenu, styles puis annulation.
- **Planche de référence** : `node tools/samples/shapes-sample.ts` écrit `out/shapes.pdf` et `out/shapes.spec.json`
  (toutes les formes, styles, rotations, étiquettes). Le PDF contient les étiquettes en texte réel, retours à la ligne
  compris.

## Limites connues (pour plus tard)

- Une sélection multiple ne se redimensionne pas et ne tourne pas d'un bloc : on agit objet par objet, au panneau
  ou aux poignées.
- Le magnétisme ne propose pas encore de guides d'espacement égal.
- Une flèche n'est pas accrochée aux formes : c'est l'objet des connexions (J6).
- Le panneau montre le style du premier objet d'une sélection mixte, et l'applique à tous.
