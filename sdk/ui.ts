/**
 * Éléments d'interface communs à tous les outils : notifications (toasts) et fenêtres modales. Le style est injecté
 * une fois, avec un préfixe `fx-` pour ne jamais entrer en conflit avec le CSS d'un outil.
 */

import { leave } from "./motion.ts";

const CSS = `
.fx-toasts{position:fixed;right:14px;bottom:40px;display:flex;flex-direction:column;gap:8px;z-index:2147483000;max-width:min(440px,calc(100vw - 28px));pointer-events:none}
.fx-toast{pointer-events:auto;display:flex;align-items:flex-start;gap:10px;padding:9px 12px;border-radius:10px;background:var(--surface,#fff);color:var(--fg,#17171a);
  font:12px/1.45 var(--mono,Consolas,monospace);box-shadow:0 6px 24px rgba(0,0,0,.22);border-left:3px solid #6B7280}
.fx-toast.info{border-left-color:#3B82F6}.fx-toast.ok{border-left-color:#10B981}.fx-toast.warn{border-left-color:#F59E0B}.fx-toast.error{border-left-color:#EF4444}
.fx-toast .fx-msg{flex:1;white-space:pre-wrap;word-break:break-word}
.fx-toast button{font:inherit;font-weight:600;color:var(--fg,#17171a);background:transparent;border:1px solid var(--line2,#d9d9d5);border-radius:10px;padding:2px 8px;cursor:pointer;white-space:nowrap}
.fx-toast button:hover{background:var(--hover,#f0f0ee)}
.fx-toast .fx-x{border:0;color:var(--mut,#73737a);padding:0 2px}
.fx-back,.fx-gone{position:fixed;inset:0;background:rgba(17,24,39,.32);display:flex;align-items:center;justify-content:center;z-index:2147482000}
.fx-modal{background:var(--surface,#fff);color:var(--fg,#17171a);border:1px solid var(--sel,#b4472f);border-radius:10px;box-shadow:0 8px 24px rgba(15,23,42,.14);width:min(520px,calc(100vw - 40px));max-height:calc(100vh - 60px);
  display:flex;flex-direction:column;font:12px/1.5 var(--mono,Consolas,monospace)}
.fx-modal.wide{width:min(900px,calc(100vw - 40px))}
.fx-modal h2{margin:0;padding:14px 18px 6px;font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.06em;color:var(--mut,#73737a)}
.fx-modal .fx-body{padding:6px 18px 12px;overflow:auto;color:var(--fg,#17171a);white-space:pre-wrap}
.fx-modal .fx-detail{margin-top:8px;padding:8px 10px;background:var(--hover,#f0f0ee);border-radius:10px;font:11px/1.5 var(--mono,Consolas,monospace);color:var(--mut,#73737a);white-space:pre-wrap}
.fx-modal textarea{width:100%;height:60vh;box-sizing:border-box;font:11px/1.5 var(--mono,Consolas,monospace);background:var(--surface,#fff);color:var(--fg,#17171a);border:1px solid var(--line2,#d9d9d5);border-radius:10px;padding:8px;resize:none}
.fx-modal input[type=text]{width:100%;box-sizing:border-box;margin-top:6px;font:inherit;background:var(--surface,#fff);color:var(--fg,#17171a);border:1px solid var(--line2,#d9d9d5);border-radius:10px;padding:5px 8px}
.fx-actions{display:flex;justify-content:flex-end;gap:8px;padding:10px 18px 16px}
.fx-actions button,.fx-list button{font:inherit;border-radius:10px;padding:4px 12px;cursor:pointer;border:1px solid var(--line2,#d9d9d5);background:var(--surface,#fff);color:var(--fg,#17171a)}
.fx-actions button:hover{background:var(--hover,#f0f0ee)}
.fx-actions button.primary{background:var(--fg,#17171a);border-color:var(--fg,#17171a);color:var(--surface,#fff);font-weight:600}
.fx-actions button.danger{color:var(--danger,#b4342a)}
.fx-list{display:flex;flex-direction:column;gap:4px;padding:4px 18px 8px;overflow:auto}
.fx-list button{display:flex;flex-direction:column;align-items:flex-start;text-align:left;padding:7px 10px}
.fx-list button:hover,.fx-list button:focus-visible{background:var(--hover,#f0f0ee);box-shadow:inset 3px 0 0 var(--sel,#b4472f);outline:none}
.fx-list b{font-weight:600}.fx-list small{color:var(--mut,#73737a)}
`;

let styled = false;
function style(): void {
  if (styled) return;
  styled = true;
  const s = document.createElement("style");
  s.textContent = CSS;
  document.head.append(s);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

/* ---------- Notifications ---------- */

export type ToastKind = "info" | "ok" | "warn" | "error";
export interface ToastAction { label: string; run: () => void }
export interface ToastHandle { close(): void; update(message: string): void }

let host: HTMLElement | null = null;

/** Notification en bas à droite. Fermée seule après quelques secondes, sauf `sticky` ou si elle porte des actions. */
export function toast(message: string, opts: { kind?: ToastKind; actions?: ToastAction[]; sticky?: boolean; ms?: number; /** Sans ✕ : seules ses actions la ferment. */ pinned?: boolean } = {}): ToastHandle {
  style();
  if (!host || !host.isConnected) { host = el("div", { class: "fx-toasts" }); document.body.append(host); }
  const t = el("div", { class: `fx-toast ${opts.kind ?? "info"}`, role: "status" });
  const msg = el("div", { class: "fx-msg" }, message);
  t.append(msg);
  const close = () => leave(t, [{}, { opacity: 0, translate: "28px 0" }]);
  for (const a of opts.actions ?? []) {
    const b = el("button", {}, a.label);
    b.onclick = () => { close(); a.run(); };
    t.append(b);
  }
  const x = el("button", { class: "fx-x", title: "Fermer" }, "✕");
  x.onclick = close;
  if (!opts.pinned) t.append(x);
  host.append(t);
  const ms = opts.ms ?? (opts.kind === "error" ? 9000 : opts.actions?.length ? 12000 : 4500);
  if (!opts.sticky && !opts.pinned) setTimeout(close, ms);
  return { close, update: (m: string) => { msg.textContent = m; } };
}

/** Échec d'un enregistrement : dire quoi faire plutôt que l'erreur technique quand Fabric ne répond plus. */
export function saveFailed(e: unknown): void {
  // `fetch` sans serveur (npm start arrêté) : TypeError « Failed to fetch ». Les autres erreurs arrivent en texte.
  const gone = e instanceof TypeError && /fetch/i.test(e.message);
  toast(gone
    ? "Enregistrement impossible : Fabric ne répond plus. Ne ferme pas cette fenêtre, relance Fabric, puis refais Ctrl+S ici."
    : `Enregistrement impossible — ${(e as Error).message ?? e}`, { kind: "error", sticky: gone });
}

/* ---------- Fenêtres modales ---------- */

function modal(build: (box: HTMLElement, done: (v: string | null) => void) => void, wide = false): Promise<string | null> {
  style();
  return new Promise(resolve => {
    const back = el("div", { class: "fx-back" });
    const box = el("div", { class: `fx-modal${wide ? " wide" : ""}`, role: "dialog", "aria-modal": "true" });
    back.append(box);
    const prevFocus = document.activeElement as HTMLElement | null;
    const done = (v: string | null) => {
      // Fermée pour le reste de la page (qui cherche `.fx-back`), le temps de s'effacer.
      back.className = "fx-gone";
      leave(back, [{}, { opacity: 0 }], 110);
      removeEventListener("keydown", key, true);
      prevFocus?.focus?.();
      resolve(v);
    };
    // Capture : l'outil en dessous ne reçoit pas les touches pendant que la fenêtre est ouverte.
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(null); }
      else if (!box.contains(e.target as Node)) e.stopPropagation();
    };
    addEventListener("keydown", key, true);
    back.addEventListener("mousedown", e => { if (e.target === back) done(null); });
    build(box, done);
    document.body.append(back);
    (box.querySelector<HTMLElement>("[autofocus], button.primary, .fx-list button, button") ?? box).focus();
  });
}

export interface ChoiceButton { id: string; label: string; primary?: boolean; danger?: boolean }

/** Message avec plusieurs boutons ; renvoie l'id du bouton, ou null (Échap / clic à côté). */
export function choose(o: { title: string; message?: string; detail?: string; buttons: ChoiceButton[] }): Promise<string | null> {
  return modal((box, done) => {
    box.append(el("h2", {}, o.title));
    const body = el("div", { class: "fx-body" }, o.message ?? "");
    if (o.detail) body.append(el("div", { class: "fx-detail" }, o.detail));
    box.append(body);
    const row = el("div", { class: "fx-actions" });
    for (const b of o.buttons) {
      const btn = el("button", { class: [b.primary ? "primary" : "", b.danger ? "danger" : ""].join(" ").trim() }, b.label);
      btn.onclick = () => done(b.id);
      row.append(btn);
    }
    box.append(row);
  });
}

export const alertBox = (title: string, message: string, detail?: string) =>
  choose({ title, message, detail, buttons: [{ id: "ok", label: "OK", primary: true }] }).then(() => undefined);

/** Saisie d'une ligne ; renvoie le texte, ou null si annulé. */
export function ask(o: { title: string; message?: string; value?: string }): Promise<string | null> {
  return modal((box, done) => {
    box.append(el("h2", {}, o.title));
    const body = el("div", { class: "fx-body" }, o.message ?? "");
    const input = el("input", { type: "text", spellcheck: "false", autofocus: "" });
    input.value = o.value ?? "";
    // La touche s'arrête ici : sinon la page, fenêtre déjà fermée, la prendrait pour elle.
    input.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); done(input.value); } };
    body.append(input);
    box.append(body);
    const row = el("div", { class: "fx-actions" });
    const cancel = el("button", {}, "Annuler");
    cancel.onclick = () => done(null);
    const ok = el("button", { class: "primary" }, "OK");
    ok.onclick = () => done(input.value);
    row.append(cancel, ok);
    box.append(row);
  });
}

/** Liste de choix (modèles, outils…) ; renvoie l'id choisi ou null. */
export function pick(o: { title: string; items: { id: string; label: string; description?: string }[] }): Promise<string | null> {
  return modal((box, done) => {
    box.append(el("h2", {}, o.title));
    const list = el("div", { class: "fx-list" });
    for (const it of o.items) {
      const b = el("button");
      b.append(el("b", {}, it.label));
      if (it.description) b.append(el("small", {}, it.description));
      b.onclick = () => done(it.id);
      list.append(b);
    }
    box.append(list);
    const row = el("div", { class: "fx-actions" });
    const cancel = el("button", {}, "Annuler");
    cancel.onclick = () => done(null);
    row.append(cancel);
    box.append(row);
  });
}

/** Contenu quelconque avec un seul bouton ; `closed` dit si c'est lui qui a fermé (false : Échap, clic à côté, `close()`). */
export function showNode(title: string, content: Node, button = "Fermer"): { closed: Promise<boolean>; close(): void } {
  let close = () => {};
  const closed = modal((box, done) => {
    close = () => done(null);
    const body = el("div", { class: "fx-body" });
    body.append(content);
    const row = el("div", { class: "fx-actions" });
    const ok = el("button", { class: "primary" }, button);
    ok.onclick = () => done("ok");
    row.append(ok);
    box.append(el("h2", {}, title), body, row);
  }).then(v => v === "ok");
  return { closed, close: () => close() };
}

/** Texte en lecture seule (ex. JSON d'un document), avec un bouton Copier. */
export function showText(title: string, text: string): Promise<void> {
  return modal((box, done) => {
    box.append(el("h2", {}, title));
    const body = el("div", { class: "fx-body" });
    const ta = el("textarea", { readonly: "", spellcheck: "false" });
    ta.value = text;
    body.append(ta);
    box.append(body);
    const row = el("div", { class: "fx-actions" });
    const copy = el("button", {}, "Copier");
    copy.onclick = () => void navigator.clipboard.writeText(text).then(() => { copy.textContent = "Copié ✓"; });
    const ok = el("button", { class: "primary" }, "Fermer");
    ok.onclick = () => done(null);
    row.append(copy, ok);
    box.append(row);
  }, true).then(() => undefined);
}
