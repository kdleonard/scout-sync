# End-to-end test of the Data sub-pages, TBA sync (with recorded responses),
# picklist, entries sorting and the config editor.
# Usage: serve docs/ on :8766; python3 test/e2e_views.py /tmp/tbafix
import json, os, shutil, sys
from playwright.sync_api import sync_playwright

URL = 'http://localhost:8766/'
FIX = sys.argv[1]
W = '/tmp/viewstest'
shutil.rmtree(W, ignore_errors=True); os.makedirs(W)
errors, report = [], {}

def fixture(route):
    u = route.request.url
    name = 'oprs' if u.endswith('/oprs') else 'coprs' if u.endswith('/coprs') else 'rankings' if u.endswith('/rankings') else 'matches' if u.endswith('/matches') else 'epa' if 'statbotics' in u else None
    if name is None: return route.fulfill(status=404, body='{}')
    route.fulfill(status=200, content_type='application/json', headers={'access-control-allow-origin': '*'}, body=open(f'{FIX}/{name}.json').read())

def shot(pg, path):
    h = pg.evaluate('document.documentElement.scrollHeight')
    report.setdefault('heights', {})[os.path.basename(path)] = h
    w = pg.viewport_size['width']
    pg.screenshot(path=path, full_page=False, clip={'x': 0, 'y': 0, 'width': w, 'height': min(h, 5000)}) if h > pg.viewport_size['height'] else pg.screenshot(path=path)

with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(f'{W}/profile', executable_path='/usr/bin/google-chrome', viewport={'width': 1366, 'height': 900}, permissions=['clipboard-read', 'clipboard-write'])
    ctx.route('https://www.thebluealliance.com/api/v3/**', fixture)
    ctx.route('https://api.statbotics.io/**', fixture)
    pg = ctx.pages[0]
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('console', lambda m: m.type == 'error' and 'favicon' not in m.text and errors.append('console: ' + m.text))
    pg.on('dialog', lambda d: d.accept())
    pg.goto(URL + '#setup'); pg.wait_for_selector('#st-seq', state='attached'); pg.wait_for_timeout(500)
    pg.click('#hopper'); pg.wait_for_timeout(2500)
    pg.fill('#tba-event', '2026hop'); pg.fill('#tba-key', 'test-key'); pg.click('#tba-fetch'); pg.wait_for_timeout(2500)
    report['tba_status'] = pg.inner_text('#tba-status')
    shot(pg, f'{W}/00_setup.png')

    # entries: default match order + sort by team
    pg.click('#tab-data'); pg.click('#sub-btn-entries'); pg.wait_for_timeout(600)
    first = lambda: [c.inner_text() for c in pg.query_selector_all('#table tbody tr:first-child td')[:2]]
    report['entries_default_first'] = first()
    pg.click('#table thead [data-esort="robot"]'); pg.wait_for_timeout(300); report['sorted_team_asc_first'] = first()
    pg.click('#table thead [data-esort="robot"]'); pg.wait_for_timeout(300); report['sorted_team_desc_first'] = first()
    pg.click('#table thead [data-esort="matchNumber"]'); pg.wait_for_timeout(300)
    report['tba_note'] = pg.inner_text('#tba-note')
    pg.screenshot(path=f'{W}/01_entries.png')

    for sub in ['teams', 'team', 'match', 'compare', 'picklist']:
        pg.click(f'#sub-btn-{sub}'); pg.wait_for_timeout(900)
        shot(pg, f'{W}/02_{sub}.png')
    pg.click('#sub-btn-teams'); pg.wait_for_timeout(500)
    report['rank_metric'] = pg.eval_on_selector('#rank-metric', 'e => e.selectedOptions[0].textContent')
    report['rank_top'] = [r.inner_text().replace('\n', ' ') for r in pg.query_selector_all('#rank-chart .rank-row')[:3]]
    pg.click('#tcol-copr'); pg.wait_for_timeout(300)
    report['teams_cols'] = len(pg.query_selector_all('#teams-table thead th'))
    pg.click('#teams-table [data-sort="tba:opr"]'); pg.wait_for_timeout(300)
    report['teams_sorted_opr_first'] = pg.inner_text('#teams-table tbody tr:first-child td:first-child')
    # team page via click from the table
    pg.click('#teams-table tbody tr:first-child'); pg.wait_for_timeout(800)
    report['team_page_team'] = pg.inner_text('.team-num')
    report['team_facts'] = pg.inner_text('.facts').replace('\n', ' | ')[:300]
    shot(pg, f'{W}/03_team_from_table.png')
    # match page: our next match and a played match
    pg.click('#sub-btn-match'); pg.wait_for_timeout(600)
    pg.fill('#match-form input', '44'); pg.press('#match-form input', 'Enter'); pg.wait_for_timeout(600)
    report['match_head'] = pg.inner_text('.match-head')
    report['match_preds'] = pg.inner_text('.preds').replace('\n', ' ')[:300]
    shot(pg, f'{W}/04_match44.png')
    # compare
    pg.click('#sub-btn-compare'); pg.wait_for_timeout(300)
    for t in ['3467', '6329', '238']:
        pg.fill('#cmp-form input', t); pg.press('#cmp-form input', 'Enter'); pg.wait_for_timeout(400)
    shot(pg, f'{W}/05_compare.png')
    report['compare_tiles'] = len(pg.query_selector_all('.tile'))
    # picklist: tap a team, move to tier 1, mark picked
    pg.click('#sub-btn-picklist'); pg.wait_for_timeout(500)
    first_pool = pg.get_attribute('.pool-chips .pchip', 'data-chip')
    pg.click(f'.pool-chips [data-chip="{first_pool}"]'); pg.wait_for_timeout(200)
    pg.click('[data-pickmove="t1"]'); pg.wait_for_timeout(400)
    second = pg.get_attribute('.pool-chips .pchip', 'data-chip')
    pg.click(f'.pool-chips [data-chip="{second}"]'); pg.click('[data-pickmove="dnp"]'); pg.wait_for_timeout(300)
    pg.click(f'.tier.t1 [data-chip="{first_pool}"]'); pg.click('[data-picktoggle]'); pg.wait_for_timeout(300)
    report['picklist'] = {'t1': [c.get_attribute('data-chip') for c in pg.query_selector_all('.tier.t1 .pchip')], 'dnp': [c.get_attribute('data-chip') for c in pg.query_selector_all('.tier.dnp .pchip')], 'picked_class': pg.get_attribute(f'.tier.t1 [data-chip="{first_pool}"]', 'class')}
    shot(pg, f'{W}/06_picklist.png')
    # charts
    pg.click('#sub-btn-charts'); pg.wait_for_timeout(400)
    for kind in ['scatter', 'spread', 'heat', 'dist', 'scores', 'quality']:
        pg.click(f'[data-chart="{kind}"]'); pg.wait_for_timeout(700)
        shot(pg, f'{W}/07_chart_{kind}.png')
    pg.click('[data-chart="scatter"]'); pg.wait_for_timeout(300)
    report['presets'] = [o.inner_text() for o in pg.query_selector_all('#ch-preset option')]
    report['scatter_points'] = len(pg.query_selector_all('#chart-plot .pt'))

    # config editor
    pg.click('#tab-setup'); pg.click('#config-edit'); pg.wait_for_selector('#cfg-dialog[open]')
    report['cfg_ok'] = pg.inner_text('#cfg-status')
    txt = pg.input_value('#cfg-text')
    pg.fill('#cfg-text', txt.replace('"code": "teleFuelScored"', '"code": "autoFuelScored"', 1)); pg.wait_for_timeout(200)
    report['cfg_dup'] = pg.inner_text('#cfg-status'); report['cfg_save_disabled'] = pg.is_disabled('#cfg-save')
    pg.fill('#cfg-text', txt[:-5]); pg.wait_for_timeout(200)
    report['cfg_broken'] = pg.inner_text('#cfg-status')
    pg.fill('#cfg-text', txt.replace('"title": "Comments"', '"title": "Notes"', 1)); pg.wait_for_timeout(200)
    pg.screenshot(path=f'{W}/08_config.png')
    pg.click('#cfg-save'); pg.wait_for_timeout(500)
    report['after_save_desc'] = pg.inner_text('#config-desc')
    pg.click('#tab-scout'); pg.wait_for_timeout(400)
    report['scout_has_notes_field'] = pg.is_visible('[data-code="co"] .sc-l') and 'Notes' in pg.inner_text('[data-code="co"] .sc-l')
    pg.screenshot(path=f'{W}/09_scout.png')
    # phone layout of a couple of pages
    pg.set_viewport_size({'width': 390, 'height': 844})
    pg.click('#tab-data'); pg.click('#sub-btn-team'); pg.wait_for_timeout(700); shot(pg, f'{W}/10_phone_team.png')
    pg.click('#sub-btn-match'); pg.wait_for_timeout(700); pg.screenshot(path=f'{W}/11_phone_match.png')
    ctx.close()

report['errors'] = errors
print(json.dumps(report, indent=1))
