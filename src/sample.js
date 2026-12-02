// Generates FAKE scouting data shaped like the 2026 QRScout "Data Entry" sheet
// (same 44 columns, similar counts, timestamps, tags and comment lengths),
// so transfer tests are realistic without publishing anyone's real notes.

const HEADER = ['Scouter Initials', 'Driver Station', 'Match Number', 'Team and Robot', 'Starting Position', 'No Show',
  ...['Cycles', 'Depot Collect', 'Outpost Collect', 'Neutral Zone Collect', 'Passing', 'Faffing/Stuck on Fuel']
    .flatMap(a => [`${a} in Actions (count)`, `${a} in Actions (timestamps)`]),
  'Fuel Scored in Auto?', 'Climbed', 'Where Climbed', 'Did They Cross Midfield Line?',
  ...['Cycles', 'Passing from Neutral Zone', 'Defense', "Passing from Opponent's Zone", 'Faffing/Stuck on Fuel']
    .flatMap(a => [`${a} in Actions (count)`, `${a} in Actions (timestamps)`]),
  'Fuel Scored in Teleop?', 'Climbed', 'Where Climbed', 'How Long To Climb?', 'Was the robot defended?',
  'Mechanical Issue?', 'Died?', 'Tipped/Fell Over', 'Scoring Effectiveness', 'Defense Skill', 'Tags', 'Comments'];

const TAGS = ['Slow Driving', 'Fast Driving', 'Slow Intake', 'Fast Intake', 'Inaccurate Scoring', 'Shooting While Moving',
  'Good at passing', 'In the way', 'Good at pushing fuel', "Passed from opponent's zone"];
const BITS = ['solid auto', 'missed a few shots', 'very fast cycles', 'got stuck on the bump', 'great driver',
  'played defense most of teleop', 'intake jammed twice', 'shoots from far away', 'slow to line up', 'fed partners well',
  'climbed quickly', 'tipped near the trench', 'struggled under defense', 'consistent scorer', 'auto missed preload'];

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function sampleTSV(matches = 124, perMatch = 12, seed = 2026) {
  const r = rng(seed);
  const pick = a => a[Math.floor(r() * a.length)];
  const count = (mean, max) => { let n = 0; while (n < max && r() < mean / (mean + 1)) n++; return n; };
  const times = (n, span) => Array.from({ length: n }, () => Math.round(r() * span * 10) / 10).sort((a, b) => a - b).join(',');
  const action = (mean, max, span) => { const n = count(mean, max); return [n, n ? times(n, span) : '']; };
  const teams = Array.from({ length: 75 }, () => 100 + Math.floor(r() * 10900));
  const scouts = ['KC', 'JG', 'AL 3467', 'AH 2659', 'FH 2659', 'MR', 'TS 238', 'BW 6329', 'DP', 'EN', 'RL', 'SO'];
  const lines = [HEADER.join('\t')];
  for (let m = 1; m <= matches; m++) {
    for (let s = 0; s < perMatch; s++) {
      const row = [pick(scouts), pick(['R1', 'R2', 'R3', 'B1', 'B2', 'B3']), m, pick(teams), pick(['OT', 'OB', 'H', 'DB', 'DT']), 'FALSE',
        ...action(1.2, 11, 20), ...action(0.12, 2, 20), ...action(0.02, 2, 20), ...action(0.8, 5, 20), ...action(0.01, 5, 20), ...action(0.05, 2, 20),
        5 * Math.floor(r() * 7), pick(['No', 'No', 'Yes']), pick(['No', 'Mid', 'Out']), pick(['No', 'Yes', 'Mid']),
        ...action(4, 13, 140), ...action(1.2, 7, 140), ...action(0.85, 17, 140), ...action(0.27, 10, 140), ...action(0.16, 4, 140),
        5 * Math.floor(r() * 25), pick(['No', 'L1', 'L2', 'L3', 'F']), pick(['No', 'Mid', 'Out', 'Dep']), Math.floor(r() * 12),
        r() < 0.3 ? 'TRUE' : 'FALSE', r() < 0.1 ? 'TRUE' : 'FALSE', r() < 0.05 ? 'TRUE' : 'FALSE', r() < 0.03 ? 'TRUE' : 'FALSE',
        Math.floor(r() * 6), Math.floor(r() * 4),
        r() < 0.68 ? [...new Set(Array.from({ length: 1 + Math.floor(r() * 3) }, () => pick(TAGS)))].join(',') : '',
        r() < 0.66 ? Array.from({ length: 1 + Math.floor(r() * 3) }, () => pick(BITS)).join(', ') : ''];
      lines.push(row.join('\t'));
    }
  }
  return lines.join('\n') + '\n';
}
