# Cahier des charges — Elastic Search (Fabric)

Version 2 · 13/12/2026

## 1. Besoin

Un étudiant ou diplômé du parcours **SESI** (Systèmes Électroniques et Systèmes Informatiques, master informatique de
Sorbonne Université) veut trouver un stage de M2 ou un CDI junior sans ouvrir dix sites, lire chaque annonce, et savoir
vite : *est-ce pour moi, qu'est-ce qui me manque, où en est ma candidature ?*

Défauts de la version 1 : aucun paramétrage SESI, texte des annonces absent, recherche pauvre.

## 2. Référence SESI

Source : page officielle du parcours (mise à jour du 17/11/2024).

| Profil | Contenu | UE propres |
|---|---|---|
| A — architectures multi-cœurs, OS, applications | co-conception, OS embarqués, calcul parallèle | NOYAU, PSCR, PNL, AR, ARES, MULTI, SMC, PBD-HLS |
| S — systèmes électroniques et programmables | FPGA, coprocesseurs, SoC, cartes | FPGA, ESA, SIGNAL, IMSE, MOCCA, PBD-HLS |
| C — circuits hétérogènes | circuits numériques et analogiques, outils | ESA, ECFA, COCAA, MOCCA, COMNUM |

Communes : ARCHI, VLSI, MOBJ, PPSE, IOC, PSESI, MASSOC, DSP, PACC, HOTOP.
Métiers visés : logiciel embarqué, conception de systèmes, architecture matérielle, circuits intégrés, recherche.

## 3. Exigences

- N0. « Actualiser » scanne un annuaire d'employeurs sur les plateformes à API publique (SmartRecruiters, Lever, Ashby,
  Recruitee). Les sites qui bloquent les robots ne sont pas contournés.

### 3.1 Paramétrage du profil
- P1. Choisir ses UE (cases), ou un profil A / S / C qui les coche.
- P2. Ajouter des compétences hors UE ; choisir les régions préférées et le contrat cherché.
- P3. Profil enregistré avec la liste. Valeurs de départ, pour un sortant côté matériel : les UE des profils S et C,
  plus NOYAU.
- P4. Cœur de cible au choix : **circuits, FPGA, SoC** (défaut), logiciel embarqué, ou les deux. Les offres hors axe
  sont notées plus bas, et un filtre « Axe » les sépare.

### 3.2 Adéquation
- A1. Note sur 100 pour chaque offre, expliquée : compétences demandées que j'ai (et par quelle UE), compétences
  qui me manquent (et l'UE qui les enseigne, s'il y en a une).
- A2. Profils SESI (A, S, C) auxquels l'offre correspond, filtrables.
- A4. Mobilité : par défaut aucune région n'est préférée, toutes les régions françaises sont distinguées.
- A3. Expérience demandée lue dans le texte ; « accessible junior » = pas d'intitulé senior et moins de 3 ans demandés.

### 3.3 Annonces
- N1. Le texte de l'annonce s'affiche dans l'outil, avec les mots cherchés et les compétences surlignés.
- N2. Bouton « Actualiser » : récupère les offres et leur texte depuis les API publiques d'employeurs
  (SmartRecruiters : Alten, Scalian, Assystem, Bosch ; Lever : Alice & Bob), sans compte ni clé.
- N3. Une offre sans texte le dit, propose le lien et une zone où coller l'annonce.
- N4. Une nouvelle actualisation n'efface ni le suivi ni les notes, et signale les nouveautés.

### 3.4 Recherche
- R1. Plein texte avec classement, sans accents, synonymes fr / en, une faute de frappe tolérée.
- R2. `"expression exacte"`, `-exclu`, `entreprise:`, `lieu:`, `contrat:`, `ue:`, `competence:`.
- R3. Recherches prêtes (stage FPGA, noyau Linux, CDI embarqué, ASIC, analogique/RF) et recherches enregistrables.
- R4. Tri par adéquation, pertinence ou date. Filtres avec compteurs.

### 3.5 Simplification
- S1. Suivi au clavier : `i` intéressé, `p` postulé, `x` masquer.
- S2. Date de candidature notée ; « à relancer » après 10 jours sans nouvelle.
- S3. Brouillon de message de candidature à copier, tiré des compétences communes. Rien n'est envoyé par l'outil.
- S4. Liens directs vers les employeurs SESI sans API (CEA, Thales, NXP, STMicroelectronics, LIP6) et les sites
  généralistes.

## 4. Contraintes
- Outil Fabric : TypeScript sans dépendance ajoutée, document `.jobs.json` dans `data/elastic/` (hors dépôt).
- Réseau : seulement à la demande (« Actualiser »), requêtes de lecture, aucune donnée du profil envoyée.
- Les fichiers de la version 1 s'ouvrent sans perte.

## 5. Recette
Tests automatiques : note et explication, expérience demandée, syntaxe de recherche, lecture des API, fusion, ancien
format. Essai dans le navigateur : actualiser, chercher, lire une annonce, changer un suivi, recharger.

## 6. Hors périmètre (plus tard)
API France Travail (demande des clés personnelles), sites sans API publique (CEA, Thales, NXP : liens seulement),
envoi automatique de candidatures.
