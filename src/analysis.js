// Team statistics computed from the current entries, driven entirely by the form
// config, so it keeps working when next season's config arrives.
//
// Double scouting: when several scouts covered the same robot in the same match,
// their entries are combined into one team-match first ("max" by default, as in
// the team's 2026 sheet, since scouts tend to miss things rather than invent them;
// "mean" is the alternative), then team averages are taken over matches.

const num = x => { if (x === '' || x === null || x === undefined) return NaN; const n = Number(x); return Number.isFinite(n) ? n : NaN; };
const truthy = x => /^(true|yes|1)$/i.test(String(x ?? '').trim());

export function quantile(sorted, q) {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

// Which columns get which kind of summary.
export function metricColumns(cols, keys) {
  const skip = new Set(Object.values(keys).filter(Boolean));
  return {
    numeric: cols.filter(c => c.type === 'number' && !skip.has(c.code)),
    boolean: cols.filter(c => c.type === 'boolean'),
    select: cols.filter(c => c.type === 'select' && !skip.has(c.code)),
    multi: cols.filter(c => c.type === 'multi'),
    times: cols.filter(c => c.kind === 'action-times'),
  };
}

// Parse an action-tracker times string: "1.2,5.5" (tap) or "1.2-3.4,7-8" (hold).
export function parseTimes(s) {
  if (!s) return [];
  return String(s).split(',').map(x => x.trim()).filter(Boolean).map(x => {
    const [a, b] = x.split('-').map(Number);
    return Number.isFinite(b) ? { t: a, end: b } : { t: a };
  }).filter(e => Number.isFinite(e.t));
}

function combine(entries, M, mode) {
  const out = { scouts: entries.length, v: {} };
  for (const c of M.numeric) {
    const xs = entries.map(e => num(e[c.code])).filter(Number.isFinite);
    out.v[c.code] = xs.length ? (mode === 'mean' ? xs.reduce((a, b) => a + b, 0) / xs.length : Math.max(...xs)) : NaN;
  }
  for (const c of M.boolean) {
    const xs = entries.map(e => e[c.code]).filter(x => x !== undefined && x !== '');
    out.v[c.code] = xs.length ? (mode === 'mean' ? xs.filter(truthy).length / xs.length : xs.some(truthy) ? 1 : 0) : NaN;
  }
  for (const c of M.select) {
    const counts = {};
    for (const e of entries) { const x = e[c.code]; if (x !== undefined && x !== '') counts[x] = (counts[x] || 0) + 1; }
    const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    out.v[c.code] = best ? best[0] : '';
  }
  for (const c of M.multi) {
    out.v[c.code] = [...new Set(entries.flatMap(e => String(e[c.code] ?? '').split(',').map(s => s.trim()).filter(Boolean)))];
  }
  for (const c of M.times) {
    // use the scout who logged the most for this action
    const best = entries.map(e => parseTimes(e[c.code])).sort((a, b) => b.length - a.length)[0];
    out.v[c.code] = best || [];
  }
  return out;
}

// entries: array of value objects (current version of each entry)
export function teamStats(entries, cols, keys, mode = 'max') {
  const M = metricColumns(cols, keys);
  const byTeam = new Map();
  for (const e of entries) {
    const team = String(e[keys.team] ?? '').trim();
    if (!team) continue;
    const match = String(e[keys.match] ?? '').trim() || '?';
    if (!byTeam.has(team)) byTeam.set(team, new Map());
    const tm = byTeam.get(team);
    if (!tm.has(match)) tm.set(match, []);
    tm.get(match).push(e);
  }
  const teams = [];
  for (const [team, matches] of byTeam) {
    const tms = [...matches].map(([match, es]) => ({ match, raw: es, ...combine(es, M, mode) }))
      .sort((a, b) => (num(a.match) || 1e9) - (num(b.match) || 1e9));
    const s = { team, matches: tms.length, entries: [...matches.values()].reduce((n, es) => n + es.length, 0), perMatch: tms, num: {}, bool: {}, select: {}, multi: {}, times: {} };
    for (const c of M.numeric) {
      const xs = tms.map(m => m.v[c.code]).filter(Number.isFinite), sorted = [...xs].sort((a, b) => a - b);
      s.num[c.code] = { n: xs.length, mean: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN, min: sorted[0] ?? NaN, max: sorted[sorted.length - 1] ?? NaN,
        q1: quantile(sorted, 0.25), median: quantile(sorted, 0.5), q3: quantile(sorted, 0.75),
        sd: xs.length > 1 ? Math.sqrt(xs.reduce((a, x) => a + (x - xs.reduce((p, q) => p + q, 0) / xs.length) ** 2, 0) / (xs.length - 1)) : 0 };
    }
    for (const c of M.boolean) {
      const xs = tms.map(m => m.v[c.code]).filter(Number.isFinite);
      s.bool[c.code] = { n: xs.length, rate: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN };
    }
    for (const c of M.select) {
      const counts = {};
      for (const m of tms) if (m.v[c.code] !== '') counts[m.v[c.code]] = (counts[m.v[c.code]] || 0) + 1;
      s.select[c.code] = counts;
    }
    for (const c of M.multi) {
      const counts = {};
      for (const m of tms) for (const t of m.v[c.code]) counts[t] = (counts[t] || 0) + 1;
      s.multi[c.code] = counts;
    }
    for (const c of M.times) s.times[c.code] = tms.map(m => ({ match: m.match, events: m.v[c.code] }));
    teams.push(s);
  }
  teams.sort((a, b) => num(a.team) - num(b.team));
  return { teams, metrics: M };
}
