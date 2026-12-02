// Base45 (RFC 9285): turns bytes into text using only the characters a QR code's
// compact "alphanumeric" mode allows, so binary data packs efficiently into a QR.
const ALPHA = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
const LOOKUP = new Map([...ALPHA].map((c, i) => [c, i]));

export function encode(bytes) {
  let out = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    let n = bytes[i] * 256 + bytes[i + 1];
    const c = n % 45; n = (n - c) / 45;
    const d = n % 45; const e = (n - d) / 45;
    out += ALPHA[c] + ALPHA[d] + ALPHA[e];
  }
  if (bytes.length % 2) {
    const n = bytes[bytes.length - 1];
    out += ALPHA[n % 45] + ALPHA[Math.floor(n / 45)];
  }
  return out;
}

export function decode(str) {
  const out = new Uint8Array(Math.floor(str.length / 3) * 2 + (str.length % 3 === 2 ? 1 : 0));
  let o = 0;
  for (let i = 0; i < str.length; i += 3) {
    const chunk = str.slice(i, i + 3);
    const v = [...chunk].map(ch => {
      const x = LOOKUP.get(ch);
      if (x === undefined) throw new Error('not base45');
      return x;
    });
    if (chunk.length === 3) {
      const n = v[0] + v[1] * 45 + v[2] * 2025;
      if (n > 65535) throw new Error('bad base45');
      out[o++] = n >> 8; out[o++] = n & 255;
    } else if (chunk.length === 2) {
      const n = v[0] + v[1] * 45;
      if (n > 255) throw new Error('bad base45');
      out[o++] = n;
    } else throw new Error('bad base45 length');
  }
  return out;
}
