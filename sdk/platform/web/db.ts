/**
 * Petite base IndexedDB de la version web. `mounts` : les volumes ouverts (les poignées de fichiers du navigateur s'y
 * enregistrent telles quelles, une autre fenêtre peut donc les reprendre). `files` : les fichiers gardés dans le
 * navigateur (données de l'application, et documents des navigateurs sans accès au disque).
 */

export type Store = "mounts" | "files";

let db: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  db ??= new Promise((res, rej) => {
    const r = indexedDB.open("fabric", 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("mounts", { keyPath: "id" });
      r.result.createObjectStore("files", { keyPath: "path" });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => { db = null; rej(new Error(`stockage du navigateur indisponible : ${r.error?.message ?? ""}`)); };
  });
  return db;
}

async function run<T>(store: Store, mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await open();
  return new Promise((res, rej) => {
    const tx = d.transaction(store, mode), r = op(tx.objectStore(store));
    // Réponse à la fin de la transaction : l'écriture est alors acquise.
    tx.oncomplete = () => res(r.result);
    tx.onerror = tx.onabort = () => rej(new Error(tx.error?.message ?? "stockage du navigateur : opération refusée"));
  });
}

export const dbGet = <T>(store: Store, key: string) => run(store, "readonly", s => s.get(key) as IDBRequest<T | undefined>);
export const dbAll = <T>(store: Store) => run(store, "readonly", s => s.getAll() as IDBRequest<T[]>);
export const dbKeys = (store: Store) => run(store, "readonly", s => s.getAllKeys()).then(k => k.map(String));
export const dbPut = (store: Store, value: object) => run(store, "readwrite", s => s.put(value)).then(() => undefined);
