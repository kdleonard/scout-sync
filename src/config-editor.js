// Config editor, modelled on QRScout's: edit the config.json text with live
// checking, load it from a URL or file, download it, reset to the built-in one,
// copy the column names. Save is blocked while there are errors.

const $ = id => document.getElementById(id);
const TYPES = ['text', 'number', 'boolean', 'range', 'select', 'counter', 'multi-counter', 'timer', 'multi-select', 'checkbox-select', 'image', 'action-tracker', 'TBA-team-and-robot', 'TBA-match-number'];
let X = null; // { getConfig, setConfig(config), builtIn, columnNames(config) }

// Returns { config, errors: [..], warnings: [..] } for the editor text.
export function checkConfig(text) {
  const errors = [], warnings = [];
  let config = null;
  try { config = JSON.parse(text); }
  catch (e) {
    const m = String(e.message).match(/position (\d+)/);
    const line = m ? text.slice(0, Number(m[1])).split('\n').length : null;
    return { config: null, errors: [`Not valid JSON${line ? ` (around line ${line})` : ''}: ${e.message}`], warnings };
  }
  if (!config || typeof config !== 'object') return { config: null, errors: ['The config must be a JSON object.'], warnings };
  if (!Array.isArray(config.sections) || !config.sections.length) errors.push('"sections" must be a list with at least one section.');
  const codes = new Map();
  (config.sections || []).forEach((s, si) => {
    const where = `Section ${si + 1}${s?.name ? ` (${s.name})` : ''}`;
    if (!s || typeof s.name !== 'string') errors.push(`${where}: needs a "name".`);
    if (!Array.isArray(s?.fields)) { errors.push(`${where}: "fields" must be a list.`); return; }
    s.fields.forEach((f, fi) => {
      const at = `${where}, field ${fi + 1}${f?.title ? ` "${f.title}"` : ''}`;
      if (!f || typeof f !== 'object') { errors.push(`${at}: must be an object.`); return; }
      for (const k of ['title', 'code', 'type']) if (typeof f[k] !== 'string' || !f[k]) errors.push(`${at}: needs "${k}".`);
      if (typeof f.required !== 'boolean') errors.push(`${at}: "required" must be true or false.`);
      if (f.type && !TYPES.includes(f.type)) errors.push(`${at}: unknown type "${f.type}". Use one of: ${TYPES.join(', ')}.`);
      if (f.code) { if (codes.has(f.code)) errors.push(`${at}: code "${f.code}" is already used by ${codes.get(f.code)}.`); codes.set(f.code, at); }
      if (['select', 'multi-select', 'checkbox-select'].includes(f.type) && (!f.choices || typeof f.choices !== 'object' || !Object.keys(f.choices).length)) errors.push(`${at}: needs "choices", e.g. {"A": "Option A"}.`);
      if (f.type === 'select' && f.defaultValue && f.choices && !(f.defaultValue in f.choices)) warnings.push(`${at}: default "${f.defaultValue}" isn't one of its choices.`);
      if (f.type === 'action-tracker') {
        if (!Array.isArray(f.actions) || !f.actions.length) errors.push(`${at}: needs "actions", e.g. [{"label": "Score", "code": "score"}].`);
        else f.actions.forEach((a, ai) => { if (!a?.label || !a?.code) errors.push(`${at}, action ${ai + 1}: needs "label" and "code".`); });
        if (f.mode && !['tap', 'hold'].includes(f.mode)) errors.push(`${at}: "mode" must be "tap" or "hold".`);
      }
      if (f.formResetBehavior && !['reset', 'preserve', 'increment'].includes(f.formResetBehavior)) errors.push(`${at}: "formResetBehavior" must be reset, preserve or increment.`);
      if (f.type === 'range' && (f.min === undefined || f.max === undefined)) warnings.push(`${at}: ranges usually set "min" and "max".`);
    });
  });
  if (config.scoutSync?.phases && !Array.isArray(config.scoutSync.phases)) errors.push('"scoutSync.phases" must be a list.');
  if (!config.sections?.some(s => s.fields?.some(f => f.type === 'TBA-team-and-robot' || /team/i.test(f.code || '')))) warnings.push('No team field found. Entries need a team number to be useful.');
  if (!config.sections?.some(s => s.fields?.some(f => f.type === 'TBA-match-number' || /match/i.test(f.code || '')))) warnings.push('No match number field found.');
  return { config: errors.length ? null : config, errors, warnings };
}

function setText(t) { $('cfg-text').value = t; validate(); }
function validate() {
  const t = $('cfg-text').value;
  const r = checkConfig(t);
  const fieldCount = r.config ? r.config.sections.reduce((n, s) => n + s.fields.length, 0) : 0;
  $('cfg-status').innerHTML = r.errors.length
    ? `<b class="bad-text">${r.errors.length} problem${r.errors.length === 1 ? '' : 's'}</b><ul>${r.errors.slice(0, 8).map(e => `<li>${esc(e)}</li>`).join('')}</ul>`
    : `<b class="good-text">Looks good</b>: ${r.config.sections.length} sections, ${fieldCount} fields, ${X.columnNames(r.config).length} columns.${r.warnings.length ? `<ul>${r.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}`;
  $('cfg-save').disabled = Boolean(r.errors.length);
  $('cfg-lines').textContent = Array.from({ length: t.split('\n').length }, (_, i) => i + 1).join('\n');
  return r;
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function openConfigEditor() {
  setText(JSON.stringify(X.getConfig(), null, 2));
  $('cfg-dialog').showModal();
}

export async function copyColumnNames(btn) {
  try { await navigator.clipboard.writeText(X.columnNames(X.getConfig()).join('\t')); btn.textContent = 'Copied'; }
  catch { btn.textContent = 'Copy blocked'; }
  setTimeout(() => (btn.textContent = 'Copy column names'), 1500);
}

export function initConfigEditor(ctx) {
  X = ctx;
  $('cfg-text').addEventListener('input', validate);
  $('cfg-text').addEventListener('scroll', () => ($('cfg-lines').scrollTop = $('cfg-text').scrollTop));
  $('cfg-text').addEventListener('keydown', e => { // Tab inserts two spaces
    if (e.key !== 'Tab') return;
    e.preventDefault();
    const t = e.target, a = t.selectionStart;
    t.setRangeText('  ', a, t.selectionEnd, 'end'); validate();
  });
  $('cfg-format').onclick = () => { const r = validate(); if (r.config) setText(JSON.stringify(r.config, null, 2)); };
  $('cfg-reset').onclick = () => { if (confirm('Replace the text with the built-in 2026 config?')) setText(JSON.stringify(X.builtIn, null, 2)); };
  $('cfg-download').onclick = () => download(`${(validate().config?.page_title || 'scout').replace(/\W+/g, '_')}_config.json`, $('cfg-text').value);
  $('cfg-upload').onchange = async e => { const f = e.target.files[0]; if (f) setText(await f.text()); e.target.value = ''; };
  $('cfg-url-load').onclick = async () => {
    const url = $('cfg-url').value.trim(); if (!url) return;
    const msg = $('cfg-url-msg');
    msg.textContent = 'Loading…';
    try {
      const r = await fetch(url, { cache: 'no-cache' });
      if (!r.ok) throw new Error(`the server answered ${r.status}`);
      setText(await r.text()); msg.textContent = 'Loaded. Check it, then Save.';
    } catch (err) { msg.textContent = `Couldn't load it: ${err.message}. Raw GitHub links (raw.githubusercontent.com/…) work best.`; }
  };
  $('cfg-save').onclick = () => {
    const r = validate(); if (!r.config) return;
    X.setConfig(r.config);
    $('cfg-dialog').close();
  };
}
