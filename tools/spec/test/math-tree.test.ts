import { test } from "node:test";
import assert from "node:assert/strict";
import { formulaTex, parseTex, rowTex, type Item } from "../src/core/math/tree.ts";
import { typeset, typesetMarked } from "../src/core/math/typeset.ts";

/** Formules de cours, dont celles que l'ancien panneau savait produire. */
const CORPUS = [
  String.raw`f(x) = \frac{1}{1 + x^2}`,
  String.raw`x_i^2 + x^{n+1} - y'`,
  String.raw`f'^2 + \alpha\beta \cdot \omega_0 t`,
  String.raw`\sqrt{1 + \sqrt[3]{x}}`,
  String.raw`\sum_{k=0}^{n} \frac{x^k}{k!} \xrightarrow{n} e^x`,
  String.raw`\int_{-\infty}^{+\infty} e^{-j 2\pi f t} \,dt`,
  String.raw`\lim_{x \to 0} \frac{\sin x}{x} = 1`,
  String.raw`f(x) = \begin{cases} x^2 & \text{si } x \ge 0 \\ 0 & \text{sinon} \end{cases}`,
  String.raw`A = \begin{bmatrix} a & b \\ c & d \end{bmatrix}`,
  String.raw`\left( \frac{a}{b} \right)^2 + \left| x \right|`,
  String.raw`\left[ 0 ; 1 \right[`,
  String.raw`x[n-1] \in [0, 1)`,
  String.raw`\overline{A \cdot B} = \overline{A} + \overline{B}`,
  String.raw`\vec{u} \cdot \vec{v} = \|u\| \|v\| \cos\theta`,
  String.raw`3{,}14 \mathrm{V} \mathbb{R}`,
  String.raw`\begin{aligned} a &= b + c \\ &= d \end{aligned}`,
  String.raw`\underbrace{a+b}_{\text{somme}} \Rightarrow -x`,
  String.raw`{\rm d}x / 2`,
  String.raw`\begin{array}{cc} a & b \\ c & d \end{array}`,
  String.raw`\operatorname{sinc}(\pi x) = -\frac12`,
  String.raw`]0, 1[ \cup (((`,
  String.raw`\frac{-1}{=} (-x) \{ a \mid b \}`
];

const strip = (r: Item[]): unknown => r.map(({ id: _i, typed: _t, slots, ...rest }) => ({ ...rest, slots: slots.map(strip) }));

for (const tex of CORPUS) {
  test(`lue puis réécrite, la formule garde son dessin : ${tex}`, () => {
    const root = parseTex(tex), again = formulaTex(root);
    const a = typeset(tex, true), b = typeset(again, true);
    assert.ok(Math.abs(a.w - b.w) < 0.02 && Math.abs(a.h - b.h) < 0.02, `${again} : ${a.w}×${a.h} devient ${b.w}×${b.h}`);
    assert.deepEqual(strip(parseTex(again)), strip(root), "relecture stable");
  });
  test(`les repères de position ne changent pas le dessin : ${tex}`, () => {
    const root = parseTex(tex);
    const marked = rowTex(root, { item: i => `i${i.id}`, hole: (i, k) => `h${i?.id ?? 0}_${k}` });
    const { render, boxes } = typesetMarked(marked, true);
    // Une case vide d'un calcul aligné n'est montrée que pendant la saisie.
    if (!marked.includes("{\\square}")) assert.equal(render.d, typeset(formulaTex(root), true).d, marked);
    assert.ok(boxes.size > 0);
    for (const b of boxes.values()) assert.ok(b.x1 >= b.x0 && b.x1 <= render.w + 0.5 && b.em > 0);
  });
}

test("une case vide s'enregistre en carré et se relit vide", () => {
  const root = parseTex(String.raw`\frac{{\square}}{2}`);
  assert.equal(root[0]!.slots[0]!.length, 0);
  assert.equal(formulaTex(root), String.raw`\frac{{\square}}{2}`);
  assert.equal(formulaTex([]), String.raw`{\square}`);
  assert.deepEqual(parseTex(String.raw`{\square}`), []);
});

test("une source que l'arbre ne comprend pas est gardée telle quelle", () => {
  for (const tex of [String.raw`\frac{1}{`, String.raw`a } b`, String.raw`\begin{cases} a`]) assert.equal(formulaTex(parseTex(tex)), tex);
});

test("beaucoup de parenthèses ouvertes ne ralentissent pas la lecture", () => {
  const t = performance.now();
  assert.equal(formulaTex(parseTex("(".repeat(200))), "(".repeat(200));
  assert.ok(performance.now() - t < 500);
});

test("la barre au-dessus d'une expression a la largeur de l'expression", () => {
  const r = typeset(String.raw`\overline{A \cdot B}`, true), v = r.d.match(/-?\d+(\.\d+)?/g)!.map(Number), xs = v.filter((_, i) => i % 2 === 0);
  assert.ok(Math.max(...xs) <= r.w + 0.01 && Math.min(...xs) >= -0.01, `${Math.min(...xs)} … ${Math.max(...xs)} pour ${r.w}`);
});

test("les lettres accentuées du texte sont dessinées", () => {
  const a = typeset(String.raw`\text{frequence}`, true), b = typeset(String.raw`\text{fréquence}`, true);
  assert.ok(b.d.length > a.d.length, "l'accent s'ajoute aux lettres");
  assert.ok(Math.abs(a.w - b.w) < 0.05, `${a.w} / ${b.w}`);
  assert.ok(typeset(String.raw`\text{reçu où}`, true).d.length > 0);
});
