# J6 — Connexions, et blocs de base façon Venturi : compte rendu

**Critère du jalon :** relier des blocs et des formes par des fils qui suivent les objets, routés proprement,
éditables, identiques à l'écran et dans le PDF. **Atteint.** À ta demande, le design des blocs de base a aussi été
revu pour reprendre celui de Venturi.

## 1. Blocs de base, style Venturi

| | Ce qui a été repris |
|---|---|
| Bloc compact | Aplat de couleur et coins quasi droits. Un grand symbole au centre (`+ − × & \| ^ ~ == < <<1 [:] {,}`), le nom d'instance en gras en bas, la largeur du bus en indice (`a1₈`, `ml1₁₆`). Les ports sont de petits disques blancs cerclés, sans nom : les noms s'affichent au **survol**, avec la plage de bits (`a [7:0]`). |
| Registre | Rectangle vert surmonté d'un chevron sombre sur le bord bas, le nom au centre. |
| Entrée / sortie | Flèche pentagonale : sarcelle pour une entrée, rose pour une sortie. |
| Constante | Disque gris portant la valeur. |
| Couleurs | Additionneur orange, multiplieur bleu, logique violet, comparaison cyan, décalage ambre, bits rose, registre vert : 6 catégories ajoutées, 14 au total. |
| Noms d'instance | Numérotés automatiquement (`a1`, `a2`, `r1`…), comme dans Venturi ; `din`, `din2`… pour les entrées. |
| Ports | Placés symétriquement autour du milieu du côté, à 5 ou 10 mm d'écart. La sortie unique d'un opérateur tombe au milieu, et tout reste sur la grille : le fil vers le bloc suivant est droit. |

- Le catalogue (touche **B**) présente d'abord les 17 blocs de base, puis les blocs fonctionnels détaillés (processeur,
  RAM, FIFO…), qui gardent leurs noms de ports.
- Une case **Compact** permet de passer n'importe quel bloc d'un style à l'autre ; le champ **Symbole** se règle dans
  le panneau.

## 2. Connexions

| Fonction | Comment |
|---|---|
| Tracer | Glisser **directement depuis un port** (comme Venturi), ou outil **Connexion** (touche **C**, bouton ⤳) : d'un port, d'un bord d'objet ou d'un point vers un autre. L'outil reste actif pour enchaîner les fils (Échap pour en sortir). |
| Accroches | Port de bloc ; **ancre** sur le bord d'un bloc, d'une forme ou d'un texte, à une position arrondie au pas de 5 mm (milieu des côtés pour une ellipse ou un losange) ; point libre aimanté à la grille. La cible et le nom du port visé s'affichent pendant le geste. |
| Sens | Un fil va d'une sortie vers une entrée : tiré à l'envers, il est retourné automatiquement (la flèche arrive sur l'entrée). |
| Routage orthogonal | Départ perpendiculaire au port (5 mm), coudes sur la grille. On garde le tracé le plus court qui ne rentre pas dans un bloc et contourne les obstacles voisins, avec le moins de coudes. Deux ports face à face à la même hauteur donnent un fil droit. |
| Autres tracés | Droit, ou courbe tangente aux bords. |
| Éditer | Fil sélectionné : extrémités à glisser pour ré-accrocher ; poignées au milieu des segments intérieurs pour les déplacer (sur la grille), le coude devenant fixe. « Redresser » revient au tracé automatique. |
| Suivre | Déplacer, redimensionner ou tourner un objet met à jour ses fils **en direct**. |
| Style | Pointes de départ et d'arrivée (aucune, pleine, ouverte, point), couleur, épaisseur, tirets. |
| Étiquette | Monospace sur fond blanc qui interrompt le trait, position réglable le long du fil ; double-clic pour la saisir. |
| Bus | Barre oblique et largeur (`/8`) au premier tiers du plus long segment. Le panneau signale une largeur différente aux deux bouts (`⚠ 16 bits → 8 bits`). |
| Presse-papiers | Copier ou dupliquer des blocs emporte les fils qui les relient entre eux, reliés aux copies. Un fil copié sans sa cible garde un point libre à sa position. |
| Supprimer | Supprimer un bloc supprime ses fils (comme Venturi), en une seule étape annulable. |

## Architecture et décisions

- **`core/connectors/connectors.ts`**. Une connexion est un objet `connector`, et ses extrémités sont des références
  stables :
  - `{obj, port}` pour un port de bloc ;
  - `{obj, anchor: {side, t}}` pour une ancre sur un bord ;
  - `{x, y}` pour un point libre.

  Renommer un bloc ou un port ne casse donc rien.
- **Tracé recalculé puis enregistré.** Après chaque modification, dans la même étape d'annulation (crochet
  `DocSync.setAfterEdit`), `relayoutConnectors` recalcule les fils. Le tracé est écrit dans l'objet (`props.points`,
  et `x, y, w, h` pour l'encombrement).
  - La scène d'un fil ne dépend que de lui. L'écran, les vignettes, le PDF et le cache de rendu le traitent comme
    n'importe quel objet, sans code propre aux fils.
  - Les propriétés ne sont remplacées que si le tracé change : le cache est préservé.
  - Le fichier reste lisible par un autre outil sans refaire le routage.
- **Références cassées** (objet ou port supprimé, objet passé sur une autre page) : l'extrémité devient un point
  libre à sa dernière position. Le document reste toujours valide.
- **Opérations sur les objets** : suppression en cascade, copie des fils internes, recâblage au collage, et fils
  emportés avec leurs objets lors d'un changement de page.
- **Coût** : 2 000 objets et 200 fils, recalcul en 4,1 ms (médiane) après une modification. Les obstacles sont
  calculés une fois par page ; c'était 19 ms avant cette optimisation (`node tools/dev/perf-wires.ts`).

## Vérifications

- **Tests** : 180 réussis, dont 13 sur les connexions :
  - fil droit entre deux ports face à face, tracé orthogonal sur la grille et perpendiculaire aux ports ;
  - fils qui suivent les blocs, propriétés inchangées tant que le tracé ne bouge pas ;
  - suppression en cascade, duplication avec recâblage, collage sans cible, port supprimé ;
  - coudes fixés, ancre sur une forme tournée, courbe, contournement d'un obstacle ;
  - scène, validation, et PDF avec étiquette extraite par `pdftotext`.
- **Banc d'essai**, au pointeur :
  - pose de blocs et tracé de 4 fils depuis les ports, dont un tiré à l'envers et retourné ;
  - noms des ports au survol, bloc déplacé avec ses fils qui le suivent ;
  - segment déplacé, étiquette, Redresser, pointes, passage en courbe ;
  - suppression d'un bloc avec ses 3 fils, puis annulation ;
  - outil C d'un point libre vers le bord d'un bloc.
- **Planche de démonstration** : `node tools/samples/wires-sample.ts` écrit `out/wires.pdf` et `out/wires.spec.json`,
  la chaîne de la capture Venturi (entrées, registres, additionneur, multiplieur, constante, sortie).

## Limites connues

- Le routage contourne les obstacles voisins par des détours simples (au-dessus, au-dessous, à côté) ; ce n'est
  pas un routeur complet. Dans un schéma très dense, il faut parfois déplacer un segment à la main.
- Deux fils peuvent se superposer sur un même couloir : pas encore de décalage automatique entre fils parallèles.
- Pas de point de jonction (un fil qui part du milieu d'un autre fil). Il faut partir à nouveau du port.
- Les bandes d'étages de pipeline de Venturi (IF, ID, EX, MEM) ne sont pas reprises : une zone colorée (J4) en
  tient lieu.
