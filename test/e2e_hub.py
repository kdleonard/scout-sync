# End-to-end test of the hub with two "devices" (separate browser profiles):
#  1. Hub: barcode-scanner keystrokes, duplicate scan, fake sample event, a correction
#  2. Hub -> Pixel: full transfer through a fake camera
#  3. Both correct the same entry while "offline" -> Pixel sends only its new records -> Hub shows a conflict
#  4. Resolve the conflict; export CSV and check columns
# Usage: python3 test/e2e_hub.py  (serve docs/ on :8766 first)
import base64, glob, hashlib, json, os, random, shutil, subprocess, sys, time
from playwright.sync_api import sync_playwright

URL = 'http://localhost:8766/'
W = '/tmp/hubtest'
shutil.rmtree(W, ignore_errors=True); os.makedirs(W)
CHROME = '/usr/bin/google-chrome'
errors = []

def launch(p, name, video=None):
    args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']
    if video: args.append(f'--use-file-for-fake-video-capture={video}')
    ctx = p.chromium.launch_persistent_context(f'{W}/profile-{name}', executable_path=CHROME, args=args,
                                               viewport={'width': 1280, 'height': 900}, permissions=['camera', 'clipboard-read', 'clipboard-write'], accept_downloads=True)
    pg = ctx.pages[0] if ctx.pages else ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(f'{name}: {e}'))
    pg.on('dialog', lambda d: d.accept())
    pg.goto(URL + '#data'); pg.wait_for_selector('#st-seq')
    pg.wait_for_timeout(400)
    return ctx, pg

def text(pg, sel): return pg.inner_text(sel).strip()

def capture_frames(pg, out, seconds):
    os.makedirs(out, exist_ok=True)
    pg.click('#tab-send'); pg.wait_for_timeout(300)
    pg.click('#play')
    seen, t0 = set(), time.time()
    while time.time() - t0 < seconds:
        url = pg.evaluate("document.getElementById('qr').toDataURL('image/png')")
        h = hashlib.md5(url.encode()).hexdigest()
        if h not in seen:
            seen.add(h)
            open(f'{out}/f{len(seen):04d}.png', 'wb').write(base64.b64decode(url.split(',')[1]))
        time.sleep(0.03)
    pg.click('#play')
    return len(seen)

def make_video(frames_dir, out, drop=0.25):
    tmp = frames_dir + '_kept'; shutil.rmtree(tmp, ignore_errors=True); os.makedirs(tmp)
    random.seed(7)
    kept = [f for f in sorted(glob.glob(frames_dir + '/f*.png')) if random.random() > drop]
    for i, f in enumerate(kept): shutil.copy(f, f'{tmp}/k{i:04d}.png')
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-framerate', '10', '-i', f'{tmp}/k%04d.png', '-vf',
                    'scale=640:640,pad=1280:720:(ow-iw)/2+40:(oh-ih)/2:color=0x707070,rotate=0.08:fillcolor=0x707070,gblur=sigma=0.8,noise=alls=12:allf=t,fps=30,format=yuv420p', out], check=True)
    return len(kept)

def receive(pg, timeout=120000):
    pg.click('#tab-receive'); pg.click('#cam-btn')
    pg.wait_for_function("document.getElementById('rx-pct').textContent==='Done'", timeout=timeout)
    return text(pg, '#rx-status')

def edit_first_row_of_match(pg, match, field_code, value):
    pg.click('#tab-data'); pg.fill('#search', '')
    rows = pg.query_selector_all('#table tbody tr')
    target = None
    for r in rows:
        if r.query_selector('td').inner_text().strip() == str(match): target = r; break
    target.click(); pg.wait_for_selector('#editor[open]')
    pg.fill(f'#f-{field_code}', value)
    pg.click('#ed-save'); pg.wait_for_timeout(300)

report = {}
SCAN = '\t'.join(['KL', 'B2', '7', '4021', 'DB', 'false', '3', '1.2,5.5,9.8', *(['0', ''] * 5), '15', 'Yes', 'Mid', 'Yes',
                  '6', '10,20,30,40,50,60', *(['0', ''] * 4), '45', 'L2', 'Mid', '4', 'false', 'false', 'false', 'false', '4', '1', 'Fast Driving', 'nice auto', '1.01'])

with sync_playwright() as p:
    # ---- 1. Hub
    ctx, hub = launch(p, 'hub')
    hub.click('#tab-setup'); hub.fill('#dev-name', 'Hub laptop'); hub.press('#dev-name', 'Tab')
    hub.fill('#event-name', 'Test Event'); hub.press('#event-name', 'Tab'); hub.click('#tab-data')
    hub.click('#st-entries')  # focus nothing editable, as when the hub is just sitting on the Data tab
    for part in SCAN.split('\t')[:-1]:
        hub.keyboard.type(part, delay=0); hub.keyboard.press('Tab')
    hub.keyboard.type(SCAN.split('\t')[-1], delay=0); hub.keyboard.press('Enter')
    hub.wait_for_timeout(500)
    report['scan'] = text(hub, '#scan-status')
    for part in SCAN.split('\t')[:-1]:
        hub.keyboard.type(part, delay=0); hub.keyboard.press('Tab')
    hub.keyboard.type(SCAN.split('\t')[-1], delay=0); hub.keyboard.press('Enter')
    hub.wait_for_timeout(500)
    report['rescan'] = text(hub, '#scan-status')
    hub.screenshot(path=f'{W}/1_hub_after_scan.png')
    hub.click('#tab-setup'); hub.click('#sample'); hub.wait_for_timeout(1500)
    hub.click('#tab-data')
    hub.select_option('#event-filter', '__all__'); hub.wait_for_timeout(300)
    report['hub_entries'] = text(hub, '#st-entries'); report['hub_seq'] = text(hub, '#st-seq')
    # correction on the hub: match 7 team 4021 comment
    hub.fill('#search', '4021'); hub.wait_for_timeout(200)
    hub.click('#table tbody tr'); hub.wait_for_selector('#editor[open]')
    hub.fill('#f-teleFuelScored', '50'); hub.click('#ed-save'); hub.wait_for_timeout(300)
    hub.fill('#search', '')
    report['hub_seq_after_edit'] = text(hub, '#st-seq')
    hub.screenshot(path=f'{W}/2_hub_table.png')
    n = capture_frames(hub, f'{W}/send1', 14)
    report['send1_frames_captured'] = n
    report['send1_info'] = text(hub, '#frame-no')
    hub.screenshot(path=f'{W}/3_hub_send.png')
    ctx.close()
    report['video1_frames'] = make_video(f'{W}/send1', f'{W}/v1.y4m')

    # ---- 2. Pixel receives everything
    ctx, px = launch(p, 'pixel', f'{W}/v1.y4m')
    px.click('#tab-setup'); px.fill('#dev-name', 'Pixel'); px.press('#dev-name', 'Tab')
    t0 = time.time(); report['pixel_rx'] = receive(px); report['pixel_rx_wall_s'] = round(time.time() - t0, 1)
    report['pixel_sources'] = text(px, '#rx-sources')
    px.screenshot(path=f'{W}/4_pixel_received.png')
    px.click('#tab-data'); px.select_option('#event-filter', '__all__'); px.wait_for_timeout(300)
    report['pixel_entries'] = text(px, '#st-entries')
    # Pixel corrects the same entry offline
    px.fill('#search', '4021'); px.wait_for_timeout(200)
    px.click('#table tbody tr'); px.wait_for_selector('#editor[open]')
    report['pixel_sees_hub_edit'] = px.input_value('#f-teleFuelScored')
    px.fill('#f-teleFuelScored', '55'); px.click('#ed-save'); px.wait_for_timeout(300)
    pixel_seq = int(text(px, '#st-seq').replace(',', ''))
    px.click('#tab-send'); px.check('input[name=range][value=since]'); px.fill('#since', str(pixel_seq)); px.wait_for_timeout(300)
    report['pixel_send_count'] = text(px, '#send-count')
    report['send2_frames_captured'] = capture_frames(px, f'{W}/send2', 3)
    ctx.close()
    make_video(f'{W}/send2', f'{W}/v2.y4m', drop=0.0)

    # ---- 3. Hub also corrects the same entry offline, then receives the Pixel's change
    ctx, hub = launch(p, 'hub', f'{W}/v2.y4m')
    hub.select_option('#event-filter', '__all__'); hub.fill('#search', '4021'); hub.wait_for_timeout(200)
    hub.click('#table tbody tr'); hub.wait_for_selector('#editor[open]')
    hub.fill('#f-teleFuelScored', '60'); hub.click('#ed-save'); hub.wait_for_timeout(300)
    report['hub_rx'] = receive(hub)
    hub.click('#tab-data'); hub.wait_for_timeout(300)
    report['conflict_banner'] = text(hub, '#conflicts')
    hub.screenshot(path=f'{W}/5_hub_conflict.png', full_page=False)
    hub.click('#conflicts [data-conf]'); hub.wait_for_selector('#resolver[open]')
    hub.screenshot(path=f'{W}/6_resolver.png')
    # keep the Pixel's version (55)
    cards = hub.query_selector_all('#rs-body [data-keep]')
    bodies = hub.query_selector_all('#rs-body .card')
    idx = next(i for i, c in enumerate(bodies) if '55' in c.inner_text())
    cards[idx].click(); hub.wait_for_timeout(400)
    report['conflicts_after'] = text(hub, '#conflicts')
    hub.fill('#search', '4021'); hub.wait_for_timeout(200)
    hub.click('#table tbody tr'); hub.wait_for_selector('#editor[open]')
    report['final_value'] = hub.input_value('#f-teleFuelScored')
    report['history'] = text(hub, '.hist')
    hub.screenshot(path=f'{W}/7_history.png')
    hub.click('#editor .dlg-head button')
    hub.fill('#search', '')
    with hub.expect_download() as d:
        hub.click('#dl-csv')
    csv = open(d.value.path(), encoding='utf-8-sig').read().splitlines()
    report['csv_rows'] = len(csv) - 1
    report['csv_cols'] = len(csv[0].split(','))
    report['csv_header_start'] = csv[0][:60]
    ctx.close()

report['errors'] = errors
print(json.dumps(report, indent=1))
