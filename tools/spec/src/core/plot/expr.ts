/**
 * Expressions d'une variable x, écrites comme au brouillon : « 2x + 1 », « 3 sin(2 pi x) », « exp(-x/2) u(x) »,
 * « x < 0 ? 0 : 1 - exp(-x) ». Analyse descendante, sans `eval` (interdit par la politique de sécurité des pages).
 */

type Fn = (x: number) => number;

const FUNCTIONS: Record<string, (...a: number[]) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  sh: Math.sinh, ch: Math.cosh, th: Math.tanh, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  exp: Math.exp, ln: Math.log, log: Math.log10, log2: Math.log2, sqrt: Math.sqrt, abs: Math.abs,
  floor: Math.floor, ceil: Math.ceil, round: Math.round, sign: Math.sign, min: Math.min, max: Math.max,
  /** Échelon, porte unité, sinus cardinal, dent de scie, carré. */
  u: t => (t >= 0 ? 1 : 0), rect: t => (Math.abs(t) <= 0.5 ? 1 : 0), sinc: t => (t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t)),
  saw: t => t - Math.floor(t), square: t => (t - Math.floor(t) < 0.5 ? 1 : -1), mod: (a, b) => a - b! * Math.floor(a / b!)
};
const CONSTANTS: Record<string, number> = { pi: Math.PI, "π": Math.PI, e: Math.E };
const COMPARE: Record<string, (a: number, b: number) => boolean> = {
  "<": (a, b) => a < b, ">": (a, b) => a > b, "<=": (a, b) => a <= b, ">=": (a, b) => a >= b, "==": (a, b) => a === b
};

export function compile(source: string): Fn {
  const tokens = source.match(/\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[A-Za-zπ][A-Za-z0-9]*|<=|>=|==|\S/g) ?? [];
  let at = 0;
  const peek = () => tokens[at];
  const take = (t?: string): string => {
    const got = tokens[at++];
    if (got === undefined) throw new Error("expression incomplète");
    if (t !== undefined && got !== t) throw new Error(`« ${t} » attendu avant « ${got} »`);
    return got;
  };

  const ternary = (): Fn => {
    const left = sum(), op = peek();
    if (!op || !COMPARE[op]) return left;
    take();
    const right = sum(), cmp = COMPARE[op]!;
    if (peek() !== "?") return x => (cmp(left(x), right(x)) ? 1 : 0);
    take("?");
    const yes = ternary();
    take(":");
    const no = ternary();
    return x => (cmp(left(x), right(x)) ? yes(x) : no(x));
  };
  const sum = (): Fn => {
    let f = product();
    while (peek() === "+" || peek() === "-" || peek() === "−") {
      const minus = take() !== "+", a = f, b = product();
      f = minus ? x => a(x) - b(x) : x => a(x) + b(x);
    }
    return f;
  };
  const product = (): Fn => {
    let f = unary();
    for (;;) {
      const t = peek(), a = f;
      if (t === "*" || t === "·" || t === "×") { take(); const b = unary(); f = x => a(x) * b(x); }
      else if (t === "/") { take(); const b = unary(); f = x => a(x) / b(x); }
      // Produit implicite : « 2x », « 2 sin(x) », « (x+1)(x-1) ».
      else if (t !== undefined && /^[\dA-Za-zπ(]/.test(t)) { const b = power(); f = x => a(x) * b(x); }
      else return f;
    }
  };
  const unary = (): Fn => {
    const t = peek();
    if (t === "-" || t === "−") { take(); const f = unary(); return x => -f(x); }
    if (t === "+") { take(); return unary(); }
    return power();
  };
  const power = (): Fn => {
    const base = atom();
    if (peek() !== "^") return base;
    take();
    const exp = unary();
    return x => base(x) ** exp(x);
  };
  const atom = (): Fn => {
    const t = take();
    if (/^\d/.test(t)) { const v = Number(t); return () => v; }
    if (t === "(") { const f = ternary(); take(")"); return f; }
    if (t === "|") { const f = sum(); take("|"); return x => Math.abs(f(x)); }
    if (t === "x" || t === "t" || t === "n") return x => x;
    if (Object.hasOwn(CONSTANTS, t)) { const v = CONSTANTS[t]!; return () => v; }
    if (Object.hasOwn(FUNCTIONS, t)) {
      const fn = FUNCTIONS[t]!;
      take("(");
      const args = [ternary()];
      while (peek() === ",") { take(); args.push(ternary()); }
      take(")");
      return x => fn(...args.map(a => a(x)));
    }
    throw new Error(`« ${t} » inconnu`);
  };

  const f = ternary();
  if (at < tokens.length) throw new Error(`« ${tokens[at]} » en trop`);
  return f;
}
