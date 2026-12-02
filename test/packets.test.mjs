import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { packBatch, unpackBatch } from '../src/packets.js';
import { makeRecord, contentId, portable } from '../src/records.js';
import { sampleTSV } from '../src/sample.js';
import { parseTable, columnsFromConfig } from '../src/qrscout.js';

// Tricky values survive: tabs, newlines, backslashes, the missing-marker text, empty strings, deletions
const odd = [
  makeRecord({ id: 'a1', t: 1700000000000, dev: 'devA', ev: 'E1', v: { co: 'line1\nline2\ttabbed \\ back\\slash \\0 literal', n: '', x: 'ok' } }),
  makeRecord({ id: 'a2', t: 1700000005000, dev: 'devB', ev: '', v: { n: '5' }, rep: ['a1', 'zz'] }),
  makeRecord({ id: 'a3', t: 1700000009999, dev: 'devA', ev: 'E2', v: {}, rep: ['a2'], del: true }),
];
const back = await unpackBatch(await packBatch({ src: 'devA', name: 'Hub', from: 3, to: 9, total: 9, records: odd }));
assert.deepStrictEqual(back.records, odd.map(portable));
assert.deepStrictEqual([back.src, back.name, back.from, back.to], ['devA', 'Hub', 3, 9]);
const empty = await unpackBatch(await packBatch({ src: 'd', name: 'n', from: 1, to: 0, total: 0, records: [] }));
assert.deepStrictEqual(empty.records, []);

// Size of a full fake event
const cols = columnsFromConfig(JSON.parse(readFileSync(new URL('../src/config/2026-6329.json', import.meta.url))));
const recs = [];
for (const r of parseTable(sampleTSV()).slice(1)) { const v = {}; cols.forEach((c, i) => (v[c.code] = r[i] ?? '')); recs.push(makeRecord({ id: await contentId(r.join('\t')), dev: 'abcd2345', ev: 'Sample', v, t: 1700000000000 + recs.length * 37000 })); }
const bytes = await packBatch({ src: 'abcd2345', name: 'Hub', from: 1, to: recs.length, total: recs.length, records: recs });
assert.deepStrictEqual((await unpackBatch(bytes)).records, recs.map(portable));
console.log(`full event: ${recs.length} records -> ${(bytes.length / 1024).toFixed(0)} KB compressed`);
console.log('all packet tests passed');

// Extras (form config + schedule) ride along in the header
const ex = { config: { title: 'x', sections: [] }, schedule: { event: 'e', fetched: 5, matches: { 1: { R1: 254 } } }, event: 'Week 1' };
const withEx = await unpackBatch(await packBatch({ src: 's', name: 'Hub', from: 1, to: 1, total: 1, records: odd.slice(0, 1), extras: ex }));
assert.deepStrictEqual(withEx.extras, ex);
console.log('extras round trip passed');
