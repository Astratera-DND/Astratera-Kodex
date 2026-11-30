/**
 * One icon file feeds all the others: reads the biggest picture of electron/icon.ico and writes
 *   electron/icon.png          256 px  (title bar / taskbar on Mac + Linux)
 *   renderer/icon-64.png        64 px  (the logo top left in the app, the tab icon, the online page)
 *   renderer/favicon-32.png     32 px
 * No packages needed.   node scripts/make-icons.js [other.ico]      (scripts/build.js runs it when icon.ico is newer than icon-64.png)
 */
const fs = require("fs"), path = require("path"), zlib = require("zlib");
const root = path.join(__dirname, "..");

// ---- PNG (read + write, 8 bit RGB / RGBA, not interlaced – what icons are made of)
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const t = Buffer.from(type), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(data.length); c.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([l, t, data, c]); };
function writePng(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h); for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}
function readPng(buf) {
  let p = 8, w = 0, h = 0, ct = 6, idat = []; while (p < buf.length) { const len = buf.readUInt32BE(p), type = buf.toString("latin1", p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len); if (type === "IHDR") { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; if (d[8] !== 8 || d[12] !== 0 || (ct !== 6 && ct !== 2)) throw new Error("only 8-bit RGB/RGBA PNG pictures are supported"); } else if (type === "IDAT") idat.push(d); p += 12 + len; }
  const bpp = ct === 6 ? 4 : 3, stride = w * bpp, raw = zlib.inflateSync(Buffer.concat(idat)), out = Buffer.alloc(w * h * 4); let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) { const a = i >= bpp ? line[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0; let v = line[i];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1; else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; } line[i] = v & 255; }
    for (let x = 0; x < w; x++) { out[(y * w + x) * 4] = line[x * bpp]; out[(y * w + x) * 4 + 1] = line[x * bpp + 1]; out[(y * w + x) * 4 + 2] = line[x * bpp + 2]; out[(y * w + x) * 4 + 3] = bpp === 4 ? line[x * bpp + 3] : 255; }
    prev = line;
  }
  return { w, h, rgba: out };
}
// ---- ICO: the biggest entry, stored as PNG or as a Windows bitmap (32 bit with alpha)
function readIco(buf) {
  const n = buf.readUInt16LE(4); let best = null;
  for (let i = 0; i < n; i++) { const e = 6 + 16 * i, w = buf[e] || 256, size = buf.readUInt32LE(e + 8), off = buf.readUInt32LE(e + 12); if (!best || w > best.w) best = { w, size, off }; }
  const d = buf.subarray(best.off, best.off + best.size);
  if (d.subarray(0, 4).equals(Buffer.from([137, 80, 78, 71]))) return readPng(d);
  const hs = d.readUInt32LE(0), w = d.readInt32LE(4), h = Math.abs(d.readInt32LE(8)) / 2, bits = d.readUInt16LE(14); if (bits !== 32) throw new Error("the biggest picture in the .ico must be 32 bit (or a PNG)");
  const out = Buffer.alloc(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = hs + ((h - 1 - y) * w + x) * 4, o = (y * w + x) * 4; out[o] = d[s + 2]; out[o + 1] = d[s + 1]; out[o + 2] = d[s]; out[o + 3] = d[s + 3]; }
  return { w, h, rgba: out };
}
// ---- scale by averaging (premultiplied, so soft edges stay clean)
function scale(img, size) {
  if (img.w === size) return img.rgba; const out = Buffer.alloc(size * size * 4), f = img.w / size;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let r = 0, g = 0, b = 0, a = 0, wt = 0; const x0 = x * f, x1 = (x + 1) * f, y0 = y * f, y1 = (y + 1) * f;
    for (let sy = Math.floor(y0); sy < Math.ceil(y1); sy++) for (let sx = Math.floor(x0); sx < Math.ceil(x1); sx++) { const w = (Math.min(x1, sx + 1) - Math.max(x0, sx)) * (Math.min(y1, sy + 1) - Math.max(y0, sy)), i = (sy * img.w + sx) * 4, al = img.rgba[i + 3] / 255; r += img.rgba[i] * al * w; g += img.rgba[i + 1] * al * w; b += img.rgba[i + 2] * al * w; a += al * w; wt += w; }
    const o = (y * size + x) * 4; out[o] = a ? Math.round(r / a) : 0; out[o + 1] = a ? Math.round(g / a) : 0; out[o + 2] = a ? Math.round(b / a) : 0; out[o + 3] = Math.round((a / wt) * 255);
  }
  return out;
}

function makeIcons(src = path.join(root, "electron", "icon.ico")) {
  const img = readIco(fs.readFileSync(src)); const outs = [["electron/icon.png", 256], ["renderer/icon-64.png", 64], ["renderer/favicon-32.png", 32]];
  for (const [rel, size] of outs) { const rgba = img.w >= size ? scale(img, size) : null; if (!rgba) { console.log("  skipped " + rel + " (the icon is smaller than " + size + " px)"); continue; } fs.writeFileSync(path.join(root, rel), writePng(size, size, rgba)); console.log("  wrote " + rel + " (" + size + " px)"); }
}
/** Called by the build: regenerate when the .ico is newer than the logo picture. */
function makeIconsIfNewer() {
  const ico = path.join(root, "electron", "icon.ico"), logo = path.join(root, "renderer", "icon-64.png");
  try { if (fs.existsSync(ico) && (!fs.existsSync(logo) || fs.statSync(ico).mtimeMs > fs.statSync(logo).mtimeMs + 1000)) { console.log("electron/icon.ico is newer than the logo – making the app icons from it:"); makeIcons(ico); } } catch (e) { console.log("Note: could not make the app icons from icon.ico (" + e.message + ") – the existing pictures stay."); }
}
module.exports = { makeIcons, makeIconsIfNewer, readIco, writePng, readPng };
if (require.main === module) makeIcons(process.argv[2] ? path.resolve(process.argv[2]) : undefined);
