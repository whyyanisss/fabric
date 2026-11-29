// Émetteur UART 8N1
module uart_tx #(
  parameter CLK_HZ = 50_000_000,   // fréquence d'horloge
  parameter BAUD   = 115200,       // débit
  parameter W      = 8,
  localparam DIV   = CLK_HZ / BAUD
) (
  input  wire         clk,        // horloge système
  input  wire         rst_n,      // reset asynchrone actif bas
  input  wire [W-1:0] data,       // octet à émettre
  input  wire         start,      // lance l'émission
  output reg          tx,         // ligne série
  output wire         busy,
  output wire [$clog2(DIV)-1:0] phase
);
  localparam [1:0] IDLE = 2'd0, START = 2'd1, DATA = 2'd2, STOP = 2'd3;
  reg [1:0] state, next;
  reg [2:0] bit_cnt;
  /* commentaire
     sur plusieurs lignes : case (fake) A: x = B; */
  always @(posedge clk or negedge rst_n)
    if (!rst_n) state <= IDLE;
    else        state <= next;

  always @* begin
    next = state;
    case (state)
      IDLE:  if (start) next = START;
      START: if (tick) next = DATA;
      DATA:  begin
               if (tick && bit_cnt == 3'd7) next = STOP;
             end
      STOP:  next = tick ? IDLE : STOP;
      default: next = IDLE;
    endcase
  end
  assign busy = (state != IDLE);
endmodule

module old_style (a, b, y);
  input [3:0] a, b;   // opérandes
  output [4:0] y;
  assign y = a + b;
endmodule
