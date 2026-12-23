import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync, verify } from "node:crypto";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { parseKelio, pdfText, textOps } from "../src/core/kelio.ts";
import { DEFAULT_CONTRACT, pay } from "../src/core/salary.ts";
import { parsePayslip } from "../src/core/payslip.ts";
import { categorize, cumulative, due, months, plan, recurring, usualMonths, type Tx } from "../src/core/budget.ts";
import { addSheet, addTransactions, parseFile } from "../src/core/file.ts";
import { bankCommands } from "../server/bank.ts";

/** Un faux bilan, aux mêmes positions que ceux de Kelio. */
async function sheet(total: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create(), page = doc.addPage([595, 842]), font = await doc.embedFont(StandardFonts.Helvetica);
  const at = (text: string, x: number, y: number) => page.drawText(text, { x, y, size: 6, font });
  at("Du 15/12/2026 au 15/01/2027", 420, 760);
  at("MAG - 10h - ALL (essai)", 110, 740);
  at("Effectif", 366, 730); at(total, 460, 730);
  at("sam. 19/12", 22, 634); at("H0C", 55, 634);
  ["06:13", "12:48", "13:09", "14:00"].forEach((t, i) => { at(t, 92 + i * 28, 634); at(t, 92 + i * 28, 616); });
  at("7:47", 326, 634); at("7:26", 351, 634);
  at("dim. 03/01", 22, 607); at("07:00", 92, 589); at("13:00", 120, 589); at("6:00", 326, 607); at("6:00", 351, 607);
  return doc.save({ useObjectStreams: false });
}

test("bilan Kelio : jours, présences retenues, changement d'année", async () => {
  const s = parseKelio(await pdfText(await sheet("13:26")));
  assert.equal(s.contractHours, 10);
  assert.deepEqual(s.days.map(d => [d.date, d.worked, d.planned]), [["2026-12-19", 446, 467], ["2027-01-03", 360, 360]]);
  assert.deepEqual(s.days[0]!.spans, [[373, 768], [789, 840]]);
});

test("un total qui ne tombe pas juste est signalé", async () => {
  await assert.rejects(async () => parseKelio(await pdfText(await sheet("20:00"))), /Lecture incomplète/);
});

const day = (date: string, worked: number, spans: [number, number][] = []) => ({ date, worked, planned: worked, spans, events: "" });

/** Tous les jours d'un mois (et de la semaine d'avant), travaillés ou non, comme dans les bilans. */
const calendar = (worked: Record<string, number>) => Array.from({ length: 45 }, (_, i) => {
  const date = new Date(Date.parse("2026-10-20") + i * 864e5).toISOString().slice(0, 10);
  return day(date, worked[date] ?? 0);
});
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);

test("salaire : base et pause, heures complémentaires à la semaine, dimanche, retenues", () => {
  const c = { ...DEFAULT_CONTRACT, rate: 12, extraRate: 14, sunday: 30, perHour: 0.3, seniority: 2, contributions: 20, extraRelief: 10, mealShare: 3.5, netExtra: 7 };
  // Une semaine de 12 h 31 (10 h 31 de contrat effectif arrondies : 2 h 59 en plus), dont un dimanche de 6 h.
  const p = pay(calendar({ "2026-11-07": 391, "2026-11-08": 360 }), "2026-11", c);
  const threshold = 600 / 1.05, extra = (751 - threshold) / 60, base = 10 * 52 / 12 / 1.05;
  near(p.extraHours, extra);
  const extraPay = (1.1 + (extra - 1) * 1.25) * 14;
  const basic = base * 12 + extraPay + (base + extra) * 0.05 * 12 + 6 * 12 * 0.3;
  near(p.gross, basic * 1.02 + 751 / 60 * 0.3);
  near(p.net, p.gross * 0.8 + extraPay * 0.1 - 2 * 3.5 + 7);
  assert.equal(p.warnings.length, 0);
});

test("salaire : la semaine commencée le mois d'avant compte, et les jours absents sont signalés", () => {
  const c = { ...DEFAULT_CONTRACT, rate: 10 };
  const p = pay(calendar({ "2026-10-31": 420, "2026-11-01": 335 }), "2026-11", c);
  near(p.extraHours, (755 - 600 / 1.05) / 60);
  assert.equal(p.worked, 335);
  assert.match(pay([day("2026-11-01", 335)], "2026-11", c).warnings[0]!, /26\/10\/2026/);
});

test("texte placé par le repère (q, cm, Q), écrit deux fois", () => {
  const items = textOps("q 1 0 0 1 10 500 cm BT 1 0 0 1 390 0 Tm (508,02) Tj (508,02) Tj ET 1 0 0 1 0 -9 cm BT 1 0 0 1 390 0 Tm (81,80) Tj ET Q", 0);
  assert.deepEqual(items.map(i => [i.x, i.y, i.text]), [[400, 500, "508,02"], [400, 491, "81,80"]]);
});

test("fiche de paie : les réglages repris", () => {
  const items: { page: number; x: number; y: number; text: string }[] = [];
  const line = (y: number, label: string, base = "", rate = "", amount = "") => {
    for (const [x, text] of [[28, label], [290, base], [345, rate], [400, amount]] as const) if (text) items.push({ page: 0, x, y, text });
  };
  line(800, "Période de paie du  1/11/2026 au 30/11/2026");
  line(700, "1010 Salaire de base TTE", "41,27", "12,000", "495,24");
  line(690, "1728 Majoration dimanche  30%", "22,00", "3,600", "79,20");
  line(680, "2510 Heures Complémentaires 110%", "4,00", "15,400", "61,60");
  line(670, "2770 Pause conventionnelle", "2,06", "12,000", "24,72");
  line(660, "8810 Prime d'Ancienneté", "300,00", "0,020", "6,00");
  line(650, "9990 BRUT", "", "", "1000,00");
  line(640, "19915 Tickets restaurants", "9,00", "3,500", "31,50");
  line(630, "29100 Net à payer avant impôt", "", "", "760,00");
  items.push({ page: 0, x: 17, y: 100, text: "Charges Salariales" }, { page: 0, x: 174, y: 100, text: "200,00" });
  const s = parsePayslip(items);
  assert.deepEqual([s.month, s.gross, s.netBeforeTax], ["2026-11", 1000, 760]);
  assert.deepEqual(s.contract, { rate: 12, paidBreak: 5, weeklyHours: 10, sunday: 30, extraRate: 14, seniority: 2, contributions: 20, mealShare: 3.5 });
});

const tx = (id: string, date: string, amount: number, label: string, account = "a"): Tx => ({ id, account, date, amount, label });

test("catégories, virements internes et mois", () => {
  const txs = [tx("1", "2026-11-02", -20, "CARTE 01/11 CORA LYON"), tx("2", "2026-11-28", 600, "VIR SEPA CORA SARL"),
    tx("3", "2026-11-05", -100, "VIR vers compte", "a"), tx("4", "2026-11-05", 100, "VIR recu", "b"), tx("5", "2026-11-09", -50, "VIR LIVRET A")];
  const cats = categorize(txs, {}, "cora");
  assert.deepEqual([...cats.values()], ["Courses", "Salaire", "Virement interne", "Virement interne", "Épargne"]);
  const [m] = months(txs, cats);
  assert.deepEqual([m!.income, m!.expense], [600, 20]);
  assert.equal(categorize(txs, { "CORA LYON": "Loisirs" }, "").get("1"), "Loisirs");
});

test("catégories : des mots entiers, et la règle la plus précise d'abord", () => {
  const expected: [string, string][] = [
    ["CARTE ALIMENTATION GENERALE 08/12", "Courses"], ["CARTE LIME RIDE", "Transport"], ["PRESTATION COIFFEUR", "Achats"], ["STATION SERVICE A6", "Transport"],
    ["TRANSACTION REFUSEE", "Autre"], ["CARTE ACTION 1234", "Achats"], ["PRLV ACTION LOGEMENT", "Logement"],
    ["COTISATION MUTUELLE ETUDIANTE", "Santé"], ["COTISATION CARTE VISA", "Frais bancaires"], ["FRAIS TENUE DE COMPTE", "Frais bancaires"], ["CARTE GRAND FRAIS CRETEIL", "Courses"],
    ["CARTE BOULANGERIE DU PARC", "Courses"], ["CARTE BOULANGER LYON", "Achats"], ["CARTE UBER EATS", "Restauration"], ["CARTE UBER TRIP", "Transport"],
    ["LOYER CROUS", "Logement"], ["CARTE CROUS PARIS", "Restauration"], ["CARTE CROUSTY POULET", "Restauration"], ["CARTE CAFÉ DE LA GARE", "Restauration"],
    ["CANAL+ FRANCE", "Abonnements"], ["PRLV CLAUDE.AI", "Abonnements"], ["PAYPAL *SPOTIFY", "Abonnements"], ["CARTE H&M 075", "Achats"], ["VIR SEPA CAMARADE", "Virements"]
  ];
  const cats = categorize(expected.map(([label], i) => tx(String(i), "2026-12-01", -5, label)), {}, "");
  assert.deepEqual(expected.map(([label], i) => [label, cats.get(String(i))]), expected);
});

test("un remboursement réduit la dépense, il n'est pas un revenu", () => {
  const txs = [tx("1", "2026-12-02", -50, "CARTE ZARA PARIS"), tx("2", "2026-12-08", 20, "CARTE ZARA PARIS"), tx("3", "2026-12-09", 30, "VIR CAMARADE")];
  const [m] = months(txs, categorize(txs, { "ZARA PARIS": "Achats" }, ""));
  assert.deepEqual([m!.income, m!.expense, m!.byCategory.get("Achats")], [30, 30, 30]);
});

test("prélèvements encore attendus ce mois-ci", () => {
  const monthly = (name: string, last: string) => recurring([2, 1, 0].map(n => {
    const m = new Date(Date.UTC(+last.slice(0, 4), +last.slice(5, 7) - 1 - n, 1)).toISOString().slice(0, 7);
    const length = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
    return tx(m, `${m}-${String(Math.min(length, +last.slice(8))).padStart(2, "0")}`, -10, name);
  }), new Map(), last)[0]!;
  const names = (read: string, ...all: ReturnType<typeof monthly>[]) => due(all, read).map(d => [d.name, d.date]);
  assert.deepEqual(names("2026-12-20", monthly("FIN", "2026-11-28"), monthly("RETARD", "2026-11-18"), monthly("ARRETE", "2026-11-05"), monthly("PASSE", "2026-12-08")),
    [["RETARD", "2026-12-18"], ["FIN", "2026-12-28"]]);
  assert.deepEqual(names("2027-02-10", monthly("LE TRENTE", "2027-01-31")), [["LE TRENTE", "2027-02-28"]]);
  assert.deepEqual(names("2027-01-02", monthly("AN", "2026-12-04")), [["AN", "2027-01-04"]], "l'année suivante");
});

test("objectif : une date passée n'est pas « dans un mois »", () => {
  const goal = { label: "", target: 1000, saved: 400, deadline: "2026-12-01" };
  const p = plan(goal, [], "2026-12-20");
  assert.deepEqual([p.overdue, p.monthsLeft, p.perMonth], [true, 0, 0]);
  assert.equal(plan({ ...goal, saved: 1000 }, [], "2026-12-20").overdue, false, "objectif atteint à temps");
  assert.equal(plan({ ...goal, deadline: "2026-12-31" }, [], "2026-12-20").monthsLeft, 1);
});

test("dépenses récurrentes et objectif", () => {
  const txs = ["09", "10", "11"].map(m => tx(m, `2026-${m}-05`, -13.49, `PRLV SEPA NETFLIX ${m}`));
  assert.deepEqual(recurring(txs, categorize(txs, {}, ""), "2026-11-20").map(r => [r.name, r.count]), [["NETFLIX", 3]]);
  const history = ["2026-12", "2026-11", "2026-10", "2026-09"].map(month => ({ month, income: 700, expense: 500, byCategory: new Map() }));
  const p = plan({ label: "", target: 1000, saved: 400, deadline: "2027-03-01" }, history, "2026-12-20");
  assert.deepEqual([p.remaining, p.monthsLeft, p.perMonth, p.average, p.reachedOn], [600, 3, 200, 200, "2027-03"]);
});

test("imports successifs : rien en double, l'ancien est gardé", () => {
  const f = parseFile("");
  addSheet(f, { contractHours: 24, days: [day("2026-11-21", 100)] });
  addSheet(f, { contractHours: 35, days: [day("2026-11-21", 200)] });
  assert.deepEqual([f.days.length, f.days[0]!.worked, f.contract.weeklyHours], [1, 200, 24]);
  addTransactions(f, [tx("old", "2026-01-01", -1, "x"), tx("new", "2026-11-01", -1, "y")], "2026-01-01");
  addTransactions(f, [tx("new", "2026-11-01", -1, "y")], "2026-10-01");
  assert.deepEqual(f.transactions.map(t => t.id), ["new", "old"]);
});

test("Enable Banking : jeton signé, connexion, lecture paginée", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tracfin-"));
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const keyPath = join(dir, "app-123.pem");
  writeFileSync(keyPath, privateKey.export({ type: "pkcs8", format: "pem" }));
  let asked = "";
  const fake = (async (url: string, init: RequestInit) => {
    const u = new URL(url);
    const [head, payload, signature] = (init.headers as Record<string, string>).authorization!.slice(7).split(".");
    assert.ok(verify("sha256", Buffer.from(`${head}.${payload}`), publicKey, Buffer.from(signature!, "base64url")));
    assert.equal(JSON.parse(Buffer.from(head!, "base64url").toString()).kid, "app-123");
    const reply = (v: object) => new Response(JSON.stringify(v));
    if (u.pathname === "/application") return reply({ redirect_urls: ["https://localhost/retour"] });
    if (u.pathname === "/auth") { asked = JSON.parse(init.body as string).state; return reply({ url: "https://banque.example/ok" }); }
    if (u.pathname === "/sessions") return reply({ accounts: [{ uid: "u1", account_id: { iban: "FR761234" }, name: "Courant" }] });
    if (u.pathname.endsWith("/balances")) return reply({ balances: [{ balance_amount: { amount: "42.50", currency: "EUR" }, balance_type: "CLBD" }] });
    const t = { transaction_amount: { amount: "3.00", currency: "EUR" }, credit_debit_indicator: "DBIT", booking_date: "2026-12-01", creditor: { name: "CAFE" } };
    return u.searchParams.has("continuation_key") ? reply({ transactions: [{ ...t, status: "PDNG" }, t] }) : reply({ transactions: [t], continuation_key: "p2" });
  }) as typeof fetch;

  const api = bankCommands(join(dir, "state.json"), fake);
  assert.equal((await api.tracfin_bank_configure({ keyPath })).redirectUrl, "https://localhost/retour");
  await api.tracfin_bank_connect({ name: "Banque", validity: 7776000 });
  await assert.rejects(api.tracfin_bank_finish({ redirected: "https://localhost/retour?code=c&state=faux" }), /ne correspond pas/);
  assert.deepEqual((await api.tracfin_bank_finish({ redirected: `https://localhost/retour?code=c&state=${asked}` })).accounts, ["Courant …1234"]);
  const r = await api.tracfin_bank_sync({ since: "2026-10-01" });
  assert.equal(r.balances[0]!.amount, 42.5);
  assert.deepEqual(r.transactions.map(t => [t.amount, t.label]), [[-3, "CAFE"], [-3, "CAFE"]]);
  assert.notEqual(r.transactions[0]!.id, r.transactions[1]!.id);
  assert.ok(!readFileSync(join(dir, "state.json"), "utf8").includes("PRIVATE KEY"));
});

test("Enable Banking : les erreurs disent quoi faire", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tracfin-")), keyPath = join(dir, "app.pem"), state = join(dir, "state.json");
  writeFileSync(keyPath, generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }));
  const write = (key: string) => writeFileSync(state, JSON.stringify({ appId: "app", keyPath: key, accounts: [{ uid: "u", key: "k", name: "Courant" }] }));
  const sync = (reply: () => Promise<Response>) => bankCommands(state, reply as unknown as typeof fetch).tracfin_bank_sync({ since: "2026-12-01" });
  const refuse = (status: number, error: string) => () => Promise.resolve(new Response(JSON.stringify({ code: status, error }), { status }));
  write(keyPath);
  await assert.rejects(sync(refuse(401, "EXPIRED_SESSION")), /accès à ta banque est terminé/);
  await assert.rejects(sync(refuse(429, "ASPSP_RATE_LIMIT_EXCEEDED")), /réessaie demain/);
  await assert.rejects(sync(refuse(400, "ASPSP_ERROR")), /ne répond pas/);
  await assert.rejects(sync(refuse(401, "UNAUTHORIZED_ACCESS")), /refuse ta clé/);
  await assert.rejects(sync(refuse(422, "WRONG_REQUEST")), /\(422\).*WRONG_REQUEST/);
  await assert.rejects(sync(() => Promise.reject(new TypeError("fetch failed"))), /injoignable/);
  write(join(dir, "ailleurs.pem"));
  await assert.rejects(sync(refuse(500, "")), /introuvable/);
});

test("argent reçu : remboursement, vente, paie, sans correction à la main", () => {
  const cat = (label: string, employer = "CORA") => categorize([tx("1", "2026-12-02", 20, label)], {}, employer).get("1");
  assert.deepEqual([cat("CARTE ZARA PARIS"), cat("AVOIR CARTE CORA PARIS"), cat("VIR SEPA CORA SARL"), cat("VIR INST MME CORALIE"), cat("VIR CAF DE PARIS"), cat("CARTE VINTED")],
    ["Achats", "Courses", "Salaire", "Revenus", "Revenus", "Revenus"]);
  const txs = [tx("1", "2026-12-02", -50, "CARTE ZARA PARIS"), tx("2", "2026-12-08", 20, "CARTE ZARA PARIS")];
  const [m] = months(txs, categorize(txs, {}, ""));
  assert.deepEqual([m!.income, m!.expense], [0, 30]);
});

test("libellés collés à un numéro ou à un signe", () => {
  const labels: [string, string][] = [["PRLV BASIC-FIT", "Abonnements"], ["CARTE UBER   *EATS", "Restauration"], ["CARTE LIDL1234", "Courses"], ["CARTE LECLERCDRIVE", "Courses"],
    ["CARTE STATIONNEMENT PARIS", "Transport"], ["PRLV LIVRETA", "Épargne"], ["CARTE CHATEAU D'EAU", "Autre"], ["PRLV EAU DE PARIS", "Logement"]];
  const cats = categorize(labels.map(([l], i) => tx(String(i), "2026-12-01", -5, l)), {}, "");
  assert.deepEqual(labels.map(([l], i) => [l, cats.get(String(i))]), labels);
});

test("prélèvement retardé par un week-end, deux abonnements au même endroit, virement vers un livret", () => {
  const list = (label: string, amount: number, ...dates: string[]) => dates.map(d => tx(label + d + amount, d, amount, label));
  const coming = (read: string, txs: Tx[], savings = false) => due(recurring(txs, categorize(txs, {}, ""), read, savings), read).map(d => [d.amount, d.date]);
  assert.deepEqual(coming("2026-11-20", list("LOYER X", -600, "2026-08-31", "2026-09-30", "2026-11-02")), [[600, "2026-11-30"]]);
  assert.deepEqual(coming("2026-12-20", list("LOYER X", -600, "2026-09-30", "2026-10-30", "2026-12-01")), [[600, "2026-12-30"]]);
  const free = [...list("PRLV FREE", -20, "2026-09-05", "2026-10-05", "2026-11-05", "2026-12-05"), ...list("PRLV FREE", -30, "2026-09-25", "2026-10-25", "2026-11-25")];
  assert.deepEqual(coming("2026-12-20", free), [[30, "2026-12-25"]]);
  const saving = list("VIR LIVRET A", -100, "2026-09-28", "2026-10-28", "2026-11-28");
  assert.deepEqual([coming("2026-12-20", saving), coming("2026-12-20", saving, true)], [[], [[100, "2026-12-28"]]]);
});

test("dépenses cumulées et mois habituels", () => {
  const tx = (id: string, date: string, amount: number, label: string): Tx => ({ id, account: "a", date, amount, label });
  const txs = [tx("1", "2026-11-02", -10, "CARTE LIDL"), tx("2", "2026-11-04", -5, "CARTE SNCF"), tx("3", "2026-11-04", 900, "VIR SALAIRE"),
    tx("4", "2026-11-05", -100, "VIR LIVRET A"), tx("5", "2026-11-06", 4, "CARTE LIDL"), tx("6", "2026-10-06", -1, "CARTE LIDL"), tx("7", "2026-09-06", -1, "CARTE LIDL"), tx("8", "2026-08-06", -1, "CARTE LIDL")];
  const cats = categorize(txs, {}, ""), sum = cumulative(txs, cats, "2026-11"), history = months(txs, cats);
  assert.equal(sum.length, 30);
  assert.deepEqual(sum.slice(0, 7), [0, 10, 10, 15, 15, 11, 11], "salaire et épargne à part, remboursement déduit");
  assert.equal(sum.at(-1), history[0]!.expense, "même total que le mois");
  assert.deepEqual(usualMonths(history, "2026-11").map(m => m.month), ["2026-10", "2026-09"], "le plus ancien, tronqué, ne compte pas");
  assert.deepEqual(usualMonths(history, "2026-10"), [], "un seul mois n'est pas une habitude");
});
