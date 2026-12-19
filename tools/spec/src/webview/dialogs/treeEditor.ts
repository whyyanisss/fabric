import type { FontSet } from "../../core/text/fonts.ts";
import type { SceneItem } from "../../core/scene/scene.ts";
import {
  MAX_NODES, SAMPLE_TREE, createFileTree, iconChoices, iconId, iconLabel, iconShape, fileTreeProps, fileTreeScene, fitFileTree, normalize, parseTree, subtreeEnd,
  type FileTreeProps, type TreeNode
} from "../../core/filetree/filetree.ts";
import { itemInner } from "../canvas/render.ts";

/**
 * Fenêtre « Arborescence de fichiers » : la liste des dossiers et fichiers à gauche (une ligne par nom, retrait pour
 * l'emboîtement), l'aperçu à droite. Rien ne change dans le document avant « Générer ». Un collage d'arborescence
 * (retrait, sortie de `tree`) est reconnu dans n'importe quelle ligne.
 */

export interface TreeEditorOptions {
  fonts: FontSet;
  props: FileTreeProps;
  /** Dessin à créer (sinon : à mettre à jour). */
  create: boolean;
  /** Largeur de la page (mm), pour prévenir quand le dessin déborde. */
  pageWidth: number;
  apply(props: FileTreeProps): void;
}

const KEEP = ["keyup", "copy", "cut", "paste", "contextmenu", "dblclick", "pointerdown"] as const;
const INDENT_PX = 18;

const choices = (name: string, list: [string, string][], value: string) =>
  `<div class="ae-seg" data-set="${name}">${list.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${v === value}">${l}</button>`).join("")}</div>`;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
/** Icône du thème en SVG, pour les lignes de la liste et le sélecteur. */
const svgIcon = (id: string, px = 16) => {
  const sh = iconShape(id);
  return `<svg viewBox="0 0 ${sh.s} ${sh.s}" width="${px}" height="${px}">${sh.p.map(([c, d, o]) => `<path d="${d}" fill="${c}"${o !== undefined ? ` fill-opacity="${o}"` : ""}/>`).join("")}</svg>`;
};

export function openTreeEditor(opts: TreeEditorOptions): void {
  if (document.querySelector(".ae-back")) return;
  const p: FileTreeProps = { theme: "dark", guides: true, ...opts.props };
  let nodes = normalize(opts.props.nodes ?? []);
  if (!nodes.length) nodes = [{ name: "", depth: 0, folder: false }];
  let cur = 0, leaving = false;
  const undo: string[] = [], redo: string[] = [];
  const result = (): FileTreeProps => ({ ...p, nodes: normalize(nodes.filter((n, i) => n.name.trim() || nodes[i + 1]?.depth! > n.depth)).map(n => ({ ...n, name: n.name.trim() })) });
  const initial = JSON.stringify(result());
  const opener = document.activeElement as HTMLElement | null;

  const back = document.createElement("div");
  back.className = "ae-back";
  back.innerHTML = `<div class="ae" role="dialog" aria-modal="true" aria-label="Arborescence de fichiers" tabindex="-1">
    <header><h6>Arborescence de fichiers</h6>
      ${choices("theme", [["dark", "Sombre"], ["light", "Clair"]], p.theme!)}
      <label><input type="checkbox" data-set="guides"${p.guides !== false ? " checked" : ""}> Traits de guidage</label>
      <label>Ligne <input type="number" data-set="row" min="3" max="14" step="0.2" value="${p.row ?? 5.4}"> mm</label>
    </header>
    <div class="ae-main">
      <div class="ae-code">
        <div class="ae-rowbar">
          <button type="button" data-do="folder" title="Entrée : nouvelle ligne">+ Dossier</button>
          <button type="button" data-do="file">+ Fichier</button>
          <button type="button" data-do="indent" title="Tab">→ Dans le dossier</button>
          <button type="button" data-do="outdent" title="Maj+Tab">← Sortir</button>
          <button type="button" data-do="up" title="Alt+↑">↑</button>
          <button type="button" data-do="down" title="Alt+↓">↓</button>
          <button type="button" data-do="remove" title="Ctrl+Suppr">Supprimer</button>
          <button type="button" data-do="undo" title="Ctrl+Z">↶</button>
          <button type="button" data-do="redo" title="Ctrl+Y">↷</button>
          <button type="button" data-do="paste" title="Texte en retrait ou sortie de « tree »">Coller une arborescence</button>
          <button type="button" data-do="sample">Exemple</button>
        </div>
        <div class="tt-body"></div>
        <p class="tt-hint">Entrée : nouvelle ligne · Tab / Maj+Tab : entrer dans le dossier précédent / en sortir · ▾ plie un dossier · icône automatique d'après le nom (comme VS Code), clic sur l'icône pour en choisir une autre</p>
      </div>
      <div class="ae-view"><div class="ae-paper"></div></div>
    </div>
    <footer><span class="ae-info" aria-live="polite"></span>
      <button type="button" data-do="cancel">Annuler</button>
      <button type="button" class="p" data-do="ok">${opts.create ? "Générer l'arborescence" : "Mettre à jour"} <kbd>F5</kbd></button>
    </footer></div>`;
  document.body.append(back);

  const root = back.firstElementChild as HTMLElement;
  const body = root.querySelector<HTMLElement>(".tt-body")!;
  const paper = root.querySelector<HTMLElement>(".ae-paper")!;
  const info = root.querySelector<HTMLElement>(".ae-info")!;
  const ok = root.querySelector<HTMLButtonElement>('[data-do="ok"]')!;

  const preview = () => {
    leaving = false;
    const props = result();
    ok.disabled = !props.nodes.length;
    const o = createFileTree("", 0, 0, opts.fonts, props.nodes);
    o.props = { ...props };
    fitFileTree(o, opts.fonts);
    const scene = fileTreeScene(o, opts.fonts);
    const item = { id: "preview", kind: "filetree", x: 0, y: 0, w: o.w, h: o.h, rot: 0, linear: false, paths: scene.paths, fragments: scene.fragments } as unknown as SceneItem;
    paper.innerHTML = `<svg viewBox="-2 -2 ${o.w + 4} ${o.h + 4}" width="${(o.w + 4) * 4.4}">${itemInner(item)}</svg>`;
    const notes = [props.nodes.length ? `${props.nodes.length} élément${props.nodes.length > 1 ? "s" : ""}` : "Écrivez au moins un nom."];
    if (props.nodes.length >= MAX_NODES) notes.push(`limité à ${MAX_NODES} éléments`);
    if (o.w > opts.pageWidth) notes.push(`plus large que la page (${Math.round(o.w)} mm) : réduisez la ligne`);
    info.textContent = notes.join(" — ");
  };

  const rowHtml = (n: TreeNode, i: number) => {
    const id = iconId(n, n.open !== false);
    return `<div class="tr${i === cur ? " cur" : ""}" data-i="${i}">
      <span class="tr-pad" style="width:${n.depth * INDENT_PX}px"></span>
      <button type="button" class="tr-fold" data-a="fold" tabindex="-1" title="Plier / déplier"${n.folder ? "" : " disabled"}>${n.folder ? (n.open === false ? "▸" : "▾") : ""}</button>
      <button type="button" class="tr-icon" data-a="icon" tabindex="-1" title="Icône : ${iconLabel(id)}${n.icon ? "" : " (automatique, d'après le nom)"} — cliquer pour choisir">${svgIcon(id)}</button>
      <input class="tr-name" value="${esc(n.name)}" spellcheck="false" autocomplete="off" placeholder="${n.folder ? "dossier" : "fichier"}">
      <button type="button" class="tr-kind" data-a="kind" tabindex="-1" title="Basculer dossier / fichier">${n.folder ? "dossier" : "fichier"}</button>
    </div>`;
  };
  const input = (i: number) => body.querySelector<HTMLInputElement>(`.tr[data-i="${i}"] .tr-name`);
  const render = (focus?: number, caret?: number) => {
    body.innerHTML = nodes.map(rowHtml).join("");
    if (focus !== undefined) {
      cur = Math.max(0, Math.min(nodes.length - 1, focus));
      const el = input(cur);
      el?.focus();
      if (el && caret !== undefined) el.setSelectionRange(caret, caret);
      body.querySelectorAll(".tr").forEach(r => r.classList.toggle("cur", Number((r as HTMLElement).dataset.i) === cur));
    }
    preview();
  };
  const commit = (next: TreeNode[], focus?: number, caret?: number) => {
    undo.push(JSON.stringify(nodes));
    redo.length = 0;
    nodes = normalize(next);
    if (!nodes.length) nodes = [{ name: "", depth: 0, folder: false }];
    render(focus ?? cur, caret);
  };
  const history = (from: string[], to: string[]) => {
    const s = from.pop();
    if (s === undefined) return;
    to.push(JSON.stringify(nodes));
    nodes = JSON.parse(s) as TreeNode[];
    render(Math.min(cur, nodes.length - 1));
  };
  const rebuild = (fn: (list: TreeNode[]) => void, focus?: number, caret?: number) => { const list = nodes.map(n => ({ ...n })); fn(list); commit(list, focus, caret); };

  /** Nœud inséré après la ligne `i` : premier enfant d'un dossier ouvert qui en a, sinon frère. */
  const add = (folder: boolean, name = "") => rebuild(list => {
    const at = list[cur]!, hasKids = list[cur + 1] && list[cur + 1]!.depth > at.depth;
    const open = at.folder && at.open !== false && hasKids;
    list.splice(cur + 1, 0, { name, depth: open ? at.depth + 1 : at.depth, folder });
    cur++;
  });
  const indent = (by: 1 | -1) => rebuild(list => {
    const end = subtreeEnd(list, cur), d = list[cur]!.depth + by;
    if (d < 0 || (by === 1 && (cur === 0 || d > list[cur - 1]!.depth + 1))) return;
    for (let k = cur; k < end; k++) list[k]!.depth += by;
  });
  const move = (dir: -1 | 1) => rebuild(list => {
    const end = subtreeEnd(list, cur), depth = list[cur]!.depth;
    if (dir === -1) {
      let j = cur - 1;
      while (j >= 0 && list[j]!.depth > depth) j--;
      if (j < 0 || list[j]!.depth < depth) return;
      list.splice(j, 0, ...list.splice(cur, end - cur));
      cur = j;
    } else {
      if (!list[end] || list[end]!.depth < depth) return;
      const after = subtreeEnd(list, end);
      list.splice(after - (end - cur), 0, ...list.splice(cur, end - cur));
      cur = after - (end - cur);
    }
  });
  const remove = () => rebuild(list => { list.splice(cur, subtreeEnd(list, cur) - cur); cur = Math.max(0, cur - 1); });
  const sample = () => { nodes = normalize(SAMPLE_TREE); undo.length = redo.length = 0; render(0); };

  /** Texte collé : une arborescence remplace la ligne vide, sinon elle s'ajoute après la ligne courante. */
  const importText = (text: string) => {
    const parsed = parseTree(text);
    if (!parsed.length) return false;
    rebuild(list => {
      const at = list[cur]!, empty = !at.name.trim() && !(list[cur + 1] && list[cur + 1]!.depth > at.depth);
      const base = at.depth, start = empty ? cur : subtreeEnd(list, cur);
      const added = parsed.map(n => ({ ...n, depth: n.depth + base }));
      list.splice(start, empty ? 1 : 0, ...added);
      cur = start;
    });
    return true;
  };

  /** Sélecteur d'icône : recherche par nom, « Auto » rend la main au nom du fichier. */
  const pickIcon = (i: number, anchor: HTMLElement) => {
    root.querySelector(".tr-pick")?.remove();
    const n = nodes[i]!, all = iconChoices(n.folder);
    const pick = document.createElement("div");
    pick.className = "tr-pick";
    pick.innerHTML = `<input type="search" placeholder="Chercher une icône…" spellcheck="false"><div class="tr-grid"></div>`;
    const grid = pick.querySelector<HTMLElement>(".tr-grid")!, q = pick.querySelector("input")!;
    const fill = () => {
      const t = q.value.trim().toLowerCase(), list = all.filter(id => !t || iconLabel(id).includes(t)).slice(0, 80);
      grid.innerHTML = `<button type="button" data-id="" title="Automatique : d'après le nom">auto</button>` + list.map(id => `<button type="button" data-id="${id}" title="${iconLabel(id)}">${svgIcon(id, 20)}</button>`).join("");
    };
    fill();
    q.addEventListener("input", fill);
    pick.addEventListener("click", e => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-id]");
      if (!b) return;
      pick.remove();
      rebuild(list => { if (b.dataset.id) list[i]!.icon = b.dataset.id; else delete list[i]!.icon; }, i);
    });
    pick.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); pick.remove(); input(cur)?.focus(); } });
    const r = anchor.getBoundingClientRect(), box = root.getBoundingClientRect();
    pick.style.left = `${Math.min(r.left - box.left, box.width - 300)}px`;
    pick.style.top = `${r.bottom - box.top + 2}px`;
    root.append(pick);
    q.focus();
  };

  body.addEventListener("input", e => {
    const t = e.target as HTMLInputElement, row = t.closest<HTMLElement>(".tr");
    if (!row || !t.classList.contains("tr-name")) return;
    const n = nodes[Number(row.dataset.i)]!;
    n.name = t.value;
    const id = iconId(n, n.open !== false);
    row.querySelector<HTMLElement>(".tr-icon")!.innerHTML = svgIcon(id);
    preview();
  });
  body.addEventListener("change", () => { undo.push(JSON.stringify(nodes)); redo.length = 0; });
  body.addEventListener("focusin", e => {
    const row = (e.target as HTMLElement).closest<HTMLElement>(".tr");
    if (!row) return;
    cur = Number(row.dataset.i);
    body.querySelectorAll(".tr").forEach(r => r.classList.toggle("cur", r === row));
  });
  body.addEventListener("paste", e => {
    const text = e.clipboardData?.getData("text") ?? "";
    if (!/\n/.test(text.trim())) return;
    if (importText(text)) e.preventDefault();
  });
  body.addEventListener("click", e => {
    root.querySelector(".tr-pick")?.remove();
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-a]");
    const row = (e.target as HTMLElement).closest<HTMLElement>(".tr");
    if (!b || !row) return;
    const i = Number(row.dataset.i);
    if (b.dataset.a === "fold") rebuild(list => { list[i]!.open = list[i]!.open === false; }, i);
    else if (b.dataset.a === "kind") rebuild(list => { list[i]!.folder = !list[i]!.folder; delete list[i]!.icon; }, i);
    else pickIcon(i, b);
  });
  body.addEventListener("keydown", e => {
    const t = e.target as HTMLInputElement;
    if (!t.classList.contains("tr-name")) return;
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === "Enter" && !mod && !e.isComposing) { e.preventDefault(); add(false); }
    else if (e.key === "Tab" && !mod) { e.preventDefault(); indent(e.shiftKey ? -1 : 1); }
    else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); move(e.key === "ArrowUp" ? -1 : 1); }
    else if (e.key === "ArrowUp" && !e.altKey) { e.preventDefault(); input(cur - 1)?.focus(); }
    else if (e.key === "ArrowDown" && !e.altKey) { e.preventDefault(); input(cur + 1)?.focus(); }
    else if (e.key === "Delete" && mod) { e.preventDefault(); remove(); }
    else if (e.key === "Backspace" && !t.value && nodes.length > 1) { e.preventDefault(); rebuild(list => { list.splice(cur, 1); cur = Math.max(0, cur - 1); }, undefined, 9999); }
  });

  const life = new AbortController();
  const close = () => { life.abort(); back.remove(); opener?.focus?.(); };
  const cancel = () => {
    if (!leaving && JSON.stringify(result()) !== initial) {
      leaving = true;
      info.textContent = "Modifications non appliquées : Échap ou « Annuler » encore une fois pour les abandonner.";
      return;
    }
    close();
  };
  const submit = () => { if (ok.disabled) return; const out = result(); close(); opts.apply(out); };

  const actions: Record<string, () => void> = {
    folder: () => add(true), file: () => add(false),
    indent: () => indent(1), outdent: () => indent(-1), up: () => move(-1), down: () => move(1), remove,
    undo: () => history(undo, redo), redo: () => history(redo, undo),
    paste: () => {
      navigator.clipboard?.readText().then(t => { if (!importText(t)) info.textContent = "Rien à coller : copiez une liste de noms en retrait."; }, () => { info.textContent = "Collez avec Ctrl+V dans une ligne : le navigateur refuse l'accès au presse-papiers."; });
    },
    sample, ok: submit, cancel
  };

  for (const type of KEEP) root.addEventListener(type, e => e.stopPropagation());
  root.querySelector(".ae-rowbar")!.addEventListener("mousedown", e => e.preventDefault());
  const shortcut = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing) return;
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey, key = e.key.toLowerCase();
    if (e.key === "Escape") { e.preventDefault(); cancel(); }
    else if (e.key === "F5") { e.preventDefault(); submit(); }
    else if (mod && (key === "z" || key === "y")) { e.preventDefault(); actions[key === "y" || e.shiftKey ? "redo" : "undo"]!(); }
  };
  root.addEventListener("keydown", e => { e.stopPropagation(); shortcut(e); });
  addEventListener("keydown", e => {
    if (root.contains(e.target as Node)) return;
    e.stopImmediatePropagation();
    root.focus();
    shortcut(e);
  }, { capture: true, signal: life.signal });

  root.addEventListener("click", e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!b || b.disabled || b.closest(".tt-body")) return;
    const set = b.parentElement?.dataset.set;
    if (set === "theme") {
      p.theme = b.dataset.v === "light" ? "light" : "dark";
      b.parentElement!.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
      preview();
      return;
    }
    actions[b.dataset.do ?? ""]?.();
    input(cur)?.focus();
  });
  root.addEventListener("change", e => {
    const t = e.target as HTMLInputElement, set = t.dataset.set;
    if (set === "guides") p.guides = t.checked;
    else if (set === "row") { p.row = Math.max(3, Math.min(14, t.valueAsNumber || 5.4)); t.value = String(p.row); }
    else return;
    preview();
  });

  render(0);
  void fileTreeProps;
}
