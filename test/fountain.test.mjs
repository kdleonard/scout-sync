import { Encoder, Decoder, parseFrame } from '../src/fountain.js';
import * as b45 from '../src/base45.js';
import assert from 'node:assert';

// base45 round trip
for (let n = 0; n < 50; n++) {
  const a = new Uint8Array(n).map(() => Math.random() * 256);
  assert.deepStrictEqual(b45.decode(b45.encode(a)), a);
}
assert.strictEqual(b45.encode(new TextEncoder().encode('AB')), 'BB8'); // RFC 9285 example

// fountain: random drop rates, random start points, count frames needed
const results = [];
for (const [size, B, drop] of [[70000, 600, 0], [70000, 600, 0.5], [70000, 1200, 0.3], [5000, 600, 0.7], [1, 600, 0], [600, 600, 0.2]]) {
  const overheads = [];
  for (let trial = 0; trial < 20; trial++) {
    const data = new Uint8Array(size).map(() => Math.random() * 256);
    const enc = new Encoder(data, B);
    let dec = null, got = 0, seq = Math.floor(Math.random() * enc.K * 3);
    for (;;) {
      const raw = enc.frame(seq++);
      if (Math.random() < drop) continue;
      const f = parseFrame(b45.decode(b45.encode(raw)));
      dec ??= new Decoder(f);
      got++;
      if (dec.add(f) === 'done') break;
      assert(got < enc.K * 3 + 20, 'did not converge');
    }
    assert.deepStrictEqual(dec.result, data);
    overheads.push(got - enc.K);
  }
  results.push({ size, B, drop, K: Math.ceil(size / B), extraFramesAvg: overheads.reduce((a, b) => a + b) / overheads.length, extraMax: Math.max(...overheads) });
}
console.table(results);
console.log('all fountain tests passed');
