/**
 * Jeu d'icônes de l'interface (V1) : 16 × 16, trait de 1,5 en couleur du texte, extrémités arrondies. Une seule
 * famille pour la barre du haut, la barre de sélection, la barre d'état et les menus (plus de symboles Unicode ni
 * d'émojis, dont le rendu changeait selon la police et le système).
 */

const P: Record<string, string> = {
  panel: `<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M6 3v10"/>`,
  props: `<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M10 3v10"/>`,
  undo: `<path d="M5 6h5.5a3 3 0 0 1 0 6H7"/><path d="M7 3.5 4.5 6 7 8.5"/>`,
  redo: `<path d="M11 6H5.5a3 3 0 0 0 0 6H9"/><path d="M9 3.5 11.5 6 9 8.5"/>`,
  select: `<path d="M4 2.5v10l3-2.6 2 4 1.6-.8-2-4h4z" fill="currentColor" stroke="none"/>`,
  text: `<path d="M3.5 4V3h9v1M8 3v10M6 13h4"/>`,
  shape: `<rect x="2.5" y="3.5" width="11" height="9" rx="1"/>`,
  block: `<rect x="4" y="4" width="8" height="8" rx="1"/><path d="M2 6h2M2 10h2M12 8h2"/>`,
  connector: `<path d="M2.5 12.5h4v-9h4"/><path d="M11 1.5 13.5 3.5 11 5.5" fill="currentColor"/>`,
  state: `<circle cx="8" cy="8" r="5"/><circle cx="8" cy="8" r="3"/>`,
  insert: `<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M8 5.5v5M5.5 8h5"/>`,
  document: `<path d="M4 2h5l3 3v9H4z"/><path d="M9 2v3h3M6 8h4M6 10.5h4"/>`,
  export: `<path d="M8 2.5v7M5 6.5l3 3 3-3"/><path d="M3 11v2.5h10V11"/>`,
  chevron: `<path d="m4.5 6.5 3.5 3.5 3.5-3.5"/>`,
  prev: `<path d="m10 3.5-4.5 4.5 4.5 4.5"/>`,
  next: `<path d="m6 3.5 4.5 4.5L6 12.5"/>`,
  minus: `<path d="M4 8h8"/>`,
  plus: `<path d="M8 4v8M4 8h8"/>`,
  help: `<circle cx="8" cy="8" r="6"/><path d="M6.3 6.3a1.8 1.8 0 1 1 2.3 1.7c-.4.2-.6.5-.6 1v.4"/><circle cx="8" cy="11.4" r=".6" fill="currentColor"/>`,
  magnet: `<path d="M4 3v5a4 4 0 0 0 8 0V3"/><path d="M4 5.5h2.5M9.5 5.5H12"/>`,
  rename: `<path d="M3 13l1-3.5 6.5-6.5 2.5 2.5L6.5 12z"/><path d="M9.5 4 12 6.5"/>`,
  table: `<rect x="2.5" y="3" width="11" height="10" rx="1"/><path d="M2.5 6.5h11M2.5 9.8h11M6.5 3v10"/>`,
  straighten: `<path d="M2 8h12"/><path d="M4.5 5.5 2 8l2.5 2.5M11.5 5.5 14 8l-2.5 2.5"/>`,
  brush: `<path d="M9.5 2.5l4 4-5 5-4-4z"/><path d="M4.5 7.5 2.5 13.5l6-2"/>`,
  paint: `<path d="M3 9.5 8.5 4l4 4L7 13.5z"/><path d="M12.5 10s1.5 1.7 1.5 2.6a1.5 1.5 0 0 1-3 0c0-.9 1.5-2.6 1.5-2.6z" fill="currentColor"/>`,
  duplicate: `<rect x="5" y="5" width="8.5" height="8.5" rx="1"/><path d="M3 10.5V3.5a1 1 0 0 1 1-1h6.5"/>`,
  trash: `<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 9h5.8l.6-9"/>`,
  scissors: `<circle cx="4.5" cy="11.5" r="2"/><circle cx="11.5" cy="11.5" r="2"/><path d="M6 10 12.5 2.5M10 10 3.5 2.5"/>`,
  merge: `<path d="M2.5 4v8M13.5 4v8M5 8h6M8.5 5.5 11 8l-2.5 2.5"/>`,
  reserve: `<rect x="2.5" y="3.5" width="11" height="9" rx="1"/><path d="M4.5 12.5l6-9M8 12.5l5-7"/>`,
  reverse: `<path d="M3 5.5h9.5M10 3l2.5 2.5L10 8M13 10.5H3.5M6 8l-2.5 2.5L6 13"/>`,
  rowPlus: `<rect x="2.5" y="2.5" width="11" height="6" rx="1"/><path d="M8 10.5v4M6 12.5h4"/>`,
  colPlus: `<rect x="2.5" y="2.5" width="6" height="11" rx="1"/><path d="M10.5 8h4M12.5 6v4"/>`,
  alignLeft: `<path d="M2.5 2v12M5 5h8M5 11h5"/>`,
  alignHCenter: `<path d="M8 2v12M4 5h8M5.5 11h5"/>`,
  alignRight: `<path d="M13.5 2v12M3 5h8M6 11h5"/>`,
  alignTop: `<path d="M2 2.5h12M5 5v8M11 5v5"/>`,
  alignVCenter: `<path d="M2 8h12M5 4v8M11 5.5v5"/>`,
  alignBottom: `<path d="M2 13.5h12M5 3v8M11 6v5"/>`,
  distH: `<path d="M2.5 3v10M13.5 3v10"/><rect x="6" y="5" width="4" height="6" rx=".8"/>`,
  distV: `<path d="M3 2.5h10M3 13.5h10"/><rect x="5" y="6" width="6" height="4" rx=".8"/>`,
  link: `<path d="M2.5 8H12"/><path d="M10 5.5 12.5 8 10 10.5"/><circle cx="3" cy="8" r="1" fill="currentColor"/>`,
  group: `<rect x="2" y="2" width="12" height="12" rx="1.5" stroke-dasharray="2 1.6"/><rect x="4.5" y="4.5" width="4" height="4" rx=".6"/><rect x="8" y="8" width="3.5" height="3.5" rx=".6"/>`
};

/** Icône SVG (balisage interne à SPEC). */
export function icon(name: keyof typeof P | string, size = 16): string {
  return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] ?? ""}</svg>`;
}
