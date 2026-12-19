'use strict';
// Lit les classes d'un en-tête : attributs et méthodes, avec type et accès (+ # -).
const { mask } = require('./align');

const SIGNS = { public: '+', protected: '#', private: '-' };
const SKIP = /^(?:friend|using|typedef|enum|class|struct|union|static_assert)\b/;
const OPERATOR = /\boperator\s*(?:\(\s*\)|\[\s*\]|[^\s(\w]+|[\w:<>*& ]+?(?=\s*\())/;

const flat = (s) => s.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, '').replace(/\s+/g, ' ').trim();

/** Première « ( » (méthode) ou fin du nom d'un attribut, hors des <...>. */
function cutOf(body) {
  const op = OPERATOR.exec(body);
  let angle = 0;
  for (let i = 0; i < body.length; i++) {
    if (op && i === op.index) i += op[0].length;
    const c = body[i];
    if (c === '<') angle++;
    else if (c === '>') angle--;
    else if (angle === 0 && ('(=[{'.includes(c) || (c === ':' && body[i + 1] !== ':' && body[i - 1] !== ':'))) return i;
  }
  return body.length;
}

/** Les noms d'attributs d'une déclaration comme `int x_, y_;`. */
function declarators(body) {
  const parts = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i <= body.length; i++) {
    if (i === body.length || (body[i] === ',' && depth === 0)) {
      parts.push({ from, text: body.slice(from, i) });
      from = i + 1;
    } else if ('<([{'.includes(body[i])) depth++;
    else if ('>)]}'.includes(body[i])) depth--;
  }
  return parts;
}

function members(text) {
  const code = mask(text);
  const lineAt = (index) => text.slice(0, index).split('\n').length - 1;
  const classes = [];
  const stack = [{}];
  let start = 0;

  // La déclaration code[start, end[ appartient à la classe `owner`.
  function declare(owner, end) {
    const lead = /^(?:\s|template\s*<[^;{()]*>)*/.exec(code.slice(start, end))[0].length;
    const begin = start + lead;
    const body = code.slice(begin, end).trimEnd();
    // « , » : suite d'une liste d'initialisation à accolades.
    if (!body || body.startsWith(',') || SKIP.test(body)) return;
    const sign = SIGNS[owner.access];
    const cut = cutOf(body);

    if (body[cut] === '(') {
      const head = body.slice(0, cut).trimEnd();
      const found = /(?:\boperator.*|~?\s*\b[A-Za-z_]\w*)$/.exec(head);
      if (!found) return;
      let depth = 0;
      let close = cut;
      while (close < body.length) {
        if (body[close] === '(') depth++;
        else if (body[close] === ')' && --depth === 0) break;
        close++;
      }
      const isConst = /^\s*const\b/.test(body.slice(close + 1));
      owner.entry.methods.push({
        name: `${flat(found[0])}(${flat(text.slice(begin + cut + 1, begin + close))})${isConst ? ' const' : ''}`,
        sign,
        type: flat(head.slice(0, found.index)),
        line: lineAt(begin + found.index),
      });
      return;
    }

    let type;
    for (const part of declarators(body)) {
      const head = part.text.slice(0, cutOf(part.text)).trimEnd();
      const found = /\b[A-Za-z_]\w*$/.exec(head);
      if (!found) continue;
      type ??= flat(head.slice(0, found.index));
      if (!type) return;
      owner.entry.attributes.push({ name: found[0], sign, type, line: lineAt(begin + part.from + found.index) });
    }
  }

  for (let i = 0; i < code.length; i++) {
    const scope = stack[stack.length - 1];
    const c = code[i];
    if (c === '{') {
      const statement = code.slice(start, i);
      const cls = /\b(class|struct|union)\s+([A-Za-z_]\w*)[^()=]*$/.exec(statement);
      if (cls && !/\benum\b/.test(statement)) {
        const entry = { name: cls[2], line: lineAt(start + cls.index), attributes: [], methods: [] };
        classes.push(entry);
        stack.push({ entry, access: cls[1] === 'class' ? 'private' : 'public' });
        start = i + 1;
      } else if (/\bnamespace\b|^\s*extern\s+_+\s*$/.test(statement)) {
        stack.push({});
        start = i + 1;
      } else {
        // Corps de fonction, enum ou initialiseur : on saute jusqu'à l'accolade fermante.
        let depth = 1;
        let end = i + 1;
        for (; end < code.length && depth; end++) {
          if (code[end] === '{') depth++;
          else if (code[end] === '}') depth--;
        }
        if (/\)/.test(statement) || !statement.trim()) {
          if (scope.entry) declare(scope, i);
          start = end;
        }
        i = end - 1;
      }
    } else if (c === '}') {
      if (stack.length > 1) stack.pop();
      start = i + 1;
    } else if (c === ';') {
      if (scope.entry) declare(scope, i);
      start = i + 1;
    } else if (c === ':' && code[i + 1] !== ':' && code[i - 1] !== ':') {
      const label = /^\s*(public|protected|private)\s*$/.exec(code.slice(start, i));
      if (label && scope.entry) {
        scope.access = label[1];
        start = i + 1;
      }
    }
  }
  return classes;
}

module.exports = { members };
