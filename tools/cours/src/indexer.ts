import { add, isPdf, keyOf, missing, type Index } from "../../../sdk/pdf-index.ts";
import { texts } from "../../../sdk/pdf.ts";

/** Lit le texte des PDF nouveaux ou changés, une seule fenêtre à la fois. `tell` : combien il en reste. */
export async function update(files: string[], tell: (left: number) => void = () => {}): Promise<void> {
  await navigator.locks.request("fabric:pdf-lecture", { ifAvailable: true }, async mine => {
    if (!mine) return;
    const todo = await missing([...new Map(files.filter(isPdf).map(f => [keyOf(f), f])).values()]);
    let batch: Index = {}, since = Date.now(), left = todo.length;
    const flush = async () => { const b = batch; batch = {}; since = Date.now(); if (Object.keys(b).length) await add(b); };
    tell(left);
    for (const { file, at } of todo) {
      // Illisible ou protégé : noté vide, pour ne pas le relire à chaque fois.
      batch[keyOf(file)] = { at, pages: await texts(file).catch(() => []) };
      tell(--left);
      if (Date.now() - since > 4000) await flush();
    }
    await flush();
  });
}
