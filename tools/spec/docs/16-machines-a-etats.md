# Machines à états : conventions et outils (0.19 – 0.20.1)

## Conventions de dessin

- **État initial** : double cercle. **État final** : double cercle aussi (convention du cours).
- **Bulles** : 10 mm de diamètre ; une bulle grandit par pas de 5 mm seulement si son nom ne tient pas.
  Les états posés avant la 0.19.2 gardent leur taille : **Ajuster au contenu** (un état) ou **Ajuster les bulles**
  (toute la machine) les ramène au minimum, sans les déplacer.
- **Sorties (Moore)** : seules les sorties ACTIVES dans l'état sont notées, une par ligne (`busy`, `sel = 2`). Elles
  sont écrites à l'extérieur de la bulle, contre elle.
- **Côté des sorties** : **Auto** par défaut. SPEC prend, parmi 8 directions, celle qui est la plus loin des
  transitions qui passent près de la bulle et des états voisins (diagonales d'abord à dégagement égal). Le choix suit
  les déplacements. Il est enregistré dans l'état (`props.outAuto`), donc l'écran et les exports PDF, SVG et PNG
  donnent le même dessin. Un côté choisi à la main (`outAt`) l'emporte toujours.
- **Transitions** (0.20.1) : une condition est signalée par une **petite barre en travers de la flèche**, à
  l'endroit de l'étiquette, et la condition est écrite au bout de la barre, du côté extérieur de l'arc. Une action
  s'écrit après la condition (`go / ack`). Une transition sans condition n'a pas de barre : seule son action
  éventuelle est notée (`/ ack`). La barre se déplace avec l'étiquette (poignée losange).

## Section « Machine » du panneau

Dès qu'un état est sélectionné, la section porte sur toute sa machine, c'est-à-dire les états reliés par des
transitions.

- **Vérification en direct** :
  - erreurs : aucun ou plusieurs états initiaux, état sans nom, nom en double, plusieurs transitions sans condition
    depuis un même état, même condition vers deux états ;
  - avertissements : états inaccessibles depuis l'état initial, états sans issue (sauf les états finaux).

  Un clic sur un défaut sélectionne les objets en cause.
- **Tout sélectionner** : les états et les transitions de la machine, pour la déplacer ou la copier d'un bloc.
- **Tableau des transitions** : colonnes État, Condition, État suivant, Action (la partie « / action » des
  étiquettes). Les cellules d'un même état sont fusionnées, et le cas sans condition est noté « sinon » s'il y a
  d'autres transitions, « toujours » sinon.
- **Tableau des sorties** : un état par ligne, un signal par colonne ; 0 quand la sortie n'est pas notée dans
  l'état.
- **Code Verilog** : squelette à deux processus, posé sur une nouvelle page :
  - registre d'état avec reset asynchrone actif bas ;
  - logique d'état suivant en `case`, avec les sorties de Mealy issues des actions ;
  - sorties de Moore à 0 par défaut.

  Les entrées sont déduites des conditions. Leur largeur est déduite des constantes comparées (`cnt == 3` donne
  2 bits), celle des sorties des valeurs prises. Le code se relit avec l'import Verilog de SPEC (vérifié par les
  tests), mais il reste à relire.

Les tableaux sont placés sous le diagramme, à la première place libre.

## Code

- `src/core/fsm/outputs.ts` : côté automatique des sorties, appelé à la fin de `relayoutConnectors`.
- `src/core/fsm/machine.ts` : machine (composante connexe, ordre logique), vérification, tableaux, Verilog.
- `src/webview/features/fsm.ts` : actions du panneau ; `src/webview/panels/fsmPanel.ts` : sections État et
  Machine.
- Tests : `test/fsm-machine.test.ts`.
