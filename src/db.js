// On-device storage (IndexedDB). Records are only ever added; each new one gets
// the next arrival number ("seq") for this device.

const DB = 'scout-sync', VER = 1;
let dbp = null;

function open() {
  dbp ??= new Promise((res, rej) => {
    const q = indexedDB.open(DB, VER);
    q.onupgradeneeded = () => {
      const db = q.result;
      db.createObjectStore('records', { keyPath: 'id' }).createIndex('seq', 'seq', { unique: true });
      db.createObjectStore('meta');
    };
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
  return dbp;
}
const done = tx => new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = tx.onabort = () => rej(tx.error); });
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export async function allRecords() {
  const db = await open();
  return req(db.transaction('records').objectStore('records').getAll());
}

export async function getMeta(key, fallback) {
  const db = await open();
  const v = await req(db.transaction('meta').objectStore('meta').get(key));
  return v === undefined ? fallback : v;
}
export async function setMeta(key, value) {
  const db = await open();
  const tx = db.transaction('meta', 'readwrite');
  tx.objectStore('meta').put(value, key);
  await done(tx);
}

// Store records not already held. Returns the ones that were new (with seq set).
export async function addRecords(records, via) {
  const db = await open();
  const tx = db.transaction(['records', 'meta'], 'readwrite');
  const rs = tx.objectStore('records'), ms = tx.objectStore('meta');
  let seq = (await req(ms.get('seq'))) ?? 0;
  const added = [];
  for (const r of records) {
    if (await req(rs.getKey(r.id)) !== undefined) continue;
    const stored = { ...r, seq: ++seq, at: Date.now(), via };
    rs.add(stored);
    added.push(stored);
  }
  ms.put(seq, 'seq');
  await done(tx);
  return added;
}

export async function wipe() {
  const db = await open();
  const tx = db.transaction(['records', 'meta'], 'readwrite');
  tx.objectStore('records').clear();
  // Keep this device's identity and arrival counter: other devices remember
  // "I have this device's log up to #N", so numbers must never be reused.
  const ms = tx.objectStore('meta');
  const device = await req(ms.get('device')), seq = await req(ms.get('seq'));
  ms.clear();
  if (device) ms.put(device, 'device');
  if (seq) ms.put(seq, 'seq');
  await done(tx);
}
