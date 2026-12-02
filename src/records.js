// The record format, and how to work out "what's current" from a pile of records.
//
// Records are never changed or deleted. A correction is a new record that lists
// the id(s) it replaces in `rep`. A record nobody replaces is a "head". Records
// linked by replacements form a "family" (one scouting entry and its edits).
//   - one head          -> that's the current version
//   - several heads     -> two devices corrected the same entry without seeing
//                          each other's change: a conflict for a person to pick
//   - head with del:1   -> the entry was deleted
// The answer depends only on which records you have, never on the order they
// arrived in, so every device that holds the same records shows the same data.
//
// Record shape (what travels between devices):
//   id   unique id                       rep  ids this record replaces ([] if original)
//   t    created (ms since 1970)         del  1 if this correction deletes the entry
//   dev  id of the device that made it  v    { fieldCode: value } the form values
//   ev   event name
// Local-only bookkeeping (not sent): seq = arrival number on this device, at = arrival time.

const B32 = 'abcdefghijkmnpqrstuvwxyz23456789'; // no l/o/0/1 to avoid misreads

export function randomId(len = 12) {
  const b = crypto.getRandomValues(new Uint8Array(len));
  return [...b].map(x => B32[x & 31]).join('');
}

// Deterministic id from content, so scanning the same QR code twice is a no-op.
export async function contentId(text) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return 'q' + [...h.slice(0, 11)].map(x => B32[x & 31]).join('');
}

export function makeRecord({ dev, ev, v, rep = [], del = false, id = randomId(), t = Date.now() }) {
  const r = { id, t, dev, ev, rep: [...rep], v: { ...v } };
  if (del) r.del = 1;
  return r;
}

// Strip local bookkeeping before sending a record elsewhere.
export function portable(r) {
  const { id, t, dev, ev, rep, v, del } = r;
  return del ? { id, t, dev, ev, rep, v, del } : { id, t, dev, ev, rep, v };
}

// Build the current view from all records held.
export function resolve(records) {
  const byId = new Map();
  for (const r of records) byId.set(r.id, r);

  // union-find over replacement links (including links to records we don't have yet)
  const parent = new Map();
  const find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const add = x => { if (!parent.has(x)) parent.set(x, x); };
  const union = (a, b) => { add(a); add(b); const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb); };
  const replaced = new Set();
  for (const r of byId.values()) {
    add(r.id);
    for (const p of r.rep) { union(r.id, p); replaced.add(p); }
  }

  const fam = new Map(); // root -> {members, heads}
  for (const r of byId.values()) {
    const k = find(r.id);
    if (!fam.has(k)) fam.set(k, { key: k, members: [], heads: [] });
    const f = fam.get(k);
    f.members.push(r);
    if (!replaced.has(r.id)) f.heads.push(r);
  }

  const current = [], conflicts = [], deleted = [];
  for (const f of fam.values()) {
    f.members.sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1));
    f.heads.sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1));
    if (f.heads.length > 1) conflicts.push(f);
    else if (f.heads.length === 1 && f.heads[0].del) deleted.push(f);
    else if (f.heads.length === 1) current.push(f);
    // zero heads only happens with a replacement cycle, which ids make impossible
  }
  return { byId, families: fam, current, conflicts, deleted };
}

// Values of a conflict's heads that differ, for showing side by side.
export function differingFields(heads) {
  const keys = new Set(heads.flatMap(h => Object.keys(h.v)));
  return [...keys].filter(k => new Set(heads.map(h => String(h.v[k] ?? ''))).size > 1);
}
