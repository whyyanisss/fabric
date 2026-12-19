'use strict';
const vscode = require('vscode');
const { align } = require('./align');

// Aligne la sélection, ou tout le fichier s'il n'y a pas de sélection.
async function run(editor) {
  const { document } = editor;
  const selections = editor.selections.filter((s) => !s.isEmpty);
  const wanted = selections.length
    ? (n) => selections.some((s) => n >= s.start.line && (n < s.end.line || (n === s.end.line && s.end.character > 0)))
    : undefined;
  const changes = align(document.getText(), wanted);
  if (!changes.length) {
    vscode.window.setStatusBarMessage('Aligne : rien à aligner', 3000);
    return;
  }
  // Une seule opération : un seul Ctrl+Z annule tout.
  await editor.edit((edit) => {
    for (const c of changes) edit.replace(document.lineAt(c.line).range, c.text);
  });
}

module.exports = { run };
