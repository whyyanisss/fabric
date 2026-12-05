import * as path from "node:path";
import { createRequire } from "node:module";

/** Moteur d'export, chargé une fois à la première utilisation (voir exporter.ts). */
export type Exporter = typeof import("./exporter.ts");

let exporter: Exporter | null = null;
export function loadExporter(extensionPath: string): Exporter {
  exporter ??= createRequire(path.join(extensionPath, "package.json"))(path.join(extensionPath, "dist", "exporter.cjs")) as Exporter;
  return exporter;
}
