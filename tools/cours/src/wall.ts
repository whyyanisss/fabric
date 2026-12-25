/** Se déplacer sur le mur : les pages y sont en rangées, de hauteurs et de largeurs inégales. */
interface Rect { left: number; right: number; top: number }

/** Les rangées, dans l'ordre : les pages dont le haut est à la même hauteur. */
export function rowsOf(r: Rect[]): number[][] {
  const rows: number[][] = [];
  r.forEach((b, i) => { const last = rows.at(-1); if (last && Math.abs(r[last[0]!]!.top - b.top) < 2) last.push(i); else rows.push([i]); });
  return rows;
}

/** La page au-dessus (-1) ou au-dessous (1), la plus proche en largeur ; la même s'il n'y a plus de rangée. */
export function below(r: Rect[], i: number, way: 1 | -1): number {
  const rows = rowsOf(r), n = rows.findIndex(x => x.includes(i)), to = rows[n + way], me = r[i];
  if (!to || !me) return i;
  const far = (k: number) => Math.abs((r[k]!.left + r[k]!.right) - (me.left + me.right));
  return to.reduce((a, b) => (far(b) < far(a) ? b : a));
}
