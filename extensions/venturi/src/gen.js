'use strict';
/**
 * Générateur Verilog de Venturi (logique pure, sans dépendance à VS Code).
 * Portée telle quelle depuis la fonction gen() de thesis_ide.html.
 */

const K = require('../media/kinds');
const { evaluateExpression, resolveParameters } = require('./expr');

const idOf = s => String(s).replace(/\W/g, '_');

/**
 * @param {{topName:string, rstLow:boolean, blocks:any[], links:any[]}} model
 * @returns {{top:string, topFile:string, files:Record<string,string>}}
 */
function generate(model) {
  const { topName, rstLow, blocks, links } = model;
  const id = idOf;
  const paramValues = resolveParameters(model.parameters || []);
  const evalWidth = v => typeof v === 'number' ? v : evaluateExpression(String(v ?? 1), paramValues);
  const widthExpr = p => typeof p.width === 'string' ? p.width : String(p.width);
  const isIO = b => b.kind == 'in' || b.kind == 'out';
  const pn = p => p.role == 'rst' ? id(p.name).replace(/_n$/, '') + (rstLow ? '_n' : '') : id(p.name);
  const find = r => {
    const k = r.indexOf('.'), bi = blocks.findIndex(x => x.inst == r.slice(0, k));
    const pj = bi < 0 ? -1 : blocks[bi].ports.findIndex(p => p.name == r.slice(k + 1));
    return pj < 0 ? null : { bi, pj, b: blocks[bi], p: blocks[bi].ports[pj] };
  };

  const T = id(topName) || 'top', files = {}, src = {}, rstName = rstLow ? 'rst_n' : 'rst';

  // Les instances d'un même module sont regroupées. Si elles n'ont pas toutes les mêmes largeurs de ports
  // (ou la même profondeur, pour un registre), le module est PARAMÉTRÉ : une seule définition, et chaque
  // instance fixe sa taille (`reg #(.WIDTH(16)) u_r1 (...)`). Changer la taille d'une instance ne crée donc
  // jamais un nouveau module : le même fichier .v reste valable pour toutes.
  // Un bloc « sub » (sous-schéma) n'a pas de squelette à générer ici : son module est produit quand CE schéma-là
  // est lui-même sauvegardé. On l'instancie quand même plus bas, avec les ports résolus par l'hôte.
  const groups = new Map();
  blocks.forEach(b => { if (!isIO(b) && b.kind != 'sub') { const m = id(b.mod); if (!groups.has(m)) groups.set(m, []); groups.get(m).push(b); } });
  // Réglages qui entrent dans le corps du module (valeur d'une constante, décalage, bits extraits)
  const extraOf = b => {
    const out = b.ports.find(p => p.dir == 'out'), w = out ? evalWidth(out.width) : 1;
    if (b.kind == 'const') return { VALUE: K.valueLiteral(b.value, w) || String(b.value ?? '0') };
    if (b.kind == 'register') return { RVAL: K.valueLiteral(b.rval ?? '0', w) || String(b.rval ?? '0') };
    if (b.kind == 'shift') return { AMOUNT: String(b.amount ?? 0) };
    if (b.kind == 'slice') return {};
    return {};
  };
  const params = {};
  groups.forEach((list, m) => {
    const b0 = list[0], names = new Set(b0.ports.map(pn)), P = { list: [], byPort: {}, depth: null, extra: [], x: {} };
    const uniq = base => { let s = base; while (names.has(s)) s += '_'; names.add(s); return s; };
    const byKey = new Map();
    b0.ports.forEach((p, j) => {
      const ws = list.map(x => (x.ports[j] || p).width);
      const hasExpr = ws.some(w => typeof w === 'string' && /[A-Za-z_$()+*/%-]/.test(w));
      if (!hasExpr && ws.every(w => w == ws[0])) return;
      const key = ws.map(String).join(',');
      if (!byKey.has(key)) byKey.set(key, { name: null, def: evalWidth(ws[0]), expr: String(ws[0]), first: p, ports: [] });
      byKey.get(key).ports.push(j);
    });
    const gs = [...byKey.values()];
    gs.forEach(g => { g.name = uniq(gs.length == 1 ? 'WIDTH' : `W_${pn(g.first)}`); P.list.push(g); g.ports.forEach(j => { P.byPort[j] = g.name; }); });
    if (b0.kind == 'register') {
      const ds = list.map(x => x.depth ?? 1);
      if (ds.some(x => typeof x === 'string') || !ds.every(x => x == ds[0])) P.depth = { name: uniq('DEPTH'), def: evalWidth(ds[0]) };
    }
    const ex0 = extraOf(b0);
    Object.keys(ex0).forEach(k => {
      const vs = list.map(x => extraOf(x)[k]);
      const symbolic = vs.some(v => /[A-Za-z_$]/.test(String(v)) && !/^\d+'[bodh]/i.test(String(v)));
      if (vs.every(v => v == vs[0]) && !symbolic) P.x[k] = vs[0];
      else { P.x[k] = uniq(k); const def = symbolic ? evaluateExpression(String(vs[0]), paramValues) : vs[0]; P.extra.push({ name: P.x[k], key: k, def }); }
    });
    params[m] = P;
  });

  groups.forEach((list, m) => {
    const b = list[0], P = params[m];
    const ins = b.ports.filter(p => p.dir == 'in' && !p.role), o = b.ports.find(p => p.dir == 'out');
    const c = b.ports.find(p => p.role == 'clk'), r = b.ports.find(p => p.role == 'rst'), n = pn;
    const wd = (p, j) => P.byPort[j] ? ` [${P.byPort[j]}-1:0]` : p.width > 1 ? ` [${p.width - 1}:0]` : '';
    const d = (p, j, rg) => `${p.dir == 'in' ? 'input' : 'output'}${rg ? ' reg' : ''}${wd(p, j)} ${pn(p)}`;
    let body = `    // TODO: logique de ${m}\n`, reg = false;
    if (b.kind == 'register' && c && r && ins[0] && o) {
      const N = Math.max(1, Math.floor(b.depth) || 1), en = b.ports.find(p => p.role == 'en');
      const rstTest = `${rstLow ? '!' : ''}${n(r)}`, clkEdge = b.rsync ? `posedge ${n(c)}` : `posedge ${n(c)} or ${rstLow ? 'negedge' : 'posedge'} ${n(r)}`, rv = P.x.RVAL;
      if (N > 1 || P.depth) {
        // Registre à décalage de N étages : un seul module, latence de N cycles.
        const taken = new Set([...b.ports.map(pn), ...P.list.map(g => g.name), ...(P.depth ? [P.depth.name] : [])]);
        const free = base => { let s = base; while (taken.has(s)) s += '_'; return s; };
        const st = free('pipe_stage'), ix = free('pipe_i'), oj = b.ports.indexOf(o);
        const last = P.depth ? `${P.depth.name} - 1` : String(N - 1), cnt = P.depth ? P.depth.name : String(N);
        const w = P.byPort[oj] ? `[${P.byPort[oj]}-1:0] ` : o.width > 1 ? `[${o.width - 1}:0] ` : '';
        const shift = `        ${en ? `else if (${n(en)}) begin` : 'else begin'}\n            ${st}[0] <= ${n(ins[0])};\n`
          + `            for (${ix} = 1; ${ix} < ${cnt}; ${ix} = ${ix} + 1) ${st}[${ix}] <= ${st}[${ix} - 1];\n        end\n\n`;
        body = `    reg ${w}${st} [0:${last}];\n    integer ${ix};\n\n`
          + `    always @(${clkEdge})\n`
          + `        if (${rstTest})\n            for (${ix} = 0; ${ix} < ${cnt}; ${ix} = ${ix} + 1) ${st}[${ix}] <= ${rv};\n`
          + shift
          + `    assign ${n(o)} = ${st}[${last}];\n`;
      } else {
        reg = true;
        const hold = en ? `else if (${n(en)}) ${n(o)} <= ${n(ins[0])};\n` : `else ${n(o)} <= ${n(ins[0])};\n`;
        body = `    always @(${clkEdge})\n        if (${rstTest}) ${n(o)} <= ${rv};\n        ${hold}`;
      }
    } else if (b.kind == 'adder' && ins[1] && o) {
      body = `    assign ${n(o)} = ${n(ins[0])} + ${n(ins[1])};\n`;
    } else if (b.kind == 'mult' && ins[1] && o) {
      body = `    assign ${n(o)} = ${b.signed ? `$signed(${n(ins[0])}) * $signed(${n(ins[1])})` : `${n(ins[0])} * ${n(ins[1])}`};\n`;
    } else if (b.kind == 'mux') {
      const sl = ins.find(p => p.side), dt = ins.filter(p => !p.side);
      if (sl && o && dt.length) body = `    assign ${n(o)} = ${dt.map((p, i) => i < dt.length - 1 ? `(${n(sl)} == ${i}) ? ${n(p)} : ` : n(p)).join('')};\n`;
    } else if (b.kind == 'const' && o) {
      body = `    assign ${n(o)} = ${P.x.VALUE};\n`;
    } else if (b.kind == 'logic' && ins.length && o) {
      const sym = { and: '&', or: '|', xor: '^', nand: '&', nor: '|', xnor: '^' }[b.op || 'and'];
      const e = ins.map(n).join(` ${sym || '&'} `);
      body = `    assign ${n(o)} = ${b.op == 'not' ? `~${n(ins[0])}` : ['nand', 'nor', 'xnor'].includes(b.op) ? `~(${e})` : e};\n`;
    } else if (b.kind == 'cmp' && ins[1] && o) {
      const sym = { eq: '==', ne: '!=', lt: '<', le: '<=', gt: '>', ge: '>=' }[b.op || 'eq'] || '==';
      body = `    assign ${n(o)} = (${b.signed ? `$signed(${n(ins[0])})` : n(ins[0])} ${sym} ${b.signed ? `$signed(${n(ins[1])})` : n(ins[1])});\n`;
    } else if (b.kind == 'counter' && c && r && o) {
      reg = true;
      const en = b.ports.find(p => p.role == 'en');
      body = `    always @(posedge ${n(c)} or ${rstLow ? 'negedge' : 'posedge'} ${n(r)})\n        if (${rstLow ? '!' : ''}${n(r)}) ${n(o)} <= 0;\n`
        + `        else${en ? ` if (${n(en)})` : ''} ${n(o)} <= ${n(o)} ${b.op == 'down' ? '-' : '+'} 1;\n`;
    } else if (b.kind == 'shift' && ins[0] && o) {
      const a = n(ins[0]), op = b.op || 'shl';
      body = `    assign ${n(o)} = ${op == 'shl' ? `${a} << ${P.x.AMOUNT}` : op == 'shr' && !b.signed ? `${a} >> ${P.x.AMOUNT}` : `$signed(${a}) >>> ${P.x.AMOUNT}`};\n`;
    } else if (b.kind == 'slice' && ins[0]) {
      const a = n(ins[0]), ranges = Array.isArray(b.slices) ? b.slices : [];
      body = ranges.map(r => {
        const p = b.ports.find(q => q.name == r.name);
        return p ? `    assign ${n(p)} = ${String(r.high) === String(r.low) ? `${a}[${r.low}]` : `${a}[${r.high}:${r.low}]`};\n` : '';
      }).join('');
    } else if (b.kind == 'extend' && ins[0] && o) {
      const iw = ins[0].width, ow = o.width, diff = Math.max(0, ow - iw), a = n(ins[0]);
      body = `    assign ${n(o)} = ${b.signed ? `{{${diff}{${a}[${iw - 1}]}}, ${a}}` : `{{${diff}{1'b0}}, ${a}}`};\n`;
    } else if (b.kind == 'replicate' && ins[0] && o) {
      body = `    assign ${n(o)} = {${Math.max(1, Math.floor(b.count) || 1)}{${n(ins[0])}}};\n`;
    } else if (b.kind == 'reverse' && ins[0] && o) {
      const a = n(ins[0]); body = `    assign ${n(o)} = {${Array.from({ length: ins[0].width }, (_, i) => `${a}[${i}]`).join(', ')}};\n`;
    } else if (b.kind == 'concat' && ins.length && o) {
      body = `    assign ${n(o)} = {${ins.map(n).join(', ')}};\n`;
    } else if (b.kind == 'ram' && c) {
      const we = b.ports.find(p => p.name == 'we'), ad = b.ports.find(p => p.name == 'addr'), di = b.ports.find(p => p.name == 'din');
      if (we && ad && di && o) {
        const wm = P.byPort[b.ports.indexOf(di)] ? `${P.byPort[b.ports.indexOf(di)]}-1` : String(di.width - 1);
        const aw = P.byPort[b.ports.indexOf(ad)] || String(ad.width);
        let mem = 'mem'; while (b.ports.some(p => pn(p) == mem) || P.list.some(g => g.name == mem)) mem += '_';
        reg = true;
        body = `    reg [${wm}:0] ${mem} [0:(1 << ${aw}) - 1];\n\n    always @(posedge ${n(c)}) begin\n        if (${n(we)}) ${mem}[${n(ad)}] <= ${n(di)};\n        ${n(o)} <= ${mem}[${n(ad)}];\n    end\n`;
      }
    }
    const decl = [...P.list.map(g => `parameter ${g.name} = ${g.def}`), ...(P.depth ? [`parameter ${P.depth.name} = ${P.depth.def}`] : []), ...P.extra.map(e => `parameter ${e.name} = ${e.def}`)];
    const ph = decl.length ? ` #(\n    ${decl.join(',\n    ')}\n)` : '';
    files[`${m}.v`] = `// Squelette généré par Venturi : les ports suivent le schéma, le corps est libre.\n`
      + (decl.length ? `// Paramètres : la taille est fixée par chaque instance (voir le module top).\n` : '')
      + `module ${m}${ph} (\n    ${b.ports.map((p, j) => d(p, j, reg && p == o)).join(',\n    ')}\n);\n\n${body}\nendmodule\n`;
  });

  const sig = (b, p) => b.kind == 'in' ? id(b.inst) : `${id(b.inst)}_${id(p.name)}`;
  links.forEach(l => { const f = find(l.from), t = find(l.to); if (f && t) src[l.to] = sig(f.b, f.p); });

  let wires = '', inst = '', assigns = '', iops = '';
  blocks.forEach(b => {
    if (isIO(b)) {
      const iw = evalWidth(b.ports[0].width), we = widthExpr(b.ports[0]);
      const w = iw > 1 ? ` [${we} - 1:0]` : '', s = src[`${b.inst}.p`];
      iops += `,\n    ${b.kind == 'in' ? 'input' : 'output'}${w} ${id(b.inst)}`;
      if (b.kind == 'out') assigns += s ? `    assign ${id(b.inst)} = ${s};\n` : `    // TODO: sortie ${id(b.inst)} non connectée\n`;
      return;
    }
    b.ports.forEach(p => {
      if (p.role == 'clk' || p.role == 'rst') return;
      if (p.role == 'en' && !src[`${b.inst}.${p.name}`]) return;      // non câblé : relié à 1'b1 directement, pas de fil flottant à déclarer
      const pw = evalWidth(p.width), we = widthExpr(p);
      const w = pw > 1 ? `[${we} - 1:0] ` : '';
      if (p.dir == 'out') wires += `    wire ${w}${sig(b, p)};\n`;
      else if (!src[`${b.inst}.${p.name}`]) wires += `    wire ${w}${sig(b, p)}; // TODO: entrée non connectée\n`;
    });
    const conn = b.ports.map(p => `        .${pn(p)}(${p.role == 'rst' ? rstName : p.role == 'clk' ? 'clk'
      : p.role == 'en' && !src[`${b.inst}.${p.name}`] ? "1'b1"                       // non câblé : toujours actif par défaut
      : (p.dir == 'in' && src[`${b.inst}.${p.name}`]) || sig(b, p)})`).join(',\n');
    const P = params[id(b.mod)] || { list: [], byPort: {}, depth: null, extra: [], x: {} };
    const ex = extraOf(b);
    const subParams = b.kind == 'sub' ? Object.entries(b.paramOverrides || {}).filter(([name, value]) => String(value).trim() !== '').map(([name, value]) => `.${id(name)}(${value})`) : [];
    const pa = [...P.list.map(g => `.${g.name}(${widthExpr(b.ports[g.ports[0]] || { width: g.def })})`), ...(P.depth ? [`.${P.depth.name}(${b.depth ?? 1})`] : []), ...P.extra.map(e => `.${e.name}(${ex[e.key]})`), ...subParams];
    inst += `    ${id(b.mod)}${pa.length ? ` #(${pa.join(', ')})` : ''} u_${id(b.inst)} (\n${conn}\n    );\n\n`;
  });

  const topParams = (model.parameters || []).map(p => p.calculated
    ? `localparam ${id(p.name)} = ${p.expression}`
    : `parameter ${id(p.name)} = ${p.value ?? 1}`);
  const topParamHeader = topParams.length ? ` #(\n    ${topParams.join(',\n    ')}\n)` : '';
  files[`${T}.v`] = `// Module top généré par Venturi depuis le schéma (.venturi.json).\n`
    + `// Régénéré à chaque sauvegarde du schéma : modifie le schéma plutôt que ce fichier.\n`
    + `module ${T}${topParamHeader} (\n    input clk,\n    input ${rstName}${iops}\n);\n${wires}\n${inst}${assigns}endmodule\n`;

  return { top: T, topFile: `${T}.v`, files };
}

/* ---------- Validation du schéma ---------- */

const KEYWORDS = new Set((
  'always and assign automatic begin buf case casex casez cell deassign default defparam disable edge else end endcase ' +
  'endfunction endgenerate endmodule endprimitive endspecify endtable endtask event for force forever fork function ' +
  'generate genvar if initial inout input integer join localparam module nand negedge nor not or output parameter ' +
  'posedge primitive real realtime reg release repeat signed specify supply0 supply1 table task time tri unsigned ' +
  'vectored wait wand weak0 weak1 while wire wor xnor xor logic bit byte int class package interface'
).split(' '));

/**
 * Vérifie la cohérence du schéma avant génération.
 * @param {{topName:string, rstLow:boolean, blocks:any[], links:any[]}} model
 * @returns {{level:'error'|'warning', msg:string, inst?:string}[]}
 */
function validate(model) {
  const { topName, rstLow, blocks, links } = model;
  const issues = [];
  const err = (msg, inst) => issues.push({ level: 'error', msg, inst });
  const warn = (msg, inst) => issues.push({ level: 'warning', msg, inst });
  const isIO = b => b.kind == 'in' || b.kind == 'out';
  const validId = s => /^[A-Za-z_]\w*$/.test(s) && !KEYWORDS.has(s);
  const T = idOf(topName) || 'top';
  const rstName = rstLow ? 'rst_n' : 'rst';

  if (!validId(T)) err(`Nom du module top « ${topName} » invalide ou réservé en Verilog.`);
  let paramValues = {};
  try { paramValues = resolveParameters(model.parameters || []); } catch (e) { err(`Paramètres du schéma : ${e.message}.`); }
  (model.parameters || []).forEach(p => { if (p && !validId(idOf(p.name))) err(`Nom de paramètre « ${p.name} » invalide ou réservé en Verilog.`); });
  const evalWidth = value => typeof value === 'number' ? value : evaluateExpression(String(value ?? 1), paramValues);
  blocks.forEach(b => b.ports.forEach(p => { try { const w = evalWidth(p.width); if (!Number.isInteger(w) || w < 1 || w > 65536) err(`Largeur invalide sur ${b.inst}.${p.name} : ${p.width} (valeur évaluée : ${w}).`, b.inst); } catch (e) { err(`Largeur invalide sur ${b.inst}.${p.name} : ${e.message}.`, b.inst); } }));

  // Instances : noms uniques et valides
  const byId = new Map();
  blocks.forEach(b => {
    const i = idOf(b.inst);
    if (!b.inst || !validId(i)) err(`Nom d'instance « ${b.inst} » invalide ou réservé en Verilog.`, b.inst);
    if (byId.has(i)) err(`Deux blocs ont le même nom d'instance « ${i} » (après nettoyage des caractères spéciaux).`, b.inst);
    byId.set(i, b);
    if (isIO(b) && (i == 'clk' || i == rstName)) err(`« ${i} » est réservé par le module top (horloge/reset).`, b.inst);
    if (isIO(b) && !b.ports.length) err(`Le port « ${b.inst} » n'a pas de définition.`, b.inst);
  });

  // Blocs prêts à l'emploi : réglages cohérents
  blocks.forEach(b => {
    const out = b.ports.find(p => p.dir == 'out');
    if (b.kind == 'const' && out) {
      if (K.valueLiteral(b.value, evalWidth(out.width)) === null) { try { evaluateExpression(String(b.value), paramValues); } catch { err(`Constante ${b.inst} : expression « ${b.value} » invalide.`, b.inst); } }
      else { const v = K.valueNumber(b.value), w = evalWidth(out.width); if (v >= (1n << BigInt(w)) || v < -(1n << BigInt(w - 1))) warn(`Constante ${b.inst} : la valeur « ${b.value} » ne tient pas sur ${w} bit${w > 1 ? 's' : ''}.`, b.inst); }
    }
    if (b.kind == 'register' && out && b.rval != null) {
      if (K.valueLiteral(b.rval, evalWidth(out.width)) === null) { try { evaluateExpression(String(b.rval), paramValues); } catch { err(`Registre ${b.inst} : expression de reset « ${b.rval} » invalide.`, b.inst); } }
      else { const v = K.valueNumber(b.rval), w = evalWidth(out.width); if (v >= (1n << BigInt(w)) || v < -(1n << BigInt(w - 1))) warn(`Registre ${b.inst} : la valeur de reset « ${b.rval} » ne tient pas sur ${w} bit${w > 1 ? 's' : ''}.`, b.inst); }
    }
    if (b.kind == 'slice') {
      const a = b.ports.find(p => p.dir == 'in'), aw = a ? evalWidth(a.width) : 0, ranges = Array.isArray(b.slices) ? b.slices : [];
      const names = new Set();
      const used = new Set();
      ranges.forEach(r => {
        const name = String(r.name || ''); let hi, lo; try { hi = evalWidth(r.high); lo = evalWidth(r.low); } catch (e) { err(`Extraction ${b.inst} : expression de plage invalide pour ${name} (${e.message}).`, b.inst); hi = NaN; lo = NaN; }
        if (!/^[A-Za-z_]\w*$/.test(name) || names.has(name)) err(`Extraction ${b.inst} : nom de sortie « ${name} » invalide ou dupliqué.`, b.inst);
        names.add(name);
        if (!Number.isInteger(hi) || !Number.isInteger(lo) || lo < 0 || hi < lo || (a && hi >= aw)) err(`Extraction ${b.inst} : plage ${name} [${r.high}:${r.low}] hors du bus ${a ? aw : '?'} bits.`, b.inst);
        else for (let bit = lo; bit <= hi; bit++) used.add(bit);
        if (!b.ports.some(p => p.name == name && p.dir == 'out')) err(`Extraction ${b.inst} : port de sortie « ${name} » manquant.`, b.inst);
      });
      if (a && used.size < aw) issues.push({ level: 'info', msg: `Extraction ${b.inst} : ${aw - used.size} bit(s) du bus ne sont utilisés par aucune sortie.`, inst: b.inst });
    }
    if (b.kind == 'extend') { const a=b.ports.find(p=>p.dir=='in'), y=b.ports.find(p=>p.dir=='out'); if(a&&y){ try { if(evalWidth(y.width)<evalWidth(a.width)) err(`Extension ${b.inst} : la sortie doit être au moins aussi large que l'entrée.`,b.inst); } catch {} } }
    if (b.kind == 'register' && b.depth != null) { try { if (evaluateExpression(String(b.depth), paramValues) < 1) err(`Profondeur ${b.inst} : elle doit être supérieure ou égale à 1.`, b.inst); } catch (e) { err(`Profondeur ${b.inst} : expression invalide (${e.message}).`, b.inst); } }
    if (b.kind == 'shift') {
      const a = b.ports.find(p => p.dir == 'in'); let k; try { k = evaluateExpression(String(b.amount ?? 0), paramValues); } catch { k = NaN; }
      if (!(k >= 0)) err(`Décaleur ${b.inst} : décalage « ${b.amount} » invalide.`, b.inst);
      else if (a && k >= evalWidth(a.width)) warn(`Décaleur ${b.inst} : décalage de ${k} sur ${a.width} bits, le résultat est toujours nul.`, b.inst);
    }
  });

  // Modules : un seul jeu de ports par nom de module
  // Structure d'un module = noms, sens, rôles et côtés des ports. Les largeurs (et la profondeur d'un registre)
  // ne comptent pas : elles deviennent des paramètres Verilog propres à chaque instance.
  // L'opération (et, ou, ==, <<…) change le corps du module : elle fait partie de la structure.
  const sigOf = b => b.ports.map(p => `${p.dir}:${p.role || ''}:${p.side ? 'S' : ''}:${idOf(p.name)}`).join('|') + (b.op ? `|op:${b.op}` : '') + (b.kind == 'register' && b.rsync ? '|sync' : '') + (b.signed ? '|signed' : '');
  // Sous-schémas : ports et module résolus par l'hôte (pas par l'utilisateur), message dédié plutôt que
  // « nom de module invalide » si ce n'est pas encore fait.
  const subSig = b => b.ports.map(p => `${p.dir}:${idOf(p.name)}`).join('|');
  blocks.filter(b => b.kind == 'sub').forEach(b => {
    Object.entries(b.paramOverrides || {}).forEach(([name, expression]) => { if (!/^[A-Za-z_]\w*$/.test(name)) err(`Sous-schéma ${b.inst} : nom de paramètre invalide « ${name} ».`, b.inst); else { try { evaluateExpression(String(expression), paramValues); } catch (e) { err(`Sous-schéma ${b.inst} : surcharge ${name} invalide (${e.message}).`, b.inst); } } });
    if (!b.file) { err(`Sous-schéma ${b.inst} : aucun fichier choisi.`, b.inst); return; }
    if (!b.mod || !b.ports.length) { err(`Sous-schéma ${b.inst} : « ${b.file} » n'est pas encore résolu — rouvre le panneau du bloc.`, b.inst); return; }
    const clash = blocks.find(o => o !== b && !isIO(o) && idOf(o.mod) === idOf(b.mod) && (o.kind != 'sub' || subSig(o) !== subSig(b)));
    if (clash) err(`Sous-schéma ${b.inst} : le module « ${b.mod} » est déjà utilisé par ${clash.inst} avec des ports différents — renomme le module top de « ${b.file} ».`, b.inst);
  });
  const mods = new Map();
  blocks.filter(b => !isIO(b) && b.kind != 'sub').forEach(b => {
    const m = idOf(b.mod);
    if (!b.mod || !validId(m)) { err(`Nom de module « ${b.mod} » invalide ou réservé (bloc ${b.inst}).`, b.inst); return; }
    if (m == T) err(`Le module « ${m} » porte le même nom que le module top.`, b.inst);
    if (!b.ports.length) err(`Le bloc ${b.inst} n'a aucun port.`, b.inst);
    const pnames = new Set();
    b.ports.forEach(p => {
      const n = idOf(p.name);
      if (!validId(n)) err(`Port « ${p.name} » invalide ou réservé (bloc ${b.inst}).`, b.inst);
      if (pnames.has(n)) err(`Port « ${n} » en double dans le bloc ${b.inst}.`, b.inst);
      pnames.add(n);
    });
    const prev = mods.get(m);
    if (!prev) mods.set(m, b);
    else if (sigOf(prev) != sigOf(b)) {
      const samePorts = prev.ports.map(p => `${p.dir}:${p.role || ''}:${p.side ? 'S' : ''}:${idOf(p.name)}`).join('|') == b.ports.map(p => `${p.dir}:${p.role || ''}:${p.side ? 'S' : ''}:${idOf(p.name)}`).join('|');
      err(samePorts && b.kind == 'register'
        ? `Les registres ${prev.inst} et ${b.inst} utilisent le module « ${m} » mais l'un a un reset synchrone et l'autre non : donne-leur des noms de module différents.`
        : `Les blocs ${prev.inst} et ${b.inst} utilisent le module « ${m} » avec des ports différents (noms ou sens : seules les tailles peuvent varier).`, b.inst);
    }
  });

  // Liens
  const find = r => {
    const k = r.indexOf('.'), b = blocks.find(x => x.inst == r.slice(0, k));
    const p = b && b.ports.find(q => q.name == r.slice(k + 1));
    return p ? { b, p } : null;
  };
  const driven = new Map();
  links.forEach(l => {
    const f = find(l.from), t = find(l.to);
    if (!f || !t) { warn(`Lien « ${l.from} → ${l.to} » ignoré : un des ports n'existe plus.`); return; }
    if (f.p.dir != 'out' || t.p.dir != 'in') err(`Lien « ${l.from} → ${l.to} » : il doit aller d'une sortie vers une entrée.`, t.b.inst);
    let fw = f.p.width, tw = t.p.width; try { fw = evalWidth(fw); tw = evalWidth(tw); } catch {}
    if (fw != tw) warn(`Largeurs différentes : ${l.from} (${f.p.width}) → ${l.to} (${t.p.width}).`, t.b.inst);
    if (driven.has(l.to)) err(`${l.to} est piloté par plusieurs sources.`, t.b.inst);
    driven.set(l.to, true);
  });

  // Entrées non pilotées (clk/rst sont reliés d'office au top ; un « en » non câblé est toujours actif par défaut,
  // donc pas d'avertissement — seules les entrées de données sans source sont signalées)
  blocks.forEach(b => b.ports.forEach(p => {
    if (p.dir != 'in' || p.role == 'clk' || p.role == 'rst' || p.role == 'en') return;
    if (!driven.has(`${b.inst}.${p.name}`)) warn(isIO(b) ? `La sortie « ${b.inst} » n'est pas connectée.` : `Entrée ${b.inst}.${p.name} non connectée.`, b.inst);
  }));
  return issues;
}

/** Squelette de testbench pour le module top du schéma. */
function testbench(model) {
  const { topName, rstLow, blocks } = model;
  const T = idOf(topName) || 'top', rst = rstLow ? 'rst_n' : 'rst';
  const parameters = model.parameters || [], pv = resolveParameters(parameters), evw = v => typeof v === 'number' ? v : evaluateExpression(String(v ?? 1), pv);
  const exprw = v => String(v ?? 1), w = b => evw(b.ports[0].width) > 1 ? `[${exprw(b.ports[0].width)} - 1:0] ` : '';
  const tbParams = parameters.map(p => p.calculated ? `localparam ${idOf(p.name)} = ${p.expression}` : `parameter ${idOf(p.name)} = ${p.value ?? 1}`);
  const tbHeader = tbParams.length ? ` #(\n    ${tbParams.join(',\n    ')}\n)` : '';
  const dutParams = parameters.filter(p => !p.calculated).map(p => `.${idOf(p.name)}(${idOf(p.name)})`);
  const dutParamHeader = dutParams.length ? ` #(\n        ${dutParams.join(',\n        ')}\n    )` : '';
  const ins = blocks.filter(b => b.kind == 'in'), outs = blocks.filter(b => b.kind == 'out');
  const decl = [
    '    reg clk = 0;',
    `    reg ${rst} = ${rstLow ? 0 : 1};`,
    ...ins.map(b => `    reg ${w(b)}${idOf(b.inst)} = 0;`),
    ...outs.map(b => `    wire ${w(b)}${idOf(b.inst)};`)
  ].join('\n');
  const conns = ['clk', rst, ...ins.map(b => idOf(b.inst)), ...outs.map(b => idOf(b.inst))]
    .map(n => `        .${n}(${n})`).join(',\n');
  return `\`timescale 1ns/1ps

module tb_${T}${tbHeader};
${decl}

    ${T}${dutParamHeader} dut (
${conns}
    );

    // Horloge 100 MHz
    always #5 clk = ~clk;

    initial begin
        $dumpfile("build/tb_${T}.vcd");
        $dumpvars(0, tb_${T});

        // Reset
        #25 ${rst} = ${rstLow ? 1 : 0};

        // TODO: stimuli
        #200;

        $display("Simulation terminée à %0t ns", $time);
        $finish;
    end
endmodule
`;
}

module.exports = { generate, testbench, validate, idOf };
