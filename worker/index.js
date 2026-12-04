// Scout Sync on Cloudflare: serves the app (docs/) and the cloud API under /api.
// Storage is a D1 database bound as env.DB. Cloudflare creates the database on the
// first deploy, and the Worker creates its tables on the first request, so a new
// copy needs no database setup. The first person to open the site picks the team
// password (Setup → Cloud).
//
//   GET  /api/ping                               is there a cloud here? does it need a password yet?
//   POST /api/sync   {action: 'claim', newKey}    set the first password (only while there is none)
//   POST /api/sync   {action, key, ...}           push | pull | events | clear | setkey
//   GET  /api/export.csv?key=…&event=…            current entries, sheet column order (for IMPORTDATA)
//   GET  /api/archive.json?key=…[&event=…]        everything, in the app's backup format

const PULL_LIMIT = 500;

// Same as migrations/0001_init.sql.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS records (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, t INTEGER NOT NULL, dev TEXT NOT NULL, ev TEXT NOT NULL DEFAULT '', rep TEXT NOT NULL DEFAULT '', del INTEGER NOT NULL DEFAULT 0, v TEXT NOT NULL, received INTEGER NOT NULL)`,
  'CREATE INDEX IF NOT EXISTS records_ev ON records(ev)',
  'CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
];
let schemaReady = false;
async function ensureSchema(env) {
  if (schemaReady) return;
  await env.DB.batch(SCHEMA.map(q => env.DB.prepare(q)));
  schemaReady = true;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors({ 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' }) });
    try {
      if (!env.DB) return json({ ok: false, error: 'This site has no database connected' }, 500);
      await ensureSchema(env);
      if (url.pathname === '/api/ping') return json({ ok: true, app: 'scout-sync-cloud', v: 1, needsPassword: !(await setting(env, 'team_key')) });
      if (url.pathname === '/api/sync' && request.method === 'POST') {
        let body;
        try { body = JSON.parse(await request.text()); } catch { return json({ ok: false, error: 'Bad request' }, 400); }
        if (body.action === 'claim') return json(await claim(env, body));
        if (!(await keyOk(env, body.key))) return json({ ok: false, error: 'Wrong team password' }, 403);
        const fn = { push, pull, events, clear, setkey }[body.action];
        return fn ? json(await fn(env, body)) : json({ ok: false, error: 'Unknown action' }, 400);
      }
      if (url.pathname === '/api/export.csv') {
        if (!(await keyOk(env, url.searchParams.get('key')))) return new Response('Wrong team password', { status: 403, headers: cors() });
        return new Response(await exportCsv(env, url.searchParams.get('event')), { headers: cors({ 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'no-store' }) });
      }
      if (url.pathname === '/api/archive.json') {
        if (!(await keyOk(env, url.searchParams.get('key')))) return json({ ok: false, error: 'Wrong team password' }, 403);
        const ev = url.searchParams.get('event');
        const name = `scout-sync-archive-${(ev || 'all-events').replace(/[^\w-]+/g, '_')}-${new Date().toISOString().slice(0, 10)}.json`;
        return new Response(JSON.stringify(await archive(env, ev)), { headers: cors({ 'content-type': 'application/json', 'content-disposition': `attachment; filename="${name}"` }) });
      }
      return json({ ok: false, error: 'Not found' }, 404);
    } catch (e) {
      return json({ ok: false, error: String(e?.message || e) }, 500);
    }
  },
};

/* ---------- helpers ---------- */
function cors(extra = {}) { return { 'access-control-allow-origin': '*', ...extra }; }
function json(o, status = 200) { return new Response(JSON.stringify(o), { status, headers: cors({ 'content-type': 'application/json', 'cache-control': 'no-store' }) }); }
async function setting(env, k, fallback = null) { const r = await env.DB.prepare('SELECT v FROM settings WHERE k = ?').bind(k).first(); return r ? r.v : fallback; }
async function setSetting(env, k, v) { await env.DB.prepare('INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind(k, v).run(); }
// Passwords aren't case-sensitive (tablets love to capitalise the first letter),
// and spaces at either end are ignored.
async function keyOk(env, given) {
  let key = await setting(env, 'team_key');
  if (!key || typeof given !== 'string') return false;
  key = key.trim().toLowerCase(); given = given.trim().toLowerCase();
  if (given.length !== key.length) return false;
  let diff = 0;
  for (let i = 0; i < key.length; i++) diff |= key.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}
function fromRow(r) {
  let v = {};
  try { v = JSON.parse(r.v); } catch { /* keep empty */ }
  const out = { id: r.id, t: r.t, dev: r.dev, ev: r.ev, rep: r.rep ? r.rep.split(' ') : [], v };
  if (r.del) out.del = 1;
  return out;
}

/* ---------- actions ---------- */
async function claim(env, body) {
  const k = String(body.newKey || '').trim();
  if (k.length < 6) return { ok: false, error: 'Use at least 6 characters' };
  // Only succeeds while there is no password, so it can't take over a cloud in use.
  const r = await env.DB.prepare("INSERT OR IGNORE INTO settings (k, v) VALUES ('team_key', ?)").bind(k).run();
  return r.meta?.changes ? { ok: true } : { ok: false, error: 'This cloud already has a team password' };
}

async function push(env, body) {
  const now = Date.now();
  const recs = (body.records || []).filter(r => r && typeof r.id === 'string' && r.id);
  let added = 0;
  const stmt = env.DB.prepare('INSERT OR IGNORE INTO records (id, t, dev, ev, rep, del, v, received) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  for (let i = 0; i < recs.length; i += 100) {
    const res = await env.DB.batch(recs.slice(i, i + 100).map(r => stmt.bind(r.id, Number(r.t) || 0, String(r.dev || ''), String(r.ev || ''), (r.rep || []).join(' '), r.del ? 1 : 0, JSON.stringify(r.v || {}), now)));
    added += res.reduce((n, x) => n + (x.meta?.changes || 0), 0);
  }
  if (Array.isArray(body.columns) && body.columns.length) await setSetting(env, 'columns', JSON.stringify(body.columns));
  if (body.config && typeof body.config === 'object') await setSetting(env, 'config', JSON.stringify(body.config));
  if (body.picklists && typeof body.picklists === 'object') {
    const mine = JSON.parse(await setting(env, 'picklists', '{}'));
    let changed = false;
    for (const [ev, p] of Object.entries(body.picklists)) if (p && (p.updated || 0) > (mine[ev]?.updated || 0)) { mine[ev] = p; changed = true; }
    if (changed) await setSetting(env, 'picklists', JSON.stringify(mine));
  }
  return { ok: true, added };
}

async function pull(env, body) {
  const since = Math.max(0, Number(body.since) || 0);
  const { results } = await env.DB.prepare('SELECT seq, id, t, dev, ev, rep, del, v FROM records WHERE seq > ? ORDER BY seq LIMIT ?').bind(since, PULL_LIMIT).all();
  const next = results.length ? results[results.length - 1].seq : since;
  return { ok: true, records: results.map(fromRow), next, more: results.length === PULL_LIMIT, picklists: JSON.parse(await setting(env, 'picklists', '{}')) };
}

async function events(env) {
  // bytes: the event's share of the stored data (used to size its archive and its part of the database).
  const { results, meta } = await env.DB.prepare('SELECT ev, COUNT(*) AS n, MAX(received) AS last, SUM(LENGTH(id) + LENGTH(v) + LENGTH(rep) + LENGTH(dev) + LENGTH(ev)) AS bytes FROM records GROUP BY ev ORDER BY last DESC').all();
  return { ok: true, events: results, dbBytes: meta?.size_after ?? null, limitBytes: 500 * 1000 * 1000 };
}

// After an event is archived: remove its records from the cloud. Devices keep theirs.
async function clear(env, body) {
  if (typeof body.event !== 'string') return { ok: false, error: 'Say which event to clear' };
  const res = await env.DB.prepare('DELETE FROM records WHERE ev = ?').bind(body.event).run();
  const picks = JSON.parse(await setting(env, 'picklists', '{}'));
  if (picks[body.event]) { delete picks[body.event]; await setSetting(env, 'picklists', JSON.stringify(picks)); }
  return { ok: true, deleted: res.meta?.changes || 0 };
}

async function setkey(env, body) {
  const k = String(body.newKey || '').trim();
  if (k.length < 6) return { ok: false, error: 'Use at least 6 characters' };
  await setSetting(env, 'team_key', k);
  return { ok: true };
}

/* ---------- exports ---------- */
async function recordsFor(env, ev) {
  const q = ev ? env.DB.prepare('SELECT * FROM records WHERE ev = ? ORDER BY seq').bind(ev) : env.DB.prepare('SELECT * FROM records ORDER BY seq');
  return (await q.all()).results.map(fromRow);
}
async function newestEvent(env) {
  const r = await env.DB.prepare('SELECT ev FROM records WHERE ev != \'\' ORDER BY received DESC, seq DESC LIMIT 1').first();
  return r ? r.ev : '';
}
// The current version of each entry: records nobody replaced, minus deletions.
async function exportCsv(env, event) {
  const ev = event || (await newestEvent(env));
  const cols = JSON.parse(await setting(env, 'columns', '[]'));
  const recs = await recordsFor(env, ev);
  const replaced = new Set(recs.flatMap(r => r.rep));
  const heads = recs.filter(r => !replaced.has(r.id) && !r.del);
  const order = cols.length ? cols : [...new Set(heads.flatMap(r => Object.keys(r.v)))].map(code => ({ code, label: code }));
  const num = x => { const n = parseFloat(x); return Number.isNaN(n) ? 1e9 : n; };
  const m = order.find(c => /match/i.test(c.code))?.code, t = order.find(c => c.code === 'robot' || /team/i.test(c.code))?.code;
  heads.sort((a, b) => num(a.v[m]) - num(b.v[m]) || num(a.v[t]) - num(b.v[t]));
  const cell = x => { const s = x === undefined || x === null ? '' : String(x); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [order.map(c => cell(c.label)).join(','), ...heads.map(r => order.map(c => cell(r.v[c.code])).join(','))].join('\r\n') + '\r\n';
}
async function archive(env, ev) {
  const config = JSON.parse(await setting(env, 'config', 'null'));
  const picklists = JSON.parse(await setting(env, 'picklists', '{}'));
  return { app: 'scout-sync', v: 1, device: { id: 'cloud', name: 'Cloud archive' }, exported: Date.now(), event: ev || null, config, picklists: ev ? { [ev]: picklists[ev] } : picklists, records: await recordsFor(env, ev) };
}
