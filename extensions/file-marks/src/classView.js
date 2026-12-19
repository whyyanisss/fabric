// Vue « Classe » : les membres déclarés dans l'en-tête du fichier ouvert (Cell.cpp → Cell.h).
const vscode = require('vscode');
const { members } = require('./members');

const HEADER = /\.(h|hh|hpp|hxx)$/i;

async function headerOf(uri) {
  if (HEADER.test(uri.path)) return uri;
  for (const ext of ['.h', '.hpp', '.hh', '.hxx']) {
    const candidate = uri.with({ path: uri.path.replace(/\.[^./]*$/, ext) });
    try {
      await vscode.workspace.fs.stat(candidate);
      return candidate;
    } catch {
      // extension suivante
    }
  }
  return uri;
}

const isCode = (editor) => editor && ['cpp', 'c'].includes(editor.document.languageId);

function registerClassView(context) {
  const changed = new vscode.EventEmitter();
  let source = isCode(vscode.window.activeTextEditor) ? vscode.window.activeTextEditor.document.uri : undefined;
  let view;

  const node = (label, icon, children) => {
    const item = new vscode.TreeItem(label, children
      ? vscode.TreeItemCollapsibleState.Expanded
      : vscode.TreeItemCollapsibleState.None);
    item.iconPath = new vscode.ThemeIcon(icon);
    item.children = children;
    return item;
  };

  const goTo = (item, uri, line) => {
    item.command = {
      command: 'vscode.open',
      title: 'Aller à la déclaration',
      arguments: [uri, { selection: new vscode.Range(line, 0, line, 0) }],
    };
    return item;
  };

  async function roots() {
    view.message = undefined;
    view.description = undefined;
    if (!source) {
      view.message = 'Ouvre un fichier C ou C++.';
      return [];
    }
    const uri = await headerOf(source);
    const document = await vscode.workspace.openTextDocument(uri);
    const classes = members(document.getText());
    view.description = uri.path.split('/').pop();
    if (!classes.length) view.message = 'Aucune classe dans ce fichier.';

    const group = (label, icon, list) => node(label, 'list-flat', list.map((m) => {
      const item = node(`${m.sign} ${m.name}`, icon);
      item.description = m.type;
      return goTo(item, uri, m.line);
    }));

    return classes.map((c) => goTo(node(c.name, 'symbol-class', [
      group('Attributs', 'symbol-field', c.attributes),
      group('Méthodes', 'symbol-method', c.methods),
    ].filter((g) => g.children.length)), uri, c.line));
  }

  view = vscode.window.createTreeView('classView.members', {
    treeDataProvider: {
      onDidChangeTreeData: changed.event,
      getTreeItem: (item) => item,
      getChildren: (item) => (item ? item.children : roots()),
    },
    showCollapseAll: true,
  });

  context.subscriptions.push(
    changed,
    view,
    vscode.commands.registerCommand('classView.refresh', () => changed.fire()),
    // Le clic dans la vue ou le terminal ne doit pas la vider.
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (!isCode(editor)) return;
      source = editor.document.uri;
      changed.fire();
    }),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (['cpp', 'c'].includes(e.document.languageId)) changed.fire();
    }),
  );
}

module.exports = { registerClassView };
