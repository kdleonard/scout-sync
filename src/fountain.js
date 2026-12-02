// Fountain-code transfer over a stream of QR frames.
//
// The data is cut into K equal blocks. Frames 0..K-1 carry the blocks as-is;
// every frame after that carries a random mix (XOR) of blocks, chosen by a
// seeded random generator so the receiver can work out which blocks were mixed.
// The receiver solves for the blocks as frames arrive, in any order, and is done
// once it has collected about K useful frames. Missed frames don't matter.

const MAGIC = 0xf1;
export const HEADER = 18; // magic(1) session(3) K(2) length(4) crc32(4) seq(4)

export function crc32(bytes) {
  let c, crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = (crc ^ bytes[i]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Which blocks frame `seq` mixes together, as a bitset.
export function coefficients(session, K, seq) {
  const words = new Uint32Array(Math.ceil(K / 32));
  if (seq < K) { words[seq >> 5] |= 1 << (seq & 31); return words; }
  const r = rng(Math.imul(session ^ 0x9e3779b9, 2654435761) ^ Math.imul(seq, 2246822519));
  let any = false;
  for (let i = 0; i < K; i++) if (r() < 0.5) { words[i >> 5] |= 1 << (i & 31); any = true; }
  if (!any) { const i = Math.floor(r() * K); words[i >> 5] |= 1 << (i & 31); }
  return words;
}

export class Encoder {
  constructor(data, blockSize, session = Math.floor(Math.random() * 0xffffff)) {
    this.data = data;
    this.B = blockSize;
    this.K = Math.max(1, Math.ceil(data.length / blockSize));
    if (this.K > 65535) throw new Error('too much data for this block size');
    this.session = session & 0xffffff;
    this.crc = crc32(data);
    this.blocks = [];
    for (let i = 0; i < this.K; i++) {
      const b = new Uint8Array(blockSize);
      b.set(data.subarray(i * blockSize, (i + 1) * blockSize));
      this.blocks.push(b);
    }
  }
  frame(seq) {
    const out = new Uint8Array(HEADER + this.B);
    const v = new DataView(out.buffer);
    out[0] = MAGIC;
    out[1] = this.session >> 16; out[2] = (this.session >> 8) & 255; out[3] = this.session & 255;
    v.setUint16(4, this.K);
    v.setUint32(6, this.data.length);
    v.setUint32(10, this.crc);
    v.setUint32(14, seq >>> 0);
    const c = coefficients(this.session, this.K, seq);
    const payload = out.subarray(HEADER);
    for (let i = 0; i < this.K; i++) {
      if (c[i >> 5] & (1 << (i & 31))) {
        const b = this.blocks[i];
        for (let j = 0; j < this.B; j++) payload[j] ^= b[j];
      }
    }
    return out;
  }
}

export function parseFrame(bytes) {
  if (bytes.length <= HEADER || bytes[0] !== MAGIC) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    session: (bytes[1] << 16) | (bytes[2] << 8) | bytes[3],
    K: v.getUint16(4),
    length: v.getUint32(6),
    crc: v.getUint32(10),
    seq: v.getUint32(14),
    payload: bytes.slice(HEADER),
  };
}

// Solves for the blocks with online Gaussian elimination over GF(2):
// each new frame is reduced against the ones already kept; if anything is
// left over it adds new information ("useful"), otherwise it's a repeat.
export class Decoder {
  constructor(first) {
    this.session = first.session;
    this.K = first.K;
    this.length = first.length;
    this.crc = first.crc;
    this.B = first.payload.length;
    this.rows = new Array(this.K).fill(null); // pivot index -> {c, d}
    this.rank = 0;
    this.seen = new Set();
    this.result = null;
  }
  matches(f) {
    return f.session === this.session && f.K === this.K && f.length === this.length &&
      f.crc === this.crc && f.payload.length === this.B;
  }
  // Returns 'useful', 'repeat' or 'done'.
  add(f) {
    if (this.result) return 'done';
    if (this.seen.has(f.seq)) return 'repeat';
    this.seen.add(f.seq);
    const c = coefficients(this.session, this.K, f.seq);
    const d = f.payload.slice();
    for (let i = 0; i < this.K; i++) {
      if (!(c[i >> 5] & (1 << (i & 31)))) continue;
      const row = this.rows[i];
      if (!row) { this.rows[i] = { c, d }; this.rank++; return this.rank === this.K ? this.finish() : 'useful'; }
      for (let w = i >> 5; w < c.length; w++) c[w] ^= row.c[w];
      for (let j = 0; j < this.B; j++) d[j] ^= row.d[j];
    }
    return 'repeat'; // reduced to nothing: no new information
  }
  finish() {
    for (let p = this.K - 1; p >= 0; p--) {
      const row = this.rows[p];
      for (let i = p + 1; i < this.K; i++) {
        if (row.c[i >> 5] & (1 << (i & 31))) {
          const s = this.rows[i].d;
          for (let j = 0; j < this.B; j++) row.d[j] ^= s[j];
        }
      }
    }
    const out = new Uint8Array(this.K * this.B);
    for (let i = 0; i < this.K; i++) out.set(this.rows[i].d, i * this.B);
    const data = out.subarray(0, this.length);
    if (crc32(data) !== this.crc) throw new Error('checksum mismatch');
    this.result = data;
    return 'done';
  }
}
