/**
 * Jeu d'instructions MIPS32 géré par l'atelier : plan mémoire, registres et codes des instructions.
 * Convention du TD : les registres s'écrivent r0..r31 ; les noms habituels ($t0, $sp…) sont acceptés aussi.
 */

export const TEXT_BASE = 0x00400000;
export const DATA_BASE = 0x10010000;
export const STACK_TOP = 0x7fffeffc;
export const GP_INIT = 0x10008000;

export const REG_NAMES: readonly string[] = [
  "$zero", "$at", "$v0", "$v1", "$a0", "$a1", "$a2", "$a3",
  "$t0", "$t1", "$t2", "$t3", "$t4", "$t5", "$t6", "$t7",
  "$s0", "$s1", "$s2", "$s3", "$s4", "$s5", "$s6", "$s7",
  "$t8", "$t9", "$k0", "$k1", "$gp", "$sp", "$fp", "$ra"
];

export const REG_ALIASES: ReadonlyMap<string, number> = new Map<string, number>([
  ...REG_NAMES.map((n, i) => [n, i] as const),
  ["$s8", 30],
  ...REG_NAMES.map((_, i) => [`$${i}`, i] as const)
]);

/** Rôle de chaque registre. */
export const REG_ROLES: readonly string[] = [
  "toujours 0", "réservé assembleur", "valeur de retour", "valeur de retour",
  "argument 1", "argument 2", "argument 3", "argument 4",
  ...Array<string>(8).fill("temp. (appelant)"),
  ...Array<string>(8).fill("préservé (appelé)"),
  "temp. (appelant)", "temp. (appelant)", "réservé OS", "réservé OS",
  "pointeur globales", "pointeur de pile", "préservé (appelé)", "adresse de retour"
];

/** Format R à trois registres : `op rd, rs, rt` (champ fonction). */
export const R3: Readonly<Record<string, number>> = {
  add: 0x20, addu: 0x21, sub: 0x22, subu: 0x23, and: 0x24, or: 0x25,
  xor: 0x26, nor: 0x27, slt: 0x2a, sltu: 0x2b, movz: 0x0a, movn: 0x0b
};
export const SHIFT_IMM: Readonly<Record<string, number>> = { sll: 0x00, srl: 0x02, sra: 0x03 };
export const SHIFT_VAR: Readonly<Record<string, number>> = { sllv: 0x04, srlv: 0x06, srav: 0x07 };
export const MULDIV: Readonly<Record<string, number>> = { mult: 0x18, multu: 0x19, div: 0x1a, divu: 0x1b };
export const HILO: Readonly<Record<string, number>> = { mfhi: 0x10, mthi: 0x11, mflo: 0x12, mtlo: 0x13 };
/** Format I arithmétique et logique (code opération). */
export const IMM_OPS: Readonly<Record<string, number>> = { addi: 8, addiu: 9, slti: 0xa, sltiu: 0xb, andi: 0xc, ori: 0xd, xori: 0xe };
export const MEM_OPS: Readonly<Record<string, number>> = {
  lb: 0x20, lh: 0x21, lw: 0x23, lbu: 0x24, lhu: 0x25, sb: 0x28, sh: 0x29, sw: 0x2b
};
/** Branchements sur le signe de rs (code opération 1, champ rt). */
export const REGIMM: Readonly<Record<string, number>> = { bltz: 0, bgez: 1, bltzal: 16, bgezal: 17 };

/** Recherche dans une table sans hériter des propriétés d'objet (« constructor »…). */
export const code = (table: Readonly<Record<string, number>>, key: string): number | undefined =>
  Object.hasOwn(table, key) ? table[key] : undefined;

/** Réduction à 32 bits non signés, y compris au-delà de 2^32. */
export const u32 = (v: number): number => ((v % 0x100000000) + 0x100000000) % 0x100000000;

export const hex8 = (v: number): string => (v >>> 0).toString(16).padStart(8, "0");
