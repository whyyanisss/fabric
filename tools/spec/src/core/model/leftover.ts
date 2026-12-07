/**
 * Document abîmé « JSON complet suivi d'un reste d'une version plus longue » (observé avec l'extension VS Code : un
 * remplacement du texte entier qui s'arrête avant la fin). Renvoie la longueur à garder (le document et son saut de
 * ligne), ou null s'il n'y a rien à retirer ou si le début n'est pas lui-même un objet JSON complet.
 */
export function leftoverStart(text: string): number | null {
  let depth = 0, inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === "\"") inString = false;
    } else if (c === "\"") inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) {
      const end = i + 1;
      if (!text.slice(end).trim()) return null;
      try { JSON.parse(text.slice(0, end)); } catch { return null; }
      return text[end] === "\n" ? end + 1 : end;
    }
  }
  return null;
}
