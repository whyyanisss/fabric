/** Fenêtre « Tracfin » : vue d'ensemble, opérations, salaire (Kelio), objectif et connexion bancaire. */

import { fs, openDialog, openDocument, ui, type DocumentSession } from "../../../../sdk/index.ts";
import { bank, type BankStatus } from "../../../../sdk/bank.ts";
import { CATEGORIES, categorize, due, merchant, months, plan, recurring, type Category } from "../core/budget.ts";
import { addSheet, addTransactions, parseFile, writeFile, type BudgetFile } from "../core/file.ts";
import { parseKelio, pdfText } from "../core/kelio.ts";
import { parsePayslip } from "../core/payslip.ts";
import { nextMonth, pay, type Contract } from "../core/salary.ts";

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
type Child = Node | string;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}
function button(label: string, run: () => unknown, attrs: Record<string, string> = {}): HTMLButtonElement {
  const b = el("button", attrs, label);
  // Un bouton ne peut pas être relancé tant que son action (réseau) n'est pas finie.
  b.onclick = async () => {
    const focused = document.activeElement === b;
    b.disabled = true;
    try { await run(); }
    catch (e) { ui.toast(e instanceof Error ? e.message : String(e), { kind: "error" }); }
    finally { b.disabled = false; if (focused && document.activeElement === document.body) b.focus(); }
  };
  return b;
}

const euro = (v: number) => v.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const hours = (minutes: number) => `${Math.floor(Math.round(minutes) / 60)} h ${String(Math.round(minutes) % 60).padStart(2, "0")}`;
const day = (iso: string) => iso.split("-").reverse().join("/");
const monthLabel = (ym: string) => new Date(`${ym}-15`).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
const count = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
const today = () => new Date().toLocaleDateString("sv-SE");

let doc: DocumentSession;
let data: BudgetFile;
let status: BankStatus | null = null;
let bankError = "";
let banks: { name: string; validity: number }[] = [];
let bankUrl = "";
let view = "apercu";
let month = "";
/** Filtres de l'onglet Opérations. */
let filter = { text: "", month: "", category: "" };

const VIEWS: [string, string, () => Node[]][] = [
  ["apercu", "Vue d'ensemble", overview],
  ["operations", "Opérations", operations],
  ["salaire", "Salaire", salary],
  ["objectif", "Objectif", goal],
  ["banque", "Banque", banking]
];

/** Toute modification est écrite tout de suite. */
function save(): void {
  doc.setText(writeFile(data));
  void doc.save();
}
function commit(): void { save(); render(); }

/** Refait la partie calculée de l'onglet, sans toucher aux champs : la saisie garde sa place. */
let refresh = () => {};
function live(build: () => Node[]): HTMLElement {
  const box = el("div");
  refresh = () => box.replaceChildren(...build());
  refresh();
  return box;
}

function render(): void {
  refresh = () => {};
  for (const b of $("#nav").querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.view === view));
  $("#main").replaceChildren(el("div", {}, ...VIEWS.find(v => v[0] === view)![2]()));
}
function open(id: string): void {
  view = id;
  render();
  $("#main").scrollTop = 0;
}

const categories = () => categorize(data.transactions, data.overrides, data.employer);
/** Les mois qui ont des jours travaillés, du plus récent au plus ancien. */
const workedMonths = () => [...new Set(data.days.filter(d => d.worked).map(d => d.date.slice(0, 7)))].sort().reverse();
/** La prochaine paie porte les heures du mois dernier. */
function nextPay(): string {
  const last = new Date(Date.parse(`${today().slice(0, 7)}-01`) - 864e5).toISOString().slice(0, 7), known = workedMonths();
  return known.includes(last) ? last : known[0] ?? "";
}
const figure = (label: string, value: string) => el("div", { class: "figure" }, el("small", {}, label), el("b", {}, value));
const figures = (...f: Node[]) => el("div", { class: "figures" }, ...f);
const table = (head: [string, boolean?][], rows: HTMLTableRowElement[]) =>
  el("table", {}, el("thead", {}, el("tr", {}, ...head.map(([h, n]) => el("th", n ? { class: "n" } : {}, h)))), el("tbody", {}, ...rows));
const td = (content: Child, cls = "") => el("td", cls ? { class: cls } : {}, content);
const barRow = (label: Child, value: number, max: number) => el("tr", {}, td(label),
  td(el("span", { class: "bar", style: `width:${max ? Math.max(0, value) / max * 100 : 0}%` }), "bars"), td(euro(value), "n"));
const options = (all: [value: string, label: string][], value: string, set: (v: string) => void, label: string) => {
  const s = el("select", { "aria-label": label }, ...all.map(([v, l]) => el("option", { value: v }, l)));
  s.value = value;
  s.onchange = () => set(s.value);
  return s;
};

/** Paie reçue pendant un mois ; 0 si aucune. */
const received = (ym: string, cats = categories()) =>
  data.transactions.reduce((s, t) => s + (t.date.startsWith(ym) && cats.get(t.id) === "Salaire" ? t.amount : 0), 0);

/** L'accès à la banque se redonne tous les 90 à 180 jours : prévenir avant qu'il s'arrête. */
function accessWarning(): Node[] {
  if (!status?.accounts.length || !status.validUntil) return [];
  const left = Math.floor((Date.parse(status.validUntil) - Date.now()) / 864e5);
  if (left > 14) return [];
  return [el("p", { class: "warn" }, `L'accès à ta banque ${left < 0 ? "a expiré" : left ? `expire dans ${count(left, "jour")}` : "expire aujourd'hui"} : refais l'étape « Ta banque » de l'onglet Banque.`)];
}

/** Ce qui doit encore arriver sur les comptes d'ici la fin du mois. */
function forecast(total: number, cats: Map<string, Category>, hoursOf: string): Node[] {
  const read = new Date(data.syncedAt || 0).toLocaleDateString("sv-SE"), now = today().slice(0, 7);
  if (!data.balances.length || !read.startsWith(now)) return [];
  const coming = due(recurring(data.transactions, cats, read, true), read);
  const estimate = hoursOf && nextMonth(hoursOf) === now && data.contract.rate && !received(now, cats) ? pay(data.days, hoursOf, data.contract) : null;
  const wage = estimate?.net ?? 0, partial = !!estimate?.warnings.length;
  if (!coming.length && !wage) return [];
  const rows = coming.map(d => el("tr", {}, td(d.name, "lbl"), td(`vers le ${day(d.date).slice(0, 5)}`), td(euro(-d.amount), "n")));
  if (wage) rows.push(el("tr", {}, td("Paie estimée"), td(partial ? "heures incomplètes : non comptée" : "pas encore reçue"), td(euro(wage), partial ? "n hint" : "n in")));
  rows.push(el("tr", { class: "total" }, td("Il resterait"), td(`${data.balances.length > 1 ? "tous comptes réunis, " : ""}hors dépenses du quotidien`), td(euro(total + (partial ? 0 : wage) - coming.reduce((s, d) => s + d.amount, 0)), "n")));
  return [el("h3", {}, "Encore attendu ce mois-ci"), table([["Quoi"], ["Quand"], ["Montant", true]], rows)];
}

function overview(): Node[] {
  const cats = categories(), history = months(data.transactions, cats);
  if (!month || !history.some(m => m.month === month)) month = history[0]?.month ?? "";
  const current = history.find(m => m.month === month);
  const out: Node[] = [el("h2", {}, "Vue d'ensemble")];

  const total = data.balances.reduce((s, b) => s + b.amount, 0);
  const hoursOf = nextPay(), wage = hoursOf && data.contract.rate ? pay(data.days, hoursOf, data.contract) : null, aim = plan(data.goal, history, today());
  out.push(...accessWarning(), figures(
    figure("Sur les comptes", data.balances.length ? euro(total) : "—"),
    figure(hoursOf ? `Paie de fin ${monthLabel(nextMonth(hoursOf))}, ${wage?.warnings.length ? "heures incomplètes" : "estimée"}` : "Paie estimée", wage ? euro(wage.net) : "—"),
    figure("Objectif, à mettre de côté par mois", !data.goal.target || !data.goal.deadline ? "—" : aim.overdue ? "date passée" : euro(aim.perMonth))
  ));
  if (data.syncedAt || status?.accounts.length) out.push(el("div", { class: "row" },
    el("span", { class: "hint" }, data.syncedAt ? `Banque lue le ${new Date(data.syncedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}.` : "Banque pas encore lue."),
    ...status?.accounts.length ? [button("Actualiser", sync)] : []));

  if (!current) {
    out.push(el("p", { class: "hint" }, "Aucune opération pour l'instant. Commence par l'onglet Banque, puis importe un bilan Kelio dans Salaire."));
    return out;
  }
  out.push(...forecast(total, cats, hoursOf));

  const pick = options(history.map(m => [m.month, monthLabel(m.month)]), month, v => { month = v; render(); $("#main select").focus(); }, "Mois");
  const list = (c: Category) => el("button", { type: "button", class: "link", title: "Voir ces opérations" }, c);
  const byCategory = [...current.byCategory].sort((a, b) => b[1] - a[1]);
  out.push(el("h3", {}, "Le mois"), el("div", { class: "row" }, pick),
    figures(figure("Reçu", euro(current.income)), figure("Dépensé", euro(current.expense)), figure("Reste", euro(current.income - current.expense))),
    el("h3", {}, "Dépenses par catégorie"), table([["Catégorie"], [""], ["Montant", true]], byCategory.map(([c, v]) => {
      const name = list(c);
      name.onclick = () => { filter = { text: "", month, category: c }; open("operations"); };
      return barRow(name, v, byCategory[0]![1]);
    })));

  const usual = new Map<Category, number>();
  const before = history.filter(m => m.month < month).slice(0, 3);
  for (const m of before) for (const [c, v] of m.byCategory) usual.set(c, (usual.get(c) ?? 0) + v / before.length);
  const high = before.length < 2 ? [] : byCategory.filter(([c, v]) => v > (usual.get(c) ?? 0) * 1.25 && v - (usual.get(c) ?? 0) > 20);
  if (high.length) out.push(el("h3", {}, "À surveiller"), ...high.map(([c, v]) =>
    el("p", { class: "warn" }, `${c} : ${euro(v)} ce mois, contre ${euro(usual.get(c) ?? 0)} en moyenne.`)));

  const fixed = recurring(data.transactions, cats, today());
  if (fixed.length) out.push(el("h3", {}, `Dépenses qui reviennent : ${euro(fixed.reduce((s, r) => s + r.amount, 0))} par mois`),
    table([["Qui"], ["Dernier prélèvement"], ["Montant", true]], fixed.map(r => el("tr", {}, td(r.name, "lbl"), td(day(r.last)), td(euro(r.amount), "n")))));
  return out;
}

function operations(): Node[] {
  const cats = categories();
  const input = el("input", { type: "search", placeholder: "Chercher un commerçant ou une catégorie", "aria-label": "Chercher", value: filter.text });
  const known = [...new Set(data.transactions.map(t => t.date.slice(0, 7)))].sort().reverse();
  if (!known.includes(filter.month)) filter.month = "";
  const body = el("div");
  const fill = () => {
    const q = filter.text.trim().toLowerCase();
    const found = data.transactions.filter(t => t.date.startsWith(filter.month) && (!filter.category || cats.get(t.id) === filter.category)
      && (!q || t.label.toLowerCase().includes(q) || cats.get(t.id)!.toLowerCase().includes(q)));
    if (!found.length) { body.replaceChildren(el("p", { class: "hint" }, data.transactions.length ? "Aucune opération ne correspond." : "Aucune opération pour l'instant : relie ta banque dans l'onglet Banque.")); return; }
    body.replaceChildren(el("p", { class: "hint" }, `${count(found.length, "opération")}, ${euro(found.reduce((s, t) => s + t.amount, 0))} au total.`), table([["Date"], ["Libellé"], ["Catégorie"], ["Montant", true]], found.slice(0, 300).map(t => {
      const select = options(CATEGORIES.map(c => [c, c]), cats.get(t.id)!, v => classify(t.label, v as Category), `Catégorie de ${t.label}`);
      return el("tr", {}, td(day(t.date)), td(t.label, "lbl"), td(select), td(euro(t.amount), t.amount > 0 ? "n in" : "n"));
    })), ...found.length > 300 ? [el("p", { class: "hint" }, `300 opérations montrées sur ${found.length} : précise la recherche.`)] : []);
  };
  input.oninput = () => { filter.text = input.value; fill(); };
  fill();
  return [el("h2", {}, "Opérations"), el("div", { class: "row" }, input,
    options([["", "Tous les mois"], ...known.map((m): [string, string] => [m, monthLabel(m)])], filter.month, v => { filter.month = v; fill(); }, "Mois"),
    options([["", "Toutes les catégories"], ...CATEGORIES.map((c): [string, string] => [c, c])], filter.category, v => { filter.category = v; fill(); }, "Catégorie")), body];
}

let notice: ui.ToastHandle | null = null;
/** Range un commerçant : le choix vaut pour toutes ses opérations, passées et à venir. */
function classify(label: string, category: Category): void {
  const name = merchant(label), before = data.overrides[name];
  // La ligne peut quitter la liste filtrée : la suivante prend sa place, et le clavier y reste.
  const at = [...document.querySelectorAll("#main td select")].indexOf(document.activeElement!);
  data.overrides[name] = category;
  commit();
  const rows = document.querySelectorAll<HTMLElement>("#main td select");
  if (at >= 0) rows[Math.min(at, rows.length - 1)]?.focus({ preventScroll: true });
  notice?.close();
  notice = ui.toast(`${name} : ${count(data.transactions.filter(t => merchant(t.label) === name).length, "opération")} en « ${category} ».`, {
    kind: "ok", actions: [{ label: "Annuler", run: () => { if (before) data.overrides[name] = before; else delete data.overrides[name]; commit(); } }]
  });
}

/** Un champ s'applique à chaque frappe. */
function field(label: string, value: string | number, type: string, set: (v: string) => void, attrs: Record<string, string> = {}): HTMLElement {
  const input = el("input", { type, value: String(value), ...attrs });
  // « 12, » n'est pas encore un nombre : on attend la suite plutôt que de lire 0.
  input.oninput = () => { if (input.validity.badInput) return; set(input.value); save(); refresh(); };
  return el("label", { class: "field" }, el("span", {}, label), input);
}
const number = (v: string) => Math.max(0, Number(v.replace(",", ".")) || 0);

async function importKelio(): Promise<void> {
  const picked = await openDialog({ multiple: true, title: "Bilans Kelio", filters: [{ name: "Bilan Kelio", extensions: ["pdf"] }] });
  if (!picked) return;
  for (const file of picked) addSheet(data, parseKelio(await pdfText(await fs.readBytes(file))));
  ui.toast(picked.length > 1 ? `${picked.length} bilans importés.` : "Bilan importé.");
  commit();
}

async function importPayslip(): Promise<void> {
  const file = await openDialog({ title: "Fiche de paie", filters: [{ name: "Fiche de paie", extensions: ["pdf"] }] });
  if (!file) return;
  const slip = parsePayslip(await pdfText(await fs.readBytes(file)));
  Object.assign(data.contract, slip.contract);
  ui.toast(`Réglages repris de la fiche de ${monthLabel(slip.month)} (brut ${euro(slip.gross)}, net ${euro(slip.netBeforeTax)}).`);
  commit();
}

const FIELDS: [keyof Contract, string][] = [
  ["rate", "Taux horaire brut (€)"], ["weeklyHours", "Heures par semaine"], ["paidBreak", "Pause payée (%)"],
  ["extra1", "Heures complémentaires (+%)"], ["extra2", "… au-delà de 1/10 du contrat (+%)"], ["extraRate", "Taux de base de ces heures (€)"],
  ["sunday", "Dimanche (+%)"], ["night", "Nuit (+%)"], ["nightFrom", "Nuit à partir de (h)"], ["nightTo", "Nuit jusqu'à (h)"],
  ["perHour", "Prime par heure travaillée (€)"], ["seniority", "Ancienneté (%)"], ["bonus", "Primes fixes, brut (€)"],
  ["contributions", "Cotisations salariales (%)"], ["extraRelief", "Réduction sur heures compl. (%)"],
  ["mealShare", "Ta part par titre-restaurant (€)"], ["netExtra", "Ajout net par mois (€)"]
];

function salary(): Node[] {
  const c = data.contract, upcoming = nextPay();
  const out: Node[] = [el("h2", {}, "Salaire"), el("div", { class: "row" },
    button("Importer un bilan Kelio (PDF)", importKelio, { class: "p" }), button("Importer une fiche de paie (PDF)", importPayslip)),
    live(() => estimates(upcoming)), el("h3", {}, "Contrat"),
    el("div", { class: "form" }, ...FIELDS.map(([key, label]) => field(label, c[key] || (key === "rate" ? "" : 0), "number", v => { c[key] = number(v); }, { min: "0", step: "any" }))),
    el("p", { class: "hint" }, "La fiche de paie remplit ces réglages. « Taux de base » à 0 : le taux horaire.")];

  const worked = data.days.filter(d => upcoming && d.date.startsWith(upcoming) && d.worked);
  if (worked.length) out.push(el("h3", {}, `Jours de ${monthLabel(upcoming)}`),
    table([["Jour"], ["Présences"], ["Travaillé", true]], worked.map(d => el("tr", {},
      td(new Date(d.date).toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit" })),
      td(d.spans.map(([a, b]) => `${hours(a)} – ${hours(b)}`).join(", ")), td(hours(d.worked), "n")))));
  return out;
}

/** Les paies calculées avec le contrat affiché, face à ce que la banque a reçu. */
function estimates(upcoming: string): Node[] {
  const c = data.contract, cats = categories(), out: Node[] = [];
  if (upcoming) {
    const p = pay(data.days, upcoming, c), got = received(nextMonth(upcoming), cats);
    out.push(el("h3", {}, `Paie de fin ${monthLabel(nextMonth(upcoming))} : heures de ${monthLabel(upcoming)}`),
      figures(figure("Travaillé", hours(p.worked)), figure("Dont dimanche", hours(p.sundayHours * 60)), figure("Heures complémentaires", hours(p.extraHours * 60)),
        ...c.rate ? [figure("Brut estimé", euro(p.gross)), figure("Net avant impôt estimé", euro(p.net))] : [], ...got ? [figure("Reçu", euro(got))] : []),
      ...p.warnings.map(w => el("p", { class: "warn" }, w)));
    if (!c.rate) out.push(el("p", { class: "warn" }, "Importe une fiche de paie, ou saisis ton taux horaire, pour voir le montant."));
    else out.push(table([["Détail du brut"], ["Montant", true]], p.lines.map(([l, v]) => el("tr", {}, td(l), td(euro(v), "n")))),
      el("p", { class: "hint" }, `${p.workedDays} titres-restaurant déduits. Les primes exceptionnelles (13e mois, intéressement), les retards et les jours fériés ne sont pas prévus.`));
  }
  const others = c.rate ? workedMonths().filter(m => m !== upcoming) : [];
  if (others.length) out.push(el("h3", {}, "Autres mois"), table([["Paie de"], ["Travaillé", true], ["Net estimé", true], ["Reçu", true]], others.map(m => {
    const p = pay(data.days, m, c), got = received(nextMonth(m), cats);
    return el("tr", {}, td(`${monthLabel(nextMonth(m))}${p.warnings.length ? " (incomplet)" : ""}`), td(hours(p.worked), "n"), td(euro(p.net), "n"), td(got ? euro(got) : "—", "n"));
  })));
  return out;
}

function goal(): Node[] {
  const g = data.goal;
  return [el("h2", {}, "Objectif"), el("div", { class: "form" },
    field("Pour quoi ?", g.label, "text", v => { g.label = v; }),
    field("Montant visé (€)", g.target || "", "number", v => { g.target = number(v); }, { min: "0", step: "any" }),
    field("Déjà de côté (€)", g.saved, "number", v => { g.saved = number(v); }, { min: "0", step: "any" }),
    field("Pour le", g.deadline, "date", v => { g.deadline = v; })), live(progress)];
}

function progress(): Node[] {
  const g = data.goal, p = plan(g, months(data.transactions, categories()), today()), out: Node[] = [];
  if (!g.target) return out;
  out.push(el("h3", {}, g.label || "Avancement"), el("progress", { max: String(g.target), value: String(Math.min(g.saved, g.target)) }),
    figures(figure("Reste à réunir", euro(p.remaining)), ...p.monthsLeft && p.remaining ? [figure(`Par mois, sur ${p.monthsLeft} mois`, euro(p.perMonth))] : []));
  if (p.overdue) out.push(el("p", { class: "warn" }, `La date voulue, le ${day(g.deadline)}, est passée : choisis-en une autre.`));
  if (!p.remaining) out.push(el("p", { class: "in" }, "Objectif atteint."));
  else if (p.average === null) out.push(el("p", { class: "hint" }, "Il faut au moins un mois complet d'opérations pour estimer ton rythme."));
  else if (!p.reachedOn) out.push(el("p", { class: "warn" }, `Ces derniers mois tu as mis ${euro(p.average)} de côté par mois en moyenne : à ce rythme l'objectif n'est pas atteint.`));
  else {
    const late = !!p.monthsLeft && p.reachedOn > g.deadline.slice(0, 7);
    out.push(el("p", { class: late ? "warn" : "in" }, `Tu mets ${euro(p.average)} de côté par mois en moyenne : objectif atteint en ${monthLabel(p.reachedOn)}${late ? ", après la date voulue." : "."}${late && p.perMonth > p.average ? ` Il manque ${euro(p.perMonth - p.average)} par mois.` : ""}`));
  }
  return out;
}

async function sync(): Promise<void> {
  const since = new Date(Date.now() - 89 * 864e5).toISOString().slice(0, 10);
  const r = await bank.sync(since);
  const known = new Set(data.transactions.map(t => t.id)), fresh = r.transactions.filter(t => !known.has(t.id)).length;
  addTransactions(data, r.transactions, since);
  data.balances = r.balances;
  data.syncedAt = new Date().toISOString();
  month = "";
  ui.toast(fresh ? `${count(fresh, "opération")} en plus.` : "Rien de nouveau à la banque.", { kind: "ok" });
  commit();
}

function banking(): Node[] {
  const out: Node[] = [el("h2", {}, "Banque")];
  if (!status) return [...out, el("p", { class: "warn" }, bankError || "La connexion bancaire n'existe que dans Fabric lancé par « npm start ».")];
  out.push(el("p", { class: "hint" }, "Lecture seule : soldes et opérations. Tes identifiants bancaires se saisissent uniquement sur le site de ta banque."));

  out.push(el("h3", {}, "1. Clé Enable Banking"), el("div", { class: "row" },
    button(status.configured ? "Changer de clé" : "Choisir le fichier .pem", async () => {
      const file = await openDialog({ title: "Clé privée Enable Banking", filters: [{ name: "Clé privée", extensions: ["pem"] }] });
      if (!file) return;
      status = await bank.configure(file);
      banks = [];
      render();
    }),
    ...status.configured ? [el("span", { class: "hint" }, `Application ${status.appId}`)] : []));
  if (!status.configured) return out;

  out.push(el("h3", {}, "2. Ta banque"));
  if (!banks.length) out.push(el("div", { class: "row" }, button("Choisir ma banque", async () => { banks = await bank.banks(); render(); })));
  else {
    const select = el("select", { "aria-label": "Banque" }, ...banks.map(b => el("option", {}, b.name)));
    out.push(el("div", { class: "row" }, select, button("Préparer la connexion", async () => {
      const b = banks[select.selectedIndex]!;
      const { url } = await bank.connect(b.name, b.validity);
      bankUrl = url;
      status = await bank.status();
      render();
    }, { class: "p" })));
  }
  // Un vrai lien : la page de la banque s'ouvre dans une fenêtre avec sa barre d'adresse.
  if (bankUrl) out.push(el("p", {}, el("a", { href: bankUrl, target: "_blank", rel: "noopener noreferrer" }, "Ouvrir la page de ma banque ↗")));
  if (status.pending) {
    const back = el("input", { type: "text", size: "60", placeholder: "https://…?code=…&state=…", "aria-label": "Adresse de retour" });
    out.push(el("p", {}, "Après l'accord de la banque, le navigateur arrive sur ta page de redirection (elle peut afficher une erreur, c'est sans importance). Copie l'adresse complète et colle-la ici."),
      el("div", { class: "row" }, back, button("Valider", async () => { status = await bank.finish(back.value); bankUrl = ""; render(); await sync(); })));
  }
  if (status.accounts.length) out.push(el("h3", {}, "3. Comptes reliés"),
    ...status.accounts.map(a => el("p", {}, a)), ...accessWarning(),
    ...status.validUntil ? [el("p", { class: "hint" }, `Accès autorisé jusqu'au ${day(status.validUntil.slice(0, 10))}.`)] : [],
    el("div", { class: "row" }, button("Actualiser les opérations", sync, { class: "p" })),
    ...data.syncedAt ? [el("p", { class: "hint" }, `Dernière lecture : ${new Date(data.syncedAt).toLocaleString("fr-FR")}.`)] : []);

  out.push(el("h3", {}, "Salaire reçu"), el("div", { class: "form" },
    field("Nom de l'employeur dans les virements", data.employer, "text", v => { data.employer = v; })));
  return out;
}

async function main(): Promise<void> {
  $("#app").innerHTML = `
    <header id="top"><span class="logo"><i></i>TRACFIN</span><span class="grow"></span></header>
    <nav id="nav"></nav>
    <main id="main"></main>
    <footer id="status"><span class="grow">Données gardées sur cette machine.</span></footer>`;
  const opened = await openDocument({
    tool: "tracfin", suffix: ".tracfin.json", label: "Tracfin",
    create: async () => ({ text: writeFile(parseFile("")), name: "mon tracfin" })
  });
  if (!opened) return;
  $("#nav").append(...VIEWS.map(([id, label]) => button(label, () => open(id), { "data-view": id })));
  doc = opened;
  data = parseFile(doc.text);
  doc.onReload(text => { data = parseFile(text); render(); });
  render();
  try { status = await bank.status(); }
  catch (e) { bankError = typeof e === "string" && e.startsWith("commande inconnue") ? "Redémarre Fabric (ferme ses fenêtres, puis npm start) pour activer la banque." : ""; }
  render();
}

main().catch(e => { $("#app").textContent = `Tracfin : ${e instanceof Error ? e.message : String(e)}`; });
