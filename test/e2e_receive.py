# Step 2 of the end-to-end test: play a video of the QR frames into Chrome as a
# fake webcam, run the Receive page, and report whether the data arrived intact.
import json, sys, time
from playwright.sync_api import sync_playwright

video = sys.argv[1]; shot = sys.argv[2]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=[
        '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', f'--use-file-for-fake-video-capture={video}'])
    ctx = b.new_context(viewport={'width': 1280, 'height': 860}, permissions=['camera'])
    pg = ctx.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto('http://localhost:8765/')
    pg.click('#tab-receive')
    t0 = time.time()
    pg.click('#cam-btn')
    try:
        pg.wait_for_function("!document.getElementById('rx-done').hidden", timeout=180000)
        ok = True
    except Exception:
        ok = False
    pg.screenshot(path=shot)
    r = pg.evaluate("""() => ({status: document.getElementById('rx-status').textContent, detail: document.getElementById('rx-detail').textContent,
        summary: document.getElementById('rx-summary').textContent, fp: document.getElementById('rx-fp').textContent,
        extra: document.getElementById('rx-extra').textContent})""")
    r.update(ok=ok, wall=round(time.time() - t0, 1), errors=errors)
    print(json.dumps(r, indent=1))
    b.close()
