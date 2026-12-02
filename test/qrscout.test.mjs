import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { columnsFromConfig, keyColumns, parseScan, toRows, toTSV, parseTable, looksLikeScan } from '../src/qrscout.js';

const config = JSON.parse(readFileSync(new URL('../src/config/2026-6329.json', import.meta.url)));
const cols = columnsFromConfig(config);
assert.strictEqual(cols.length, 45);
// Labels match the team's Data Entry sheet header (first 44; the 45th, Version, has no header there)
const sheetHeader = ['Scouter Initials', 'Driver Station', 'Match Number', 'Team and Robot', 'Starting Position', 'No Show', 'Cycles in Actions (count)', 'Cycles in Actions (timestamps)', 'Depot Collect in Actions (count)', 'Depot Collect in Actions (timestamps)', 'Outpost Collect in Actions (count)', 'Outpost Collect in Actions (timestamps)', 'Neutral Zone Collect in Actions (count)', 'Neutral Zone Collect in Actions (timestamps)', 'Passing in Actions (count)', 'Passing in Actions (timestamps)', 'Faffing/Stuck on Fuel in Actions (count)', 'Faffing/Stuck on Fuel in Actions (timestamps)', 'Fuel Scored in Auto?', 'Climbed', 'Where Climbed', 'Did They Cross Midfield Line?', 'Cycles in Actions (count)', 'Cycles in Actions (timestamps)', 'Passing from Neutral Zone in Actions (count)', 'Passing from Neutral Zone in Actions (timestamps)', 'Defense in Actions (count)', 'Defense in Actions (timestamps)', "Passing from Opponent's Zone in Actions (count)", "Passing from Opponent's Zone in Actions (timestamps)", 'Faffing/Stuck on Fuel in Actions (count)', 'Faffing/Stuck on Fuel in Actions (timestamps)', 'Fuel Scored in Teleop?', 'Climbed', 'Where Climbed', 'How Long To Climb?', 'Was the robot defended?', 'Mechanical Issue?', 'Died?', 'Tipped/Fell Over', 'Scoring Effectiveness', 'Defense Skill', 'Tags', 'Comments'];
assert.deepStrictEqual(cols.slice(0, 44).map(c => c.label), sheetHeader);
assert.deepStrictEqual(keyColumns(cols), { match: 'matchNumber', team: 'robot', station: 'driverStation', scouter: 'scouter' });

// A scan shaped like QRScout's output
const scan = ['Kc', 'R3', '1', '4021', 'DB', 'false', '1', '21.5', ...Array(36).fill('0'), '1.01'].join('\t');
assert(looksLikeScan(scan));
const { values, problem } = parseScan(scan, cols);
assert.strictEqual(problem, null);
assert.strictEqual(values.matchNumber, '1');
assert.strictEqual(values.autoActions_scoring_times, '21.5');
assert.strictEqual(values.ver, '1.01');
assert(parseScan('a\tb\tc\td', cols).problem);

// Export round trip, including commas and quotes in comments
const v2 = { ...values, co: 'fast, "accurate"' };
const { header, rows } = toRows([values, v2], cols);
const back = parseTable(toTSV(header, rows));
assert.deepStrictEqual(back[0], header);
assert.strictEqual(back[2][43], 'fast, "accurate"');
console.log('all qrscout tests passed');
