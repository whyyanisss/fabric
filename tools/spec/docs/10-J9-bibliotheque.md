# J9 — Bibliothèque de composants : compte rendu

**Critère du jalon :** un composant réutilisé dans un second document. **Atteint**, et couvert à la fois par un test
et dans le banc d'essai.

## Ce que fait J9

| Fonction | Comment |
|---|---|
| Trois bibliothèques | Fichiers `*.speclib.json`, au même format. **Intégrée** : `library/` de l'extension. **Personnelle** : stockage global de VS Code, la même pour tous tes documents. **Espace de travail** : `.spec/library/` du projet, partagée par git. L'hôte surveille ces fichiers : une modification se propage à tous les éditeurs SPEC ouverts. |
| Composants paramétrés | Paramètres nombre ou texte. Ils sont liés par `{{param}}` dans les titres, les sous-titres, les noms et les **largeurs de ports**, avec une arithmétique simple : `{{width+1}}`, `[{{width-1}}:0]`. Rien n'est évalué en dehors de ces expressions. |
| Bibliothèque intégrée | Registre, additionneur (la sortie a un bit de plus) et compteur, tous de largeur réglable. FIFO (profondeur × largeur), RAM (largeur d'adresse, largeur de donnée). **Cartouche** de plan (titre, auteur, date, révision), un composite à champs remplissables. |
| Poser | Catalogue **B** : après les blocs, les composants de chaque bibliothèque (dernière version de chacun) puis ceux propres au document, tous trouvables par la recherche. Un clic sur la page les pose. Les blocs compacts sont numérotés (`r1`, `a2`…). |
| Régler | Section **Composant** du panneau : un champ par paramètre. L'instance est recalculée sur place : position, nom d'instance et **fils accrochés** sont conservés, car les identifiants de ports viennent des noms de la définition. |
| Sélection → composant | Clic droit ▸ **Créer un composant…** : nom, puis bibliothèque personnelle, d'espace de travail ou « ce document seulement ». Les textes (zones de texte, étiquettes de formes, titres de blocs) deviennent des **paramètres**. Les objets sont ramenés au coin de la sélection, et les fils internes figés. La sélection est remplacée par l'instance, à la même place. |
| Embarqué | Le document garde une **copie** de chaque définition qu'il utilise (`components["id@version"]`). Il s'ouvre et s'exporte ailleurs **sans la bibliothèque**. Les copies inutilisées sont retirées. |
| Versions | Recréer un composant en « nouvelle version de… » le passe en v2, v3… Quand une bibliothèque contient une version plus récente que la copie du document, un **bandeau** le signale : « Mettre à jour » passe les instances à la nouvelle version en gardant leurs paramètres. |
| Modifier un composant | **Dissocier** : l'instance redevient ses objets, modifiables, avec les valeurs de ses paramètres. On les modifie, puis « Créer un composant » en « nouvelle version de… » : les autres instances du document passent à cette version. |
| Modèles de documents | Commande **SPEC : Nouveau document depuis un modèle**, aussi au clic droit sur un dossier. **Fiche de module** : description, schéma d'interface, entrées / sorties, registres. **Rapport d'architecture** : 3 pages, contexte, schéma bloc avec fils, révisions. **Spécification de machine à états** : états, transitions, boucle, tableau. |
| Divers | Commande **SPEC : Ouvrir la bibliothèque personnelle** (le fichier JSON). |

## Décisions et écarts avec la conception

- **Éditeur de composant.** La conception prévoyait un canevas dédié. Je l'ai remplacé par une **édition sur
  place** : Dissocier, modifier, puis Créer en nouvelle version. On garde ainsi tous les outils de l'éditeur
  (formes, blocs, fils, tableaux) sans en dupliquer aucun, et le cycle de versions est explicite. Un éditeur dédié
  reste possible plus tard sur cette base.
- **Instances autonomes.** Une instance enregistre son résultat résolu : les props du bloc, ou les objets du
  composite. Comme les fils de J6, son rendu ne dépend que d'elle-même : écran, vignettes, PDF et cache n'ont rien de
  spécifique. La définition embarquée ne sert qu'aux paramètres et aux mises à jour.
- **Deux gabarits.** `block` : un bloc fonctionnel dont les ports se raccordent. `composite` : n'importe quels
  objets, de type `instance`, rendus comme un seul objet. Les chemins de chaque objet sont transformés dans le
  repère de l'instance ; c'est exact, car tous les tracés de SPEC sont en M/L/C/Z absolus.
- **Ports d'un composite.** On s'y raccorde par ses **bords** (ancres de J6). La conception évoquait des « ancres
  libres devenues ports » ; ce n'est pas fait.

## Fichiers

- `src/core/library/library.ts` : définitions, liaisons, résolution, instanciation, sélection → composant,
  versions, validation.
- `src/core/library/docTemplates.ts` : modèles de documents.
- `library/builtin.speclib.json` : bibliothèque intégrée, embarquée dans le `.vsix`.
- `src/host/library.ts` : lecture, surveillance et écriture des bibliothèques. `editorProvider.ts` et
  `extension.ts` : messages `library` / `saveComponent` et commandes.
- `src/webview/components.ts` : catalogue, fenêtre « Créer un composant », section du panneau. `main.ts` :
  création, paramètres, mise à jour, dissociation, bandeau.
- `tools/samples/doc-templates-sample.ts` : les trois modèles de documents, écrits dans `out/modele-*.pdf`.

## Vérifications

- **Tests** : 211 réussis, dont 10 sur la bibliothèque :
  - validité de la bibliothèque intégrée ;
  - liaisons, et refus d'évaluer autre chose que les expressions prévues ;
  - fils accrochés conservés quand un paramètre change ;
  - rendu d'un composite ;
  - sélection → composant ;
  - **réutilisation dans un second document, relu sans bibliothèque** ;
  - versions et mise à jour, fichier de bibliothèque, validation, et les trois modèles de documents.
- **Banc d'essai**, qui simule l'hôte (bibliothèques intégrée et personnelle, enregistrement, second document) :
  1. FIFO paramétrable posée ; largeur passée à 16, le sous-titre et les bus suivent.
  2. Un rectangle étiqueté et une note devenus composant (« Créer un composant… »), à la même place, enregistré
     dans la bibliothèque personnelle.
  3. **Second document**, vide : le composant y apparaît dans le catalogue ; posé, sa définition est copiée, et son
     paramètre est changé (« Thermocouple K »).
  4. Une v2 publiée dans la bibliothèque : le bandeau et le bouton apparaissent ; la mise à jour garde le
     paramètre.
  5. Dissocier : on retrouve les objets avec leurs valeurs, et la copie inutilisée disparaît.

## Ce qui n'a pas été vérifié

Le côté **VS Code** de la bibliothèque compile et passe dans le `.vsix`, mais je ne l'ai **pas exécuté dans VS Code**,
faute d'environnement de test d'extension ici. Sont concernés :
- l'écriture des fichiers personnels et d'espace de travail ;
- la surveillance des fichiers ;
- les commandes de la palette.

Le banc d'essai simule ces échanges avec exactement les mêmes messages. À vérifier à l'installation du `.vsix` :
créer un composant dans un document, puis le poser dans un autre.

## Limites connues

- Un composite n'a pas de ports nommés : on s'y raccorde par ses bords.
- Un texte tourné à l'intérieur d'un composite garde une ligne de base horizontale.
- Modifier les ports d'un bloc de composant dans le panneau les écarte de la définition : le prochain changement de
  paramètre les remet. Il vaut mieux « Dissocier » d'abord.
- Supprimer la sélection transformée en composant supprime aussi les fils qui la reliaient à des objets extérieurs.
