/**
 * Menu contextuel minimal (les boîtes `confirm`/`prompt` sont indisponibles dans une webview VS Code).
 * Un seul menu ouvert à la fois ; Échap, un clic ailleurs ou le défilement le ferment.
 */
export interface MenuItem {
  label: string;
  hint?: string;
  /** Icône SVG (balisage interne à SPEC, jamais issu du document). */
  icon?: string;
  /** Élément coché (outil actif). */
  checked?: boolean;
  /** Mots supplémentaires pour la recherche. */
  keywords?: string;
  /** Montrée seulement quand on la cherche (elle est déjà dans un sous-menu). */
  searchOnly?: boolean;
  danger?: boolean;
  disabled?: boolean;
  /** Croix à droite de l'entrée (ou Suppr quand elle a le focus). */
  remove?(): void;
  /** Sous-menu : ouvert au survol ou au clic (run est alors ignoré). */
  items?: (MenuItem | "-")[];
  run(): void;
}

let open: HTMLElement | null = null;
let child: HTMLElement | null = null;

function closeChild(): void {
  child?.remove();
  child = null;
}

export function closeMenu(): boolean {
  if (!open) return false;
  closeChild();
  open.remove();
  open = null;
  return true;
}

/** Remplit un menu (principal ou sous-menu) avec ses entrées. */
function fill(m: HTMLElement, items: (MenuItem | "-")[], sub: boolean): void {
  for (const it of items) {
    if (it === "-") { m.append(document.createElement("hr")); continue; }
    const b = document.createElement("button");
    b.setAttribute("role", "menuitem");
    b.disabled = !!it.disabled || (!!it.items && !it.items.some(x => x !== "-" && !x.disabled));
    if (it.danger) b.classList.add("danger");
    if (it.checked) b.classList.add("checked");
    b.innerHTML = `${it.icon ? `<i class="mi">${it.icon}</i>` : ""}<span></span>${it.items ? `<kbd>▸</kbd>` : it.hint ? `<kbd></kbd>` : ""}`;
    b.querySelector("span")!.textContent = it.label;
    if (it.hint && !it.items) b.querySelector("kbd")!.textContent = it.hint;
    if (it.remove) {
      const x = Object.assign(document.createElement("i"), { className: "mx", textContent: "×", title: `Supprimer « ${it.label} » (Suppr)` });
      const drop = (e: Event) => { e.stopPropagation(); e.preventDefault(); closeMenu(); it.remove!(); };
      x.addEventListener("click", drop);
      b.addEventListener("keydown", e => { if (e.key === "Delete") drop(e); });
      b.append(x);
    }
    if (it.items) {
      const show = () => {
        if (child?.dataset.of === it.label) return;
        closeChild();
        const c = document.createElement("div");
        c.className = "ctxmenu sub";
        c.dataset.of = it.label;
        c.setAttribute("role", "menu");
        fill(c, it.items!, true);
        document.body.append(c);
        const r = b.getBoundingClientRect(), cr = { width: c.offsetWidth, height: c.offsetHeight }; // sans l'échelle de l'animation d'ouverture
        const left = r.right + cr.width + 4 <= innerWidth ? r.right - 2 : r.left - cr.width + 2;
        c.style.left = `${Math.max(4, left)}px`;
        c.style.top = `${Math.max(4, Math.min(r.top - 4, innerHeight - cr.height - 4))}px`;
        child = c;
      };
      b.addEventListener("pointerenter", show);
      b.addEventListener("click", () => { show(); (child?.querySelector("button:not(:disabled)") as HTMLElement | null)?.focus(); });
    } else {
      if (!sub) b.addEventListener("pointerenter", closeChild);
      b.addEventListener("click", () => { closeMenu(); it.run(); });
    }
    if (it.searchOnly) { b.hidden = true; b.dataset.searchOnly = "1"; }
    b.dataset.find = fold(`${it.label} ${it.keywords ?? ""} ${it.hint ?? ""}`);
    m.append(b);
  }
}

/** Sans accents ni casse : « memoire » trouve « Mémoire ». */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function showMenu(x: number, y: number, items: (MenuItem | "-")[], opts: { search?: string; typedOnly?: boolean; /** Entrée déduite de la saisie entière, en tête de liste. */ phrase?(text: string): MenuItem | null; /** Fréquence d'usage d'une entrée : départage, et propose d'emblée les plus utilisées. */ used?(label: string): number } = {}): void {
  closeMenu();
  const m = document.createElement("div");
  m.className = "ctxmenu";
  m.setAttribute("role", "menu");
  let input: HTMLInputElement | null = null;
  if (opts.search !== undefined) {
    // Champ de recherche : filtre les entrées ; Entrée choisit la première visible.
    input = Object.assign(document.createElement("input"), { type: "search", placeholder: opts.search, className: "msearch", spellcheck: false });
    m.append(input);
  }
  fill(m, items, false);
  const none = Object.assign(document.createElement("p"), { className: "mnone", textContent: "Aucun résultat", hidden: true });
  const initial = [...m.children].filter(el => el !== input); // le champ ne bouge pas : le déplacer lui ferait perdre le curseur
  // `typedOnly` : seul le champ s'affiche tant qu'on n'a rien tapé.
  const idle = (words: string[]) => !!opts.typedOnly && !words.length;
  const label = (el: Element) => el.querySelector("span")?.textContent ?? "", used = (el: Element) => (el instanceof HTMLButtonElement ? opts.used?.(label(el)) ?? 0 : 0);
  // Champ vide : les ajouts les plus fréquents, prêts à reprendre d'un Entrée.
  const habits = new Set(initial.filter(el => used(el) > 0).sort((a, b) => used(b) - used(a)).slice(0, 6));
  if (opts.typedOnly) { for (const el of initial) (el as HTMLElement).hidden = !habits.has(el); m.append(...habits, ...initial.filter(el => !habits.has(el))); }
  let phrase: HTMLElement | null = null;
  if (input) m.append(none);
  input?.addEventListener("input", () => {
    closeChild();
    const words = fold(input!.value).split(/\s+/).filter(Boolean);
    // Les noms qui commencent par la saisie passent devant (Entrée prend le premier) ; saisie vide : ordre d'origine.
    const rank = (el: Element) => {
      if (!(el instanceof HTMLButtonElement) || !words.length) return 0;
      const name = fold(el.querySelector("span")!.textContent!), q = words.join(" ");
      return name === q ? 0 : name.startsWith(q) ? 1 : el.dataset.searchOnly ? 4 : ` ${name}`.includes(` ${words[0]}`) ? 2 : ` ${el.dataset.find}`.includes(` ${words[0]}`) ? 3 : 4;
    };
    phrase?.remove();
    phrase = null;
    const said = opts.phrase?.(input!.value);
    m.append(...[...initial].sort((a, b) => rank(a) - rank(b) || used(b) - used(a)));
    for (const el of initial) {
      if (el instanceof HTMLButtonElement) el.hidden = (idle(words) && !habits.has(el)) || (!words.length && !!el.dataset.searchOnly) || !words.every(w => el.dataset.find!.includes(w));
      else if (el instanceof HTMLHRElement) el.hidden = idle(words) || words.length > 0;
    }
    if (said) {
      const box = document.createElement("div");
      fill(box, [said], false);
      phrase = box.firstElementChild as HTMLElement;
      input!.after(phrase);
    }
    none.hidden = !words.length || !!phrase || initial.some(el => el instanceof HTMLButtonElement && !el.hidden);
  });
  input?.addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
    (m.querySelector("button:not(:disabled):not([hidden])") as HTMLButtonElement | null)?.click();
    e.preventDefault();
  });
  document.body.append(m);
  const r = { width: m.offsetWidth, height: m.offsetHeight }; // sans l'échelle de l'animation d'ouverture
  m.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
  m.style.top = `${Math.max(4, Math.min(y, innerHeight - (opts.typedOnly ? innerHeight * 0.4 : r.height) - 4))}px`;
  if (opts.typedOnly) m.style.maxHeight = "40vh";
  open = m;
  ((input ?? m.querySelector("button:not(:disabled)")) as HTMLElement | null)?.focus();
}

addEventListener("pointerdown", e => { if (open && !open.contains(e.target as Node) && !child?.contains(e.target as Node)) closeMenu(); }, true);
addEventListener("keydown", e => {
  if (!open) return;
  if (e.key === "Escape") { closeMenu(); e.stopPropagation(); e.preventDefault(); return; }
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    const host = child?.contains(document.activeElement) ? child : open;
    const btns = [...host.querySelectorAll<HTMLButtonElement>("button:not(:disabled):not([hidden])")];
    const i = btns.indexOf(document.activeElement as HTMLButtonElement);
    btns[(i + (e.key === "ArrowDown" ? 1 : btns.length - 1)) % btns.length]?.focus();
    e.preventDefault();
    e.stopPropagation();
  }
}, true);
addEventListener("blur", () => closeMenu());
