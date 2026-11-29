# J2 — Système de pages : compte rendu

**Critère du jalon :** 50 pages fluides, réordonner et dupliquer. **Atteint.**

## Ce que fait J2

| Fonction | Comment |
|---|---|
| Panneau « Pages » | Vignettes réelles : même scène que la page, dessinée en réduction. La page courante est surlignée. Le panneau se masque avec ☰. |
| Réordonner | Glisser une vignette, ou Alt+↑/↓, ou menu ▸ Monter/Descendre. |
| Dupliquer | Ctrl+D ou menu. La copie est profonde : nouveaux identifiants, groupes renommés, nom « (copie) ». |
| Insérer, supprimer, renommer | Menu contextuel (clic droit ou ⋯), touche Suppr, F2 ou double-clic sur le nom. La dernière page est protégée. |
| Mise en page | A3, A4, A5, Letter ou personnalisée (de 20 à 2000 mm), portrait ou paysage, marges individuelles ou identiques. Application à la page ou à toutes les pages, et choix du format des nouvelles pages. Les objets ne sont jamais déplacés : un message indique combien dépassent. |
| Grille | Affichée ou masquée ; pas de 1 à 20 mm ; magnétisme enregistré (utilisé au jalon J3). |
| Navigation | Page préc. / Page suiv. ; Ctrl+Début / Ctrl+Fin ; numéro de page éditable dans la barre d'état. |
| Zoom | De 10 à 400 %. Ctrl+1 : page entière ; Ctrl+2 : largeur ; Ctrl+0 : taille réelle ; Ctrl+molette autour du pointeur. |
| Annuler / rétablir | Ctrl+Z, Ctrl+Y ou les boutons ↶ ↷. Chaque action est une étape (provisoire : historique par instantanés, remplacé par un historique d'opérations au jalon J3). |

## Architecture

- **Opérations de pages pures** (`core/model/pageOps.ts`). Après chaque opération, le document reste valide ; les tests le
  vérifient avec `validateDocument`.
- **Espace de travail virtualisé** (`webview/workspace.ts`). Toutes les feuilles existent à leur vraie taille, donc la
  barre de défilement est exacte. Seules celles proches de la vue reçoivent leur contenu. Un contenu n'est reconstruit
  que si sa signature change.
- **Scènes mémorisées** (`webview/sceneCache.ts`), partagées entre les pages et les vignettes : défiler ou zoomer ne relance
  jamais la mise en page du texte.

## Mesures (50 pages, A4 et A3 alternées, texte d'essai complet sur chaque page)

| Mesure | Résultat |
|---|---|
| Ouverture du document | 66 ms |
| Défilement de bout en bout, travail par position (`refresh`) | médiane 2,3 ms · p95 4 ms · max 9,9 ms (première mise en page d'une page) |
| Défilement avec scènes déjà mémorisées | médiane 2,2 ms · max 5,4 ms |
| Pages dont le contenu est monté à un instant donné | 1 à 2 sur 50 |
| Modification d'une page | 4,6 ms |
| Changement de zoom | environ 70 ms |
| Fidélité du texte (J1) après la refonte | 0 écart (122 + 829 lignes en rendu statique, 381 dans l'éditeur réel) ; ligne de base 0,01 mm |

## Défauts trouvés et corrigés pendant les tests

1. **Vignettes noires.** Le rectangle de sélection des objets n'était transparent que sur les pages.
2. **Deux actions rapprochées (moins de 200 ms) fusionnées en une seule étape d'annulation.** Une suppression qui suivait
   une duplication était alors annulée avec elle. Désormais, chaque action est une étape.
3. **Historique tronqué après un « annuler ».** Cela se produisait quand le fichier ouvert avait une mise en forme JSON
   différente (écrit à la main ou par un autre outil). L'historique compare maintenant la forme canonique.
4. **Glisser très rapide pris pour un clic.** Un relâchement loin du départ est maintenant un déplacement, même sans
   événement de mouvement intermédiaire.

## Limites connues

- **Contenu hors page rogné sans indice visuel.** Le contenu qui dépasse de la feuille est rogné comme à l'export, et seul
  un message le signale. Un indicateur visuel est prévu au jalon J3.
- **Hauteur des zones de texte non recalculée à l'ouverture.** Elle est mise à jour à chaque édition. Si les styles
  changent dans une future version, le décompte des objets qui dépassent peut être faux jusqu'à la prochaine édition.
- **Zoom continu à la molette coûteux.** Environ 70 ms par pas sur 50 pages : à optimiser par une mise à l'échelle CSS
  pendant le geste.
- **Planches** (canevas sans limite pour les grands schémas) : prévues dans la conception, pas encore implémentées.
