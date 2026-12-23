import { flash } from "../app/context.ts";

/**
 * Aide intégrée (V1) :
 * - « Aide automatique » (barre d'état) : écartement des textes des fils, coupable ;
 * - aide-mémoire des gestes et raccourcis (bouton ? ou touche ?) ;
 * - aide d'une ligne dans la barre d'état selon ce qui est survolé.
 */

const AUTO_KEY = "spec.autoHelp";
let auto = (() => { try { return localStorage.getItem(AUTO_KEY) !== "off"; } catch { return true; } })();
export const autoHelp = () => auto;

export function toggleAutoHelp(el?: HTMLElement): void {
  auto = !auto;
  try { localStorage.setItem(AUTO_KEY, auto ? "on" : "off"); } catch { /* le temps de la session */ }
  syncAutoButton(el);
  flash(auto ? "Aide automatique activée : textes des fils écartés." : "Aide automatique coupée : les textes des fils ne bougent plus d'eux-mêmes.");
}

export function syncAutoButton(el: HTMLElement | null = document.getElementById("autobtn")): void {
  el?.setAttribute("aria-pressed", String(auto));
}

/* ---------- Aide-mémoire ---------- */

const SHEET: [string, [string, string][]][] = [
  ["Créer", [["V", "Sélection"], ["T", "Texte"], ["R O L D N", "Rectangle, ellipse, trait, flèche, note"], ["A", "Ajouter n'importe quel objet sous la souris (recherche)"], ["R sur un composant", "Le tourner de 90°"], ["X sur un composant", "Inverser ses bornes"], ["B", "Blocs"], ["C", "Connexion (fil)"], ["S", "État (Maj : final)"], ["G", "Tableau"], ["K", "Code"], ["M", "Formule"], ["W", "Chronogramme"], ["F", "Champs de bits"]]],
  ["Sélection", [["Clic, Maj+clic", "Choisir, ajouter"], ["Glisser sur la page", "Sélection par zone"], ["Ctrl+A", "Tout sélectionner"], ["Ctrl+Maj+A", "Tous ceux du même genre"], ["Tab", "Objet suivant"], ["Flèches (Maj)", "Déplacer de 1 mm (10 mm)"], ["Alt+glisser", "Copier en déplaçant"], ["Ctrl+Entrée (Maj)", "Ouvrir (refermer) de l'espace sous la souris"]]],
  ["Éditer sur le dessin", [["Double-clic ou Entrée", "Éditer le texte principal (texte, étiquette, cellule, code, nom de bloc, case)"], ["Double-clic sur un port", "Le renommer (Tab : port suivant)"], ["« + » sur un côté de bloc", "Ajouter un port"], ["Alt+glisser un port", "Le déplacer, ou le changer de côté"], ["Glisser depuis un port", "Tirer un fil"], ["Tab après « -> »", "Dans un texte : en faire une flèche →"], ["Ctrl+L", "Dans un texte : choisir la ligne, puis la suivante"], ["Ctrl+Entrée", "Sortir d'un théorème, d'une définition, d'une remarque"]]],
  ["Formule", [["Double-clic ou Entrée", "Écrire dans la formule, sur la page"], ["/ ^ _", "Fraction, exposant, indice"], ["sqrt pi sin sum int <= ->", "Deviennent √ π sin ∑ ∫ ≤ →"], ["Tab, flèches", "Changer de case"], ["Entrée", "Terminer (dans un tableau : ligne suivante)"], ["Maj+Entrée", "Calcul sur plusieurs lignes, aligné"], ["\\", "N'importe quelle commande TeX"]]],
  ["Barre de bits", [["Clic sur une case", "La choisir"], ["Alt+clic", "Couper à cet endroit"], ["Double-clic sur une frontière", "Fusionner"], ["Tab pendant la saisie", "Nommer la case suivante"], ["Suppr", "Réserver"]]],
  ["Tableau", [["Glisser dans le tableau", "Choisir des cases"], ["Taper sur une case choisie", "Remplacer son contenu"], ["Entrée, puis flèches", "Quitter la case, se déplacer"], ["Maj+Entrée", "Aller à la ligne dans la case"], ["Double-clic sur un bord de colonne", "Largeur à la mesure du contenu"], ["Ctrl+C / V", "Échanger les cases avec un tableur"], ["Clic droit ▸ Tableau", "Titre, note, colonnes groupées, fusion, tri"]]],
  ["Document", [["Ctrl+F / Ctrl+H", "Rechercher, remplacer partout"], ["F3 (Maj)", "Résultat suivant (précédent)"], ["F5", "Présenter en plein écran"], ["Ctrl+K", "Commandes et autres documents"], ["Ctrl+flèches, puis flèches", "Aller dans les barres et panneaux, s'y déplacer (Échap : revenir à la page)"]]],
  ["Style et presse-papiers", [["Ctrl+C / X / V", "Copier, couper, coller sous la souris"], ["Ctrl+D", "Dupliquer"], ["Ctrl+Alt+C / V", "Copier / coller le style"], ["Ctrl+G, Ctrl+Maj+G", "Grouper, dégrouper"], ["Ctrl+L", "Verrouiller l'objet choisi"]]],
  ["Vue et historique", [["Ctrl+Z / Ctrl+Y", "Annuler / rétablir"], ["Ctrl+molette", "Zoom"], ["Ctrl+0, Ctrl+1", "Taille réelle, ajuster"], ["Espace+glisser", "Déplacer la vue"], ["Échap", "Quitter, désélectionner"], ["?", "Cet aide-mémoire"]]]
];

let open: HTMLElement | null = null;

export function toggleHelp(): void {
  if (open) { closeHelp(); return; }
  const el = document.createElement("div");
  el.className = "helpsheet";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Aide-mémoire");
  el.innerHTML = `<header><b>Aide-mémoire</b><span>Clic droit sur un objet : toutes ses actions</span><button class="icon" aria-label="Fermer">✕</button></header>
    <div class="hs-cols">${SHEET.map(([t, rows]) => `<section><h6>${t}</h6><dl>${rows.map(([k, v]) => `<dt><kbd>${k}</kbd></dt><dd>${v}</dd>`).join("")}</dl></section>`).join("")}</div>`;
  el.querySelector("button")!.addEventListener("click", closeHelp);
  document.body.append(el);
  open = el;
  (el.querySelector("button") as HTMLElement).focus();
}

export function closeHelp(): boolean {
  if (!open) return false;
  open.remove();
  open = null;
  return true;
}

/* ---------- Aide d'une ligne (barre d'état) ---------- */

const HINTS: Record<string, string> = {
  block: "Bloc : double-clic pour renommer · double-clic sur un port pour le renommer · glisser depuis un port pour tirer un fil · Alt+glisser un port pour le déplacer",
  connector: "Fil : double-clic pour l'étiquette · glisser un segment ou un coude · clic droit ▸ Redresser ce fil",
  state: "État : double-clic pour renommer · glisser depuis son bord pour une transition",
  bitfield: "Barre de bits : clic sur une case · double-clic pour la nommer (Tab : suivante) · Alt+clic pour couper · double-clic sur une frontière pour fusionner",
  table: "Tableau : double-clic sur une cellule pour l'éditer · glisser dans le tableau pour choisir des cellules",
  text: "Texte : double-clic ou Entrée pour éditer",
  code: "Code : double-clic ou Entrée pour éditer · Échap ou Ctrl+Entrée pour valider",
  asmpipe: "Pipeline assembleur : double-clic pour ouvrir le code",
  filetree: "Arborescence : double-clic pour écrire dedans, sur la page",
  timing: "Chronogramme : clic ou glisser sur des cycles, puis 0 1 X Z P N ou = (bus)",
  shape: "Forme : double-clic pour écrire dedans · poignée ronde pour tourner (Maj : 15°)",
  math: "Formule : double-clic pour écrire dedans, sur la page"
};

let hintFor = "";
/** Met l'aide d'une ligne de la barre d'état selon le type survolé ("" : rien). */
export function hoverHint(type: string): void {
  if (type === hintFor) return;
  hintFor = type;
  const el = document.getElementById("st-hint");
  if (el && !el.classList.contains("flash")) el.textContent = HINTS[type] ?? "";
}

export function install(): void {
  syncAutoButton();
}
