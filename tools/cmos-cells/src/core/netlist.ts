import type { Rules, Topology } from "./types.ts";

/** λ → µm, écrit sans bruit d'arrondi (0.30000000000000004 → 0.3). */
export const um = (lambda: number, rules: Rules): string => `${+(lambda * rules.lambda_um).toFixed(6)}u`;

/**
 * F5 : sous-circuit SPICE compatible ngspice et LTspice.
 * Ports dans l'ordre : entrées, sortie, VDD, GND (puis bulks qui ne sont pas des nœuds de la cellule).
 * Une ligne M par transistor : drain grille source bulk modèle W L.
 */
export function netlist(t: Pick<Topology, "name" | "ports" | "transistors">, rules: Rules, generator = "Fabric — Cellules CMOS"): string {
  const lines = [
    `* ${t.name} — généré par ${generator}`,
    `* Règles : ${rules.name} (λ = ${rules.lambda_um} µm)`,
    `.subckt ${t.name} ${t.ports.join(" ")}`
  ];
  for (const m of t.transistors) {
    lines.push(`${m.name} ${m.drain} ${m.gate} ${m.source} ${m.bulk} ${rules.models[m.kind]} W=${um(m.w, rules)} L=${um(m.l, rules)}`);
  }
  lines.push(`.ends ${t.name}`, "");
  return lines.join("\n");
}

/**
 * Contrôle de syntaxe minimal d'un sous-circuit (sans simulateur) : en-tête, une ligne M à 8 champs par
 * transistor, nœuds et valeurs bien formés, fin correspondante. Renvoie les erreurs (vide : correct).
 */
export function checkSubcktSyntax(text: string): string[] {
  const e: string[] = [];
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith("*"));
  const head = /^\.subckt\s+([A-Za-z_]\w*)((?:\s+[A-Za-z_]\w*)+)$/i.exec(lines[0] ?? "");
  if (!head) return ["première ligne : « .subckt NOM ports… » attendu"];
  const ports = head[2]!.trim().split(/\s+/);
  if (new Set(ports.map(p => p.toLowerCase())).size !== ports.length) e.push("port en double dans .subckt");
  const end = lines[lines.length - 1] ?? "";
  if (!new RegExp(`^\\.ends(\\s+${head[1]})?$`, "i").test(end)) e.push(`dernière ligne : « .ends ${head[1]} » attendu`);
  const names = new Set<string>();
  for (const l of lines.slice(1, -1)) {
    const m = /^(M\w+)\s+(\w+)\s+(\w+)\s+(\w+)\s+(\w+)\s+([A-Za-z_]\w*)\s+W=(\d+(?:\.\d+)?)u\s+L=(\d+(?:\.\d+)?)u$/i.exec(l);
    if (!m) { e.push(`ligne invalide : « ${l} »`); continue; }
    if (names.has(m[1]!.toLowerCase())) e.push(`transistor en double : ${m[1]}`);
    names.add(m[1]!.toLowerCase());
    if (!(+m[7]! > 0 && +m[8]! > 0)) e.push(`${m[1]} : W et L doivent être positifs`);
  }
  if (!names.size) e.push("aucun transistor");
  return e;
}
