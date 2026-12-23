/** Fenêtre « Tracfin » : le lanceur en grand. Une liste à gauche, le détail de la ligne choisie à droite. */

import { fs, openDialog, openDocument, ui, type DocumentSession } from "../../../../sdk/index.ts";
import { grow, retitle, settle } from "../../../../sdk/motion.ts";
import { bank, type BankStatus } from "../../../../sdk/bank.ts";
import { CATEGORIES, categorize, cumulative, due, merchant, months, plan, recurring, usualMonths, type Category, type Due, type Tx } from "../core/budget.ts";
import { addSheet, addTransactions, parseFile, writeFile, type BudgetFile } from "../core/file.ts";
import { parseKelio, pdfText } from "../core/kelio.ts";
import { parsePayslip } from "../core/payslip.ts";
import { nextMonth, pay, type Contract, type Pay } from "../core/salary.ts";
import { $, button, cells, clock, count, day, dayMonth, el, euro, hours, meter, monthName, monthShort, monthYear, options, round, shortDay, signed, type Child, type Column } from "./dom.ts";

let doc: DocumentSession;
let data: BudgetFile;
let status: BankStatus | null = null;
let bankError = "";
let banks: { name: string; validity: number }[] = [];
let bankUrl = "";
let view = "mois";
let month = "";
/** Ce qui est tapé : cherche dans toutes les opérations. */
let text = "";

interface Row {
  key: string;
  /** Titre au-dessus de la ligne quand il change ; une valeur peut le suivre, à droite. */
  group: string;
  name: Child;
  meter?: HTMLElement;
  note?: Child;
  amount?: Child;
  cls?: string;
  title?: string;
  detail: () => Node[];
  /** Entrée ou clic font une action au lieu de seulement montrer le détail. */
  run?: () => unknown;
}
interface Page { title: string; info: [label: string, value: string, cls?: string, title?: string][]; rows: Row[] }

const VIEWS: [string, string, () => Page][] = [["mois", "mois", overview], ["salaire", "salaire", salary], ["objectif", "objectif", goal], ["banque", "banque", banking]];

/** Ligne choisie, par vue ; la recherche a la sienne. */
const chosen = new Map<string, string>();
const place = () => text.trim() ? "recherche" : view;
let page: Page;

const today = () => new Date().toLocaleDateString("sv-SE");

/** Toute modification est écrite tout de suite. */
function save(): void {
  doc.setText(writeFile(data));
  void doc.save();
}
function commit(): void { save(); render(); }

/* ---------- Coque ---------- */

const selected = (): Row | undefined => page.rows.find(r => r.key === chosen.get(place())) ?? page.rows.find(r => !r.run) ?? page.rows[0];

/** Titre, liste et chiffres du bas : sans le détail, pour ne pas toucher à un champ en cours de saisie. */
function draw(): void {
  page = text.trim() ? search() : VIEWS.find(v => v[0] === view)![2]();
  const now = selected();
  for (const b of $("#nav").querySelectorAll("button")) {
    b.setAttribute("aria-pressed", String(b.dataset.view === view && !text.trim()));
    if (b.dataset.view === "banque") b.classList.toggle("warn", accessLeft() <= 14);
  }
  retitle($("#title"), page.title);
  $("#info").replaceChildren(...page.info.map(([l, v, cls, title]) => el("div", title ? { title } : {}, el("span", {}, l), el("span", cls ? { class: cls } : {}, v))));
  let group = "";
  $("#list").replaceChildren(...page.rows.flatMap((r, i) => {
    const li = el("li", { class: `row ${r.cls ?? ""}`, role: "option", id: `row-${i}`, "aria-selected": String(r === now), ...r.title ? { title: r.title } : {} },
      el("span", { class: "name" }, r.name), r.meter ?? el("span"), el("span", { class: "note" }, r.note ?? ""), el("span", { class: "n" }, r.amount ?? ""));
    li.onclick = () => { select(r); if (r.run) void act(r); };
    const head = r.group !== group && r.group ? [el("li", { class: "group", role: "presentation" }, r.group)] : [];
    group = r.group;
    return [...head, li];
  }));
  settle($("#list"));
  if (now) $("#cmd").setAttribute("aria-activedescendant", `row-${page.rows.indexOf(now)}`);
  const read = data.syncedAt ? new Date(data.syncedAt) : null, same = read?.toLocaleDateString("sv-SE") === today();
  const at = months(data.transactions, categories()).map(m => m.month);
  const step = (label: string, title: string, by: number) => button(label, () => move(by), { class: "flat", title, ...at[at.indexOf(month) - by] ? {} : { disabled: "" } });
  $("#side").replaceChildren(
    ...view === "mois" && !text.trim() && month ? [step("‹", "Mois précédent  ←", -1), el("span", { class: "month" }, monthYear(month)), step("›", "Mois suivant  →", 1)] : [],
    ...status?.accounts.length ? [button(`↻ ${read ? read.toLocaleString("fr-FR", same ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short" }) : "lire"}`, sync, { class: "flat", title: "Relire la banque" })] : []);
  const keys = [page.rows.length > 1 ? "↑↓ choisir" : "", view === "mois" && !text.trim() ? "←→ mois" : "", "alt 1–4 vues", text ? "esc effacer" : ""].filter(Boolean);
  $("#keys").textContent = keys.join(" · ");
}
/** Ce que montre le détail : les graphiques poussent quand il change, pas quand il est seulement redessiné. */
let drawn = "";
function detail(): void {
  $("#detail").replaceChildren(...selected()?.detail() ?? []);
  const now = [place(), month, selected()?.key].join("\n");
  if (now !== drawn) for (const c of $("#detail").querySelectorAll(".cells")) grow(c.children);
  drawn = now;
}

function render(): void {
  const top = $("#detail").scrollTop;
  draw();
  detail();
  $("#detail").scrollTop = top;
}

function select(r: Row): void {
  chosen.set(place(), r.key);
  draw();
  detail();
  $("#detail").scrollTop = 0;
  document.querySelector("#list [aria-selected=true]")?.scrollIntoView({ block: "nearest" });
}
async function act(r: Row): Promise<void> {
  try { await r.run!(); }
  catch (e) { ui.toast(e instanceof Error ? e.message : String(e), { kind: "error" }); }
}

function open(id: string, key = ""): void {
  view = id;
  text = $<HTMLInputElement>("#cmd").value = "";
  if (key) chosen.set(id, key);
  render();
  $("#list").scrollTop = $("#detail").scrollTop = 0;
  $("#cmd").focus();
}

/** Un mois plus récent (1) ou plus ancien (-1). */
function move(by: number): void {
  const at = months(data.transactions, categories()).map(m => m.month), to = at[at.indexOf(month) - by];
  if (to) { month = to; render(); }
}

function keys(e: KeyboardEvent): void {
  if (document.querySelector("dialog[open], .fx-back") || e.isComposing) return;
  const cmd = $<HTMLInputElement>("#cmd"), target = e.target as HTMLElement;
  const typing = target !== cmd && /INPUT|TEXTAREA|SELECT/.test(target.tagName);
  if (e.altKey && !e.ctrlKey && VIEWS[+e.key - 1]) { e.preventDefault(); open(VIEWS[+e.key - 1]![0]); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "Escape") {
    if (typing) cmd.focus();
    else if (text) { text = cmd.value = ""; render(); }
    else return;
    e.preventDefault();
  } else if (typing) return;
  else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    // Au bout de la liste, la flèche continue vers les autres commandes (sdk/arrows.ts).
    const now = selected(), next = now && page.rows[page.rows.indexOf(now) + (e.key === "ArrowDown" ? 1 : -1)];
    if (next) { e.preventDefault(); select(next); }
  } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !cmd.value && view === "mois") { e.preventDefault(); move(e.key === "ArrowLeft" ? -1 : 1); }
  else if (e.key === "Enter" && !target.closest("button, a")) {
    // Entrée passe dans le détail, sur son premier champ.
    const r = selected();
    e.preventDefault();
    if (r?.run) void act(r); else $("#detail").querySelector<HTMLElement>("input, select, a, button:not([tabindex])")?.focus();
  } else if (target !== cmd && e.key.length === 1 && e.key !== " ") cmd.focus();
}

/* ---------- Lectures communes ---------- */

const categories = () => categorize(data.transactions, data.overrides, data.employer);
/** Les mois qui ont des jours travaillés, du plus récent au plus ancien. */
const workedMonths = () => [...new Set(data.days.filter(d => d.worked).map(d => d.date.slice(0, 7)))].sort().reverse();
/** La prochaine paie porte les heures du mois dernier. */
function nextPay(): string {
  const last = new Date(Date.parse(`${today().slice(0, 7)}-01`) - 864e5).toISOString().slice(0, 7), known = workedMonths();
  return known.includes(last) ? last : known[0] ?? "";
}
/** « UBER EATS » → « Uber Eats » ; un sigle sans voyelle (SNCF) reste en capitales. Le libellé entier est en infobulle. */
const pretty = (name: string) => name.replace(/\p{L}+/gu, w => /[AEIOUY]/.test(w) ? w[0] + w.slice(1).toLowerCase() : w);

/** Paie reçue pendant un mois ; 0 si aucune. */
const received = (ym: string, cats = categories()) =>
  data.transactions.reduce((s, t) => s + (t.date.startsWith(ym) && cats.get(t.id) === "Salaire" ? t.amount : 0), 0);

/** Jours d'accès restants : il se redonne tous les 90 à 180 jours. Infini sans compte relié. */
const accessLeft = () => status?.accounts.length && status.validUntil ? Math.floor((Date.parse(status.validUntil) - Date.now()) / 864e5) : Infinity;
const total = () => data.balances.reduce((s, b) => s + b.amount, 0);

/** Titre du détail, avec un chiffre à droite s'il y en a un. */
const head = (label: string, side: Child = "") => el("h3", {}, el("span", {}, label), side);
const line = (name: string, amount: string, cls = "") => el("li", cls ? { class: cls } : {}, el("span", {}, name), el("span", {}, amount));

/** Opérations par jour ; la catégorie se change sur place. */
function table(list: Tx[], cats: Map<string, Category>): Node[] {
  let last = "", ym = "";
  const mixed = new Set(list.map(t => t.date.slice(0, 7))).size > 1;
  return [el("table", { class: "ops" }, el("colgroup", {}, ...["day", "", "kind", "sum"].map(c => el("col", c ? { class: c } : {}))), el("tbody", {}, ...list.slice(0, 300).flatMap(t => {
    const c = cats.get(t.id)!, first = t.date !== last, rows: Node[] = [];
    last = t.date;
    if (mixed && t.date.slice(0, 7) !== ym) rows.push(el("tr", {}, el("th", { colspan: "4" }, monthYear(ym = t.date.slice(0, 7)))));
    const s = options(CATEGORIES.map(x => [x, x.toLowerCase()]), c, v => classify(t.label, v as Category), `Catégorie de ${t.label}`);
    if (c === "Autre") s.className = "warn";
    rows.push(el("tr", {}, el("td", { class: "day" }, first ? shortDay(t.date) : ""), el("td", { class: "who", title: t.label }, pretty(merchant(t.label))),
      el("td", {}, s), el("td", { class: t.amount > 0 ? "n in" : "n" }, euro(t.amount))));
    return rows;
  }))), ...list.length > 300 ? [el("p", {}, `300 premières sur ${list.length}`)] : []];
}

/** Douze derniers mois en colonnes ; cliquer une colonne choisit le mois. */
function byMonth(value: (ym: string) => number, tint = ""): Node[] {
  const known = [...new Set(data.transactions.map(t => t.date.slice(0, 7)))].sort().slice(-12);
  if (known.length < 2) return [];
  const say = (m: string) => `${monthYear(m)} · ${round(value(m))}`;
  return [cells(known.map((m): Column => ({ value: value(m), text: say(m), tick: monthShort(m).slice(0, 3), on: m === month && !text.trim(), run: () => { month = m; if (view === "mois" && !text.trim()) render(); } })),
    { caption: known.includes(month) ? say(month) : say(known.at(-1)!), rows: 6, wide: 2, tint })];
}
const sum = (list: Tx[]) => list.reduce((s, t) => s + t.amount, 0);

/* ---------- Mois ---------- */

/** Ce qui doit encore arriver sur les comptes d'ici la fin du mois ; null si la banque n'a pas été lue ce mois-ci. */
function forecast(cats: Map<string, Category>): { coming: Due[]; wage: Pay | null; end: number } | null {
  const read = new Date(data.syncedAt || 0).toLocaleDateString("sv-SE"), now = today().slice(0, 7), hoursOf = nextPay();
  if (!data.balances.length || !read.startsWith(now)) return null;
  const coming = due(recurring(data.transactions, cats, read, true), read);
  const wage = hoursOf && nextMonth(hoursOf) === now && data.contract.rate && !received(now, cats) ? pay(data.days, hoursOf, data.contract) : null;
  if (!coming.length && !wage?.net) return null;
  // Une paie calculée sur des heures incomplètes est montrée, mais pas comptée.
  const sure = wage && !wage.warnings.length ? wage.net : 0;
  return { coming, wage, end: total() + sure - coming.reduce((s, d) => s + d.amount, 0) };
}

function overview(): Page {
  const cats = categories(), history = months(data.transactions, cats);
  if (!month || !history.some(m => m.month === month)) month = history[0]?.month ?? "";
  const current = history.find(m => m.month === month);
  if (!current) return { title: "aucune opération", info: [], rows: [{ key: "bank", group: "", name: "relier ma banque", run: () => open("banque"), detail: () => [] }] };

  const next = forecast(cats), before = usualMonths(history, month), inMonth = data.transactions.filter(t => t.date.startsWith(month));
  const usual = new Map<Category, number>();
  for (const m of before) for (const [c, v] of m.byCategory) usual.set(c, (usual.get(c) ?? 0) + v / before.length);
  const spending = [...current.byCategory].filter(([, v]) => Math.abs(v) >= 0.5).sort((a, b) => b[1] - a[1]);
  const top = Math.max(1, ...spending.map(([, v]) => v));
  const of = (c: Category, ym = month) => data.transactions.filter(t => t.date.startsWith(ym) && cats.get(t.id) === c);

  const rows: Row[] = [{ key: "all", group: "dépenses", name: "tout", amount: round(current.expense), detail: () => [pace(cats, before.map(m => m.month)), ...byMonth(m => history.find(x => x.month === m)?.expense ?? 0), ...table(inMonth, cats)] },
    ...spending.map(([c, v]): Row => {
      const mean = usual.get(c) ?? 0, high = before.length > 0 && v > mean * 1.25 && v - mean > 20;
      return { key: c, group: "dépenses", name: c === "Autre" ? "à classer" : c.toLowerCase(), meter: meter(v / top), cls: high ? "high" : c === "Autre" ? "todo" : "", amount: round(v),
        note: high ? signed(v - mean) : "", ...before.length ? { title: `Moyenne : ${round(mean)}` } : {},
        detail: () => [...byMonth(m => history.find(x => x.month === m)?.byCategory.get(c) ?? 0), ...table(of(c), cats)] };
    })];

  for (const c of ["Salaire", "Revenus"] as const) {
    const list = of(c);
    if (list.length) rows.push({ key: c, group: "reçu", name: c.toLowerCase(), amount: el("span", { class: "in" }, signed(sum(list))), detail: () => [...byMonth(m => sum(of(c, m)), "green"), ...table(list, cats)] });
  }
  if (next?.wage?.net && today().startsWith(month)) rows.push({ key: "wage", group: "reçu", name: "paie attendue", cls: "soon", note: next.wage.warnings.length ? "incomplète" : "", amount: signed(next.wage.net),
    ...next.wage.warnings.length ? { title: "Heures incomplètes : pas comptée dans la fin de mois" } : {}, detail: () => paid(nextPay()) });

  // Les prélèvements dans l'ordre du mois : ceux qui restent à passer d'abord.
  const waiting = new Map(next && today().startsWith(month) ? next.coming.map(d => [`${d.name} ${d.amount}`, d]) : []);
  const fixed = recurring(data.transactions, cats, today(), true).sort((a, b) => +b.next.slice(8, 10) - +a.next.slice(8, 10));
  for (const r of fixed.sort((a, b) => Number(waiting.has(`${b.name} ${b.amount}`)) - Number(waiting.has(`${a.name} ${a.amount}`)))) {
    const soon = waiting.get(`${r.name} ${r.amount}`);
    rows.push({ key: `fixed ${r.name} ${Math.round(r.amount)}`, group: "chaque mois", name: pretty(r.name), cls: soon ? "" : "past", note: soon ? dayMonth(soon.date) : `le ${+r.next.slice(8, 10)}`, amount: round(r.amount), detail: () => shop(r.name, cats) });
  }
  // Ni un revenu ni une dépense, mais des opérations quand même.
  for (const c of ["Épargne", "Virement interne"] as const) {
    const list = of(c);
    if (list.length) rows.push({ key: c, group: "hors budget", name: c.toLowerCase(), amount: signed(sum(list)), detail: () => table(list, cats) });
  }

  return { title: data.balances.length ? euro(total()) : monthYear(month), rows, info: [
    ["reçu", round(current.income), "in"], ["dépensé", round(current.expense)], ["reste", signed(current.income - current.expense)],
    ...next ? [[`fin ${monthName(today().slice(0, 7))}`, `≈ ${round(next.end)}`, "", "Solde, moins les prélèvements attendus, plus la paie estimée. Sans les dépenses du quotidien."] as [string, string, string, string]] : []] };
}

/** Le mois jour par jour : dépense cumulée, en ambre au-dessus de l'habitude. */
function pace(cats: Map<string, Category>, before: string[]): HTMLElement {
  // Le mois en cours s'arrête au dernier jour lu.
  const read = data.syncedAt ? new Date(data.syncedAt).toLocaleDateString("sv-SE") : data.transactions[0]!.date;
  const spent = cumulative(data.transactions, cats, month), last = read.startsWith(month) ? +read.slice(8, 10) : spent.length;
  const past = before.map(m => cumulative(data.transactions, cats, m));
  const columns = spent.map((v, i): Column => {
    // Un mois plus court garde son total jusqu'au 31.
    const mark = past.length ? past.reduce((s, p) => s + (p[i] ?? p.at(-1)!), 0) / past.length : undefined;
    return { ...i < last ? { value: v } : {}, ...mark === undefined ? {} : { mark },
      text: [`${i + 1} ${monthName(month)}`, i < last ? round(v) : "", mark === undefined ? "" : `d'habitude ${round(mark)}`].filter(Boolean).join(" · "), tick: i === 0 || (i + 1) % 5 === 0 ? String(i + 1) : "" };
  });
  return cells(columns, { caption: columns[last - 1]!.text, rows: 10, over: true });
}

/** Un commerçant : ce qu'il a coûté chaque mois, et toutes ses opérations. */
function shop(name: string, cats: Map<string, Category>): Node[] {
  const list = data.transactions.filter(t => merchant(t.label) === name);
  return [...byMonth(m => Math.abs(sum(list.filter(t => t.date.startsWith(m)))), sum(list) > 0 ? "green" : ""), ...table(list, cats)];
}

function search(): Page {
  const cats = categories(), words = text.trim().toLowerCase().split(/\s+/);
  const found = data.transactions.filter(t => {
    const all = `${t.label} ${cats.get(t.id)} ${monthYear(t.date.slice(0, 7))} ${Math.abs(t.amount).toFixed(2).replace(".", ",")}`.toLowerCase();
    return words.every(w => all.includes(w));
  });
  return { title: found.length ? euro(sum(found)) : "rien", info: [], rows: found.length ? [
    { key: "all", group: "", name: "tout", note: "", amount: `${found.length} op.`, detail: () => [...byMonth(m => Math.abs(sum(found.filter(t => t.date.startsWith(m)))), sum(found) > 0 ? "green" : ""), ...table(found, cats)] },
    ...found.slice(0, 300).map((t): Row => ({ key: t.id, group: monthYear(t.date.slice(0, 7)), name: pretty(merchant(t.label)), title: t.label, note: shortDay(t.date),
      amount: el("span", t.amount > 0 ? { class: "in" } : {}, euro(t.amount)), detail: () => shop(merchant(t.label), cats) }))] : [] };
}

let notice: ui.ToastHandle | null = null;
/** Range un commerçant : le choix vaut pour toutes ses opérations, passées et à venir. */
function classify(label: string, category: Category): void {
  const name = merchant(label), before = data.overrides[name];
  // La ligne peut quitter la liste : la suivante prend sa place, et le clavier y reste.
  const at = [...document.querySelectorAll("#detail td select")].indexOf(document.activeElement!);
  data.overrides[name] = category;
  commit();
  const rows = document.querySelectorAll<HTMLElement>("#detail td select");
  if (at >= 0) rows[Math.min(at, rows.length - 1)]?.focus({ preventScroll: true });
  notice?.close();
  notice = ui.toast(`${pretty(name)} → ${category} · ${count(data.transactions.filter(t => merchant(t.label) === name).length, "opération")}`, {
    kind: "ok", actions: [{ label: "Annuler", run: () => { if (before) data.overrides[name] = before; else delete data.overrides[name]; commit(); } }]
  });
}

/* ---------- Champs ---------- */

/** Un champ s'applique à chaque frappe : la liste et les chiffres suivent, le champ garde sa place. */
function field(label: string, value: string | number, type: string, set: (v: string) => void, unit = "", attrs: Record<string, string> = {}): HTMLElement {
  const input = el("input", { type, value: String(value), ...type === "number" ? { min: "0", step: "any" } : {}, ...attrs });
  // « 12, » n'est pas encore un nombre : on attend la suite plutôt que de lire 0.
  input.oninput = () => { if (input.validity.badInput) return; set(input.value); save(); draw(); after(); };
  return el("label", { class: "field" }, el("span", {}, label), input, el("i", {}, unit));
}
/** Ce qui, à côté des champs, dépend d'eux. */
let after = () => {};
const number = (v: string) => Math.max(0, Number(v.replace(",", ".")) || 0);

/* ---------- Salaire ---------- */

/** Bilans Kelio et fiches de paie, mélangés : chaque PDF est reconnu à son contenu. */
async function importPdf(): Promise<void> {
  const picked = await openDialog({ multiple: true, title: "Bilans Kelio et fiches de paie", filters: [{ name: "PDF", extensions: ["pdf"] }] });
  if (!picked) return;
  const done: string[] = [];
  for (const file of picked) {
    const text = await pdfText(await fs.readBytes(file));
    const strange = (e: unknown) => e instanceof Error && e.message.startsWith("Ce PDF n'est pas");
    try {
      const slip = parsePayslip(text);
      Object.assign(data.contract, slip.contract);
      done.push(`Fiche de ${monthName(slip.month)} · net ${euro(slip.netBeforeTax)}`);
    } catch (e) {
      if (!strange(e)) throw e;
      try {
        const sheet = parseKelio(text);
        addSheet(data, sheet);
        done.push(`Bilan du ${dayMonth(sheet.from)} au ${dayMonth(sheet.to)}`);
      } catch (k) {
        if (!strange(k)) throw k;
        done.push(`Non reconnu : ${file.split(/[\\/]/).pop()}`);
      }
    }
    // Un fichier illisible plus loin ne fait pas perdre ceux déjà lus.
    commit();
  }
  ui.toast(done.join("\n"), { kind: done.some(d => d.startsWith("Non reconnu")) ? "warn" : "ok" });
}

type Setting = [key: keyof Contract, label: string, unit: string];
const SETTINGS: [string, Setting[]][] = [
  ["base", [["rate", "taux horaire", "€/h"], ["weeklyHours", "contrat", "h/sem."], ["paidBreak", "pause payée", "%"], ["bonus", "primes fixes", "€"], ["perHour", "prime horaire", "€/h"], ["seniority", "ancienneté", "%"]]],
  ["majorations", [["extra1", "complémentaires", "%"], ["extra2", "au-delà de 1/10", "%"], ["extraRate", "taux de base", "€/h"], ["sunday", "dimanche", "%"], ["night", "nuit", "%"], ["nightFrom", "nuit dès", "h"], ["nightTo", "nuit jusqu'à", "h"]]],
  ["du brut au net", [["contributions", "cotisations", "%"], ["extraRelief", "réduction compl.", "%"], ["mealShare", "titre-restaurant", "€/jour"], ["netExtra", "ajout net", "€"]]]
];

function salary(): Page {
  const c = data.contract, cats = categories(), worked = workedMonths();
  if (!chosen.has("salaire") && nextPay()) chosen.set("salaire", nextPay());
  // Le titre et les chiffres du bas suivent la paie choisie ; dans le contrat, la prochaine.
  const picked = chosen.get("salaire") ?? "", upcoming = worked.includes(picked) ? picked : nextPay();
  const p = upcoming ? pay(data.days, upcoming, c) : null, most = Math.max(1, ...worked.map(m => pay(data.days, m, c).worked));
  const rows: Row[] = worked.map(m => {
    const q = pay(data.days, m, c), got = received(nextMonth(m), cats), partial = q.warnings.length > 0;
    return { key: m, group: "paies", name: monthYear(nextMonth(m)), meter: meter(q.worked / most), note: hours(q.worked), amount: c.rate ? el("span", got ? { class: "in" } : {}, euro(got || q.net)) : "—",
      cls: partial ? "partial" : "", title: partial ? q.warnings.join("\n") : got ? "Reçu" : "Estimé", detail: () => paid(m) };
  });
  rows.push(...SETTINGS.map(([title, list], i): Row => ({ key: title, group: "contrat", name: title, amount: i ? "" : c.rate ? `${euro(c.rate)}/h` : el("span", { class: "warn" }, "à remplir"), note: i ? "" : `${c.weeklyHours} h/sem.`, detail: () => {
    after = () => {};
    return [head(title), el("div", { class: "form" }, ...list.map(([key, label, unit]) =>
      field(label, c[key] || (key === "rate" || key === "extraRate" ? "" : 0), "number", v => { c[key] = number(v); }, unit, key === "extraRate" ? { placeholder: "= horaire" } : {})),
      ...i === 2 ? [field("employeur", data.employer, "text", v => { data.employer = v; }, "", { title: "Son nom dans les virements : sert à reconnaître la paie", placeholder: "nom du virement" })] : [])];
  } })), { key: "import", group: "pdf", name: "+ bilan kelio ou fiche de paie", run: importPdf, detail: () => [] });
  return { title: p ? c.rate ? euro(p.net) : hours(p.worked) : "aucun bilan kelio", rows, info: p ? [
    [`paie de ${monthName(nextMonth(upcoming))}`, received(nextMonth(upcoming), cats) ? "reçue" : "net estimé", "", "Avant impôt. Primes exceptionnelles, retards et jours fériés non comptés."],
    ["travaillées", hours(p.worked)], ["complémentaires", hours(p.extraHours * 60)], ["dimanche", hours(p.sundayHours * 60)]] : [] };
}

/** Une paie : ses jours, son calcul, et ce que la banque a reçu. */
function paid(ym: string): Node[] {
  const c = data.contract, p = pay(data.days, ym, c), got = received(nextMonth(ym));
  return [head(`heures de ${monthName(ym)}`, count(p.workedDays, "jour")), calendar(ym), ...p.warnings.map(w => el("p", { class: "warn" }, w)),
    ...c.rate ? [el("ul", { class: "sums" }, ...p.lines.map(([l, v]) => line(l.toLowerCase(), euro(v))), line("brut", euro(p.gross), "sub"),
      line(p.workedDays && c.mealShare ? `retenues, ${p.workedDays} titres-restaurant` : "retenues", euro(p.net - p.gross)), line("net estimé", euro(p.net), "sub"),
      ...got ? [line("reçu", euro(got), "sub in")] : [])] : []];
}

/** Le mois en calendrier : heures par jour, présences au survol, jours sans bilan hachurés. */
function calendar(ym: string): HTMLElement {
  const known = new Map(data.days.map(d => [d.date, d])), first = new Date(`${ym}-01`), offset = (first.getUTCDay() + 6) % 7;
  const length = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return el("div", { class: "calendar" }, ..."lmmjvsd".split("").map(d => el("small", {}, d)), ...Array.from({ length }, (_, i) => {
    const date = `${ym}-${String(i + 1).padStart(2, "0")}`, d = known.get(date);
    const cell = el("div", { class: d ? d.worked ? "on" : "" : "missing", title: d ? d.spans.map(([a, b]) => `${clock(a)} – ${clock(b)}`).join("\n") : "Pas de bilan Kelio" },
      el("small", {}, String(i + 1)), ...d?.worked ? [el("b", {}, clock(d.worked))] : []);
    if (!i) cell.style.gridColumnStart = String(offset + 1);
    return cell;
  }));
}

/* ---------- Objectif ---------- */

function goal(): Page {
  const g = data.goal, now = today().slice(0, 7), p = plan(g, months(data.transactions, categories()), today());
  const late = !!p.monthsLeft && !!p.reachedOn && p.reachedOn > g.deadline.slice(0, 7);
  const edit = () => {
    const live = el("div", {});
    after = () => live.replaceChildren(...progress());
    after();
    return [el("div", { class: "form" }, field("objectif", g.label, "text", v => { g.label = v; }, "", { placeholder: "voyage, permis…" }),
      field("de côté", g.saved, "number", v => { g.saved = number(v); }, "€"), field("visé", g.target || "", "number", v => { g.target = number(v); }, "€", { placeholder: "0" }),
      field("pour le", g.deadline, "date", v => { g.deadline = v; })), live];
  };
  const row = (key: string, amount: string, meter?: HTMLElement): Row => ({ key, group: g.label || "objectif", name: key, amount, ...meter ? { meter } : {}, detail: edit });
  // Les mois écoulés : ce qui a été mis de côté, ou perdu.
  const past = months(data.transactions, categories()).slice(0, 12).map((m): Row => {
    const rest = m.income - m.expense;
    return { key: m.month, group: "reste de chaque mois", name: monthYear(m.month), note: m.month === now ? "en cours" : "", amount: el("span", rest > 0 ? { class: "in" } : {}, signed(rest)), title: "Reçu moins dépensé", detail: edit };
  });
  const part = g.target ? Math.min(1, g.saved / g.target) : 0;
  return { title: !g.target ? "quel objectif ?" : p.remaining ? `encore ${round(p.remaining)}` : "atteint", rows: [row("de côté", round(g.saved), meter(part)), row("visé", g.target ? round(g.target) : "—"), row("pour le", g.deadline ? day(g.deadline) : "—"), ...past],
    info: g.target && p.remaining ? [["avancement", `${Math.round(part * 100)} %`], ...p.monthsLeft ? [["à mettre par mois", round(p.perMonth)] as [string, string]] : [],
      ...p.average === null ? [] : [["ton rythme", `${signed(p.average)}/mois`, p.monthsLeft && p.average < p.perMonth ? "warn" : ""] as [string, string, string],
        ["atteint", p.reachedOn ? monthYear(p.reachedOn) : "jamais à ce rythme", !p.reachedOn || late ? "warn" : "in"] as [string, string, string]],
      ...p.overdue ? [["date", "passée", "warn"] as [string, string, string]] : []] : [] };
}

/** Cent carreaux pour l'avancement, puis les mois à venir : ton rythme, et le repère à suivre pour tenir la date. */
function progress(): Node[] {
  const g = data.goal, now = today().slice(0, 7), p = plan(g, months(data.transactions, categories()), today());
  if (!g.target) return [];
  const part = Math.min(100, Math.floor(g.saved / g.target * 100));
  const out: Node[] = [el("div", { class: "hundred", role: "progressbar", "aria-valuenow": String(part), "aria-valuemin": "0", "aria-valuemax": "100", "aria-label": "Avancement" }, ...Array.from({ length: 100 }, (_, i) => el("i", i < part ? { class: "f" } : {})))];
  const index = (ym: string) => +ym.slice(0, 4) * 12 + +ym.slice(5, 7) - 1, at = (n: number) => { const m = index(now) + n; return `${Math.floor(m / 12)}-${String(m % 12 + 1).padStart(2, "0")}`; };
  const span = Math.min(30, p.overdue ? 0 : p.monthsLeft || (p.reachedOn ? index(p.reachedOn) - index(now) : 0));
  if (!p.remaining || !span || p.average === null && !p.monthsLeft) return out;
  const reach = (perMonth: number, n: number) => Math.max(0, Math.min(g.target, g.saved + perMonth * n));
  const columns = Array.from({ length: span + 1 }, (_, n): Column => {
    const mine = p.average === null ? undefined : reach(p.average, n), goal = p.monthsLeft ? reach(p.perMonth, n) : undefined;
    return { ...mine === undefined ? {} : { value: mine }, ...goal === undefined ? {} : { mark: goal }, tick: n % 3 ? "" : monthShort(at(n)).slice(0, 3),
      text: [monthYear(at(n)), mine === undefined ? "" : `à ton rythme ${round(mine)}`, goal === undefined ? "" : `à suivre ${round(goal)}`].filter(Boolean).join(" · ") };
  });
  return [...out, cells(columns, { caption: columns.at(-1)!.text, rows: 10, wide: span < 16 ? 2 : 1 })];
}

/* ---------- Banque ---------- */

async function sync(): Promise<void> {
  const since = new Date(Date.now() - 89 * 864e5).toISOString().slice(0, 10);
  const r = await bank.sync(since);
  const known = new Set(data.transactions.map(t => t.id)), fresh = r.transactions.filter(t => !known.has(t.id)).length;
  addTransactions(data, r.transactions, since);
  data.balances = r.balances;
  data.syncedAt = new Date().toISOString();
  month = "";
  ui.toast(fresh ? `+ ${count(fresh, "opération")}` : "Rien de nouveau", { kind: "ok" });
  commit();
}

function banking(): Page {
  const s = status, linked = !!s?.accounts.length, left = accessLeft(), most = Math.max(1, ...data.balances.map(b => b.amount));
  const rows: Row[] = data.balances.map(b => {
    const list = data.transactions.filter(t => t.account === b.account);
    return { key: b.account, group: "comptes", name: b.name, meter: meter(b.amount / most), amount: euro(b.amount), detail: () => [head(b.name, euro(b.amount)), ...table(list, categories())] };
  });
  const step = (key: string, done: boolean, note: string, body: () => Node[]): Row => ({ key, group: linked ? "accès, en lecture seule" : "relier ma banque", name: key, note, amount: done ? "■" : el("span", { class: "warn" }, "□"), detail: () => [head(key), ...body()] });
  if (s) {
    rows.push(step("clé enable banking", s.configured, "", () => [...s.configured ? [el("p", {}, s.appId)] : [], button(s.configured ? "changer" : "choisir le fichier .pem", async () => {
      const file = await openDialog({ title: "Clé privée Enable Banking", filters: [{ name: "Clé privée", extensions: ["pem"] }] });
      if (!file) return;
      status = await bank.configure(file);
      banks = [];
      chosen.set("banque", "banque");
      render();
    }, { class: s.configured ? "" : "p" })]));
    if (s.configured) rows.push(step("banque", linked && left > 14, left < 0 ? "expiré" : linked && s.validUntil ? `jusqu'au ${dayMonth(s.validUntil.slice(0, 10))}` : "", choose));
    if (s.pending) rows.push(step("adresse de retour", false, "", comeBack));
    // La première étape à faire est déjà ouverte.
    if (!chosen.has("banque")) {
      const next = s.pending ? "adresse de retour" : !s.configured ? "clé enable banking" : !linked || left <= 14 ? "banque" : "";
      if (next) chosen.set("banque", next);
    }
  }
  return { title: data.balances.length ? euro(total()) : "aucun compte", rows, info: s ? [] : [["banque", bankError || "accessible seulement avec « npm start »", "warn"]] };
}

function choose(): Node[] {
  const out: Node[] = [];
  if (!banks.length) out.push(button(accessLeft() === Infinity ? "choisir ma banque" : "renouveler l'accès", async () => { banks = await bank.banks(); render(); }, { class: bankUrl ? "" : "p" }));
  else {
    const pick = options(banks.map((b, i) => [String(i), b.name]), "0", () => {}, "Banque");
    out.push(el("div", { class: "line" }, pick, button("continuer", async () => {
      const b = banks[pick.selectedIndex]!;
      bankUrl = (await bank.connect(b.name, b.validity)).url;
      status = await bank.status();
      render();
    }, { class: bankUrl ? "" : "p" })));
  }
  // Un vrai lien : la page de la banque s'ouvre dans une fenêtre avec sa barre d'adresse.
  if (bankUrl) out.push(el("p", {}, el("a", { href: bankUrl, target: "_blank", rel: "noopener noreferrer" }, "ouvrir le site de ma banque ↗")));
  return [...out, el("p", {}, "Tes identifiants se saisissent uniquement sur son site.")];
}

function comeBack(): Node[] {
  const back = el("input", { type: "text", placeholder: "https://…?code=…", "aria-label": "Adresse de retour" });
  return [el("div", { class: "line" }, back, button("valider", async () => { status = await bank.finish(back.value); bankUrl = ""; banks = []; chosen.delete("banque"); render(); await sync(); }, { class: "p" })),
    el("p", {}, "L'adresse de la page où la banque te renvoie, même si elle affiche une erreur.")];
}

async function main(): Promise<void> {
  $("#app").innerHTML = `
    <header id="top"><span class="logo" role="link" tabindex="0" aria-label="Retour au lanceur">fabric</span><nav id="nav"></nav></header>
    <h1 id="title"></h1>
    <main id="box">
      <div id="prompt"><input id="cmd" type="text" placeholder="Chercher une opération" aria-label="Chercher une opération" role="combobox" aria-expanded="true" aria-controls="list" spellcheck="false" autocomplete="off"><span id="side"></span></div>
      <div id="cols"><ul id="list" class="rows" role="listbox"></ul><section id="detail"></section></div>
      <div id="info"></div>
    </main>
    <footer id="keys"></footer>`;
  const opened = await openDocument({
    tool: "tracfin", suffix: ".tracfin.json", label: "Tracfin",
    create: async () => ({ text: writeFile(parseFile("")), name: "mon tracfin" })
  });
  if (!opened) return;
  $("#nav").append(...VIEWS.map(([id, label], i) => button(label, () => open(id), { "data-view": id, title: `Alt+${i + 1}` })));
  doc = opened;
  data = parseFile(doc.text);
  doc.onReload(t => { data = parseFile(t); render(); });
  const cmd = $<HTMLInputElement>("#cmd");
  cmd.oninput = () => { text = cmd.value; chosen.delete("recherche"); render(); $("#list").scrollTop = $("#detail").scrollTop = 0; };
  addEventListener("keydown", keys);
  render();
  cmd.focus();
  try { status = await bank.status(); }
  catch (e) { bankError = typeof e === "string" && e.startsWith("commande inconnue") ? "relance Fabric (npm start)" : ""; }
  render();
}

main().catch(e => { $("#app").textContent = `Tracfin : ${e instanceof Error ? e.message : String(e)}`; });
