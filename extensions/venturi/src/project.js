'use strict';
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { generate, testbench, validate, idOf } = require('./gen');
const { out } = require('./log');
const { resolveParameters, evaluateExpression } = require('./expr');
const K = require('../media/kinds');

const VIEW_TYPE = 'venturi.editor';
const FORMAT_VERSION = 2;
const cfg = () => vscode.workspace.getConfiguration('thesis');
const exists = p => fs.promises.access(p).then(() => true, () => false);

/* ---------- Modèle ---------- */

function parseModel(text) {
  try {
    const j = JSON.parse(text);
    if (j && Array.isArray(j.blocks) && Array.isArray(j.links)) {
      const blocks = j.blocks.map(K.migrateBlock);
      return { version: FORMAT_VERSION, topName: j.topName ?? 'top', rstLow: j.rstLow !== false, blocks, links: j.links, bands: Array.isArray(j.bands) ? j.bands : [], parameters: Array.isArray(j.parameters) ? j.parameters : [] };
    }
  } catch { /* JSON invalide */ }
  return null;
}

const P = (name, dir, width, role = '', side = '') => ({ name, dir, width, role, side });
function defaultModel(name) {
  const reg = (inst, x) => ({
    inst, mod: 'regn', kind: 'register', x, y: 120, color: '', compact: true,
    ports: [P('clk', 'in', 1, 'clk'), P('rst', 'in', 1, 'rst'), P('d', 'in', 8), P('q', 'out', 8)]
  });
  const io = (inst, kind, x) => ({ inst, mod: '', kind, x, y: 168, color: '', ports: [P('p', kind === 'in' ? 'out' : 'in', 8)] });
  return {
    version: FORMAT_VERSION, topName: name, rstLow: true, parameters: [],
    blocks: [io('din', 'in', 20), reg('r1', 160), reg('r2', 440), io('dout', 'out', 620)],
    links: [{ from: 'din.p', to: 'r1.d' }, { from: 'r1.q', to: 'r2.d' }, { from: 'r2.q', to: 'dout.p' }]
  };
}

/* ---------- Résolution du projet ---------- */

let lastUri = null;
const setLastUri = u => { lastUri = u; };

function activeSchematicUri() {
  const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
  const inp = tab && tab.input;
  if (inp instanceof vscode.TabInputCustom && inp.viewType === VIEW_TYPE) return inp.uri;
  return null;
}

function rootOf(uri) {
  const wf = vscode.workspace.getWorkspaceFolder(uri);
  return wf ? wf.uri.fsPath : path.dirname(uri.fsPath);
}

/**
 * Trouve le schéma courant : argument > onglet actif > dernier utilisé > recherche dans l'espace de travail.
 * @returns {Promise<{uri:vscode.Uri, root:string, top:string|null, text:string}|null>}
 */
async function resolveProject(arg, silent = false) {
  let uri = (arg instanceof vscode.Uri && arg.fsPath.endsWith('.venturi.json')) ? arg : (activeSchematicUri() || lastUri);
  if (!uri) {
    const found = await vscode.workspace.findFiles('**/*.venturi.json', '**/node_modules/**', 20);
    if (found.length === 1) uri = found[0];
    else if (found.length > 1 && !silent) {
      const pick = await vscode.window.showQuickPick(
        found.map(u => ({ label: vscode.workspace.asRelativePath(u), u })), { placeHolder: 'Quel schéma ?' });
      uri = pick && pick.u;
    }
  }
  if (!uri) {
    if (!silent) vscode.window.showWarningMessage('Aucun schéma .venturi.json trouvé. Utilise « Venturi : Nouveau schéma ».');
    return null;
  }
  let text;
  try { text = (await vscode.workspace.openTextDocument(uri)).getText(); } catch { lastUri = null; return null; }
  const m = parseModel(text);
  lastUri = uri;
  return { uri, root: rootOf(uri), top: m ? (idOf(m.topName) || 'top') : null, text };
}

const dirs = root => {
  const c = cfg();
  return {
    rtl: path.join(root, c.get('rtlDir', 'rtl')),
    tb: path.join(root, c.get('tbDir', 'tb')),
    build: path.join(root, c.get('buildDir', 'build'))
  };
};

/**
 * Sous-dossier (relatif à rtl/) propre à ce schéma : mirroir de l'emplacement du `.venturi.json` sous la
 * racine. Un projet avec une hiérarchie de schémas (`schema/decode/decode.venturi.json`) retrouve donc la
 * même arborescence dans le Verilog généré (`rtl/decode/decode.v`) au lieu de tout empiler dans un seul
 * dossier plat. Un schéma directement à la racine (ou hors de l'espace de travail) garde `rtl/` tel quel.
 */
function rtlSubFor(p) {
  const sub = path.relative(p.root, path.dirname(p.uri.fsPath));
  return !sub || sub.startsWith('..') || path.isAbsolute(sub) ? '' : sub;
}

/** Cherche récursivement un fichier nommé `base` sous `dir` (utilisé pour ouvrir le module d'un sous-schéma
 *  dont on ne connaît pas le sous-dossier). Renvoie le premier trouvé, ou null. */
async function findUnder(dir, base) {
  let ents;
  try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return null; }
  for (const e of ents) {
    if (e.isDirectory()) { if (e.name !== 'node_modules' && !e.name.startsWith('.')) { const r = await findUnder(path.join(dir, e.name), base); if (r) return r; } }
    else if (e.name === base) return path.join(dir, e.name);
  }
  return null;
}

/* ---------- Écriture protégée des fichiers générés ----------
 * Voir protect.js : on n'écrase jamais un fichier modifié à la main sans confirmation modale,
 * et la version de l'utilisateur est toujours sauvegardée dans un .bak horodaté.
 */
const { MARK, sha, stamp, pristine, portSig, syncHeader, classify, fileState, isVenturiFile, backupPath } = require('./protect');

const declined = new Set();
let lastIssues = '';

/**
 * Journalise les problèmes du schéma et prévient l'utilisateur (une seule fois par jeu de problèmes).
 * @returns {boolean} false si au moins une erreur empêche la génération
 */
function reportIssues(p, issues) {
  const errors = issues.filter(i => i.level === 'error'), warnings = issues.filter(i => i.level === 'warning'), infos = issues.filter(i => i.level === 'info');
  const sig = issues.map(i => i.level + i.msg).join('\n');
  if (!issues.length) { lastIssues = ''; return true; }
  if (sig !== lastIssues) {
    lastIssues = sig;
    out.appendLine(`\n[schéma ${vscode.workspace.asRelativePath(p.uri)}]`);
    issues.forEach(i => out.appendLine(`  ${i.level === 'error' ? 'ERREUR' : i.level === 'warning' ? 'avertissement' : 'info'} : ${i.msg}`));
    const first = (errors[0] || warnings[0] || infos[0]).msg;
    const more = issues.length > 1 ? ` (+${issues.length - 1})` : '';
    const show = m => m.then(c => c && out.show(true));
    if (errors.length) show(vscode.window.showErrorMessage(`Venturi : génération bloquée. ${first}${more}`, 'Détails'));
    else if (warnings.length) show(vscode.window.showWarningMessage(`Venturi : ${first}${more}`, 'Détails'));
  }
  return !errors.length;
}

let asking = false;

/** Ouvre, pour chaque fichier, les différences entre ta version et la version générée (sans rien modifier). */
async function showDiffs(conflicts) {
  const dir = path.join(os.tmpdir(), 'thesis-diff');
  await fs.promises.mkdir(dir, { recursive: true });
  for (const c of conflicts) {
    const tmp = path.join(dir, c.name);
    await fs.promises.writeFile(tmp, c.content);
    await vscode.commands.executeCommand('vscode.diff', vscode.Uri.file(c.f), vscode.Uri.file(tmp), `${c.name} : ton fichier ↔ généré`);
  }
}

/**
 * Demande confirmation (fenêtre modale) avant d'écraser des fichiers modifiés à la main.
 * Écraser = copie horodatée .bak de ta version, puis écriture. Garder ou fermer = rien n'est touché.
 * @returns {Promise<{written:string[], kept:string[]}>} fichiers modifiés / fichiers laissés tels quels
 */
async function resolveConflicts(conflicts, rtl) {
  if (asking) return { written: [], kept: conflicts.map(c => c.name) };
  asking = true;
  try {
    const n = conflicts.length, dir = vscode.workspace.asRelativePath(rtl);
    const detail = conflicts.map(c => `• ${c.name} — ${c.modified ? 'modifié à la main' : 'sera mis à jour'}`).join('\n')
      + '\n\nÉcraser : ta version est d\'abord copiée dans un fichier .bak horodaté (rien n\'est perdu).'
      + '\nPorts seulement : met à jour l\'en-tête du module (paramètres et ports, donc les tailles) et garde TON code ; sauvegarde .bak aussi.'
      + '\nComparer : ouvre les différences, sans rien modifier.'
      + '\nGarder mon code : les fichiers restent tels quels (Venturi te le signale à chaque génération).';
    const OK = 'Écraser (avec sauvegarde)', HDR = 'Ports seulement (garder mon code)', CMP = 'Comparer', KEEP = 'Garder mon code';
    const choice = await vscode.window.showWarningMessage(
      `Venturi va modifier ${n} fichier${n > 1 ? 's' : ''} dans ${dir}/`, { modal: true, detail }, OK, HDR, CMP, KEEP);
    const names = conflicts.map(c => c.name);
    if (choice === CMP) {
      await showDiffs(conflicts);
      vscode.window.setStatusBarMessage('Venturi : différences ouvertes, rien n\'a été modifié', 6000);
      return { written: [], kept: names };
    }
    if (choice !== OK && choice !== HDR) { conflicts.forEach(c => declined.add(c.f + sha(c.content))); return { written: [], kept: names }; }
    const written = [], kept = [];
    for (const c of conflicts) {
      // « Ports seulement » ne s'applique pas au module top (c'est un câblage généré, pas de la logique à toi)
      const text = choice === HDR ? (c.isTop ? null : syncHeader(c.old, c.content)) : c.content;
      if (text === null) { kept.push(c.name); continue; }
      let bak = backupPath(c.f), i = 2;
      while (await exists(bak)) bak = backupPath(c.f).replace(/\.bak$/, `-${i++}.bak`);
      await fs.promises.copyFile(c.f, bak);
      await fs.promises.writeFile(c.f, text);
      written.push(c.name);
    }
    return { written, kept };
  } finally { asking = false; }
}

/**
 * Génère le Verilog depuis le texte JSON du schéma et l'écrit dans rtl/.
 * @returns {Promise<{dir:string, top:string, topFile:string, written:string[]}|null>}
 */
async function generateFor(p, { notify = false, auto = false, only = null } = {}) {
  const model = parseModel(p.text);
  if (!model) { vscode.window.showErrorMessage('Venturi : le schéma .venturi.json est invalide.'); return null; }
  if (!reportIssues(p, validate(model))) return null;
  let g;
  try { g = generate(model); } catch (e) {
    vscode.window.showErrorMessage('Venturi : génération impossible (' + e.message + ').'); return null;
  }
  const { rtl } = dirs(p.root), sub = rtlSubFor(p), outDir = sub ? path.join(rtl, sub) : rtl;
  await fs.promises.mkdir(outDir, { recursive: true });

  const always = cfg().get('confirmOverwrite', 'modified') === 'always';
  const written = [], conflicts = [], kept = [];
  for (const [name, body] of Object.entries(g.files)) {
    const rel = sub ? `${sub}/${name}` : name;                     // affiché/retourné relatif à rtl/, pour rester sans ambiguïté avec les sous-schémas
    if (only && !only.includes(rel)) continue;
    const f = path.join(outDir, name), content = stamp(body);
    let old = null;
    try { old = await fs.promises.readFile(f, 'utf8'); } catch { /* absent */ }
    const isTop = name === g.topFile, { action, modified } = classify(old, content, { isTop, always });
    if (action === 'write') { await fs.promises.writeFile(f, content); written.push(rel); }
    else if (action === 'keep') kept.push(rel);                 // ton code, mêmes ports : intact
    else if (action === 'confirm') {
      // « Générer » (notify) repose la question même si tu as déjà répondu « garder » : pas de silence trompeur
      // génération automatique (à chaque modification) : jamais de fenêtre, on signale seulement
      if (auto || (declined.has(f + sha(content)) && !notify)) kept.push(rel);
      else conflicts.push({ name: rel, f, content, modified, old, isTop });
    }
  }
  if (conflicts.length) { const r = await resolveConflicts(conflicts, outDir); written.push(...r.written); kept.push(...r.kept); }

  // Message exact : on ne dit « à jour » que si rien n'a été laissé de côté.
  if (kept.length || notify) {
    const parts = [];
    if (written.length) parts.push(`écrit : ${written.join(', ')}`);
    if (kept.length) parts.push(`conservé tel quel (non régénéré) : ${kept.join(', ')}`);
    if (!parts.length) parts.push('Verilog déjà à jour');
    vscode.window.setStatusBarMessage(`${kept.length ? '$(warning)' : '$(check)'} Venturi : ${parts.join(' — ')}`, kept.length ? 9000 : 4000);
  }
  return { dir: outDir, top: g.top, topFile: g.topFile, written, kept };
}

/* ---------- Ouverture / testbench ---------- */

async function openFile(file, beside = true) {
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
  await vscode.window.showTextDocument(doc, { viewColumn: beside ? vscode.ViewColumn.Beside : undefined, preview: true });
}

async function openVerilog(p, modName) {
  const base = `${idOf(modName)}.v`, { rtl } = dirs(p.root), sub = rtlSubFor(p);
  let file = path.join(rtl, sub, base);
  if (!(await exists(file))) {
    await generateFor(p);
    if (!(await exists(file))) {
      // Peut appartenir à un sous-schéma, dans un autre sous-dossier de rtl/ : on cherche avant d'abandonner.
      const found = await findUnder(rtl, base);
      if (!found) { vscode.window.showWarningMessage(`Venturi : ${base} introuvable.`); return; }
      file = found;
    }
  }
  await openFile(file);
}

async function createTestbench(p) {
  const model = parseModel(p.text);
  if (!model) { vscode.window.showErrorMessage('Venturi : schéma invalide.'); return; }
  const top = idOf(model.topName) || 'top';
  const { tb } = dirs(p.root), file = path.join(tb, `tb_${top}.v`);
  if (await exists(file)) {
    vscode.window.setStatusBarMessage(`Venturi : ${path.basename(file)} existe déjà, ouvert sans modification`, 5000);
  } else {
    await fs.promises.mkdir(tb, { recursive: true });
    await fs.promises.writeFile(file, testbench(model));
    vscode.window.setStatusBarMessage(`$(check) Venturi : ${path.basename(file)} créé dans ${path.basename(tb)}/`, 5000);
  }
  await openFile(file);
}

async function newSchematic(arg) {
  const wf = (arg instanceof vscode.Uri && vscode.workspace.getWorkspaceFolder(arg)) || (vscode.workspace.workspaceFolders || [])[0];
  if (!wf) { vscode.window.showErrorMessage('Ouvre d\'abord un dossier (code . depuis WSL).'); return; }
  const name = await vscode.window.showInputBox({
    prompt: 'Nom du module top (ou chemin/nom pour le ranger dans un sous-dossier, ex. decode/decode)',
    value: 'chain', validateInput: v => /^[\w./]+$/.test(v) && !v.includes('..') && !path.isAbsolute(v) ? null : 'Lettres, chiffres, _ et / (pas de ..)'
  });
  if (!name) return;
  const parts = name.split('/'), top = parts.pop();
  const dir = path.join(wf.uri.fsPath, 'schema', ...parts), file = path.join(dir, `${top}.venturi.json`);
  if (await exists(file)) { vscode.window.showWarningMessage('Ce schéma existe déjà.'); return openSchematic(file); }
  await fs.promises.mkdir(dir, { recursive: true });
  const text = JSON.stringify(defaultModel(top), null, 1);
  await fs.promises.writeFile(file, text);
  await generateFor({ uri: vscode.Uri.file(file), root: wf.uri.fsPath, text });
  await openSchematic(file);
}

const openSchematic = file => vscode.commands.executeCommand('vscode.openWith', vscode.Uri.file(file), VIEW_TYPE);

/* ---------- Sous-schémas (hiérarchie) ---------- */

/**
 * Résout un sous-schéma référencé par un bloc « sub » : lit le fichier (chemin relatif au schéma qui le référence),
 * et renvoie les ports de son module top (un par bloc entrée/sortie) ainsi que le nom de ce module.
 * N'a pas accès au webview : c'est pour ça que cette résolution se fait côté extension.
 */
async function resolveSub(uri, file, overrides = {}, parentParameters = []) {
  if (!file) return { error: 'Aucun fichier choisi.' };
  const abs = path.resolve(path.dirname(uri.fsPath), file);
  if (path.resolve(abs) === path.resolve(uri.fsPath)) return { error: 'Un schéma ne peut pas s\u2019inclure lui-même.' };
  if (!(await exists(abs))) return { error: `Fichier introuvable : ${file}` };
  let text;
  try { text = await fs.promises.readFile(abs, 'utf8'); } catch { return { error: `Lecture impossible : ${file}` }; }
  const m = parseModel(text);
  if (!m) return { error: `JSON invalide dans ${file}.` };
  const parentValues = resolveParameters(parentParameters || []);
  const childParams = (m.parameters || []).map(p => p && !p.calculated && Object.prototype.hasOwnProperty.call(overrides || {}, p.name)
    ? { ...p, value: String(evaluateExpression(String(overrides[p.name]), parentValues)) } : p);
  const childValues = resolveParameters(childParams);
  const ports = m.blocks
    .filter(b => (b.kind === 'in' || b.kind === 'out') && b.ports && b.ports[0])
    .map(b => ({ name: idOf(b.inst), dir: b.kind === 'in' ? 'in' : 'out', width: typeof b.ports[0].width === 'string' ? evaluateExpression(b.ports[0].width, childValues) : (b.ports[0].width || 1), role: '', side: '' }));
  return { ports, mod: idOf(m.topName) || 'top', parameters: (m.parameters || []).filter(p => p && !p.calculated).map(p => ({ name: p.name, value: p.value ?? '1' })) };
}

/**
 * Crée le sous-schéma référencé par un bloc « sub » quand le fichier n'existe pas encore (dossiers créés au
 * besoin, donc ça range aussi l'arborescence : `decode/decode.venturi.json` crée le dossier `decode/`).
 */
async function createSub(uri, file, overrides = {}, parentParameters = []) {
  if (!file) return { error: 'Aucun fichier choisi.' };
  const abs = path.resolve(path.dirname(uri.fsPath), file);
  if (path.resolve(abs) === path.resolve(uri.fsPath)) return { error: 'Un schéma ne peut pas s\u2019inclure lui-même.' };
  if (await exists(abs)) return resolveSub(uri, file, overrides, parentParameters);           // déjà là : juste le résoudre
  const name = idOf(path.basename(abs, '.venturi.json')) || 'top';
  await fs.promises.mkdir(path.dirname(abs), { recursive: true });
  const text = JSON.stringify(defaultModel(name), null, 1);
  await fs.promises.writeFile(abs, text);
  const root = rootOf(vscode.Uri.file(abs));
  await generateFor({ uri: vscode.Uri.file(abs), root, text });
  await openSchematic(abs);
  return resolveSub(uri, file, overrides, parentParameters);
}

/** Ouvre, dans un autre onglet, le schéma référencé par un bloc « sub ». */
async function openSub(uri, file) {
  if (!file) return;
  const abs = path.resolve(path.dirname(uri.fsPath), file);
  if (!(await exists(abs))) { vscode.window.showWarningMessage(`Venturi : schéma introuvable : ${file}`); return; }
  await openSchematic(abs);
}

/** Mode de génération : `generateOn` (save | change | manual), sinon l'ancien réglage `generateOnSave`. */
function genMode(c = cfg()) {
  const i = c.inspect ? c.inspect('generateOn') : null;
  const set = i && (i.workspaceFolderValue ?? i.workspaceValue ?? i.globalValue);
  return set || (c.get('generateOnSave', true) ? 'save' : 'manual');
}

/**
 * État de chaque fichier Verilog du schéma (panneau « État du Verilog ») + fichiers orphelins :
 * générés par Venturi autrefois (ex. reg16.v) mais qui ne sont plus dans le schéma.
 * @returns {Promise<{dir:string, rows:{name:string, state:string, isTop:boolean}[]}|null>}
 */
/**
 * Modules produits par les sous-schémas référencés (récursif) : ils appartiennent à la hiérarchie du schéma
 * courant, donc l'état du Verilog ne doit pas les signaler comme orphelins. `seen` évite les cycles.
 */
async function collectSubFiles(model, dir, root, seen) {
  const known = new Set();
  for (const b of model.blocks) {
    if (b.kind !== 'sub' || !b.file) continue;
    const abs = path.resolve(dir, b.file), key = path.resolve(abs);
    if (seen.has(key)) continue;
    seen.add(key);
    if (!(await exists(abs))) continue;
    let text; try { text = await fs.promises.readFile(abs, 'utf8'); } catch { continue; }
    const m = parseModel(text);
    if (!m) continue;
    let g; try { g = generate(m); } catch { continue; }
    const rel = path.relative(root, path.dirname(abs)), sub = rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : '';
    Object.keys(g.files).forEach(n => known.add(sub ? `${sub}/${n}` : n));
    (await collectSubFiles(m, path.dirname(abs), root, seen)).forEach(n => known.add(n));
  }
  return known;
}

/** Liste récursivement les .v/.sv sous `dir`, en noms relatifs à `dir` (avec `/` même sous Windows). */
async function walkRel(dir, base = dir, acc = []) {
  let ents;
  try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of ents) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules' && !e.name.startsWith('.')) await walkRel(f, base, acc); }
    else if (/\.s?v$/.test(e.name)) acc.push(path.relative(base, f).split(path.sep).join('/'));
  }
  return acc;
}

async function verilogStatus(p) {
  const model = parseModel(p.text);
  if (!model || validate(model).some(i => i.level === 'error')) return { dir: dirs(p.root).rtl, rows: [], error: 'Schéma invalide : corrige les erreurs pour voir l\'état du Verilog.' };
  const g = generate(model), { rtl } = dirs(p.root), sub = rtlSubFor(p), rows = [];
  const read = async f => { try { return await fs.promises.readFile(f, 'utf8'); } catch { return null; } };
  for (const [name, body] of Object.entries(g.files)) {
    const isTop = name === g.topFile, rel = sub ? `${sub}/${name}` : name;
    rows.push({ name: rel, isTop, state: fileState(await read(path.join(rtl, rel)), stamp(body), isTop) });
  }
  const known = await collectSubFiles(model, path.dirname(p.uri.fsPath), p.root, new Set([path.resolve(p.uri.fsPath)]));
  const present = await walkRel(rtl);
  for (const n of present.sort()) {
    if (g.files[sub ? n.slice(sub.length + 1) : n] && (sub ? n.startsWith(`${sub}/`) : !n.includes('/'))) continue;
    if (known.has(n)) { rows.push({ name: n, isTop: false, state: 'sub' }); continue; }
    if (isVenturiFile(await read(path.join(rtl, n)))) rows.push({ name: n, isTop: false, state: 'orphan' });
  }
  rows.sort((a, b) => (b.isTop - a.isTop) || a.name.localeCompare(b.name));
  return { dir: rtl, rows };
}

/** Ouvre le diff entre le fichier existant et la version générée. */
async function diffFile(p, name) {
  const model = parseModel(p.text); if (!model) return;
  const g = generate(model), { rtl } = dirs(p.root), sub = rtlSubFor(p), f = path.join(rtl, name);
  const bare = sub && name.startsWith(`${sub}/`) ? name.slice(sub.length + 1) : name;
  if (!g.files[bare] || !(await exists(f))) { await openFile(f); return; }
  await showDiffs([{ name, f, content: stamp(g.files[bare]) }]);
}

/** Archive un fichier orphelin : il est renommé en .bak horodaté (jamais supprimé), après confirmation. */
async function archiveFile(p, name) {
  const f = path.join(dirs(p.root).rtl, name);
  if (!(await exists(f))) return false;
  const OK = 'Archiver en .bak';
  const choice = await vscode.window.showWarningMessage(`Archiver ${name} ?`,
    { modal: true, detail: `${name} n'est plus dans le schéma. Il sera renommé en .bak horodaté (rien n'est supprimé).` }, OK);
  if (choice !== OK) return false;
  let bak = backupPath(f), i = 2;
  while (await exists(bak)) bak = backupPath(f).replace(/\.bak$/, `-${i++}.bak`);
  await fs.promises.rename(f, bak);
  return true;
}

module.exports = {
  genMode, verilogStatus, diffFile, archiveFile,
  VIEW_TYPE, cfg, exists, dirs, parseModel, resolveProject, rootOf, setLastUri,
  generateFor, openVerilog, openFile, createTestbench, newSchematic, openSchematic, resolveSub, openSub, createSub
};
