// Small SVG/HTML chart helpers shared by the Data pages. Charts draw at real
// pixel size, carry a hover/focus tooltip on every mark, and take their colours
// from the CSS variables (--s1..3 for teams, --c1..8 for categories).

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmt = n => (!Number.isFinite(n) ? '–' : Number.isInteger(n) ? n.toLocaleString() : Math.abs(n) >= 100 ? Math.round(n).toLocaleString() : Math.abs(n) >= 10 ? n.toFixed(1) : (n.toFixed(2).replace(/\.?0+$/, '') || '0'));
export const pct = r => (Number.isFinite(r) ? Math.round(r * 100) + '%' : '–');
export const tip = lines => esc(lines.filter(x => x !== '' && x !== null && x !== undefined).join('\n'));
export function niceMax(v) { if (!(v > 0)) return 1; const p = 10 ** Math.floor(Math.log10(v)); for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p; return v; }
function niceMin(v) { return v >= 0 ? 0 : -niceMax(-v); }

/* one shared tooltip: first line bold (the value), the rest muted; text only */
let tipEl = null;
export function setupTooltip(root) {
  tipEl ??= Object.assign(document.createElement('div'), { className: 'viz-tip', hidden: true });
  if (!tipEl.isConnected) document.body.append(tipEl);
  const show = (el, x, y) => {
    const lines = el.dataset.tip.split('\n');
    tipEl.replaceChildren();
    const b = document.createElement('b'); b.textContent = lines[0]; tipEl.append(b);
    for (const l of lines.slice(1)) { const d = document.createElement('div'); d.textContent = l; tipEl.append(d); }
    tipEl.hidden = false;
    const r = tipEl.getBoundingClientRect();
    tipEl.style.left = Math.min(innerWidth - r.width - 8, Math.max(8, x + 14)) + 'px';
    tipEl.style.top = (y - r.height - 12 < 8 ? y + 18 : y - r.height - 12) + 'px';
  };
  root.addEventListener('pointermove', e => { const el = e.target.closest?.('[data-tip]'); if (el) show(el, e.clientX, e.clientY); else tipEl.hidden = true; });
  root.addEventListener('pointerleave', () => (tipEl.hidden = true));
  root.addEventListener('focusin', e => { const el = e.target.closest?.('[data-tip]'); if (el) { const r = el.getBoundingClientRect(); show(el, r.left + r.width / 2, r.top); } });
  root.addEventListener('focusout', () => (tipEl.hidden = true));
}

/* scatter: points [{x, y, label, id, color?, strong?, tip?}] */
export function scatter(el, points, o = {}) {
  const W = Math.max(300, el.clientWidth), H = o.height || Math.min(520, Math.max(320, W * 0.6)), L = 52, R = 16, T = 14, B = 44;
  const pts = points.filter(p => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (!pts.length) { el.innerHTML = `<p class="note">No teams have both numbers.</p>`; return; }
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const x0 = niceMin(Math.min(...xs)), x1 = niceMax(Math.max(...xs)), y0 = niceMin(Math.min(...ys)), y1 = niceMax(Math.max(...ys));
  const X = v => L + ((v - x0) / (x1 - x0 || 1)) * (W - L - R), Y = v => T + (1 - (v - y0) / (y1 - y0 || 1)) * (H - T - B);
  const med = a => { const s = [...a].sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
  const mx = med(xs), my = med(ys);
  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.yLabel)} against ${esc(o.xLabel)}">`;
  for (const f of [0, 0.25, 0.5, 0.75, 1]) {
    const yv = y0 + f * (y1 - y0), xv = x0 + f * (x1 - x0);
    s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(yv)}" y2="${Y(yv)}"/><text class="axis" x="${L - 6}" y="${Y(yv) + 4}" text-anchor="end">${fmt(yv)}</text>`;
    s += `<text class="axis" x="${X(xv)}" y="${H - B + 16}" text-anchor="middle">${fmt(xv)}</text>`;
  }
  s += `<line x1="${X(mx)}" x2="${X(mx)}" y1="${T}" y2="${H - B}" class="refline"/><line x1="${L}" x2="${W - R}" y1="${Y(my)}" y2="${Y(my)}" class="refline"/>`;
  s += `<text class="axis-title" x="${(L + W - R) / 2}" y="${H - 6}" text-anchor="middle">${esc(o.xLabel)}</text>`;
  s += `<text class="axis-title" transform="translate(13 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle">${esc(o.yLabel)}</text>`;
  // label the standouts: furthest up-and-right, plus any highlighted
  const score = p => (p.x - x0) / (x1 - x0 || 1) + (p.y - y0) / (y1 - y0 || 1);
  const labelled = new Set([...pts].sort((a, b) => score(b) - score(a)).slice(0, o.labelTop ?? 6).map(p => p.id));
  for (const p of [...pts].sort((a, b) => (a.strong ? 1 : 0) - (b.strong ? 1 : 0))) {
    const cx = X(p.x), cy = Y(p.y), fill = p.color || 'var(--s1)';
    s += `<g class="pt" data-id="${esc(p.id)}" data-tip="${p.tip || tip([`${p.label}`, `${o.xLabel}: ${fmt(p.x)}`, `${o.yLabel}: ${fmt(p.y)}`])}" tabindex="0"><circle cx="${cx}" cy="${cy}" r="12" fill="transparent"/><circle cx="${cx}" cy="${cy}" r="${p.strong ? 6 : 4.5}" fill="${fill}" class="ring" ${p.strong ? '' : 'opacity=".85"'}/></g>`;
    if (labelled.has(p.id) || p.strong) s += `<text class="pt-label" x="${cx + 8}" y="${cy - 7}">${esc(p.short ?? p.label)}</text>`;
  }
  el.innerHTML = s + '</svg>';
  if (o.onClick) el.querySelectorAll('.pt').forEach(g => (g.onclick = () => o.onClick(g.dataset.id)));
}

/* horizontal box plots: rows [{id, label, min, q1, median, q3, max, mean, n}] */
export function boxplots(el, rows, o = {}) {
  if (!rows.length) { el.innerHTML = '<p class="note">No data.</p>'; return; }
  const max = niceMax(Math.max(...rows.map(r => r.max)));
  el.innerHTML = `<div class="boxes">${rows.map(r => {
    const P = v => (Math.max(0, v) / max) * 100;
    return `<button class="box-row" data-team="${esc(r.id)}" data-tip="${tip([`median ${fmt(r.median)}`, `Team ${r.label} · ${o.label}`, `Middle half ${fmt(r.q1)}–${fmt(r.q3)}`, `Range ${fmt(r.min)}–${fmt(r.max)} · average ${fmt(r.mean)}`, `${r.n} matches`])}">
      <span class="box-team">${esc(r.label)}</span>
      <span class="box-track"><span class="box-whisk" style="left:${P(r.min)}%;width:${P(r.max) - P(r.min)}%"></span><span class="box-iqr" style="left:${P(r.q1)}%;width:${Math.max(0.6, P(r.q3) - P(r.q1))}%"></span><span class="box-med" style="left:${P(r.median)}%"></span></span>
      <span class="box-val">${fmt(r.median)}</span></button>`;
  }).join('')}</div><div class="box-axis"><span>0</span><span>${fmt(max / 2)}</span><span>${fmt(max)}</span></div>`;
}

/* heatmap: rows [{id,label}], cols [{id,label}], cell(row,col) -> {p: 0..1 percentile, text} */
export function heatmap(el, rows, cols, cell) {
  el.innerHTML = `<div class="table-wrap heat-wrap"><table class="heat"><thead><tr><th>Team</th>${cols.map(c => `<th title="${esc(c.label)}"><span>${esc(c.short || c.label)}</span></th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr data-team="${esc(r.id)}"><td>${esc(r.label)}</td>${cols.map(c => {
    const v = cell(r, c);
    const step = Number.isFinite(v.p) ? Math.min(6, Math.floor(v.p * 7)) : -1;
    return `<td class="hc h${step}" data-tip="${tip([v.text, `Team ${r.label} · ${c.label}`, Number.isFinite(v.p) ? `Better than ${Math.round(v.p * 100)}% of teams` : ''])}">${esc(v.text)}</td>`;
  }).join('')}</tr>`).join('')}</tbody></table></div>`;
}

/* histogram of values */
export function histogram(el, values, o = {}) {
  const vs = values.filter(Number.isFinite);
  if (!vs.length) { el.innerHTML = '<p class="note">No data.</p>'; return; }
  const W = Math.max(300, el.clientWidth), H = 240, L = 40, R = 10, T = 10, B = 40;
  const max = Math.max(...vs), min = Math.min(0, ...vs);
  const bins = Math.min(24, Math.max(6, Math.ceil(Math.sqrt(vs.length))));
  const width = (max - min) / bins || 1;
  const counts = Array(bins).fill(0);
  for (const v of vs) counts[Math.min(bins - 1, Math.floor((v - min) / width))]++;
  const cMax = niceMax(Math.max(...counts));
  const bw = (W - L - R) / bins;
  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Distribution of ${esc(o.label)}">`;
  for (const f of [0, 0.5, 1]) s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${T + (1 - f) * (H - T - B)}" y2="${T + (1 - f) * (H - T - B)}"/><text class="axis" x="${L - 6}" y="${T + (1 - f) * (H - T - B) + 4}" text-anchor="end">${fmt(f * cMax)}</text>`;
  counts.forEach((c, i) => {
    const h = (c / cMax) * (H - T - B), x = L + i * bw + 1;
    const lo = min + i * width, hi = lo + width;
    const bar = c ? `<path d="M${x},${H - B} v${-Math.max(0, h - 3)} q0,-3 3,-3 h${Math.max(0, bw - 8)} q3,0 3,3 v${Math.max(0, h - 3)} z" fill="var(--s1)"/>` : '';
    s += `<g data-tip="${tip([`${c} team-matches`, `${o.label}: ${fmt(lo)}–${fmt(hi)}`])}"><rect x="${x}" y="${T}" width="${bw - 2}" height="${H - T - B}" fill="transparent"/>${bar}</g>`;
  });
  for (const f of [0, 0.5, 1]) s += `<text class="axis" x="${L + f * (W - L - R)}" y="${H - B + 16}" text-anchor="middle">${fmt(min + f * (max - min))}</text>`;
  s += `<text class="axis-title" x="${(L + W - R) / 2}" y="${H - 6}" text-anchor="middle">${esc(o.label)}</text>`;
  el.innerHTML = s + '</svg>';
}

/* line chart with dots: series [{name, color, points: [{x, y, label}]}], crosshair tooltip per x */
export function lines(el, series, o = {}) {
  const W = Math.max(260, el.clientWidth), H = o.height || 200, L = 40, R = 12, T = 10, B = 30;
  const all = series.flatMap(s => s.points).filter(p => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (!all.length) { el.innerHTML = '<p class="note">No data.</p>'; return; }
  const x0 = Math.min(...all.map(p => p.x)), x1 = Math.max(...all.map(p => p.x)) === x0 ? x0 + 1 : Math.max(...all.map(p => p.x));
  const yMax = niceMax(Math.max(...all.map(p => p.y), o.minMax ?? 1));
  const X = v => L + ((v - x0) / (x1 - x0)) * (W - L - R), Y = v => T + (1 - v / yMax) * (H - T - B);
  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label || 'Line chart')}">`;
  for (const f of [0, 0.5, 1]) s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(f * yMax)}" y2="${Y(f * yMax)}"/><text class="axis" x="${L - 6}" y="${Y(f * yMax) + 4}" text-anchor="end">${fmt(f * yMax)}</text>`;
  s += `<text class="axis" x="${L}" y="${H - 8}">${esc(o.xPrefix ?? 'Match ')}${fmt(x0)}</text><text class="axis" x="${W - R}" y="${H - 8}" text-anchor="end">${fmt(x1)}</text>`;
  for (const se of series) {
    const p = se.points.filter(q => Number.isFinite(q.x) && Number.isFinite(q.y)).sort((a, b) => a.x - b.x);
    if (p.length > 1) s += `<polyline points="${p.map(q => `${X(q.x)},${Y(q.y)}`).join(' ')}" fill="none" stroke="${se.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"${se.dash ? ' stroke-dasharray="5 4"' : ''}/>`;
    if (!se.noDots) s += p.map(q => `<g data-tip="${tip([fmt(q.y), `${se.name} · ${q.label ?? `match ${q.x}`}`])}"><circle cx="${X(q.x)}" cy="${Y(q.y)}" r="11" fill="transparent"/><circle cx="${X(q.x)}" cy="${Y(q.y)}" r="4" fill="${se.color}" class="ring"/></g>`).join('');
  }
  el.innerHTML = s + '</svg>';
}

/* horizontal bars as HTML rows: rows [{id,label,value,lo?,hi?,color?,tip?}] */
export function hbars(el, rows, o = {}) {
  const max = o.max ?? (Math.max(...rows.map(r => Math.max(r.value, r.hi ?? 0)), 0) || 1);
  el.innerHTML = `<div class="rank">${rows.map((r, i) => `<button class="rank-row" ${r.id ? `data-team="${esc(r.id)}"` : ''} data-tip="${r.tip || tip([o.fmt ? o.fmt(r.value) : fmt(r.value), r.label])}">
    <span class="rank-n">${o.numbered === false ? '' : i + 1}</span><span class="rank-team">${r.key ? `<i class="key" style="background:${r.key}"></i>` : ''}${esc(r.label)}</span>
    <span class="rank-track"><span class="rank-bar" style="width:${Math.max(0, (r.value / max) * 100)}%;${r.color ? `background:${r.color}` : ''}"></span>${Number.isFinite(r.lo) ? `<span class="rank-iqr" style="left:${(r.lo / max) * 100}%;width:${Math.max(0.4, ((r.hi - r.lo) / max) * 100)}%"></span>` : ''}</span>
    <span class="rank-val">${o.fmt ? o.fmt(r.value) : fmt(r.value)}</span></button>`).join('')}</div>`;
}
