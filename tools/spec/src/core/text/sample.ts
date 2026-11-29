import type { RtDoc } from "./richtext.ts";

/**
 * Texte d'essai couvrant tous les cas du moteur : titres, gras/italique/code en ligne, listes imbriquées et
 * numérotées, bloc de code, justification, mot trop long, trait d'union, saut de ligne forcé, espaces multiples.
 * Utilisé par les tests, le banc d'essai et la commande « Insérer un texte d'essai ».
 */
export const SAMPLE_TEXT: RtDoc = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Contrôleur UART — Spécification" }] },
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Le transmetteur reste dans l'état " },
        { type: "text", text: "IDLE", marks: [{ type: "strong" }] },
        { type: "text", text: " tant que " },
        { type: "text", text: "valid && ready", marks: [{ type: "code" }] },
        { type: "text", text: " est faux. Chaque bit est maintenu pendant une période de " },
        { type: "text", text: "baud_tick", marks: [{ type: "code" }] },
        { type: "text", text: ", soit 434 cycles d'horloge à 50 MHz. Le " },
        { type: "text", text: "handshake valid-ready", marks: [{ type: "em" }] },
        { type: "text", text: " suit la convention AXI4-Stream." }
      ]
    },
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "1. Interface" }] },
    {
      type: "bullet_list",
      content: [
        { type: "list_item", content: [{ type: "paragraph", content: [{ type: "text", text: "clk", marks: [{ type: "code" }] }, { type: "text", text: " : horloge système, front montant." }] }] },
        {
          type: "list_item",
          content: [
            { type: "paragraph", content: [{ type: "text", text: "rst_n", marks: [{ type: "code" }] }, { type: "text", text: " : reset asynchrone actif bas, resynchronisé sur deux bascules avant usage interne." }] },
            {
              type: "bullet_list",
              content: [
                { type: "list_item", content: [{ type: "paragraph", content: [{ type: "text", text: "durée minimale : 2 cycles" }] }] },
                { type: "list_item", content: [{ type: "paragraph", content: [{ type: "text", text: "relâchement synchrone" }] }] }
              ]
            }
          ]
        }
      ]
    },
    {
      type: "ordered_list",
      attrs: { order: 1 },
      content: [
        { type: "list_item", content: [{ type: "paragraph", content: [{ type: "text", text: "Écrire l'octet dans " }, { type: "text", text: "wdata", marks: [{ type: "code" }] }, { type: "text", text: "." }] }] },
        { type: "list_item", content: [{ type: "paragraph", content: [{ type: "text", text: "Lever " }, { type: "text", text: "start", marks: [{ type: "code" }] }, { type: "text", text: " pendant un cycle, puis attendre que " }, { type: "text", text: "busy", marks: [{ type: "code" }] }, { type: "text", text: " retombe." }] }] }
      ]
    },
    { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Exemple de code" }] },
    {
      type: "code_block",
      attrs: { language: "verilog" },
      content: [{ type: "text", text: "always @(posedge clk or negedge rst_n)\n  if (!rst_n) state <= IDLE;\n  else        state <= next_state;  // transition synchrone vers l'état suivant calculé" }]
    },
    {
      type: "paragraph",
      attrs: { align: "justify" },
      content: [
        { type: "text", text: "Paragraphe justifié : la machine à états du transmetteur échantillonne la ligne au milieu de chaque bit afin de tolérer une dérive d'horloge de plus ou moins deux pour cent entre l'émetteur et le récepteur." }
      ]
    },
    { type: "paragraph", attrs: { align: "center" }, content: [{ type: "text", text: "Centré, avec un saut forcé" }, { type: "hard_break" }, { type: "text", text: "et une seconde ligne." }] },
    { type: "paragraph", attrs: { align: "right" }, content: [{ type: "text", text: "Aligné à droite   (trois espaces)." }] },
    { type: "paragraph", content: [{ type: "text", text: "Identifiant très long : tx_fifo_almost_full_threshold_register_shadow_copy_for_debug_interface_v2_final." }] }
  ]
};
