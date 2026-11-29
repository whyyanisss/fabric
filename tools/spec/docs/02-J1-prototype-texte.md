# J1 — Prototype texte : compte rendu

**Objectif (risque principal du projet)** : les retours à la ligne doivent être identiques à l'écran, pendant
l'édition et dans le PDF.

**Résultat : objectif atteint.** Une seule mise en page (`src/core/text/layout.ts`) produit les lignes de l'écran
et du PDF. Les lignes de l'éditeur, que dessine le navigateur, ont été mesurées contre elle.

## Architecture retenue

```
texte riche (JSON ProseMirror) ──► core/text/layout.ts ──► scène (fragments positionnés, mm)
                                        ▲                        ├─► écran : <text> SVG
                         mesures fontkit (mêmes octets)          └─► PDF : pdf-lib, texte réel
édition : surcouche ProseMirror, CSS généré depuis core/text/styles.ts
```

- **Polices.** IBM Plex Sans et Plex Mono (OFL, WOFF) sont embarquées dans l'extension. La webview reçoit les octets
  directement dans la page. Ces mêmes octets servent à l'affichage (`FontFace`) et à la mesure (fontkit).
- **Crénage et ligatures désactivés partout.** pdf-lib n'applique que les avances nominales des glyphes. Mesurée,
  la différence atteint environ 2 % de largeur (« Valid AVA office » : 7118 contre 6987 unités). Sans ce réglage,
  l'écran et le PDF ne coupent pas aux mêmes endroits.
- **Styles en source unique** (`styles.ts`). Le moteur les lit, et le CSS de l'éditeur en est généré.
- **Occasions de coupure** (`breaks.ts`). Ce sont des règles calibrées sur Chromium, et non la norme UAX #14 brute.
  Une implémentation stricte d'UAX #14 (le paquet `linebreak`) divergeait sur 9,7 % des lignes. Les règles
  calibrées ne divergent sur aucune.
- **Géométrie verticale « à la Chromium »** :
  - l'ascendante et la descendante sont arrondies au pixel CSS ;
  - le demi-interlignage vaut `floor(L − A − D) / 2` ;
  - les longueurs sont arrondies au 1/64 px.

  L'éditeur est toujours mis en page à 100 %, le zoom n'étant qu'une transformation, donc ce modèle ne dépend pas
  du zoom.

## Mesures (banc d'essai `npm run harness`, Chromium)

| Contrôle | Résultat |
|---|---|
| Coupures, texte d'essai (4 largeurs : 60, 95, 137,3, 180 mm) | **0 écart / 122 lignes** |
| Coupures, fuzz aléatoire, rendu statique (10 graines, 840 zones, 15–185 mm) | **0 écart / 11 026 lignes** |
| Coupures, fuzz dans le vrai éditeur ProseMirror, zoom 90 %, 100 % et 125 % | **0 écart / 1 811 lignes** |
| Lignes du PDF (extraites par Poppler `pdftotext`) comparées aux lignes du moteur | **identiques** (test automatique) |
| Ligne de base, éditeur comparé au rendu (texte d'essai) | **≤ 0,01 mm** |
| Hauteur totale, éditeur comparée au rendu (texte d'essai) | **≤ 0,01 mm** |

Le fuzz mélange gras, italique, code, titres, listes imbriquées, blocs de code, espaces multiples, sauts forcés,
mots plus longs que la ligne, ponctuation française, tirets, guillemets typographiques, grec et caractères de
dessin de boîtes.

## Ce que fait J1

- Zones de texte riche sur les pages : titres H1 à H3, paragraphes, gras, italique, code en ligne, listes à puces
  et numérotées (imbriquées), blocs de code, sauts forcés, alignement gauche, centré, droite ou justifié.
- Édition en place par double-clic : barre de format et raccourcis (Ctrl+B, Ctrl+I, Ctrl+`, Ctrl+Alt+0 à 3,
  Ctrl+Alt+C, Ctrl+Maj+7 et 8, Tab et Maj+Tab dans les listes, Maj+Entrée). La touche Échap ou un clic à
  l'extérieur valide.
- Une zone neuve laissée vide est supprimée.
- Export PDF : pages aux dimensions exactes, polices en sous-ensemble (environ 24 Ko pour le texte d'essai),
  texte sélectionnable et cherchable, fichier reproductible à date fixe.

## Limites connues (à traiter plus tard)

1. **Écritures non latines.** Le CJK et le thaï ne sont pas couverts par les règles de coupure.
2. **Caractères absents des deux polices** (`⊕`, `⇒`, flèches doubles, etc.) :
   - dans le PDF, ils s'affichent comme un glyphe vide ;
   - dans l'éditeur, le navigateur les remplace par une police système, ce qui peut décaler les coupures.

   Solution prévue : embarquer une police de symboles (Noto Sans Math ou Noto Sans Symbols) au jalon J10.
3. **Dérive verticale dans les cas extrêmes.** Elle atteint 0,2 mm après environ 170 lignes de titres dans une
   colonne de 15 mm, soit moins de 0,005 px par ligne. Sans effet visible ni sur les coupures.
4. **Barre de format.** Elle est placée au-dessus de la zone : si la zone touche le haut de la vue, la barre est
   partiellement masquée. À repositionner au jalon J3.
5. **Taille de la webview.** Le script fait 1,2 Mo minifié, dont fontkit pour l'essentiel. À réduire en
   remplaçant fontkit par un lecteur de métriques minimal.
6. **Mise en page des objets.** Les zones de texte sont créées sur toute la largeur utile de la page. Déplacement,
   redimensionnement et sélection arrivent au jalon J3.
