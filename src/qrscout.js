// Reading QRScout configs and the tab-separated text inside QRScout's QR codes.
// The column order here is exactly QRScout's output order, which is also the
// column order of the Google Sheet "Data Entry" tab the codes get scanned into.

export function columnsFromConfig(config) {
  const cols = [];
  for (const section of config.sections ?? []) {
    for (const f of section.fields ?? []) {
      if (f.type === 'action-tracker') {
        for (const a of f.actions ?? []) {
          const base = { section: section.name, field: f.code, action: a.code, actionLabel: a.label, duration: f.timerDuration ?? f.autoStopSeconds, hold: f.mode !== 'tap' };
          cols.push({ ...base, code: `${f.code}_${a.code}_count`, label: `${a.label} in ${f.title} (count)`, short: `${section.name} ${a.label.toLowerCase()}`, type: 'number', kind: 'action-count' });
          cols.push({ ...base, code: `${f.code}_${a.code}_times`, label: `${a.label} in ${f.title} (timestamps)`, short: `${section.name} ${a.label.toLowerCase()} times`, type: 'text', kind: 'action-times' });
        }
      } else {
        cols.push({
          code: f.code, label: f.title, section: section.name, kind: f.type,
          type: { counter: 'number', 'multi-counter': 'number', number: 'number', range: 'number', timer: 'number', 'TBA-match-number': 'number', 'TBA-team-and-robot': 'number',
            boolean: 'boolean', select: 'select', 'multi-select': 'multi', 'checkbox-select': 'multi', text: 'text', image: 'text' }[f.type] ?? 'text',
          choices: f.choices, min: f.min, max: f.max, step: f.step,
        });
      }
    }
  }
  // Short labels for charts: drop question marks, and prefix the section when two fields share a title.
  const dup = new Set(cols.filter((c, i) => cols.findIndex(x => x.label === c.label) !== i).map(c => c.label));
  const sec = name => (/^autonomous$/i.test(name) ? 'Auto' : name);
  for (const c of cols) if (c.short) c.short = c.short.replace(/^Autonomous\b/, 'Auto');
  for (const c of cols) if (!c.short) c.short = (dup.has(c.label) ? `${sec(c.section)} ${c.label.toLowerCase()}` : c.label).replace(/\?$/, '');
  return cols;
}

// Columns the hub uses to label an entry, found by common code names.
export function keyColumns(cols) {
  const find = (...names) => cols.find(c => names.includes(c.code))?.code;
  return {
    match: find('matchNumber', 'match'),
    team: find('robot', 'teamNumber', 'team'),
    station: find('driverStation', 'station'),
    scouter: find('scouter', 'scouterInitials', 'initials'),
  };
}

// Turn one scanned QRScout string into { values, problem }.
export function parseScan(text, cols) {
  const parts = text.replace(/\r?\n$/, '').split('\t');
  const values = {};
  cols.forEach((c, i) => { values[c.code] = parts[i] ?? ''; });
  let problem = null;
  if (parts.length !== cols.length) {
    problem = `Expected ${cols.length} fields but the code had ${parts.length}. The form config on this device may not match the scouts'.`;
    parts.slice(cols.length).forEach((p, i) => { values[`extra_${i + 1}`] = p; });
  }
  return { values, problem };
}

export function looksLikeScan(text) {
  return (text.match(/\t/g) || []).length >= 3;
}

// Rows for export, in config column order (any extra codes appended at the end).
export function toRows(valuesList, cols) {
  const extra = [...new Set(valuesList.flatMap(v => Object.keys(v)))].filter(k => !cols.some(c => c.code === k));
  const order = [...cols.map(c => c.code), ...extra];
  const header = [...cols.map(c => c.label), ...extra];
  return { header, rows: valuesList.map(v => order.map(k => v[k] ?? '')) };
}

export function toTSV(header, rows, withHeader = true) {
  const clean = x => String(x).replace(/[\t\r\n]+/g, ' ');
  return [...(withHeader ? [header] : []), ...rows].map(r => r.map(clean).join('\t')).join('\n') + '\n';
}

export function toCSV(header, rows) {
  const q = x => { const s = String(x); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [header, ...rows].map(r => r.map(q).join(',')).join('\r\n') + '\r\n';
}

// Minimal CSV/TSV reader for importing an exported Data Entry sheet.
export function parseTable(text) {
  const sep = (text.split('\n')[0] || '').includes('\t') ? '\t' : ',';
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"' && cell === '' && sep === ',') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}
