import { desktop } from "./desktop.ts";
import { web } from "./web/index.ts";
import type { Platform } from "./types.ts";

/**
 * Choix au démarrage : `__TAURI_INTERNALS__` existe dans l'application Tauri et avec `npm start` (qui le simule) ;
 * sinon la page tourne seule dans un navigateur. La même construction (`dist/`) sert les deux cas.
 */
export const platform: Platform = "__TAURI_INTERNALS__" in globalThis ? desktop : web;
