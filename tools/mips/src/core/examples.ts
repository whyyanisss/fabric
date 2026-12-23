/** Programmes de départ proposés par le lanceur (« templates » de tool.json) : mêmes identifiants. */

export interface Example { id: string; source: string }

export const EXAMPLES: readonly Example[] = [
  {
    id: "somme",
    source: `; Somme des éléments d'un tableau de mots
.data
tab:  .word 3, 8, -2, 15, 6
n:    .word 5
.text
main: la r8, tab          ; adresse de l'élément courant
      lw r9, n            ; éléments restants
      li r10, 0           ; somme
boucle: blez r9, fin
      lw r11, 0(r8)
      addu r10, r10, r11
      addiu r8, r8, 4     ; un mot fait 4 octets
      addiu r9, r9, -1
      j boucle
fin:  move r4, r10
      li r2, 1            ; afficher un entier
      syscall
      li r2, 10           ; quitter
      syscall
`
  },
  {
    id: "factorielle",
    source: `; Factorielle récursive : chaque appel range r31 et n dans la pile
.text
main: li r4, 5
      jal fact
      move r4, r2
      li r2, 1            ; afficher un entier
      syscall
      li r2, 10           ; quitter
      syscall
fact: addiu r29, r29, -8  ; place pour r31 et n
      sw r31, 4(r29)
      sw r4, 0(r29)
      li r2, 1
      blez r4, retour     ; 0! = 1
      addiu r4, r4, -1
      jal fact
      lw r4, 0(r29)
      mul r2, r2, r4      ; n * (n - 1)!
retour: lw r31, 4(r29)
      addiu r29, r29, 8
      jr r31
`
  },
  {
    id: "chaine",
    source: `; Longueur d'une chaîne terminée par un octet nul
.data
texte: .asciiz "Bonjour SESI"
.text
main: la r8, texte
      li r4, 0            ; longueur
boucle: lbu r9, 0(r8)
      beq r9, r0, fin
      addiu r4, r4, 1
      addiu r8, r8, 1
      j boucle
fin:  li r2, 1            ; afficher un entier
      syscall
      li r2, 10           ; quitter
      syscall
`
  },
  {
    id: "tri",
    source: `; Tri par sélection, puis affichage du tableau
.data
tab:  .word 42, 7, 19, 3, 25
fin_tab:
.text
main: la r8, tab          ; i
      la r16, fin_tab
ext:  addiu r9, r8, 4     ; j = i + 1
      beq r9, r16, montrer
      move r10, r8        ; adresse du plus petit
int:  lw r11, 0(r9)
      lw r12, 0(r10)
      slt r13, r11, r12
      beq r13, r0, suite
      move r10, r9
suite: addiu r9, r9, 4
      bne r9, r16, int
      lw r11, 0(r8)       ; échange
      lw r12, 0(r10)
      sw r12, 0(r8)
      sw r11, 0(r10)
      addiu r8, r8, 4
      j ext
montrer: la r8, tab
aff:  lw r4, 0(r8)
      li r2, 1            ; afficher un entier
      syscall
      li r4, 32
      li r2, 11           ; afficher un espace
      syscall
      addiu r8, r8, 4
      bne r8, r16, aff
      li r2, 10           ; quitter
      syscall
`
  },
  {
    id: "aleas",
    source: `; Les aléas à regarder dans l'onglet Pipeline (F8), pas à pas (F7)
.data
x:    .word 5
.text
main: la r8, x
      lw r9, 0(r8)
      addu r10, r9, r9    ; attend le lw juste avant : une suspension
      addu r11, r10, r9   ; résultat précédent : bypass, pas d'attente
      sw r11, 0(r8)
      addiu r12, r0, 15
      beq r11, r12, egal  ; compare dans DEC : attend addiu
      addiu r4, r0, 0
      j fin
egal: addiu r4, r0, 1
fin:  li r2, 1            ; afficher un entier
      syscall
      li r2, 10           ; quitter
      syscall
`
  }
];
