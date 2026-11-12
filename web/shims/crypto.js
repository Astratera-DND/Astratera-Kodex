/** crypto for the browser build: random ids, sha1 (synchronous, the engine hashes files and texts), timingSafeEqual. */
function sha1(bytes) {
  const rotl = (x, n) => (x << n) | (x >>> (32 - n)); const len = bytes.length;
  const padded = new Uint8Array(((len + 8) >> 6 << 6) + 64); padded.set(bytes); padded[len] = 0x80;
  const dv = new DataView(padded.buffer); dv.setUint32(padded.length - 4, len << 3, false); dv.setUint32(padded.length - 8, Math.floor(len / 0x20000000), false);
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0; const w = new Int32Array(80);
  for (let o = 0; o < padded.length; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getInt32(o + i * 4, false);
    for (let i = 16; i < 80; i++) w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      const f = i < 20 ? (b & c) | (~b & d) : i < 40 ? b ^ c ^ d : i < 60 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d; const k = i < 20 ? 0x5a827999 : i < 40 ? 0x6ed9eba1 : i < 60 ? 0x8f1bbcdc : 0xca62c1d6;
      const t = (rotl(a, 5) + f + e + k + w[i]) | 0; e = d; d = c; c = rotl(b, 30); b = a; a = t;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0; h4 = (h4 + e) | 0;
  }
  return [h0, h1, h2, h3, h4].map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
}
const rnd = (n) => { const u = new Uint8Array(n); crypto.getRandomValues(u); return u; };
module.exports = {
  randomUUID: () => (crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (rnd(1)[0] & (15 >> (c / 4)))).toString(16))),
  randomBytes: (n) => Buffer.from(rnd(n)),
  createHash(alg) {
    if (alg !== "sha1") throw new Error("only sha1 is available in the browser build");
    const parts = []; const h = { update(d) { parts.push(typeof d === "string" ? new TextEncoder().encode(d) : new Uint8Array(d)); return h; }, digest() { const n = parts.reduce((s, p) => s + p.length, 0); const all = new Uint8Array(n); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; } return sha1(all); } };
    return h;
  },
  timingSafeEqual: (a, b) => a.length === b.length && a.every((x, i) => x === b[i]),
};
