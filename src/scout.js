// The scout form: built from a QRScout config.json, works fully offline, and
// produces QRScout-compatible codes (tab-separated values in field order), so a
// hub's barcode scanner, or an old Google Sheet, reads them unchanged.
//
// Every committed entry is also saved on this device with id = hash of the code's
// text, the same id the hub gives it when scanned, so scans and bulk syncs never
// double up. If a scout changes an entry after committing it, the new code ends
// with an extra field "~rep:<old id>" so the hub files it as a correction.

import qrcode from 'qrcode-generator';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];

const STATIONS = ['R1', 'R2', 'R3', 'B1', 'B2', 'B3'];
let X = null;        // context from the hub: { getConfig, getEvent, store, contentId, makeRecord, getMeta, setMeta, deviceId, schedule(), mine(), onCommitted }
let fields = [];     // flattened config fields
let V = {};          // current values, by field code (action trackers keep their own log)
let committed = null; // { id, text } of this form's last commit, while still showing it

/* ---------- values ---------- */
function defaultFor(f) {
  switch (f.type) {
    case 'boolean': return Boolean(f.defaultValue);
    case 'counter': case 'multi-counter': case 'number': case 'range': return f.defaultValue ?? (f.type === 'range' ? f.min ?? 0 : 0);
    case 'TBA-match-number': return f.defaultValue || 1;
    case 'TBA-team-and-robot': return f.defaultValue?.teamNumber ?? '';
    case 'multi-select': case 'checkbox-select': return Array.isArray(f.defaultValue) ? [...f.defaultValue] : [];
    case 'timer': return [];
    case 'action-tracker': return { log: [], elapsed: 0, running: false };
    case 'image': return f.defaultValue ?? '';
    default: return f.defaultValue ?? '';
  }
}
// keepFrom = the finished match's values: set up the next match. Scouter initials and
// driver station stay, the match number goes up by 1, and the team comes from the
// schedule (or is left blank). Other fields follow the config's formResetBehavior.
function resetValues(keepFrom) {
  const next = {};
  const keepCodes = new Set([keyCode('scouter'), keyCode('station')]), matchCode = keyCode('match'), teamCode = keyCode('team');
  for (const f of fields) {
    const old = keepFrom?.[f.code];
    if (keepFrom && f.code === matchCode) next[f.code] = Number.isFinite(Number(old)) && String(old) !== '' ? Number(old) + 1 : defaultFor(f);
    else if (keepFrom && f.code === teamCode) next[f.code] = defaultFor(f);
    else if (keepFrom && (keepCodes.has(f.code) || f.formResetBehavior === 'preserve')) next[f.code] = old;
    else if (keepFrom && f.formResetBehavior === 'increment' && Number.isFinite(Number(old))) next[f.code] = Number(old) + 1;
    else next[f.code] = defaultFor(f);
  }
  V = next;
  fillTeamFromSchedule();
}

// QRScout output order: action trackers expand to <code>_<action>_count and _times.
function outputParts() {
  const parts = [];
  for (const f of fields) {
    const v = V[f.code];
    if (f.type === 'action-tracker') {
      for (const a of f.actions) {
        const evs = v.log.filter(e => e.a === a.code);
        parts.push(String(evs.length));
        parts.push(evs.map(e => (f.mode === 'tap' ? e.t : `${e.t}-${e.end ?? e.t}`)).join(','));
      }
    } else if (f.type === 'multi-select' || f.type === 'checkbox-select') parts.push(v.join(','));
    else if (f.type === 'timer') parts.push(f.outputType === 'list' ? v.map(x => x.toFixed(3)).join(',') : v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(3) : '0');
    else parts.push(String(v ?? ''));
  }
  return parts.map(p => p.replace(/[\t\r\n]+/g, ' '));
}
const missing = () => fields.filter(f => f.required && f.type !== 'action-tracker' && (V[f.code] === '' || V[f.code] === null || V[f.code] === undefined));

/* ---------- rendering ---------- */
export function initScout(ctx) {
  X = ctx;
  $('sc-commit').onclick = commit;
  $('sc-reset').onclick = () => {
    if (!confirm('Reset the form for the next match? Scouter initials and driver station stay, and the match number goes up by 1.')) return;
    resetValues({ ...V }); committed = null; render(); saveDraft(); scrollTo({ top: 0 });
  };
  $('sc-next').onclick = nextMatch;
  $('sc-edit').onclick = () => { $('sc-qr-dialog').close(); };
  $('sc-mine').onclick = e => { const b = e.target.closest('[data-show]'); if (b) showSaved(b.dataset.show); };
  $('sc-form').addEventListener('input', onInput);
  $('sc-form').addEventListener('change', onChange);
  $('sc-form').addEventListener('click', onClick);
  $('sc-form').addEventListener('pointerdown', onHoldStart);
  for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, onHoldEnd, true);
  setInterval(tickTimers, 100);
}

export async function loadScout() {
  const cfg = X.getConfig();
  fields = (cfg.sections || []).flatMap(s => (s.fields || []).map(f => ({ ...f, section: s.name })));
  const draft = await X.getMeta('draft', null);
  if (draft && draft.cfg === cfgKey()) { V = draft.v; committed = draft.committed || null; for (const f of fields) if (!(f.code in V)) V[f.code] = defaultFor(f); for (const f of fields) if (f.type === 'action-tracker') V[f.code].running = false; }
  else resetValues(null);
  render();
}
const cfgKey = () => fields.map(f => f.code).join('|');
let draftTimer = null;
function saveDraft() { clearTimeout(draftTimer); draftTimer = setTimeout(() => X.setMeta('draft', { cfg: cfgKey(), v: V, committed }), 300); }

function render() {
  const sections = [...new Set(fields.map(f => f.section))];
  $('sc-form').style.setProperty('--cols', Math.min(sections.length, 5));
  $('sc-form').innerHTML = sections.map(s => `<section class="sc-card"><h2>${esc(s)}</h2>${fields.filter(f => f.section === s).map(fieldHTML).join('')}</section>`).join('');
  updateStatus(); renderMine();
}

// Compact, QRScout-style fields: a small label (description behind an info button), then the control.
function fieldHTML(f) {
  const v = V[f.code], code = esc(f.code);
  const miss = f.required && (v === '' || v === null || v === undefined) ? ' missing' : '';
  const info = f.description ? `<button type="button" class="sc-info" data-info aria-label="About ${esc(f.title)}">i</button>` : '';
  const desc = f.description ? `<div class="sc-desc" hidden>${esc(f.description)}</div>` : '';
  const label = `<div class="sc-l">${esc(f.title)}${f.required ? '<span class="req" aria-label="required">*</span>' : ''}${info}</div>${desc}`;
  const wrap = inner => `<div class="sc-f${miss}" data-code="${code}">${label}${inner}</div>`;
  switch (f.type) {
    case 'text': return wrap(`<input type="text" id="sc-${code}" data-in="${code}" value="${esc(v)}" ${f.max ? `maxlength="${f.max}"` : ''} autocomplete="off">`);
    case 'number': return wrap(`<input type="number" inputmode="decimal" data-in="${code}" value="${esc(v)}" ${f.min !== undefined ? `min="${f.min}"` : ''} ${f.max !== undefined ? `max="${f.max}"` : ''}>`);
    case 'TBA-match-number': return wrap(stepper(f, v, 1));
    case 'counter': return wrap(stepper(f, v, f.step ?? 1));
    case 'multi-counter': return wrap(`<div class="sc-mc">${[-10, -5, -1].map(d => `<button type="button" class="sc-b" data-step="${code}" data-d="${d}">${d}</button>`).join('')}<output>${esc(v)}</output>${[1, 5, 10].map(d => `<button type="button" class="sc-b plus" data-step="${code}" data-d="${d}">+${d}</button>`).join('')}</div>`);
    case 'range': return wrap(`<div class="sc-range"><input type="range" data-in="${code}" min="${f.min ?? 0}" max="${f.max ?? 10}" step="${f.step ?? 1}" value="${esc(v)}" aria-label="${esc(f.title)}"><output>${esc(v)}</output></div>`);
    case 'boolean': return `<div class="sc-f bool" data-code="${code}"><button type="button" class="sc-check" data-toggle="${code}" aria-pressed="${v ? 'true' : 'false'}"><span class="box" aria-hidden="true"></span>${esc(f.title)}</button></div>`;
    case 'select': {
      const ch = Object.entries(f.choices || {});
      if (ch.length <= 3) return wrap(`<div class="sc-seg">${ch.map(([k, t]) => `<button type="button" data-pick="${code}" data-v="${esc(k)}" aria-pressed="${String(v) === k}">${esc(t)}</button>`).join('')}</div>`);
      return wrap(`<select data-in="${code}" aria-label="${esc(f.title)}"><option value="">${f.required ? 'Choose…' : '–'}</option>${ch.map(([k, t]) => `<option value="${esc(k)}" ${String(v) === k ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`);
    }
    case 'multi-select': case 'checkbox-select':
      return wrap(`<div class="sc-chips">${Object.entries(f.choices || {}).map(([k, t]) => `<button type="button" data-multi="${code}" data-v="${esc(k)}" aria-pressed="${v.includes(k)}">${esc(t)}</button>`).join('')}</div>`);
    case 'TBA-team-and-robot': {
      const opts = scheduleTeams();
      return wrap(`<input type="number" inputmode="numeric" data-in="${code}" value="${esc(v)}" placeholder="Team number" aria-label="${esc(f.title)}">${opts.length ? `<div class="sc-teams">${opts.map(o => `<button type="button" class="${o.st[0] === 'R' ? 'red' : 'blue'}" data-team="${code}" data-v="${esc(o.team)}" data-st="${o.st}" aria-pressed="${String(v) === String(o.team)}" title="${o.st}">${esc(o.team)}</button>`).join('')}</div>` : ''}`);
    }
    case 'timer': return wrap(`<div class="sc-timer"><output data-timer-display="${code}">0.00</output><button type="button" class="sc-b" data-timer="${code}">Start</button><button type="button" class="sc-b" data-timer-undo="${code}" ${v.length ? '' : 'disabled'}>Undo</button></div><div class="note">${v.length ? `${v.length} times · avg ${(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2)} s` : ''}</div>`);
    case 'action-tracker': return actionHTML(f, v);
    case 'image': return '';
    default: return wrap(`<input type="text" data-in="${code}" value="${esc(v)}">`);
  }
}
const stepper = (f, v, step) => `<div class="sc-step"><button type="button" class="sc-b" data-step="${esc(f.code)}" data-d="${-step}" aria-label="Minus ${step}">−${step === 1 ? '' : step}</button><input type="number" inputmode="numeric" data-in="${esc(f.code)}" value="${esc(v)}" aria-label="${esc(f.title)}"><button type="button" class="sc-b plus" data-step="${esc(f.code)}" data-d="${step}" aria-label="Plus ${step}">+${step === 1 ? '' : step}</button></div>`;

function actionHTML(f, v) {
  const t = v.elapsed / 1000, stop = f.autoStopSeconds && v.elapsed >= f.autoStopSeconds * 1000;
  const counts = Object.fromEntries(f.actions.map(a => [a.code, v.log.filter(e => e.a === a.code).length]));
  const last = v.log[v.log.length - 1];
  const lastText = last ? `Last: ${f.actions.find(a => a.code === last.a)?.label ?? last.a} @ ${last.t}s` : (f.mode === 'tap' ? 'Tap when it happens' : 'Hold while it happens');
  return `<div class="sc-f" data-code="${esc(f.code)}">
    <div class="sc-l">${esc(f.title)}<span class="sc-clock" data-clock="${esc(f.code)}">${fmtClock(t)}</span></div>
    <div class="sc-acts">${f.actions.map(a => `<button type="button" class="sc-act" data-act="${esc(f.code)}" data-a="${esc(a.code)}" ${stop ? 'disabled' : ''}><span>${esc(a.label)}</span><b>${counts[a.code]}</b></button>`).join('')}</div>
    <div class="sc-trk-foot"><span class="note">${esc(lastText)}</span><button type="button" class="sc-b sm" data-run="${esc(f.code)}" ${stop ? 'disabled' : ''}>${v.running ? 'Pause' : 'Start'}</button><button type="button" class="sc-b sm" data-undo="${esc(f.code)}" ${v.log.length ? '' : 'disabled'}>Undo</button></div></div>`;
}
const fmtClock = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}`;

/* ---------- interaction ---------- */
function setValue(code, val, rerender = true) {
  V[code] = val;
  const linked = code === keyCode('station') || code === keyCode('match');
  if (linked) fillTeamFromSchedule();
  if (rerender) render();
  else { updateStatus(); if (linked) refreshField(keyCode('team')); }
  if (committed) committed.dirty = true;
  saveDraft();
}
function onInput(e) {
  const code = e.target.dataset.in; if (!code) return;
  const f = fields.find(x => x.code === code);
  let val = e.target.value;
  if (['number', 'counter', 'range', 'TBA-match-number', 'multi-counter'].includes(f.type) && val !== '') val = Number(val);
  if (f.type === 'range') e.target.nextElementSibling.textContent = val;
  setValue(code, val, false);
}
// Redraw just one field (never the one being typed in), so taps elsewhere aren't lost.
function refreshField(code) {
  const f = fields.find(x => x.code === code); if (!f) return;
  const el = $('sc-form').querySelector(`.sc-f[data-code="${CSS.escape(code)}"]`);
  if (!el || el.contains(document.activeElement)) return;
  el.outerHTML = fieldHTML(f);
}
function onChange() { /* values are already stored on input */ }
function onClick(e) {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset;
  if ('info' in d) { const desc = b.closest('.sc-f').querySelector('.sc-desc'); if (desc) desc.hidden = !desc.hidden; return; }
  if (d.step) { const f = fields.find(x => x.code === d.step); let n = (Number(V[d.step]) || 0) + Number(d.d); if (f.min !== undefined) n = Math.max(f.min, n); else n = Math.max(f.type === 'TBA-match-number' ? 1 : 0, n); if (f.max !== undefined) n = Math.min(f.max, n); setValue(d.step, n); }
  else if (d.toggle) setValue(d.toggle, !V[d.toggle]);
  else if (d.pick) setValue(d.pick, V[d.pick] === d.v && !fields.find(x => x.code === d.pick).required ? '' : d.v);
  else if (d.multi) { const s = new Set(V[d.multi]); s.has(d.v) ? s.delete(d.v) : s.add(d.v); setValue(d.multi, [...s]); }
  else if (d.team) { setValue(d.team, Number(d.v)); const st = keyCode('station'); if (st && d.st) setValue(st, d.st); }
  else if (d.run) { const v = V[d.run]; v.running = !v.running; v.last = performance.now(); setValue(d.run, v); }
  else if (d.undo) { V[d.undo].log.pop(); setValue(d.undo, V[d.undo]); }
  else if (d.act) { const f = fields.find(x => x.code === d.act); if (f.mode === 'tap') recordAction(f, d.a); }
  else if (d.timer) { toggleTimer(d.timer); }
  else if (d.timerUndo) { V[d.timerUndo].pop(); setValue(d.timerUndo, V[d.timerUndo]); }
}
function recordAction(f, a, end) {
  const v = V[f.code];
  if (f.autoStopSeconds && v.elapsed >= f.autoStopSeconds * 1000) return;
  if (!v.running) { v.running = true; v.last = performance.now(); }
  v.log.push({ a, t: Number((v.elapsed / 1000).toFixed(1)) });
  if (navigator.vibrate) navigator.vibrate(15);
  setValue(f.code, v);
}
// hold mode: start on press, finish on release
const holds = new Map();
function onHoldStart(e) {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const f = fields.find(x => x.code === b.dataset.act); if (f.mode === 'tap') return;
  const v = V[f.code];
  if (!v.running) { v.running = true; v.last = performance.now(); }
  holds.set(e.pointerId, { f, a: b.dataset.a, t: Number((v.elapsed / 1000).toFixed(1)) });
  b.classList.add('held');
}
function onHoldEnd(e) {
  const h = holds.get(e.pointerId); if (!h) return;
  holds.delete(e.pointerId);
  const v = V[h.f.code];
  v.log.push({ a: h.a, t: h.t, end: Number((v.elapsed / 1000).toFixed(1)) });
  setValue(h.f.code, v);
}
const timers = {};
function toggleTimer(code) {
  if (timers[code]) { V[code].push((performance.now() - timers[code]) / 1000); delete timers[code]; setValue(code, V[code]); }
  else { timers[code] = performance.now(); const b = document.querySelector(`[data-timer="${CSS.escape(code)}"]`); if (b) b.textContent = 'Stop'; }
}
function tickTimers() {
  const now = performance.now();
  for (const f of fields) {
    if (f.type === 'action-tracker' && V[f.code]?.running) {
      const v = V[f.code]; v.elapsed += now - (v.last ?? now); v.last = now;
      if (f.autoStopSeconds && v.elapsed >= f.autoStopSeconds * 1000) { v.elapsed = f.autoStopSeconds * 1000; v.running = false; render(); saveDraft(); continue; }
      const el = document.querySelector(`[data-clock="${CSS.escape(f.code)}"]`); if (el) el.textContent = fmtClock(v.elapsed / 1000);
    }
    if (f.type === 'timer' && timers[f.code]) { const el = document.querySelector(`[data-timer-display="${CSS.escape(f.code)}"]`); if (el) el.textContent = ((now - timers[f.code]) / 1000).toFixed(2); }
  }
}

/* ---------- schedule ---------- */
function keyCode(k) {
  const pick = { match: ['matchNumber', 'match'], team: ['robot', 'teamNumber', 'team'], station: ['driverStation', 'station'], scouter: ['scouter', 'scouterInitials', 'initials'] }[k];
  return fields.find(f => pick.includes(f.code) || (k === 'match' && f.type === 'TBA-match-number') || (k === 'team' && f.type === 'TBA-team-and-robot'))?.code;
}
function scheduleTeams() {
  const sch = X.schedule(), m = sch?.matches?.[String(V[keyCode('match')])];
  return m ? STATIONS.map(st => ({ st, team: m[st] })).filter(o => o.team) : [];
}
function fillTeamFromSchedule() {
  const sch = X.schedule(), mc = keyCode('match'), tc = keyCode('team'), sc = keyCode('station');
  if (!sch || !mc || !tc || !sc) return;
  const team = sch.matches?.[String(V[mc])]?.[V[sc]];
  if (team) V[tc] = Number(team);
}

/* ---------- commit and QR ---------- */
function updateStatus() {
  const miss = missing();
  for (const el of $('sc-form').querySelectorAll('.sc-f[data-code]')) el.classList.toggle('missing', miss.some(f => f.code === el.dataset.code));
  $('sc-commit').disabled = miss.length > 0;
  $('sc-status').textContent = miss.length ? `Still needed: ${miss.map(f => f.title).join(', ')}` : 'Ready to commit.';
  const m = V[keyCode('match')], t = V[keyCode('team')];
  $('sc-title').textContent = `${t ? `Team ${t}` : 'No team yet'} · match ${m ?? '–'}`;
}

async function commit() {
  if (missing().length) return;
  const parts = outputParts();
  const base = parts.join('\t');
  const id = await X.contentId(base);
  let text = base, rep = [];
  if (committed && committed.id !== id) { rep = [committed.id]; text = base + `\t~rep:${committed.id}`; }
  const cols = X.cols();
  const v = Object.fromEntries(cols.map((c, i) => [c.code, parts[i] ?? '']));
  await X.store([X.makeRecord({ id, dev: X.deviceId(), ev: X.getEvent(), v, rep })], 'scout');
  committed = { id, text };
  saveDraft();
  showQR(text);
  renderMine();
}

function drawQR(text, canvas) {
  const qr = qrcode(0, 'L'); qr.addData(text, 'Byte'); qr.make();
  const n = qr.getModuleCount(), quiet = 4;
  const size = Math.min(canvas.parentElement.clientWidth || 360, innerHeight * 0.62, 640);
  const px = Math.max(2, Math.floor(size / (n + quiet * 2))), dim = px * (n + quiet * 2);
  canvas.width = canvas.height = dim;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, dim, dim); g.fillStyle = '#000';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) g.fillRect((x + quiet) * px, (y + quiet) * px, px, px);
}
function showQR(text, title) {
  const d = $('sc-qr-dialog');
  $('sc-qr-title').textContent = title || $('sc-title').textContent;
  $('sc-qr-text').textContent = text.split('\t').slice(0, 6).join(' · ') + ' …';
  d.showModal();
  drawQR(text, $('sc-qr'));
  $('sc-next').hidden = Boolean(title);
  $('sc-edit').textContent = title ? 'Close' : 'Back to the form';
}
function nextMatch() {
  $('sc-qr-dialog').close();
  const keep = { ...V };
  committed = null;
  resetValues(keep);
  render(); saveDraft();
  scrollTo({ top: 0 });
}

function renderMine() {
  const list = X.mine().slice(-8).reverse();
  $('sc-mine').innerHTML = list.length ? list.map(r => {
    const m = r.v[keyCode('match')], t = r.v[keyCode('team')];
    return `<button type="button" class="ghost" data-show="${esc(r.id)}">Match ${esc(m)} · ${esc(t)}</button>`;
  }).join('') : '<span class="note">Nothing committed on this device yet.</span>';
}
function showSaved(id) {
  const r = X.mine().find(x => x.id === id); if (!r) return;
  const text = X.cols().map(c => String(r.v[c.code] ?? '')).join('\t') + (r.rep?.length ? `\t~rep:${r.rep[0]}` : '');
  showQR(text, `Team ${r.v[keyCode('team')] ?? '?'} · match ${r.v[keyCode('match')] ?? '?'}`);
}
