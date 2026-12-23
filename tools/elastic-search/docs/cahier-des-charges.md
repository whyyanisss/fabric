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
  Recruitee, Teamtailor, Greenhouse, Phenom, Oracle Recruiting, Workday, Eightfold, Talentsoft), plus les entreprises
  suivies dont la page emploi est sur l'une des sept premières (plateforme reconnue d'après l'adresse). Les plateformes
  sont lues en parallèle ; « Arrêter » interrompt le scan et garde ce qui est lu. Les sites qui bloquent les robots
  (Safran) ne sont pas contournés ; une limitation de débit (429, Workday) est respectée : attente jusqu'à une minute
  et demie, puis la suite au prochain scan, sans perdre ce qui est déjà listé. Les sites sans CORS sont lus par
  Fabric (`http_fetch`), limité aux hôtes de `src-tauri/job-hosts.json`.
- N0b. Entonnoir : un intitulé du métier (FPGA, embarqué, hyperfréquence, IVVQ…) fait lire l'annonce ; un intitulé
  général (« Ingénieur R&D », « Stage - Détection et pistage ») aussi, sauf métier sans rapport (mécanique, data,
  web, achats…), mais l'offre n'est gardée que si le texte cite une compétence propre au parcours (le C seul ne suffit
  pas). Les annonces lues puis écartées sont retenues dans le fichier et pas relues, tant que ces règles ne changent
  pas (`FILTER_VERSION`). Le bilan d'actualisation dit quels employeurs apportent le plus.

### 3.1 Paramétrage du profil
- P1. Choisir ses UE (cases), ou un profil A / S / C qui les coche.
- P2. Ajouter des compétences hors UE ; choisir les régions préférées et le contrat cherché (stage, alternance, VIE,
  thèse, CDI, CDD) ; signature, disponibilité, liens et projet phare (circuits / embarqué) pour les messages.
  Un nouveau profil coche les compétences de base (Python, Git, Verilog, scripts) ; une compétence « manquante »
  s'ajoute au profil d'un clic.
- P3. Profil enregistré avec la liste. Valeurs de départ, pour un sortant côté matériel : les UE des profils S et C,
  plus NOYAU.
- P4. Cœur de cible au choix : **circuits, FPGA, SoC** (défaut), logiciel embarqué, ou les deux. Les offres hors axe
  sont notées plus bas, et un filtre « Axe » les sépare.

### 3.2 Adéquation
- A1. Note sur 100 pour chaque offre, expliquée : compétences demandées que j'ai (et par quelle UE), compétences
  qui me manquent (et l'UE qui les enseigne, s'il y en a une).
- A2. Profils SESI (A, S, C) auxquels l'offre correspond, filtrables.
- A4. Mobilité : par défaut aucune région n'est préférée, toutes les régions françaises sont distinguées.
- A3. Expérience demandée lue dans le texte (français et anglais, la plus faible des mentions) ; « accessible junior » =
  pas d'intitulé senior et moins de 3 ans demandés, ou débutants / jeunes diplômés acceptés.
- A5. La présentation de l'entreprise n'entre pas dans la note ; une compétence citée « un plus » compte moitié moins ;
  une offre sans texte a une note neutre (25, plus ce qu'en dit le titre, contrat et région), plafonnée à 60 et
  signalée « estimée » ; « Compléter en collant le texte » la complète sans créer de doublon.
- A6. Lecture rapide sur la fiche : compétences exigées ✓ / ✗ et « un plus », conditions lues dans l'annonce (durée et
  début de stage, gratification ou salaire, télétravail, embauche possible).

### 3.3 Annonces
- N1. Le texte de l'annonce s'affiche dans l'outil, avec les mots cherchés et les compétences surlignés.
- N2. Bouton « Actualiser » : récupère les offres et leur texte depuis les API publiques d'employeurs
  (SmartRecruiters : Alten, Scalian, Assystem, Bosch, Talan ; Lever : Alice & Bob ; Recruitee : Quobly, Vertical
  Compute ; Teamtailor : Prophesee, Dolphin Design, Pasqal, Ateme, SiPearl, Exotrail, IQM, HyPrSpace ; Phenom :
  Thales, RTX ; Oracle : Texas Instruments ; Workday : Airbus, NXP, Analog Devices ; Eightfold : STMicroelectronics,
  Infineon, Qualcomm ; Talentsoft : CEA), sans compte ni clé.
- N3. Une offre sans texte le dit, propose le lien et une zone où coller l'annonce.
- N4. Une nouvelle actualisation n'efface ni le suivi ni les notes, et signale les nouveautés. Une offre déjà connue
  reçoit les champs qui lui manquaient (texte, lien…) ; une offre absente d'un scan complet de sa source est marquée
  « plus en ligne ».

### 3.4 Recherche
- R1. Plein texte avec classement, sans accents, synonymes fr / en, une faute de frappe tolérée.
- R2. `"expression exacte"`, `-exclu` (mots entiers), `a OR b` / `a|b`, `entreprise:`, `lieu:`, `contrat:`, `ue:`,
  `competence:`, `domaine:`, `statut:`, `source:`. Aide sous la barre : opérateurs, puis valeurs du champ tapé.
- R3. Recherches prêtes (stage FPGA, noyau Linux, CDI embarqué, ASIC, analogique/RF) et recherches enregistrables.
- R4. Au-dessus de la liste : mode Stage / CDI / Tout (ouvert sur le contrat du profil s'il n'y en a qu'un), tri, et
  niveau (jeune diplômé, jusqu'à 2 ans, jusqu'à 3 ans, tout). Filtres type d'employeur (client final, labo, ESN,
  start-up) et fraîcheur ; badge « ancienne » au-delà de deux mois ; même poste dans plusieurs villes : une carte. Filtres avec
  compteurs. Liste construite par paquets de 150, la suite en défilant.

### 3.5 Simplification
- S1. Suivi au clavier : `i` intéressé, `p` postulé, `x` masquer (annulable, Ctrl+Z), `c` copier le message.
  Entrée dans la recherche ouvre la première offre.
- S2. Date de candidature notée ; « à relancer » après 10 jours sans nouvelle.
- S3. Brouillon de message de candidature à relire et retoucher, en français ou en anglais (langue de l'annonce par
  défaut), tiré des compétences communes. Rien n'est envoyé par l'outil.
- S5. Candidatures : historique, notes modifiables dans le tableau, export CSV (tableur) et Markdown, tableau de bord
  (envoyées sur 7 jours, taux de réponse, prochaine échéance), liste de contrôle avant l'envoi, étapes d'entretien
  (appel RH, test, technique, manager, proposition), CV étiquetés et repris d'une offre du même axe.
- S6. Relances : pastille sur l'onglet Candidatures, message de relance FR / EN, prochaine relance à +7 jours une fois
  copié.
- S7. Écarter une entreprise : ses offres sont masquées (annulable), ses prochaines arrivent masquées. « x » masque
  aussi les doublons.
- S8. Stage : fiche sujet Markdown pour le responsable du M2 (conditions, compétences et UE mobilisées, sujet).
- S4. Liens directs vers les employeurs SESI (dont ceux sans API : Safran, LIP6…) et les sites
  généralistes.

## 4. Contraintes
- Outil Fabric : TypeScript sans dépendance ajoutée, document `.jobs.json` dans `data/elastic/` (hors dépôt).
- Réseau : seulement à la demande (« Actualiser »), requêtes de lecture, aucune donnée du profil envoyée.
- Les fichiers de la version 1 s'ouvrent sans perte.

## 5. Recette
Tests automatiques : note et explication, expérience demandée, syntaxe de recherche, lecture des API, fusion, ancien
format, contrats et lieux, offres expirées, annulation, collage, export, aide de recherche, type d'employeur,
doublons, fraîcheur, niveaux, offres sans texte, conditions, messages et relances, fiche sujet. Essai dans le navigateur : actualiser, chercher, lire une annonce, changer un suivi, recharger.

## 6. Hors périmètre (plus tard)
API France Travail (demande des clés personnelles), sites qui refusent les robots (Safran : lien seulement),
envoi automatique de candidatures.
