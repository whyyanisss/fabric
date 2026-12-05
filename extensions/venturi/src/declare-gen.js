'use strict';
/**
 * Déclarations Verilog à partir du tableau. Pur (ni VS Code ni DOM) : chargé par l'extension, par la page et par les tests.
 *
 *   ligne = { dir: ''|'input'|'output'|'inout', kind: ''|'wire'|'reg'|'logic', signed, width, names }
 *   width : '' ou '1' (un bit), '8' → [7:0], 'WIDTH' → [WIDTH-1:0], '15:8' tel quel
 *   names : un ou plusieurs noms séparés par des virgules ou des espaces
 */
(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else self.VenturiDeclare = factory();
})(function () {
  const RESERVED = new Set(('module endmodule input output inout wire reg logic signed assign always begin end if else case ' +
    'for parameter localparam integer initial posedge negedge function task generate genvar default').split(' '));

  function range(width) {
    const w = String(width ?? '').trim().replace(/^\[|\]$/g, '').trim();
    if (!w || w === '1') return '';
    if (w.includes(':')) return `[${w}]`;
    if (/^\d+$/.test(w)) return Number(w) > 1 ? `[${Number(w) - 1}:0]` : '';
    return /^[\w$`]+$/.test(w) ? `[${w}-1:0]` : `[(${w})-1:0]`;
  }

  const splitNames = names => String(names ?? '').split(/[\s,;]+/).filter(Boolean);

  /** Problèmes d'une ligne, en clair ; vide si elle est correcte ou entièrement sans nom. */
  function check(row) {
    const out = [];
    for (const n of splitNames(row.names)) {
      if (!/^[A-Za-z_][\w$]*$/.test(n) || RESERVED.has(n)) out.push(`nom invalide : ${n}`);
    }
    if (/^0+$/.test(String(row.width ?? '').trim())) out.push('largeur nulle');
    if (row.dir === 'input' && row.kind === 'reg') out.push('un input ne peut pas être reg');
    if (row.dir === 'inout' && row.kind === 'reg') out.push('un inout ne peut pas être reg');
    return out;
  }

  /** Ligne sans direction ni type : `wire` par défaut. */
  const head = row => [row.dir, row.kind || (row.dir ? '' : 'wire'), row.signed ? 'signed' : ''].filter(Boolean).join(' ');

  /**
   * @param {'decl'|'ports'} mode `decl` : une instruction par ligne (`;`) ; `ports` : liste d'en-tête de module (`,`).
   * @returns {string} les lignes, colonnes alignées, sans indentation.
   */
  function generate(rows, mode = 'decl') {
    const used = rows.filter(r => splitNames(r.names).length);
    const parts = used.map(r => ({ head: head(r), range: range(r.width), names: splitNames(r.names) }));
    const pad = key => Math.max(0, ...parts.map(p => p[key].length));
    const h = pad('head'), g = pad('range');
    const line = (p, names) => `${p.head.padEnd(h)} ${g ? p.range.padEnd(g) + ' ' : ''}${names}`;
    if (mode === 'ports') {
      const all = parts.flatMap(p => p.names.map(n => line(p, n)));
      return all.map((l, i) => (i < all.length - 1 ? `${l},` : l)).join('\n');
    }
    return parts.map(p => `${line(p, p.names.join(', '))};`).join('\n');
  }

  /** Le curseur est-il dans la liste de ports d'un en-tête `module … ( … )` ? `before` : texte avant le curseur. */
  function inPortList(before) {
    const code = before.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const at = code.lastIndexOf('module ');
    if (at < 0) return false;
    const tail = code.slice(at);
    if (tail.includes(';') || /\bendmodule\b/.test(tail)) return false;
    let depth = 0;
    for (const c of tail) depth += c === '(' ? 1 : c === ')' ? -1 : 0;
    return depth > 0;
  }

  return { range, splitNames, check, generate, inPortList };
});
