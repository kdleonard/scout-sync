// Analysis tab: rank teams, compare up to three (an alliance), and a sortable table.
// Charts are plain HTML/SVG so they work offline and follow the page's theme.
import { teamStats } from './analysis.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => (!Number.isFinite(n) ? '–' : Number.isInteger(n) ? n.toLocaleString() : Math.abs(n) >= 100 ? Math.round(n).toLocaleString() : Math.abs(n) >= 10 ? n.toFixed(1) : n.toFixed(2).replace(/\.?0+$/, '') || '0');
const pct = r => (Number.isFinite(r) ? Math.round(r * 100) + '%' : '–');
const tip = lines => esc(lines.join('\n'));

const A = { stats: null, cols: [], keys: {}, picked: [], metric: null, showAllRank: false, sort: { key: 'team', dir: 1 } };
const HEADLINE = new Set(['counter', 'multi-counter', 'number', 'timer']);

/* ---------- tooltip (one shared element; text set with textContent) ---------- */
let tipEl = null;
function setupTooltip(root) {
  tipEl = document.createElement('div');
  tipEl.className = 'viz-tip'; tipEl.hidden = true;
  document.body.append(tipEl);
  const show = (el, x, y) => {
    const lines = el.dataset.tip.split('\n');
    tipEl.replaceChildren();
    const b = document.createElement('b'); b.textContent = lines[0]; tipEl.append(b);
    for (const l of lines.slice(1)) { const d = document.createElement('div'); d.textContent = l; tipEl.append(d); }
    tipEl.hidden = false;
    const r = tipEl.getBoundingClientRect();
    tipEl.style.left = Math.min(innerWidth - r.width - 8, Math.max(8, x + 14)) + 'px';
    tipEl.style.top = Math.max(8, y - r.height - 12) + 'px';
  };
  root.addEventListener('pointermove', e => { const el = e.target.closest('[data-tip]'); if (el) show(el, e.clientX, e.clientY); else tipEl.hidden = true; });
  root.addEventListener('pointerleave', () => (tipEl.hidden = true));
  root.addEventListener('focusin', e => { const el = e.target.closest('[data-tip]'); if (el) { const r = el.getBoundingClientRect(); show(el, r.left + r.width / 2, r.top); } });
  root.addEventListener('focusout', () => (tipEl.hidden = true));
}

/* ---------- entry point ---------- */
export function initAnalysis() {
  setupTooltip($('panel-analysis'));
  $('an-mode').onchange = () => { A.recompute(); };
  $('an-metric').onchange = e => { A.metric = e.target.value; renderRank(); };
  $('an-min').onchange = () => renderRank();
  $('an-add').onsubmit = e => {
    e.preventDefault();
    const v = $('an-team').value.trim();
    if (v) addTeam(v);
    $('an-team').value = '';
  };
  $('an-copy').onclick = copyTable;
  $('panel-analysis').addEventListener('click', e => {
    const t = e.target.closest('[data-team]');
    if (t) { addTeam(t.dataset.team); $('an-compare-card').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); return; }
    const x = e.target.closest('[data-unpick]');
    if (x) { A.picked = A.picked.filter(p => p !== x.dataset.unpick); renderCompare(); renderRank(); return; }
    const h = e.target.closest('[data-sort]');
    if (h) { const k = h.dataset.sort; A.sort = { key: k, dir: A.sort.key === k ? -A.sort.dir : (k === 'team' ? 1 : -1) }; renderTable(); }
  });
  window.addEventListener('resize', () => { if (!$('panel-analysis').hidden && A.stats) renderPerMatch(); });
}

export function renderAnalysis(entries, cols, keys) {
  A.cols = cols; A.keys = keys;
  A.recompute = () => {
    A.stats = teamStats(entries, cols, keys, $('an-mode').value);
    const numeric = A.stats.metrics.numeric;
    if (!numeric.some(c => c.code === A.metric)) A.metric = (numeric.find(c => HEADLINE.has(c.kind) && /tele/i.test(c.section)) || numeric.find(c => HEADLINE.has(c.kind)) || numeric[0])?.code ?? null;
    $('an-metric').innerHTML = numeric.map(c => `<option value="${esc(c.code)}">${esc(c.short)}</option>`).join('');
    if (A.metric) $('an-metric').value = A.metric;
    $('an-teams-list').innerHTML = A.stats.teams.map(t => `<option value="${esc(t.team)}">`).join('');
    A.picked = A.picked.filter(p => A.stats.teams.some(t => t.team === p));
    $('an-summary').textContent = `${A.stats.teams.length} teams · ${A.stats.teams.reduce((n, t) => n + t.matches, 0).toLocaleString()} team-matches from ${entries.length.toLocaleString()} entries`;
    renderRank(); renderCompare(); renderTable();
  };
  A.recompute();
}

function addTeam(team) {
  team = String(team).trim();
  if (!A.stats.teams.some(t => t.team === team)) { $('an-team-msg').textContent = `No data for team ${team}.`; return; }
  $('an-team-msg').textContent = '';
  if (!A.picked.includes(team)) { A.picked.push(team); if (A.picked.length > 3) A.picked.shift(); }
  renderCompare(); renderRank();
}
// Headline numbers: counters and numbers that someone actually recorded at this event.
const headlines = () => A.stats.metrics.numeric.filter(c => HEADLINE.has(c.kind) && A.stats.teams.some(t => t.num[c.code].max > 0));
const teamColor = team => `var(--s${A.picked.indexOf(team) + 1})`;
const colOf = code => A.cols.find(c => c.code === code);

/* ---------- ranking (horizontal bars, mean with middle-half whisker) ---------- */
function renderRank() {
  const el = $('an-rank');
  if (!A.stats.teams.length || !A.metric) { el.innerHTML = '<p class="note">No data for this event yet.</p>'; return; }
  const c = colOf(A.metric);
  const minN = Number($('an-min').value) || 1;
  const all = A.stats.teams.map(t => ({ t, s: t.num[A.metric] })).filter(r => r.s.n);
  const rows = all.filter(r => r.s.n >= minN).sort((a, b) => b.s.mean - a.s.mean);
  const hidden = all.length - rows.length;
  const max = Math.max(...rows.map(r => r.s.max), 0) || 1;
  const shown = A.showAllRank ? rows : rows.slice(0, 24);
  el.innerHTML = `<div class="rank">${shown.map((r, i) => {
    const w = (r.s.mean / max) * 100, lo = (r.s.q1 / max) * 100, hi = (r.s.q3 / max) * 100;
    const picked = A.picked.includes(r.t.team);
    return `<button class="rank-row${picked ? ' picked' : ''}" data-team="${esc(r.t.team)}" data-tip="${tip([`${fmt(r.s.mean)} average`, `Team ${r.t.team} · ${c.short}`, `Middle half of matches: ${fmt(r.s.q1)}–${fmt(r.s.q3)}`, `Best ${fmt(r.s.max)} · worst ${fmt(r.s.min)}`, `${r.s.n} match${r.s.n === 1 ? '' : 'es'}`])}">
      <span class="rank-n">${i + 1}</span>
      <span class="rank-team">${picked ? `<i class="key" style="background:${teamColor(r.t.team)}"></i>` : ''}${esc(r.t.team)}</span>
      <span class="rank-track"><span class="rank-bar" style="width:${w}%"></span><span class="rank-iqr" style="left:${lo}%;width:${Math.max(0.4, hi - lo)}%"></span></span>
      <span class="rank-val">${fmt(r.s.mean)}</span></button>`;
  }).join('')}</div>
  <div class="row" style="justify-content:space-between;margin-top:8px"><p class="note">Bar: average per match. Thin line: the middle half of that team's matches. Tap a team to compare it.${hidden ? ` ${hidden} team${hidden === 1 ? '' : 's'} with fewer than ${minN} matches not shown.` : ''}</p>
  ${rows.length > 24 ? `<button class="ghost" id="an-rank-more">${A.showAllRank ? 'Show top 24' : `Show all ${rows.length}`}</button>` : ''}</div>`;
  const more = $('an-rank-more');
  if (more) more.onclick = () => { A.showAllRank = !A.showAllRank; renderRank(); };
}

/* ---------- compare up to three teams ---------- */
function renderCompare() {
  const el = $('an-compare');
  $('an-picked').innerHTML = A.picked.map(t => `<span class="chip"><i class="key" style="background:${teamColor(t)}"></i>${esc(t)}<button class="chip-x" data-unpick="${esc(t)}" aria-label="Remove ${esc(t)}">×</button></span>`).join('');
  if (!A.picked.length) { el.innerHTML = '<p class="note">Add up to three teams, for example your next alliance or opponents. You can also tap a team in the ranking or the table.</p>'; return; }
  const T = A.picked.map(p => A.stats.teams.find(t => t.team === p));
  const M = A.stats.metrics;
  const field = code => { const xs = A.stats.teams.map(t => t.num[code]?.mean).filter(Number.isFinite).sort((a, b) => a - b); return { max: xs[xs.length - 1] || 1, median: xs.length ? xs[Math.floor(xs.length / 2)] : NaN }; };

  const tiles = `<div class="tiles">${T.map(t => `<div class="tile" style="border-top-color:${teamColor(t.team)}">
      <div class="tile-team">${esc(t.team)}</div><div class="note">${t.matches} matches · ${t.entries} entries</div>
      <dl>${headlines().slice(0, 4).map(c => `<dt>${esc(c.short)}</dt><dd>${fmt(t.num[c.code].mean)}</dd>`).join('')}</dl></div>`).join('')}</div>`;

  const perMatch = `<h3>Per match</h3><div class="multiples" id="an-permatch"></div>`;

  const bars = (title, list, val, scale, fmtv, note) => list.length ? `<h3>${title}</h3>${note ? `<p class="note">${note}</p>` : ''}<div class="cmp">${list.map(c => {
    const f = scale(c);
    return `<div class="cmp-metric"><div class="cmp-label">${esc(c.short)}</div>${T.map(t => {
      const v = val(t, c), w = Number.isFinite(v) ? Math.max(0, Math.min(100, (v / f.max) * 100)) : 0;
      return `<div class="cmp-row" data-tip="${tip([fmtv(v), `Team ${t.team} · ${c.short}`, Number.isFinite(f.median) ? `Field median ${fmtv(f.median)}` : ''].filter(Boolean))}" tabindex="0">
        <span class="cmp-team">${esc(t.team)}</span><span class="cmp-track"><span class="cmp-bar" style="width:${w}%;background:${teamColor(t.team)}"></span>${Number.isFinite(f.median) ? `<span class="cmp-med" style="left:${(f.median / f.max) * 100}%"></span>` : ''}</span><span class="cmp-val">${fmtv(v)}</span></div>`;
    }).join('')}</div>`;
  }).join('')}</div>` : '';

  const numericBars = bars('Against the field', M.numeric, (t, c) => t.num[c.code].mean, c => field(c.code), fmt,
    'Average per match. Bars are scaled to the best team at this event; the grey tick is the median team.');
  const boolBars = bars('How often', M.boolean, (t, c) => t.bool[c.code].rate, c => {
    const xs = A.stats.teams.map(t => t.bool[c.code].rate).filter(Number.isFinite).sort((a, b) => a - b);
    return { max: 1, median: xs.length ? xs[Math.floor(xs.length / 2)] : NaN };
  }, pct, 'Share of matches. The grey tick is the median team.');

  const outcomes = M.select.length ? `<h3>Outcomes</h3><div class="outcomes">${M.select.map(c => {
    const choices = Object.keys(c.choices || {});
    const seen = [...new Set([...choices, ...T.flatMap(t => Object.keys(t.select[c.code]))])].filter(k => T.some(t => t.select[c.code][k]));
    const name = k => c.choices?.[k] ?? k;
    return `<div class="outcome"><div class="cmp-label">${esc(c.short)}</div>
      ${T.map(t => { const total = Object.values(t.select[c.code]).reduce((a, b) => a + b, 0) || 1;
        return `<div class="seg-row"><span class="cmp-team">${esc(t.team)}</span><span class="seg">${seen.map((k, i) => { const n = t.select[c.code][k] || 0; return n ? `<span class="seg-part" style="flex:${n};background:var(--c${(i % 8) + 1})" data-tip="${tip([`${n} of ${total} matches`, `Team ${t.team} · ${name(k)}`])}"></span>` : ''; }).join('')}</span></div>`; }).join('')}
      <div class="legend">${seen.map((k, i) => `<span><i class="key" style="background:var(--c${(i % 8) + 1})"></i>${esc(name(k))}</span>`).join('')}</div></div>`;
  }).join('')}</div>` : '';

  const tags = M.multi.length ? `<h3>Tags</h3><div class="tagcols">${T.map(t => `<div><div class="cmp-team" style="margin-bottom:6px"><i class="key" style="background:${teamColor(t.team)}"></i>${esc(t.team)}</div>${M.multi.map(c => {
    const list = Object.entries(t.multi[c.code]).sort((a, b) => b[1] - a[1]);
    return list.length ? list.map(([k, n]) => `<span class="tag">${esc(c.choices?.[k] ?? k)} <b>${n}/${t.matches}</b></span>`).join('') : '<span class="note">No tags</span>';
  }).join('')}</div>`).join('')}</div>` : '';

  const timelines = renderTimelines(T);
  el.innerHTML = tiles + perMatch + numericBars + outcomes + boolBars + tags + timelines;
  renderPerMatch();
}

/* small-multiple line charts of headline numbers by match */
function renderPerMatch() {
  const box = $('an-permatch'); if (!box) return;
  const T = A.picked.map(p => A.stats.teams.find(t => t.team === p));
  const list = headlines().slice(0, 4);
  if (!list.length) { box.innerHTML = ''; return; }
  box.innerHTML = list.map(c => `<figure class="mini"><figcaption>${esc(c.short)}</figcaption><div class="mini-plot" data-code="${esc(c.code)}"></div></figure>`).join('')
    + `<div class="legend" style="grid-column:1/-1">${T.map(t => `<span><i class="key line" style="background:${teamColor(t.team)}"></i>${esc(t.team)}</span>`).join('')}</div>`;
  for (const plot of box.querySelectorAll('.mini-plot')) {
    const code = plot.dataset.code, c = colOf(code);
    const W = Math.max(220, plot.clientWidth), H = 170, L = 34, R = 10, Tp = 10, B = 24;
    const pts = T.map(t => ({ t, p: t.perMatch.map(m => ({ x: Number(m.match), y: m.v[code], m: m.match })).filter(p => Number.isFinite(p.x) && Number.isFinite(p.y)) }));
    const xs = pts.flatMap(s => s.p.map(p => p.x)), ys = pts.flatMap(s => s.p.map(p => p.y));
    if (!xs.length) { plot.innerHTML = '<p class="note">No numbers.</p>'; continue; }
    const x0 = Math.min(...xs), x1 = Math.max(...xs) === x0 ? x0 + 1 : Math.max(...xs);
    const yMax = niceMax(Math.max(...ys, 1));
    const X = x => L + ((x - x0) / (x1 - x0)) * (W - L - R), Y = y => Tp + (1 - y / yMax) * (H - Tp - B);
    const ticks = [0, yMax / 2, yMax];
    let svg = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(c.short)} by match">`;
    svg += ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/><text x="${L - 6}" y="${Y(v) + 4}" class="axis" text-anchor="end">${fmt(v)}</text>`).join('');
    svg += `<text x="${L}" y="${H - 6}" class="axis">Match ${x0}</text><text x="${W - R}" y="${H - 6}" class="axis" text-anchor="end">${x1}</text>`;
    for (const s of pts) {
      if (s.p.length > 1) svg += `<polyline points="${s.p.map(p => `${X(p.x)},${Y(p.y)}`).join(' ')}" fill="none" stroke="${teamColor(s.t.team)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
      svg += s.p.map(p => `<g data-tip="${tip([fmt(p.y), `Team ${s.t.team} · match ${p.m}`, c.short])}"><circle cx="${X(p.x)}" cy="${Y(p.y)}" r="12" fill="transparent"/><circle cx="${X(p.x)}" cy="${Y(p.y)}" r="4" fill="${teamColor(s.t.team)}" class="ring"/></g>`).join('');
    }
    plot.innerHTML = svg + '</svg>';
  }
}
function niceMax(v) { const p = 10 ** Math.floor(Math.log10(v)); for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p; return v; }

/* when actions happen during each timed phase */
function renderTimelines(T) {
  const fields = [...new Map(A.stats.metrics.times.map(c => [c.field, c])).values()];
  if (!fields.length) return '';
  return `<h3>When they act</h3><p class="note">Every logged action across all of a team's matches, by seconds into the phase.</p>` + fields.map(f => {
    const actions = A.stats.metrics.times.filter(c => c.field === f.field)
      .filter(c => T.some(t => t.times[c.code].some(m => m.events.length)));
    if (!actions.length) return '';
    const dur = f.duration || Math.ceil(Math.max(...T.flatMap(t => actions.flatMap(c => t.times[c.code].flatMap(m => m.events.map(e => e.end ?? e.t)))), 10));
    const W = 700, L = 210, R = 12, rowH = 22, head = 18;
    return `<figure class="timeline"><figcaption>${esc(f.section)}</figcaption>${T.map(t => {
      const H = head + actions.length * rowH + 20;
      const X = s => L + (Math.min(s, dur) / dur) * (W - L - R);
      let svg = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMinYMin meet" role="img" aria-label="Team ${esc(t.team)} ${esc(f.section)} timeline">`;
      svg += `<text x="0" y="13" class="tl-team">${esc(t.team)}</text>`;
      for (const s of [0, dur / 2, dur]) svg += `<line x1="${X(s)}" x2="${X(s)}" y1="${head}" y2="${head + actions.length * rowH}" class="grid"/><text x="${X(s)}" y="${H - 4}" class="axis" text-anchor="middle">${Math.round(s)}s</text>`;
      actions.forEach((c, i) => {
        const y = head + i * rowH + rowH / 2;
        const evs = t.times[c.code].flatMap(m => m.events.map(e => ({ ...e, match: m.match })));
        svg += `<text x="${L - 8}" y="${y + 4}" class="axis" text-anchor="end">${esc(c.actionLabel)}</text>`;
        svg += evs.map(e => e.end !== undefined
          ? `<rect x="${X(e.t)}" y="${y - 4}" width="${Math.max(2, X(e.end) - X(e.t))}" height="8" rx="3" fill="${teamColor(t.team)}" opacity=".55"><title>Match ${esc(e.match)}: ${e.t}–${e.end}s</title></rect>`
          : `<circle cx="${X(e.t)}" cy="${y}" r="4" fill="${teamColor(t.team)}" opacity=".55"><title>Match ${esc(e.match)}: ${e.t}s</title></circle>`).join('');
      });
      return svg + '</svg>';
    }).join('')}</figure>`;
  }).join('');
}

/* ---------- all-teams table ---------- */
function tableColumns() {
  const M = A.stats.metrics;
  return [
    { key: 'team', label: 'Team', get: t => Number(t.team) || t.team, show: t => t.team },
    { key: 'matches', label: 'Matches', get: t => t.matches, show: t => t.matches },
    ...M.numeric.map(c => ({ key: c.code, label: c.short, get: t => t.num[c.code].mean, show: t => fmt(t.num[c.code].mean) })),
    ...M.boolean.map(c => ({ key: c.code, label: c.short, get: t => t.bool[c.code].rate, show: t => pct(t.bool[c.code].rate) })),
  ];
}
function renderTable() {
  const cols = tableColumns();
  const { key, dir } = A.sort;
  const col = cols.find(c => c.key === key) || cols[0];
  const rows = [...A.stats.teams].sort((a, b) => { const x = col.get(a), y = col.get(b); const nx = Number.isFinite(x) ? x : -Infinity, ny = Number.isFinite(y) ? y : -Infinity; return (typeof x === 'string' || typeof y === 'string' ? String(x).localeCompare(String(y)) : nx - ny) * dir; });
  $('an-table').innerHTML = `<thead><tr>${cols.map(c => `<th class="${c.key === 'team' ? '' : 'num'}"><button class="sort" data-sort="${esc(c.key)}">${esc(c.label)}${c.key === key ? (dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>`).join('')}</tr></thead>
    <tbody>${rows.map(t => `<tr data-team="${esc(t.team)}">${cols.map(c => `<td class="${c.key === 'team' ? '' : 'num'}">${esc(c.show(t))}</td>`).join('')}</tr>`).join('')}</tbody>`;
}
async function copyTable() {
  const cols = tableColumns();
  const text = [cols.map(c => c.label), ...A.stats.teams.map(t => cols.map(c => { const v = c.get(t); return typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : v ?? ''; }))].map(r => r.join('\t')).join('\n');
  try { await navigator.clipboard.writeText(text); $('an-copy').textContent = 'Copied'; setTimeout(() => ($('an-copy').textContent = 'Copy table'), 1500); }
  catch { $('an-copy').textContent = 'Copy blocked'; }
}
