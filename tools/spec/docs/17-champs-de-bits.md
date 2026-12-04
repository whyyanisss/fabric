# Champs de bits (0.21, édition à la souris en 0.21.1)

Objet qui montre le découpage d'un bus, d'un registre ou d'un format d'instruction : une bande de cases, bit de
poids fort à gauche, indices des bits au-dessus, nom de chaque champ dedans.

## Utilisation

- **F** ou **Insérer ▸ Champs de bits**, puis clic sur la page : un bus de 32 bits d'un seul champ `data`.
- **À la souris**, l'objet étant sélectionné :
  - **glisser sur des bits** les choisit ; **Entrée**, taper le nom, **Entrée** : le champ est créé, les champs qu'il
    recouvre sont rognés (coupés en deux s'il tombe au milieu) ;
  - **clic sur un champ** le choisit entier : le panneau le renomme, lui donne une valeur, une couleur ;
  - **Suppr** ou **Réserver** : les bits choisis redeviennent réservés (hachurés) ;
  - **glisser une frontière** entre deux champs la déplace (chaque champ garde au moins un bit) ;
  - **←** / **→** : champ voisin ; **Maj+←/→** : étendre la plage ; **Échap** : quitter les bits ;
  - **+** à gauche : un bit de plus côté poids fort ; **Bits** dans le panneau : largeur du bus.
  - Pour déplacer l'objet : le glisser par la ligne des indices ou par le nom du bus.
- **Texte des champs** (replié dans le panneau, pour coller un format existant), un champ par ligne :
  - `opcode [31:26]` : position explicite ; `EN [7]` : un seul bit ;
  - `rs 5` : largeur seule, le champ est rangé juste sous le précédent (sans aucune position, le dernier finit au
    bit 0) ;
  - `= 0x1F` : valeur, écrite en bleu sous le nom ;
  - `#3` … `#9` : couleur de fond (mêmes teintes que les bus des chronogrammes) ;
  - `-` comme nom : champ réservé (hachuré). Les bits qu'aucun champ ne couvre sont aussi hachurés.
  - Le nom peut contenir des crochets : dans `imm[11:5] [31:25]`, seuls les derniers crochets donnent la position.
- **Bus** : nom écrit à gauche de la première rangée.
- **Bit** : largeur d'un bit. Par défaut, elle est automatique : environ 128 mm par rangée, entre 4 et 10 mm par bit.
- **Rangée** : 8, 16, 32 ou 64 bits par rangée. Un champ à cheval sur deux rangées est coupé, et son nom est
  répété.
- **Indices** : aux bords des champs, ou sur chaque bit. **Largeurs** : nombre de bits sous chaque champ.
- **Modèle** : MIPS (types R et I), RISC-V (types I et S), adresse de cache (tag, index, offset), registre de contrôle
  8 bits.
- Les chevauchements de champs sont signalés en rouge dans le panneau.

## Manipulation (0.24)

- **Glisser** n'importe où sur la barre : la déplacer (comme tout objet).
- **Clic** sur une case : la choisir (champ, ou zone réservée entière).
- **Double-clic** sur une case, ou **Entrée** : la renommer **sur place** ; **Tab** / **Maj+Tab** passe à la case
  voisine, on nomme toute la barre d'affilée ; Échap annule.
- **Alt+clic** dans une case : la couper à cet endroit, puis nommer la partie droite. Panneau : **✂ Couper** (en deux).
- **Double-clic sur une frontière** : fusionner les deux cases ; **glisser la frontière** : la déplacer.
  Panneau : **⇤ Fusion** / **Fusion ⇥**.
- **Suppr** : la case redevient réservée ; **← →** : case voisine ; **Maj+glisser** : plage de bits quelconque.

## Style « barre » (0.23)

Un nouvel objet (**F**) est une **barre** : rectangle à angles vifs, une case pleine colorée par champ (sans trait entre les bits) (couleur automatique
du poids fort au poids faible, ou choisie), nom en blanc, bits réservés en gris foncé,
indices des deux bouts dessous (« Indices : tous » ajoute le début de chaque champ). C'est un objet de dessin, pas un
bloc de circuit.

- **Accroches** : une en haut et une en bas de chaque case (outil **C** ou glisser depuis un point d'accroche), plus
  le milieu des côtés. En bas, le fil touche la case, pas la ligne des indices.
- **Style** dans le panneau : Barre, ou Registre (cases blanches, indices au-dessus, comme avant).

## Taille libre (0.22)

Les champs de bits ont des poignées comme une forme : la **largeur** règle celle d'un bit (de 0,3 à 20 mm), la
**hauteur** l'échelle des cases et des textes (de 20 à 500 %, aussi dans le panneau : **Échelle**). Les indices se
réduisent quand les bits sont étroits.

## Bloc d'extraction de bits « [:] » (0.22, comme dans Venturi)

Pour un schéma, le bloc **[:]** du catalogue (**B**, « extraction ») est un sélecteur compact : une entrée de n bits,
autant de sorties que voulu, chacune avec sa plage. La plage est écrite à côté de chaque sortie (`[7:4]`), le
marqueur du port prend la couleur de la sortie, l'indice sous le nom donne la largeur de l'entrée.

Panneau, section **Extraction de bits** :

- **Entrée** : largeur en bits (les sorties sont ramenées dans les bits qui restent) ;
- **Sorties** : nom, bit haut, bit bas, largeur, ✕ ;
- **+ sortie** (première plage libre), **Parts égales** (nombre à côté), **Octets**, **Bit par bit**,
  **Compléter le reste** (une sortie par plage inutilisée) ;
- **barre des bits** colorée par sortie, bits inutilisés en gris et listés ; sorties qui se recouvrent signalées.

Le bloc se redimensionne comme les autres blocs ; il s'agrandit quand on ajoute des sorties.

## Code

- `src/core/bitfield/bitfield.ts` : modèle, lecture du texte, mise en page, scène, validation.
- `src/webview/panels/bitfieldPanel.ts` : section du panneau.
- `src/core/blocks/slice.ts` (découpages du bloc [:]), `src/webview/panels/slicePanel.ts`.
- Tests : `test/bitfield.test.ts`, `test/slice.test.ts`.
