// The Data section's pages: Teams, Team (reference), Match (reference), Compare,
// Picklist and Charts. Everything is computed from the current entries plus any
// TBA data, and driven by the form config so it carries over to next season.
import { teamStats, parseTimes } from './analysis.js';
import { componentLabel } from './tba.js';
import { esc, fmt, pct, tip, setupTooltip, scatter, boxplots, heatmap, histogram, lines, hbars, niceMax, setTeamColors, teamColor as tcol, distinctColors } from './charts.js';

const $ = id => document.getElementById(id);
const HEADLINE = new Set(['counter', 'multi-counter', 'number', 'timer']);
const STATIONS = ['R1', 'R2', 'R3', 'B1', 'B2', 'B3'];
const SUBS = ['entries', 'teams', 'team', 'match', 'compare', 'picklist', 'charts'];
const TIERS = [['t1', 'Tier 1'], ['t2', 'Tier 2'], ['t3', 'Tier 3'], ['t4', 'Tier 4'], ['t5', 'Tier 5'], ['dnp', 'Do not pick']];

let H = null;   // hooks from the hub: { onSub(sub), savePicklist(p), mode() }
let C = null;   // current context: entries, cols, keys, config, tba, schedule, ourTeam, picklist
let ST = null;  // teamStats result
let BY = new Map(); // team -> stats
let MET = [];   // metric registry
const V = { sub: 'entries', team: null, match: null, compare: [], rank: null, minN: 3, tcols: { scout: true, rate: false, tba: true, copr: false }, sort: { id: 'team', dir: 1 }, chart: 'scatter', sx: null, sy: null, cm: null, pool: null, sel: null, showPicked: true, showAllRank: false };
try { Object.assign(V, JSON.parse(localStorage.getItem('scout-sync-views') || '{}'), { sel: null }); } catch { /* optional */ }
const save = () => { try { localStorage.setItem('scout-sync-views', JSON.stringify({ sub: V.sub, team: V.team, match: V.match, compare: V.compare, rank: V.rank, minN: V.minN, tcols: V.tcols, sort: V.sort, chart: V.chart, sx: V.sx, sy: V.sy, cm: V.cm, pool: V.pool, showPicked: V.showPicked })); } catch { /* optional */ } };

export const currentSub = () => V.sub;

/* ============ customize: what each page shows ============ */
// hidden.m: metric ids hidden everywhere; hidden.b[sub]: section ids hidden on that page; hidden.cols: Entries columns
let hidden = { m: [], b: {}, cols: [] };
try { hidden = { m: [], b: {}, cols: [], ...JSON.parse(localStorage.getItem('scout-sync-hide') || '{}') }; } catch { /* optional */ }
const saveHidden = () => { try { localStorage.setItem('scout-sync-hide', JSON.stringify(hidden)); } catch { /* optional */ } };
export const hiddenColumns = () => new Set(hidden.cols);
const isHidden = id => hidden.m.includes(id);
const showBlock = (sub, id) => !(hidden.b[sub] || []).includes(id);
const BLOCKS = {
  teams: [['rank', 'Rank teams'], ['table', 'All teams table']],
  team: [['summary', 'Summary numbers'], ['matches', 'Matches table'], ['timelines', 'Match timelines'], ['permatch', 'Per-match charts'], ['field', 'Against the field'], ['outcomes', 'Outcomes'], ['rates', 'How often'], ['coprs', 'Component OPRs and EPA breakdown'], ['tags', 'Tags']],
  match: [['alliances', 'Alliance cards'], ['preds', 'Prediction'], ['scouted', 'Scouted in this match'], ['breakdown', 'Official score breakdown']],
  compare: [['tiles', 'Summary cards'], ['permatch', 'Per-match charts'], ['field', 'Against the field'], ['outcomes', 'Outcomes'], ['rates', 'How often'], ['coprs', 'Component OPRs and EPA breakdown'], ['tags', 'Tags'], ['when', 'When they act']],
  charts: [['scatter', 'Scatter'], ['spread', 'Consistency'], ['heat', 'Heatmap'], ['dist', 'Distribution'], ['scores', 'Event scores'], ['quality', 'Scouting check']],
  picklist: [['values', 'Metric value under each team']],
};
let onCustomized = () => {};
export function openCustomize(sub, cols, after) {
  onCustomized = after;
  const d = $('cust-dialog'), body = $('cust-body');
  const box = (kind, id, label, on) => `<label class="check"><input type="checkbox" data-cust="${kind}" data-id="${esc(id)}" ${on ? 'checked' : ''}> ${esc(label)}</label>`;
  const group = (title, items, kind) => items.length ? `<fieldset class="cust-group"><legend>${esc(title)}</legend><div class="cust-actions"><button type="button" class="ghost sm" data-custall="${kind}" data-on="1">All</button><button type="button" class="ghost sm" data-custall="${kind}" data-on="0">None</button></div>${items.join('')}</fieldset>` : '';
  let html = '';
  if (sub === 'entries') {
    html = `<p class="note">Choose which columns the Entries table shows. Exports still include every column.</p>` + group('Columns', cols.map(c => box('col', c.code, c.label, !hidden.cols.includes(c.code))), 'col');
  } else {
    html += BLOCKS[sub] ? group(sub === 'charts' ? 'Chart types' : 'Sections on this page', BLOCKS[sub].map(([id, l]) => box('block', id, l, showBlock(sub, id))), 'block') : '';
    if (sub !== 'picklist' && ALL_MET.length) {
      html += `<p class="note">Metrics you untick disappear from every Data page (tables, charts, comparisons and menus).</p>`;
      const groups = [...new Set(ALL_MET.map(m => m.group))];
      html += groups.map(g => group(g, ALL_MET.filter(m => m.group === g).map(m => box('metric', m.id, m.label, !isHidden(m.id))), 'metric:' + g)).join('');
    }
  }
  body.innerHTML = html || '<p class="note">Nothing to customize on this page.</p>';
  body.dataset.sub = sub;
  d.showModal();
}
function applyCustom(input) {
  const sub = $('cust-body').dataset.sub, id = input.dataset.id, on = input.checked;
  const toggle = (list, x) => (on ? list.filter(y => y !== x) : [...new Set([...list, x])]);
  if (input.dataset.cust === 'col') hidden.cols = toggle(hidden.cols, id);
  else if (input.dataset.cust === 'block') hidden.b[sub] = toggle(hidden.b[sub] || [], id);
  else hidden.m = toggle(hidden.m, id);
}
export function initCustomize() {
  $('cust-body').addEventListener('change', e => { if (e.target.dataset.cust) { applyCustom(e.target); saveHidden(); refreshAfterCustom(); } });
  $('cust-body').addEventListener('click', e => {
    const b = e.target.closest('[data-custall]'); if (!b) return;
    for (const i of b.closest('fieldset').querySelectorAll('input[data-cust]')) { i.checked = b.dataset.on === '1'; applyCustom(i); }
    saveHidden(); refreshAfterCustom();
  });
  $('cust-reset').onclick = () => {
    const sub = $('cust-body').dataset.sub;
    if (sub === 'entries') hidden.cols = []; else { hidden.b[sub] = []; hidden.m = []; }
    saveHidden(); refreshAfterCustom();
    for (const i of $('cust-body').querySelectorAll('input[data-cust]')) i.checked = true;
  };
}
function refreshAfterCustom() { if (C) { buildMetrics(); render(); } onCustomized(); }

/* ============ setup ============ */
export function initViews(hooks) {
  H = hooks;
  setupTooltip($('panel-data'));
  for (const s of SUBS) $('sub-btn-' + s).onclick = () => go(s);
  $('panel-data').addEventListener('click', onClick);
  $('panel-data').addEventListener('change', onChange);
  $('panel-data').addEventListener('submit', onSubmit);
  $('panel-data').addEventListener('dragstart', e => { const c = e.target.closest?.('[data-chip]'); if (c) { e.dataTransfer.setData('text/plain', c.dataset.chip); e.dataTransfer.effectAllowed = 'move'; } });
  $('panel-data').addEventListener('dragover', e => { if (e.target.closest?.('[data-drop]')) { e.preventDefault(); e.target.closest('[data-drop]').classList.add('over'); } });
  $('panel-data').addEventListener('dragleave', e => e.target.closest?.('[data-drop]')?.classList.remove('over'));
  $('panel-data').addEventListener('drop', e => {
    const z = e.target.closest?.('[data-drop]'); if (!z) return;
    e.preventDefault(); z.classList.remove('over');
    const before = e.target.closest('[data-chip]')?.dataset.chip;
    movePick(e.dataTransfer.getData('text/plain'), z.dataset.drop, before);
  });
  let rz = null;
  window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (!$('panel-data').hidden && V.sub !== 'entries') render(); }, 150); });
}

export function go(sub, opts = {}) {
  if (!SUBS.includes(sub)) sub = 'entries';
  V.sub = sub;
  if (opts.team) V.team = String(opts.team);
  if (opts.match) V.match = String(opts.match);
  for (const s of SUBS) { $('sub-btn-' + s).setAttribute('aria-selected', s === sub); $('sub-' + s).hidden = s !== sub; }
  save();
  H.onSub(sub);
  if (sub !== 'entries' && C) render();
  if (opts.scroll !== false) window.scrollTo({ top: 0 });
}

export function setData(ctx) {
  C = ctx;
  setTeamColors(ctx.teamColors, ctx.useTeamColors);
  ST = teamStats(ctx.entries, ctx.cols, ctx.keys, ctx.mode);
  BY = new Map(ST.teams.map(t => [t.team, t]));
  buildMetrics();
  if (V.sub !== 'entries') render();
}

/* ============ metrics registry ============ */
let ALL_MET = [];
function buildMetrics() {
  const M = ST.metrics, t = C.tba || {};
  MET = [
    ...M.numeric.map(c => ({ id: 'n:' + c.code, label: c.short, group: 'Scouting (average per match)', col: c, get: x => BY.get(x)?.num[c.code]?.mean, spread: x => BY.get(x)?.num[c.code] })),
    ...M.boolean.map(c => ({ id: 'b:' + c.code, label: c.short, group: 'Scouting (share of matches)', rate: true, fmt: pct, get: x => BY.get(x)?.bool[c.code]?.rate })),
  ];
  if (Object.keys(t.oprs || {}).length) MET.push(
    { id: 'tba:opr', label: 'OPR', group: 'TBA', tba: true, get: x => t.oprs[x]?.opr },
    { id: 'tba:dpr', label: 'DPR', group: 'TBA', tba: true, low: true, get: x => t.oprs[x]?.dpr },
    { id: 'tba:ccwm', label: 'CCWM', group: 'TBA', tba: true, get: x => t.oprs[x]?.ccwm });
  if (Object.keys(t.rankings || {}).length) {
    MET.push({ id: 'tba:rank', label: 'Rank', group: 'TBA', tba: true, low: true, int: true, get: x => t.rankings[x]?.rank });
    const names = t.rankStats?.length ? t.rankStats : ['Ranking score'];
    names.forEach((n, i) => MET.push({ id: 'tba:rs' + i, label: i === 0 ? n || 'Ranking score' : n, group: 'TBA', tba: true, get: x => t.rankings[x]?.stats?.[i] ?? (i === 0 ? t.rankings[x]?.rp : undefined) }));
  }
  if (Object.keys(t.epa || {}).length) MET.push(
    { id: 'epa:total', label: 'EPA', group: 'Statbotics', tba: true, get: x => t.epa[x]?.total },
    { id: 'epa:unitless', label: 'Unitless EPA', group: 'Statbotics', tba: true, get: x => t.epa[x]?.unitless });
  const epaParts = [...new Set(Object.values(t.epa || {}).flatMap(e => Object.keys(e.parts || {})))];
  for (const k of epaParts) MET.push({ id: 'epa:' + k, label: `EPA ${componentLabel(k).toLowerCase()}`, group: 'Statbotics EPA breakdown', copr: true, get: x => t.epa[x]?.parts?.[k] });
  for (const comp of Object.keys(t.coprs || {})) MET.push({ id: 'copr:' + comp, label: componentLabel(comp), group: 'Component OPRs (TBA)', copr: true, get: x => t.coprs[comp][x] });
  for (const m of MET) { const g = m.get; m.get = x => { const v = g(Number(x)) ?? g(String(x)); return Number.isFinite(v) ? v : NaN; }; }
  // outcomes (choice fields) and tags can be hidden too
  const extra = [...M.select.map(c => ({ id: 's:' + c.code, label: c.short, group: 'Scouting (outcomes)', get: () => NaN, nonNumeric: true })),
    ...M.multi.map(c => ({ id: 't:' + c.code, label: c.short, group: 'Scouting (tags)', get: () => NaN, nonNumeric: true }))];
  ALL_MET = [...MET, ...extra];
  MET = MET.filter(m => !isHidden(m.id));
}
const metric = id => MET.find(m => m.id === id);
const mfmt = (m, v) => (m?.fmt ? m.fmt(v) : fmt(v));
// Headline numbers: counters/numbers that were actually used (non-zero in at least 10% of team-matches).
const used = code => { const vs = ST.teams.flatMap(t => t.perMatch.map(m => m.v[code])).filter(Number.isFinite); return vs.length && vs.filter(v => v !== 0).length / vs.length >= 0.1; };
const headlines = () => ST.metrics.numeric.filter(c => HEADLINE.has(c.kind) && used(c.code) && !isHidden('n:' + c.code));
// Things that can be added up across an alliance (counts, not times or ratings).
const summable = () => headlines().filter(c => c.kind === 'counter' || c.kind === 'multi-counter');
function metricOptions(sel, filter = () => true) {
  const groups = [...new Set(MET.filter(filter).map(m => m.group))];
  return groups.map(g => `<optgroup label="${esc(g)}">${MET.filter(m => m.group === g && filter(m)).map(m => `<option value="${esc(m.id)}" ${m.id === sel ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}</optgroup>`).join('');
}
function allTeams() {
  const set = new Set(ST.teams.map(t => t.team));
  for (const k of Object.keys(C.tba?.oprs || {})) set.add(String(k));
  for (const m of Object.values(C.schedule?.matches || {})) for (const tm of Object.values(m)) set.add(String(tm));
  return [...set].filter(Boolean).sort((a, b) => Number(a) - Number(b));
}
// share of teams this team beats on a metric (respecting "lower is better")
function percentile(m, team) {
  const v = m.get(team); if (!Number.isFinite(v)) return NaN;
  const vs = allTeams().map(m.get).filter(Number.isFinite);
  if (vs.length < 2) return NaN;
  return vs.filter(x => (m.low ? x > v : x < v)).length / (vs.length - 1);
}
const defaultRank = () => (metric('epa:total') ? 'epa:total' : metric('tba:opr') ? 'tba:opr' : null) ?? (headlines().find(c => /tele/i.test(c.section)) ? 'n:' + headlines().find(c => /tele/i.test(c.section)).code : MET[0]?.id);
const teamColor = (team, list) => distinctColors(list)[team] || 'var(--s1)';

/* ============ events ============ */
function onClick(e) {
  const b = e.target.closest('button, [data-team], [data-match], tr[data-team]'); if (!b) return;
  const d = b.dataset;
  if (d.chip !== undefined && V.sub === 'picklist') { V.sel = V.sel === d.chip ? null : d.chip; render(); return; }
  if (d.pickmove) { movePick(V.sel, d.pickmove); return; }
  if (d.picktoggle) { togglePicked(V.sel); return; }
  if (d.unpick) { V.compare = V.compare.filter(t => t !== d.unpick); save(); render(); return; }
  if (d.addcompare) { if (!V.compare.includes(d.addcompare)) V.compare = [...V.compare, d.addcompare].slice(-3); go('compare'); return; }
  if (d.teamnav) { const ts = allTeams(), i = ts.indexOf(V.team); V.team = ts[(i + Number(d.teamnav) + ts.length) % ts.length]; save(); render(); return; }
  if (d.matchnav) { const ms = matchNumbers(), i = ms.indexOf(Number(V.match)); V.match = String(ms[Math.max(0, Math.min(ms.length - 1, (i < 0 ? 0 : i) + Number(d.matchnav)))]); save(); render(); return; }
  if (d.nextus) { const n = nextOurMatch(); if (n) { V.match = String(n); save(); render(); } return; }
  if (d.ourteam) { V.team = String(C.ourTeam); save(); render(); return; }
  if (d.sort) { V.sort = { id: d.sort, dir: V.sort.id === d.sort ? -V.sort.dir : (d.sort === 'team' ? 1 : (metric(d.sort)?.low ? 1 : -1)) }; save(); render(); return; }
  if (d.chart) { V.chart = d.chart; save(); render(); return; }
  if (d.morerank !== undefined) { V.showAllRank = !V.showAllRank; render(); return; }
  if (d.copyteams !== undefined) { copyTeamsTable(b); return; }
  if (d.pickreset !== undefined) { if (confirm('Clear the whole picklist for this event?')) { H.savePicklist({ tiers: {}, picked: [], updated: Date.now() }); } return; }
  if (d.match) { go('match', { match: d.match }); return; }
  if (d.team) { go('team', { team: d.team }); return; }
}
function onChange(e) {
  const id = e.target.id;
  if (id === 'rank-metric') { V.rank = e.target.value; V.showAllRank = false; }
  else if (id === 'rank-min') V.minN = Number(e.target.value);
  else if (id.startsWith('tcol-')) V.tcols[id.slice(5)] = e.target.checked;
  else if (id === 'ch-x') V.sx = e.target.value;
  else if (id === 'ch-y') V.sy = e.target.value;
  else if (id === 'ch-m') V.cm = e.target.value;
  else if (id === 'ch-preset') { const p = presets().find(x => x.id === e.target.value); if (p) { V.sx = p.x; V.sy = p.y; } }
  else if (id === 'pool-sort') V.pool = e.target.value;
  else if (id === 'show-picked') V.showPicked = e.target.checked;
  else return;
  save(); render();
}
function onSubmit(e) {
  e.preventDefault();
  const f = e.target, v = (f.querySelector('input')?.value || '').trim();
  if (!v) return;
  if (f.id === 'team-form') { V.team = v; }
  else if (f.id === 'match-form') { V.match = v; }
  else if (f.id === 'cmp-form') { if (!V.compare.includes(v)) V.compare = [...V.compare, v].slice(-3); f.reset(); }
  save(); render();
}

function render() {
  if (!C || V.sub === 'entries') return;
  ({ teams: renderTeams, team: renderTeam, match: renderMatch, compare: renderCompare, picklist: renderPicklist, charts: renderCharts })[V.sub]?.();
}

/* ============ Teams ============ */
function renderTeams() {
  if (!metric(V.rank)) V.rank = defaultRank();
  const m = metric(V.rank);
  const el = $('sub-teams');
  if (!m) { el.innerHTML = empty(); return; }
  const teams = allTeams();
  let rows = teams.map(t => ({ t, v: m.get(t), s: m.spread?.(t) })).filter(r => Number.isFinite(r.v));
  const hidden = m.spread ? rows.filter(r => (r.s?.n ?? 0) < V.minN).length : 0;
  if (m.spread) rows = rows.filter(r => (r.s?.n ?? 0) >= V.minN);
  rows.sort((a, b) => (m.low ? a.v - b.v : b.v - a.v));
  const shown = V.showAllRank ? rows : rows.slice(0, 24);
  el.innerHTML = `<div class="card" ${showBlock('teams', 'rank') ? '' : 'hidden'}>
      <div class="row" style="justify-content:space-between"><h2>Rank teams</h2>
        <div class="row"><select id="rank-metric" aria-label="Rank by">${metricOptions(V.rank)}</select>
        ${m.spread ? `<select id="rank-min" aria-label="Minimum matches">${[1, 2, 3, 5].map(n => `<option value="${n}" ${n === V.minN ? 'selected' : ''}>${n === 1 ? 'Any number of matches' : `${n}+ matches`}</option>`).join('')}</select>` : ''}</div></div>
      <div id="rank-chart"></div>
      <div class="row" style="justify-content:space-between"><p class="note">${m.spread ? 'Bar: average per match. Thin line: the middle half of that team’s matches. ' : ''}${m.low ? 'Lower is better. ' : ''}Tap a team for its page.${hidden ? ` ${hidden} team${hidden === 1 ? '' : 's'} with fewer than ${V.minN} matches hidden.` : ''}</p>
      ${rows.length > 24 ? `<button class="ghost" data-morerank>${V.showAllRank ? 'Show top 24' : `Show all ${rows.length}`}</button>` : ''}</div>
    </div>
    <div class="card" ${showBlock('teams', 'table') ? '' : 'hidden'}><div class="row" style="justify-content:space-between"><h2>All teams</h2><button class="ghost" data-copyteams>Copy table</button></div>
      <div class="row">${[['scout', 'Scouting averages'], ['rate', 'How often'], ['tba', 'TBA & EPA'], ['copr', 'Component OPRs']].map(([k, l]) => `<label class="check"><input type="checkbox" id="tcol-${k}" ${V.tcols[k] ? 'checked' : ''}> ${l}</label>`).join('')}</div>
      <div class="table-wrap"><table id="teams-table"></table></div></div>`;
  const max = m.low ? Math.max(...rows.map(r => r.v)) : undefined;
  hbars($('rank-chart'), shown.map(r => ({ id: r.t, label: r.t, value: m.low ? max - r.v + 1 : r.v, lo: m.spread ? r.s.q1 : NaN, hi: m.spread ? r.s.q3 : NaN, color: tcol(r.t),
    tip: tip([mfmt(m, r.v), `Team ${r.t} · ${m.label}`, m.spread ? `Middle half: ${fmt(r.s.q1)}–${fmt(r.s.q3)}` : '', m.spread ? `${r.s.n} matches` : ''] ) })), { fmt: v => (m.low ? mfmt(m, max - v + 1) : mfmt(m, v)) });
  renderTeamsTable();
}
function teamsTableCols() {
  const sel = MET.filter(m => (m.col && V.tcols.scout) || (m.rate && V.tcols.rate) || (m.tba && V.tcols.tba) || (m.copr && V.tcols.copr));
  return [{ id: 'team', label: 'Team', get: t => Number(t) }, { id: 'matches', label: 'Scouted', get: t => BY.get(t)?.matches ?? 0, int: true }, ...sel];
}
function renderTeamsTable() {
  const cols = teamsTableCols();
  const col = cols.find(c => c.id === V.sort.id) || cols[0];
  const rows = allTeams().sort((a, b) => { const x = col.get(a), y = col.get(b); const nx = Number.isFinite(x) ? x : (V.sort.dir > 0 ? Infinity : -Infinity), ny = Number.isFinite(y) ? y : (V.sort.dir > 0 ? Infinity : -Infinity); return (nx - ny) * V.sort.dir || Number(a) - Number(b); });
  $('teams-table').innerHTML = `<thead><tr>${cols.map(c => `<th class="${c.id === 'team' ? '' : 'num'}"><button class="sort" data-sort="${esc(c.id)}" title="${esc(c.group || '')}">${esc(c.label)}${c.id === V.sort.id ? (V.sort.dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>`).join('')}</tr></thead>
    <tbody>${rows.map(t => `<tr data-team="${esc(t)}" class="${String(C.ourTeam) === t ? 'ours' : ''}">${cols.map(c => `<td class="${c.id === 'team' ? '' : 'num'}">${c.id === 'team' ? esc(t) : esc(c.int ? String(c.get(t)) : mfmt(c, c.get(t)))}</td>`).join('')}</tr>`).join('')}</tbody>`;
}
async function copyTeamsTable(btn) {
  const cols = teamsTableCols();
  const text = [cols.map(c => c.label), ...allTeams().map(t => cols.map(c => { const v = c.id === 'team' ? t : c.get(t); return Number.isFinite(v) ? Math.round(v * 1000) / 1000 : (c.id === 'team' ? t : ''); }))].map(r => r.join('\t')).join('\n');
  try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; } catch { btn.textContent = 'Copy blocked'; }
  setTimeout(() => (btn.textContent = 'Copy table'), 1500);
}

/* ============ Team reference ============ */
function teamMatches(team) {
  // every match this team is scheduled for or was scouted in
  const out = new Map();
  for (const [n, m] of Object.entries(C.schedule?.matches || {})) for (const st of STATIONS) if (String(m[st]) === team) out.set(Number(n), { n: Number(n), st });
  for (const pm of BY.get(team)?.perMatch || []) { const n = Number(pm.match); if (!out.has(n)) out.set(n, { n, st: null }); out.get(n).pm = pm; }
  for (const [n, r] of Object.entries(C.tba?.results || {})) {
    const i = r.red.indexOf(Number(team)), j = r.blue.indexOf(Number(team));
    if (i >= 0 || j >= 0) { const k = Number(n); if (!out.has(k)) out.set(k, { n: k, st: i >= 0 ? 'R' + (i + 1) : 'B' + (j + 1) }); out.get(k).res = r; }
  }
  return [...out.values()].filter(x => Number.isFinite(x.n)).sort((a, b) => a.n - b.n);
}
function alliances(n) {
  const m = C.schedule?.matches?.[n], r = C.tba?.results?.[n];
  if (m) return { red: ['R1', 'R2', 'R3'].map(s => String(m[s] ?? '')), blue: ['B1', 'B2', 'B3'].map(s => String(m[s] ?? '')) };
  if (r) return { red: r.red.map(String), blue: r.blue.map(String) };
  // fall back to scouted stations
  const red = [], blue = [];
  for (const t of ST.teams) for (const pm of t.perMatch) if (String(pm.match) === String(n)) { const st = String(pm.raw[0]?.[C.keys.station] || ''); (st.startsWith('B') ? blue : red).push(t.team); }
  return { red, blue };
}
function renderTeam() {
  const ts = allTeams();
  if (!V.team || !ts.includes(V.team)) V.team = ts.includes(String(C.ourTeam)) ? String(C.ourTeam) : ts[0];
  const el = $('sub-team');
  if (!V.team) { el.innerHTML = empty(); return; }
  const t = V.team, s = BY.get(t), rk = C.tba?.rankings?.[t], hl = headlines();
  const picker = `<div class="row picker"><button class="ghost" data-teamnav="-1" aria-label="Previous team">‹</button>
    <form id="team-form" class="row"><input type="text" inputmode="numeric" list="all-teams" value="${esc(t)}" aria-label="Team number" style="width:120px"><button class="act">Go</button></form>
    <button class="ghost" data-teamnav="1" aria-label="Next team">›</button>${C.ourTeam ? `<button class="ghost" data-ourteam>Our team (${esc(C.ourTeam)})</button>` : ''}
    <button class="ghost" data-addcompare="${esc(t)}">Compare</button></div><datalist id="all-teams">${ts.map(x => `<option value="${esc(x)}">`).join('')}</datalist>`;
  const facts = [
    rk && metric('tba:rank') ? ['Rank', `#${rk.rank}`, `${rk.w}-${rk.l}-${rk.t}`] : null,
    metric('tba:opr') ? ['OPR', fmt(metric('tba:opr').get(t)), pctText(metric('tba:opr'), t)] : null,
    metric('epa:total') ? ['EPA', fmt(metric('epa:total').get(t)), pctText(metric('epa:total'), t)] : null,
    ['Scouted', s ? `${s.matches}` : '0', s ? `${s.entries} entries` : 'no entries yet'],
    ...hl.slice(0, 4).map(c => [c.short, fmt(s?.num[c.code].mean), pctText(metric('n:' + c.code), t)]),
  ].filter(Boolean);
  const ms = teamMatches(t);
  const sb = id => showBlock('team', id);
  const rest = s ? compareBlocks([t], { noTiles: true, noLines: true, noTimeline: true, page: 'team' }) : '<p class="note">No scouting entries for this team yet.</p>';
  el.innerHTML = picker + `<div class="team-head"><div class="team-num">${esc(t)}</div>${sb('summary') ? `<div class="facts">${facts.map(([l, v, sub]) => `<div class="fact"><span>${esc(l)}</span><b>${esc(v)}</b><small>${esc(sub || '')}</small></div>`).join('')}</div>` : ''}</div>
    ${sb('matches') ? matchTable(t, ms) : ''}
    ${sb('timelines') ? `<div class="card"><h2>Match timelines</h2><p class="note">Every action this team was scouted doing, by second of the match, one row per match.</p><div id="team-timelines"></div></div>` : ''}
    ${sb('permatch') ? `<div class="card"><h2>Per match</h2><p class="note">Dashed line: the event average.</p><div class="multiples" id="team-lines"></div></div>` : ''}
    ${rest.trim() ? `<div class="card">${rest}</div>` : ''}`;
  if (sb('timelines')) renderTimelines($('team-timelines'), t, ms);
  const lineBox = $('team-lines');
  if (!lineBox) return;
  lineBox.innerHTML = hl.slice(0, 4).map(c => `<figure class="mini"><figcaption>${esc(c.short)}</figcaption><div class="mini-plot" data-code="${esc(c.code)}"></div></figure>`).join('') || '<p class="note">No numbers to plot.</p>';
  for (const p of lineBox.querySelectorAll('.mini-plot')) {
    const code = p.dataset.code, avg = ST.teams.map(x => x.num[code].mean).filter(Number.isFinite);
    const ev = avg.reduce((a, b) => a + b, 0) / (avg.length || 1);
    const pts = (s?.perMatch || []).map(m => ({ x: Number(m.match), y: m.v[code], label: `match ${m.match}` })).filter(q => Number.isFinite(q.x));
    lines(p, [{ name: `Team ${t}`, color: tcol(t), points: pts }, ...(pts.length ? [{ name: 'Event average', color: 'var(--tick)', dash: true, noDots: true, points: [{ x: Math.min(...pts.map(q => q.x)), y: ev }, { x: Math.max(...pts.map(q => q.x)), y: ev }] }] : [])], { height: 180 });
  }
}
const pctText = (m, t) => { const p = m ? percentile(m, t) : NaN; return Number.isFinite(p) ? `better than ${Math.round(p * 100)}%` : ''; };
function matchTable(team, ms) {
  const hl = headlines().slice(0, 3), sel = ST.metrics.select.filter(c => !isHidden('s:' + c.code)).slice(0, 3), flags = ST.metrics.boolean.filter(c => !isHidden('b:' + c.code));
  const tagCol = ST.metrics.multi.find(c => !isHidden('t:' + c.code));
  if (!ms.length) return `<div class="card"><h2>Matches</h2><p class="note">No scheduled or scouted matches.</p></div>`;
  const rows = ms.map(m => {
    const al = alliances(m.n), mine = al.red.includes(team) ? 'red' : al.blue.includes(team) ? 'blue' : (m.st || '').startsWith('B') ? 'blue' : 'red';
    const partners = (mine === 'red' ? al.red : al.blue).filter(x => x && x !== team), opp = mine === 'red' ? al.blue : al.red;
    const r = m.res, won = r ? (mine === 'red' ? r.rs > r.bs : r.bs > r.rs) : null, tie = r && r.rs === r.bs;
    const v = m.pm?.v || {};
    const flagText = flags.filter(c => v[c.code] === 1).map(c => c.short).join(', ');
    return `<tr data-match="${m.n}" class="${!r && !m.pm ? 'upcoming' : ''}"><td class="num">${m.n}</td><td><i class="al ${mine}"></i>${esc(m.st || '')}</td>
      <td>${partners.map(esc).join(', ')}</td><td>${opp.map(esc).join(', ')}</td>
      <td>${r ? `<b class="${tie ? '' : won ? 'win' : 'loss'}">${tie ? 'T' : won ? 'W' : 'L'}</b> ${mine === 'red' ? `${r.rs}–${r.bs}` : `${r.bs}–${r.rs}`}` : (m.pm ? '' : 'upcoming')}</td>
      ${hl.map(c => `<td class="num">${m.pm ? fmt(v[c.code]) : ''}</td>`).join('')}
      ${sel.map(c => `<td>${m.pm ? esc(c.choices?.[v[c.code]] ?? v[c.code] ?? '') : ''}</td>`).join('')}
      <td>${esc(flagText)}</td>${tagCol ? `<td class="wrap">${m.pm ? esc((v[tagCol.code] || []).join(', ')) : ''}</td>` : ''}<td class="num">${m.pm ? m.pm.scouts : ''}</td></tr>`;
  }).join('');
  return `<div class="card"><h2>Matches</h2><div class="table-wrap"><table class="match-table"><thead><tr><th class="num">Match</th><th>Station</th><th>Partners</th><th>Opponents</th><th>Result</th>${hl.map(c => `<th class="num">${esc(c.short)}</th>`).join('')}${sel.map(c => `<th>${esc(c.short)}</th>`).join('')}<th>Flags</th>${tagCol ? '<th>Tags</th>' : ''}<th class="num">Scouts</th></tr></thead><tbody>${rows}</tbody></table></div><p class="note">Tap a match for its page.</p></div>`;
}

/* timeline across the whole match: action-tracker fields laid end to end, phase bands from the config */
function trackers() {
  const fields = (C.config.sections || []).flatMap(s => (s.fields || []).filter(f => f.type === 'action-tracker').map(f => ({ ...f, section: s.name })));
  let offset = 0;
  return fields.map(f => { const dur = f.timerDuration || f.autoStopSeconds || 30; const r = { ...f, offset, dur }; offset += dur; return r; });
}
function phases(tr) {
  const custom = C.config.scoutSync?.phases;
  if (Array.isArray(custom) && custom.length) return custom.map(p => { const f = tr.find(x => x.code === p.field) || tr[0]; return { name: p.name, from: (f?.offset || 0) + (p.from ?? 0), to: (f?.offset || 0) + (p.to ?? f?.dur ?? 0) }; });
  return tr.map(f => ({ name: f.section, from: f.offset, to: f.offset + f.dur }));
}
function actionColors(tr) {
  // one colour per action label, shared across fields (e.g. "Cycles" in auto and teleop)
  const labels = [...new Set(tr.flatMap(f => f.actions.map(a => a.label)))];
  return { labels, color: l => `var(--c${(labels.indexOf(l) % 8) + 1})` };
}
function renderTimelines(el, team, ms) {
  const tr = trackers();
  if (!tr.length) { el.innerHTML = '<p class="note">This form has no action trackers.</p>'; return; }
  const ph = phases(tr), total = tr.reduce((a, f) => a + f.dur, 0), ac = actionColors(tr);
  const rows = ms.filter(m => m.pm);
  if (!rows.length) { el.innerHTML = '<p class="note">No scouted matches yet.</p>'; return; }
  const W = Math.max(320, el.clientWidth), L = 52, R = 8, rowH = 22, top = 22;
  const X = s => L + (s / total) * (W - L - R);
  const Hh = top + rows.length * rowH + 6;
  let s = `<svg width="${W}" height="${Hh}" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Action timelines for team ${esc(team)}">`;
  ph.forEach((p, i) => { s += `<rect x="${X(p.from)}" y="${top - 4}" width="${X(p.to) - X(p.from)}" height="${rows.length * rowH + 6}" class="${i % 2 ? 'band2' : 'band1'}"/><text class="axis" x="${(X(p.from) + X(p.to)) / 2}" y="${top - 8}" text-anchor="middle">${esc(p.name)}</text>`; });
  rows.forEach((m, i) => {
    const y = top + i * rowH + rowH / 2;
    s += `<text class="axis" x="${L - 8}" y="${y + 4}" text-anchor="end">Q${esc(m.n)}</text>`;
    for (const f of tr) for (const a of f.actions) {
      for (const ev of m.pm.v[`${f.code}_${a.code}_times`] || []) {
        const x0 = X(f.offset + Math.min(ev.t, f.dur)), col = ac.color(a.label);
        const t = tip([`${a.label}`, `Q${m.n} · ${f.section} ${ev.t}s${ev.end !== undefined ? `–${ev.end}s` : ''}`]);
        s += ev.end !== undefined
          ? `<rect x="${x0}" y="${y - 6}" width="${Math.max(3, X(f.offset + Math.min(ev.end, f.dur)) - x0)}" height="12" rx="3" fill="${col}" data-tip="${t}"/>`
          : `<g data-tip="${t}"><circle cx="${x0}" cy="${y}" r="9" fill="transparent"/><circle cx="${x0}" cy="${y}" r="4.5" fill="${col}" class="ring"/></g>`;
      }
    }
  });
  el.innerHTML = s + `</svg><div class="legend">${ac.labels.map(l => `<span><i class="key" style="background:${ac.color(l)}"></i>${esc(l)}</span>`).join('')}</div>`;
}

/* ============ Match reference ============ */
function matchNumbers() {
  const set = new Set([...Object.keys(C.schedule?.matches || {}), ...Object.keys(C.tba?.results || {}), ...ST.teams.flatMap(t => t.perMatch.map(m => m.match))].map(Number).filter(Number.isFinite));
  return [...set].sort((a, b) => a - b);
}
function nextOurMatch() {
  if (!C.ourTeam || !C.schedule) return null;
  const ours = Object.entries(C.schedule.matches).filter(([, m]) => Object.values(m).map(String).includes(String(C.ourTeam))).map(([n]) => Number(n)).sort((a, b) => a - b);
  return ours.find(n => !C.tba?.results?.[n]) ?? ours[ours.length - 1] ?? null;
}
function predictors() {
  const hl = summable().slice(0, 3).map(c => ({ id: 'n:' + c.code, label: `Scouted ${c.short.toLowerCase()}` }));
  const total = hl.length > 1 ? [{ id: 'sum', label: `Scouted ${hl.map(h => h.label.replace(/^Scouted /, '')).join(' + ')}` }] : [];
  return [...total, ...hl, ...(metric('tba:opr') ? [{ id: 'tba:opr', label: 'OPR' }] : []), ...(metric('epa:total') ? [{ id: 'epa:total', label: 'EPA' }] : [])];
}
function predictValue(p, team) {
  if (p.id === 'sum') return summable().slice(0, 3).reduce((a, c) => a + (BY.get(team)?.num[c.code]?.mean || 0), 0);
  return metric(p.id)?.get(team);
}
function renderMatch() {
  const ms = matchNumbers();
  if (!V.match || !ms.includes(Number(V.match))) V.match = String(nextOurMatch() ?? ms[0] ?? '');
  const el = $('sub-match');
  if (!V.match) { el.innerHTML = empty(); return; }
  const n = V.match, al = alliances(n), res = C.tba?.results?.[n];
  const picker = `<div class="row picker"><button class="ghost" data-matchnav="-1" aria-label="Previous match">‹</button>
    <form id="match-form" class="row"><input type="number" inputmode="numeric" value="${esc(n)}" aria-label="Match number" style="width:110px"><button class="act">Go</button></form>
    <button class="ghost" data-matchnav="1" aria-label="Next match">›</button>${C.ourTeam && C.schedule ? `<button class="ghost" data-nextus>Our next match</button>` : ''}</div>`;
  const preds = predictors();
  const sum = (side, p) => al[side].reduce((a, t) => a + (Number.isFinite(predictValue(p, t)) ? predictValue(p, t) : 0), 0);
  const allianceCard = side => `<div class="alliance ${side}"><h2>${side === 'red' ? 'Red' : 'Blue'} alliance${res ? ` · <b>${side === 'red' ? res.rs : res.bs}</b>` : ''}</h2>
    ${al[side].map((t, i) => { const s = BY.get(t), rk = C.tba?.rankings?.[t];
      return `<button class="al-team ${String(C.ourTeam) === t ? 'ours' : ''}" data-team="${esc(t)}"><span class="al-num">${esc(t || '?')}</span><span class="al-st">${side === 'red' ? 'R' : 'B'}${i + 1}${rk ? ` · #${rk.rank}` : ''}</span>
      <span class="al-stats">${headlines().slice(0, 3).map(c => `<span>${esc(c.short)} <b>${fmt(s?.num[c.code].mean)}</b></span>`).join('')}${metric('tba:opr') ? `<span>OPR <b>${fmt(metric('tba:opr').get(t))}</b></span>` : ''}${metric('epa:total') ? `<span>EPA <b>${fmt(metric('epa:total').get(t))}</b></span>` : ''}<span>${s ? `${s.matches} scouted` : 'not scouted'}</span></span>
      ${s ? `<span class="al-flags">${ST.metrics.boolean.filter(c => !isHidden('b:' + c.code)).map(c => s.bool[c.code].rate >= 0.2 ? `${esc(c.short)} ${pct(s.bool[c.code].rate)}` : '').filter(Boolean).join(' · ')}</span>` : ''}</button>`; }).join('')}</div>`;
  const predRows = preds.map(p => { const r = sum('red', p), b = sum('blue', p), mx = Math.max(r, b, 1);
    return `<div class="pred"><div class="cmp-label">${esc(p.label)}</div>
      <div class="pred-row"><span class="cmp-team">Red</span><span class="cmp-track"><span class="cmp-bar" style="width:${(r / mx) * 100}%;background:#e5484d"></span></span><span class="cmp-val">${fmt(r)}</span></div>
      <div class="pred-row"><span class="cmp-team">Blue</span><span class="cmp-track"><span class="cmp-bar" style="width:${(b / mx) * 100}%;background:#3e8bff"></span></span><span class="cmp-val">${fmt(b)}</span></div></div>`; }).join('');
  const bd = res?.rb && Object.keys(res.rb).length ? `<div class="card"><h2>Official score breakdown</h2><div class="table-wrap"><table><thead><tr><th>Component</th><th class="num">Red</th><th class="num">Blue</th></tr></thead><tbody>${Object.keys(res.rb).filter(k => res.rb[k] !== 0 || res.bb[k] !== 0).map(k => `<tr><td>${esc(componentLabel(k))}</td><td class="num">${fmt(res.rb[k])}</td><td class="num">${fmt(res.bb[k])}</td></tr>`).join('')}</tbody></table></div></div>` : '';
  const scouted = [...al.red, ...al.blue].map(t => ({ t, pm: BY.get(t)?.perMatch.find(m => String(m.match) === String(n)) }));
  const hl = headlines(), sel = ST.metrics.select.filter(c => !isHidden('s:' + c.code));
  const scoutedTable = scouted.some(x => x.pm) ? `<div class="card"><h2>Scouted in this match</h2><div class="table-wrap"><table><thead><tr><th>Team</th>${hl.map(c => `<th class="num">${esc(c.short)}</th>`).join('')}${sel.map(c => `<th>${esc(c.short)}</th>`).join('')}<th class="num">Scouts</th></tr></thead><tbody>${scouted.map(({ t, pm }) => `<tr data-team="${esc(t)}"><td><i class="al ${al.red.includes(t) ? 'red' : 'blue'}"></i>${esc(t)}</td>${pm ? hl.map(c => `<td class="num">${fmt(pm.v[c.code])}</td>`).join('') + sel.map(c => `<td>${esc(c.choices?.[pm.v[c.code]] ?? pm.v[c.code] ?? '')}</td>`).join('') + `<td class="num">${pm.scouts}</td>` : `<td colspan="${hl.length + sel.length + 1}" class="note">not scouted</td>`}</tr>`).join('')}</tbody></table></div></div>` : '';
  const sb = id => showBlock('match', id);
  el.innerHTML = picker + `<div class="match-head"><div class="team-num">Qual ${esc(n)}</div><p class="note">${res ? `Final: red ${res.rs}, blue ${res.bs}. ${res.rs === res.bs ? 'Tie.' : res.rs > res.bs ? 'Red won.' : 'Blue won.'}` : 'Not played yet, or no TBA result on this device.'}</p></div>
    ${sb('alliances') ? `<div class="alliances">${allianceCard('red')}${allianceCard('blue')}</div>` : ''}
    ${sb('preds') ? `<div class="card"><h2>${res ? 'Prediction versus result' : 'Prediction'}</h2><p class="note">Sums of each alliance's three robots. Scouted numbers are per-match averages.</p><div class="preds">${predRows || '<p class="note">Not enough data to predict.</p>'}</div></div>` : ''}
    ${sb('scouted') ? scoutedTable : ''}${sb('breakdown') ? bd : ''}`;
}

/* ============ Compare ============ */
function renderCompare() {
  V.compare = V.compare.filter(t => allTeams().includes(t));
  const el = $('sub-compare');
  el.innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><h2>Compare up to three teams</h2>
      <form id="cmp-form" class="row"><input type="text" inputmode="numeric" list="cmp-teams" placeholder="Team number" style="width:140px" aria-label="Add a team"><button class="act">Add</button></form></div>
      <datalist id="cmp-teams">${allTeams().map(t => `<option value="${esc(t)}">`).join('')}</datalist>
      <div class="row">${V.compare.map(t => `<span class="chip"><i class="key" style="background:${teamColor(t, V.compare)}"></i>${esc(t)}<button class="chip-x" data-unpick="${esc(t)}" aria-label="Remove ${esc(t)}">×</button></span>`).join('')}</div>
      ${V.compare.length ? compareBlocks(V.compare) : '<p class="note">Add up to three teams: an alliance, your next opponents, or picklist candidates. You can also press Compare on a team\'s page.</p>'}</div>`;
  if (V.compare.length) drawCompareLines(V.compare);
}
function compareBlocks(T, o = {}) {
  const page = o.page || 'compare', sb = id => showBlock(page, id);
  const M = { ...ST.metrics, select: ST.metrics.select.filter(c => !isHidden('s:' + c.code)), multi: ST.metrics.multi.filter(c => !isHidden('t:' + c.code)) };
  const ts = T.map(t => BY.get(t)).filter(Boolean);
  const cmap = distinctColors(T), color = t => cmap[t] || 'var(--s1)';
  const field = m => { const vs = allTeams().map(m.get).filter(Number.isFinite).sort((a, b) => a - b); return { max: vs.length ? (m.low ? vs[vs.length - 1] : vs[vs.length - 1]) : 1, median: vs.length ? vs[Math.floor(vs.length / 2)] : NaN }; };
  const tiles = o.noTiles || !sb('tiles') ? '' : `<div class="tiles">${T.map(t => { const s = BY.get(t), rk = C.tba?.rankings?.[t];
    return `<button class="tile" data-team="${esc(t)}" style="border-top-color:${color(t)}"><div class="tile-team">${esc(t)}</div><div class="note">${s ? `${s.matches} matches scouted` : 'not scouted'}${rk ? ` · rank ${rk.rank}` : ''}</div>
      <dl>${[...headlines().slice(0, 4).map(c => metric('n:' + c.code)), metric('tba:opr'), metric('epa:total')].filter(Boolean).map(m => `<dt>${esc(m.label)}</dt><dd>${mfmt(m, m.get(t))}</dd>`).join('')}</dl></button>`; }).join('')}</div>`;
  const perMatch = o.noLines || !sb('permatch') ? '' : `<h3>Per match</h3><div class="multiples" id="cmp-lines"></div><div class="legend">${T.map(t => `<span><i class="key line" style="background:${color(t)}"></i>${esc(t)}</span>`).join('')}</div>`;
  const barsFor = (title, list, note) => list.length ? `<h3>${title}</h3>${note ? `<p class="note">${note}</p>` : ''}<div class="cmp">${list.map(m => { const f = field(m);
    return `<div class="cmp-metric"><div class="cmp-label">${esc(m.label)}</div>${T.map(t => { const v = m.get(t), w = Number.isFinite(v) ? Math.max(0, Math.min(100, m.rate ? v * 100 : (v / (f.max || 1)) * 100)) : 0;
      return `<div class="cmp-row" tabindex="0" data-tip="${tip([mfmt(m, v), `Team ${t} · ${m.label}`, Number.isFinite(f.median) ? `Median team ${mfmt(m, f.median)}` : ''])}"><span class="cmp-team">${esc(t)}</span><span class="cmp-track"><span class="cmp-bar" style="width:${w}%;background:${color(t)}"></span>${Number.isFinite(f.median) ? `<span class="cmp-med" style="left:${m.rate ? f.median * 100 : (f.median / (f.max || 1)) * 100}%"></span>` : ''}</span><span class="cmp-val">${mfmt(m, v)}</span></div>`; }).join('')}</div>`; }).join('')}</div>` : '';
  const outcomes = sb('outcomes') && M.select.length && ts.length ? `<h3>Outcomes</h3><div class="outcomes">${M.select.map(c => {
    const seen = [...new Set([...Object.keys(c.choices || {}), ...ts.flatMap(s => Object.keys(s.select[c.code]))])].filter(k => ts.some(s => s.select[c.code][k]));
    const name = k => c.choices?.[k] ?? k;
    return `<div class="outcome"><div class="cmp-label">${esc(c.short)}</div>${ts.map(s => { const total = Object.values(s.select[c.code]).reduce((a, b) => a + b, 0) || 1;
      return `<div class="seg-row"><span class="cmp-team">${esc(s.team)}</span><span class="seg">${seen.map((k, i) => { const nn = s.select[c.code][k] || 0; return nn ? `<span class="seg-part" style="flex:${nn};background:var(--c${(i % 8) + 1})" data-tip="${tip([`${nn} of ${total} matches`, `Team ${s.team} · ${name(k)}`])}"></span>` : ''; }).join('')}</span></div>`; }).join('')}
      <div class="legend">${seen.map((k, i) => `<span><i class="key" style="background:var(--c${(i % 8) + 1})"></i>${esc(name(k))}</span>`).join('')}</div></div>`; }).join('')}</div>` : '';
  const tags = sb('tags') && M.multi.length && ts.length ? `<h3>Tags</h3><div class="tagcols">${ts.map(s => `<div><div class="cmp-team" style="margin-bottom:6px"><i class="key" style="background:${color(s.team)}"></i>${esc(s.team)}</div>${M.multi.map(c => { const list = Object.entries(s.multi[c.code]).sort((a, b) => b[1] - a[1]); return list.length ? list.map(([k, nn]) => `<span class="tag">${esc(c.choices?.[k] ?? k)} <b>${nn}/${s.matches}</b></span>`).join('') : '<span class="note">No tags</span>'; }).join('')}</div>`).join('')}</div>` : '';
  const when = o.noTimeline || !sb('when') ? '' : whenTheyAct(ts, color);
  return tiles + perMatch
    + (sb('field') ? barsFor('Against the field', MET.filter(m => m.col || (m.tba && !m.copr)), 'Bars are scaled to the best team at the event; the tick marks the median team.') : '')
    + outcomes + (sb('rates') ? barsFor('How often', MET.filter(m => m.rate), 'Share of matches. The tick marks the median team.') : '')
    + (sb('coprs') && MET.some(m => m.copr) ? barsFor('Component OPRs and EPA breakdown', MET.filter(m => m.copr)) : '') + tags + when;
}
function drawCompareLines(T) {
  const box = $('cmp-lines'); if (!box) return;
  box.innerHTML = headlines().slice(0, 4).map(c => `<figure class="mini"><figcaption>${esc(c.short)}</figcaption><div class="mini-plot" data-code="${esc(c.code)}"></div></figure>`).join('');
  for (const p of box.querySelectorAll('.mini-plot')) {
    const code = p.dataset.code;
    lines(p, T.map(t => ({ name: `Team ${t}`, color: teamColor(t, T), points: (BY.get(t)?.perMatch || []).map(m => ({ x: Number(m.match), y: m.v[code] })) })), { height: 170 });
  }
}
function whenTheyAct(ts, color) {
  const tr = trackers(); if (!tr.length || !ts.length) return '';
  const ph = phases(tr), total = tr.reduce((a, f) => a + f.dur, 0), ac = actionColors(tr);
  const W = 760, L = 210, R = 10, rowH = 20;
  const blocks = ts.map(s => {
    const acts = tr.flatMap(f => f.actions.map(a => ({ f, a }))).filter(({ f, a }) => (s.times[`${f.code}_${a.code}_times`] || []).some(m => m.events.length));
    if (!acts.length) return '';
    const Hh = 26 + acts.length * rowH + 18, X = v => L + (v / total) * (W - L - R);
    let svg = `<svg viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="xMinYMin meet" role="img" aria-label="When team ${esc(s.team)} acts"><text x="0" y="14" class="tl-team">${esc(s.team)}</text>`;
    ph.forEach((p, i) => { svg += `<rect x="${X(p.from)}" y="22" width="${X(p.to) - X(p.from)}" height="${acts.length * rowH}" class="${i % 2 ? 'band2' : 'band1'}"/><text class="axis" x="${(X(p.from) + X(p.to)) / 2}" y="${Hh - 4}" text-anchor="middle">${esc(p.name)}</text>`; });
    acts.forEach(({ f, a }, i) => {
      const y = 22 + i * rowH + rowH / 2;
      svg += `<text class="axis" x="${L - 8}" y="${y + 4}" text-anchor="end">${esc(f.section.replace(/^Autonomous$/i, 'Auto'))} ${esc(a.label)}</text>`;
      for (const m of s.times[`${f.code}_${a.code}_times`]) for (const ev of m.events) svg += `<circle cx="${X(f.offset + Math.min(ev.t, f.dur))}" cy="${y}" r="3.5" fill="${ac.color(a.label)}" opacity=".6"><title>Q${esc(m.match)} ${ev.t}s</title></circle>`;
    });
    return svg + '</svg>';
  }).join('');
  return blocks ? `<h3>When they act</h3><p class="note">Every logged action across all scouted matches, by second of the match.</p><div class="timeline">${blocks}</div>` : '';
}

/* ============ Picklist ============ */
function pl() { const p = C.picklist || {}; return { tiers: Object.fromEntries(TIERS.map(([k]) => [k, [...(p.tiers?.[k] || [])]])), picked: [...(p.picked || [])] }; }
function movePick(team, to, before) {
  if (!team) return;
  const p = pl();
  for (const [k] of TIERS) p.tiers[k] = p.tiers[k].filter(t => t !== team);
  if (to !== 'pool') { const list = p.tiers[to]; const i = before ? list.indexOf(before) : -1; i >= 0 ? list.splice(i, 0, team) : list.push(team); }
  V.sel = null;
  H.savePicklist({ ...p, updated: Date.now() });
}
function togglePicked(team) {
  if (!team) return;
  const p = pl();
  p.picked = p.picked.includes(team) ? p.picked.filter(t => t !== team) : [...p.picked, team];
  H.savePicklist({ ...p, updated: Date.now() });
}
function renderPicklist() {
  if (!metric(V.pool)) V.pool = defaultRank();
  const m = metric(V.pool), p = pl();
  const placed = new Set(TIERS.flatMap(([k]) => p.tiers[k]));
  const pool = allTeams().filter(t => !placed.has(t)).sort((a, b) => { const x = m?.get(a), y = m?.get(b); const nx = Number.isFinite(x) ? x : (m?.low ? Infinity : -Infinity), ny = Number.isFinite(y) ? y : (m?.low ? Infinity : -Infinity); return m?.low ? nx - ny : ny - nx; });
  const chip = t => (!V.showPicked && p.picked.includes(t)) ? '' : `<button class="pchip ${p.picked.includes(t) ? 'picked' : ''} ${V.sel === t ? 'sel' : ''} ${String(C.ourTeam) === t ? 'ours' : ''}" draggable="true" data-chip="${esc(t)}" data-tip="${tip([`Team ${t}`, m ? `${m.label}: ${mfmt(m, m.get(t))}` : '', p.picked.includes(t) ? 'Already picked' : ''])}">${esc(t)}${m && showBlock('picklist', 'values') ? `<small>${mfmt(m, m.get(t))}</small>` : ''}</button>`;
  const total = TIERS.slice(0, 5).reduce((a, [k]) => a + p.tiers[k].length, 0);
  $('sub-picklist').innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><h2>Picklist</h2>
      <div class="row"><label>Sort the pool by <select id="pool-sort">${metricOptions(V.pool)}</select></label><label class="check"><input type="checkbox" id="show-picked" ${V.showPicked ? 'checked' : ''}> Show picked teams</label><button class="ghost danger" data-pickreset>Clear</button></div></div>
      <p class="note">${total} ranked · ${p.tiers.dnp.length} do not pick · ${p.picked.length} picked. Drag teams between columns, or tap a team and then a destination. The picklist travels with transfers, so the whole team sees the same one.</p>
      ${V.sel ? `<div class="pick-actions"><b>Team ${esc(V.sel)}:</b> ${TIERS.map(([k, l]) => `<button class="ghost" data-pickmove="${k}">${l}</button>`).join('')}<button class="ghost" data-pickmove="pool">Back to pool</button><button class="ghost" data-picktoggle="1">${p.picked.includes(V.sel) ? 'Not picked' : 'Mark picked'}</button><button class="ghost" data-team="${esc(V.sel)}">Team page</button></div>` : ''}
      <div class="tiers">${TIERS.map(([k, l]) => `<div class="tier ${k}" data-drop="${k}"><h3>${l} <small>${p.tiers[k].length}</small></h3>${p.tiers[k].map(chip).join('')}</div>`).join('')}</div>
      <div class="tier pool" data-drop="pool"><h3>Not yet placed <small>${pool.length}</small></h3><div class="pool-chips">${pool.map(chip).join('')}</div></div></div>`;
}

/* ============ Charts ============ */
function presets() {
  const hl = headlines(), auto = hl.find(c => /auto/i.test(c.section + c.short)), tele = hl.find(c => /tele/i.test(c.section + c.short));
  const out = [];
  if (auto && tele) out.push({ id: 'scouted', label: 'Scouted auto vs teleop', x: 'n:' + tele.code, y: 'n:' + auto.code });
  if (tele && metric('tba:opr')) out.push({ id: 'oprcheck', label: 'Scouted teleop vs OPR', x: 'tba:opr', y: 'n:' + tele.code });
  if (tele && metric('epa:total')) out.push({ id: 'epacheck', label: 'Scouted teleop vs EPA', x: 'epa:total', y: 'n:' + tele.code });
  const cps = MET.filter(m => m.copr), ct = cps.find(m => /tele.*(fuel|count)|teleop fuel/i.test(m.label)), ca = cps.find(m => /total ?auto ?points|auto.*points/i.test(m.label)) || cps.find(m => /auto/i.test(m.label));
  if (ct && ca) out.push({ id: 'coprs', label: 'Component OPRs: teleop vs auto', x: ct.id, y: ca.id });
  if (metric('tba:opr') && metric('epa:total')) out.push({ id: 'oprepa', label: 'OPR vs EPA', x: 'tba:opr', y: 'epa:total' });
  return out;
}
function renderCharts() {
  const kinds = BLOCKS.charts.filter(([k]) => showBlock('charts', k));
  const el = $('sub-charts');
  if (!kinds.length) { el.innerHTML = '<div class="card"><p class="note">All chart types are hidden. Use Customize to bring some back.</p></div>'; return; }
  if (!kinds.some(([k]) => k === V.chart)) V.chart = kinds[0][0];
  el.innerHTML = `<div class="seg-tabs" role="tablist">${kinds.map(([k, l]) => `<button role="tab" data-chart="${k}" aria-selected="${V.chart === k}">${l}</button>`).join('')}</div><div class="card" id="chart-card"></div>`;
  const card = $('chart-card');
  const scoutNums = m => Boolean(m.col);
  if (V.chart === 'scatter') {
    const ps = presets();
    if (!metric(V.sx) || !metric(V.sy)) { V.sx = ps[0]?.x ?? MET[0]?.id; V.sy = ps[0]?.y ?? MET[1]?.id; }
    const mx = metric(V.sx), my = metric(V.sy);
    card.innerHTML = `<div class="row" style="justify-content:space-between"><h2>${esc(my?.label)} against ${esc(mx?.label)}</h2>
      <div class="row">${ps.length ? `<select id="ch-preset" aria-label="Preset"><option value="">Presets…</option>${ps.map(p => `<option value="${p.id}">${esc(p.label)}</option>`).join('')}</select>` : ''}
      <label>Across <select id="ch-x">${metricOptions(V.sx)}</select></label><label>Up <select id="ch-y">${metricOptions(V.sy)}</select></label></div></div>
      <div id="chart-plot" class="plot"></div><p class="note">Dashed lines mark the median team on each axis, so the top-right box holds teams above the middle on both. Hover or tap a dot to bring its number forward; click it (or tap it again) for that team's page.${C.useTeamColors ? ' Dots use each team’s colours from frc-colors.com.' : ''}</p>`;
    const minN = 2;
    scatter($('chart-plot'), allTeams().filter(t => !(mx.spread || my.spread) || (BY.get(t)?.matches ?? 0) >= minN).map(t => ({ id: t, label: `Team ${t}`, short: t, x: mx.get(t), y: my.get(t), strong: V.compare.includes(t) || String(C.ourTeam) === t, color: tcol(t) })),
      { xLabel: mx.label, yLabel: my.label, onClick: t => go('team', { team: t }) });
  } else if (V.chart === 'spread') {
    if (!metric(V.cm)?.spread) V.cm = MET.find(m => m.spread && /tele/i.test(m.group + m.label))?.id ?? MET.find(m => m.spread)?.id;
    const m = metric(V.cm);
    const rows = m ? allTeams().map(t => ({ t, s: m.spread(t) })).filter(r => (r.s?.n ?? 0) >= 3).sort((a, b) => b.s.median - a.s.median).slice(0, 30) : [];
    card.innerHTML = `<div class="row" style="justify-content:space-between"><h2>How consistent are the top teams?</h2><select id="ch-m" aria-label="Metric">${metricOptions(V.cm, x => Boolean(x.spread))}</select></div>
      <p class="note">Top 30 by median, teams with 3+ matches. Box: middle half of matches. Line: best to worst. Tick: median.</p><div id="chart-plot"></div>`;
    boxplots($('chart-plot'), rows.map(r => ({ id: r.t, label: r.t, color: tcol(r.t), ...r.s })), { label: m?.label });
  } else if (V.chart === 'heat') {
    const cols = MET.filter(m => m.col && HEADLINE.has(m.col.kind) || m.col?.kind === 'action-count' || m.col?.kind === 'range' || ['tba:opr', 'epa:total', 'tba:rank'].includes(m.id)).filter(m => (!m.col || used(m.col.code)) && allTeams().some(t => Number.isFinite(m.get(t)) && m.get(t) !== 0));
    const sortBy = metric(defaultRank());
    const rows = allTeams().filter(t => (BY.get(t)?.matches ?? 0) >= 3 || metric('tba:opr')?.get(t)).sort((a, b) => { const x = sortBy.get(a), y = sortBy.get(b); return sortBy.low ? x - y : (Number.isFinite(y) ? y : -Infinity) - (Number.isFinite(x) ? x : -Infinity); }).slice(0, 40);
    card.innerHTML = `<h2>Strengths at a glance</h2><p class="note">Top 40 teams by ${esc(sortBy?.label)}. Brighter cells mean better than more of the event. Tap a row for that team.</p><div id="chart-plot"></div>
      <div class="legend"><span>Bottom of the event</span>${[0, 1, 2, 3, 4, 5, 6].map(i => `<i class="key hc h${i}"></i>`).join('')}<span>Top</span></div>`;
    heatmap($('chart-plot'), rows.map(t => ({ id: t, label: t })), cols.map(m => ({ id: m.id, label: m.label, short: m.label.replace(/^(Auto|Teleop) /, (x) => x[0] + '. ') })), (r, c) => { const m = metric(c.id); return { p: percentile(m, r.id), text: mfmt(m, m.get(r.id)) }; });
  } else if (V.chart === 'dist') {
    if (!metric(V.cm)?.spread) V.cm = MET.find(m => m.spread && /tele/i.test(m.group + m.label))?.id ?? MET.find(m => m.spread)?.id;
    const m = metric(V.cm), code = m?.col?.code;
    const vals = code ? ST.teams.flatMap(t => t.perMatch.map(pm => pm.v[code])) : [];
    card.innerHTML = `<div class="row" style="justify-content:space-between"><h2>How ${esc((m?.label || '').toLowerCase())} is spread across the event</h2><select id="ch-m" aria-label="Metric">${metricOptions(V.cm, x => Boolean(x.spread))}</select></div><p class="note">Every team-match, ${vals.filter(Number.isFinite).length.toLocaleString()} in all.</p><div id="chart-plot"></div>`;
    histogram($('chart-plot'), vals, { label: m?.label });
  } else if (V.chart === 'scores') {
    const res = Object.entries(C.tba?.results || {}).map(([n, r]) => ({ n: Number(n), avg: (r.rs + r.bs) / 2, hi: Math.max(r.rs, r.bs), margin: Math.abs(r.rs - r.bs) })).sort((a, b) => a.n - b.n);
    const roll = res.map((r, i) => { const w = res.slice(Math.max(0, i - 9), i + 1); return { x: r.n, y: w.reduce((a, b) => a + b.avg, 0) / w.length }; });
    card.innerHTML = `<h2>Scores through the event</h2>${res.length ? `<p class="note">Dots: average alliance score in each qualification match. Line: average of the last 10 matches.</p><div id="chart-plot"></div>
      <div class="stats" style="margin-top:12px"><div><b>${fmt(res.reduce((a, b) => a + b.avg, 0) / res.length)}</b><span>average alliance score</span></div><div><b>${fmt(Math.max(...res.map(r => r.hi)))}</b><span>highest score</span></div><div><b>${fmt(res.reduce((a, b) => a + b.margin, 0) / res.length)}</b><span>average winning margin</span></div></div>` : '<p class="note">No match results yet. They appear once this device has been online with a TBA key and event code set in Setup.</p>'}`;
    if (res.length) lines($('chart-plot'), [{ name: 'Match average', color: 'var(--s1)', points: res.map(r => ({ x: r.n, y: r.avg })) }, { name: '10-match average', color: 'var(--s2)', noDots: true, points: roll }], { height: 280, label: 'Average alliance score by match' });
  } else if (V.chart === 'quality') {
    renderQuality(card);
  }
}
// Where two scouts watched the same robot in the same match, how far apart were they?
function renderQuality(card) {
  const nums = headlines().concat(ST.metrics.numeric.filter(c => c.kind === 'action-count')).slice(0, 12);
  const pairs = ST.teams.flatMap(t => t.perMatch.filter(m => m.raw.length > 1).map(m => ({ team: t.team, match: m.match, raw: m.raw })));
  const sk = C.keys.scouter;
  const diff = nums.map(c => { const ds = pairs.map(p => { const xs = p.raw.map(e => Number(e[c.code])).filter(Number.isFinite); return xs.length > 1 ? Math.max(...xs) - Math.min(...xs) : NaN; }).filter(Number.isFinite);
    const avg = ST.teams.flatMap(t => t.perMatch.map(m => m.v[c.code])).filter(Number.isFinite); const mean = avg.reduce((a, b) => a + b, 0) / (avg.length || 1);
    return { c, gap: ds.reduce((a, b) => a + b, 0) / (ds.length || 1), n: ds.length, rel: mean ? (ds.reduce((a, b) => a + b, 0) / (ds.length || 1)) / mean : NaN }; }).filter(d => d.n);
  // per scouter: how far each scout's number sat from the other scout(s), on the main headline number
  const main = headlines().find(c => /tele/i.test(c.section)) || headlines()[0];
  const byScout = new Map();
  if (main && sk) for (const p of pairs) for (const e of p.raw) {
    const mine = Number(e[main.code]), others = p.raw.filter(x => x !== e).map(x => Number(x[main.code])).filter(Number.isFinite);
    if (!Number.isFinite(mine) || !others.length) continue;
    const who = String(e[sk] || '?'); const o = others.reduce((a, b) => a + b, 0) / others.length;
    if (!byScout.has(who)) byScout.set(who, []); byScout.get(who).push(mine - o);
  }
  const scouts = [...byScout].filter(([, v]) => v.length >= 4).map(([who, v]) => ({ who, n: v.length, bias: v.reduce((a, b) => a + b, 0) / v.length, gap: v.reduce((a, b) => a + Math.abs(b), 0) / v.length })).sort((a, b) => b.gap - a.gap);
  card.innerHTML = `<h2>Scouting check</h2><p class="note">${pairs.length.toLocaleString()} team-matches were watched by two or more scouts. Big gaps point at fields that are hard to count, or need clearer instructions.</p>
    <h3>Average gap between scouts watching the same robot</h3><div id="q-fields"></div>
    ${scouts.length ? `<h3>By scout: ${esc(main.short)}</h3><p class="note">How far each scout's count sat from their partner's, on average (4+ shared matches). “Counts high/low” shows the usual direction.</p><div class="table-wrap"><table><thead><tr><th>Scout</th><th class="num">Shared matches</th><th class="num">Average gap</th><th>Tendency</th></tr></thead><tbody>${scouts.map(s => `<tr><td>${esc(s.who)}</td><td class="num">${s.n}</td><td class="num">${fmt(s.gap)}</td><td>${Math.abs(s.bias) < s.gap * 0.25 ? 'balanced' : s.bias > 0 ? `counts high (+${fmt(s.bias)})` : `counts low (${fmt(s.bias)})`}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
  hbars($('q-fields'), diff.sort((a, b) => b.rel - a.rel).map(d => ({ label: d.c.short, value: d.gap, tip: tip([`${fmt(d.gap)} apart on average`, d.c.short, `${Number.isFinite(d.rel) ? Math.round(d.rel * 100) + '% of the typical value · ' : ''}${d.n} shared team-matches`]) })), { numbered: false });
}

function empty() { return '<div class="card"><p class="note">No data for this event yet. Load data in Setup, scan some entries, or receive from another device.</p></div>'; }
