// Fabric dans un navigateur, SANS la coque Tauri : sert `dist/` et fait exécuter les commandes natives (fichiers,
// polices) par Node. Deux usages :
//   node scripts/dev-browser.mjs --app    (npm start) ouvre Fabric dans une fenêtre Edge sans barre d'adresse, avec les
//                                         boîtes de dialogue de Windows. Fermer toutes les fenêtres arrête le serveur.
//   node scripts/dev-browser.mjs [port]   banc d'essai : http://localhost:5179 ; les boîtes de dialogue sont une saisie
//                                         de chemin (prompt), pilotable par un test.
//   node scripts/dev-browser.mjs --web    (npm run web) la version web comme sur GitHub Pages : fichiers statiques
//                                         sous /fabric/, sans aucune commande native. http://localhost:5181/fabric/
// Le serveur lit et écrit les fichiers de la machine : il n'écoute que sur 127.0.0.1 et refuse toute requête qui ne
// vient pas de ses propres pages (voir `allowed`).
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { emptyBin } from "./bin.ts";
import { phoneCommands } from "./phone.ts";
import { masterCalendar } from "./calendar.ts";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
/** Documents : `data/`, ou un autre dossier pour essayer sans toucher aux vrais (`--data=<dossier>`). */
const dataDir = resolve(process.argv.find(a => a.startsWith("--data="))?.slice(7) ?? join(root, "data"));
const app = process.argv.includes("--app");
const web = process.argv.includes("--web");
/** Préfixe des adresses : GitHub Pages sert un projet sous /<dépôt>/. */
const base = web ? "/fabric/" : "/";
const port = Number(process.argv.slice(2).find(a => /^\d+$/.test(a)) ?? (app ? 5180 : web ? 5181 : 5179));
const url = `http://localhost:${port}`;
const { readFaceInfo, fontFiles, systemFontDirs } = await import("../tools/spec/src/export/fontScan.ts");
const { bankCommands } = await import("../tools/tracfin/server/bank.ts");
const { replace, writeAtomic } = await import("./atomic.ts");
/** Réglages de l'application, hors du dépôt. */
const appData = join(process.env.APPDATA ?? join(homedir(), ".config"), "com.fabric.launcher");

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".woff": "font/woff", ".map": "application/json", ".png": "image/png" };

/* ---------- VS Code ---------- */

/** `code` sans interpréteur de commandes : Code.exe exécute son propre cli.js, dont le chemin est lu dans bin/code.cmd. */
function code(args) {
  const dirs = [join(process.env.LOCALAPPDATA ?? "", "Programs", "Microsoft VS Code"), join(process.env.ProgramFiles ?? "", "Microsoft VS Code")];
  const dir = dirs.find(d => existsSync(join(d, "Code.exe")));
  if (!dir) throw new Error("VS Code introuvable.");
  const rel = /%~dp0\.\.[\\/]([^"]*cli\.js)"/.exec(readFileSync(join(dir, "bin", "code.cmd"), "utf8"))?.[1];
  if (!rel) throw new Error("VS Code : cli.js introuvable.");
  if (!app) { console.log("[code]", ...args); return; }
  const r = spawnSync(join(dir, "Code.exe"), [join(dir, rel), ...args], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8", windowsHide: true, timeout: 120_000 });
  if (r.status !== 0) throw new Error(`VS Code : ${r.stderr?.trim() || r.error?.message || r.status}`);
}

/* ---------- Boîtes de dialogue de Windows (mode --app) ---------- */

// Les paramètres passent par une variable d'environnement, jamais dans le texte du script.
const DIALOG_PS = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()
$o = $env:FABRIC_DIALOG | ConvertFrom-Json
if ($o.directory) {
  $d = New-Object System.Windows.Forms.FolderBrowserDialog
  $d.Description = $o.title
  $d.ShowNewFolderButton = $false
  if ($o.dir) { $d.SelectedPath = $o.dir }
  $owner = New-Object System.Windows.Forms.Form
  $owner.TopMost = $true
  if ($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write((ConvertTo-Json -Compress -InputObject @($d.SelectedPath))) }
  $owner.Dispose()
  exit 0
}
if ($o.save) { $d = New-Object System.Windows.Forms.SaveFileDialog }
else { $d = New-Object System.Windows.Forms.OpenFileDialog; $d.Multiselect = [bool]$o.multiple }
if ($o.title) { $d.Title = $o.title }
if ($o.filter) { $d.Filter = $o.filter }
if ($o.dir) { $d.InitialDirectory = $o.dir }
if ($o.name) { $d.FileName = $o.name }
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
if ($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {
  [Console]::Out.Write((ConvertTo-Json -Compress -InputObject @($d.FileNames)))
}
$owner.Dispose()
`;

function dialog({ save, options = {} }) {
  const filters = (options.filters ?? []).map(f => `${f.name.replace(/\|/g, " ")}|${f.extensions.map(x => `*.${x}`).join(";")}`);
  const o = { save, directory: !!options.directory, multiple: !!options.multiple, title: options.title ?? "", filter: [...filters, "Tous les fichiers|*.*"].join("|"), dir: "", name: "" };
  const def = options.defaultPath;
  if (def) {
    if (existsSync(def) && statSync(def).isDirectory()) o.dir = resolve(def);
    else {
      if (/[\\/]/.test(def)) o.dir = dirname(resolve(def));
      o.name = def.split(/[\\/]/).pop();
    }
  }
  return new Promise((res, rej) => {
    const ps = spawn("powershell.exe", ["-NoProfile", "-STA", "-Command", DIALOG_PS], { env: { ...process.env, FABRIC_DIALOG: JSON.stringify(o) }, windowsHide: true });
    let out = "", err = "";
    ps.stdout.setEncoding("utf8").on("data", d => (out += d));
    ps.stderr.on("data", d => (err += d));
    ps.on("error", rej);
    ps.on("close", code => {
      if (code !== 0) { rej(new Error(`boîte de dialogue : ${err.trim() || `code ${code}`}`)); return; }
      const picked = out.trim() ? JSON.parse(out) : null;
      res(!picked ? null : save ? picked[0] : options.multiple ? picked : picked[0]);
    });
  });
}

/* ---------- Commandes natives (équivalent de src-tauri) ---------- */

/** Hôtes d'offres d'emploi joignables par `http_fetch` : la même liste que la coque Tauri (src-tauri/src/http.rs). */
const JOB_HOSTS = JSON.parse(readFileSync(new URL("../src-tauri/job-hosts.json", import.meta.url), "utf8"));

/** Requête d'Elastic Search vers un site carrières sans CORS. HTTPS, hôtes permis seulement, sans redirection. */
async function jobFetch({ url, method, body }) {
  const u = new URL(url);
  if (u.protocol !== "https:" || u.username || u.password || u.port || !JOB_HOSTS.some(h => u.hostname === h || u.hostname.endsWith(`.${h}`))) {
    throw new Error(`hôte non autorisé : ${u.hostname}`);
  }
  const post = method === "POST";
  const r = await fetch(u, {
    method: post ? "POST" : "GET", body: post ? body ?? "" : undefined, redirect: "manual", signal: AbortSignal.timeout(30_000),
    headers: { "user-agent": "Mozilla/5.0 (Fabric)", accept: post ? "application/json" : "application/json, text/html;q=0.9, */*;q=0.8", ...(post ? { "content-type": "application/json" } : {}) }
  });
  return { status: r.status, body: await r.text() };
}

const commands = {
  read_text: ({ path }) => readFileSync(path, "utf8"),
  write_text: ({ path, text }) => writeAtomic(path, text),
  exists: ({ path }) => existsSync(path),
  mkdir: ({ path }) => void mkdirSync(path, { recursive: true }),
  rename: ({ from, to }) => {
    if (existsSync(to) && from.toLowerCase() !== to.toLowerCase()) throw new Error(`${to} : existe déjà`);
    replace(from, to);
  },
  list_dir: ({ path }) => { try { return readdirSync(path, { withFileTypes: true }).map(e => ({ name: e.name, dir: e.isDirectory() })).sort((a, b) => a.name.localeCompare(b.name)); } catch { return []; } },
  mtimes: ({ paths }) => paths.map(p => { try { return statSync(p).mtimeMs; } catch { return null; } }),
  system_font_dirs: () => systemFontDirs(),
  scan_fonts: ({ dirs }) => fontFiles(dirs).filter(p => /\.(ttf|otf)$/i.test(p)).map(readFaceInfo).filter(Boolean),
  startup_files: () => [],
  // explorer.exe reçoit le chemin comme argument : aucun interpréteur de commandes.
  open_path: ({ path }) => { if (app) spawn("explorer.exe", [resolve(path)], { detached: true }).unref(); else console.log("[ouvrir]", path); },
  reveal_path: ({ path }) => { if (app) spawn("explorer.exe", ["/select,", resolve(path)], { detached: true }).unref(); else console.log("[montrer]", path); },
  vscode_open: ({ path }) => code([resolve(path)]),
  app_data_dir: () => appData,
  // Outil Tracfin : avec `--data=` (essais), la banque a ses propres réglages et ne touche pas aux vrais.
  ...bankCommands(join(process.argv.some(a => a.startsWith("--data=")) ? dataDir : appData, "tracfin-bank.json")),
  data_dir: () => dataDir,
  empty_bin: () => emptyBin(dataDir),
  http_fetch: jobFetch,
  master_calendar: masterCalendar,
  // Banc d'essai : la page du téléphone reste sur cette machine (pas de demande du pare-feu).
  ...phoneCommands(app ? {} : { host: "127.0.0.1" }),
  ...(app ? { dialog } : {})
};

/* ---------- Simulation de `window.__TAURI_INTERNALS__` (ce qu'utilise @tauri-apps/api) ---------- */

const MOCK = `
(() => {
  const NATIVE = ${app};
  const label = new URLSearchParams(location.search).get("__label") || (location.pathname.includes("/tools/") ? "tool-" + Math.random().toString(36).slice(2) : "hub");
  const cbs = new Map(); let n = 0;
  const listeners = new Map(); // event -> Set(callbackId)
  const bc = new BroadcastChannel("fabric-events");
  const deliver = (event, payload) => { for (const id of listeners.get(event) ?? []) cbs.get(id)?.({ event, payload, id }); };
  bc.onmessage = e => deliver(e.data.event, e.data.payload);
  // La confirmation à la fermeture de Tauri n'existe pas ici : le navigateur prévient si le document est modifié (●).
  let closing = false;
  addEventListener("beforeunload", e => { if (!closing && document.title.startsWith("●")) e.preventDefault(); });
  async function call(cmd, args, options) {
    const isBytes = args instanceof Uint8Array;
    const r = await fetch("/__invoke/" + cmd, { method: "POST", headers: { "x-fabric": "1", "content-type": isBytes ? "application/octet-stream" : "application/json", ...(options?.headers ?? {}) }, body: isBytes ? args : JSON.stringify(args ?? {}) });
    if (!r.ok) throw await r.text();
    return r.headers.get("content-type") === "application/octet-stream" ? r.arrayBuffer() : r.json();
  }
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label }, currentWebview: { windowLabel: label, label } },
    transformCallback(cb, once) { const id = ++n; cbs.set(id, cb); return id; },
    unregisterCallback(id) { cbs.delete(id); },
    convertFileSrc: p => p,
    async invoke(cmd, args = {}, options) {
      if (cmd === "plugin:event|listen") { if (!listeners.has(args.event)) listeners.set(args.event, new Set()); listeners.get(args.event).add(args.handler); return args.handler; }
      if (cmd === "plugin:event|unlisten") { for (const s of listeners.values()) s.delete(args.eventId); return; }
      if (cmd === "plugin:event|emit" || cmd === "plugin:event|emit_to") { deliver(args.event, args.payload); bc.postMessage({ event: args.event, payload: args.payload }); return; }
      if (cmd === "plugin:webview|create_webview_window") {
        const o = args.options, u = new URL(o.url, location.origin);
        u.searchParams.set("__label", o.label);
        // Fenêtre nommée : rouvrir le même document ramène sa fenêtre au lieu de la recharger.
        const w = window.open("", o.label, "popup,width=" + (o.width ?? 1280) + ",height=" + (o.height ?? 820));
        if (!w) throw "la fenêtre a été bloquée par le navigateur";
        if (w.location.href === "about:blank") w.location.href = u.href; else w.focus();
        return;
      }
      if (cmd === "plugin:window|get_all_windows") return [label];
      if (cmd === "plugin:window|destroy" || cmd === "plugin:window|close") { closing = true; window.close(); return; }
      if (cmd.startsWith("plugin:window|") || cmd.startsWith("plugin:webview|")) return null;
      if (cmd === "plugin:path|resolve_directory") return call("app_data_dir");
      if (NATIVE && (cmd === "plugin:dialog|open" || cmd === "plugin:dialog|save")) return call("dialog", { save: cmd.endsWith("save"), options: args.options });
      if (cmd === "plugin:dialog|open") { const p = prompt("[banc d'essai] Chemin du fichier à ouvrir :", args.options?.defaultPath ?? ""); return p ? (args.options?.multiple ? [p] : p) : null; }
      if (cmd === "plugin:dialog|save") return prompt("[banc d'essai] Enregistrer sous (chemin complet) :", args.options?.defaultPath ?? "") || null;
      if (cmd.startsWith("plugin:dialog|")) { alert(args.message ?? ""); return true; }
      return call(cmd, args, options);
    }
  };
})();
`;

/* ---------- Serveur ---------- */

const HOSTS = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);

/**
 * N'importe quelle page web peut envoyer des requêtes à localhost. On exige donc le bon nom d'hôte (contre le
 * « DNS rebinding ») et, pour les commandes, un POST de la même origine portant l'en-tête `x-fabric` : un autre site
 * ne peut pas l'ajouter sans une autorisation CORS que ce serveur ne donne jamais.
 */
function allowed(req, invoke) {
  if (!HOSTS.has(req.headers.host)) return false;
  if (!invoke) return true;
  const origin = req.headers.origin;
  return req.method === "POST" && req.headers["x-fabric"] === "1" && (!origin || origin === `http://${req.headers.host}`);
}

const server = createServer(async (req, res) => {
  try {
    const target = new URL(req.url, url);
    const invoke = target.pathname.startsWith("/__invoke/");
    if (!allowed(req, invoke) || (web && invoke)) { res.writeHead(403).end("refusé"); return; }
    if (web && !target.pathname.startsWith(base)) { res.writeHead(302, { location: base }).end(); return; }
    if (invoke) {
      const cmd = target.pathname.slice(10);
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = Buffer.concat(chunks);
      if (cmd === "read_bytes") {
        const { path } = JSON.parse(body.toString("utf8"));
        // Lu avant de répondre : un fichier absent est une erreur, pas une réponse déjà commencée.
        const bytes = readFileSync(path);
        res.writeHead(200, { "content-type": "application/octet-stream" }).end(bytes);
        return;
      }
      if (cmd === "write_bytes") {
        writeAtomic(decodeURIComponent(req.headers["x-path"]), body);
        res.writeHead(200, { "content-type": "application/json" }).end("null");
        return;
      }
      const fn = Object.hasOwn(commands, cmd) ? commands[cmd] : undefined;
      if (!fn) { res.writeHead(404).end(`commande inconnue : ${cmd}`); return; }
      const out = await fn(body.length ? JSON.parse(body.toString("utf8")) : {}, res);
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(out ?? null));
      return;
    }
    if (!web && target.pathname === "/__mock.js") { res.writeHead(200, { "content-type": "text/javascript" }).end(MOCK); return; }
    let file = join(dist, decodeURIComponent(target.pathname.slice(base.length - 1)));
    if (file !== dist && !file.startsWith(dist + sep)) { res.writeHead(403).end(); return; }
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
    if (!existsSync(file)) { res.writeHead(404).end("introuvable"); return; }
    let data = readFileSync(file);
    if (!web && file.endsWith(".html")) data = Buffer.from(data.toString("utf8").replace("<head>", `<head>\n<script src="/__mock.js"></script>`));
    res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" }).end(data);
  } catch (e) {
    res.writeHead(500).end(String(e?.message ?? e));
  }
});

/**
 * Correcteur orthographique du profil Edge de Fabric : français et anglais. Edge réécrit ses préférences en
 * quittant : on ne les touche que s'il ne tourne pas sur ce profil (pas de fichier « lockfile »).
 */
function spellFrEn(profile) {
  const prefs = join(profile, "Default", "Preferences");
  if (existsSync(join(profile, "lockfile")) || !existsSync(prefs)) return;
  try {
    const p = JSON.parse(readFileSync(prefs, "utf8"));
    const dicts = p.spellcheck?.dictionaries ?? [];
    if (dicts.includes("fr") && dicts.includes("en-US") && p.browser?.enable_spellchecking !== false) return;
    p.spellcheck = { ...p.spellcheck, dictionaries: [...new Set([...dicts, "fr", "en-US"])] };
    p.browser = { ...p.browser, enable_spellchecking: true };
    const langs = (p.intl?.selected_languages ?? p.intl?.accept_languages ?? "fr,fr-FR").split(",");
    p.intl = { ...p.intl, selected_languages: [...new Set([...langs, "fr", "en", "en-US"])].join(",") };
    writeFileSync(prefs, JSON.stringify(p));
  } catch (e) { console.log(`Correcteur : préférences d'Edge non modifiées (${e.message}).`); }
}

/** Fenêtre Edge « application », dans un profil à part (rien n'est partagé avec la navigation habituelle). */
// `detached` : indispensable quand ce processus s'arrête aussitôt, sinon Windows ferme Edge avec lui.
function openWindow({ detached = false } = {}) {
  const edge = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles]
    .filter(Boolean).map(d => join(d, "Microsoft", "Edge", "Application", "msedge.exe")).find(p => existsSync(p));
  if (!edge) { console.log(`Edge introuvable : ouvre ${url} dans ton navigateur.`); return null; }
  const profile = join(process.env.LOCALAPPDATA ?? homedir(), "Fabric", "edge");
  spellFrEn(profile);
  return spawn(edge, [`--app=${url}`, `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check",
    "--disable-popup-blocking", "--disable-background-mode", "--window-size=820,660"], { stdio: "ignore", detached });
}

server.on("error", e => {
  if (app && e.code === "EADDRINUSE") { console.log("Fabric tourne déjà : ouverture d'une fenêtre."); openWindow({ detached: true })?.unref(); }
  else { console.error(e.message); process.exitCode = 1; }
});

server.listen(port, "127.0.0.1", () => {
  if (web) { console.log(`Fabric (version web, comme sur GitHub Pages) : ${url}${base}`); return; }
  if (!app) { console.log(`Fabric (banc d'essai navigateur) : ${url}`); return; }
  console.log(`Fabric est ouvert (${url}). Ferme ses fenêtres, ou fais Ctrl+C ici, pour arrêter.`);
  const opened = Date.now();
  // Sortie immédiate : Edge tournait déjà (fenêtre restée ouverte après un arrêt) et a pris la demande à son compte.
  // Le serveur doit rester, pour que cette fenêtre puisse enregistrer.
  openWindow()?.on("exit", () => { if (Date.now() - opened > 3000) process.exit(0); });
});
