export async function sha1Hex(bytes: Uint8Array): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes as BufferSource));
  return [...h].map(b => b.toString(16).padStart(2, "0")).join("");
}
