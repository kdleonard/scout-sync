"""Convert a QRScout "Data Entry" tab (xlsx) into a TSV the hub can load as an event.

Comments are removed and scouter initials are replaced with neutral labels, so the
file can be published. Usage: python3 sheet_to_event.py input.xlsx output.tsv
"""
import csv, sys
import openpyxl

src, out = sys.argv[1], sys.argv[2]
ws = openpyxl.load_workbook(src, read_only=True, data_only=True)['Data Entry']
rows = list(ws.iter_rows(values_only=True))
header = [h for h in rows[0] if h is not None]
n = len(header)  # 44 labelled columns; QRScout's 45th (Version) has no header
scouts = {}

def cell(v):
    if v is None: return ''
    if isinstance(v, bool): return 'true' if v else 'false'
    if isinstance(v, float) and v.is_integer(): return str(int(v))
    return str(v).replace('\t', ' ').replace('\r', ' ').replace('\n', ' ')

kept = 0
with open(out, 'w', newline='') as f:
    w = csv.writer(f, delimiter='\t', lineterminator='\n', quoting=csv.QUOTE_NONE, escapechar=None)
    w.writerow(header)
    for r in rows[1:]:
        r = list(r[:n]) + [None] * (n - len(r[:n]))
        if all(v in (None, '') for v in r): continue
        if sum(1 for v, h in zip(r, header) if str(v).strip() == h) >= 5: continue  # a header row pasted into the data
        who = str(r[0] or '').strip()
        if who: r[0] = scouts.setdefault(who.lower(), f'Scout {len(scouts) + 1:02d}')
        r[header.index('Comments')] = None
        w.writerow([cell(v) for v in r]); kept += 1
print(f'{kept} rows, {len(scouts)} scouters anonymised -> {out}')
