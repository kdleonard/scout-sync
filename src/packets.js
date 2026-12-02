// What goes inside an animated-QR transfer: a batch of records from one device's
// log, numbered by that device's arrival numbers, compressed.
//
// Shape before compression: lines of text, grouped by kind so they compress well.
//   1  JSON header { v: 1, src, name, from, to, total, codes, devs, evs, t0, extras }
//      (extras: optional { config, schedule } so a hub can hand its setup to scouts)
//   2  record ids, space-separated
//   3  created times, as ms after t0 in base 36, comma-separated
//   4  device number, event number and deleted flag per record ("d.e.x"), comma-separated
//   5  replaced ids per record (space-separated within a record), comma-separated
//   6+ one tab-separated line of values per record, in `codes` order
// Grouping like this keeps a full event close to the size of the plain spreadsheet.

import { portable } from './records.js';

export async function deflate(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
}
export async function inflate(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
}

const MISSING = '\\0';
const escCell = x => (x === undefined || x === null ? MISSING : String(x).replace(/\\/g, '\\\\').replace(/\t/g, '\\t').replace(/\r?\n|\r/g, '\\n'));
const unescCell = s => (s === MISSING ? undefined : s.replace(/\\(.)/g, (_, c) => (c === 't' ? '\t' : c === 'n' ? '\n' : c)));

export async function packBatch({ src, name, from, to, total, records, extras }) {
  const recs = records.map(portable);
  const codes = [...new Set(recs.flatMap(r => Object.keys(r.v)))];
  const devs = [...new Set(recs.map(r => r.dev))], evs = [...new Set(recs.map(r => r.ev ?? ''))];
  const t0 = recs.length ? Math.min(...recs.map(r => r.t)) : 0;
  const di = new Map(devs.map((d, i) => [d, i])), ei = new Map(evs.map((e, i) => [e, i]));
  const lines = [
    JSON.stringify({ v: 1, src, name, from, to, total, codes, devs, evs, t0, ...(extras ? { extras } : {}) }),
    recs.map(r => r.id).join(' '),
    recs.map(r => (r.t - t0).toString(36)).join(','),
    recs.map(r => `${di.get(r.dev)}.${ei.get(r.ev ?? '')}.${r.del ? 1 : 0}`).join(','),
    recs.map(r => r.rep.join(' ')).join(','),
    ...recs.map(r => codes.map(c => escCell(r.v[c])).join('\t')),
  ];
  return deflate(new TextEncoder().encode(lines.join('\n')));
}

export async function unpackBatch(bytes) {
  const [head, ids, times, meta, reps, ...rows] = new TextDecoder().decode(await inflate(bytes)).split('\n');
  const p = JSON.parse(head);
  if (p.v !== 1) throw new Error('This transfer came from a newer version of the app. Reload the page while online to update.');
  if (!ids) return { src: p.src, name: p.name, from: p.from, to: p.to, total: p.total, extras: p.extras, records: [] };
  const T = times.split(','), M = meta.split(','), R = reps.split(',');
  const records = ids.split(' ').map((id, i) => {
    const [d, e, del] = M[i].split('.');
    const vals = rows[i].split('\t'), v = {};
    p.codes.forEach((c, j) => { const x = unescCell(vals[j] ?? MISSING); if (x !== undefined) v[c] = x; });
    const r = { id, t: p.t0 + parseInt(T[i], 36), dev: p.devs[+d], ev: p.evs[+e], rep: R[i] ? R[i].split(' ') : [], v };
    if (del === '1') r.del = 1;
    return r;
  });
  return { src: p.src, name: p.name, from: p.from, to: p.to, total: p.total, extras: p.extras, records };
}
