import { toolUrl, type OpenParams, type ToolManifest } from "./registry.ts";
import { navigate } from "./window.ts";

export * from "./registry.ts";

/**
 * Ouvre un outil dans la fenêtre courante : sur un fichier (`file`) ou pour une action (`action`, ex. « new »). Le
 * document en cours est d'abord proposé à l'enregistrement.
 */
export async function openTool(tool: ToolManifest, params: OpenParams = {}): Promise<void> {
  await navigate(toolUrl(tool, params), tool.window);
}
