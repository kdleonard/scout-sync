# Cloud sync through the real Worker (worker/index.js) running under `wrangler dev`
# with a local D1 database. Devices open the app from the Worker, so only the team
# password is typed. Also: CSV export, archive + restore into a copy of the site with
# no cloud, clearing an event, changing the password.
# Usage: npx wrangler d1 migrations apply DB --local
#        npx wrangler d1 execute DB --local --command "INSERT OR REPLACE INTO settings (k, v) VALUES ('team_key', 'test-pass-123')"
#        npx wrangler dev --port 8787 --ip 127.0.0.1 &     (and docs/ served on :8766)
#        python3 test/e2e_cloud.py
import json, os, shutil, urllib.request, urllib.parse, urllib.error
from playwright.sync_api import sync_playwright

import os
CLOUD_SITE = os.environ.get('CLOUD_SITE', 'http://127.0.0.1:8787/')
PLAIN_SITE = os.environ.get('PLAIN_SITE', 'http://localhost:8766/')
KEY = os.environ.get('CLOUD_KEY', 'test-pass-123')
HOPPER = '2026 Hopper (real, no comments)'
W = '/tmp/cloudtest'
shutil.rmtree(W, ignore_errors=True); os.makedirs(W)
errors, report = [], {}

def api(path, body=None):
    req = urllib.request.Request(CLOUD_SITE.rstrip('/') + path, data=json.dumps(body).encode() if body else None, method='POST' if body else 'GET', headers={'User-Agent': 'Mozilla/5.0 scout-sync-test'})
    try:
        with urllib.request.urlopen(req) as r: return r.status, r.read().decode()
    except urllib.error.HTTPError as e: return e.code, e.read().decode()

def launch(p, name, site=CLOUD_SITE, prompt_answer=None):
    ctx = p.chromium.launch_persistent_context(f'{W}/profile-{name}', executable_path='/usr/bin/google-chrome', viewport={'width': 1280, 'height': 900}, accept_downloads=True)
    pg = ctx.pages[0]
    pg.on('pageerror', lambda e: errors.append(f'{name}: {e}'))
    pg.on('console', lambda m: m.type == 'error' and 'favicon' not in m.text and '403' not in m.text and errors.append(f'{name} console: {m.text}'))
    pg.on('dialog', lambda d: d.accept(prompt_answer[0]) if d.type == 'prompt' and prompt_answer else d.accept())
    pg.goto(site + '#setup'); pg.wait_for_selector('#st-seq', state='attached'); pg.wait_for_timeout(1200)
    return ctx, pg

def sync(pg, key=KEY):
    pg.click('#tab-setup'); pg.fill('#cloud-key', key)
    pg.evaluate("document.getElementById('cloud-status').textContent = ''")
    pg.click('#cloud-sync')
    pg.wait_for_function("/^(Synced|Couldn)/.test(document.getElementById('cloud-status').textContent)", timeout=60000)
    return pg.inner_text('#cloud-status')

with sync_playwright() as p:
    ctx, hub = launch(p, 'hub')
    report['address_prefilled'] = hub.input_value('#cloud-url')
    report['wrong_password'] = sync(hub, key='nope-nope')
    hub.click('#hopper'); hub.wait_for_timeout(2500)
    report['hub_first_sync'] = sync(hub)
    hub.wait_for_timeout(1000)
    report['cloud_events'] = hub.inner_text('#cloud-events').split('\n')[:3]
    report['formula'] = hub.input_value('#cloud-formula')
    ctx.close()

    ctx, ipad = launch(p, 'ipad')
    report['ipad_first_sync'] = sync(ipad)
    ipad.click('#tab-data'); ipad.click('#sub-btn-entries'); ipad.select_option('#event-filter', '__all__'); ipad.fill('#search', '6329'); ipad.wait_for_timeout(400)
    report['ipad_entries'] = ipad.inner_text('#st-entries')
    ipad.click('#table tbody tr'); ipad.wait_for_selector('#editor[open]')
    ipad.fill('#f-teleFuelScored', '999'); ipad.click('#ed-save'); ipad.wait_for_timeout(500)
    report['ipad_after_edit_sync'] = sync(ipad)
    ctx.close()

    code, csv = api(f'/api/export.csv?key={KEY}&event={urllib.parse.quote(HOPPER)}')
    lines = csv.strip().split('\r\n')
    report['csv'] = {'status': code, 'rows': len(lines) - 1, 'header': lines[0][:60], 'has_999': any(',999,' in l for l in lines)}

    ctx, hub = launch(p, 'hub', prompt_answer=[HOPPER])
    report['hub_second_sync'] = sync(hub)
    hub.wait_for_timeout(800)
    with hub.expect_download() as d:
        hub.click(f'#cloud-events [data-archive="{HOPPER}"]')
    arch_path = f'{W}/archive.json'; d.value.save_as(arch_path)
    arch = json.load(open(arch_path))
    report['archive'] = {'records': len(arch['records']), 'has_config': bool(arch.get('config')), 'event': arch.get('event')}
    hub.screenshot(path=f'{W}/01_setup_cloud.png', full_page=True)
    hub.click(f'#cloud-events [data-clear="{HOPPER}"]'); hub.wait_for_timeout(1500)
    report['after_clear_events'] = hub.inner_text('#cloud-events')[:80]
    hub.click('#tab-data'); hub.click('#sub-btn-entries'); hub.select_option('#event-filter', '__all__'); hub.wait_for_timeout(300)
    report['hub_still_has_entries'] = hub.inner_text('#st-entries')
    ctx.close()

    ctx, plain = launch(p, 'plain', site=PLAIN_SITE)
    report['plain_site_cloud_address'] = plain.input_value('#cloud-url')
    plain.set_input_files('#import-file', arch_path); plain.wait_for_timeout(2500)
    report['restore_toast'] = plain.inner_text('#toast')
    plain.click('#tab-data'); plain.click('#sub-btn-entries'); plain.select_option('#event-filter', '__all__'); plain.fill('#search', '6329'); plain.wait_for_timeout(400)
    report['restored_has_999'] = any('999' in r.inner_text() for r in plain.query_selector_all('#table tbody tr'))
    ctx.close()

report['setkey'] = api('/api/sync', {'action': 'setkey', 'key': KEY, 'newKey': 'new-pass-456'})
report['old_key_after_change'] = api('/api/sync', {'action': 'events', 'key': KEY})[0]
report['new_key_after_change'] = api('/api/sync', {'action': 'events', 'key': 'new-pass-456'})[0]
api('/api/sync', {'action': 'setkey', 'key': 'new-pass-456', 'newKey': KEY})
report['errors'] = errors
print(json.dumps(report, indent=1))
