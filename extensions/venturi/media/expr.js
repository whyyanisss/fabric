'use strict';

/** Evaluateur d'expressions entières Verilog limité et sans eval(). */
function tokenize(source) {
  const s = String(source ?? '').replace(/\s+/g, '');
  const out = []; let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    const m = rest.match(/^\$clog2|^[A-Za-z_][A-Za-z0-9_]*|^\d+|^[()+*/%-]/);
    if (!m) throw new Error(`Caractère inattendu « ${s[i]} »`);
    out.push(m[0]); i += m[0].length;
  }
  return out;
}
function evaluateExpression(source, values = {}) {
  const t = tokenize(source); let i = 0;
  const peek = () => t[i];
  const take = x => { if (peek() !== x) throw new Error(`« ${x} » attendu`); i++; };
  const primary = () => {
    const x = peek();
    if (x === '+') { i++; return primary(); }
    if (x === '-') { i++; return -primary(); }
    if (x === '(') { i++; const v = add(); take(')'); return v; }
    if (x === '$clog2') { i++; take('('); const n = add(); take(')'); if (!Number.isSafeInteger(n) || n < 1) return 0; return Math.ceil(Math.log2(n)); }
    if (/^\d+$/.test(x || '')) { i++; return Number(x); }
    if (/^[A-Za-z_]\w*$/.test(x || '')) { i++; if (!(x in values)) throw new Error(`Paramètre « ${x} » inconnu`); return Number(values[x]); }
    throw new Error('Expression incomplète');
  };
  const mul = () => { let v = primary(); while (['*','/','%'].includes(peek())) { const op=t[i++], r=primary(); if ((op==='/'||op==='%') && r===0) throw new Error('Division par zéro'); v=op==='*'?v*r:op==='/'?Math.trunc(v/r):v%r; } return v; };
  const add = () => { let v=mul(); while (peek()==='+'||peek()==='-') { const op=t[i++], r=mul(); v=op==='+'?v+r:v-r; } return v; };
  if (!t.length) throw new Error('Expression vide');
  const value=add(); if (i!==t.length) throw new Error(`Token inattendu « ${peek()} »`);
  if (!Number.isSafeInteger(value)) throw new Error('Résultat entier hors limites');
  return value;
}
function resolveParameters(parameters = []) {
  const values = {}, pending = parameters.filter(p => p && p.name && !p.calculated);
  const calculated = parameters.filter(p => p && p.name && p.calculated);
  for (const p of pending) {
    if (!/^[A-Za-z_]\w*$/.test(p.name) || p.name.startsWith('$')) throw new Error(`Nom de paramètre invalide : ${p.name}`);
    if (p.name in values) throw new Error(`Paramètre dupliqué : ${p.name}`);
    values[p.name] = evaluateExpression(String(p.value ?? '1'), values);
  }
  for (const p of calculated) {
    if (!/^[A-Za-z_]\w*$/.test(p.name) || p.name in values) throw new Error(`Nom de localparam invalide ou dupliqué : ${p.name}`);
    values[p.name] = evaluateExpression(String(p.expression ?? '1'), values);
  }
  return values;
}
const api = { tokenize, evaluateExpression, resolveParameters };
if (typeof module === 'object' && module.exports) module.exports = api;
if (typeof self !== 'undefined') self.ThesisExpr = api;
