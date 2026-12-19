# File Marks + Aligne

## Marques

Clic droit sur un fichier ou un dossier de l'Explorateur → **Marquer** :

| Marque | Icône | Couleur du nom |
|---|---|---|
| Ne pas toucher | ⛔ | orange |
| À modifier | ✎ | bleu |
| À vérifier | ? | violet |
| OK | ✓ | vert |
| En cours | … | jaune |
| Important | ★ | magenta |
| Plus tard | ⏸ | gris |

Rien n’est déplacé ni verrouillé : c’est uniquement visuel. Si le fichier a une erreur ou un avertissement, la couleur de VS Code (rouge, jaune) prend le dessus sur la marque.
Les couleurs se changent dans `workbench.colorCustomizations` (`fileMarks.ok`, etc.).

- Un dossier marqué transmet sa marque à son contenu ; la marque d'un fichier est prioritaire.
- Les marques sont enregistrées dans `.vscode/file-marks.json` (à versionner pour les partager).
- Un renommage ou une suppression fait hors de VS Code n'est pas suivi.

## Aligner (C et C++)

Clic droit dans un fichier C ou C++ → **Aligner** (ou `Ctrl+Shift+P` → Aligner). Agit sur la sélection, sinon sur
tout le fichier. `Ctrl+Z` annule.

```cpp
      static       std::vector<Cell*>&     getAllCells  ();
                                          ~Cell         ();
      inline const std::string&            getName      () const;
```

- Aligne les déclarations de fonctions, les attributs et les définitions d'une seule ligne.
- `*` et `&` sont collés au type (`Term*   term_;`).
- Ne change que des espaces. Le contenu des parenthèses, les corps de fonction, les commentaires, les lignes
  `friend` et les déclarations sur plusieurs lignes restent tels quels.
- Si `editor.formatOnSave` est actif pour le C++, le formateur de VS Code peut défaire l'alignement à
  l'enregistrement.

## Vue Classe (C et C++)

L'icône **Classe**, dans la colonne de gauche, liste les attributs et les méthodes de la classe de l'onglet actif.
Depuis `Cell.cpp`, la vue lit `Cell.h` (même nom, même dossier). Un clic mène à la déclaration.

`+` public, `#` protected, `-` private. La vue se met à jour au changement d'onglet et pendant la frappe.
