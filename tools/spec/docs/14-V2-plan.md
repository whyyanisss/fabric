# SPEC V2 : plan

La V1 (J0 à J13) sait faire un document technique complet : texte, blocs, fils, machines à états, tableaux, bibliothèque,
export, pages modèles et import Verilog. La V2 vise trois choses : **fiabilité**, **électronique numérique** et
**confort**.

## Jalons

| Jalon | Contenu | Critère de validation |
|---|---|---|
| **J14 : Fiabilité** | Tests automatiques dans un vrai VS Code (ouvrir, éditer, exporter, bibliothèque, Verilog, polices). Enregistrement incrémental (aujourd'hui 60 à 80 ms par action sur 2 000 objets). Journal d'erreurs. | Suite VS Code verte ; moins de 16 ms par action sur 2 000 objets |
| **J15 : Images et styles** ✅ (reste : recadrage, styles nommés) | Images (PNG, JPG, SVG) collées ou glissées, recadrage. Police, taille et couleur par zone de texte. Styles nommés (titre, note, avertissement). | Une fiche technique avec logo, photo et deux polices, identique à l'écran et en PDF |
| **J16 : Chronogrammes** ✅ (reste : flèches de causalité, annotations) | Objet chronogramme : horloges, signaux, bus avec valeurs, flèches de causalité, annotations. Import WaveDrom (JSON). | Le chronogramme d'une transaction AXI-Stream recopié depuis WaveDrom |
| **J17 : Hiérarchie Verilog** | Les instanciations d'un module deviennent un schéma : un bloc par sous-module, fils tirés d'après les connexions, routage automatique. Navigation vers le sous-module. | Le schéma de premier niveau d'un projet de 5 modules, généré et resynchronisable |
| **J18 : Machines à états complètes** | Sorties de Moore et de Mealy lues dans le code. Tableau des transitions. Génération d'un squelette Verilog depuis le diagramme. | Aller-retour diagramme → Verilog → diagramme sans perte |
| **J19 : Mise en page fluide** | Les objets sous un tableau ou un texte qui grandit sont poussés vers le bas. Suite d'un tableau modifiable sur sa page. Ancrage d'une légende sous sa figure. | Ajouter 20 lignes à un tableau décale la suite de la page sans chevauchement |
| **J20 : Autres formats** | Export HTML (un fichier), Markdown + images, Word (.docx). Import Markdown. | Le rapport de démonstration lisible dans Word et sur un site |
| **J21 : Publication** | Interface en anglais, guide utilisateur, exemples, publication sur le Marketplace VS Code. | Extension installable depuis le Marketplace |

## Ordre proposé

1. **J14** d'abord. Une partie de la V1 n'a encore jamais tourné dans un vrai VS Code : bibliothèque, exports, Verilog
   et polices.
2. **J16 et J17** ensuite : ce sont eux qui distinguent SPEC des outils de dessin généralistes pour un projet en
   Verilog.
3. **J15, J18 et J19** au fil des besoins des rapports.
4. **J20 et J21** pour finir.

## Hors V2

- Édition à plusieurs en temps réel.
- Simulation.
- Thème sombre : le format clair reste la règle pour l'impression ; à rediscuter après J21.
