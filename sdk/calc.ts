/**
 * Calculs tapés dans Ctrl+K ou au lanceur : `24/7*3`, `64Ki/64`, `0x3F en binaire`, `log2(4096)`, `1<<12`.
 * Pur, sans `eval`. Une phrase qui n'est pas un calcul rend null.
 */
const UNITS: Record<string, number> = { ki: 1024, mi: 1024 ** 2, gi: 1024 ** 3, ti: 1024 ** 4, k: 1e3, m: 1e6, g: 1e9, t: 1e12 };
const FN: Record<string, (x: number) => number> = { log2: Math.log2, log: Math.log10, ln: Math.log, sqrt: Math.sqrt, racine: Math.sqrt, abs: Math.abs, arrondi: Math.round, ceil: Math.ceil, floor: Math.floor };
/** Du plus faible au plus fort. */
const LEVELS: string[][] = [["|"], ["&"], ["<<", ">>"], ["+", "-"], ["*", "/", "%"]];
const TO: [RegExp, number][] = [[/\s+en\s+bin(aire)?$/i, 2], [/\s+en\s+(hexa?|hexad[ée]cimal)$/i, 16], [/\s+en\s+d[ée]c(imal)?$/i, 10], [/\s+en\s+octal$/i, 8]];

export interface Result { value: number; text: string; /** Les autres écritures d'un entier. */ also: string }

type Token = number | string;
function tokens(s: string): Token[] | null {
  const out: Token[] = [], re = /\s*(?:(0x[\da-f_]+|0b[01_]+)|(\d+(?:[.,]\d+)?|[.,]\d+)\s?(?:([KMGT]i?)(?:[oB](?![a-z]))?(?![a-z\d]))?|([a-z]+\d*)(?=\()|(<<|>>|\*\*|[-+*/%^&|~()×÷−]))/iy;
  let at = 0;
  while (at < s.length) {
    if (!s.slice(at).trim()) break;
    re.lastIndex = at;
    const m = re.exec(s);
    if (!m) return null;
    at = re.lastIndex;
    if (m[1]) out.push(Number(m[1].replaceAll("_", "")));
    else if (m[2]) out.push(Number(m[2].replace(",", ".")) * (m[3] ? UNITS[m[3].toLowerCase()]! : 1));
    else if (m[4]) { if (!FN[m[4].toLowerCase()]) return null; out.push(m[4].toLowerCase()); }
    else out.push(({ "×": "*", "÷": "/", "−": "-", "**": "^" } as Record<string, string>)[m[5]!] ?? m[5]!);
  }
  return out;
}

const big = (a: number, b: number, f: (x: bigint, y: bigint) => bigint): number => (Number.isSafeInteger(a) && Number.isSafeInteger(b) ? Number(f(BigInt(a), BigInt(b))) : NaN);
const OPS: Record<string, (a: number, b: number) => number> = {
  "+": (a, b) => a + b, "-": (a, b) => a - b, "*": (a, b) => a * b, "/": (a, b) => a / b, "%": (a, b) => a % b,
  "|": (a, b) => big(a, b, (x, y) => x | y), "&": (a, b) => big(a, b, (x, y) => x & y),
  "<<": (a, b) => (b >= 0 && b < 64 ? a * 2 ** b : NaN), ">>": (a, b) => (b >= 0 && b < 64 ? Math.floor(a / 2 ** b) : NaN)
};

function evaluate(list: Token[]): number {
  let i = 0;
  const binary = (n: number): number => {
    if (n === LEVELS.length) return unary();
    let a = binary(n + 1);
    while (typeof list[i] === "string" && LEVELS[n]!.includes(list[i] as string)) { const op = list[i++] as string; a = OPS[op]!(a, binary(n + 1)); }
    return a;
  };
  const unary = (): number => {
    if (list[i] === "-") { i++; return -unary(); }
    if (list[i] === "+") { i++; return unary(); }
    if (list[i] === "~") { i++; return -unary() - 1; }
    const a = atom();
    if (list[i] === "^") { i++; return a ** unary(); }
    return a;
  };
  const atom = (): number => {
    const t = list[i++];
    if (typeof t === "number") return t;
    if (t === "(" || (t && FN[t] && list[i++] === "(")) { const v = binary(0); if (list[i++] !== ")") throw new Error(); return t === "(" ? v : FN[t!]!(v); }
    throw new Error();
  };
  const v = binary(0);
  if (i !== list.length) throw new Error();
  return v;
}

const group = (digits: string, n: number) => digits.replace(new RegExp(`\\B(?=(?:.{${n}})+$)`, "g"), "_");
function write(v: number, base: number): string {
  const sign = v < 0 ? "-" : "", a = Math.abs(v);
  if (base === 2) return `${sign}0b${group(a.toString(2), 4)}`;
  if (base === 16) return `${sign}0x${a.toString(16).toUpperCase()}`;
  if (base === 8) return `${sign}0o${a.toString(8)}`;
  return Number.isInteger(v) && a < 1e15 ? String(v) : String(Number(v.toPrecision(10))).replace(".", ",");
}

export function calc(typed: string): Result | null {
  let s = typed.trim().replace(/^=/, "").replace(/=$/, "").trim(), base = 0;
  for (const [re, b] of TO) if (re.test(s)) { s = s.replace(re, ""); base = b; break; }
  const list = tokens(s);
  // Un nombre seul n'est pas un calcul, sauf écrit autrement qu'en décimal ou avec une unité.
  if (!list?.length || (!base && list.length === 1 && !/^0[xb]|[a-z]$/i.test(s)) || (!base && /^-?\d+$/.test(s.replaceAll(" ", "")))) return null;
  let value: number;
  try { value = evaluate(list); } catch { return null; }
  if (!Number.isFinite(value)) return null;
  const whole = Number.isSafeInteger(value);
  if (base && base !== 10 && !whole) return null;
  const main = base || 10, others = whole && (base || /0[xb]|<<|>>|[&|~]|[KMGT]i/i.test(s)) ? [10, 16, 2].filter(b => b !== main) : [];
  return { value, text: write(value, main), also: others.map(b => write(value, b)).join(" · ") };
}
