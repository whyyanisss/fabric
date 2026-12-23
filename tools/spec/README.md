# SPEC

Éditeur graphique de documentation technique pour VS Code : pages A4/A3, blocs fonctionnels, machines à états,
connexions, tableaux techniques, export PDF/SVG/PNG. Thème clair, pensé pour l'impression.

> État : **1.0** (interface corrigée après audit : thème de VS Code, système de design, une règle par surface, aide intégrée — `docs/20`) (V2 : chronogrammes, images, code réorganisé et allégé, machines à états outillées, champs de bits). Conception : `docs/01-conception.md` · comptes rendus des jalons : `docs/02` à `docs/15` · machines à états : `docs/16` · champs de bits : `docs/17` · styles par défaut, tableau des signaux, fils droits : `docs/18` · barre d'outils, édition sur le dessin, textes sans chevauchement : `docs/19` · organisation du code : `docs/ARCHITECTURE.md`.

## Utilisation

- **SPEC: Nouveau document** (palette de commandes ou clic droit sur un dossier) crée `<nom>.spec.json` et l'ouvre ; **SPEC: Nouveau document depuis un modèle** : fiche de module, rapport d'architecture, spécification de machine à états.
- Tout fichier `*.spec.json` s'ouvre dans l'éditeur SPEC ; **SPEC: Voir le JSON du document** l'ouvre en texte.
- Ctrl+molette : zoom · Ctrl+0 : taille réelle · Ctrl+1 : ajuster · le zoom suit la largeur de la fenêtre tant qu'on n'en choisit pas un (clic sur le pourcentage ▸ Automatique pour y revenir) ; fenêtre étroite : le panneau des pages se range, puis celui de droite n'apparaît qu'avec un objet choisi · Espace+glisser : déplacer la vue.
- **T** : outil Texte (clic ou glisser sur la page) · clic : sélectionner · glisser : déplacer · double-clic : éditer.
- **B** ou **Blocs ▾** : catalogue avec recherche — blocs de base façon Venturi (+, ×, &, ==, <<, [:], registre, entrée, sortie, constante, mux) en 10 × 10 mm (registre : 10 × 15 mm), et blocs détaillés (processeur, RAM, FIFO…) · noms des ports au survol.
- **Composants** : bibliothèques intégrée, personnelle et d'espace de travail (`.spec/library/`) dans le catalogue **B** · paramètres dans le panneau · clic droit ▸ « Créer un composant… » (les textes deviennent des paramètres) · copie embarquée dans le document, mise à jour des versions. La croix d'une entrée du catalogue (ou Suppr) retire un composant créé soi-même ; ses exemplaires déjà posés restent, et « Annuler » le remet.
- **§** : légendes numérotées (figure, tableau, équation) et renvois `{{ref:…}}`, sommaire et listes des figures / tableaux, champs `{{page}}` `{{pages}}` `{{title}}` `{{date}}` `{{section}}`, pages modèles (en-tête, pied numéroté) via le menu d'une page.
- **K** ou **{ }** : bloc de code coloré (Verilog, VHDL, C, C++, Python, Tcl, asm) · **M** ou **∑** : formule, écrite sur la page (dessinée par MathJax) · **Exporter ▾** : PDF (signets), SVG (texte ou tracés), PNG (96–600 dpi), JSON — document, page ou sélection — et Markdown (copié).
- **G** ou **▦** : tableau (taille à la souris ou modèle : E/S, registres, brochage, timings, révisions) · double-clic : éditer la cellule · Tab : suivante · bordures de colonnes à glisser · fusion, lignes, colonnes au menu contextuel.
- **S** : état de machine à états (Maj : final ; initial et final en double cercle) · glisser depuis le bord d'un état : transition (relâcher sur lui-même : boucle) · condition (barre en travers de la flèche) / action, courbure dans le panneau · sorties actives une par ligne, écrites hors de la bulle (côté automatique ou choisi) · section **Machine** : vérification, tableau des transitions, tableau des sorties, squelette Verilog.
- **F** (Insérer ▸ Champs de bits) : barre de bits stylisée (cases colorées, indices dessous, accroches en haut et en bas de chaque case) ou registre · glisser : déplacer · double-clic : renommer sur place, Tab : case suivante · Alt+clic : couper · double-clic sur une frontière : fusionner · découpage d'un bus, d'un registre ou d'un format d'instruction · glisser sur des bits puis Entrée + nom : nouveau champ · clic : choisir un champ (nom, valeur, couleur) · frontières à glisser · Suppr : réservé · poignées : taille libre (largeur d'un bit, échelle) · texte des champs en option
- **★ Définir comme style par défaut** (Actions) : les objets du même genre créés ensuite prennent cet aspect, dans tous les documents · **▦ Tableau des signaux** (section Bloc du panneau, ou clic droit sur un bloc) : tableau Signal · Description posé sous le bloc.
- **[:]** (catalogue **B**) : sélecteur de bits compact façon Venturi · sorties à plages `[h:l]` colorées · parts égales, octets, bit par bit, compléter le reste, barre des bits dans le panneau · bits non couverts hachurés · rangées de 8 à 64 bits · modèles MIPS, RISC-V, adresse de cache, registre.
- **Barre d'outils** au-dessus de la sélection (actions de l'objet) · double-clic sur un port ou un bloc : renommer sur place · « + » sur un côté : ajouter un port · Ctrl+Alt+C / Ctrl+Alt+V : pinceau de style · Ctrl+V : coller sous la souris · textes des fils décalés automatiquement s'ils chevauchent quelque chose · champs ({{page}}, {{author}}, champs personnalisés du panneau Document) : clic droit ▸ Insérer un champ.
- **Ports** (panneau du bloc) : une ligne par port, dans l'ordre du dessin ; glisser la poignée (au survol, à gauche) change l'ordre sur son côté ; ↑ ↓ au clavier sur la poignée ; la colonne « Côté » le change de côté. ▷ : entrée d'horloge ; ✕ : supprimer.
- **Fils droits** : rien ne bouge tout seul. Un bloc glissé s'aimante là où ses fils sont droits (Alt : libre) ; clic droit sur un bloc ▸ Fils et ports, ou sur un fil ▸ Redresser ce fil, pour déplacer les ports ou le bloc ; Alt+glisser un port : le déplacer le long de son côté (un point montre où il va se poser), ou sur un autre côté si on l'y emmène franchement ; Échap annule. Redimensionner un bloc garde chaque port à la même fraction de son côté. Un fil garde son tracé tant qu'il reste valable (panneau du fil ▸ Redresser pour le recalculer).
- **Fils** : glisser depuis un port, ou outil **C** (port, bord ou point libre) · tracé orthogonal automatique · segments déplaçables · étiquette, pointes, bus.
- **Formes ▾** ou **R** rectangle, **O** ellipse, **L** trait, **D** flèche, **N** note : clic ou glisser · double-clic sur une forme : son étiquette · poignée ronde : rotation (Maj : 15°).
- **A**, ou le bouton **Ajouter…** : recherche de n'importe quel objet (bloc, texte, forme, fil, tableau, formule…) sous la souris, Entrée le pose à cet endroit. **B** : le même catalogue, puis clic sur la page. Rien ne s'affiche tant qu'on n'a rien tapé avec **A**. Sur un composant : **R** le tourne, **X** inverse ses bornes ; les alimentations d'un amplificateur se masquent dans le panneau.
- Composants analogiques (résistance, condensateur, diodes, transistors, AOP, sources, masse…) : **R** les tourne de 90°.
  Clic droit ▸ Orienter selon les fils les tourne pour que leurs bornes regardent leurs fils.
- **Fonction de transfert** : numérateur et dénominateur dans deux cases du panneau (sur le dessin : numérateur, Maj+Entrée, dénominateur), dessinés en fraction.
- **Formules** : elles s'écrivent directement sur la page (double-clic ou Entrée). `/` fait une fraction, `^` un exposant, `_` un indice ; `sqrt`, `pi`, `sin`, `sum`, `int`, `<=`, `->` se transforment à la frappe ; Tab et les flèches changent de case ; Maj+Entrée : calcul aligné sur plusieurs lignes ; `\` : commande TeX. Une petite palette donne fractions, matrices, fonctions par morceaux, lettres grecques et signes. La source TeX reste dans le panneau (« Source TeX »).
- **Enregistrement automatique** (Fabric) : le fichier est écrit une seconde après la dernière modification, et en quittant la fenêtre. Si le fichier a changé ailleurs entre-temps, SPEC prévient et n'écrase rien (Ctrl+S garde ta version).
- **Rien à valider** : ce qu'on tape dans le panneau (formule, graphique, arborescence) s'applique aussitôt à l'objet, et Ctrl+S prend aussi le texte, la cellule, le code ou la formule en cours d'écriture.
- **Graphiques** (Insérer ▸ Graphique) : courbes y = f(x) et axes réglés dans le panneau, intervalle par courbe, échelle logarithmique, échantillons.
- **Arborescence** : elle s'écrit directement sur la page (double-clic ou Entrée). Entrée : ligne suivante, ou dans le dossier ; Tab / Maj+Tab : ranger dans le dossier du dessus, en sortir ; `rtl/cache.sv` crée le dossier et le fichier ; Entrée sur une ligne vide sort du dossier. Alt+↑ ↓ ou glisser une ligne la déplace avec son contenu ; clic sur le chevron : plier, sur l'icône : en choisir une autre. Ctrl+V accepte un texte en retrait, la sortie de `tree` ou une liste de chemins (`git ls-files`).
- **Barres latérales** : tirer leur bord pour les élargir ou les réduire ; double-clic : largeur d'origine.
- Convertisseurs (CAN, CNA), PLL et VCO sont des blocs compacts qui portent simplement leur nom ; le symbole est facultatif (champ « Symbole » du panneau).
- Bloc **Sommateur (rond)** : disque barré avec ses entrées « + » et « − » ; les signes sont les noms des ports, modifiables dans le panneau (et on peut en ajouter).
- **Saisie rapide** dans un texte : `# `, `## `, `### ` (titres), `- ` / `1. ` (listes), ``` (code), `**gras**`, `*italique*`, `` `code` ``, `~~barré~~`, `==surligné==` · Ctrl+U souligné, Ctrl+Maj+X barré, Ctrl+Maj+H surligné, Ctrl+. exposant, Ctrl+, indice (docs/21).
- **Texte de cours** (Insérer ▸ Texte de cours, ou case « Suite sur les pages suivantes » d'un texte) : le texte qui dépasse la marge du bas continue en haut de pages ajoutées ; coupé entre deux lignes, jamais un titre seul en bas ; les titres alimentent le sommaire avec la bonne page. Un clic sur une page de suite sélectionne le texte d'origine ; un double-clic l'édite sur place, le curseur sous le pointeur (le texte entier recouvre les pages le temps de la frappe, la mise en page reprend en sortant).
- **Tab** dans un texte : avance au taquet suivant (tous les 10 mm), Maj+Tab l'ôte ; dans une liste, change le niveau.
- **Formules en ligne** : taper `$x^2$` dans un texte, une étiquette ou une cellule compose la formule au fil de la ligne (MathJax se charge à la première) ; elle suit le corps du bloc, n'agrandit jamais sa ligne, et Retour arrière la remet en code. `5 $ et 6 $` reste du texte. **/formule** ouvre et ferme la formule : Entrée, Tab ou → en sort.
- **Ancrer dans le texte** (clic droit sur un objet, ou Insérer ▸ Ancrer dans le texte) : image, code, formule, schéma, légende… prennent place dans le flux du texte de leur page, après le bloc qui les couvre, avec leur décalage horizontal ; **Détacher du texte** les libère. Un objet ancré ne se déplace plus à la main : il suit le texte.
- **Tableau dans le texte** (Insérer ▸ Tableau dans le texte, sur un texte sélectionné ou en cours d'édition) : un tableau ordinaire dont un repère est posé dans le texte ; il réserve sa place dans le flux, suit le texte quand on écrit avant lui et passe à la page suivante s'il ne tient pas. Dans l'éditeur du texte, une boîte pointillée tient sa place.
- Ctrl+C/X/V/D, Ctrl+G, Ctrl+L (verrouiller ; dans un texte, choisir la ligne), Ctrl+]/[, flèches, Suppr ; panneau Propriétés à droite : ce qui est propre à l'objet d'abord, puis la taille du texte, puis la position ; un clic sur un titre replie sa section.
- Enregistrer et l’état « modifié » sont ceux de VS Code ; Ctrl+Z / Ctrl+Y annulent pas à pas dans l'historique de SPEC (0.21.1 : VS Code n'annule plus en même temps sa propre écriture du fichier).

### Prise de notes de cours

- **Blocs de cours** : Définition, Théorème, Propriété, Exemple, Remarque, À retenir, Exercice — cadre à barre colorée, numéroté par genre (« Définition 2 »), avec un titre facultatif. Créés par le menu `/` ou en tapant `:::def `, `:::thm `, `:::ex `… au début d'une ligne. Pour en sortir : ↓ ou un clic sur la ligne dessous, Entrée deux fois, ou Ctrl+Entrée depuis n'importe où dans le bloc.
- **Menu `/`** (au début d'une ligne vide du texte) : titres, listes, code, blocs de cours, tableau ancré dans le texte, formule.
- **Modèles** : Cours (séance), TD / exercices, Fiche de révision — un texte qui coule sur les pages, avec pied de page numéroté. Dans le lanceur : `cours archi CM3` crée « Archi 2026-12-18 CM3 » ; `td archi 2` fait de même avec le modèle TD.
- **Rechercher et remplacer** (Ctrl+F, Ctrl+H) : textes, tableaux, code, blocs, états, fils, formules ; l'occurrence est surlignée sur la page, F3 passe à la suivante. « Tout » remplace partout en une seule étape d'annulation ; objets verrouillés et formules ne sont pas touchés.
- **Vérifier le document** (menu Document, ou le compte « à vérifier » de la barre d'état, présent seulement s'il y a un problème) : objets hors page, copies superposées, renvois perdus, fils détachés, objets masqués. Un clic mène à l'objet ; Ramener, Supprimer et Montrer corrigent sur place.
- **Ranger le schéma** (clic droit, barre rapide ou Ctrl+K) : place les blocs ou les états reliés de gauche à droite, en croisant le moins de fils possible. Avec plusieurs objets choisis, eux seuls bougent.
- **Onglet Objets** (panneau de gauche) : les objets de la page, le plus en avant en haut ; choisir, masquer (œil), verrouiller (cadenas), changer l'ordre en glissant ou par Alt+↑/↓. **Ctrl+Maj+A** : tous les objets du même genre.
- **Écrire dans un tableau** : taper sur une case choisie, ou Entrée pour la modifier. Entrée valide et rend la main aux flèches ; Maj+Entrée va à la ligne ; Tab passe à la case suivante.
- **Tableaux et tableurs** : Ctrl+C et Ctrl+V échangent les cases choisies avec un tableur ; coller un tableau sur la page en crée un. Clic droit : trier par une colonne, colonnes de même largeur.
- **Effets de texte** : gras, surligné, couleur et aussi H1, H2, H3 ne touchent que les mots choisis. Sans sélection, ou la ligne entière choisie, H1 à H3 font un vrai titre (plan, sommaire, signets du PDF).
- **Effets sur les mots choisis** : ¶, H1 à H4, `{ }`, taille (A− A+, Ctrl+Maj+, et Ctrl+Maj+.), couleur, surlignage et Effacer (Ctrl+\) ne touchent que la sélection, même sur plusieurs lignes ; ligne entière choisie ou rien de choisi : ¶, H1 à H4 et `{ }` valent pour la ligne. La couleur et la taille du panneau suivent la même règle pendant qu'on écrit.
- **Titre, note et groupes d'un tableau** : panneau ▸ Autour ▸ Titre, Note, ou clic droit ▸ Tableau. Le titre (Maj+Entrée : sous-titre) et la note sont hors des filets et se modifient sur place. Colonnes choisies ▸ Grouper sous un titre : ligne de groupe au-dessus de l'en-tête, filet dessous. Double-clic sur un bord de colonne : largeur à la mesure du contenu. Taper sur une case choisie en remplace le contenu.
- **Page de garde** (panneau du document ou de la page, Ctrl+K) : « Tranche » (galette de silicium, deux couleurs) et des modèles illustrés. « Autre tirage » change le dessin. Titre, type, auteur, encadrant et version se remplissent dans le choix ; une mention vide disparaît (encadrant et version : « Tranche » seulement). Tous les textes restent modifiables sur la page.
- **Style des tableaux** : à filets par défaut (façon booktabs de LaTeX : filet épais en haut et en bas, fin sous l'en-tête et sous chaque groupe de colonnes fusionnées, nombres à droite) ; panneau ▸ Présentation ▸ Grille pour le fond d'en-tête et les bordures. Les anciens tableaux gardent leur aspect ; clic droit ▸ Tableau ▸ « Tous les tableaux à filets » les convertit.
- **Écarts égaux** : pendant un déplacement, l'objet s'aimante à la position qui laisse le même espace avec ses voisins.
- **Présenter** (F5, pas dans VS Code) : plein écran, page par page ; flèches, clic ou molette, Échap pour revenir. **Ctrl+K** propose aussi les commandes de SPEC dès qu'on tape. L'export PDF accepte une plage de pages (`1-3, 5`).
- **Menu Document** : Fiche de révision (reprend À retenir, définitions, théorèmes et propriétés sous leur titre, en fin de document), Coller du Markdown comme texte (titres, listes, code, gras/italique/barré/surligné, `$formule$`, `:::genre`, citations en remarques).
- **Titre 4, filet, liens, cases à cocher** : `####`, `---` (puis un caractère), `[texte](adresse)` (le lien est coloré et souligné ; il n'est pas cliquable dans le PDF), `- [ ]` / `- [x]` (clic sur la case pour cocher) et, dans le menu `/`, « Liste de tâches » et « Séparateur ».
- **Coller une image** (Ctrl+V d'une capture) dans un texte en cours d'édition : elle est enregistrée dans le dossier du document et ancrée dans le texte.
- **Photo du téléphone** (Insérer, ou Ctrl+K ; Fabric lancé par `npm start`) : scanner le QR code ouvre une page d'envoi sur le téléphone. Même Wi-Fi ou partage de connexion ; la connexion dure jusqu'à « Arrêter » (d'un côté ou de l'autre) ou jusqu'à la fermeture d'une des deux pages ; Échap replie seulement le QR code.
- **Reprendre un PDF** (dans Fabric : le déposer sur la page, Document ▸ Pages d'un PDF…, ou Ctrl+K) : chaque page devient une page du document, identique à l'original. Double-clic sur un paragraphe pour le modifier à sa place, dans un vide pour y écrire. L'export PDF reprend les pages d'origine, vectorielles ; le texte modifié y est recouvert, pas supprimé. Un PDF scanné s'annote, son texte ne se modifie pas.
- **Recadrer une image** (double-clic, Entrée, ou la barre au-dessus de l'image) : tirer le cadre sur la page. Le fichier reste entier : tirer vers l'extérieur retrouve ce qui était coupé.
- **Plan** : la flèche ▾ / ▸ à gauche d'un titre replie ses sous-titres dans la liste, sans toucher au document. **Masquer une section** : l'œil, à droite du titre (au survol), retire de la page et du PDF tout ce qui suit le titre jusqu'au titre de niveau égal ou supérieur (l'éditeur, lui, montre tout) ; l'œil barré reste visible tant qu'elle est masquée.
- **Lanceur** : `cours archi CM3` range la séance dans le dossier « Archi » (créé au besoin) ; `chercher mot` cherche dans le texte de tous les documents SPEC (Fabric de bureau) ; Entrée ouvre le document trouvé.
- **Cahier** : Exporter ▸ PDF ▸ « Cahier du dossier » met bout à bout tous les documents SPEC du dossier, par ordre de nom, avec un signet par document (Fabric seulement, pas l'extension VS Code).
- Pas encore : lien cliquable dans le PDF, marqueur sur la page d'une section masquée, glisser-déposer d'images dans un texte.

## Format

JSON versionné (`"format": "spec", "version": 1`), longueurs en millimètres, identifiants stables.
Un fichier illisible, non conforme ou d'une version plus récente ouvre l'éditeur **verrouillé** : rien n'est écrit.

## Développement

```
npm install
npm run check      # types + tests + build
npm run bench      # seuils de performance
npm run harness    # la webview dans un navigateur, sans VS Code (http://localhost:5178/harness.html)
npm run samples    # planches de démonstration dans out/
npm run package    # releases/spec-<version>.vsix
npm run refs       # régénère les sorties de référence (test/references/) après un changement de rendu voulu
```

Le cœur (`src/core`) est du TypeScript pur, testé directement par `node --test` (Node ≥ 22.18).
Organisation du code, règles de dépendance et choix de performance : `docs/ARCHITECTURE.md` (dans le dépôt).

## Pipeline assembleur

Insérer ▸ Pipeline assembleur : un code MIPS32 et son schéma d'exécution. C'est un outil de dessin : rien n'est assemblé, exécuté ni vérifié (étiquettes, adresses), chaque ligne est placée une fois, telle qu'écrite. Règles de timing de l'Atelier MIPS32 : branchements et sauts par registre ont besoin de leurs registres dans DEC (ils attendent avant DEC) ; calculs, chargements et rangements dans EXE ; avec bypass, un résultat est prêt après EXE et une donnée chargée après MEM. 5 ou 7 étages, avec ou sans bypass, et en plus le superscalaire à 2 voies. Le code se tape dans le tableau de l'Atelier (sélection, glisser des lignes, Alt+↑↓, clic droit), le schéma se dessine à côté, « Générer » (F5) le pose sur la page et un double-clic rouvre la fenêtre.
