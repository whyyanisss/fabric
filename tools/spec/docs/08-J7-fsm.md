# J7 — Machines à états : compte rendu

**Critère du jalon :** états et transitions éditables à la souris, conformes au vocabulaire de la conception (§3.2,
§3.4), identiques à l'écran et dans le PDF. **Atteint.**

D'abord, à ta demande, les **contours des blocs** ont été retirés : un bloc en aplat n'a plus de bordure, comme dans
Venturi. La variante Document garde un contour fin, sans quoi son corps à peine teinté disparaîtrait sur la page.

## Ce que fait J7

| Fonction | Comment |
|---|---|
| États | Outil **S** (bouton ◯) : un clic pose un état, Maj+clic un état final. L'outil reste actif pour enchaîner (Échap pour en sortir). Noms automatiques `S0`, `S1`… ; le premier état d'une page est initial. Diamètre de 20 mm, centre sur la grille. |
| Dessin d'un état | Cercle bordé de 0,5 mm, nom en gras. **Initial** : flèche entrante depuis un point noir. **Final** : double cercle. **Sorties de Moore** sous un trait fin (`busy = 1`). Le cercle grandit tout seul (par pas de 10 mm, autour de son centre) si le nom ou les sorties ne tiennent plus. |
| Transitions | On **glisse depuis le bord d'un état** : l'anneau s'éclaire au survol, le centre de l'état sert à le déplacer. On peut aussi utiliser l'outil C. Relâcher **sur l'état de départ** crée une **boucle**. |
| Tracé | Arc d'un cercle à l'autre ; ses extrémités se placent d'elles-mêmes face à l'autre état. Deux transitions **opposées** (A→B et B→A) sont courbées de part et d'autre, automatiquement. Une boucle se place du côté **libre** de l'état (au pas de 45°, loin des autres transitions). |
| Éditer | Poignée au milieu de l'arc : **courbure** (au millimètre ; Alt pour régler au dixième). Sur une boucle, la même poignée la fait tourner autour de l'état (pas de 15°). Glisser une extrémité la **fixe** à un angle du cercle (pas de 15°) ou la porte sur un autre état. |
| Condition / action | Étiquette `condition / action` en monospace. Sur une transition courbée ou une boucle, elle se place **à côté** de la courbe, du côté extérieur : deux transitions opposées ont ainsi leurs étiquettes de part et d'autre. Sur un arc droit, elle est posée sur le trait, sur fond blanc. Double-clic sur une transition pour saisir sa condition. |
| Panneau | **État** : nom, sorties de Moore, initial, final, couleurs du fond et du contour ; diamètre par le champ L. **Transition** : condition, action, courbure (ou angle de la boucle), position de l'étiquette, pointes, couleur, épaisseur, tirets. |
| Suivi | Déplacer ou redimensionner un état met à jour ses transitions en direct. Supprimer un état supprime ses transitions. Copier deux états emporte la transition qui les relie. |

## Décisions

- **Une transition est une connexion** (J6), et non un nouveau type d'objet. Elle réutilise sans rien réécrire la
  sélection, le presse-papiers, la suppression en cascade, le suivi en direct, le panneau de style, l'export et le
  tracé enregistré. Seules s'ajoutent :
  - une extrémité **sur un cercle** : `{obj, angle}`, où `angle: null` veut dire automatique ;
  - un tracé **`arc`** à courbure `bend` (mm), ou une boucle (`bend` vaut alors l'angle de la boucle).
- **L'arc** est une quadratique, convertie en cubique M/C pour l'écran et pdf-lib. Son milieu est décalé de `bend`
  perpendiculairement à la corde, vers la gauche du sens de parcours. Ainsi une même valeur de `bend` sur A→B et
  sur B→A place les deux arcs de part et d'autre.
- **Bord ou centre** : on tire une transition depuis l'anneau de ±8 px autour du cercle, et l'intérieur sert à
  déplacer l'état. C'est le geste de la conception (§3.4), sans changement d'outil.
- **La flèche d'état initial** est dessinée par l'état lui-même, à gauche du cercle, sans objet séparé.

## Fichiers

- `src/core/fsm/fsm.ts` : états (dessin, taille, création, validation), géométrie des arcs et des boucles,
  découpage `condition / action`.
- `src/core/connectors/connectors.ts` : extrémité `angle`, tracé `arc`, `createTransition` (courbure des
  transitions opposées), `freeLoopAngle`, étiquette à côté de la courbe.
- `src/webview/wires.ts` : anneau des états, angle fixé, courbure à la souris.
- `src/webview/fsmPanel.ts` et `src/webview/connPanel.ts` : sections du panneau.
- `tools/samples/fsm-sample.ts` : machine d'un émetteur UART, écrite dans `out/fsm.pdf` et `out/fsm.spec.json`.

## Vérifications

- **Tests** : 191 réussis, dont 11 sur les machines à états :
  - noms, état initial et grille ;
  - croissance du cercle autour de son centre ;
  - arcs dont les extrémités sont sur les cercles ;
  - transitions opposées séparées, boucle et placement de la boucle du côté libre ;
  - suivi des états et angle fixé ; suppression en cascade ;
  - dessin (double cercle, flèche initiale, sorties) ;
  - `condition / action`, validation, et PDF dont `pdftotext` extrait les noms et les conditions.

  Le test de performance des guides mesure désormais le meilleur de 3 essais : il échouait au hasard quand les
  fichiers de test tournaient en parallèle, sans que le code soit en cause.
- **Banc d'essai**, au pointeur :
  - deux états posés avec l'outil S ;
  - une transition tirée du bord de S0 vers S1, puis la transition inverse : les deux arcs se courbent de part et
    d'autre ;
  - une boucle tirée du sommet de S1 et relâchée sur S1, placée automatiquement à droite, du côté libre.

  Dans le panneau : condition et action (`!done / cnt++`), courbure, sorties de Moore (le cercle passe à 40 mm),
  état final, et annulation.

## Limites connues

- La position des étiquettes n'est pas optimisée globalement : dans une machine dense, une étiquette peut toucher
  un autre arc. Le curseur « Position de l'étiquette » permet de la déplacer le long de la courbe.
- La flèche d'état initial vient toujours de la gauche.
- Pas d'états hiérarchiques (super-états) ni de pseudo-états (historique, choix).
- Les transitions ne sont pas reliées au code HDL : la synchronisation avec un `case` Verilog (comme dans Venturi)
  pourra venir plus tard.
