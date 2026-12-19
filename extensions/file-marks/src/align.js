'use strict';
// Aligne en colonnes les déclarations C++ d'une ligne : qualificatifs, type, nom, paramètres.
// Seuls des espaces changent.

const QUALIFIERS = /^(?:(?:static|inline|virtual|explicit|constexpr|extern|mutable|const)\b\s*)+/;
const NOT_A_DECLARATION = /^(?:class|struct|union|enum|namespace|using|typedef|template|return|delete|throw|goto|case|default|public|private|protected|friend)\b/;

/** Remplace commentaires, chaînes et directives par des caractères neutres, en gardant les positions. */
function mask(text) {
  const blank = (s) => s.replace(/[^\r\n]/g, ' ');
  return text
    .replace(/\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|R"([^(\s]*)\([\s\S]*?\)\1"|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'/g,
      (m) => (m[0] === '/' ? blank(m) : m.replace(/[^\r\n]/g, '_')))
    .replace(/^[ \t]*#(?:.*\\\r?\n)*.*/gm, blank);
}

const indentOf = (line) => line.length - line.trimStart().length;

/** Découpe une ligne de déclaration, ou renvoie null si elle ne doit pas être touchée. */
function parse(line, code, scope, nextCode = '') {
  const end = code.trimEnd();
  // Une définition `inline` dont le corps (ou la liste d'initialisation) commence à la ligne suivante.
  const split = /\binline\b/.test(end) && /\)[\w\s&]*$/.test(end) && /^\s*[{:]/.test(nextCode);
  if (!split && !/[;}]$/.test(end)) return null;
  const start = indentOf(code);
  const body = end.slice(start);
  if (NOT_A_DECLARATION.test(body)) return null;
  const count = (c) => body.split(c).length - 1;
  if (count('{') !== count('}') || count('(') !== count(')')) return null;

  // Fin de « type nom » : première « ( », « = », « [ » ou « ; » hors des <...>.
  let angle = 0;
  let cut = -1;
  let from = 0;
  const op = /\boperator\s*(?:\(\s*\)|\[\s*\]|[^\s(\w]+|[\w:<>*& ]+?(?=\s*\())/.exec(body);
  for (let i = 0; i < body.length; i++) {
    if (op && i === op.index) from = i = op.index + op[0].length;
    const c = body[i];
    if (c === '<') angle++;
    else if (c === '>') angle--;
    else if (angle === 0 && '(=[;'.includes(c)) { cut = i; break; }
    else if (angle === 0 && (c === ',' || c === '{' || (c === ':' && body[i + 1] !== ':' && body[i - 1] !== ':'))) return null;
  }
  if (cut < 0) return null;
  const isFunction = body[cut] === '(';

  const head = body.slice(0, cut).trimEnd();
  const quals = (QUALIFIERS.exec(head) || [''])[0];
  const rest = head.slice(quals.length);
  const found = from
    ? /(?:[A-Za-z_]\w*::)*operator.*$/.exec(rest)
    : /(?:[A-Za-z_]\w*(?:<[^<>]*>)?::)*(?:~\s*)?[A-Za-z_]\w*$/.exec(rest);
  if (!found) return null;
  const name = found[0];
  const type = rest.slice(0, found.index).trimEnd();
  if (type.endsWith('::') || type.endsWith('~')) return null;

  if (!type) {
    // Sans type de retour : seulement un constructeur, un destructeur ou une conversion.
    const parts = name.split('::');
    const last = parts[parts.length - 1].replace(/^~\s*/, '');
    const isCtor = parts.length > 1 ? parts[parts.length - 2].replace(/<.*/, '') === last : scope.name === last;
    if (!isFunction || !(isCtor || name.includes('operator'))) return null;
  }

  const at = (a, b) => line.slice(start + a, start + b);
  return {
    isFunction,
    quals: at(0, quals.length).trimEnd(),
    // « * » et « & » sont collés au type : « int* p ».
    type: at(quals.length, quals.length + type.length).replace(/(?<=[\w>*&)\]])\s+(?=[*&])/g, ''),
    name: at(quals.length + found.index, head.length),
    tail: line.slice(start + cut),
    // Distance actuelle entre le début du nom (sans « ~ ») et la « ( ».
    offset: cut - quals.length - found.index - (name.startsWith('~') ? 1 : 0),
  };
}

/** Repère les déclarations alignables, groupées par portée et par sorte (fonctions / variables). */
function collect(lines, codes) {
  const groups = new Map();
  const stack = [{ kind: 'global', indent: 0, name: '', id: 0 }];
  let statement = '';
  let statementIndent = 0;
  let nextId = 1;

  lines.forEach((line, number) => {
    const code = codes[number];
    const scope = stack[stack.length - 1];

    if (scope.kind !== 'body' && !statement.trim()) {
      const next = codes.slice(number + 1, number + 6).find((l) => l.trim());
      const decl = parse(line, code, scope, next);
      if (decl) {
        // Les fonctions s'alignent sur toute la classe, les attributs section par section.
        const key = decl.isFunction ? `${scope.id}` : `${scope.id}:${scope.section || 0}`;
        if (!groups.has(key)) groups.set(key, { scope, isFunction: decl.isFunction, items: [] });
        groups.get(key).items.push({ number, ...decl });
      }
    }

    for (const c of code) {
      if (c === '{') {
        const cls = /\b(?:class|struct|union)\s+([A-Za-z_]\w*)[^()=]*$/.exec(statement);
        const ns = /\bnamespace\b|^\s*extern\s+_+\s*$/.test(statement);
        const kind = scope.kind === 'body' ? 'body' : cls && !/\benum\b/.test(statement) ? 'class' : ns ? 'namespace' : 'body';
        stack.push({ kind, indent: statementIndent, name: cls ? cls[1] : '', id: nextId++ });
        statement = '';
      } else if (c === '}') {
        if (stack.length > 1) stack.pop();
        statement = '';
      } else if (c === ';') {
        statement = '';
      } else {
        if (!statement.trim() && c.trim()) statementIndent = indentOf(line);
        statement += c;
        if (c === ':' && /^\s*(?:public|private|protected)\s*:$/.test(statement)) {
          scope.label ??= indentOf(line);
          scope.section = (scope.section || 0) + 1;
          statement = '';
        }
      }
    }
    statement += ' ';
  });
  return [...groups.values()];
}

/**
 * @param {string} text  contenu du fichier
 * @param {(line: number) => boolean} [wanted]  lignes à aligner (toutes par défaut)
 * @returns {{line: number, text: string}[]}  les lignes qui changent
 */
function align(text, wanted = () => true) {
  const lines = text.split(/\r?\n/);
  const codes = mask(text).split(/\r?\n/);
  const changes = [];

  for (const { scope, isFunction, items } of collect(lines, codes)) {
    const chosen = items.filter((i) => wanted(i.number));
    // Une variable seule n'a rien avec quoi s'aligner.
    if (!chosen.length || (!isFunction && chosen.length < 2)) continue;
    const width = (field) => Math.max(...chosen.map((i) => i[field].replace(/^~\s*/, '').length));
    const gap = isFunction ? 1 : 2;
    const column = (value, size) => (size ? value.padEnd(size + gap) : '');
    const quals = width('quals');
    const type = width('type');
    const name = width('name');
    const indent = ' '.repeat(scope.label !== undefined ? scope.label + 2 : scope.indent + { global: 0, namespace: 2, class: 4 }[scope.kind]);
    // Un écart avant les parenthèses déjà régulier est conservé ; sinon, un espace.
    const regular = new Set(chosen.map((i) => i.offset)).size === 1 && chosen[0].offset > name;
    const toParen = regular ? chosen[0].offset : name + 1;

    for (const item of chosen) {
      let prefix = indent + column(item.quals, quals) + column(item.type, type);
      let label = item.name;
      // Le « ~ » dépasse d'un caractère à gauche, pour que les noms restent alignés.
      if (label.startsWith('~') && prefix.endsWith(' ')) {
        prefix = prefix.slice(0, -1);
        label = '~' + label.slice(1).trimStart();
      }
      const shift = item.name.startsWith('~') ? 1 : 0;
      const result = isFunction
        ? prefix + label.padEnd(toParen + shift) + item.tail
        : prefix + label + (item.tail.startsWith('=') ? ' ' : '') + item.tail;
      const before = lines[item.number];
      // Garde-fou : on ne modifie jamais autre chose que des espaces.
      if (result !== before && result.replace(/\s/g, '') === before.replace(/\s/g, '')) {
        changes.push({ line: item.number, text: result });
      }
    }
  }
  return changes.sort((a, b) => a.line - b.line);
}

module.exports = { align, mask };
