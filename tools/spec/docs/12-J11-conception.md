# J11 — Fonctions de document : conception

**But :** passer d'un éditeur de schémas à un outil de documentation technique. Ce jalon ajoute ce qu'un rapport ou
une spécification exige : en-têtes et pieds de page, numéros de page, sommaire, légendes numérotées, renvois.
**Critère :** un rapport de plusieurs pages exporté en PDF, avec un en-tête et un pied numéroté sur chaque page, un
sommaire et une liste des figures à jour, et des renvois « voir Figure 2 » justes après qu'une figure a été ajoutée
avant.

## 1. Pages modèles

- Une **page modèle** est une page comme les autres (`kind: "master"`), éditée avec tous les outils : texte, formes,
  traits, composants (cartouche). Il n'y a donc **rien de nouveau à apprendre** pour la dessiner.
- Les pages modèles sont rangées **après** les pages du document. Le panneau des pages les montre dans une section à
  part, et elles ne sont **jamais exportées** ni comptées dans la numérotation.
- Chaque page porte `master: id | null`. Son modèle est dessiné **sous** ses objets, à l'écran comme à l'export. Il
  ne se sélectionne pas : on le modifie sur la page modèle elle-même.
- « Nouvelle page modèle » propose un modèle standard : titre du document en haut à gauche, section courante en haut à
  droite, filets, date en bas à gauche, `page / pages` en bas à droite. La mise en page de chaque page permet de lui
  appliquer un modèle (ou aucun), à elle seule ou à toutes.

## 2. Champs

Des champs `{{…}}` se placent dans **n'importe quel texte** : zones de texte, étiquettes, cellules de tableau, textes
des pages modèles. Ils sont remplacés au rendu, page par page :

| Champ | Valeur |
|---|---|
| `{{page}}` / `{{pages}}` | numéro de la page / nombre de pages (pages modèles exclues) |
| `{{title}}`, `{{author}}`, `{{date}}` | métadonnées du document (date de dernière modification, AAAA-MM-JJ) |
| `{{section}}` | dernier titre de niveau 1 rencontré jusqu'à cette page |
| `{{ref:étiquette}}` | « Figure 3 », « Tableau 2 », « Équation 1 » : renvoi vers une légende |

Un champ inconnu reste tel quel (visible), plutôt que de disparaître sans qu'on le voie. On garde la **source**
(`{{page}}`) dans le document ; seul l'affichage est remplacé. C'est le même mécanisme de liaison que les paramètres
des composants (J9).

## 3. Légendes et renvois

- Objet **légende** (`caption`) : un genre (figure, tableau ou équation), un texte et une **étiquette** stable
  (`fig-archi`). Il s'affiche ainsi : « **Figure 3 —** Architecture du système ».
- La **numérotation est automatique** : par genre, dans l'ordre de lecture (pages, puis de haut en bas et de gauche à
  droite). Elle est recalculée après chaque modification et enregistrée dans l'objet, comme le tracé des fils (J6) :
  le rendu ne dépend que de lui.
- Un renvoi `{{ref:fig-archi}}` suit la numérotation. Si l'étiquette n'existe plus, il affiche « ?? » (convention
  LaTeX), et le panneau le signale.

## 4. Sommaire et listes

- Objet **sommaire** (`toc`), de trois sortes : **titres** (niveaux 1 et 2), **liste des figures**, **liste des
  tableaux**. Chaque entrée affiche son texte, des points de conduite et le numéro de page.
- Les entrées sont **recalculées** après chaque modification et enregistrées dans l'objet ; la hauteur du sommaire
  suit le nombre d'entrées.

## 5. Ce qui n'est pas dans J11

- Tableaux sur plusieurs pages (avec en-tête répété) : jalon suivant.
- Liens cliquables du sommaire dans le PDF : jalon suivant. Les signets de J10 couvrent déjà la navigation.
- Numérotation des titres (1.2.3) : non, car les titres sont du texte libre.

---

# Compte rendu de réalisation

**Critère atteint.** Le rapport de démonstration (`node tools/samples/report-sample.ts` → `out/rapport.pdf` et
`out/rapport-p1..3.png`) compte 3 pages :
- en-tête (titre du document, section courante) et pied (date, `1 / 3`…) venant de la page modèle ;
- sommaire et listes des figures et des tableaux, avec points de conduite et numéros de page ;
- renvois « Figure 1 » et « Tableau 1 » dans le texte.

Dans l'interface, une légende posée **avant** la figure existante devient Figure 1. L'ancienne passe en Figure 2, le
texte affiche « décrit en Figure 2 », et la liste des figures suit.

## Dans l'interface

- **Bouton §** (menu Document) :
  - légendes de figure, de tableau et d'équation ;
  - sommaire, liste des figures, liste des tableaux ;
  - **champs** à insérer pendant l'édition d'un texte : page, pages, titre, date, section, auteur ;
  - nouvelle page modèle ;
  - alerte sur les renvois cassés.
- **Panneau des pages** : les pages modèles apparaissent en fin de liste, en violet (« Modèle · … »). Le menu d'une
  page propose « Page modèle « … » », « … sur toutes les pages », « Sans page modèle » et « Nouvelle page modèle ».
- **Page modèle** : elle s'édite comme une page (tous les outils). Sur les pages, elle est dessinée **dessous** et ne
  se sélectionne pas. Les étiquettes de page indiquent le modèle utilisé.
- **Légende** : texte, genre et étiquette dans le panneau. « Copier le renvoi » copie `{{ref:étiquette}}` à coller
  dans un texte. Double-clic : édition du texte.
- **Barre d'état** : « Page n / N » ne compte que les pages du document.

## Vérifications

- **Tests** : 229 réussis, dont 7 sur les fonctions de document :
  - pages modèles placées en fin de document, appliquées, ni comptées ni exportées ;
  - champs remplacés page par page, avec la section héritée de la page précédente ;
  - **renvoi qui suit sa figure** quand une autre est insérée avant ;
  - sommaire et listes avec leurs pages ;
  - validation, et PDF où chaque page porte son numéro.
- **Références d'export** : le document de référence contient désormais une page modèle, une légende, un renvoi et
  un sommaire. Avant de l'étendre, toutes les références de J10 étaient restées identiques au pixel et à l'octet :
  J11 n'a modifié le rendu d'aucun objet existant.
- **Banc d'essai** :
  - rapport chargé ; étiquettes et numérotation des pages ; page modèle dessinée sous chaque page ;
  - légende insérée avant une figure, avec renvoi et liste à jour ;
  - champ `{{page}}` inséré depuis le menu § pendant l'édition d'un texte : la source garde le champ, l'écran
    affiche le numéro.

## Limites (pour J12)

- Tableau sur plusieurs pages, avec en-tête répété.
- Liens cliquables du sommaire dans le PDF.
- Un titre placé au-dessus du sommaire (« Sommaire ») apparaît lui-même dans le sommaire. Pour l'éviter, mettre ce
  titre en paragraphe gras plutôt qu'en titre.
- La position d'un titre dans sa zone de texte est estimée (6 mm par bloc) pour l'ordre de lecture : deux titres
  dans des zones voisines peuvent être mal ordonnés s'ils sont à moins de quelques millimètres l'un de l'autre.
