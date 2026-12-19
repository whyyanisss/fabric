const vscode = require('vscode');
const { run: runAlign } = require('./alignCommand');
const { registerClassView } = require('./classView');

const MARKS = {
  protected: { badge: '⛔', label: 'Ne pas toucher' },
  edit: { badge: '✎', label: 'À modifier' },
  review: { badge: '?', label: 'À vérifier' },
  ok: { badge: '✓', label: 'OK' },
  wip: { badge: '…', label: 'En cours' },
  important: { badge: '★', label: 'Important' },
  later: { badge: '⏸', label: 'Plus tard' },
};

const STORE = '.vscode/file-marks.json';

function activate(context) {
  // Un état par dossier du workspace : { "chemin/relatif": "protected" | "edit" | "review" }
  const cache = new Map();
  const changed = new vscode.EventEmitter();

  const storeUri = (folder) => vscode.Uri.joinPath(folder.uri, STORE);

  function locate(uri) {
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    if (!folder) return undefined;
    const rel = uri.path.slice(folder.uri.path.length).replace(/^\/+|\/+$/g, '');
    return rel ? { folder, rel } : undefined;
  }

  async function read(folder) {
    let bytes;
    try {
      bytes = await vscode.workspace.fs.readFile(storeUri(folder));
    } catch (err) {
      if (err.code === 'FileNotFound') return {};
      throw err;
    }
    return JSON.parse(Buffer.from(bytes).toString('utf8'));
  }

  function load(folder) {
    const key = folder.uri.toString();
    if (!cache.has(key)) {
      cache.set(key, read(folder).catch((err) => {
        vscode.window.showWarningMessage(`File Marks : ${STORE} illisible (${err.message})`);
        return {};
      }));
    }
    return cache.get(key);
  }

  // Les écritures passent l'une après l'autre pour ne pas s'écraser.
  let queue = Promise.resolve();
  function update(folder, mutate) {
    queue = queue.then(async () => {
      // Relu depuis le disque : un JSON cassé à la main fait échouer l'écriture au lieu d'être effacé.
      const marks = await read(folder);
      if (!mutate(marks)) return;
      const sorted = Object.fromEntries(Object.entries(marks).sort(([a], [b]) => a.localeCompare(b)));
      await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(folder.uri, '.vscode'));
      await vscode.workspace.fs.writeFile(storeUri(folder), Buffer.from(JSON.stringify(sorted, null, 2) + '\n'));
      cache.set(folder.uri.toString(), Promise.resolve(sorted));
      changed.fire(undefined);
    }).catch((err) => vscode.window.showErrorMessage(`File Marks : ${err.message}`));
    return queue;
  }

  const provider = {
    onDidChangeFileDecorations: changed.event,
    async provideFileDecoration(uri) {
      const at = locate(uri);
      if (!at) return undefined;
      const marks = await load(at.folder);
      // La marque la plus proche gagne : le fichier, sinon un dossier parent.
      const parts = at.rel.split('/');
      for (let n = parts.length; n > 0; n--) {
        const type = marks[parts.slice(0, n).join('/')];
        if (!Object.hasOwn(MARKS, type)) continue;
        const { badge, label } = MARKS[type];
        // Les erreurs et avertissements de VS Code ont priorité sur cette couleur.
        return new vscode.FileDecoration(badge, label, new vscode.ThemeColor(`fileMarks.${type}`));
      }
      return undefined;
    },
  };

  // type === undefined : retirer la marque
  async function mark(type, clicked, selection) {
    const uris = selection?.length ? selection : [clicked ?? vscode.window.activeTextEditor?.document.uri];
    for (const uri of uris) {
      const at = uri && locate(uri);
      if (!at) continue;
      await update(at.folder, (marks) => {
        if (marks[at.rel] === type) return false;
        if (type) marks[at.rel] = type;
        else delete marks[at.rel];
        return true;
      });
    }
  }

  // Déplace (ou supprime, si `to` est absent) la marque d'un chemin et de tout son contenu.
  async function move(from, to) {
    const src = locate(from);
    if (!src) return;
    const dst = to && locate(to);
    const moved = {};
    await update(src.folder, (marks) => {
      const keys = Object.keys(marks).filter((k) => k === src.rel || k.startsWith(src.rel + '/'));
      for (const key of keys) {
        if (dst) moved[dst.rel + key.slice(src.rel.length)] = marks[key];
        delete marks[key];
      }
      return keys.length > 0;
    });
    // `dst` peut être dans un autre dossier du workspace.
    if (Object.keys(moved).length) {
      await update(dst.folder, (marks) => Boolean(Object.assign(marks, moved)));
    }
  }

  const reload = () => {
    cache.clear();
    changed.fire(undefined);
  };

  // Recharge si le JSON change hors de l'extension (git pull, édition à la main).
  const watcher = vscode.workspace.createFileSystemWatcher(`**/${STORE}`);
  watcher.onDidChange(reload);
  watcher.onDidCreate(reload);
  watcher.onDidDelete(reload);

  registerClassView(context);

  context.subscriptions.push(
    vscode.commands.registerTextEditorCommand('aligne.align', runAlign),
    changed,
    watcher,
    vscode.window.registerFileDecorationProvider(provider),
    ...Object.keys(MARKS).map((type) =>
      vscode.commands.registerCommand(`fileMarks.${type}`, (uri, all) => mark(type, uri, all))),
    vscode.commands.registerCommand('fileMarks.clear', (uri, all) => mark(undefined, uri, all)),
    vscode.workspace.onDidRenameFiles(async (e) => {
      for (const f of e.files) await move(f.oldUri, f.newUri);
    }),
    vscode.workspace.onDidDeleteFiles(async (e) => {
      for (const uri of e.files) await move(uri);
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(reload),
  );

  return { provider };
}

module.exports = { activate };
