/** La liste de tâches elle-même : lecture du fichier et opérations, sans interface ni accès au disque. */

export interface Task { id: string; text: string; done: boolean }
/** Tâche retirée et la place qu'elle occupait, pour la remettre. */
export interface Removed { task: Task; at: number }

/** Lève une erreur si le contenu n'est pas une liste de tâches : mieux vaut ne rien écrire que l'écraser. */
export function parse(json: string): Task[] {
  const data: unknown = JSON.parse(json);
  if (!Array.isArray(data) || !data.every(t => typeof t?.id === "string" && typeof t.text === "string" && typeof t.done === "boolean"))
    throw new Error("ce n'est pas une liste de tâches");
  return data as Task[];
}

export function add(list: Task[], text: string, id: string): Task[] {
  const clean = text.trim();
  return clean ? [...list, { id, text: clean, done: false }] : list;
}

export const toggle = (list: Task[], id: string): Task[] => list.map(t => (t.id === id ? { ...t, done: !t.done } : t));

/** Un texte vidé laisse la tâche telle qu'elle était. */
export const edit = (list: Task[], id: string, text: string): Task[] =>
  text.trim() ? list.map(t => (t.id === id ? { ...t, text: text.trim() } : t)) : list;

export function remove(list: Task[], ids: string[]): { list: Task[]; removed: Removed[] } {
  const removed = list.flatMap((task, at) => (ids.includes(task.id) ? [{ task, at }] : []));
  return { list: list.filter(t => !ids.includes(t.id)), removed };
}

export function restore(list: Task[], removed: Removed[]): Task[] {
  const out = [...list];
  for (const { task, at } of removed) if (!out.some(t => t.id === task.id)) out.splice(at, 0, task);
  return out;
}

/** Ordre d'affichage : à faire d'abord, terminées ensuite, chacun dans l'ordre de saisie. */
export const ordered = (list: Task[]): Task[] => [...list.filter(t => !t.done), ...list.filter(t => t.done)];
