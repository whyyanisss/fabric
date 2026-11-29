// Lance une commande dans GitHub Actions et, si elle échoue, republie les lignes utiles de sa sortie en annotations
// « error » : elles se lisent sur la page de l'exécution (et par l'API publique) sans ouvrir le journal complet.
//   node scripts/ci-run.mjs "<titre>" <commande…>
import { spawn } from "node:child_process";

const [title, ...command] = process.argv.slice(2);
if (!title || !command.length) { console.error('usage : node scripts/ci-run.mjs "<titre>" <commande…>'); process.exit(2); }

const child = spawn(command.join(" "), { shell: true, stdio: ["ignore", "pipe", "pipe"] });
let log = "";
for (const [stream, out] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
  stream.setEncoding("utf8").on("data", d => { log += d; out.write(d); });
}

child.on("close", code => {
  if (code !== 0) annotate(log);
  process.exit(code ?? 1);
});

/** GitHub garde au plus 10 annotations d'erreur par étape, d'environ 4 000 caractères chacune. */
function annotate(text) {
  const SIZE = 3800, MAX = 8;
  const lines = text.replace(/\x1b\[[0-9;]*m/g, "").split(/\r?\n/)
    .filter(l => l.trim() && !/^\s*(Compiling|Checking|Downloaded|Downloading|Locking|Updating|Adding)\b/.test(l) && !/^✔/.test(l));
  // À partir de la première erreur ; à défaut, la fin de la sortie.
  const first = lines.findIndex(l => /^\s*(error|✖|not ok)\b|\berror(\[E\d+\]| TS\d+)?:|panicked at/i.test(l));
  let body = (first >= 0 ? lines.slice(first) : lines.slice(-60)).join("\n");
  if (body.length > SIZE * MAX) body = body.slice(0, SIZE * (MAX - 2)) + "\n[…]\n" + body.slice(-SIZE * 2 + 10);
  const escape = s => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  for (let i = 0, n = 1; i < body.length && n <= MAX; i += SIZE, n++) {
    console.log(`::error title=${title} (${n})::${escape(body.slice(i, i + SIZE))}`);
  }
}
