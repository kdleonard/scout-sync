# Step 1 of the end-to-end test: open the Send page, grab N consecutive QR frames
# as PNGs, screenshot the page, and record the sender's fingerprint.
import base64, json, os, sys
from playwright.sync_api import sync_playwright

out = sys.argv[1]; n = int(sys.argv[2]); size = sys.argv[3]
os.makedirs(out, exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    pg = b.new_page(viewport={'width': 1280, 'height': 860})
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto('http://localhost:8765/')
    pg.wait_for_function("document.getElementById('src-fp').textContent.length===8")
    pg.select_option('#frame-size', size)
    pg.wait_for_timeout(300)
    pg.screenshot(path=f'{out}/send_page.png')
    info = pg.evaluate("""() => ({fp: document.getElementById('src-fp').textContent,
        frames: document.getElementById('frames-needed').textContent,
        records: document.getElementById('src-records').textContent,
        size: document.getElementById('src-size').textContent})""")
    for i in range(n):
        url = pg.evaluate("document.getElementById('qr').toDataURL('image/png')")
        open(f'{out}/f{i:04d}.png', 'wb').write(base64.b64decode(url.split(',')[1]))
        pg.click('#play'); pg.wait_for_function(f"document.getElementById('frame-no').textContent==='frame {i+2}'", timeout=5000); pg.click('#play')
    pg.set_viewport_size({'width': 390, 'height': 844})
    pg.wait_for_timeout(200)
    pg.screenshot(path=f'{out}/send_phone.png', full_page=True)
    info['errors'] = errors
    print(json.dumps(info))
    b.close()
