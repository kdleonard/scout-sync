import qrcode from 'qrcode-generator';
import { readBarcodes, prepareZXingModule } from 'zxing-wasm/reader';
import * as b45 from './base45.js';
import { Encoder, Decoder, parseFrame } from './fountain.js';
import { packBatch, unpackBatch } from './packets.js';
import { makeRecord, resolve, contentId, randomId, portable, differingFields } from './records.js';
import { columnsFromConfig, keyColumns, parseScan, looksLikeScan, toRows, toTSV, toCSV, parseTable } from './qrscout.js';
import * as db from './db.js';
import { sampleTSV } from './sample.js';
import builtInConfig from './config/2026-6329.json';
import { initScout, loadScout } from './scout.js';
import { initViews, setData as setViewData, go as goSub, currentSub, openCustomize, initCustomize, hiddenColumns } from './views.js';
import { fetchEventData, forTransfer, mergeReceived } from './tba.js';
import { initConfigEditor, openConfigEditor, copyColumnNames } from './config-editor.js';
import { cloudSync, cloudCall, cloudHere } from './cloud.js';
import { isInstalled, platform, canPrompt, promptInstall, instructions, onInstallChange, askPersist } from './install.js';
import { qrMatrices, fileFrameCount, makeGif, makeVideo, videoType, gifFrames } from './qrfile.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const kb = n => (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
const size = n => n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : `${(n / 1e9).toFixed(2)} GB`;
const ALL = '__all__';

/* ================= state ================= */
const S = {
  device: null,       // {id, name}
  event: '',
  config: null, cols: [], keys: {},
  records: [],        // everything held (with seq)
  view: null,         // resolve() result
  names: {},          // device id -> name, learned from transfers
  sources: {},        // sender device id -> [[from,to],...] ranges received
  eventFilter: null,
  schedule: null,     // { event, fetched, matches: { "12": { R1: 254, ... } } }
  tba: null,          // event data from TBA/Statbotics (see tba.js)
  picklists: {},      // event name -> { tiers, picked, updated }
  teamColors: {},     // team -> { p: primary hex, s: secondary hex } from frc-colors.com
  cloud: null,        // { url, key } of the team cloud (Cloudflare Worker)
  cloudHere: false,   // the app is being served by the Worker, so the cloud is at /api/sync
  useTeamColors: true,
  sort: null,         // entries table sort { code, dir }
};

function toast(msg, ms = 2600) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), ms);
}

let audio = null;
function beep(kind) {
  try {
    audio ??= new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = { good: 1320, dup: 660, bad: 220 }[kind];
    g.gain.setValueAtTime(0.15, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + (kind === 'bad' ? 0.45 : 0.15));
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.5);
  } catch { /* sound is optional */ }
}

function setStatus(msg, kind = '') {
  const s = $('scan-status'); s.textContent = msg; s.className = kind;
}

const devName = id => (id === S.device.id ? S.device.name : S.names[id] || `Device ${String(id).slice(0, 4)}`);
const fmtTime = t => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/* ================= data ================= */
async function load() {
  S.device = await db.getMeta('device', null);
  if (!S.device) {
    S.device = { id: randomId(8), name: '' };
    S.device.name = `Device ${S.device.id.slice(0, 4).toUpperCase()}`;
    await db.setMeta('device', S.device);
  }
  S.event = await db.getMeta('event', '');
  S.names = await db.getMeta('names', {});
  S.sources = await db.getMeta('sources', {});
  S.schedule = await db.getMeta('schedule', null);
  S.tba = await db.getMeta('tba-data', null);
  S.picklists = await db.getMeta('picklists', {});
  S.teamColors = await db.getMeta('team-colors', {});
  S.useTeamColors = await db.getMeta('use-team-colors', true);
  S.cloud = await db.getMeta('cloud', null);
  setConfig(await db.getMeta('config', builtInConfig), false);
  S.records = await db.allRecords();
  refresh();
}

function setConfig(config, save = true) {
  S.config = config;
  S.cols = columnsFromConfig(config);
  S.keys = keyColumns(S.cols);
  if (save) db.setMeta('config', config);
  const desc = `${config.page_title || config.title || 'Config'}: ${S.cols.length} columns.`;
  $('config-desc').textContent = desc; $('sc-config-desc').textContent = desc;
}

async function store(records, via) {
  const added = await db.addRecords(records, via);
  S.records.push(...added);
  refresh();
  if (added.length && via !== 'cloud') soonCloudSync();
  return added;
}

const seqMax = () => S.records.reduce((m, r) => Math.max(m, r.seq || 0), 0);

/* ================= scanning QRScout codes ================= */
async function ingestScan(raw, via = 'scan') {
  let text = raw.replace(/\r?\n$/, '');
  if (!looksLikeScan(text)) return { kind: 'bad', msg: "That doesn't look like a QRScout code." };
  // A scout who changed an entry after committing it adds "~rep:<id of the old version>".
  let rep = [];
  const m = text.match(/\t~rep:([a-z0-9]+)$/);
  if (m) { rep = [m[1]]; text = text.slice(0, m.index); }
  const { values, problem } = parseScan(text, S.cols);
  const rec = makeRecord({ id: await contentId(text), dev: S.device.id, ev: S.event, v: values, rep });
  const added = await store([rec], via);
  const label = entryLabel(values);
  if (!added.length) return { kind: 'dup', msg: `Already have ${label}.` };
  if (problem) return { kind: 'warn', msg: `Added ${label}, but: ${problem}` };
  return { kind: 'good', msg: `Added ${label}.` };
}

function entryLabel(v) {
  const k = S.keys;
  const parts = [];
  if (k.match && v[k.match] !== undefined) parts.push(`match ${v[k.match]}`);
  if (k.team && v[k.team] !== undefined) parts.push(`team ${v[k.team]}`);
  return (parts.join(', ') || 'entry') + (k.scouter && v[k.scouter] ? ` (${v[k.scouter]})` : '');
}

async function scanFeedback(raw, via) {
  const r = await ingestScan(raw, via);
  setStatus(r.msg, { good: 'good', dup: 'warn', warn: 'warn', bad: 'bad' }[r.kind]);
  beep(r.kind === 'warn' ? 'dup' : r.kind);
  return r;
}

// Barcode scanners act as a keyboard: they "type" the code very fast, with Tab
// between fields and usually Enter at the end. Collect those keystrokes here
// (unless the person is typing in a text box) instead of letting Tab move focus.
const wedge = { buf: '', last: 0, timer: null };
function isTyping(el) {
  return el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) && el.type !== 'radio' && el.type !== 'checkbox';
}
document.addEventListener('keydown', e => {
  if (isTyping(e.target) || $('editor').open || $('resolver').open) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const now = performance.now();
  if (now - wedge.last > 600) wedge.buf = '';
  wedge.last = now;
  if (e.key === 'Tab') { e.preventDefault(); wedge.buf += '\t'; }
  else if (e.key === 'Enter') {
    if (looksLikeScan(wedge.buf)) { e.preventDefault(); const t = wedge.buf; wedge.buf = ''; scanFeedback(t, 'scan'); }
    wedge.buf = '';
    return;
  } else if (e.key.length === 1) { wedge.buf += e.key; if (wedge.buf.includes('\t')) e.preventDefault(); }
  else return;
  clearTimeout(wedge.timer);
  // scanners set up without an Enter suffix: commit once the burst of keys stops
  wedge.timer = setTimeout(() => {
    if ((wedge.buf.match(/\t/g) || []).length >= Math.max(3, S.cols.length - 2)) { const t = wedge.buf; wedge.buf = ''; scanFeedback(t, 'scan'); }
  }, 350);
}, true);

$('paste-add').onclick = async () => {
  const lines = $('paste-box').value.split(/\r?\n/).filter(l => l.trim());
  let good = 0, dup = 0, bad = 0;
  for (const l of lines) { const r = await ingestScan(l, 'paste'); r.kind === 'good' || r.kind === 'warn' ? good++ : r.kind === 'dup' ? dup++ : bad++; }
  setStatus(`Pasted: ${good} added, ${dup} already here${bad ? `, ${bad} not recognised` : ''}.`, bad ? 'warn' : 'good');
  if (good) $('paste-box').value = '';
};

/* ================= data view ================= */
function refresh() {
  S.view = resolve(S.records);
  const events = [...new Set(S.records.map(r => r.ev ?? ''))].sort();
  if (S.eventFilter === null || (S.eventFilter !== ALL && !events.includes(S.eventFilter))) S.eventFilter = events.includes(S.event) ? S.event : ALL;
  $('event-filter').innerHTML = [`<option value="${ALL}">All events</option>`, ...events.map(e => `<option value="${esc(e)}">${esc(e || '(no event)')}</option>`)].join('');
  $('event-filter').value = S.eventFilter;

  const conf = S.view.conflicts.length;
  $('conf-badge').hidden = !conf; $('conf-badge').textContent = conf;
  $('conflicts').innerHTML = S.view.conflicts.map((f, i) => `<div class="conflict"><span><b>Two corrections disagree</b> for ${esc(entryLabel(f.heads[0].v))}: ${esc(differingFields(f.heads).map(c => colLabel(c)).join(', ') || 'same values')}.</span><button class="act" data-conf="${i}">Pick one</button></div>`).join('');

  $('dev-label').textContent = `· ${S.device.name}`;
  $('st-seq').textContent = seqMax().toLocaleString();
  renderTable();
  renderSendInfo();
  renderSources();
  $('tba-note').textContent = S.tba ? `TBA data for ${S.tba.event}, updated ${fmtTime(S.tba.fetched)}` : 'No TBA data yet. Add the event key and API key in Setup.';
  if (currentTab === 'data') pushViews();
}
const colLabel = code => S.cols.find(c => c.code === code)?.label ?? code;

function visibleFamilies() {
  const q = $('search').value.trim().toLowerCase();
  const k = S.keys;
  let fams = [...S.view.current, ...S.view.conflicts].filter(f => S.eventFilter === ALL || (f.heads[0].ev ?? '') === S.eventFilter);
  if (q) fams = fams.filter(f => [k.match, k.team, k.scouter, k.station].some(c => c && String(f.heads[0].v[c] ?? '').toLowerCase().includes(q)));
  const sortCode = S.sort?.code ?? k.match, dir = S.sort?.dir ?? 1;
  const val = x => { const n = parseFloat(x); return Number.isNaN(n) ? null : n; };
  const cmp = (a, b) => {
    const x = a.heads[0].v[sortCode], y = b.heads[0].v[sortCode], nx = val(x), ny = val(y);
    if (nx !== null && ny !== null) return nx - ny;
    if (nx !== null || ny !== null) return nx !== null ? -1 : 1;
    return String(x ?? '').localeCompare(String(y ?? ''));
  };
  const blank = f => { const x = f.heads[0].v[sortCode]; return x === undefined || x === null || String(x).trim() === ''; };
  fams.sort((a, b) => (blank(a) - blank(b)) || cmp(a, b) * dir || (val(a.heads[0].v[k.match]) ?? 1e9) - (val(b.heads[0].v[k.match]) ?? 1e9) || (val(a.heads[0].v[k.team]) ?? 0) - (val(b.heads[0].v[k.team]) ?? 0));
  return fams;
}

// With a schedule loaded: is this team actually in this match (and at this station)?
function offSchedule(v) {
  const m = S.schedule?.matches?.[String(v[S.keys.match] ?? '').trim()];
  if (!m) return '';
  const team = String(v[S.keys.team] ?? '').trim(), st = String(v[S.keys.station] ?? '').trim();
  const teams = Object.values(m).map(String);
  if (!teams.includes(team)) return `Team ${team} isn't in match ${v[S.keys.match]} on the schedule (${teams.join(', ')}). Probably a typo in the match or team number.`;
  if (st && m[st] && String(m[st]) !== team) return `The schedule has team ${m[st]} at ${st}, not ${team}.`;
  return '';
}

let showAll = false;
function renderTable() {
  const fams = visibleFamilies();
  const k = S.keys;
  const lead = [k.match, k.team, k.station, k.scouter].filter(Boolean);
  const rest = S.cols.map(c => c.code).filter(c => !lead.includes(c));
  const hide = hiddenColumns();
  const order = [...lead, ...rest].filter(c => !hide.has(c));
  const isNum = c => S.cols.find(x => x.code === c)?.type === 'number';
  const sc = S.sort?.code ?? k.match, sd = S.sort?.dir ?? 1;
  $('table').tHead.innerHTML = `<tr>${order.map(c => `<th class="${isNum(c) ? 'num' : ''}"><button class="sort" data-esort="${esc(c)}">${esc(colLabel(c))}${c === sc ? (sd > 0 ? ' ▲' : ' ▼') : ''}</button></th>`).join('')}</tr>`;
  const limit = showAll ? fams.length : 300;
  $('table').tBodies[0].innerHTML = fams.slice(0, limit).map(f => {
    const h = f.heads[0];
    const off = offSchedule(h.v);
    const cls = [f.heads.length > 1 ? 'disputed' : f.members.length > 1 ? 'edited' : '', off ? 'offsched' : ''].join(' ');
    return `<tr data-fam="${esc(f.key)}" class="${cls}">${order.map(c => `<td class="${isNum(c) ? 'num' : ''}" title="${esc(c === k.team && off ? off : h.v[c])}">${esc(h.v[c])}</td>`).join('')}</tr>`;
  }).join('') || `<tr><td colspan="${order.length}" style="padding:28px;color:var(--mute)">${S.records.length ? 'Nothing matches this search or event.' : 'No entries yet. Scan a QRScout code, receive from another device, or import a sheet in Setup.'}</td></tr>`;
  const offCount = S.schedule ? fams.filter(f => offSchedule(f.heads[0].v)).length : 0;
  const offNote = offCount ? ` <b style="color:#c98a00">${offCount} ${offCount === 1 ? 'entry doesn\'t' : 'entries don\'t'} match the schedule</b> (highlighted; hover the team for details).` : '';
  $('table-note').innerHTML = (fams.length > limit ? `Showing ${limit} of ${fams.length.toLocaleString()} entries. <button class="ghost" id="show-all">Show all</button>` : `${fams.length.toLocaleString()} ${fams.length === 1 ? 'entry' : 'entries'} shown. Click a row to view its history or correct it.`) + offNote;
  if ($('show-all')) $('show-all').onclick = () => { showAll = true; renderTable(); };
  const all = [...S.view.current, ...S.view.conflicts].filter(f => S.eventFilter === ALL || (f.heads[0].ev ?? '') === S.eventFilter);
  $('st-entries').textContent = all.length.toLocaleString();
  $('st-matches').textContent = new Set(all.map(f => f.heads[0].v[k.match]).filter(x => x !== '' && x != null)).size;
  $('st-teams').textContent = new Set(all.map(f => f.heads[0].v[k.team]).filter(x => x !== '' && x != null)).size;
}
$('search').oninput = () => { showAll = false; renderTable(); };
$('table').tHead.onclick = e => {
  const b = e.target.closest('[data-esort]'); if (!b) return;
  const c = b.dataset.esort, cur = S.sort?.code ?? S.keys.match;
  S.sort = { code: c, dir: cur === c ? -(S.sort?.dir ?? 1) : 1 };
  try { localStorage.setItem('scout-sync-esort', JSON.stringify(S.sort)); } catch { /* optional */ }
  renderTable();
};
try { S.sort = JSON.parse(localStorage.getItem('scout-sync-esort') || 'null'); } catch { /* optional */ }
$('event-filter').onchange = e => { S.eventFilter = e.target.value; renderTable(); pushViews(); };
$('an-mode').onchange = () => pushViews();
$('table').tBodies[0].onclick = e => {
  const tr = e.target.closest('tr[data-fam]'); if (!tr) return;
  const f = S.view.families.get(tr.dataset.fam);
  f.heads.length > 1 ? openResolver(f) : openEditor(f);
};
$('conflicts').onclick = e => { const b = e.target.closest('[data-conf]'); if (b) openResolver(S.view.conflicts[+b.dataset.conf]); };

function exportRows() {
  const fams = visibleFamilies().filter(f => f.heads.length === 1).reverse(); // oldest match first, like the sheet
  return toRows(fams.map(f => f.heads[0].v), S.cols);
}
$('copy-rows').onclick = async () => {
  const { header, rows } = exportRows();
  try { await navigator.clipboard.writeText(toTSV(header, rows, false)); toast(`Copied ${rows.length} rows. Paste into the first empty row under your sheet's header.`); }
  catch { toast('Copy was blocked by the browser. Use Download CSV instead.'); }
};
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const fileSafe = s => (s || 'scouting').replace(/[^\w-]+/g, '_');
$('dl-csv').onclick = () => {
  const { header, rows } = exportRows();
  download(`${fileSafe(S.eventFilter === ALL ? 'all-events' : S.eventFilter)}.csv`, '﻿' + toCSV(header, rows), 'text/csv');
};

/* ================= editing and history ================= */
let editing = null;
function fieldInput(col, value) {
  const id = 'f-' + col.code, v = value ?? '';
  if (col.type === 'boolean') return `<label class="check"><input type="checkbox" id="${id}" ${String(v).toLowerCase() === 'true' ? 'checked' : ''}> ${esc(col.label)}</label>`;
  if (col.type === 'select' && col.choices) {
    const opts = Object.entries(col.choices);
    if (v !== '' && !opts.some(([k]) => k === String(v))) opts.unshift([String(v), String(v)]);
    return `<label>${esc(col.label)}<select id="${id}">${opts.map(([k, t]) => `<option value="${esc(k)}" ${k === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  }
  const type = col.type === 'number' ? 'text" inputmode="decimal' : 'text';
  return `<label>${esc(col.label)}<input type="${type}" id="${id}" value="${esc(v)}"></label>`;
}
function readInput(col) {
  const el = $('f-' + col.code);
  if (!el) return undefined;
  return el.type === 'checkbox' ? String(el.checked) : el.value;
}

function openEditor(fam) {
  if (!fam) return;
  editing = fam;
  const h = fam.heads[0];
  $('ed-title').textContent = entryLabel(h.v);
  const sections = [...new Set(S.cols.map(c => c.section))];
  const extra = Object.keys(h.v).filter(c => !S.cols.some(x => x.code === c));
  const history = fam.members.map((m, i) => {
    const prev = fam.members.find(x => m.rep.includes(x.id));
    const changed = prev ? differingFields([prev, m]).map(colLabel) : [];
    const what = m.rep.length > 1 ? 'Picked this version after a disagreement' : m.del ? 'Deleted' : !m.rep.length ? 'Recorded' : changed.length ? `Changed ${changed.join(', ')}` : 'Corrected (no changes)';
    return `<div><b>${esc(what)}</b> · ${esc(fmtTime(m.t))} · ${esc(devName(m.dev))}${m.seq ? ` · #${m.seq} here` : ''}</div>`;
  }).join('');
  $('ed-body').innerHTML = sections.map(s => `<fieldset><legend>${esc(s)}</legend>${S.cols.filter(c => c.section === s).map(c => fieldInput(c, h.v[c.code])).join('')}</fieldset>`).join('')
    + (extra.length ? `<fieldset><legend>Not in current config</legend>${extra.map(c => fieldInput({ code: c, label: c, type: 'text' }, h.v[c])).join('')}</fieldset>` : '')
    + `<div><h2 style="font-size:16px;margin-bottom:8px">History</h2><div class="hist">${history}</div></div>`;
  $('editor').showModal();
}
$('ed-save').onclick = async () => {
  const h = editing.heads[0];
  const v = { ...h.v };
  for (const c of S.cols) { const x = readInput(c); if (x !== undefined) v[c.code] = x; }
  for (const c of Object.keys(h.v)) { const x = readInput({ code: c }); if (x !== undefined) v[c] = x; }
  if (!differingFields([h, { v }]).length) { $('editor').close(); return; }
  await store([makeRecord({ dev: S.device.id, ev: h.ev, v, rep: [h.id] })], 'edit');
  $('editor').close();
  toast('Correction saved. It will travel to other devices with the next sync.');
};
$('ed-delete').onclick = async () => {
  if (!confirm('Delete this entry? Other devices will remove it too after the next sync. Its history is kept.')) return;
  const h = editing.heads[0];
  await store([makeRecord({ dev: S.device.id, ev: h.ev, v: {}, rep: [h.id], del: true })], 'edit');
  $('editor').close();
  toast('Entry deleted.');
};

function openResolver(fam) {
  const diff = differingFields(fam.heads);
  $('rs-body').innerHTML = `<p style="margin:0">${esc(entryLabel(fam.heads[0].v))} was corrected on two devices that hadn't synced with each other. Pick the version to keep. You can still edit it afterwards.</p>
    <div class="pick">${fam.heads.map((h, i) => `<div class="card">
      <div><b>${h.del ? 'Deleted' : 'Version ' + (i + 1)}</b><p class="note">${esc(devName(h.dev))} · ${esc(fmtTime(h.t))}</p></div>
      <dl class="diff">${diff.map(c => `<dt>${esc(colLabel(c))}</dt><dd>${esc(h.v[c] ?? '–')}</dd>`).join('')}</dl>
      <button type="button" class="act mint" data-keep="${i}">Keep this one</button></div>`).join('')}</div>`;
  $('rs-body').onclick = async e => {
    const b = e.target.closest('[data-keep]'); if (!b) return;
    const keep = fam.heads[+b.dataset.keep];
    await store([makeRecord({ dev: S.device.id, ev: keep.ev, v: keep.v, del: !!keep.del, rep: fam.heads.map(h => h.id) })], 'resolve');
    $('resolver').close();
    toast('Resolved.');
  };
  $('resolver').showModal();
}

/* ================= send ================= */
let enc = null, seq = 0, timer = null, sendBatch = null;

// "Setup only" (or a device with no entries yet) sends just the settings a new
// device needs: form, event name, schedule, team password, picklist, team colours.
function selectedRange() {
  const max = seqMax(), mode = document.querySelector('input[name=range]:checked').value;
  if (mode === 'setup' || !max) return { from: 0, to: 0, setup: true };
  const since = mode === 'since' ? Math.max(1, +$('since').value || 1) : 1;
  return { from: since, to: max };
}
function setupSummary() {
  const bits = [`the form (${S.cols.length} columns)`];
  if (S.event) bits.push(`the event name “${S.event}”`);
  if (S.schedule) bits.push('the match schedule');
  if (S.cloud?.key) bits.push('the cloud password');
  if (S.picklists[pickKey()]) bits.push('the picklist');
  return bits.join(', ').replace(/, ([^,]*)$/, ' and $1');
}
function renderSendInfo() {
  const { from, to, setup } = selectedRange();
  if (setup) {
    $('send-count').textContent = 'Setup only';
    $('send-desc').textContent = `${seqMax() ? 'No entries. ' : 'No entries yet, so this is setup only. '}Sends ${setupSummary()}. A new device that scans it is ready to scout.`;
  } else {
    const n = S.records.filter(r => r.seq >= from).length;
    $('send-count').textContent = `${n.toLocaleString()} record${n === 1 ? '' : 's'}`;
    $('send-desc').textContent = `#${from.toLocaleString()} to #${to.toLocaleString()} of ${devName(S.device.id)}'s log, plus the form, schedule and settings`;
  }
  if (!timer) $('since').max = Math.max(1, to);
}

async function buildSend() {
  const { from, to, setup } = selectedRange();
  const records = setup ? [] : S.records.filter(r => r.seq >= from).sort((a, b) => a.seq - b.seq);
  const bytes = await packBatch({ src: S.device.id, name: S.device.name, from, to, total: to, records, extras: { setup: setup || undefined, config: S.config, schedule: S.schedule, event: S.event, tba: setup ? undefined : forTransfer(S.tba), picklists: S.picklists, teamColors: S.teamColors, cloud: S.cloud?.key ? { url: S.cloud.url || (S.cloudHere ? location.origin + '/api/sync' : ''), key: S.cloud.key } : undefined } });
  enc = new Encoder(bytes, +$('frame-size').value);
  seq = 0;
  sendBatch = { from, to, n: records.length, size: bytes.length };
  const fps = +$('fps').value;
  $('fps-out').textContent = fps + ' frames/s';
  $('frame-no').textContent = `${enc.K} frames minimum · ${kb(bytes.length)} compressed · about ${Math.ceil(enc.K * 1.1 / fps)} s if every frame is caught`;
  drawFrame();
}
function drawFrame() {
  const qr = qrcode(0, 'M');
  qr.addData(b45.encode(enc.frame(seq)), 'Alphanumeric');
  qr.make();
  const n = qr.getModuleCount(), quiet = 4, c = $('qr');
  const size = Math.min(c.parentElement.clientWidth - 12, window.innerHeight * 0.78, 900);
  const px = Math.max(1, Math.floor(size / (n + quiet * 2))), dim = px * (n + quiet * 2);
  c.width = c.height = dim;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, dim, dim); g.fillStyle = '#000';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) g.fillRect((x + quiet) * px, (y + quiet) * px, px, px);
}
async function play() {
  await buildSend();
  clearInterval(timer);
  timer = setInterval(() => { seq++; drawFrame(); }, 1000 / +$('fps').value);
  $('play').textContent = 'Stop sending';
}
function stopSend() { clearInterval(timer); timer = null; $('play').textContent = 'Start sending'; }
$('play').onclick = () => (timer ? stopSend() : play());
for (const el of [$('frame-size'), $('fps'), $('since'), ...document.querySelectorAll('input[name=range]')]) {
  el.addEventListener('input', () => { renderSendInfo(); $('fps-out').textContent = $('fps').value + ' frames/s'; if (timer) play(); else buildSend(); });
}
window.addEventListener('resize', () => enc && drawFrame());

// Save the transfer as a looping GIF or a video file.
let saving = false;
async function saveAnim(kind) {
  if (saving) return;
  saving = true;
  const btns = [$('save-gif'), $('save-video')]; btns.forEach(b => (b.disabled = true));
  $('save-out').hidden = true; $('save-out').innerHTML = '';
  try {
    await buildSend();
    const fps = +$('fps').value, count = fileFrameCount(enc.K);
    $('save-status').textContent = 'Drawing frames…';
    await new Promise(r => setTimeout(r, 30));
    const mats = qrMatrices(enc, count);
    let blob, ext;
    if (kind === 'gif') { blob = makeGif(mats, fps); ext = 'gif'; }
    else {
      const secs = Math.ceil(count / fps);
      blob = await makeVideo(mats, fps, { onProgress: f => ($('save-status').textContent = `Recording… ${Math.round(f * secs)} of ${secs} s (keep this tab open)`) });
      ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
    }
    const d = new Date(), z = n => String(n).padStart(2, '0'), stamp = `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}`;
    const name = `scout-sync-${(S.device.name || 'device').replace(/[^\w-]+/g, '-')}-${stamp}.${ext}`;
    const file = new File([blob], name, { type: blob.type });
    const url = URL.createObjectURL(blob);
    $('save-status').textContent = `${name} · ${kb(blob.size)} · ${count} frames, about ${Math.ceil(count / fps)} s per loop.`;
    $('save-out').innerHTML = `<a class="act mint" href="${url}" download="${esc(name)}" style="text-decoration:none">Download</a>`
      + (navigator.canShare?.({ files: [file] }) ? '<button class="ghost" id="save-share">Share…</button>' : '');
    $('save-out').hidden = false;
    const sh = $('save-share');
    if (sh) sh.onclick = () => navigator.share({ files: [file], title: 'Scout Sync data' }).catch(() => {});
  } catch (e) { $('save-status').textContent = "Couldn't make the file: " + e.message; }
  saving = false; btns.forEach(b => (b.disabled = false));
}
$('save-gif').onclick = () => saveAnim('gif');
$('save-video').onclick = () => saveAnim('video');
if (!videoType()) { $('save-video').disabled = true; $('save-video').title = "This browser can't record video."; }

/* ================= receive ================= */
prepareZXingModule({ overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? new URL('zxing_reader.wasm', location.href).href : prefix + path) } });
const detector = 'BarcodeDetector' in window ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;
const useBuiltIn = () => detector && $('reader').value !== 'zxing';
const scratch = document.createElement('canvas');
let stream = null, scanning = false, dec = null, rxStart = 0;
const recentScans = new Map(); // text -> time, so a code held in view isn't processed 30 times a second

async function readCodes(video) {
  if (useBuiltIn()) { try { return (await detector.detect(video)).map(c => c.rawValue); } catch { /* use ZXing */ } }
  const w = video.videoWidth, h = video.videoHeight;
  scratch.width = w; scratch.height = h;
  const g = scratch.getContext('2d', { willReadFrequently: true });
  g.drawImage(video, 0, 0, w, h);
  const found = await readBarcodes(g.getImageData(0, 0, w, h), { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 1 });
  return found.filter(r => r.isValid).map(r => r.text);
}

async function handleCode(text) {
  let f = null;
  try { f = parseFrame(b45.decode(text)); } catch { f = null; }
  if (!f) {
    if (!looksLikeScan(text)) { $('rx-status').textContent = "Saw a QR code that isn't scouting data."; return; }
    const now = Date.now();
    if (now - (recentScans.get(text) || 0) < 4000) return;
    recentScans.set(text, now);
    const r = await ingestScan(text, 'camera');
    $('rx-status').textContent = r.msg;
    beep(r.kind === 'warn' ? 'dup' : r.kind);
    return;
  }
  if (!dec || !dec.matches(f)) {
    dec = new Decoder(f); rxStart = performance.now();
    $('rx-status').textContent = 'Receiving… keep the code in view.';
  }
  let r;
  try { r = dec.add(f); } catch (e) { $('rx-status').textContent = 'That transfer arrived damaged. Starting over.'; dec = null; return; }
  const secs = (performance.now() - rxStart) / 1000;
  $('progress').max = dec.K; $('progress').value = dec.rank;
  $('rx-pct').textContent = Math.floor(100 * dec.rank / dec.K) + '%';
  $('rx-detail').textContent = `${dec.rank} of ${dec.K} pieces · ${secs.toFixed(1)} s`;
  if (r === 'done') await finishTransfer(dec.result, secs);
}

async function finishTransfer(bytes, secs) {
  stopCamera();
  dec = null;
  let batch;
  try { batch = await unpackBatch(bytes); } catch (e) { $('rx-status').textContent = e.message; beep('bad'); return; }
  const fresh = !S.records.length; // a brand-new device takes the sender's form and event without asking
  const added = await store(batch.records, 'transfer');
  S.names[batch.src] = batch.name;
  await db.setMeta('names', S.names);
  if (batch.to) { noteRange(batch.src, batch.from, batch.to); await db.setMeta('sources', S.sources); }
  const offers = await adoptExtras(batch, fresh || !!batch.extras?.setup);
  $('rx-pct').textContent = 'Done';
  const n = batch.records.length, plural = (x, w) => `${x.toLocaleString()} ${w}${x === 1 ? '' : 's'}`;
  if (!n) {
    $('rx-status').innerHTML = `<b>Got ${esc(batch.name)}'s setup in ${secs.toFixed(1)} s.</b>`;
    $('rx-status').insertAdjacentHTML('beforeend', offers);
    beep('good'); if (navigator.vibrate) navigator.vibrate(200);
    refresh(); return;
  }
  $('rx-status').innerHTML = `<b>Received ${plural(n, 'record')} from ${esc(batch.name)} in ${secs.toFixed(1)} s.</b> ${added.length.toLocaleString()} new here, ${(n - added.length).toLocaleString()} already held.`;
  $('rx-status').insertAdjacentHTML('beforeend', offers);
  beep('good'); if (navigator.vibrate) navigator.vibrate(200);
  refresh();
}

// A transfer also carries the sender's form config, match schedule and event name.
// The schedule is adopted if it's newer; config and event are offered, not forced.
async function adoptExtras(batch, autoAdopt = false) {
  const x = batch.extras || {};
  let html = '';
  if (x.schedule && (!S.schedule || (x.schedule.fetched || 0) > (S.schedule.fetched || 0))) {
    S.schedule = x.schedule; await db.setMeta('schedule', S.schedule);
    html += `<br><span class="note">Got ${esc(batch.name)}'s match schedule (${Object.keys(x.schedule.matches || {}).length} matches).</span>`;
  }
  if (x.tba && (!S.tba || x.tba.event === S.tba.event || (x.tba.fetched || 0) > (S.tba.fetched || 0))) {
    const merged = mergeReceived(S.tba, x.tba);
    if (merged !== S.tba) { S.tba = merged; await db.setMeta('tba-data', S.tba); html += `<br><span class="note">Got ${esc(batch.name)}'s TBA data (${esc(x.tba.event)}).</span>`; }
  }
  if (x.cloud?.key) {
    // Fill in whatever this device is missing; never silently replace a password it already has.
    const theirUrl = S.cloudHere && x.cloud.url === location.origin + '/api/sync' ? '' : (x.cloud.url || '');
    const mine = S.cloud || { url: '', key: '' };
    const needUrl = !mine.url && !S.cloudHere && theirUrl, needKey = !mine.key;
    if (needUrl || needKey) {
      S.cloud = { url: needUrl ? theirUrl : mine.url, key: needKey ? x.cloud.key : mine.key }; await db.setMeta('cloud', S.cloud);
      if (needUrl) { await db.setMeta('cloud-pushed', 0); await db.setMeta('cloud-pulled', 0); }
      html += `<br><span class="note">Got ${esc(batch.name)}'s cloud ${needUrl && needKey ? 'address and password' : needUrl ? 'address' : 'password'}. This device will sync with the team cloud whenever it's online.</span>`;
      setTimeout(() => cloudRun(), 1000);
    } else if (mine.key.trim().toLowerCase() !== x.cloud.key.trim().toLowerCase() || (theirUrl && mine.url && mine.url !== theirUrl)) {
      pendingCloud = { url: theirUrl || mine.url, key: x.cloud.key };
      html += `<br><span class="row" style="margin-top:8px"><span>${esc(batch.name)} uses different cloud settings than this device.</span><button class="ghost" data-adopt="cloud">Use theirs</button></span>`;
    }
  }
  if (x.teamColors) {
    const before = Object.keys(S.teamColors).length;
    S.teamColors = { ...x.teamColors, ...S.teamColors };
    if (Object.keys(S.teamColors).length > before) await db.setMeta('team-colors', S.teamColors);
  }
  if (x.picklists) {
    let n = 0;
    for (const [ev, p] of Object.entries(x.picklists)) if ((p?.updated || 0) > (S.picklists[ev]?.updated || 0)) { S.picklists[ev] = p; n++; }
    if (n) { await db.setMeta('picklists', S.picklists); html += `<br><span class="note">Got ${esc(batch.name)}'s newer picklist.</span>`; }
  }
  pendingOffer = {};
  if (autoAdopt) {
    if (x.config && JSON.stringify(x.config) !== JSON.stringify(S.config)) { setConfig(x.config); await loadScout(); html += `<br><span class="note">Now using ${esc(batch.name)}'s form (${esc(x.config.page_title || x.config.title || 'config')}).</span>`; }
    if (x.event && x.event !== S.event) { S.event = x.event; await db.setMeta('event', S.event); S.eventFilter = null; html += `<br><span class="note">New entries will be filed under “${esc(x.event)}”.</span>`; }
    return html;
  }
  if (x.config && JSON.stringify(columnsFromConfig(x.config).map(c => c.code)) !== JSON.stringify(S.cols.map(c => c.code))) {
    pendingOffer.config = x.config;
    html += `<br><span class="row" style="margin-top:8px"><span>${esc(batch.name)} uses a different form (${esc(x.config.page_title || x.config.title || 'config')}).</span><button class="ghost" data-adopt="config">Use their form</button></span>`;
  }
  if (x.event && x.event !== S.event) {
    pendingOffer.event = x.event;
    html += `<br><span class="row" style="margin-top:8px"><span>${esc(batch.name)} is filing entries under “${esc(x.event)}”${S.event ? ` (this device: “${esc(S.event)}”)` : ''}.</span><button class="ghost" data-adopt="event">Use “${esc(x.event)}” here too</button></span>`;
  }
  return html;
}
let pendingOffer = {}, pendingCloud = null;
$('rx-status').addEventListener('click', async e => {
  const b = e.target.closest('[data-adopt]'); if (!b) return;
  if (b.dataset.adopt === 'cloud' && pendingCloud) { const urlChanged = pendingCloud.url !== (S.cloud?.url || ''); S.cloud = pendingCloud; pendingCloud = null; await db.setMeta('cloud', S.cloud); if (urlChanged) { await db.setMeta('cloud-pushed', 0); await db.setMeta('cloud-pulled', 0); } toast('Now using their cloud settings.'); cloudRun(); b.disabled = true; return; }
  if (b.dataset.adopt === 'config' && pendingOffer.config) { setConfig(pendingOffer.config); await loadScout(); toast('Now using their form.'); }
  if (b.dataset.adopt === 'event' && pendingOffer.event) { S.event = pendingOffer.event; await db.setMeta('event', S.event); S.eventFilter = null; toast(`New entries will be filed under “${S.event}”.`); }
  b.disabled = true; b.textContent = 'Done';
  refresh();
});

// Remember which parts of each device's log this device has received.
function noteRange(src, from, to) {
  const rs = [...(S.sources[src] || []), [from, to]].sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const r of rs) { const last = merged[merged.length - 1]; if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]); else merged.push([...r]); }
  S.sources[src] = merged;
}
function renderSources() {
  const items = Object.entries(S.sources).map(([src, rs]) => {
    const upTo = rs[0][0] <= 1 ? rs[0][1] : 0;
    const gap = rs.length > 1 || rs[0][0] > 1;
    return `<li>${esc(devName(src))}: have its log through <b>#${upTo.toLocaleString()}</b>${gap ? ` <span style="color:#c98a00">(with gaps; ask for “Everything” to fill them)</span>` : `. Next time ask for <b>since #${(upTo + 1).toLocaleString()}</b>.`}</li>`;
  });
  $('rx-sources').innerHTML = items.length ? `<ul style="margin:0;padding-left:18px">${items.join('')}</ul>` : '';
}

async function scanLoop(video) {
  scanning = true;
  while (scanning) {
    if (video.readyState >= 2) { for (const t of await readCodes(video)) await handleCode(t); }
    await new Promise(r => requestAnimationFrame(r));
  }
}
async function startCamera() {
  stopCamera();
  const id = $('camera').value;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: id ? { deviceId: { exact: id }, width: { ideal: 1920 }, height: { ideal: 1080 } } : { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false,
    });
  } catch (e) { $('rx-status').textContent = 'Camera unavailable: ' + e.message; return; }
  const video = $('video');
  video.srcObject = stream; await video.play();
  $('cam-btn').textContent = 'Stop camera';
  $('rx-pct').textContent = 'Looking…'; $('progress').value = 0;
  $('rx-detail').textContent = useBuiltIn() ? "Using this device's built-in QR reader." : 'Using the ZXing QR reader.';
  if ($('camera').options.length <= 1) await listCameras();
  scanLoop(video);
}
function stopCamera() {
  scanning = false;
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null; $('cam-btn').textContent = 'Start camera';
  const v = $('video'); if (v.src) { v.pause(); v.removeAttribute('src'); v.load(); }
}
async function listCameras() {
  const cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
  const sel = $('camera'), cur = sel.value;
  sel.innerHTML = '<option value="">Default (back camera)</option>' + cams.map(c => `<option value="${esc(c.deviceId)}">${esc(c.label || 'Camera')}</option>`).join('');
  sel.value = cur;
}
$('cam-btn').onclick = () => (stream || scanning ? stopCamera() : startCamera());

// Read a saved GIF or video instead of the camera.
async function readImage(img) {
  if (useBuiltIn()) { try { return (await detector.detect(img)).map(c => c.rawValue); } catch { /* use ZXing */ } }
  const found = await readBarcodes(img, { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 1 });
  return found.filter(r => r.isValid).map(r => r.text);
}
let fileUrl = null;
$('rx-file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  stopCamera(); dec = null;
  $('progress').value = 0; $('rx-status').textContent = '';
  $('rx-pct').textContent = 'Reading…';
  const isGif = f.type === 'image/gif' || /\.gif$/i.test(f.name);
  if (isGif) {
    let frames = 0;
    try {
      for (const img of gifFrames(new Uint8Array(await f.arrayBuffer()))) {
        frames++;
        for (const t of await readImage(img)) await handleCode(t);
        if (!dec && $('rx-pct').textContent === 'Done') return;
        if (frames % 5 === 0) await new Promise(r => setTimeout(r));
      }
    } catch (err) { $('rx-pct').textContent = 'Ready'; $('rx-status').textContent = err.message; return; }
    if ($('rx-pct').textContent !== 'Done') {
      $('rx-pct').textContent = 'Not enough';
      $('rx-status').textContent = dec ? `That GIF only held ${dec.rank} of the ${dec.K} pieces needed. Ask for a new one.` : "Couldn't find a Scout Sync code in that GIF.";
      dec = null;
    }
    return;
  }
  // A video plays (looping) in the camera box and is scanned like the camera.
  const video = $('video');
  if (fileUrl) URL.revokeObjectURL(fileUrl);
  fileUrl = URL.createObjectURL(f);
  video.srcObject = null; video.src = fileUrl; video.loop = true; video.muted = true;
  try { await video.play(); } catch (err) { $('rx-status').textContent = "Couldn't play that video: " + err.message; return; }
  $('cam-btn').textContent = 'Stop';
  $('rx-detail').textContent = 'Reading the video…';
  const started = performance.now();
  scanning = true;
  (async () => {
    while (scanning) {
      if (video.readyState >= 2) for (const t of await readCodes(video)) await handleCode(t);
      if (performance.now() - started > Math.max(20, (video.duration || 10) * 3) * 1000 && scanning) {
        stopCamera();
        $('rx-pct').textContent = 'Not enough';
        $('rx-status').textContent = dec ? `Only got ${dec.rank} of the ${dec.K} pieces from that video. Try playing it on another screen for the camera, or ask for a GIF.` : "Couldn't find a Scout Sync code in that video.";
        dec = null;
      }
      await new Promise(r => requestAnimationFrame(r));
    }
  })();
};
$('camera').onchange = () => stream && startCamera();
$('reader').onchange = () => stream && startCamera();
if (!detector) $('reader').disabled = true;

/* ================= setup ================= */
$('dev-name').onchange = async e => { S.device.name = e.target.value.trim() || S.device.name; await db.setMeta('device', S.device); refresh(); };
$('event-name').onchange = async e => { S.event = e.target.value.trim(); await db.setMeta('event', S.event); S.eventFilter = null; refresh(); };
$('config-file').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const c = JSON.parse(await f.text());
    if (!Array.isArray(c.sections)) throw new Error('no sections');
    setConfig(c); await loadScout(); refresh(); toast('Config loaded.');
  } catch { toast("That file isn't a QRScout config.json."); }
  e.target.value = '';
};
$('config-reset').onclick = () => { if (!confirm('Switch this device to the built-in 2026 config?')) return; setConfig(builtInConfig); loadScout(); refresh(); toast('Using the built-in 2026 config.'); };
$('config-edit').onclick = openConfigEditor;
$('sc-config-edit').onclick = openConfigEditor;
$('config-copycols').onclick = e => copyColumnNames(e.currentTarget);
$('sc-config-copy').onclick = e => copyColumnNames(e.currentTarget);
initConfigEditor({
  getConfig: () => S.config, builtIn: builtInConfig,
  columnNames: cfg => columnsFromConfig(cfg).map(c => c.label),
  setConfig: async cfg => { setConfig(cfg); await loadScout(); refresh(); toast('Config saved on this device. It goes to other devices with the next transfer.'); },
});

async function importTable(text, ev, via) {
  const rows = parseTable(text);
  if (!rows.length) return 0;
  const labels = S.cols.map(c => c.label);
    // skip header rows, including ones pasted into the middle of a sheet
  const isHeader = r => r.filter((x, i) => x === labels[i]).length >= Math.min(5, labels.length / 2);
  const body = rows.filter(r => !isHeader(r));
  const recs = [];
  for (const r of body) {
    const v = {};
    S.cols.forEach((c, i) => { v[c.code] = r[i] ?? ''; });
    recs.push(makeRecord({ id: await contentId(r.join('\t')), dev: S.device.id, ev, v }));
  }
  return (await store(recs, via)).length;
}
$('import-file').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  const text = await f.text();
  e.target.value = '';
  try {
    if (f.name.endsWith('.json')) {
      const b = JSON.parse(text);
      if (!Array.isArray(b.records)) throw new Error();
      const added = await store(b.records.map(portable), 'restore');
      if (b.picklists) { for (const [ev, p] of Object.entries(b.picklists)) if (p && (p.updated || 0) > (S.picklists[ev]?.updated || 0)) S.picklists[ev] = p; await db.setMeta('picklists', S.picklists); }
      toast(`Restored ${added.length.toLocaleString()} new records (${(b.records.length - added.length).toLocaleString()} already here).`);
    } else {
      const n = await importTable(text, S.event, 'import');
      toast(`Imported ${n.toLocaleString()} new entries into ${S.event || '(no event)'}.`);
    }
  } catch { toast("Couldn't read that file."); }
};
$('backup').onclick = () => {
  const records = [...S.records].sort((a, b) => a.seq - b.seq).map(portable);
  download(`scout-sync-backup-${fileSafe(S.device.name)}-${new Date().toLocaleDateString('en-CA')}.json`, JSON.stringify({ app: 'scout-sync', v: 1, device: S.device, config: S.config, records }), 'application/json');
};
function describeSchedule() {
  const n = S.schedule ? Object.keys(S.schedule.matches || {}).length : 0;
  $('sched-desc').textContent = n ? `${n} qualification matches for ${S.schedule.event || 'this event'}${S.schedule.fetched ? `, loaded ${fmtTime(S.schedule.fetched)}` : ''}. The scout form fills in teams from it, and the Data tab flags entries that don't match.` : $('sched-desc').textContent;
}
async function saveSchedule(sch) { S.schedule = sch; await db.setMeta('schedule', sch); describeSchedule(); refresh(); }
// Team colours from frc-colors.com: the whole event in one request, plus any
// scouted teams it didn't cover. Refreshed at most once a day (or on demand).
async function colorSync(ev, force = false) {
  if (!navigator.onLine) return;
  const last = await db.getMeta('team-colors-fetched', 0);
  const teams = [...new Set(S.view.current.map(f => String(f.heads[0].v[S.keys.team] ?? '').trim()).filter(t => /^\d+$/.test(t)))];
  const missing = teams.filter(t => !S.teamColors[t]);
  if (!force && Date.now() - last < 24 * 3600 * 1000 && !missing.length) return;
  const take = json => { for (const [k, v] of Object.entries(json?.teams || {})) if (v?.colors) S.teamColors[k] = { p: v.colors.primaryHex, s: v.colors.secondaryHex, v: v.colors.verified }; };
  try {
    if (ev) { const r = await fetch(`https://api.frc-colors.com/v1/event/${encodeURIComponent(ev)}`); if (r.ok) take(await r.json()); }
    const still = teams.filter(t => !S.teamColors[t]);
    for (let i = 0; i < still.length; i += 60) {
      const r = await fetch('https://api.frc-colors.com/v1/team?' + still.slice(i, i + 60).map(t => 'team=' + t).join('&'));
      if (r.ok) take(await r.json());
    }
    await db.setMeta('team-colors', S.teamColors); await db.setMeta('team-colors-fetched', Date.now());
    pushViews();
  } catch { /* colours are optional */ }
}

/* ---------- cloud (Cloudflare Worker + D1) ---------- */
let cloudBusy = false, cloudTimer = null;
function setCloudState(kind, text) {
  $('cloud-status').textContent = text;
  const dot = $('cloud-dot');
  dot.hidden = !S.cloud;
  dot.style.background = { ok: 'var(--good)', warn: '#e0a400', bad: '#ff6b6b' }[kind] || 'var(--mute)';
  dot.title = text;
}
function soonCloudSync() { clearTimeout(cloudTimer); cloudTimer = setTimeout(() => cloudRun(), 15000); }
const cloudUrl = () => S.cloud?.url || (S.cloudHere ? location.origin + '/api/sync' : '');
async function cloudRun(manual = false) {
  if (!cloudUrl() || !S.cloud?.key) { if (manual) setCloudState('bad', cloudUrl() ? 'Enter the team password first.' : 'Enter the cloud address and team password first.'); return; }
  if (cloudBusy) return;
  if (!navigator.onLine) { setCloudState('warn', 'Offline. Will sync when this device is back online.'); return; }
  cloudBusy = true;
  setCloudState('', 'Syncing…');
  try {
    const res = await cloudSync({
      url: cloudUrl(), key: S.cloud.key, deviceId: S.device.id, config: S.config,
      records: () => S.records,
      pushedSeq: await db.getMeta('cloud-pushed', 0), pulledSeq: await db.getMeta('cloud-pulled', 0),
      columns: S.cols.map(c => ({ code: c.code, label: c.label })),
      picklists: S.picklists,
      store: recs => store(recs, 'cloud'),
    });
    await db.setMeta('cloud-pushed', res.pushedSeq); await db.setMeta('cloud-pulled', res.pulledSeq);
    let gotPick = false;
    for (const [ev, p] of Object.entries(res.picklists || {})) if ((p?.updated || 0) > (S.picklists[ev]?.updated || 0)) { S.picklists[ev] = p; gotPick = true; }
    if (gotPick) { await db.setMeta('picklists', S.picklists); refresh(); }
    const when = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    setCloudState('ok', `Synced at ${when}: sent ${res.pushed}, received ${res.pulled}.`);
    await db.setMeta('cloud-last', Date.now());
    if (manual) toast(`Cloud sync done: sent ${res.pushed} new, received ${res.pulled} new.`);
    if (currentTab === 'setup') renderCloudEvents();
  } catch (e) {
    setCloudState('bad', `Couldn't sync: ${e.message.replace(/\.$/, '')}.`);
    if (manual) toast(`Cloud sync failed: ${e.message.replace(/\.$/, '')}.`, 5000);
  } finally { cloudBusy = false; }
}
async function saveCloudSettings() {
  const typed = $('cloud-url').value.trim(), key = $('cloud-key').value.trim();
  const url = S.cloudHere && typed === location.origin + '/api/sync' ? '' : typed; // blank = "this site"
  const changed = url !== (S.cloud?.url || '');
  S.cloud = url || key ? { url, key } : null;
  await db.setMeta('cloud', S.cloud);
  if (changed) { await db.setMeta('cloud-pushed', 0); await db.setMeta('cloud-pulled', 0); } // a different sheet: send and fetch everything
}
$('cloud-sync').onclick = async () => { await saveCloudSettings(); cloudRun(true); };
const apiBase = () => cloudUrl().replace(/\/api\/sync$/, '');
async function renderCloudEvents() {
  const box = $('cloud-events');
  updateFormula();
  if (!cloudUrl() || !S.cloud?.key || !navigator.onLine) { box.innerHTML = ''; return; }
  try {
    const { events, dbBytes, limitBytes } = await cloudCall(cloudUrl(), { action: 'events', key: S.cloud.key });
    const stored = events.reduce((a, e) => a + (e.bytes || 0), 0);
    let usage = '';
    if (dbBytes && limitBytes) {
      const pct = dbBytes / limitBytes * 100;
      usage = `<div class="cloud-usage"><div class="note">Database: <b>${size(dbBytes)}</b> of the free plan's ${size(limitBytes)} (${pct < 0.1 ? 'under 0.1' : pct.toFixed(pct < 10 ? 1 : 0)}%)</div>
        <div class="meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct.toFixed(1)}" aria-label="Cloud database used"><span style="width:${Math.min(100, Math.max(pct, 0.5))}%"></span></div></div>`;
    }
    const evLine = e => {
      const bits = [`${e.n.toLocaleString()} records`];
      if (e.bytes != null) {
        bits.push(`archive about ${size(e.bytes + e.n * 65)}`);
        if (dbBytes && stored && events.length > 1) bits.push(`${Math.round(e.bytes / stored * 100)}% of the database`);
      }
      bits.push(`last ${esc(fmtTime(e.last))}`);
      return bits.join(' · ');
    };
    box.innerHTML = events.length ? `<h3 style="margin-top:8px">In the cloud</h3>${usage}${events.map(e => `<div class="cloud-ev"><div><b>${esc(e.ev || '(no event)')}</b><div class="note">${evLine(e)}</div></div>
      <div class="row"><button class="ghost sm" data-archive="${esc(e.ev)}">Archive</button><button class="ghost sm" data-csv="${esc(e.ev)}">CSV</button><button class="ghost sm danger" data-clear="${esc(e.ev)}">Clear…</button></div></div>`).join('')}
      <div class="row" style="margin-top:6px"><button class="ghost sm" data-archive="">Archive everything</button></div>
      <p class="note">Archive downloads a backup file that Setup → Import loads back into any copy of the site. Clear removes an event from the cloud only. Devices keep their copies.</p>` : `${usage}<p class="note">The cloud is empty.</p>`;
  } catch (e) { box.innerHTML = `<p class="note">Couldn't list the cloud's events: ${esc(e.message)}.</p>`; }
}
function updateFormula() {
  const ev = S.eventFilter && S.eventFilter !== ALL ? S.eventFilter : S.event;
  $('cloud-formula').value = cloudUrl() && S.cloud?.key ? `=IMPORTDATA("${apiBase()}/api/export.csv?key=${encodeURIComponent(S.cloud.key)}${ev ? `&event=${encodeURIComponent(ev)}` : ''}")` : 'Set the team password first.';
}
$('cloud-formula-copy').onclick = async () => { try { await navigator.clipboard.writeText($('cloud-formula').value); toast('Formula copied.'); } catch { $('cloud-formula').select(); } };
$('cloud-events').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  const key = encodeURIComponent(S.cloud.key);
  if (b.dataset.archive !== undefined) {
    const ev = b.dataset.archive;
    try {
      const r = await fetch(`${apiBase()}/api/archive.json?key=${key}${ev ? `&event=${encodeURIComponent(ev)}` : ''}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(`the cloud answered ${r.status}`);
      download(`scout-sync-archive-${fileSafe(ev || 'all-events')}-${new Date().toLocaleDateString('en-CA')}.json`, await r.text(), 'application/json');
    } catch (err) { toast(`Couldn't download: ${err.message}.`); }
  } else if (b.dataset.csv !== undefined) {
    try {
      const r = await fetch(`${apiBase()}/api/export.csv?key=${key}&event=${encodeURIComponent(b.dataset.csv)}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(`the cloud answered ${r.status}`);
      download(`${fileSafe(b.dataset.csv || 'entries')}.csv`, '\ufeff' + await r.text(), 'text/csv');
    } catch (err) { toast(`Couldn't download: ${err.message}.`); }
  } else if (b.dataset.clear !== undefined) {
    const ev = b.dataset.clear;
    const typed = prompt(`This removes "${ev || '(no event)'}" from the cloud for everyone. Devices keep their own copies, and nothing is re-sent unless a device is erased or pointed at a new cloud.\n\nDownload the archive first. To confirm, type the event name:`);
    if (typed === null) return;
    if (typed.trim() !== ev) { toast("The name didn't match, so nothing was cleared."); return; }
    try { const r = await cloudCall(cloudUrl(), { action: 'clear', key: S.cloud.key, event: ev }); toast(`Cleared ${r.deleted.toLocaleString()} records from the cloud.`); renderCloudEvents(); }
    catch (err) { toast(`Couldn't clear: ${err.message}.`); }
  }
});
$('cloud-claim').onclick = async () => {
  const k = $('cloud-firstkey').value.trim();
  if (k.length < 6) { toast('Use at least 6 characters.'); return; }
  try {
    await cloudCall(location.origin + '/api/sync', { action: 'claim', newKey: k });
    S.cloudNew = false;
    S.cloud = { url: '', key: k }; await db.setMeta('cloud', S.cloud);
    renderSetup(); toast('Team password set. Type it on the other devices, or pass it on with a QR transfer.');
    cloudRun();
  } catch (err) { toast(`Couldn't set it: ${err.message}.`); S.cloudNew = false; renderSetup(); }
};
$('cloud-setkey').onclick = async () => {
  const k = $('cloud-newkey').value.trim();
  if (k.length < 6) { toast('Use at least 6 characters.'); return; }
  try {
    await cloudCall(cloudUrl(), { action: 'setkey', key: S.cloud?.key, newKey: k });
    S.cloud = { ...(S.cloud || {}), key: k }; await db.setMeta('cloud', S.cloud);
    $('cloud-key').value = k; $('cloud-newkey').value = ''; updateFormula();
    toast('Team password changed. Other devices need the new one.');
  } catch (err) { toast(`Couldn't change it: ${err.message}.`); }
};
for (const id of ['cloud-url', 'cloud-key']) $(id).addEventListener('change', saveCloudSettings);
window.addEventListener('online', () => cloudRun());
setInterval(() => { if (document.visibilityState === 'visible') cloudRun(); }, 2 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') cloudRun(); });

// Refresh event data from TBA whenever online: on start, on reconnect, every 5 minutes, or on demand.
let tbaBusy = false;
async function tbaSync(force = false) {
  const { ev, key } = await db.getMeta('tba', {});
  colorSync(ev, force);
  if (!ev || !key || tbaBusy || !navigator.onLine) return false;
  if (!force && S.tba?.event === ev && Date.now() - (S.tba.fetched || 0) < 4 * 60 * 1000) return false;
  tbaBusy = true;
  try {
    const data = await fetchEventData(ev, key);
    if (data.schedule && Object.keys(data.schedule.matches).length) { S.schedule = data.schedule; await db.setMeta('schedule', S.schedule); }
    delete data.schedule;
    S.tba = data; await db.setMeta('tba-data', S.tba);
    $('tba-status').textContent = `Last refreshed ${fmtTime(data.fetched)}: ${Object.keys(data.oprs).length} OPRs, ${Object.keys(data.coprs).length} component OPRs, ${Object.keys(data.results).length} results, ${Object.keys(data.epa).length} EPAs.`;
    describeSchedule(); refresh();
    return true;
  } catch (e) {
    $('tba-status').textContent = `Couldn't refresh from TBA: ${e.message}.`;
    if (force) toast(`${e.message}. Are you online?`, 4000);
    return false;
  } finally { tbaBusy = false; }
}
$('tba-fetch').onclick = async () => {
  await db.setMeta('tba', { ev: $('tba-event').value.trim().toLowerCase(), key: $('tba-key').value.trim() });
  if (!$('tba-event').value.trim() || !$('tba-key').value.trim()) { toast('Enter the event key and your TBA read API key.'); return; }
  if (await tbaSync(true)) toast('Event data refreshed from TBA.');
};
for (const id of ['tba-event', 'tba-key']) $(id).addEventListener('change', () => db.setMeta('tba', { ev: $('tba-event').value.trim().toLowerCase(), key: $('tba-key').value.trim() }));
window.addEventListener('online', () => tbaSync());
setInterval(() => { if (document.visibilityState === 'visible') tbaSync(); }, 5 * 60 * 1000);
$('sched-apply').onclick = async () => {
  const matches = {};
  for (const r of parseTable($('sched-paste').value)) {
    const n = parseInt(r[0], 10), teams = r.slice(1, 7).map(x => parseInt(String(x).replace(/\D/g, ''), 10));
    if (!Number.isFinite(n) || teams.some(t => !Number.isFinite(t))) continue;
    matches[n] = Object.fromEntries(['R1', 'R2', 'R3', 'B1', 'B2', 'B3'].map((st, i) => [st, teams[i]]));
  }
  if (!Object.keys(matches).length) { toast('No lines looked like: match, R1, R2, R3, B1, B2, B3'); return; }
  await saveSchedule({ event: S.event || 'pasted', fetched: Date.now(), matches });
  toast(`Loaded ${Object.keys(matches).length} matches.`);
};
$('hopper').onclick = async () => {
  try {
    const r = await fetch('events/2026-hopper.tsv');
    if (!r.ok) throw new Error();
    const n = await importTable(await r.text(), '2026 Hopper (real, no comments)', 'import');
    S.eventFilter = '2026 Hopper (real, no comments)';
    refresh();
    toast(n ? `Added ${n.toLocaleString()} entries from the 2026 Hopper division.` : 'The Hopper data is already here.');
  } catch { toast("Couldn't load the Hopper data. Open the app online once so it can be saved for offline use."); }
};
$('sample').onclick = async () => {
  const n = await importTable(sampleTSV(), 'Sample (fake data)', 'import');
  S.eventFilter = 'Sample (fake data)';
  refresh();
  toast(n ? `Added ${n.toLocaleString()} fake entries under "Sample (fake data)".` : 'The sample is already here.');
};
$('erase').onclick = async () => {
  if (!confirm(`Erase all ${S.records.length.toLocaleString()} records from this device? This can't be undone here.`)) return;
  await db.wipe();
  S.records = []; S.names = {}; S.sources = {}; S.event = ''; S.eventFilter = null; S.schedule = null; S.cloud = null;
  setConfig(builtInConfig);
  refresh(); renderSetup();
  toast('This device has been erased.');
};

$('use-team-colors').onchange = async e => { S.useTeamColors = e.target.checked; await db.setMeta('use-team-colors', S.useTeamColors); pushViews(); };
async function renderSetup() {
  $('use-team-colors').checked = S.useTeamColors;
  $('cloud-url').value = S.cloud?.url || (S.cloudHere ? location.origin + '/api/sync' : ''); $('cloud-key').value = S.cloud?.key || '';
  $('cloud-url-note').textContent = S.cloudHere ? 'This site has its own cloud, so this is filled in automatically.' : 'Only needed when this copy of the app is opened from somewhere other than the team’s Cloudflare site.';
  $('cloud-server-box').open = !S.cloudHere && !S.cloud?.url;
  $('cloud-first').hidden = !S.cloudNew;
  renderCloudEvents();
  $('dev-name').value = S.device.name;
  $('event-name').value = S.event;
  $('dev-id').textContent = S.device.id;
  const tba = await db.getMeta('tba', {});
  $('tba-event').value = tba.ev || ''; $('tba-key').value = tba.key || '';
  describeSchedule();
  let state = 'Unknown';
  try {
    const persisted = await navigator.storage?.persisted?.();
    const est = await navigator.storage?.estimate?.();
    state = `${persisted ? 'Kept permanently' : 'May be cleared by the browser if space runs low or the site goes unused. Install the app (above) to keep it.'}${est ? ` · using ${kb(est.usage || 0)}` : ''}`;
  } catch { /* not supported */ }
  $('storage-state').textContent = state;
}

/* ================= install ================= */
function renderInstall() {
  const installed = isInstalled(), { os: realOs, browser } = platform();
  const os = realOs === 'fire' && (browser === 'chrome' || canPrompt()) ? 'android' : realOs; // Chrome on a Fire tablet may be able to install
  $('install-state').textContent = installed ? 'Installed: running as an app.' : os === 'fire' ? "Fire tablets can't install web apps, but it works in Silk, offline too." : canPrompt() ? 'Not installed yet.' : 'Not installed yet. Install it so it works offline and keeps its data.';
  $('install-btn').hidden = installed;
  $('install-btn').textContent = os === 'fire' ? 'How to keep it handy' : 'Install app';
  let dismissed = false; try { dismissed = localStorage.getItem('scout-sync-install-x') === '1'; } catch { /* ignore */ }
  $('install-banner').hidden = installed || dismissed || os === 'fire' || !(os !== 'desktop' || canPrompt());
}
async function startInstall() {
  const outcome = await promptInstall();
  if (outcome) { if (outcome === 'accepted') toast('Installing. Open Scout Sync from its new icon.'); renderInstall(); return; }
  const how = instructions();
  $('install-title').textContent = how.title;
  $('install-steps').innerHTML = how.steps.map(t => `<li>${t}</li>`).join('');
  const arrow = $('install-arrow');
  arrow.className = how.arrow === 'up' ? 'up' : ''; arrow.textContent = how.arrow === 'up' ? '⬆' : '⬇';
  arrow.hidden = !how.arrow;
  $('install-dialog').showModal();
}
$('install-dialog').addEventListener('close', () => ($('install-arrow').hidden = true));
document.addEventListener('click', e => { if (e.target.closest('[data-install]')) startInstall(); });
$('install-banner-x').onclick = () => { try { localStorage.setItem('scout-sync-install-x', '1'); } catch { /* ignore */ } renderInstall(); };
onInstallChange(renderInstall);
matchMedia('(display-mode: standalone)').addEventListener?.('change', renderInstall);
if (isInstalled()) askPersist();
renderInstall();

/* ================= tabs and start ================= */
const TABS = ['scout', 'data', 'send', 'receive', 'setup'];
let currentTab = 'data';
function show(tab) {
  currentTab = tab;
  for (const t of TABS) { $('tab-' + t).setAttribute('aria-selected', t === tab); $('panel-' + t).hidden = t !== tab; }
  try { localStorage.setItem('scout-sync-tab', tab); } catch { /* optional */ }
  if (tab === 'data') goSub(currentSub(), { scroll: false });
  if (tab === 'scout') loadScout();
  if (tab !== 'receive') stopCamera();
  if (tab !== 'send') stopSend();
  if (tab === 'send') { renderSendInfo(); buildSend(); }
  if (tab === 'setup') renderSetup();
  if (location.hash.slice(1) !== tab) history.replaceState(null, '', '#' + tab);
}
for (const t of TABS) $('tab-' + t).onclick = () => show(t);

/* ---------- scout form and analysis ---------- */
initScout({
  getConfig: () => S.config, cols: () => S.cols, getEvent: () => S.event, deviceId: () => S.device.id,
  store, contentId, makeRecord, getMeta: db.getMeta, setMeta: db.setMeta,
  schedule: () => S.schedule,
  mine: () => { const replaced = new Set(S.records.flatMap(r => r.rep)); return S.records.filter(r => r.via === 'scout' && !replaced.has(r.id)).sort((a, b) => a.seq - b.seq); },
});
initViews({
  onSub: sub => { if (sub === 'entries') renderTable(); else pushViews(); },
  savePicklist: async p => { S.picklists[pickKey()] = p; await db.setMeta('picklists', S.picklists); pushViews(); },
});
initCustomize();
$('customize').onclick = () => openCustomize(currentSub(), S.cols, () => { renderTable(); });
const pickKey = () => (S.eventFilter && S.eventFilter !== ALL ? S.eventFilter : S.event || '');
function pushViews() {
  if (currentTab !== 'data' || currentSub() === 'entries') return;
  const ev = S.eventFilter;
  const entries = [...S.view.current, ...S.view.conflicts].filter(f => ev === ALL || (f.heads[0].ev ?? '') === ev).map(f => f.heads[0].v);
  setViewData({ entries, cols: S.cols, keys: S.keys, config: S.config, tba: S.tba, schedule: S.schedule, picklist: S.picklists[pickKey()], mode: $('an-mode').value, teamColors: S.teamColors, useTeamColors: S.useTeamColors });
}
const setHead = () => document.documentElement.style.setProperty('--head', document.querySelector('header').offsetHeight + 'px');
window.addEventListener('resize', setHead); setHead();

(async () => {
  // Small screens can't draw the densest code big enough for another camera to read.
  if (Math.min(screen.width, innerWidth) < 700) $('frame-size').value = '600';
  await load();
  try { await navigator.storage?.persist?.(); } catch { /* optional */ }
  let last = null; try { last = localStorage.getItem('scout-sync-tab'); } catch { /* optional */ }
  const want = location.hash.slice(1);
  show(TABS.includes(want) ? want : TABS.includes(last) ? last : 'data');
  tbaSync();
  const here = await cloudHere();
  S.cloudHere = !!here; S.cloudNew = !!here?.needsPassword;
  if (S.cloudNew) show('setup');
  if (currentTab === 'setup') renderSetup();
  if (cloudUrl() && S.cloud?.key) { setCloudState('', 'Waiting to sync…'); const last = await db.getMeta('cloud-last', 0); if (last) setCloudState('ok', `Last synced ${fmtTime(last)}.`); cloudRun(); }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
