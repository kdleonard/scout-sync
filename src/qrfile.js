// Saving the animated transfer code as a GIF or a video, and reading one back.
// A GIF or video can be sent by text, email, AirDrop or a USB stick, then played
// on any screen for the Receive tab, or opened directly in the Receive tab.

import qrcode from 'qrcode-generator';
import * as b45 from './base45.js';

const QUIET = 4;

// How many frames a file gets: every piece once, plus extras so a camera that
// misses a few frames on the first loop rarely needs a second one.
export const fileFrameCount = K => Math.ceil(K * 1.3) + 6;

// QR matrices for frames 0..count-1 of a fountain encoder.
export function qrMatrices(enc, count) {
  const out = [];
  for (let s = 0; s < count; s++) {
    const qr = qrcode(0, 'M');
    qr.addData(b45.encode(enc.frame(s)), 'Alphanumeric');
    qr.make();
    const n = qr.getModuleCount(), m = new Uint8Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) m[y * n + x] = qr.isDark(y, x) ? 1 : 0;
    out.push({ n, m });
  }
  return out;
}

// One frame as palette indices (0 white, 1 black) on a square of `size` modules
// (including the quiet zone), `px` pixels per module.
function framePixels({ n, m }, size, px) {
  const dim = size * px, pix = new Uint8Array(dim * dim), off = Math.floor((size - n) / 2);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (!m[y * n + x]) continue;
    const x0 = (x + off) * px, y0 = (y + off) * px;
    for (let dy = 0; dy < px; dy++) pix.fill(1, (y0 + dy) * dim + x0, (y0 + dy) * dim + x0 + px);
  }
  return pix;
}

/* ---------------- GIF writing ---------------- */

class Bytes {
  constructor() { this.buf = new Uint8Array(1 << 16); this.len = 0; }
  byte(b) { if (this.len === this.buf.length) { const nb = new Uint8Array(this.buf.length * 2); nb.set(this.buf); this.buf = nb; } this.buf[this.len++] = b; }
  word(w) { this.byte(w & 255); this.byte((w >> 8) & 255); }
  bytes(a) { for (const b of a) this.byte(b); }
  ascii(s) { for (const c of s) this.byte(c.charCodeAt(0)); }
  result() { return this.buf.slice(0, this.len); }
}

// GIF's LZW variant, written into 255-byte sub-blocks.
function lzwBlocks(out, pix, minSize) {
  const clear = 1 << minSize, eoi = clear + 1;
  let size = minSize + 1, next = eoi + 1, table = new Map();
  let acc = 0, nbits = 0, block = [];
  const flushByte = b => { block.push(b); if (block.length === 255) { out.byte(255); out.bytes(block); block = []; } };
  const emit = code => { acc |= code << nbits; nbits += size; while (nbits >= 8) { flushByte(acc & 255); acc >>>= 8; nbits -= 8; } };
  out.byte(minSize);
  emit(clear);
  let cur = pix[0];
  for (let i = 1; i < pix.length; i++) {
    const k = pix[i], key = (cur << 8) | k, hit = table.get(key);
    if (hit !== undefined) { cur = hit; continue; }
    emit(cur);
    if (next === 4096) { emit(clear); next = eoi + 1; size = minSize + 1; table = new Map(); }
    else { if (next >= 1 << size) size++; table.set(key, next++); }
    cur = k;
  }
  emit(cur); emit(eoi);
  if (nbits > 0) flushByte(acc & 255);
  if (block.length) { out.byte(block.length); out.bytes(block); }
  out.byte(0);
}

// An endlessly looping black-and-white GIF.
export function makeGif(mats, fps, px = 4) {
  const size = Math.max(...mats.map(f => f.n)) + QUIET * 2, dim = size * px;
  const delay = Math.max(2, Math.round(100 / fps)); // hundredths of a second
  const out = new Bytes();
  out.ascii('GIF89a'); out.word(dim); out.word(dim);
  out.byte(0x80 | 0x00 | 1); // global colour table of 4 entries
  out.byte(0); out.byte(0);
  out.bytes([255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255, 255]);
  out.bytes([0x21, 0xff, 11]); out.ascii('NETSCAPE2.0'); out.bytes([3, 1, 0, 0, 0]); // loop forever
  for (const f of mats) {
    out.bytes([0x21, 0xf9, 4, 0x04, delay & 255, delay >> 8, 0, 0]); // keep previous frame, no transparency
    out.byte(0x2c); out.word(0); out.word(0); out.word(dim); out.word(dim); out.byte(0);
    lzwBlocks(out, framePixels(f, size, px), 2);
  }
  out.byte(0x3b);
  return new Blob([out.result()], { type: 'image/gif' });
}

/* ---------------- GIF reading (any GIF) ---------------- */

function lzwDecode(minSize, data, count) {
  const out = new Uint8Array(count), clear = 1 << minSize, eoi = clear + 1;
  const prefix = new Uint16Array(4096), suffix = new Uint8Array(4096), stack = new Uint8Array(4097);
  for (let i = 0; i < clear; i++) suffix[i] = i;
  let size = minSize + 1, avail = clear + 2, old = -1, first = 0, pos = 0, acc = 0, nbits = 0, i = 0;
  while (pos < count) {
    while (nbits < size && i < data.length) { acc |= data[i++] << nbits; nbits += 8; }
    if (nbits < size) break;
    let code = acc & ((1 << size) - 1); acc >>>= size; nbits -= size;
    if (code === clear) { size = minSize + 1; avail = clear + 2; old = -1; continue; }
    if (code === eoi) break;
    if (old === -1) { out[pos++] = suffix[code]; old = first = code; continue; }
    const inCode = code; let top = 0;
    if (code >= avail) { stack[top++] = first; code = old; }
    while (code >= clear) { stack[top++] = suffix[code]; code = prefix[code]; }
    first = suffix[code]; stack[top++] = first;
    if (avail < 4096) { prefix[avail] = old; suffix[avail] = first; avail++; if (avail === 1 << size && size < 12) size++; }
    old = inCode;
    while (top && pos < count) out[pos++] = stack[--top];
  }
  return out;
}

// Yields each frame of a GIF as ImageData, composited the way a browser shows it.
export function* gifFrames(bytes) {
  const u = bytes, word = p => u[p] | (u[p + 1] << 8);
  if (String.fromCharCode(...u.subarray(0, 3)) !== 'GIF') throw new Error("That file isn't a GIF.");
  const W = word(6), H = word(8), flags = u[10];
  let p = 13, gct = null;
  if (flags & 0x80) { const n = 3 << ((flags & 7) + 1); gct = u.subarray(p, p + n); p += n; }
  const canvas = new Uint8ClampedArray(W * H * 4).fill(255);
  let gce = { disposal: 0, trans: -1 };
  while (p < u.length) {
    const b = u[p++];
    if (b === 0x3b) return;
    if (b === 0x21) {
      const label = u[p++];
      if (label === 0xf9) { const pf = u[p + 1]; gce = { disposal: (pf >> 2) & 7, trans: pf & 1 ? u[p + 4] : -1 }; }
      while (u[p]) p += u[p] + 1;
      p++;
      continue;
    }
    if (b !== 0x2c) throw new Error('This GIF looks damaged.');
    const fx = word(p), fy = word(p + 2), fw = word(p + 4), fh = word(p + 6), f = u[p + 8]; p += 9;
    let ct = gct;
    if (f & 0x80) { const n = 3 << ((f & 7) + 1); ct = u.subarray(p, p + n); p += n; }
    const minSize = u[p++], chunks = [];
    let total = 0;
    while (u[p]) { chunks.push(u.subarray(p + 1, p + 1 + u[p])); total += u[p]; p += u[p] + 1; }
    p++;
    const data = new Uint8Array(total); let o = 0;
    for (const c of chunks) { data.set(c, o); o += c.length; }
    const idx = lzwDecode(minSize, data, fw * fh);
    const saved = gce.disposal === 3 ? canvas.slice() : null;
    const rows = [];
    if (f & 0x40) { for (const [s, st] of [[0, 8], [4, 8], [2, 4], [1, 2]]) for (let y = s; y < fh; y += st) rows.push(y); }
    else for (let y = 0; y < fh; y++) rows.push(y);
    rows.forEach((y, r) => {
      const cy = fy + y; if (cy >= H) return;
      for (let x = 0; x < fw; x++) {
        const cx = fx + x; if (cx >= W) continue;
        const k = idx[r * fw + x]; if (k === gce.trans || !ct) continue;
        const d = (cy * W + cx) * 4;
        canvas[d] = ct[k * 3]; canvas[d + 1] = ct[k * 3 + 1]; canvas[d + 2] = ct[k * 3 + 2]; canvas[d + 3] = 255;
      }
    });
    yield new ImageData(canvas.slice(), W, H);
    if (gce.disposal === 2) for (let y = fy; y < Math.min(H, fy + fh); y++) canvas.fill(255, (y * W + fx) * 4, (y * W + Math.min(W, fx + fw)) * 4);
    else if (saved) canvas.set(saved);
    gce = { disposal: 0, trans: -1 };
  }
}

/* ---------------- video writing ---------------- */

export function videoType() {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const t of ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'])
    if (MediaRecorder.isTypeSupported(t)) return t;
  return null;
}

// Plays the frames onto a canvas and records it. Takes as long as the video lasts.
export async function makeVideo(mats, fps, { px = 6, loops = 1, onProgress } = {}) {
  const type = videoType();
  if (!type) throw new Error("This browser can't record video. Try the GIF instead.");
  const size = Math.max(...mats.map(f => f.n)) + QUIET * 2;
  let dim = size * px; dim += dim % 2;
  const c = document.createElement('canvas'); c.width = c.height = dim;
  const g = c.getContext('2d');
  const draw = f => {
    const img = g.createImageData(dim, dim), pix = framePixels(f, size, px), w = size * px;
    img.data.fill(255);
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) if (pix[y * w + x]) { const d = (y * dim + x) * 4; img.data[d] = img.data[d + 1] = img.data[d + 2] = 0; }
    g.putImageData(img, 0, 0);
  };
  draw(mats[0]);
  const stream = c.captureStream(30);
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 10_000_000 });
  const parts = [];
  rec.ondataavailable = e => e.data.size && parts.push(e.data);
  const stopped = new Promise(r => (rec.onstop = r));
  rec.start(1000);
  const total = mats.length * loops;
  const t0 = performance.now(), step = 1000 / fps;
  for (let i = 0; i < total; i++) {
    draw(mats[i % mats.length]);
    onProgress?.(i / total);
    const wait = t0 + (i + 1) * step - performance.now();
    await new Promise(r => setTimeout(r, Math.max(0, wait)));
  }
  rec.stop(); stream.getTracks().forEach(t => t.stop());
  await stopped;
  onProgress?.(1);
  return new Blob(parts, { type: type.split(';')[0] });
}
