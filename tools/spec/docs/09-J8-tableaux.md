# J8 — Tableaux techniques : compte rendu

**Critère du jalon :** tableaux éditables (cellules en texte riche, lignes, colonnes, fusions, en-tête, bordures),
avec les modèles techniques de la conception, identiques à l'écran et dans le PDF. **Atteint.**

D'abord, à ta demande, le **texte des blocs est blanc partout**, quelle que soit la couleur de l'aplat ; le contraste
automatique ne choisit plus le noir sur les couleurs claires (ambre, cyan). Seule exception : les noms de ports posés
sur le corps clair de la variante Document restent sombres, sinon ils seraient illisibles.

## Ce que fait J8

| Fonction | Comment |
|---|---|
| Créer | Bouton **▦** ou touche **G**. On survole une grille 8 × 8 pour choisir lignes × colonnes (la première ligne est un en-tête), ou l'on prend un **modèle** : entrées / sorties d'un module, carte de registres, brochage, caractéristiques temporelles, historique des révisions. Un clic sur la page le pose ; la largeur va jusqu'à la marge droite (60 à 160 mm). |
| Cellules | Un clic dans le tableau sélectionné choisit une cellule ; **Maj+clic** ou **Maj+flèches** une plage. Les **flèches** se déplacent de cellule en cellule. **Suppr** vide les cellules ; **Échap** revient au tableau entier. |
| Éditer | **Double-clic** ou **Entrée** : texte riche dans la cellule (gras, italique, code, listes…), avec la même barre de format qu'une zone de texte. **Tab / Maj+Tab** valident et passent à la cellule suivante ou précédente en sélectionnant son contenu : la frappe le remplace. Tab sur la dernière cellule ajoute une ligne. |
| Lignes, colonnes | Boutons **+** sous le tableau (nouvelle ligne) et à sa droite (nouvelle colonne). Menu contextuel et panneau : insérer au-dessus, au-dessous, à gauche, à droite ; supprimer la ligne ou la colonne. |
| Largeurs | **Glisser la bordure d'une colonne**, la cote s'affiche en mm. **Maj** : la colonne voisine compense, la largeur totale ne change pas. Les poignées du tableau mettent toutes les colonnes à l'échelle ; chaque largeur se saisit aussi dans le panneau. |
| Hauteurs | Automatiques : une ligne prend la hauteur de sa cellule la plus haute, et le texte est centré verticalement. Le tableau grandit tout seul quand on écrit. |
| Fusionner | Plage, puis « Fusionner » ; les fusions qu'elle touche sont absorbées. « Scinder » annule. Une cellule fusionnée sur plusieurs lignes agrandit la dernière si son texte ne tient pas. |
| Style | Lignes d'en-tête (fond foncé, texte blanc), zébrage, bordures (toutes, horizontales, extérieures, aucune), couleur d'en-tête ; par cellule : alignement (gauche, centre, droite) et fond. |

## Décisions

- **Texte des cellules en 9 pt.** Le moteur de texte de J1 travaille en 10,5 pt. Pour une cellule, il met le texte
  en page à la largeur divisée par k = 9/10,5, puis réduit tout le résultat de k. L'éditeur de cellule applique la
  même réduction (`textScale`). Les retours à la ligne sont donc **identiques** à l'écran, en édition et dans le PDF,
  avec la garantie de fidélité de J1 et sans second moteur. Un test le vérifie.
- **Largeurs fixes, hauteurs calculées.** Le document enregistre la largeur des colonnes (en mm) ; les hauteurs se
  déduisent du contenu, comme pour une zone de texte. Après chaque modification, `w` et `h` sont recalculés, avant
  les fils qui pourraient s'y accrocher.
- **Fusions** : `{r, c, rs, cs}`. Une cellule couverte garde son contenu, qui réapparaît si l'on scinde. Insérer ou
  supprimer une ligne ou une colonne met les fusions à jour : elles s'allongent, raccourcissent ou disparaissent.
- **Opérations immuables** : chaque opération renvoie de nouvelles propriétés. La mise en page est mémorisée pour
  cet objet de propriétés, donc la recalculer après chaque modification ne coûte rien si le tableau n'a pas changé.

## Fichiers

- `src/core/tables/tables.ts` : modèle, mise en page des cellules, scène, opérations, modèles, validation.
- `src/webview/tablePicker.ts` : grille de taille et liste des modèles.
- `src/webview/tablePanel.ts` : sections Tableau et Cellules du panneau.
- `interact.ts` et `main.ts` : sélection de cellules, bordures de colonnes, boutons +, éditeur de cellule, clavier,
  menu contextuel.
- `tools/samples/tables-sample.ts` : tous les modèles, avec une fusion et un fond de cellule, écrits dans
  `out/tables.pdf` et `out/tables.spec.json`.

## Vérifications

- **Tests** : 201 réussis, dont 10 sur les tableaux :
  - validité de chaque modèle ;
  - hauteur des lignes, et retours à la ligne identiques au moteur de texte ;
  - insertion et suppression de lignes et de colonnes, avec en-tête et fusions qui suivent ;
  - fusion (absorption, cellule maîtresse, clic dans une fusion) et scission ;
  - largeurs minimales et mise à l'échelle ;
  - scène (en-tête foncé et texte blanc, zébrage, bordures), fond et alignement par cellule ;
  - mémorisation de la mise en page, validation, et PDF dont `pdftotext` extrait le contenu des cellules.

  Un test vérifie aussi que le texte est blanc sur tous les aplats de blocs.
- **Banc d'essai** :
  - sélection d'une cellule, avec le panneau complet ;
  - édition au double-clic : la surcouche coïncide avec le texte de la cellule ;
  - Tab vers la cellule suivante en remplaçant son contenu ;
  - colonne élargie de 32 à 42 mm en glissant sa bordure ;
  - ligne ajoutée par le bouton + ;
  - fusion d'une plage 2 × 2 depuis le panneau, puis annulation.

## Limites connues

- Pas de hauteur de ligne fixée à la main : elle suit toujours le contenu.
- Un tableau qui grandit ne pousse pas les objets placés dessous : la page est un plan libre, pas un flux.
- Pas de tableau sur plusieurs pages, ni de répétition de l'en-tête.
- « Enregistrer comme modèle » (conception §3.5) viendra avec la bibliothèque de composants (J9).
