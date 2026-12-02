// Event data from The Blue Alliance (and Statbotics EPA), refreshed whenever the
// device is online. Stored on the device and passed along in transfers, so
// offline devices get it too.
//
// Stored shape:
// { event, fetched, oprs: {team: {opr, dpr, ccwm}}, coprs: {component: {team: n}},
//   rankings: {team: {rank, rp, w, l, t, played}}, epa: {team: {total, unitless}},
//   results: {match: {red: [teams], blue: [teams], rs, bs, rb?: {...}, bb?: {...}}},
//   schedule: {event, fetched, matches: {n: {R1..B3}}} }

const TBA = 'https://www.thebluealliance.com/api/v3';
const team = k => Number(String(k).replace('frc', ''));

async function get(path, key) {
  const r = await fetch(TBA + path, { headers: { 'X-TBA-Auth-Key': key }, cache: 'no-cache' });
  if (r.status === 401) throw new Error('TBA rejected the API key');
  if (r.status === 404) throw new Error(`TBA has no event "${path.split('/')[2]}"`);
  if (!r.ok) throw new Error(`TBA answered ${r.status}`);
  return r.json();
}

// Flatten one alliance's score breakdown to numbers only (that's what the charts use).
// Nested sections (2026's hubScore) become "hubScore.shift1Count" and so on.
function numbersOnly(o, prefix = '') {
  const out = {};
  for (const [k, v] of Object.entries(o || {})) {
    if (typeof v === 'number') out[prefix + k] = v;
    else if (typeof v === 'boolean') out[prefix + k] = v ? 1 : 0;
    else if (v && typeof v === 'object' && !Array.isArray(v) && !prefix) Object.assign(out, numbersOnly(v, k + '.'));
  }
  return out;
}

export async function fetchEventData(ev, key) {
  const [oprs, coprs, rankings, matches] = await Promise.all([
    get(`/event/${ev}/oprs`, key).catch(() => null),
    get(`/event/${ev}/coprs`, key).catch(() => null),
    get(`/event/${ev}/rankings`, key).catch(() => null),
    get(`/event/${ev}/matches`, key),
  ]);
  const out = { event: ev, fetched: Date.now(), oprs: {}, coprs: {}, rankings: {}, epa: {}, results: {} };
  if (oprs?.oprs) for (const [k, v] of Object.entries(oprs.oprs)) out.oprs[team(k)] = { opr: v, dpr: oprs.dprs?.[k], ccwm: oprs.ccwms?.[k] };
  if (coprs) for (const [comp, byTeam] of Object.entries(coprs)) out.coprs[comp] = Object.fromEntries(Object.entries(byTeam).map(([k, v]) => [team(k), v]));
  // the ranking stats TBA names for this game (e.g. "Avg Match", "Avg Auto Fuel")
  out.rankStats = (rankings?.sort_order_info || []).map(x => x.name).filter(Boolean);
  for (const r of rankings?.rankings || []) {
    out.rankings[team(r.team_key)] = { rank: r.rank, rp: r.sort_orders?.[0], w: r.record?.wins, l: r.record?.losses, t: r.record?.ties, played: r.matches_played, stats: (r.sort_orders || []).slice(0, out.rankStats.length) };
  }
  const schedule = { event: ev, fetched: Date.now(), matches: {} };
  for (const m of matches) {
    if (m.comp_level !== 'qm') continue;
    const red = m.alliances.red.team_keys.map(team), blue = m.alliances.blue.team_keys.map(team);
    schedule.matches[m.match_number] = Object.fromEntries([...red.map((t, i) => ['R' + (i + 1), t]), ...blue.map((t, i) => ['B' + (i + 1), t])]);
    const rs = m.alliances.red.score, bs = m.alliances.blue.score;
    if (rs >= 0 && bs >= 0 && m.actual_time) {
      out.results[m.match_number] = { red, blue, rs, bs, rb: numbersOnly(m.score_breakdown?.red), bb: numbersOnly(m.score_breakdown?.blue) };
    }
  }
  out.schedule = Object.keys(schedule.matches).length ? schedule : null;
  // Statbotics EPA is optional: skip quietly if it can't be reached.
  try {
    const r = await fetch(`https://api.statbotics.io/v3/team_events?event=${encodeURIComponent(ev)}&limit=1000`, { cache: 'no-cache' });
    if (r.ok) for (const t of await r.json()) {
      const tp = t.epa?.total_points;
      const parts = Object.fromEntries(Object.entries(t.epa?.breakdown || {}).filter(([k, v]) => typeof v === 'number' && k !== 'total_points' && !/^rp_\d|tiebreaker/.test(k)));
      out.epa[t.team] = { total: typeof tp === 'number' ? tp : tp?.mean ?? t.epa?.breakdown?.total_points, unitless: t.epa?.unitless, parts };
    }
  } catch { /* optional */ }
  return out;
}

// For transfers: everything except the per-alliance breakdowns, which are large
// and only needed on the device that analyses matches in depth.
export function forTransfer(t) {
  if (!t) return null;
  const results = Object.fromEntries(Object.entries(t.results || {}).map(([k, r]) => [k, { red: r.red, blue: r.blue, rs: r.rs, bs: r.bs }]));
  return { ...t, results, schedule: undefined };
}

// Merge newer data from a transfer without throwing away breakdowns we already have.
export function mergeReceived(mine, theirs) {
  if (!theirs) return mine;
  if (mine && mine.event === theirs.event && (mine.fetched || 0) >= (theirs.fetched || 0)) return mine;
  const results = { ...theirs.results };
  if (mine && mine.event === theirs.event) for (const [k, r] of Object.entries(mine.results || {})) if (results[k] && r.rb) results[k] = { ...results[k], rb: r.rb, bb: r.bb };
  return { ...theirs, results };
}

// Friendlier names for TBA's component keys ("Hub Auto Fuel Count" stays as is; camelCase gets spaced).
export function componentLabel(k) {
  if (k.includes(' ')) return k;
  const [a, b] = k.includes('.') ? k.split('.') : [null, k];
  const nice = x => x.replace(/_/g, ' ').replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/(\d)([A-Z])/g, '$1 $2').toLowerCase().replace(/^./, c => c.toUpperCase());
  return a ? `${nice(a.replace(/Score$/, ''))}: ${nice(b).toLowerCase()}` : nice(b);
}
