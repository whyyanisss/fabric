# Changelog

## 1.1.0
- L'extension reprend le nom Venturi.
- Déclarer des signaux : tableau (Ctrl+Alt+D dans un fichier Verilog) qui insère d'un coup les input, output, wire et reg.
- Nouvelle icône.

## 1.0.0
- Renommage de l’extension en Thesis.
- Conservation de la compatibilité avec les fichiers `*.venturi.json` existants.

# 1.0.0

- Extraction de bits multi-sorties avec plages indépendantes, presets et barre de bits.
- Paramètres `parameter` / `localparam`, expressions entières et `$clog2`.
- Propagation des paramètres dans les ports, valeurs, resets, décalages, profondeurs et sous-schémas.
- Configurations de simulation avec surcharges de paramètres Icarus.
- Blocs extension, réplication et inversion de l'ordre des bits.
- Options signé pour comparateur, multiplicateur et décaleur.
- Migration automatique des anciens slices et passage du format de schéma en version 2.
