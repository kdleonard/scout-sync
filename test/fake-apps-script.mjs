// Runs apps-script/Code.gs unchanged inside a small stand-in for Google Sheets
// and Apps Script, and serves it over HTTP like a deployed web app.
// Usage: node test/fake-apps-script.mjs [port] [teamKey]
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import vm from 'node:vm';

const port = Number(process.argv[2] || 8788), teamKey = process.argv[3] || 'robots';

class Sheet {
  constructor(name) { this.name = name; this.rows = []; }
  getLastRow() { for (let i = this.rows.length - 1; i >= 0; i--) if ((this.rows[i] || []).some(v => v !== '' && v !== undefined && v !== null)) return i + 1; return 0; }
  getRange(r, c, nr = 1, nc = 1) {
    const sh = this;
    return {
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => sh.rows[r - 1 + i]?.[c - 1 + j] ?? '')),
      setValues: vals => { if (vals.length !== nr || vals.some(v => v.length !== nc)) throw new Error(`setValues size mismatch ${vals.length}x${vals[0]?.length} vs ${nr}x${nc}`); vals.forEach((row, i) => { sh.rows[r - 1 + i] ??= []; row.forEach((v, j) => (sh.rows[r - 1 + i][c - 1 + j] = v)); }); },
      clearContent: () => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (sh.rows[r - 1 + i]) sh.rows[r - 1 + i][c - 1 + j] = ''; },
    };
  }
  setFrozenRows() {}
}
const sheets = new Map();
const ss = { getSheetByName: n => sheets.get(n) || null, insertSheet: n => { const s = new Sheet(n); sheets.set(n, s); return s; } };
const props = new Map([['TEAM_KEY', teamKey]]);
const ctx = {
  SpreadsheetApp: { getActive: () => ss, getUi: () => { throw new Error('no UI in tests'); } },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props.get(k) ?? null, setProperty: (k, v) => props.set(k, String(v)) }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  ContentService: { createTextOutput: s => ({ s, setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
  console, JSON, Date, Math, Number, String, Set, Map, Array, Object, isNaN, parseFloat,
};
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), ctx);

createServer((req, res) => {
  const send = (code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type, 'access-control-allow-origin': '*' }); res.end(body); };
  if (req.url.startsWith('/debug/sheet/')) {
    const sh = sheets.get(decodeURIComponent(req.url.slice(13)));
    return send(200, JSON.stringify(sh ? sh.rows.slice(0, sh.getLastRow()) : null));
  }
  if (req.method === 'GET') return send(200, ctx.doGet().s);
  if (req.method === 'OPTIONS') { res.writeHead(405); return res.end(); } // like Apps Script: no preflight support
  let body = '';
  req.on('data', d => (body += d));
  req.on('end', () => { try { send(200, ctx.doPost({ postData: { contents: body } }).s); } catch (e) { send(500, JSON.stringify({ ok: false, error: String(e) })); } });
}).listen(port, () => console.log(`fake Apps Script web app on http://localhost:${port} (team password "${teamKey}")`));
