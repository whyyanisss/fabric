import { test } from "node:test";
import assert from "node:assert/strict";
import { FormulaEditor } from "../src/core/math/edit.ts";
import { PALETTE, WORDS } from "../src/core/math/symbols.ts";
import { caretAt, carets, markedTex, nearest, vertical } from "../src/core/math/caret.ts";
import { typeset, typesetMarked } from "../src/core/math/typeset.ts";
import { formulaTex, parseTex } from "../src/core/math/tree.ts";

/** Touches entre chevrons (« <Tab> »), le reste est tapé. */
function write(keys: string, tex = ""): FormulaEditor {
  const f = new FormulaEditor(tex);
  for (const [, key, s] of keys.matchAll(/‹([\w+]+)›|([^‹]+)/g)) {
    if (s) { f.type(s); continue; }
    switch (key) {
      case "Tab": f.tab(); break;
      case "MajTab": f.tab(true); break;
      case "Droite": f.move(1); break;
      case "Gauche": f.move(-1); break;
      case "MajGauche": f.move(-1, true); break;
      case "MajDroite": f.move(1, true); break;
      case "Debut": f.edge(-1); break;
      case "Fin": f.edge(1); break;
      case "Retour": f.backspace(); break;
      case "Suppr": f.del(); break;
      case "Entree": f.enterKey(); break;
      case "MajEntree": f.newline(); break;
      case "CtrlZ": f.undo(); break;
      case "CtrlY": f.redo(); break;
      case "Tout": f.selectAll(); break;
      default: assert.fail(`touche ${key}`);
    }
  }
  return f;
}
/** Comparaison sans les espaces de mise en page du TeX. */
const norm = (s: string) => formulaTex(parseTex(s));
const gives = (keys: string, tex: string, from = "") => {
  const f = write(keys, from);
  assert.equal(norm(f.tex), norm(tex), `« ${keys} » donne ${f.tex}`);
  typeset(f.tex, true); // toujours composable
};

const TYPED: [string, string][] = [
  // Comme sur une calculatrice.
  ["1/(1+x^2)‹Tab›", String.raw`\frac{1}{1+x^2}`],
  ["f(x)=1/(1+x^2)‹Fin›‹Fin›", String.raw`f(x)=\frac{1}{1+x^2}`],
  ["x^2+1", "x^2+1"],
  ["x^(n+1)-1", "x^{n+1}-1"],
  ["e^(-t/tau) u(t)", String.raw`e^{-\frac{t}{\tau}}u(t)`],
  ["x_i^2+y", "x_i^2+y"],
  ["x^2_i+y", "x_i^2+y"],
  ["x_n/2+1", String.raw`\frac{x_n}{2}+1`],
  ["(a+b)/(c+d) = 2", String.raw`\frac{a+b}{c+d}=2`],
  ["1/(1+x)^2+1", String.raw`\frac{1}{(1+x)^2}+1`],
  ["-1/2", String.raw`-\frac12`],
  ["2pi f/3 ", String.raw`\frac{2\pi f}{3}`],
  ["sin(x)/x ", String.raw`\frac{\sin(x)}{x}`],
  ["sqrt1+x‹Tab›=y", String.raw`\sqrt{1+x}=y`],
  ["sqrt(t)+1", String.raw`\sqrt{t}+1`],
  ["sqrt(1+x^2)/2", String.raw`\frac{\sqrt{1+x^2}}{2}`],
  ["vec(u)=0", String.raw`\vec{u}=0`],
  ["x^2^3 ", "x^{2^3}"],
  ["e^-x+1", "e^{-x}+1"],
  ["x²+y³=1", "x^2+y^3=1"],
  ["3,14+f(x, y)", "3{,}14+f(x,y)"],
  // Mots et signes.
  ["omega=2*pi*f", String.raw`\omega=2\cdot\pi\cdot f`],
  ["epsilon+psi+theta", String.raw`\varepsilon+\psi+\theta`],
  ["x<=1<=>y>=2", String.raw`x\le1\Leftrightarrow y\ge2`],
  ["x->oo", String.raw`x\to\infty`],
  ["sinh x+sinc x", String.raw`\sinh x+\operatorname{sinc}x`],
  ["V_int=V_max", String.raw`V_{int}=V_{\max}`],
  // Bornes.
  ["sumk=0‹Tab›n‹Tab›x^k", String.raw`\sum_{k=0}^n x^k`],
  ["sum_(k = 0)^n x_k", String.raw`\sum_{k=0}^n x_k`],
  ["int0^1 f(x)", String.raw`\int_0^1 f(x)`],
  ["limx -> 0‹Tab›f(x)", String.raw`\lim_{x\to0}f(x)`],
  // Espaces, texte, accents du clavier français.
  ["x = 1 si x > 0", String.raw`x=1\text{ si }x>0`],
  ["5 V", String.raw`5\ V`],
  ["f = fréquence", String.raw`f=\text{fréquence}`],
  ["xê+1", "x^e+1"],
  ['a"max"', String.raw`a\text{max}`],
  ['V_"max"', String.raw`V_{\text{max}}`],
  // TeX tapé.
  [String.raw`\frac{1}{2}+\alpha `, String.raw`\frac12+\alpha`],
  [String.raw`\sum_{k=0}^{n}x_{i+1}`, String.raw`\sum_{k=0}^n x_{i+1}`],
  [String.raw`x \in \mathbb{R}`, String.raw`x\in\mathbb{R}`],
  [String.raw`\left(\frac{a}{b}\right)^2`, String.raw`\left(\frac ab\right)^2`],
  [String.raw`\begin{pmatrix}a&b`, String.raw`\begin{pmatrix}a&b\\{\square}&{\square}\end{pmatrix}`],
  [String.raw`\{1,2\}`, String.raw`\{1{,}2\}`],
  // Délimiteurs.
  ["|x|+|-y|", String.raw`|x|+|-y|`],
  ["x[n-1]+1", "x[n-1]+1"],
  ["[0;1)", "[0;1)"],
  ["a)", "a)"],
  ["(x^2)+1", "(x^2)+1"]
];
for (const [keys, tex] of TYPED) test(`taper « ${keys} »`, () => gives(keys, tex));

test("chaque mot reconnu et chaque bouton donnent une formule composable", () => {
  for (const w of WORDS.keys()) typeset(write(`a${w}`).tex, true);
  for (const [, what] of Object.values(PALETTE).flat()) {
    const f = write("a=");
    f.insert(what);
    typeset(f.tex, true);
    assert.notEqual(f.tex, "a=", what);
    f.undo();
    assert.equal(f.tex, "a=", `annuler ${what}`);
  }
});

test("un bouton appliqué à une sélection l'enveloppe", () => {
  const wrap = (what: string) => { const f = write("a+b‹Tout›"); f.insert(what); return norm(f.tex); };
  assert.equal(wrap("#frac"), norm(String.raw`\frac{a+b}{{\square}}`));
  assert.equal(wrap("#sqrt"), norm(String.raw`\sqrt{a+b}`));
  assert.equal(wrap("#paren"), "(a+b)");
  assert.equal(norm(write("a+b‹Tout›/2").tex), norm(String.raw`\frac{a+b}{2}`));
});

test("dans une case ouverte par un bouton, les opérateurs restent dans la case", () => {
  const f = new FormulaEditor("");
  f.insert("#frac"); f.type("1+x"); f.tab(); f.type("1-x"); f.tab(); f.type("=y");
  assert.equal(norm(f.tex), norm(String.raw`\frac{1+x}{1-x}=y`));
});

test("retour arrière : rouvre la case, puis défait l'enveloppe sans perdre le contenu", () => {
  gives("1/2‹Tab›‹Retour›", String.raw`\frac{1}{{\square}}`.replace("{{\\square}}", "{2}"));
  gives("1/2‹Tab›‹Retour›‹Retour›", String.raw`\frac{1}{{\square}}`);
  gives("1/2‹Tab›‹Retour›‹Retour›‹Retour›", "1");
  gives("x^2‹Tab›‹Retour›‹Retour›‹Retour›", "x");
  gives("(a+b)‹Debut›‹Droite›‹Retour›", "a+b");
  gives("ab‹Gauche›‹Suppr›", "a");
  gives("a+b‹Tout›‹Retour›", "");
  gives('x"si"‹Retour›', String.raw`x\text{s}`);
});

test("parenthèse devant une expression : elle la prend, et la fermante la coupe où on la tape", () => {
  gives("a+b‹Debut›(", "(a+b)");
  gives("a+b‹Debut›(‹Droite›)", "(a)+b");
});

test("Ctrl+Z rend les lettres d'un mot converti, puis défait la frappe ; Ctrl+Y la rétablit", () => {
  gives("pi‹CtrlZ›", "pi");
  gives("pi‹CtrlZ›‹CtrlZ›", "p");
  gives("pi‹CtrlZ›‹CtrlZ›‹CtrlY›‹CtrlY›", String.raw`\pi`);
  gives("1/2‹CtrlZ›‹CtrlZ›", "1");
  assert.equal(write("‹CtrlZ›").tex, "{\\square}");
});

test("morceaux et matrices : cases, lignes et colonnes", () => {
  const f = new FormulaEditor("");
  f.type("f(x)="); f.insert("#cases");
  f.type("1"); f.tab(); f.type("si x>=0"); f.tab(); f.type("0"); f.tab(); f.type("sinon ");
  assert.equal(norm(f.tex), norm(String.raw`f(x)=\begin{cases}1&\text{si }x\ge0\\0&\text{sinon }\end{cases}`));
  assert.equal(f.enterKey(), true);
  assert.equal(f.grid!.item.slots.length, 6);
  f.backspace();
  assert.equal(f.grid!.item.slots.length, 4, "retour arrière dans une ligne vide la retire");
  f.column(1); assert.equal(f.grid!.item.cols, 3);
  f.column(-1); assert.equal(f.grid!.item.cols, 2);
  f.line(-1); assert.equal(f.grid!.item.slots.length, 2);
  f.line(-1); assert.equal(f.grid!.item.slots.length, 2, "la dernière ligne reste");
  assert.equal(write("x").enterKey(), false, "hors d'un tableau, Entrée termine la formule");
});

test("Entrée dans un tableau : ligne vide suivante, puis sortie ; la fin retire les lignes vides", () => {
  const f = new FormulaEditor("");
  f.insert("#matrix"); f.type("1&2"); f.enterKey(); f.type("3&4");
  assert.equal(norm(f.tex), norm(String.raw`\begin{bmatrix}1&2\\3&4\end{bmatrix}`), "la deuxième ligne était déjà là");
  f.enterKey(); f.enterKey(); f.type("+1");
  assert.equal(norm(f.tex), norm(String.raw`\begin{bmatrix}1&2\\3&4\end{bmatrix}+1`));
  const done = (s: string) => { const g = write(s); g.finish(); return norm(g.tex); };
  assert.equal(done("\\begin{pmatrix}1&2"), norm(String.raw`\begin{pmatrix}1&2\end{pmatrix}`));
  assert.equal(done("y=a+b‹MajEntree›"), "y=a+b");
  assert.equal(done("y=a‹MajEntree›b‹MajEntree›"), norm(String.raw`\begin{aligned}y&=a\\&=b\end{aligned}`));
});

test("Maj+Entrée : calcul aligné sur le signe égal", () => {
  gives("y=a+b‹MajEntree›c", String.raw`\begin{aligned}y&=a+b\\&=c\end{aligned}`);
  gives("y=a+b‹MajEntree›c‹MajEntree›", String.raw`\begin{aligned}y&=a+b\\&=c\\&\end{aligned}`);
});

test("sélection au clavier, copie et collage de TeX", () => {
  const f = write("a+1/2‹Tab›‹MajGauche›");
  assert.equal(f.copy(), String.raw`\frac{1}{2}`);
  assert.equal(f.cutSelection(), String.raw`\frac{1}{2}`);
  assert.equal(f.tex, "a+");
  f.paste(String.raw`$\sqrt{x}$`);
  assert.equal(norm(f.tex), norm(String.raw`a+\sqrt{x}`));
});

test("l'arbre et le curseur restent cohérents après une frappe au hasard", () => {
  const keys = ["a", "x", "1", "+", "=", "/", "^", "_", "(", ")", "[", "|", "{", "}", " ", ",", "'", "\"", "é", "\\", "pi", "sum", "sqrt", "&", "<="];
  const acts: ((f: FormulaEditor) => void)[] = [f => f.tab(), f => f.tab(true), f => f.move(1), f => f.move(-1), f => f.move(1, true), f => f.move(-1, true), f => f.backspace(), f => f.backspace(), f => f.del(),
    f => f.undo(), f => f.redo(), f => f.enterKey(), f => f.edge(1), f => f.edge(-1), f => f.newline(), f => f.line(-1), f => f.column(1), f => f.insert("#cases"), f => f.insert("#frac"), f => f.selectAll()];
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  for (let run = 0; run < 150; run++) {
    const f = new FormulaEditor("");
    let log = "";
    for (let i = 0; i < 40; i++) {
      if (rnd(3)) { const k = keys[rnd(keys.length)]!; log += k; f.type(k); } else { const a = rnd(acts.length); log += `‹${a}›`; acts[a]!(f); }
      assert.ok(f.row === f.root || f.path.length > 0, `ligne du curseur perdue : ${log}`);
      assert.ok(f.at >= 0 && f.at <= f.row.length && (f.anchor === null || (f.anchor >= 0 && f.anchor <= f.row.length)), `position hors de la ligne : ${log}`);
    }
    assert.equal(formulaTex(parseTex(f.tex)), formulaTex(parseTex(formulaTex(parseTex(f.tex)))), log);
  }
});

/* ---------- Curseur ---------- */

function placed(tex: string) {
  const f = new FormulaEditor(tex), { render, boxes } = typesetMarked(markedTex(f.root), true);
  return { f, render, list: carets(f.root, boxes, { ...render, em: 3.7 }) };
}

test("le curseur avance de gauche à droite et se place dans les cases", () => {
  const { f, render, list } = placed(String.raw`a+\frac{1}{x+2}`);
  const root = list.filter(c => c.row === f.root), [num, den] = f.root[2]!.slots;
  for (let i = 1; i < root.length; i++) assert.ok(root[i]!.x > root[i - 1]!.x);
  const n = caretAt(list, num!, 1)!, d = caretAt(list, den!, 0)!;
  assert.ok(n.y1 < d.y1 && n.y0 < d.y0, "numérateur au-dessus du dénominateur");
  assert.equal(nearest(list, d.x, (d.y0 + d.y1) / 2)!.row, den);
  assert.equal(vertical(f.root, list, n, 1)!.row, den);
  assert.equal(vertical(f.root, list, d, -1)!.row, num);
  for (const c of list) assert.ok(c.x >= -0.5 && c.x <= render.w + 1 && Number.isFinite(c.y0));
});

test("flèches haut et bas : de l'exposant à la base, de la base à l'exposant voisin", () => {
  const { f, list } = placed("x^2+y"), sup = f.root[1]!.slots[0]!;
  assert.equal(vertical(f.root, list, caretAt(list, f.root, 1)!, -1)!.row, sup);
  assert.equal(vertical(f.root, list, caretAt(list, sup, 1)!, 1)!.row, f.root);
  assert.equal(vertical(f.root, list, caretAt(list, f.root, 4)!, 1), undefined);
});

test("formule vide, case vide et texte ont une position de curseur", () => {
  for (const tex of ["", String.raw`\frac{{\square}}{{\square}}`, String.raw`\text{si }x`, String.raw`\quad`, String.raw`x\ \ y`, String.raw`\begin{cases}{\square}&{\square}\\{\square}&{\square}\end{cases}`]) {
    const { f, list } = placed(tex);
    assert.ok(list.length > 0 && list.every(c => Number.isFinite(c.x) && Number.isFinite(c.y0) && c.y1 > c.y0), tex);
    assert.ok(caretAt(list, f.row, f.at));
  }
});
