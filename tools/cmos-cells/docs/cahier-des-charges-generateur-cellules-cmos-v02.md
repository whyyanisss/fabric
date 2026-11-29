# Cahier des charges : générateur de cellules CMOS

**Projet :** chaîne CMOS, layout, netlist, export (Master SESI)
**Version :** 0.3
**Statut :** hypothèses tranchées (29/11/2026), sauf l'éditeur de layout (§ 8)

---

## 1. Objectif

Générer automatiquement le layout et la netlist SPICE de cellules logiques CMOS standard à partir de quelques paramètres, pour les retoucher ensuite dans l'éditeur de layout.

## 2. Périmètre

**Inclus**
- Inverseur
- NAND à N entrées (N = 2 à 4)
- NOR à N entrées (N = 2 à 4)
- Transmission gate (TGATE)

**Exclus**
- Simulation électrique
- Routage automatique entre cellules
- Vue 3D et extraction de parasites

## 3. Paramètres d'entrée

| Paramètre | Type | Défaut | Contrainte |
|---|---|---|---|
| Type de cellule | enum | INV | INV, NAND, NOR, TGATE |
| Nombre d'entrées N | entier | 2 | 2 à 4 (NAND, NOR) |
| Largeur NMOS W_n | réel | à définir | ≥ largeur minimale de la règle |
| Largeur PMOS W_p | réel | 2 × W_n | ≥ largeur minimale de la règle |
| Longueur de canal L | réel | λ min | ≥ L minimale de la techno |
| Compensation série | booléen | non | multiplie W par N pour les piles |
| Nom du sous-circuit | texte | généré | identifiant SPICE valide |
| Règles de dessin | fichier | règles démo | format JSON externe |
| Bulk NMOS / PMOS | nœud | GND / VDD | nom de nœud SPICE valide |

Unités : λ pour le layout, µm pour la netlist. La conversion λ vers µm est définie par les règles de dessin.

## 4. Sorties

1. **Layout** : liste de rectangles par couche, au format `layout-lambda` version 1, et export SVG.
2. **Netlist** : sous-circuit SPICE `.subckt` compatible ngspice et LTspice.
3. **Rapport** : nombre de transistors, W et L de chaque transistor, surface en λ², liste des erreurs DRC (vide si aucune).

## 5. Fonctions

**F1 : Topologie des transistors**
- INV : 1 NMOS et 1 PMOS.
- NAND N : N NMOS en série, N PMOS en parallèle.
- NOR N : N NMOS en parallèle, N PMOS en série.
- TGATE : 1 NMOS et 1 PMOS en parallèle, commandés par CMD et son complément.

**F2 : Placement**
- Rails VDD et GND en métal 1.
- Diffusions N+ et P+ dans le substrat et le caisson N-Well.
- Grilles en polysilicium, contacts sur chaque nœud.
- Ports A, B, … et Y étiquetés et placés au bord de la cellule.

**F3 : Dimensionnement**
- W et L attribués à chaque transistor selon l'option de compensation série.
- Les valeurs sont reportées dans la netlist et dans le rapport.

**F4 : Contrôle des règles**
- Vérification DRC après génération : largeur minimale et espacement par couche.
- Une cellule avec erreurs DRC est signalée, jamais exportée sans avertissement.

**F5 : Netlist**
- Un `.subckt` avec les ports dans l'ordre : entrées, sortie, VDD, GND.
- Une ligne `M` par transistor : drain, grille, source, bulk, modèle, W, L.

**F6 : Export**
- Layout en JSON réouvrable dans l'éditeur, en SVG.
- Netlist en `.cir` ou `.spice`.
- Rapport.

**F7 : Retouche**
- Les rectangles générés sont des formes ordinaires, modifiables dans l'éditeur sans recalcul.

## 6. Critères d'acceptation

| # | Cas de test | Résultat attendu |
|---|---|---|
| T1 | INV, valeurs par défaut | 2 transistors, DRC vide |
| T2 | NAND N=2 | 4 transistors, 2 NMOS en série, 2 PMOS en parallèle |
| T3 | NOR N=3 | 6 transistors, 3 PMOS en série |
| T4 | TGATE | 2 transistors, signaux CMD et CMD_bar présents |
| T5 | W_n sous le minimum | refus avec message explicite |
| T6 | Netlist générée | ngspice la lit sans erreur de syntaxe |
| T7 | Layout exporté en JSON | réouverture dans l'éditeur, formes identiques |
| T8 | Compensation série active | W du NMOS en série égal à N × W_n |

## 7. Livrables

- Générateur couvrant les quatre types de cellules.
- Fichier de règles de dessin d'exemple.
- Jeu de tests T1 à T8 et résultats.

## 8. Décisions

1. Technologie cible : règles de démonstration en λ (type SCMOS), dans un fichier JSON externe. Un PDK réel (ex. SkyWater 130 nm) pourra être ajouté plus tard comme un autre fichier de règles.
2. Compensation série : désactivée par défaut (W_n et W_p pour tous les transistors) ; activable par la case à cocher.
3. Placement des ports : bord fixe, entrées à gauche, sortie à droite.
4. Ordre des entrées dans le sous-circuit : tel que saisi (A, B, C, D par défaut).
5. Bulk : paramétrable ; par défaut NMOS relié à GND et PMOS à VDD.

**Reste ouvert :** l'« éditeur de layout » de F7 et T7 n'existe pas encore. Il faut choisir entre un éditeur de rectangles intégré à l'outil, ou un simple aperçu avec export JSON.

## 9. Jalons

1. Règles et format de sortie figés (JSON, `.subckt`).
2. Génération de l'inverseur, puis NAND et NOR.
3. TGATE et vérification DRC.
4. Export netlist et tests T1 à T8.
