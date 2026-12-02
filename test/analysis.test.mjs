import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { teamStats, parseTimes, quantile } from '../src/analysis.js';
import { columnsFromConfig, keyColumns, parseTable } from '../src/qrscout.js';

assert.deepStrictEqual(parseTimes('1.2,5.5'), [{ t: 1.2 }, { t: 5.5 }]);
assert.deepStrictEqual(parseTimes('1-2.5'), [{ t: 1, end: 2.5 }]);
assert.strictEqual(quantile([1, 2, 3, 4], 0.75), 3.25);

const cols = columnsFromConfig(JSON.parse(readFileSync(new URL('../src/config/2026-6329.json', import.meta.url))));
const keys = keyColumns(cols);
const rows = parseTable(readFileSync(new URL('../assets/events/2026-hopper.tsv', import.meta.url), 'utf8')).slice(1);
const entries = rows.map(r => Object.fromEntries(cols.map((c, i) => [c.code, r[i] ?? ''])));
const { teams } = teamStats(entries, cols, keys, 'max');
console.log(`${teams.length} teams, ${teams.reduce((n, t) => n + t.matches, 0)} team-matches from ${entries.length} entries`);

// Compare with the team's own Averages tab (Avg Teleop Fuel = mean over matches of MAX across scouts)
const sheet = { 3015: 145.5555556, 1787: 131.1111111, 6517: 125, 3506: 120, 3175: 113.3333333, 5454: 107.2222222 };
for (const [team, want] of Object.entries(sheet)) {
  const t = teams.find(x => x.team === team);
  const got = t.num.teleFuelScored.mean;
  console.log(team, 'teleop fuel: sheet', want.toFixed(2), 'ours', got.toFixed(2), `(${t.matches} matches)`);
}
const t = teams.find(x => x.team === '3015');
console.log('3015 sample:', JSON.stringify({ climb: t.select.climbed, tags: t.multi.tags, died: t.bool.died }));
