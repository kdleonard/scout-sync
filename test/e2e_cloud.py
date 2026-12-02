# Two devices syncing only through the "cloud" (apps-script/Code.gs running in
# test/fake-apps-script.mjs). Usage: serve docs/ on :8766, run
# `node test/fake-apps-script.mjs 8788 robots`, then python3 test/e2e_cloud.py
import json, os, shutil, urllib.request, urllib.parse
from playwright.sync_api import sync_playwright

URL, CLOUD = 'http://localhost:8766/', 'http://localhost:8788/exec'
W = '/tmp/cloudtest'
shutil.rmtree(W, ignore_errors=True); os.makedirs(W)
errors, report = [], {}
def sheet(name):
    return json.loads(urllib.request.urlopen(f'http://localhost:8788/debug/sheet/{urllib.parse.quote(name)}').read())

def launch(p, name):
    ctx = p.chromium.launch_persistent_context(f'{W}/profile-{name}', executable_path='/usr/bin/google-chrome', viewport={'width': 1280, 'height': 900})
    pg = ctx.pages[0]
    pg.on('pageerror', lambda e: errors.append(f'{name}: {e}'))
    pg.on('console', lambda m: m.type == 'error' and 'favicon' not in m.text and errors.append(f'{name} console: {m.text}'))
    pg.on('dialog', lambda d: d.accept())
    pg.goto(URL + '#setup'); pg.wait_for_selector('#st-seq', state='attached'); pg.wait_for_timeout(600)
    return ctx, pg

def sync(pg, url=CLOUD, key='robots'):
    pg.click('#tab-setup'); pg.fill('#cloud-url', url); pg.fill('#cloud-key', key)
    pg.evaluate("document.getElementById('cloud-status').textContent = ''")
    pg.click('#cloud-sync')
    pg.wait_for_function("/^(Synced|Couldn)/.test(document.getElementById('cloud-status').textContent)", timeout=60000)
    return pg.inner_text('#cloud-status')

with sync_playwright() as p:
    ctx, hub = launch(p, 'hub')
    hub.fill('#dev-name', 'Hub laptop'); hub.press('#dev-name', 'Tab')
    report['wrong_password'] = sync(hub, key='nope')
    hub.click('#hopper'); hub.wait_for_timeout(2500)
    report['hub_first_sync'] = sync(hub)
    de = sheet('Data Entry'); recs = sheet('_scout_sync_records')
    report['sheet_records'] = len(recs) - 1; report['data_entry_rows'] = len(de) - 1
    report['data_entry_header'] = de[0][:5]; report['data_entry_row1'] = de[1][:8]
    report['dot_title'] = hub.get_attribute('#cloud-dot', 'title')
    # picklist on the hub
    hub.click('#tab-data'); hub.click('#sub-btn-picklist'); hub.wait_for_timeout(600)
    first = hub.get_attribute('.pool-chips .pchip', 'data-chip'); hub.click(f'.pool-chips [data-chip="{first}"]'); hub.click('[data-pickmove="t1"]'); hub.wait_for_timeout(300)
    report['hub_second_sync'] = sync(hub)
    ctx.close()

    ctx, ipad = launch(p, 'ipad')
    ipad.fill('#dev-name', 'iPad 2'); ipad.press('#dev-name', 'Tab')
    report['ipad_first_sync'] = sync(ipad)
    ipad.click('#tab-data'); ipad.click('#sub-btn-entries'); ipad.select_option('#event-filter', '__all__'); ipad.wait_for_timeout(400)
    report['ipad_entries'] = ipad.inner_text('#st-entries')
    ipad.select_option('#event-filter', '2026 Hopper (real, no comments)'); ipad.click('#sub-btn-picklist'); ipad.wait_for_timeout(500)
    report['ipad_picklist_t1'] = [c.get_attribute('data-chip') for c in ipad.query_selector_all('.tier.t1 .pchip')]
    # correct an entry on the iPad
    ipad.click('#sub-btn-entries'); ipad.select_option('#event-filter', '__all__'); ipad.fill('#search', '6329'); ipad.wait_for_timeout(300)
    row = ipad.query_selector('#table tbody tr'); match = row.query_selector('td').inner_text()
    row.click(); ipad.wait_for_selector('#editor[open]')
    ipad.fill('#f-teleFuelScored', '999'); ipad.click('#ed-save'); ipad.wait_for_timeout(500)
    report['ipad_after_edit_sync'] = sync(ipad)
    ctx.close()

    ctx, hub = launch(p, 'hub')
    report['hub_third_sync'] = sync(hub)
    hub.click('#tab-data'); hub.click('#sub-btn-entries'); hub.select_option('#event-filter', '__all__'); hub.fill('#search', '6329'); hub.wait_for_timeout(400)
    vals = [r.inner_text() for r in hub.query_selector_all('#table tbody tr')]
    report['hub_sees_999'] = any('999' in v for v in vals)
    ctx.close()

de = sheet('Data Entry')
tele = de[0].index('Fuel Scored in Teleop?')
report['sheet_has_999'] = any(r[tele] == 999 for r in de[1:])
report['sheet_rows_after'] = len(de) - 1
report['sheet_records_after'] = len(sheet('_scout_sync_records')) - 1
report['errors'] = errors
print(json.dumps(report, indent=1))
