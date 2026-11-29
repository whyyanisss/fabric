// Polices réelles pour les tests (chargées une seule fois).
import { metricsFromBytes, readFontBytes } from "../src/export/fontsNode.ts";

export const FONT_BYTES = readFontBytes("media/fonts");
export const FONTS = metricsFromBytes(FONT_BYTES);
