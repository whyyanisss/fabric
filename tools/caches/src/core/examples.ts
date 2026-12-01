/** Points de départ proposés à la création d'un fichier. */

import { DEFAULT_CACHE, DEFAULT_MEMORY, emptyDocument, type CacheDocument } from "./document.ts";

export interface Example {
  id: string;
  name: string;
  label: string;
  description: string;
  make: () => CacheDocument;
}

/** Somme des éléments d'une matrice 16 × 16 de mots, rangée ligne par ligne. */
function matrix(byColumns: boolean): string {
  return `; Somme d'une matrice 16 x 16 : parcours par ${byColumns ? "colonnes" : "lignes"}
.data
mat:     .space 1024
.text
main:    la      r8, mat
         li      r9, 0          ; somme
         li      r10, 0         ; indice extérieur
ext:     li      r11, 0         ; indice intérieur
int:     sll     r12, ${byColumns ? "r11" : "r10"}, 6     ; ligne x 64 octets
         sll     r13, ${byColumns ? "r10" : "r11"}, 2     ; colonne x 4 octets
         addu    r12, r12, r13
         addu    r12, r12, r8
         lw      r14, 0(r12)
         addu    r9, r9, r14
         addiu   r11, r11, 1
         slti    r1, r11, 16
         bne     r1, r0, int
         addiu   r10, r10, 1
         slti    r1, r10, 16
         bne     r1, r0, ext
         li      r2, 10
         syscall
`;
}

const COPY = `; Copie d'un tableau de 64 mots, puis relecture
.data
src:     .space 256
dst:     .space 256
.text
main:    la      r8, src
         la      r9, dst
         li      r10, 64
copie:   lw      r11, 0(r8)
         sw      r11, 0(r9)
         addiu   r8, r8, 4
         addiu   r9, r9, 4
         addiu   r10, r10, -1
         bne     r10, r0, copie
         la      r9, dst
         li      r10, 64
relit:   lw      r11, 0(r9)
         addiu   r9, r9, 4
         addiu   r10, r10, -1
         bne     r10, r0, relit
         li      r2, 10
         syscall
`;

const ADDRESSES = `; Une ligne par accès : L (lecture), E (écriture), puis l'adresse
L 0x0000
L 0x0004
L 0x0040
L 0x0080
L 0x0000
E 0x0044
L 0x00C0
L 0x0004
; plusieurs adresses sur une ligne
L 0x100 0x140 0x100 0x040
`;

const PAGES = `; Suite classique de numéros de page : 1 2 3 4 1 2 5 1 2 3 4 5 (pages de 4 Ko)
L 0x1000 0x2000 0x3000 0x4000
L 0x1000 0x2000 0x5000 0x1000
L 0x2000 0x3000 0x4000 0x5000
`;

const program = (text: string, change: Partial<CacheDocument> = {}): CacheDocument => ({ ...emptyDocument(), source: "program", program: text, ...change });

export const EXAMPLES: readonly Example[] = [
  { id: "rows", name: "matrice-lignes", label: "Matrice parcourue par lignes", description: "Programme MIPS : bonne localité spatiale", make: () => program(matrix(false)) },
  { id: "columns", name: "matrice-colonnes", label: "Matrice parcourue par colonnes", description: "Le même calcul, avec un défaut à chaque lecture dans un petit cache", make: () => program(matrix(true)) },
  { id: "copy", name: "copie", label: "Copie de tableau", description: "Lectures et écritures : comparer écriture immédiate et différée", make: () => program(COPY, { data: { ...DEFAULT_CACHE, write: "back", allocate: true } }) },
  { id: "list", name: "adresses", label: "Liste d'adresses", description: "Exercice de TD : remplir le cache adresse par adresse", make: () => ({ ...emptyDocument(), source: "list", list: ADDRESSES, data: { ...DEFAULT_CACHE, sets: 4, ways: 2 } }) },
  {
    id: "pages", name: "pagination", label: "Remplacement de pages", description: "Mémoire virtuelle seule : comparer LRU, FIFO et horloge",
    make: () => ({ ...emptyDocument(), source: "list", list: PAGES, data: null, memory: { ...DEFAULT_MEMORY, frames: 3, tlbEntries: 2, tlbWays: 2 } })
  },
  { id: "blank", name: "caches", label: "Vide", description: "Importer ensuite un programme .asm ou écrire des adresses", make: emptyDocument }
];
