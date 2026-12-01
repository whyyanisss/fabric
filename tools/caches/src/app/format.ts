import { hex8 } from "../../../mips/src/core/isa.ts";
import type { Access } from "../core/trace.ts";

export const esc = (s: string): string => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
export const addr = (a: number): string => `0x${hex8(a)}`;
export const hex = (v: number): string => `0x${v.toString(16)}`;
export const percent = (part: number, whole: number): string => (whole ? `${(100 * part / whole).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %` : "—");
export const number = (n: number): string => n.toLocaleString("fr-FR");
export const KIND: Record<Access["kind"], string> = { I: "Instruction", L: "Lecture", E: "Écriture" };
