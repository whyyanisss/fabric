# J5 — Blocs fonctionnels : compte rendu

**Critère du jalon :** composants « bloc », ports, catégories et variantes, identiques à l'écran et dans le PDF.
**Atteint.**

## Ce que fait J5

| Fonction | Comment |
|---|---|
| Catalogue | Bouton « Blocs ▾ » ou touche **B** : un menu avec recherche, insensible aux accents (« memoire » trouve « Mémoire RAM »), et Entrée pour choisir. Modèles : processeur, ALU, RAM, FIFO, registre, compteur, contrôleur, UART, multiplexeur, sous-système, bloc personnalisé. |
| Poser | Clic : largeur par défaut. Glisser : largeur choisie. La position est arrondie au pas de 5 mm et la hauteur suit les ports. |
| Ports | Nom, côté (gauche, droite, haut, bas), sens (`in`, `out`, `inout`), largeur de bus en bits, entrée d'horloge. Dans le panneau : ajouter, renommer, monter ou descendre sur son côté, supprimer. |
| Dessin des ports | Le marqueur est posé sur le contour : disque blanc pour `in`, plein pour `out`, losange pour `inout`. Le nom est à l'intérieur, en IBM Plex Mono, avec la largeur du bus en exposant (`din³²`). Une horloge porte un triangle ▷ sur le bord. |
| Catégories | 8 couleurs : traitement, arithmétique, mémoire, séquentiel, contrôle, interface, personnalisé, sous-système (hachuré). Une couleur libre peut remplacer celle de la catégorie. |
| Variantes | **Plein** : aplat de couleur et texte en contraste automatique (`ink()`, comme Venturi). **Document** : noir et blanc, corps blanc et coins vifs, pour économiser l'encre. |
| Formes | Rectangle, ou multiplexeur (trapèze, avec le port de sélection sur le bord bas incliné). |
| Taille | Le bloc ne descend jamais sous la place de ses ports et de leurs noms, ni au redimensionnement ni dans le champ L/H. Il grandit tout seul quand on ajoute un port ou allonge un nom. « Taille minimale » le resserre. |
| Édition | Double-clic ou Entrée : le titre est sélectionné dans le panneau. Chaque saisie forme une étape d'annulation. |

## Décisions

- **Ports sur la grille, par construction** (règle reprise de Venturi). Un port n'a pas de position libre : il a un
  côté et un rang. Il est placé à `bandeau + 5 mm × (rang + 1)`, toujours un multiple du pas.
  - Un bloc posé sur la grille a donc tous ses ports sur la grille.
  - Deux ports de même rang sur deux blocs alignés sont exactement à la même hauteur : le fil sera droit en J6.
  - Écart avec la conception : le champ `pos` (position relative sur le côté) est remplacé par l'ordre des ports.
    C'est plus simple à éditer, et l'alignement ne peut pas se perdre.
- **Ports dans `props.ports`**, et non au niveau de l'objet comme dans l'esquisse de la conception. Tous les objets
  gardent ainsi la même structure (`props` et `style`), et le cache de rendu, qui repose sur des propriétés
  remplacées et jamais modifiées sur place, s'applique sans changement.
- **Identifiants de ports stables** (`pt_…`), uniques dans le bloc : les connexions (J6) les référenceront, et
  renommer un port ne les cassera pas.
- **Bloc autonome** : le modèle du catalogue n'est noté qu'à titre d'information (`props.preset`). La bibliothèque
  de composants paramétrés (`{{param}}`, personnelle ou partagée) est prévue en J9.
- **Même liste d'affichage** : `core/blocks/blocks.ts` produit des tracés M/L/C/Z et des fragments de texte, comme
  les formes. L'écran et le PDF les consomment sans code propre aux blocs.

## Fichiers

- `src/core/blocks/blocks.ts` : modèle, couleurs (`ink`, `mix`), position des ports (`portPlaces`, qui servira aux
  connexions), taille minimale, scène et validation.
- `src/core/blocks/catalog.ts` : modèles et `createBlock`.
- `src/webview/blockPanel.ts` : sections « Bloc » et « Ports » du panneau.
- `src/webview/menu.ts` : champ de recherche dans les menus.
- `tools/samples/blocks-sample.ts` : planche de tous les modèles dans les deux variantes (`out/blocks.pdf` et
  `out/blocks.spec.json`).

## Vérifications

- **Tests** : 167 réussis, dont 9 nouveaux. Ils couvrent :
  - la validité de chaque modèle du catalogue dans les deux variantes ;
  - les ports sur la grille pour tous les modèles ;
  - les fils droits entre deux blocs alignés ;
  - la taille minimale, et le fait que `fitBlock` ne rétrécit jamais un bloc ;
  - le biseau du multiplexeur ;
  - le contraste automatique ;
  - la scène : tracés, noms, exposants, couleurs par variante, texte contenu dans le bloc ;
  - la validation ;
  - le PDF, dont `pdftotext` extrait les titres et les noms de ports.
- **Banc d'essai** : recherche et pose depuis le catalogue, largeur choisie au glisser, titre au double-clic, et
  redimensionnement bloqué à la taille minimale (30 × 35 mm pour la FIFO). Actions du panneau : ajouter, renommer,
  changer de côté, de sens ou de largeur, horloge, monter, supprimer, variante, catégorie, sous-titre vidé. Les
  annulations successives ramènent les états exacts.

## Limites connues

- Les noms des ports du haut et du bas sont horizontaux : au-delà de 4 ou 5 caractères, deux ports voisins (5 mm)
  peuvent se chevaucher. Mieux vaut placer les bus sur les côtés.
- Un bloc tourne par le champ Rotation, sans poignée, parce que le côté d'un port a un sens. Les noms tournent avec
  lui.
- La recherche du catalogue porte sur les modèles intégrés. Les composants de l'utilisateur arriveront en J9.
