import { validateTiming } from "../timing/timing.ts";
import { validateAsmPipe } from "../asmpipe/asmpipe.ts";
import { validateFileTree } from "../filetree/filetree.ts";
import { validateBitfield } from "../bitfield/bitfield.ts";
import { validatePlot } from "../plot/plot.ts";
import { validateImage } from "../images/image.ts";
import { CURRENT_VERSION, FORMAT, type SpecDocument } from "./types.ts";
import { validateRichText } from "../text/richtext.ts";
import { validateShape } from "../shapes/shapes.ts";
import { validateBlock } from "../blocks/blocks.ts";
import { validateConnector } from "../connectors/connectors.ts";
import { validateState } from "../fsm/fsm.ts";
import { validateTable } from "../tables/tables.ts";
import { validateComponent, validateInstance } from "../library/library.ts";
import { validateCode } from "../code/code.ts";
import { validateMath } from "../math/math.ts";
import { validateCaption, validateToc } from "../docs/docfields.ts";

/**
 * Validation structurelle d'un document de la version courante (après migration).
 * Retourne la liste des erreurs, chacune préfixée par son chemin JSON ; liste vide = document valide.
 * Le validateur n'accepte jamais un document « à peu près » correct : un document refusé ouvre l'éditeur verrouillé,
 * ce qui garantit qu'on n'écrase jamais un fichier qu'on ne comprend pas.
 */
export function validateDocument(x: unknown): string[] {
  const v = new Checker();
  v.document(x);
  return v.errors;
}

export function isValidDocument(x: unknown): x is SpecDocument {
  return validateDocument(x).length === 0;
}

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);

const PAGE_FORMATS = ["A3", "A4", "A5", "Letter", "custom"];
const ORIENTATIONS = ["portrait", "landscape"];
const PAGE_KINDS = ["page", "board", "master"];
/** Taille maximale d'une page ou d'une planche (10 m) : au-delà, c'est une erreur de saisie. */
const MAX_MM = 10_000;

class Checker {
  errors: string[] = [];

  private err(path: string, msg: string): false {
    this.errors.push(`${path} : ${msg}`);
    return false;
  }

  private obj(x: unknown, path: string): x is Obj {
    return isObj(x) || this.err(path, "objet attendu");
  }

  private str(o: Obj, k: string, path: string, nonEmpty = false): void {
    const s = o[k];
    if (typeof s !== "string") this.err(`${path}.${k}`, "texte attendu");
    else if (nonEmpty && !s) this.err(`${path}.${k}`, "ne doit pas être vide");
  }

  private bool(o: Obj, k: string, path: string): void {
    if (typeof o[k] !== "boolean") this.err(`${path}.${k}`, "booléen attendu");
  }

  private num(o: Obj, k: string, path: string, min = -Infinity, max = Infinity): void {
    const n = o[k];
    if (typeof n !== "number" || !Number.isFinite(n)) this.err(`${path}.${k}`, "nombre fini attendu");
    else if (n < min || n > max) this.err(`${path}.${k}`, `doit être entre ${min} et ${max}`);
  }

  private oneOf(o: Obj, k: string, path: string, allowed: string[]): void {
    if (!allowed.includes(o[k] as string)) this.err(`${path}.${k}`, `valeur attendue parmi ${allowed.join(", ")}`);
  }

  private margins(o: Obj, k: string, path: string): void {
    const m = o[k];
    if (!Array.isArray(m) || m.length !== 4 || !m.every(n => typeof n === "number" && Number.isFinite(n) && n >= 0)) {
      this.err(`${path}.${k}`, "quatre nombres positifs attendus [haut, droite, bas, gauche]");
    }
  }

  private map(o: Obj, k: string, path: string): Obj | null {
    return this.obj(o[k], `${path}.${k}`) ? (o[k] as Obj) : null;
  }

  document(x: unknown): void {
    if (!this.obj(x, "$")) return;
    if (x.format !== FORMAT) this.err("$.format", `"${FORMAT}" attendu`);
    if (x.version !== CURRENT_VERSION) this.err("$.version", `${CURRENT_VERSION} attendu`);

    if (this.obj(x.meta, "$.meta")) {
      for (const k of ["title", "author", "created", "modified"]) this.str(x.meta, k, "$.meta");
      // Polices du document (facultatif) : noms de familles, les défauts embarqués sinon.
      const cf = (x.meta as Obj).fields;
      if (cf !== undefined && (!cf || typeof cf !== "object" || Array.isArray(cf) || Object.entries(cf as Obj).some(([k, v]) => !/^[A-Za-z_][\w-]{0,40}$/.test(k) || typeof v !== "string" || v.length > 500)))
        this.err("$.meta.fields", "champs { nom: valeur } attendus (nom : lettres, chiffres, _ ou -)");
      const f = x.meta.fonts;
      if (f !== undefined && this.obj(f, "$.meta.fonts")) {
        for (const k of ["sans", "mono"]) {
          if ((f as Obj)[k] !== undefined && (typeof (f as Obj)[k] !== "string" || ((f as Obj)[k] as string).length > 200)) this.err(`$.meta.fonts.${k}`, "nom de famille attendu");
        }
        const e = (f as Obj).extra;
        if (e !== undefined && (!Array.isArray(e) || e.length > 3 || !e.every(v => typeof v === "string" && v.length <= 200))) this.err("$.meta.fonts.extra", "3 noms de famille au plus");
      }
    }

    if (this.obj(x.settings, "$.settings")) {
      const s = x.settings;
      if (s.units !== "mm") this.err("$.settings.units", '"mm" attendu');
      if (this.obj(s.grid, "$.settings.grid")) {
        this.num(s.grid, "size", "$.settings.grid", 0.1, 100);
        this.num(s.grid, "subdivisions", "$.settings.grid", 1, 20);
        this.bool(s.grid, "snap", "$.settings.grid");
        this.bool(s.grid, "visible", "$.settings.grid");
      }
      if (this.obj(s.defaultPage, "$.settings.defaultPage")) {
        this.oneOf(s.defaultPage, "size", "$.settings.defaultPage", PAGE_FORMATS);
        this.oneOf(s.defaultPage, "orientation", "$.settings.defaultPage", ORIENTATIONS);
        this.margins(s.defaultPage, "margins", "$.settings.defaultPage");
        const cs = s.defaultPage.customSize;
        if (s.defaultPage.size === "custom" && !isObj(cs)) this.err("$.settings.defaultPage.customSize", "dimensions attendues pour un format personnalisé");
        if (isObj(cs)) {
          this.num(cs, "w", "$.settings.defaultPage.customSize", 1, MAX_MM);
          this.num(cs, "h", "$.settings.defaultPage.customSize", 1, MAX_MM);
        }
      }
    }

    this.map(x, "styles", "$");
    const components = this.map(x, "components", "$");
    // Copies des définitions de composants utilisées par le document (clé « id@version »).
    if (components) for (const [key, d] of Object.entries(components)) {
      const errs = validateComponent(d, `$.components.${key}`);
      this.errors.push(...errs);
      const c = d as { id?: string; version?: number };
      if (!errs.length && key !== `${c.id}@${c.version}`) this.err(`$.components.${key}`, `clé attendue « ${c.id}@${c.version} »`);
    }
    const objects = this.map(x, "objects", "$");
    const groups = this.map(x, "groups", "$");
    const assets = this.map(x, "assets", "$");

    // Pages
    const pageIds = new Set<string>();
    const placed = new Map<string, string>(); // id d'objet → id de la page dont l'ordre le contient
    if (!Array.isArray(x.pages)) this.err("$.pages", "liste attendue");
    else {
      if (x.pages.length === 0) this.err("$.pages", "le document doit contenir au moins une page");
      x.pages.forEach((p, i) => {
        const path = `$.pages[${i}]`;
        if (!this.obj(p, path)) return;
        this.str(p, "id", path, true);
        if (typeof p.id === "string") {
          if (pageIds.has(p.id)) this.err(`${path}.id`, `id de page en double "${p.id}"`);
          pageIds.add(p.id);
        }
        this.str(p, "name", path);
        this.oneOf(p, "kind", path, PAGE_KINDS);
        this.oneOf(p, "format", path, PAGE_FORMATS);
        this.oneOf(p, "orientation", path, ORIENTATIONS);
        if (this.obj(p.size, `${path}.size`)) {
          this.num(p.size, "w", `${path}.size`, 1, MAX_MM);
          this.num(p.size, "h", `${path}.size`, 1, MAX_MM);
        }
        this.margins(p, "margins", path);
        if (isObj(p.size) && Array.isArray(p.margins) && p.margins.length === 4) {
          const [t, r, b, l] = p.margins as number[];
          if ((t! + b!) >= (p.size.h as number) || (l! + r!) >= (p.size.w as number)) this.err(`${path}.margins`, "les marges ne laissent aucune zone utile");
        }
        if (!Array.isArray(p.order)) this.err(`${path}.order`, "liste attendue");
        else p.order.forEach((id, j) => {
          const op = `${path}.order[${j}]`;
          if (typeof id !== "string") return void this.err(op, "id attendu");
          if (placed.has(id)) return void this.err(op, `objet "${id}" présent plusieurs fois dans les ordres d'empilement`);
          placed.set(id, String(p.id));
          if (objects && !(id in objects)) this.err(op, `objet "${id}" inexistant`);
        });
      });
    }

    // Pages modèles : une page ne peut utiliser qu'une page modèle existante (et une page modèle n'en utilise pas).
    if (Array.isArray(x.pages)) x.pages.forEach((p: Record<string, unknown>, i: number) => {
      if (!isObj(p) || p.master === undefined) return;
      const m = (x.pages as Record<string, unknown>[]).find(q => isObj(q) && q.id === p.master);
      if (typeof p.master !== "string" || !m || m.kind !== "master" || p.kind === "master") this.err(`$.pages[${i}].master`, "page modèle inexistante");
    });
    // Pages de suite d'un tableau (J12) : le tableau peut avoir disparu (la page est alors libérée au chargement).
    if (Array.isArray(x.pages)) x.pages.forEach((p: Record<string, unknown>, i: number) => {
      if (isObj(p) && p.continues !== undefined && (typeof p.continues !== "string" || p.kind === "master")) this.err(`$.pages[${i}].continues`, "id de tableau attendu");
    });

    // Objets
    if (objects) for (const [key, o] of Object.entries(objects)) {
      const path = `$.objects.${key}`;
      if (!this.obj(o, path)) continue;
      if (o.id !== key) this.err(`${path}.id`, "doit être égal à sa clé");
      this.str(o, "type", path, true);
      if (typeof o.page !== "string" || !pageIds.has(o.page)) this.err(`${path}.page`, "page inexistante");
      else if (placed.get(key) !== o.page) this.err(path, `absent de l'ordre d'empilement de sa page "${o.page}"`);
      for (const k of ["x", "y"]) this.num(o, k, path);
      for (const k of ["w", "h"]) this.num(o, k, path, 0);
      this.num(o, "rot", path, -360, 360);
      this.bool(o, "locked", path);
      this.bool(o, "hidden", path);
      if (o.group !== null && (typeof o.group !== "string" || !groups || !(o.group in groups))) this.err(`${path}.group`, "groupe inexistant");
      const props = this.map(o, "props", path);
      this.map(o, "style", path);
      if (o.type === "text" && props && props.content !== undefined) this.errors.push(...validateRichText(props.content, `${path}.props.content`));
      if (o.type === "shape" && props && isObj(o.style)) this.errors.push(...validateShape({ props, style: o.style }, path));
      if (o.type === "block" && props && isObj(o.style)) this.errors.push(...validateBlock({ props, style: o.style }, path));
      if (o.type === "connector" && props && isObj(o.style)) this.errors.push(...validateConnector({ props, style: o.style }, path, objects));
      if (o.type === "caption" && props) this.errors.push(...validateCaption({ props }, path));
      if (o.type === "toc" && props) this.errors.push(...validateToc({ props }, path));
      if (o.type === "code" && props) this.errors.push(...validateCode({ props }, path));
      if (o.type === "timing" && props) this.errors.push(...validateTiming({ props }, path));
      if (o.type === "asmpipe" && props) this.errors.push(...validateAsmPipe({ props }, path));
      if (o.type === "filetree" && props) this.errors.push(...validateFileTree({ props }, path));
      if (o.type === "bitfield" && props) this.errors.push(...validateBitfield({ props }, path));
      if (o.type === "image" && props) this.errors.push(...validateImage({ props }, path, assets ?? null));
      if (o.type === "plot" && props) this.errors.push(...validatePlot({ props }, path));
      if (o.type === "math" && props) this.errors.push(...validateMath({ props }, path));
      if (o.type === "instance" && props) this.errors.push(...validateInstance({ props }, path, components ?? {}));
      if (o.type === "block" && props && props.component !== undefined && (typeof props.component !== "string" || !components || !(props.component in components))) this.err(`${path}.props.component`, "composant absent de « components »");
      if (o.type === "table" && props && isObj(o.style)) this.errors.push(...validateTable({ props, style: o.style }, path));
      if (o.type === "state" && props && isObj(o.style)) this.errors.push(...validateState({ props, style: o.style, w: o.w as number, h: o.h as number }, path));
    }

    // Groupes
    if (groups) for (const [key, g] of Object.entries(groups)) {
      const path = `$.groups.${key}`;
      if (!this.obj(g, path)) continue;
      if (g.id !== key) this.err(`${path}.id`, "doit être égal à sa clé");
      this.bool(g, "locked", path);
      if (!Array.isArray(g.members) || g.members.length < 2) this.err(`${path}.members`, "au moins deux membres attendus");
      else g.members.forEach((m, j) => {
        const member = typeof m === "string" && objects ? objects[m] : undefined;
        if (!isObj(member)) this.err(`${path}.members[${j}]`, `objet "${String(m)}" inexistant`);
        else if (member.group !== key) this.err(`${path}.members[${j}]`, `l'objet "${String(m)}" ne référence pas ce groupe`);
      });
    }

    // Ressources
    if (assets) for (const [key, a] of Object.entries(assets)) {
      const path = `$.assets.${key}`;
      if (!this.obj(a, path)) continue;
      if (a.id !== key) this.err(`${path}.id`, "doit être égal à sa clé");
      this.str(a, "mime", path, true);
      this.str(a, "path", path, true);
      if (typeof a.path === "string" && (a.path.startsWith("/") || /^[a-z]:/i.test(a.path) || a.path.split(/[\\/]/).includes(".."))) {
        this.err(`${path}.path`, "chemin relatif au document attendu, sans « .. »");
      }
    }
  }
}
