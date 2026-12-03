# Saving the transfer as a GIF and a video, then reading each file on fresh devices:
# the GIF, the video as recorded, and the video squeezed the way a messaging app might.
# Usage: python3 -m http.server 8766 -d docs &   then   python3 test/e2e_qrfile.py
import json, os, shutil, subprocess
from PIL import Image
from playwright.sync_api import sync_playwright

SITE = os.environ.get('SITE', 'http://localhost:8766/')
W = '/tmp/qrfiletest'
shutil.rmtree(W, ignore_errors=True); os.makedirs(W)
errors, report = [], {}

def launch(p, name):
    ctx = p.chromium.launch_persistent_context(f'{W}/profile-{name}', executable_path='/usr/bin/google-chrome', viewport={'width': 1280, 'height': 900}, accept_downloads=True)
    pg = ctx.pages[0]
    pg.on('pageerror', lambda e: errors.append(f'{name}: {e}'))
    pg.on('console', lambda m: m.type == 'error' and 'favicon' not in m.text and errors.append(f'{name} console: {m.text}'))
    pg.on('dialog', lambda d: d.accept())
    pg.goto(SITE + '#setup'); pg.wait_for_selector('#st-seq', state='attached'); pg.wait_for_timeout(800)
    return ctx, pg

def save(pg, kind):
    pg.click('#tab-send'); pg.evaluate("document.getElementById('save-anim').open = true")
    pg.click(f'#save-{kind}')
    pg.wait_for_selector('#save-out:not([hidden]) a', timeout=180000)
    with pg.expect_download() as d: pg.click('#save-out a')
    path = f'{W}/{d.value.suggested_filename}'; d.value.save_as(path)
    return path, pg.inner_text('#save-status')

def receive(p, name, path):
    ctx, pg = launch(p, name)
    pg.click('#tab-receive')
    pg.set_input_files('#rx-file', path)
    pg.wait_for_function("['Done','Not enough'].includes(document.getElementById('rx-pct').textContent)", timeout=180000)
    out = {'result': pg.inner_text('#rx-pct'), 'status': pg.inner_text('#rx-status').split('\n')[0]}
    pg.click('#tab-data'); pg.click('#sub-btn-entries'); pg.select_option('#event-filter', '__all__'); pg.wait_for_timeout(300)
    out['entries'] = pg.inner_text('#st-entries')
    ctx.close()
    return out

with sync_playwright() as p:
    ctx, hub = launch(p, 'hub')
    hub.click('#hopper'); hub.wait_for_timeout(2500)
    hub.click('#tab-send'); hub.select_option('#frame-size', '1200'); hub.fill('#fps', '10'); hub.dispatch_event('#fps', 'input')
    gif, report['gif_status'] = save(hub, 'gif')
    im = Image.open(gif); report['gif_check'] = {'size': im.size, 'frames': im.n_frames, 'loop': im.info.get('loop'), 'delay_ms': im.info.get('duration')}
    vid, report['video_status'] = save(hub, 'video')
    hub.screenshot(path=f'{W}/send.png', full_page=True)
    ctx.close()

    probe = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_name,width,height', '-of', 'json', vid], capture_output=True, text=True)
    report['video_probe'] = json.loads(probe.stdout or '{}').get('streams')
    small = f'{W}/squeezed.mp4'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', vid, '-vf', 'scale=480:-2', '-c:v', 'libx264', '-crf', '28', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', small], check=True)
    report['squeezed_kb'] = os.path.getsize(small) // 1024

    report['rx_gif'] = receive(p, 'rx-gif', gif)
    report['rx_video'] = receive(p, 'rx-video', vid)
    report['rx_squeezed'] = receive(p, 'rx-squeezed', small)

report['errors'] = errors
print(json.dumps(report, indent=1))
