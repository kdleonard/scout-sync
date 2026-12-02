/**
 * Scout Sync cloud: a Google Sheet that every Scout Sync device can push to and
 * pull from when it has internet.
 *
 * Setup (about 10 minutes, once):
 *  1. Open the team Google Sheet (a copy of your scouting sheet works).
 *  2. Extensions → Apps Script. Replace everything in Code.gs with this file. Save.
 *  3. Back in the sheet, reload it. A "Scout Sync" menu appears.
 *     Scout Sync → Set team password. Pick something the team will type into the app.
 *  4. In Apps Script: Deploy → New deployment → type "Web app".
 *     Execute as: Me.  Who has access: Anyone.  Deploy, allow access, copy the Web app URL.
 *  5. In Scout Sync on any device: Setup → Cloud → paste the URL and the team password → Sync now.
 *     Other devices get the settings with the next QR transfer, or you can type them in.
 *
 * What it keeps:
 *  - "_scout_sync_records": every record from every device, never edited (corrections are new rows).
 *  - "Data Entry": the current version of each entry, in QRScout column order, rebuilt on every
 *    push, so the sheet's own formulas (Averages, Teamref, ...) keep working.
 *  - Picklists (newest wins, per event).
 *
 * If you change this file later: Deploy → Manage deployments → edit → Version: New version → Deploy
 * (the URL stays the same).
 */

const RECORDS = '_scout_sync_records';
const HEAD = ['seq', 'id', 't', 'dev', 'ev', 'rep', 'del', 'values', 'received'];
const DATA_ENTRY = 'Data Entry';
const PULL_LIMIT = 3000;

/* ---------- menu ---------- */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Scout Sync')
    .addItem('Set team password', 'menuSetKey')
    .addItem('Choose event for the Data Entry tab', 'menuChooseEvent')
    .addItem('Rebuild Data Entry now', 'rebuildDataEntry')
    .addItem('Show status', 'menuStatus')
    .addToUi();
}
function menuSetKey() {
  const ui = SpreadsheetApp.getUi();
  const r = ui.prompt('Team password', 'Devices need this to sync. Use letters and numbers.', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK || !r.getResponseText().trim()) return;
  PropertiesService.getScriptProperties().setProperty('TEAM_KEY', r.getResponseText().trim());
  recordsSheet_();
  ui.alert('Saved. Now deploy as a web app (Deploy → New deployment → Web app, access: Anyone) and copy its URL into Scout Sync.');
}
function menuChooseEvent() {
  const ui = SpreadsheetApp.getUi();
  const events = eventsSeen_();
  const r = ui.prompt('Event for the Data Entry tab', `Type the event name exactly as Scout Sync shows it. Leave empty to always use the newest event.\n\nEvents so far: ${events.join(', ') || '(none yet)'}`, ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  PropertiesService.getScriptProperties().setProperty('DATA_ENTRY_EVENT', r.getResponseText().trim());
  rebuildDataEntry();
}
function menuStatus() {
  const p = PropertiesService.getScriptProperties();
  const n = Math.max(0, recordsSheet_().getLastRow() - 1);
  SpreadsheetApp.getUi().alert(`Records stored: ${n}\nTeam password set: ${p.getProperty('TEAM_KEY') ? 'yes' : 'NO - use Set team password'}\nData Entry event: ${p.getProperty('DATA_ENTRY_EVENT') || '(newest)'}\nEvents: ${eventsSeen_().join(', ')}`);
}

/* ---------- web app ---------- */
function doGet() {
  return json_({ ok: true, app: 'scout-sync-cloud', v: 1, message: 'Scout Sync cloud is running. Use this URL in Scout Sync → Setup → Cloud.' });
}

function doPost(e) {
  let body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'Bad request.' }); }
  const key = PropertiesService.getScriptProperties().getProperty('TEAM_KEY');
  if (!key) return json_({ ok: false, error: 'The sheet has no team password yet. In the sheet: Scout Sync → Set team password.' });
  if (body.key !== key) return json_({ ok: false, error: 'Wrong team password.' });
  try {
    if (body.action === 'push') return json_(push_(body));
    if (body.action === 'pull') return json_(pull_(body));
    if (body.action === 'ping') return json_({ ok: true, records: Math.max(0, recordsSheet_().getLastRow() - 1) });
    return json_({ ok: false, error: 'Unknown action.' });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

function push_(body) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = recordsSheet_();
    const last = sh.getLastRow();
    const have = new Set(last > 1 ? sh.getRange(2, 2, last - 1, 1).getValues().map(r => String(r[0])) : []);
    const now = new Date().toISOString();
    const rows = [];
    let seq = Math.max(0, last - 1);
    for (const r of body.records || []) {
      if (!r || !r.id || have.has(String(r.id))) continue;
      have.add(String(r.id));
      rows.push([++seq, String(r.id), Number(r.t) || 0, String(r.dev || ''), String(r.ev || ''), (r.rep || []).join(' '), r.del ? 1 : '', JSON.stringify(r.v || {}), now]);
    }
    if (rows.length) sh.getRange(last + 1, 1, rows.length, HEAD.length).setValues(rows);
    const props = PropertiesService.getScriptProperties();
    if (Array.isArray(body.columns) && body.columns.length) props.setProperty('COLUMNS', JSON.stringify(body.columns));
    if (body.picklists && typeof body.picklists === 'object') {
      const mine = JSON.parse(props.getProperty('PICKLISTS') || '{}');
      for (const ev in body.picklists) {
        const p = body.picklists[ev];
        if (p && (p.updated || 0) > ((mine[ev] && mine[ev].updated) || 0)) mine[ev] = p;
      }
      props.setProperty('PICKLISTS', JSON.stringify(mine));
    }
    if (rows.length) rebuildDataEntry();
    return { ok: true, added: rows.length, seq: seq };
  } finally {
    lock.releaseLock();
  }
}

function pull_(body) {
  const sh = recordsSheet_();
  const last = sh.getLastRow();
  const since = Math.max(0, Number(body.since) || 0);
  const total = Math.max(0, last - 1);
  const count = Math.max(0, Math.min(PULL_LIMIT, total - since));
  const rows = count ? sh.getRange(since + 2, 1, count, HEAD.length).getValues() : [];
  const records = rows.map(fromRow_);
  const props = PropertiesService.getScriptProperties();
  return { ok: true, records: records, next: since + count, more: since + count < total, total: total, picklists: JSON.parse(props.getProperty('PICKLISTS') || '{}') };
}

/* ---------- Data Entry tab: the current version of every entry ---------- */
function rebuildDataEntry() {
  const props = PropertiesService.getScriptProperties();
  const columns = JSON.parse(props.getProperty('COLUMNS') || '[]');
  if (!columns.length) return;
  const sh = recordsSheet_();
  const last = sh.getLastRow();
  if (last < 2) return;
  const records = sh.getRange(2, 1, last - 1, HEAD.length).getValues().map(fromRow_);
  const replaced = new Set();
  records.forEach(r => r.rep.forEach(id => replaced.add(id)));
  // which event goes into Data Entry: the chosen one, or the newest one seen
  let ev = props.getProperty('DATA_ENTRY_EVENT') || '';
  if (!ev) { let best = -1; records.forEach(r => { if (r.ev && r.t > best) { best = r.t; ev = r.ev; } }); }
  const heads = records.filter(r => !replaced.has(r.id) && !r.del && (!ev || r.ev === ev));
  const num = x => { const n = parseFloat(x); return isNaN(n) ? 1e9 : n; };
  const matchCode = (columns.find(c => /match/i.test(c.code)) || {}).code;
  const teamCode = (columns.find(c => c.code === 'robot' || /team/i.test(c.code)) || {}).code;
  heads.sort((a, b) => num(a.v[matchCode]) - num(b.v[matchCode]) || num(a.v[teamCode]) - num(b.v[teamCode]));
  const out = heads.map(r => columns.map(c => toCell_(r.v[c.code])));
  let de = SpreadsheetApp.getActive().getSheetByName(DATA_ENTRY);
  if (!de) de = SpreadsheetApp.getActive().insertSheet(DATA_ENTRY);
  const width = columns.length;
  de.getRange(1, 1, 1, width).setValues([columns.map(c => c.label)]);
  const oldRows = Math.max(0, de.getLastRow() - 1);
  if (oldRows) de.getRange(2, 1, oldRows, width).clearContent();
  if (out.length) de.getRange(2, 1, out.length, width).setValues(out);
}

/* ---------- helpers ---------- */
function recordsSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(RECORDS);
  if (!sh) {
    sh = ss.insertSheet(RECORDS);
    sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]);
    sh.setFrozenRows(1);
  }
  return sh;
}
function fromRow_(row) {
  let v = {};
  try { v = JSON.parse(row[7] || '{}'); } catch (e) { v = {}; }
  const r = { id: String(row[1]), t: Number(row[2]) || 0, dev: String(row[3]), ev: String(row[4]), rep: row[5] ? String(row[5]).split(' ') : [], v: v };
  if (row[6]) r.del = 1;
  return r;
}
// Numbers become numbers and true/false become checkboxes-friendly booleans, like
// typing them in; text that starts like a formula is kept as plain text.
function toCell_(x) {
  if (x === undefined || x === null) return '';
  const s = String(x);
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (/^(true|false)$/i.test(s)) return s.toLowerCase() === 'true';
  if (/^[=+@-]/.test(s)) return "'" + s;
  return s;
}
function eventsSeen_() {
  const sh = recordsSheet_();
  const last = sh.getLastRow();
  if (last < 2) return [];
  return [...new Set(sh.getRange(2, 5, last - 1, 1).getValues().map(r => String(r[0])).filter(Boolean))];
}
function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
