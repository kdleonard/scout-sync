import assert from 'node:assert';
import { makeRecord, resolve, contentId, differingFields } from '../src/records.js';

const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const view = recs => {
  const r = resolve(recs);
  return JSON.stringify({
    cur: r.current.map(f => f.heads[0].id).sort(),
    conf: r.conflicts.map(f => f.heads.map(h => h.id).sort().join('+')).sort(),
    del: r.deleted.map(f => f.heads[0].id).sort(),
  });
};

// The scenario from the planning chat: scout records 6, laptop corrects to 9,
// the scout's 6 arrives last. 9 must win regardless of arrival order.
const A = makeRecord({ id: 'A', t: 1000, dev: 'phone', ev: 'x', v: { fuel: 6 } });
const B = makeRecord({ id: 'B', t: 2000, dev: 'hub', ev: 'x', v: { fuel: 9 }, rep: ['A'] });
for (const order of [[A, B], [B, A]]) {
  const r = resolve(order);
  assert.strictEqual(r.current.length, 1);
  assert.strictEqual(r.current[0].heads[0].v.fuel, 9);
}
// Correction arriving alone (before the original) still shows as the current value.
assert.strictEqual(resolve([B]).current[0].heads[0].v.fuel, 9);

// Two offline corrections of the same entry -> conflict, not a guess.
const C = makeRecord({ id: 'C', t: 1500, dev: 'tablet', ev: 'x', v: { fuel: 8 }, rep: ['A'] });
let r = resolve([A, B, C]);
assert.strictEqual(r.conflicts.length, 1);
assert.deepStrictEqual(r.conflicts[0].heads.map(h => h.id).sort(), ['B', 'C']);
assert.deepStrictEqual(differingFields(r.conflicts[0].heads), ['fuel']);
// Resolving: a record replacing both heads.
const D = makeRecord({ id: 'D', t: 3000, dev: 'hub', ev: 'x', v: { fuel: 9 }, rep: ['B', 'C'] });
r = resolve([A, B, C, D]);
assert.strictEqual(r.conflicts.length, 0);
assert.strictEqual(r.current[0].heads[0].id, 'D');

// Deletion
const E = makeRecord({ id: 'E', t: 4000, dev: 'hub', ev: 'x', v: {}, rep: ['D'], del: true });
r = resolve([A, B, C, D, E]);
assert.strictEqual(r.current.length, 0);
assert.strictEqual(r.deleted.length, 1);

// Duplicates (the same record received twice) change nothing.
assert.strictEqual(view([A, B, B, A, C]), view([A, B, C]));

// Random histories: every arrival order gives the same view.
for (let trial = 0; trial < 200; trial++) {
  const recs = [];
  for (let i = 0; i < 30; i++) {
    const rep = recs.length && Math.random() < 0.5 ? [recs[Math.floor(Math.random() * recs.length)].id] : [];
    if (rep.length && Math.random() < 0.2 && recs.length > 1) rep.push(recs[Math.floor(Math.random() * recs.length)].id);
    recs.push(makeRecord({ id: 'r' + i, t: i, dev: 'd', ev: 'x', v: { n: i }, rep: [...new Set(rep)], del: Math.random() < 0.05 }));
  }
  const want = view(recs);
  for (let k = 0; k < 5; k++) assert.strictEqual(view(shuffle(recs)), want);
}

// Content ids are stable and distinct.
assert.strictEqual(await contentId('a\tb'), await contentId('a\tb'));
assert.notStrictEqual(await contentId('a\tb'), await contentId('a\tc'));

console.log('all record tests passed');
