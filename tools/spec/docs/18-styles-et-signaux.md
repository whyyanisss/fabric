# Styles par défaut et tableau des signaux (0.24)

## Style par défaut

On règle un objet à son goût (couleurs, en-tête, zébrage, traits d'un tableau ; style d'une barre de bits, d'un
fil, d'une forme…), puis **Actions ▸ ★ Définir comme style par défaut** : les objets **du même genre** créés ensuite
le reprennent, **dans tous les documents** (réglage gardé par l'extension). **Oublier le style par défaut** revient
au style d'origine.

- Seul l'aspect est retenu : style et réglages de présentation (tableau : traits, zébrage, lignes d'en-tête, suite
  sur plusieurs pages ; barre de bits : style, échelle, largeur d'un bit, indices ; fil : tracé, pointes, angles ;
  code : langage, numéros, corps ; bloc : variante, compact). Jamais le contenu.
- Genres distincts : chaque type de forme (rectangle, ellipse, flèche…), tableaux, blocs, fils, transitions, états,
  barres de bits, chronogrammes, code, texte, formules.
- Les tableaux générés (tableau des signaux, tableaux d'une machine à états) prennent aussi le style par défaut des
  tableaux.

## Tableau des signaux

Un ou plusieurs blocs sélectionnés : bouton **▦ Tableau des signaux** en haut de la section **Bloc** du panneau, ou **clic droit ▸ Tableau des signaux**. Un tableau Signal · Description est posé
sous le bloc (première place libre) : une ligne par port, entrées d'abord, puis bidirectionnels, puis sorties. La description est à compléter ; pour un bloc **[:]**, elle donne la plage
(`a[7:4]`).

## Code

- `src/core/model/defaults.ts` (genre, capture, application), `src/webview/features/defaults.ts` ; l'hôte les garde
  dans son état global (`spec.defaults`).
- `src/core/blocks/signals.ts`, `src/webview/features/signals.ts`, placement commun `src/webview/features/place.ts`.
- Tests : `test/defaults-signals.test.ts`.

## Fils droits : aligner les ports reliés (0.25)

Les ports sont répartis régulièrement sur chaque côté ; quand deux blocs reliés ne sont pas à la même hauteur, le fil
fait des coudes. Pour les éviter :

- **Clic droit sur un ou plusieurs blocs ▸ Redresser les fils (déplacer les ports)** : chaque port relié vient en face
  de l'autre extrémité de son fil (si elle lui fait face, si le port reste sur son côté et à 2 mm au moins de ses
  voisins). Le bloc ne bouge pas.
- **Clic droit sur un bloc ▸ Redresser les fils (déplacer le bloc)** : le bloc se décale du nombre de millimètres qui
  redresse le plus de ses fils.
- **Clic droit sur un fil ▸ Redresser ce fil** : le port d'arrivée vient en face du départ (sinon le départ).
- **Alt+glisser un port** : il coulisse le long de son côté (pas de 2,5 mm, Maj : libre) ; près de la position qui
  rendrait son fil droit, il s'y colle.
- **Répartir les ports automatiquement** (clic droit) : retour à la répartition régulière.

Un port placé ainsi garde sa position (`at`, en mm le long du côté) dans le fichier.
