import type { Id, SpecDocument, SpecObject } from "../model/types.ts";
import { createDocument } from "../model/document.ts";
import { newId } from "../model/ids.ts";
import { insertPage, renamePage } from "../model/pageOps.ts";
import type { FontSet } from "../text/fonts.ts";
import type { RtDoc } from "../text/richtext.ts";
import { layoutTextObject } from "../scene/scene.ts";
import { blockProps } from "../blocks/blocks.ts";
import { createBlock } from "../blocks/catalog.ts";
import { createConnector, createTransition, relayoutConnectors } from "../connectors/connectors.ts";
import { createState } from "../fsm/fsm.ts";
import { TABLE_TEMPLATES, createTable } from "../tables/tables.ts";
import { fromMarkdown } from "../text/markdown.ts";
import { addMaster, setMaster } from "../docs/docfields.ts";

/**
 * Modèles de documents (conception §2.8) : un document déjà structuré, à compléter. Ils sont construits avec les
 * mêmes fonctions que l'éditeur (blocs, fils, états, tableaux) : rien n'est figé dans un fichier à maintenir.
 */
export interface DocumentTemplate {
  id: string;
  label: string;
  description: string;
  fileName: string;
  build(title: string, fonts: FontSet): SpecDocument;
}

const p = (text: string): RtDoc["content"][number] => ({ type: "paragraph", content: [{ type: "text", text }] }) as RtDoc["content"][number];
const h = (level: 1 | 2, text: string): RtDoc["content"][number] => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] }) as RtDoc["content"][number];

function builder(doc: SpecDocument, fonts: FontSet) {
  const put = (page: Id, o: SpecObject) => { o.page = page; doc.objects[o.id] = o; doc.pages.find(x => x.id === page)!.order.push(o.id); return o; };
  return {
    text(page: Id, x: number, y: number, w: number, blocks: RtDoc["content"]): SpecObject {
      const o: SpecObject = { id: newId("o"), page, type: "text", x, y, w, h: 0, rot: 0, locked: false, hidden: false, group: null, props: { content: { type: "doc", content: blocks } }, style: {} };
      o.h = layoutTextObject(o, fonts).height;
      return put(page, o);
    },
    block(page: Id, preset: string, x: number, y: number, title?: string): SpecObject {
      const o = createBlock(preset, page, x, y, fonts, { doc });
      if (title) o.props = { ...o.props, title };
      return put(page, o);
    },
    wire(page: Id, a: SpecObject, pa: string, b: SpecObject, pb: string, label?: string): void {
      const port = (o: SpecObject, n: string) => blockProps(o).ports.find(x => x.name === n)!.id;
      const c = createConnector(doc, newId("o"), page, { obj: a.id, port: port(a, pa) }, { obj: b.id, port: port(b, pb) });
      if (label) c.props = { ...c.props, label };
      put(page, c);
    },
    table(page: Id, tpl: string, x: number, y: number): SpecObject {
      return put(page, createTable(page, x, y, TABLE_TEMPLATES.find(t => t.id === tpl)!.props, fonts));
    },
    put
  };
}

/** Document de cours : un texte qui coule sur les pages (modèle numéroté), écrit en Markdown. */
function course(title: string, fonts: FontSet, md: (date: string) => string): SpecDocument {
  const doc = createDocument(title), b = builder(doc, fonts), page = doc.pages[0]!;
  const today = new Date().toISOString().slice(0, 10);
  const o = b.text(page.id, page.margins[3], page.margins[0], page.size.w - page.margins[1] - page.margins[3], fromMarkdown(md(today)).content);
  o.props = { ...o.props, flow: true };
  setMaster(doc, [page.id], addMaster(doc, page).id);
  return doc;
}

export const DOCUMENT_TEMPLATES: DocumentTemplate[] = [
  {
    id: "cours", label: "Cours (séance)", fileName: "cours",
    description: "Texte qui coule sur les pages : plan, définitions, théorèmes, exemples, à retenir",
    build: (title, fonts) => course(title, fonts, date => `# ${title}

Séance du ${date} — Enseignant : …

## Objectifs

- Ce que je dois savoir faire à la fin de la séance

::: definition Notion
Énoncé de la définition. Tapez « / » pour d'autres blocs, $x^2$ pour une formule.
:::

## Développement

Notes de cours.

::: example
Un exemple.
:::

::: key
Ce qu'il faut retenir de cette séance.
:::
`)
  },
  {
    id: "td", label: "TD / exercices", fileName: "td",
    description: "Énoncés et corrections par exercice",
    build: (title, fonts) => course(title, fonts, date => `# ${title}

TD du ${date}

::: exercise Exercice 1
Énoncé.
:::

## Correction

Étapes de la solution.

::: remark
Piège à éviter.
:::

::: exercise Exercice 2
Énoncé.
:::
`)
  },
  {
    id: "fiche", label: "Fiche de révision", fileName: "fiche_revision",
    description: "Une page : l'essentiel d'un chapitre",
    build: (title, fonts) => course(title, fonts, date => `# Fiche — ${title}

Mise à jour le ${date}

## Définitions

::: definition Terme
Définition courte.
:::

## Formules et propriétés

::: property
Propriété ou formule : $E = mc^2$
:::

## À retenir

::: key
Les trois idées à connaître pour l'examen.
:::
`)
  },

  {
    id: "module", label: "Fiche de module", fileName: "fiche_module",
    description: "Description, schéma d'interface, entrées / sorties, carte de registres",
    build(title, fonts) {
      const doc = createDocument(title), b = builder(doc, fonts), pg = doc.pages[0]!.id;
      renamePage(doc, pg, "Fiche");
      const t = b.text(pg, 15, 15, 180, [h(1, `Module ${title}`), p("Rôle du module en une ou deux phrases : ce qu'il reçoit, ce qu'il produit, ses contraintes principales.")]);
      let y = t.y + t.h + 8;
      b.text(pg, 15, y, 180, [h(2, "Interface")]);
      y += 10;
      const din = b.block(pg, "input", 20, y + 10), m = b.block(pg, "custom", 70, y, title), dout = b.block(pg, "output", 140, y + 10);
      b.wire(pg, din, "y", m, "in");
      b.wire(pg, m, "out", dout, "a");
      y += 40;
      b.text(pg, 15, y, 180, [h(2, "Entrées / sorties")]);
      const io = b.table(pg, "io", 15, y + 10);
      y = io.y + io.h + 10;
      b.text(pg, 15, y, 180, [h(2, "Registres")]);
      b.table(pg, "regmap", 15, y + 10);
      relayoutConnectors(doc);
      return doc;
    }
  },
  {
    id: "architecture", label: "Rapport d'architecture", fileName: "architecture",
    description: "Contexte, schéma bloc d'un système (processeur, mémoire, interface), historique des révisions",
    build(title, fonts) {
      const doc = createDocument(title), b = builder(doc, fonts);
      const p1 = doc.pages[0]!.id;
      renamePage(doc, p1, "Contexte");
      b.text(p1, 15, 15, 180, [h(1, title), h(2, "Contexte"), p("Objectif du système, environnement, contraintes (fréquence, surface, consommation)."), h(2, "Choix d'architecture"), p("Découpage en blocs et justification des choix.")]);
      const p2 = insertPage(doc, 1).id;
      renamePage(doc, p2, "Architecture");
      b.text(p2, 15, 15, 180, [h(2, "Schéma bloc")]);
      const cpu = b.block(p2, "processor", 20, 35), ram = b.block(p2, "ram", 110, 30), itf = b.block(p2, "custom", 110, 90, "Interface");
      b.wire(p2, cpu, "mem", ram, "din", "bus mémoire");
      b.wire(p2, cpu, "dbg", itf, "in");
      const p3 = insertPage(doc, 2).id;
      renamePage(doc, p3, "Révisions");
      b.text(p3, 15, 15, 180, [h(2, "Historique des révisions")]);
      b.table(p3, "revisions", 15, 27);
      relayoutConnectors(doc);
      return doc;
    }
  },
  {
    id: "fsm", label: "Spécification de machine à états", fileName: "spec_fsm",
    description: "Description, diagramme d'états avec transitions, tableau des sorties",
    build(title, fonts) {
      const doc = createDocument(title), b = builder(doc, fonts), pg = doc.pages[0]!.id;
      renamePage(doc, pg, "FSM");
      const t = b.text(pg, 15, 15, 180, [h(1, `Machine à états — ${title}`), p("Rôle de la machine, signaux d'entrée et de sortie, comportement au reset.")]);
      const cy = t.y + t.h + 30;
      const idle = b.put(pg, createState(doc, pg, 50, cy, fonts)), run = b.put(pg, createState(doc, pg, 110, cy, fonts)), done = b.put(pg, createState(doc, pg, 170, cy, fonts, { final: true }));
      idle.props = { ...idle.props, name: "IDLE" };
      run.props = { ...run.props, name: "RUN", outputs: "busy" };
      done.props = { ...done.props, name: "DONE" };
      for (const [a, z, l] of [[idle, run, "start"], [run, done, "fin"], [run, run, "!fin"], [done, idle, "ack"]] as const) {
        b.put(pg, createTransition(doc, newId("o"), pg, a.id, z.id, l));
      }
      b.text(pg, 15, cy + 35, 180, [h(2, "Sorties par état")]);
      b.table(pg, "io", 15, cy + 47);
      relayoutConnectors(doc);
      return doc;
    }
  }
];
