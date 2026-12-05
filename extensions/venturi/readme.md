# Venturi

Éditeur graphique de schémas numériques pour VS Code. Génération Verilog, compilation Icarus et visualisation GTKWave.

## Utilisation

1. Installe `thesis-1.0.0.vsix` dans VS Code (`Extensions: Install from VSIX...`).
2. Ouvre ou crée un schéma.
3. Ajoute les blocs, relie-les, puis génère le Verilog.
4. Compile et simule avec Icarus Verilog ; ouvre les traces avec GTKWave.

## Compatibilité

Les fichiers de schéma existants `*.venturi.json` restent reconnus. Les commandes et réglages de l’extension utilisent désormais le préfixe `thesis`.

## Dépendances

`iverilog`, `vvp` et `gtkwave` doivent être installés séparément. Leurs chemins sont configurables dans les paramètres VS Code de Venturi.
