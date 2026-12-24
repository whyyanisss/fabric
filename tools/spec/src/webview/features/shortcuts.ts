/** Contenu de l'aide-mémoire, et sa recherche. Sans DOM : testé sous Node. */

export interface Topic {
  name: string;
  /** Types d'objets : choisis, l'aide s'ouvre sur ce thème. */
  types?: string[];
  rows: [keys: string, action: string][];
}

export const TOPICS: Topic[] = [
  { name: "Clavier", rows: [
    ["Ctrl+↑", "Tout quitter, curseur dans la barre"],
    ["← ↑ ↓ →", "D'une commande à sa voisine"],
    ["Entrée", "Activer la commande"],
    ["Ctrl+← ↑ ↓ →", "Barre, panneaux, page"],
    ["Ctrl+Maj+← ↓ →", "De même, un objet étant choisi"],
    ["Échap", "Revenir à la page, désélectionner"],
    ["Alt", "Maintenu : la lettre de chaque commande"],
    ["Alt+← →", "Lieu précédent, suivant"],
    ["Ctrl+K", "Commandes et autres documents"],
    ["Ctrl+J", "Mur du cours, et retour à mes notes"],
    ["Ctrl+Espace", "Tâches"],
    ["Ctrl+Z", "Annuler"],
    ["Ctrl+Y", "Rétablir"],
    ["?", "Aide-mémoire"]
  ] },
  { name: "Créer", rows: [
    ["/", "Commandes et dossiers du cours, là où est la souris"],
    ["A", "N'importe quel objet, par son nom"],
    ["A  tableau 4x3", "Rempli : tableau 4x3 Nom, Rôle"],
    ["A  registre 32", "registre 32 opcode:6 rs:5"],
    ["A  pc > imem > alu", "Une suite reliée"],
    ["A  fsm IDLE RUN", "Une machine à états"],
    ["A  chrono clk req", "Un chronogramme"],
    ["V", "Sélection"],
    ["T", "Texte"],
    ["R", "Rectangle"],
    ["O", "Ellipse"],
    ["L", "Trait"],
    ["D", "Flèche"],
    ["N", "Note"],
    ["B", "Blocs"],
    ["C", "Fil"],
    ["S", "État (Maj : final)"],
    ["G", "Tableau"],
    ["K", "Code"],
    ["M", "Formule"],
    ["W", "Chronogramme"],
    ["F", "Champs de bits"]
  ] },
  { name: "Sélection", rows: [
    ["Clic", "Choisir (Maj : ajouter)"],
    ["Glisser", "Choisir par zone"],
    ["Tab", "Objet suivant"],
    ["Ctrl+A", "Tout"],
    ["Ctrl+Maj+A", "Tous ceux du même genre"],
    ["← ↑ ↓ →", "Déplacer d'un pas de grille"],
    ["Maj+← ↑ ↓ →", "Déplacer de 10 pas"],
    ["Alt+← ↑ ↓ →", "Déplacer de 0,1 mm"],
    ["Alt+glisser", "Copier en déplaçant"],
    ["Entrée", "Éditer"],
    ["Suppr", "Supprimer"],
    ["Clic droit", "Toutes les actions (Maj+F10)"]
  ] },
  { name: "Organiser", rows: [
    ["Ctrl+Entrée", "Ouvrir de l'espace sous la souris"],
    ["Ctrl+Maj+Entrée", "Refermer l'espace, ramener la suite"],
    ["Ctrl+C  X  V", "Copier, couper, coller sous la souris"],
    ["Ctrl+D", "Dupliquer"],
    ["Ctrl+Alt+C  V", "Copier, coller le style"],
    ["Ctrl+G", "Grouper (Maj : dégrouper)"],
    ["Ctrl+L", "Verrouiller"],
    ["Ctrl+]", "Avancer (Maj : tout devant)"],
    ["Ctrl+[", "Reculer (Maj : tout derrière)"]
  ] },
  { name: "Texte", types: ["text"], rows: [
    ["Double-clic", "Écrire (ou Entrée)"],
    ["Ctrl+↑", "Quitter la saisie"],
    ["/", "Titres, listes, blocs de cours, formule"],
    ["/mux 4", "L'objet décrit, dans le texte"],
    ["[[  /lien", "Citer un titre, une figure, un autre cours, une adresse"],
    ["Clic", "Sur un lien : y aller"],
    ["Ctrl+B  I  U", "Gras, italique, souligné"],
    ["Ctrl+Maj+H  X", "Surligné, barré"],
    ["Ctrl+.", "Exposant"],
    ["Ctrl+,", "Indice"],
    ["Ctrl+Maj+.  ,", "Agrandir, réduire"],
    ["Ctrl+Alt+1  2  3", "Titres (0 : paragraphe)"],
    ["Ctrl+Maj+8  7", "Liste à puces, numérotée"],
    ["Ctrl+\\", "Effacer la mise en forme"],
    ["Ctrl+L", "Choisir la ligne, puis la suivante"],
    ["Tab", "Taquet suivant (après « -> » : →)"],
    ["Ctrl+Entrée", "Sortir d'un théorème, d'une remarque"]
  ] },
  { name: "Importer", rows: [
    ["/archi", "Dans un texte : le dossier du cours"],
    ["→  ←", "Entrer, remonter"],
    ["Taper", "Chercher un fichier, ou dans le texte des PDF"],
    ["5-7, 12", "Dans un PDF : choisir ces pages"],
    ["Espace", "Choisir la page (Maj+flèches : à la suite)"],
    ["Entrée", "Importer"],
    ["Ctrl+Entrée", "Importer le PDF entier"]
  ] },
  { name: "Schéma", types: ["block", "connector", "state", "shape"], rows: [
    ["Ctrl+→", "Poser et relier le suivant : taper son nom"],
    ["Ctrl+←", "Celui qui l'alimente, l'état à gauche"],
    ["Ctrl+↓", "Une branche en dessous"],
    ["mux 4  reg 32 pc", "Dans le nom : le bloc tout fait"],
    ["Nom déjà pris", "Relier à cet objet"],
    ["Double-clic", "Renommer, écrire dedans"],
    ["Double-clic, port", "Renommer le port (Tab : suivant)"],
    ["Glisser, port", "Tirer un fil"],
    ["Alt+glisser, port", "Déplacer le port, changer de côté"],
    ["+", "Au bord d'un bloc : ajouter un port"],
    ["R", "Composant : tourner de 90°"],
    ["X", "Composant : inverser les bornes"]
  ] },
  { name: "Tableau", types: ["table"], rows: [
    ["Glisser", "Choisir des cases"],
    ["Taper", "Remplacer le contenu de la case"],
    ["Entrée", "Modifier la case, puis la quitter"],
    ["Maj+Entrée", "Aller à la ligne dans la case"],
    ["Tab", "Case suivante"],
    ["Ctrl+B  I", "Gras, italique"],
    ["Double-clic, bord", "Colonne à la largeur du contenu"],
    ["Ctrl+C  V", "Échanger avec un tableur"],
    ["Clic droit", "Titre, note, fusion, tri, graphique"]
  ] },
  { name: "Formule", types: ["math"], rows: [
    ["Double-clic", "Écrire dedans (ou Entrée)"],
    ["/  ^  _", "Fraction, exposant, indice"],
    ["sqrt  pi  sum  int", "Deviennent √ π ∑ ∫"],
    ["<=  ->", "Deviennent ≤ →"],
    ["\\", "Commande TeX"],
    ["Tab", "Case suivante"],
    ["Maj+Entrée", "Nouvelle ligne, alignée"],
    ["Entrée", "Terminer"]
  ] },
  { name: "Bits", types: ["bitfield"], rows: [
    ["Clic", "Choisir une case"],
    ["Entrée", "La nommer (Tab : suivante)"],
    ["Alt+clic", "Couper à cet endroit"],
    ["Double-clic, bord", "Fusionner"],
    ["Suppr", "Réserver"]
  ] },
  { name: "Document", rows: [
    ["Ctrl+S", "Enregistrer (Maj : sous un autre nom)"],
    ["Ctrl+N", "Nouveau"],
    ["Ctrl+O", "Ouvrir"],
    ["Ctrl+F", "Rechercher (F3 : suivant)"],
    ["Ctrl+H", "Remplacer"],
    ["F5", "Présenter"],
    ["Glisser un PDF", "Le reprendre en textes et figures"],
    ["Alt+↑ ↓", "Panneau des pages : déplacer la page"],
    ["F2", "Panneau des pages : renommer"]
  ] },
  { name: "Vue", rows: [
    ["Ctrl+molette", "Zoomer"],
    ["Ctrl+0", "Taille réelle"],
    ["Ctrl+1", "Page entière"],
    ["Ctrl+2", "Largeur de la page"],
    ["Espace+glisser", "Déplacer la vue"],
    ["Page préc.  suiv.", "Changer de page"],
    ["Ctrl+Début  Fin", "Première, dernière page"]
  ] }
];

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Lignes qui contiennent tous les mots cherchés (touches, action ou thème), groupées par thème. */
export function searchTopics(query: string, topics: Topic[] = TOPICS): Topic[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return topics
    .map(t => ({ ...t, rows: t.rows.filter(([k, a]) => { const s = plain(`${t.name} ${k} ${a}`); return words.every(w => s.includes(w)); }) }))
    .filter(t => t.rows.length > 0);
}
