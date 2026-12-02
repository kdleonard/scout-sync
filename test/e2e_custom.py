# Live TBA sync (key from the TBA_KEY environment variable, never stored in the repo)
# plus the Customize dialog on several pages.
# Usage: serve docs/ on :8766; TBA_KEY=... python3 test/e2e_custom.py
import json, os, shutil
from playwright.sync_api import sync_playwright

URL = 'http://localhost:8766/'
W = '/tmp/customtest'
shutil.rmtree(W, ignore_errors=True); os.makedirs(W)
errors, report = [], {}

with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(f'{W}/profile', executable_path='/usr/bin/google-chrome', viewport={'width': 1366, 'height': 900})
    pg = ctx.pages[0]
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('console', lambda m: m.type == 'error' and 'favicon' not in m.text and errors.append('console: ' + m.text))
    pg.on('dialog', lambda d: d.accept())
    pg.goto(URL + '#setup'); pg.wait_for_selector('#st-seq', state='attached'); pg.wait_for_timeout(500)
    pg.click('#hopper'); pg.wait_for_timeout(2500)
    pg.fill('#tba-event', '2026hop'); pg.fill('#tba-key', os.environ['TBA_KEY']); pg.click('#tba-fetch')
    pg.wait_for_function("document.getElementById('tba-status').textContent.startsWith('Last refreshed') || document.getElementById('tba-status').textContent.startsWith('Couldn')", timeout=60000)
    report['tba_status'] = pg.inner_text('#tba-status')

    pg.click('#tab-data'); pg.click('#sub-btn-team'); pg.wait_for_timeout(800)
    pg.fill('#team-form input', '6329'); pg.press('#team-form input', 'Enter'); pg.wait_for_timeout(800)
    report['team_facts'] = pg.inner_text('.facts').replace('\n', ' | ')
    report['team_sections_before'] = [h.inner_text() for h in pg.query_selector_all('#sub-team h2, #sub-team h3')]
    # customize: hide the matches table and one metric
    pg.click('#customize'); pg.wait_for_selector('#cust-dialog[open]')
    report['cust_groups'] = [l.inner_text() for l in pg.query_selector_all('#cust-body legend')]
    pg.screenshot(path=f'{W}/01_customize_team.png')
    pg.uncheck('#cust-body input[data-cust="block"][data-id="matches"]')
    pg.uncheck('#cust-body input[data-cust="metric"][data-id="n:autoFuelScored"]')
    pg.click('#cust-dialog .dlg-foot button.act'); pg.wait_for_timeout(500)
    report['team_sections_after'] = [h.inner_text() for h in pg.query_selector_all('#sub-team h2, #sub-team h3')]
    report['auto_fuel_still_shown'] = 'Fuel Scored in Auto' in pg.inner_text('#sub-team')
    pg.screenshot(path=f'{W}/02_team_after.png', clip={'x': 0, 'y': 0, 'width': 1366, 'height': 2600})
    # the metric is gone from other pages too
    pg.click('#sub-btn-teams'); pg.wait_for_timeout(500)
    report['rank_menu_has_auto_fuel'] = 'Fuel Scored in Auto' in pg.inner_text('#rank-metric')
    report['rank_metric_now'] = pg.eval_on_selector('#rank-metric', 'e => e.selectedOptions[0].textContent')
    report['tba_metrics_in_menu'] = [o.inner_text() for o in pg.query_selector_all('#rank-metric optgroup[label="TBA"] option')]
    report['epa_parts'] = len(pg.query_selector_all('#rank-metric optgroup[label="Statbotics EPA breakdown"] option'))
    # match page with a real breakdown
    pg.click('#sub-btn-match'); pg.wait_for_timeout(300)
    pg.fill('#match-form input', '44'); pg.press('#match-form input', 'Enter'); pg.wait_for_timeout(700)
    report['match_head'] = pg.inner_text('.match-head')
    report['breakdown_rows'] = [r.inner_text().replace('\t', ' | ') for r in pg.query_selector_all('#sub-match table tbody tr')][-6:]
    pg.screenshot(path=f'{W}/03_match.png', clip={'x': 0, 'y': 0, 'width': 1366, 'height': 2600})
    # hide a chart type
    pg.click('#sub-btn-charts'); pg.wait_for_timeout(400)
    pg.click('#customize'); pg.uncheck('#cust-body input[data-cust="block"][data-id="quality"]'); pg.click('#cust-dialog .dlg-foot button.act'); pg.wait_for_timeout(300)
    report['chart_tabs'] = [b.inner_text() for b in pg.query_selector_all('.seg-tabs button')]
    # entries columns
    pg.click('#sub-btn-entries'); pg.wait_for_timeout(300)
    before = len(pg.query_selector_all('#table thead th'))
    pg.click('#customize'); pg.click('#cust-body [data-custall="col"][data-on="0"]'); pg.check('#cust-body input[data-id="matchNumber"]'); pg.check('#cust-body input[data-id="robot"]'); pg.check('#cust-body input[data-id="teleFuelScored"]')
    pg.click('#cust-dialog .dlg-foot button.act'); pg.wait_for_timeout(300)
    report['entries_cols'] = [before, [t.inner_text() for t in pg.query_selector_all('#table thead th')]]
    pg.screenshot(path=f'{W}/04_entries.png')
    # reload: settings persist
    pg.reload(); pg.wait_for_timeout(1200)
    report['entries_cols_after_reload'] = len(pg.query_selector_all('#table thead th'))
    ctx.close()

report['errors'] = errors
print(json.dumps(report, indent=1))
