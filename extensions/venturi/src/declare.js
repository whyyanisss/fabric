'use strict';
/** Panneau « Déclarer des signaux » : un tableau à côté du code, inséré d'un coup au curseur. */
const vscode = require('vscode');
const path = require('path');
const crypto = require('crypto');
const D = require('./declare-gen');

let current = null;

function open(context) {
  const editor = vscode.window.activeTextEditor;
  if (!editor) { vscode.window.showWarningMessage('Venturi : place d’abord le curseur dans un fichier Verilog.'); return; }
  current?.dispose();

  const doc = editor.document;
  const at = editor.selection.active;
  const mode = D.inPortList(doc.getText(new vscode.Range(new vscode.Position(0, 0), at))) ? 'ports' : 'decl';
  const media = vscode.Uri.joinPath(context.extensionUri, 'media');
  const src = vscode.Uri.joinPath(context.extensionUri, 'src');
  const panel = vscode.window.createWebviewPanel('venturi.declare', 'Déclarer des signaux',
    { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false }, { enableScripts: true, localResourceRoots: [media, src] });
  current = panel;
  panel.onDidDispose(() => { if (current === panel) current = null; });

  const nonce = crypto.randomBytes(16).toString('hex');
  const uri = (dir, f) => panel.webview.asWebviewUri(vscode.Uri.joinPath(dir, f));
  panel.webview.html = `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${panel.webview.cspSource}; script-src 'nonce-${nonce}';">
<link rel="stylesheet" href="${uri(media, 'declare.css')}">
</head><body data-mode="${mode}" data-file="${path.basename(doc.fileName).replace(/[&<>"]/g, '')}" data-line="${at.line + 1}">
<header id="where"></header>
<table><thead><tr><th>Direction</th><th>Type</th><th>Signé</th><th>Largeur</th><th>Noms</th><th></th></tr></thead><tbody id="rows"></tbody></table>
<button id="add">+ ligne</button>
<fieldset id="mode"><label><input type="radio" name="mode" value="decl"> déclarations (;)</label><label><input type="radio" name="mode" value="ports"> ports de module (,)</label></fieldset>
<p id="errors" role="alert"></p>
<pre id="preview"></pre>
<button id="insert">Insérer (Ctrl+Entrée)</button>
<p class="hint">Entrée : ligne suivante · plusieurs noms : « a b c » · largeur : 8, WIDTH ou 15:8 · Échap : fermer</p>
<script nonce="${nonce}" src="${uri(src, 'declare-gen.js')}"></script>
<script nonce="${nonce}" src="${uri(media, 'declare.js')}"></script>
</body></html>`;

  panel.webview.onDidReceiveMessage(async msg => {
    if (msg.type === 'close') { panel.dispose(); return; }
    if (msg.type !== 'insert') return;
    const text = D.generate(msg.rows, msg.mode);
    if (!text) return;
    const target = await vscode.window.showTextDocument(doc, editor.viewColumn);
    const line = doc.lineAt(Math.min(at.line, doc.lineCount - 1));
    const before = line.text.slice(0, at.character);
    const blank = !before.trim();
    // Ligne vide sans retrait : on indente d'un niveau, comme à l'intérieur d'un module.
    const unit = target.options.insertSpaces ? ' '.repeat(Number(target.options.tabSize) || 2) : '\t';
    const indent = line.text.match(/^\s*/)[0] || unit;
    const body = text.split('\n').join(`\n${indent}`);
    await target.edit(e => {
      if (blank) e.replace(new vscode.Range(at.line, 0, at.line, at.character), indent + body);
      else e.insert(at, `\n${indent}${body}`);
    });
    panel.dispose();
  });
}

module.exports = { open };
