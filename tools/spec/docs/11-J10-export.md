# J10 — Export, code coloré, formules : compte rendu

**Critère du jalon :** export PDF, SVG, PNG et JSON, code coloré et formules, avec **comparaison aux sorties de
référence**. **Atteint.**

## Ce que fait J10

| Fonction | Comment |
|---|---|
| Fenêtre « Exporter ▾ » | Format **PDF**, **SVG**, **PNG** ou **JSON**. Pour SVG et PNG : étendue (document entier, une image par page avec le suffixe `-p1`, `-p2`… ; page courante ; sélection). SVG : texte conservé avec les polices embarquées, ou converti en tracés. PNG : 96, 150, 300 ou 600 dpi, fond blanc ou transparent. |
| PDF | Comme avant (vectoriel, texte sélectionnable, polices en sous-ensemble), avec en plus des **signets** : une entrée par page, et dessous ses titres de niveau 1 et 2. Le lecteur s'ouvre sur le panneau des signets. |
| SVG | Généré depuis la **même liste d'affichage** que l'écran et le PDF : ni capture ni canevas, donc aucun élément d'interface (poignées, grille, zone de clic) ne peut s'y glisser. Unités physiques (`width="210mm"`). Une sélection est cadrée sur son encombrement, avec 3 mm de marge. En mode texte, seuls les styles de police utilisés sont embarqués. |
| PNG | **resvg** (WebAssembly, côté hôte) rend le SVG « tracés » sans aucune police du système : rendu **identique au pixel près** sur toutes les machines. |
| JSON | Copie autonome du document source ; les composants utilisés y sont déjà embarqués (J9). |
| Code | Outil **{ }** (touche **K**). Coloration **Prism** pour Verilog / SystemVerilog, VHDL, C, C++, Python, Tcl et assembleur, thème clair lisible à l'impression, IBM Plex Mono, commentaires en italique, numéros de ligne en option. Les lignes trop longues sont coupées au caractère, la suite étant en retrait. Le code reste du **texte sélectionnable** dans le PDF. Édition dans une zone posée exactement sur le bloc (Tab = 2 espaces, Échap ou Ctrl+Entrée valident). |
| Formules | Outil **∑** (touche **M**). TeX composé par **MathJax**, avec les extensions base, ams et newcommand. La source se saisit dans le panneau (Ctrl+Entrée applique) ; en cas d'erreur TeX, le message s'affiche et la formule précédente reste en place. Corps et centrage réglables. |

## Décisions

- **Formules en tracés, enregistrés.** MathJax produit du SVG sans police (glyphes en chemins). SPEC aplatit ce SVG :
  transformations imbriquées composées, commandes Q, T, H, V et relatives réécrites en M/L/C/Z absolues,
  rectangles des barres de fraction convertis en chemins (`geometry/paths.ts`). Le résultat est enregistré dans
  l'objet (`props.render`) au moment de la saisie. L'écran, le PDF, le SVG et le PNG le dessinent donc **sans
  MathJax**, qui n'est chargé que dans la webview pour la saisie. Le module est coupé en deux : `math.ts` pour le
  dessin et la validation, `typeset.ts` pour la composition.
- **Texte converti en tracés** (SVG « tracés » et PNG) : les contours de glyphes viennent de fontkit, avec
  exactement les mêmes avances que la mise en page (crénage et ligatures désactivés), puis passent par le même
  normaliseur de chemins.
- **Références.** `test/reference.ts` construit un document qui contient **toutes les sortes d'objets**, avec des
  identifiants déterministes. `npm run refs` écrit ses sorties dans `test/references/` : SVG texte, SVG tracés,
  PNG (avec l'empreinte SHA-256 de ses pixels), PDF (avec son empreinte) et le document source. Les tests
  régénèrent ces sorties et les comparent **au caractère, au pixel et à l'octet près**. Un changement de rendu non
  voulu fait donc échouer les tests. S'il est voulu, `npm run refs` met les références à jour, et le PNG écrit à
  côté sert à vérifier le résultat à l'œil.
- **Construction.** MathJax lit sa version via `require` à l'exécution : `PACKAGE_VERSION` est défini à la
  construction (esbuild), sinon la webview ne démarre pas. `index_bg.wasm` de resvg est copié dans
  `dist/resvg.wasm` et livré dans le `.vsix`.

## Fichiers

- `src/core/geometry/paths.ts` : analyse et réécriture des chemins SVG, matrices.
- `src/core/math/math.ts` (dessin et validation) et `src/core/math/typeset.ts` (MathJax).
- `src/core/code/code.ts` : Prism, mise en page, scène, validation.
- `src/export/svg.ts`, `src/export/png.ts`, et `src/export/fontsNode.ts` (contours de glyphes).
- `src/export/pdf.ts` : signets.
- `src/host/editorProvider.ts` : exports SVG, PNG et JSON (fichiers multiples, dialogue d'enregistrement).
- `src/webview/exportDialog.ts` et `src/webview/richObjects.ts` : fenêtre d'export, édition du code, panneaux.
- `test/reference.ts`, `test/references/`, `tools/dev/refs.ts` : sorties de référence.

## Vérifications

- **Tests** : 222 réussis, dont 11 nouveaux sur l'export :
  - **référence** : document complet et valide ; SVG texte et SVG tracés identiques au caractère ; PNG identique
    au pixel (794 × 1123 px à 96 dpi) ; PDF identique à l'octet ;
  - SVG : unités physiques, aucune classe d'interface, seuls les styles de police utilisés ; cadrage d'une
    sélection ;
  - PNG : 2480 × 3508 px à 300 dpi, fond transparent ou blanc ;
  - PDF : signets (page, puis ses titres) et ouverture sur le panneau des signets ;
  - normalisation des chemins ;
  - formules : tracés M/L/C/Z, erreur TeX, ancienne formule conservée ;
  - code : Verilog, VHDL, C, Python, coupure des lignes longues, numéros de ligne, validation.
- **Rendu vu** : pour la première fois, j'ai pu **regarder** une sortie d'export, grâce au PNG.
  `test/references/reference.png` montre au même endroit :
  - texte riche avec accents ;
  - formes, dont une ellipse tournée et pointillée ;
  - blocs Venturi et leurs fils ;
  - machine à états avec étiquettes opposées et flèche initiale ;
  - tableau, code coloré, formule de fraction et cartouche.

  Tout est conforme. La même vérification sur le schéma de J6 (`out/wires.png`) est conforme elle aussi.
- **Banc d'essai** :
  - bloc de code posé, modifié dans sa zone d'édition, passé en VHDL ;
  - formule posée, erreur TeX affichée sans perdre la formule, puis corrigée ;
  - fenêtre d'export : messages exacts envoyés à l'hôte (PNG d'une sélection à 300 dpi sur fond transparent, SVG
    du document en tracés, JSON).

## Ce qui n'a pas été vérifié

Les exports SVG, PNG et JSON **côté VS Code** (dialogue d'enregistrement, écriture des fichiers, plusieurs pages)
compilent et sont dans le `.vsix`, mais je ne les ai pas exécutés dans VS Code. Les fonctions qu'ils appellent sont
celles des tests, identiques. À vérifier à l'installation : un export de chaque format.

## Limites connues

- Pas de fond perdu ni de marges d'export réglables (conception §2.9) : le PDF a les dimensions exactes de la page.
- Les formules sont des tracés : leur texte n'est pas cherchable dans le PDF.
- Prism n'a pas de grammaire SystemVerilog dédiée : celle de Verilog s'applique.
- La webview pèse 3 Mo, dont environ 1,7 Mo pour MathJax ; elle est chargée une seule fois par éditeur.
