# Team colours (live frc-colors.com) and scatter labels: hover grows a label;
# on touch, the first tap grows it and a second tap opens the team page.
# Usage: serve docs/ on :8766; TBA_KEY=... python3 test/e2e_colors.py
import json, os, shutil
from playwright.sync_api import sync_playwright

URL = 'http://localhost:8766/'
W = '/tmp/colortest'
shutil.rmtree(W, ignore_errors=True); os.makedirs(W)
errors, report = [], {}
size = lambda pg, sel: pg.eval_on_selector(sel, 'e => getComputedStyle(e).fontSize + " " + getComputedStyle(e).fontWeight')

with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(f'{W}/profile', executable_path='/usr/bin/google-chrome', viewport={'width': 1366, 'height': 900})
    pg = ctx.pages[0]
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('console', lambda m: m.type == 'error' and 'favicon' not in m.text and errors.append('console: ' + m.text))
    pg.goto(URL + '#setup'); pg.wait_for_selector('#st-seq', state='attached'); pg.wait_for_timeout(500)
    pg.click('#hopper'); pg.wait_for_timeout(2500)
    pg.fill('#tba-event', '2026hop'); pg.fill('#tba-key', os.environ['TBA_KEY']); pg.click('#tba-fetch')
    pg.wait_for_function("document.getElementById('tba-status').textContent.startsWith('Last refreshed')", timeout=60000)
    pg.wait_for_timeout(2500)
    report['colors_stored'] = pg.evaluate("""() => new Promise(r => { const q = indexedDB.open('scout-sync'); q.onsuccess = () => { const g = q.result.transaction('meta').objectStore('meta').get('team-colors'); g.onsuccess = () => r(Object.keys(g.result || {}).length); }; })""")
    pg.click('#tab-data'); pg.click('#sub-btn-charts'); pg.wait_for_timeout(400); pg.click('[data-chart="scatter"]'); pg.wait_for_timeout(800)
    fills = pg.eval_on_selector_all('#chart-plot .pt .ring', 'els => els.map(e => e.getAttribute("fill"))')
    report['scatter_points'] = len(fills); report['distinct_fills'] = len(set(fills))
    report['label_count'] = len(pg.query_selector_all('#chart-plot .pt-label'))
    pt = '#chart-plot .pt[data-id="1706"]'
    report['label_before'] = size(pg, pt + ' .pt-label')
    pg.hover(pt + ' circle.ring', force=True); pg.wait_for_timeout(250)
    report['label_hover'] = size(pg, pt + ' .pt-label')
    pg.screenshot(path=f'{W}/01_scatter_hover.png')
    pg.click('#sub-btn-teams'); pg.wait_for_timeout(600); pg.screenshot(path=f'{W}/02_rank.png')
    pg.click('#sub-btn-compare'); pg.wait_for_timeout(300)
    for t in ['6329', '238', '3467']:
        pg.fill('#cmp-form input', t); pg.press('#cmp-form input', 'Enter'); pg.wait_for_timeout(300)
    report['compare_tile_colors'] = pg.eval_on_selector_all('.tile', 'els => els.map(e => e.style.borderTopColor)')
    pg.screenshot(path=f'{W}/03_compare.png')
    pg.click('#sub-btn-charts'); pg.click('[data-chart="spread"]'); pg.wait_for_timeout(600); pg.screenshot(path=f'{W}/04_spread.png')
    # turning team colours off
    pg.click('#tab-setup'); pg.uncheck('#use-team-colors'); pg.click('#tab-data'); pg.click('#sub-btn-charts'); pg.click('[data-chart="scatter"]'); pg.wait_for_timeout(600)
    report['fills_when_off'] = list(set(pg.eval_on_selector_all('#chart-plot .pt .ring', 'els => els.map(e => e.getAttribute("fill"))')))
    pg.click('#tab-setup'); pg.check('#use-team-colors')
    ctx.close()

    # touch: phone-sized, touch input
    ctx = p.chromium.launch_persistent_context(f'{W}/profile', executable_path='/usr/bin/google-chrome', viewport={'width': 412, 'height': 900}, has_touch=True, is_mobile=True)
    pg = ctx.pages[0]
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(URL + '#data'); pg.wait_for_timeout(1200)
    pg.click('#sub-btn-charts'); pg.wait_for_timeout(300); pg.tap('[data-chart="scatter"]'); pg.wait_for_timeout(800)
    pt = '#chart-plot .pt[data-id="1706"]'
    pg.eval_on_selector(pt, 'e => e.scrollIntoView({block: "center"})'); pg.wait_for_timeout(200)
    pg.tap(pt + ' circle.ring', force=True); pg.wait_for_timeout(300)
    report['touch_first_tap'] = {'label': size(pg, pt + ' .pt-label'), 'still_on_charts': pg.is_visible('#sub-charts')}
    pg.screenshot(path=f'{W}/05_phone_tap.png')
    pg.tap(pt + ' circle.ring', force=True); pg.wait_for_timeout(600)
    report['touch_second_tap_team_page'] = pg.is_visible('#sub-team') and pg.inner_text('.team-num')
    ctx.close()

report['errors'] = errors
print(json.dumps(report, indent=1))
