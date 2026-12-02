# End-to-end test of the Hopper data, Analysis tab, schedule checks and scout form.
# Usage: serve docs/ on :8766, then python3 test/e2e_scout.py /path/to/schedule.csv
import json, os, shutil, subprocess, sys, time
from playwright.sync_api import sync_playwright

URL = 'http://localhost:8766/'
W = '/tmp/scouttest'
shutil.rmtree(W, ignore_errors=True); os.makedirs(W)
SCHED = open(sys.argv[1]).read()
errors, report = [], {}

def decode_qr(png):
    out = subprocess.run(['node', 'test/decode_qr.mjs', png], capture_output=True, text=True)
    return out.stdout.rstrip('\n') if out.returncode == 0 else 'DECODE FAILED: ' + out.stderr[-300:]

def launch(p, name, vp):
    ctx = p.chromium.launch_persistent_context(f'{W}/profile-{name}', executable_path='/usr/bin/google-chrome', viewport=vp, permissions=['clipboard-read', 'clipboard-write'])
    pg = ctx.pages[0] if ctx.pages else ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(f'{name}: {e}'))
    pg.on('console', lambda m: m.type == 'error' and 'favicon' not in m.text and errors.append(f'{name} console: {m.text}'))
    pg.on('dialog', lambda d: d.accept())
    pg.goto(URL + '#setup'); pg.wait_for_selector('#st-seq'); pg.wait_for_timeout(500)
    return ctx, pg

with sync_playwright() as p:
    # ---------- hub with real data ----------
    ctx, hub = launch(p, 'hub', {'width': 1366, 'height': 900})
    hub.fill('#dev-name', 'Hub laptop'); hub.press('#dev-name', 'Tab')
    hub.click('#hopper'); hub.wait_for_timeout(2500)
    report['hopper_toast'] = hub.inner_text('#toast')
    hub.click('#hopper'); hub.wait_for_timeout(800)
    report['hopper_again'] = hub.inner_text('#toast')
    hub.click('#sched-paste >> xpath=ancestor::details/summary'); hub.fill('#sched-paste', SCHED); hub.click('#sched-apply'); hub.wait_for_timeout(800)
    report['schedule'] = hub.inner_text('#sched-desc')
    hub.click('#tab-data'); hub.wait_for_timeout(500)
    report['data_entries'] = hub.inner_text('#st-entries')
    report['offsched_note'] = hub.inner_text('#table-note')
    hub.fill('#search', '1787'); hub.wait_for_timeout(300)
    report['offsched_1787_title'] = hub.eval_on_selector('tr.offsched td:nth-child(2)', 'e => e.title') if hub.query_selector('tr.offsched') else None
    hub.fill('#search', '')
    # analysis
    hub.click('#tab-analysis'); hub.wait_for_timeout(1200)
    report['an_summary'] = hub.inner_text('#an-summary')
    report['rank_top3'] = [r.inner_text().replace('\n', ' ') for r in hub.query_selector_all('.rank-row')[:3]]
    hub.screenshot(path=f'{W}/a1_analysis_top.png')
    for t in ['3015', '1787', '6517']:
        hub.fill('#an-team', t); hub.press('#an-team', 'Enter'); hub.wait_for_timeout(300)
    hub.wait_for_timeout(600)
    report['tiles'] = [t.inner_text().replace('\n', ' | ') for t in hub.query_selector_all('.tile')]
    hub.eval_on_selector('#an-compare-card', 'e => e.scrollIntoView()'); hub.wait_for_timeout(300)
    hub.screenshot(path=f'{W}/a2_compare.png')
    hub.eval_on_selector('#an-compare h3:nth-of-type(2)', 'e => e.scrollIntoView()'); hub.wait_for_timeout(300)
    hub.screenshot(path=f'{W}/a3_field.png')
    tl = hub.query_selector('.timeline')
    if tl: tl.scroll_into_view_if_needed(); hub.wait_for_timeout(300); hub.screenshot(path=f'{W}/a4_timeline.png')
    # hover a rank bar -> tooltip
    hub.eval_on_selector('#an-rank', 'e => e.scrollIntoView()'); hub.hover('.rank-row >> nth=0'); hub.wait_for_timeout(200)
    report['tooltip'] = hub.inner_text('.viz-tip') if hub.is_visible('.viz-tip') else None
    hub.screenshot(path=f'{W}/a5_tooltip.png')
    # sort table by teleop fuel
    hub.click('#an-table button[data-sort="teleFuelScored"]'); hub.wait_for_timeout(300)
    report['table_first'] = hub.inner_text('#an-table tbody tr:first-child td:first-child')
    hub.screenshot(path=f'{W}/a6_table.png', full_page=True)
    # hub sends its setup (config + schedule) - capture one frame is enough to test packing; full transfer tested elsewhere
    ctx.close()

    # ---------- scout on an iPad-sized screen ----------
    ctx, sc = launch(p, 'ipad', {'width': 820, 'height': 1180})
    sc.fill('#dev-name', 'iPad 3'); sc.press('#dev-name', 'Tab')
    sc.fill('#event-name', 'Test Event'); sc.press('#event-name', 'Tab')
    sc.click('#sched-paste >> xpath=ancestor::details/summary'); sc.fill('#sched-paste', SCHED); sc.click('#sched-apply'); sc.wait_for_timeout(500)
    sc.click('#tab-scout'); sc.wait_for_timeout(600)
    sc.screenshot(path=f'{W}/s1_form_empty.png')
    for vp, name in [({'width': 1366, 'height': 768}, 'laptop_1366'), ({'width': 1920, 'height': 1080}, 'laptop_1080p')]:
        sc.set_viewport_size(vp); sc.wait_for_timeout(300)
        report[f'fits_{name}'] = sc.evaluate("() => { const f = document.getElementById('sc-form').getBoundingClientRect(); return {formBottom: Math.round(f.bottom + scrollY), viewport: innerHeight}; }")
        sc.screenshot(path=f'{W}/s0_{name}.png')
    sc.set_viewport_size({'width': 820, 'height': 1180}); sc.wait_for_timeout(300)
    report['scout_status_empty'] = sc.inner_text('#sc-status')
    sc.fill('#sc-scouter', 'KL')
    sc.select_option('[data-in="driverStation"]', 'R2'); sc.wait_for_timeout(200)
    report['team_autofill_m1_R2'] = sc.input_value('[data-in="robot"]')
    sc.select_option('[data-in="startPos"]', 'H')
    for a in ['scoring', 'scoring', 'depot_collect']:
        sc.click(f'[data-act="autoActions"][data-a="{a}"]'); sc.wait_for_timeout(250)
    sc.click('[data-step="autoFuelScored"][data-d="5"]'); sc.click('[data-step="autoFuelScored"][data-d="5"]')
    for a in ['scoring', 'scoring', 'scoring', 'defense']:
        sc.click(f'[data-act="teleopActions"][data-a="{a}"]'); sc.wait_for_timeout(150)
    sc.select_option('[data-in="climbed"]', 'L2')
    sc.click('[data-toggle="robotDefended"]')
    sc.click('[data-multi="tags"][data-v="Fast Intake"]'); sc.click('[data-multi="tags"][data-v="Good at passing"]')
    sc.fill('[data-in="co"]', 'tab\there, newline test')
    sc.screenshot(path=f'{W}/s2_form_filled.png', full_page=True)
    report['scout_status_ready'] = sc.inner_text('#sc-status')
    sc.click('#sc-commit'); sc.wait_for_selector('#sc-qr-dialog[open]'); sc.wait_for_timeout(300)
    sc.screenshot(path=f'{W}/s3_qr.png')
    sc.eval_on_selector('#sc-qr', "c => c.toDataURL()")
    import base64
    def save_qr(path):
        url = sc.eval_on_selector('#sc-qr', 'c => c.toDataURL("image/png")')
        open(path, 'wb').write(base64.b64decode(url.split(',')[1]))
    save_qr(f'{W}/qr1.png')
    q1 = decode_qr(f'{W}/qr1.png')
    report['qr1_fields'] = len(q1.split('\t')); report['qr1_head'] = q1.split('\t')[:8]
    report['qr1_tail'] = q1.split('\t')[-5:]
    # change after committing -> re-commit carries ~rep
    sc.click('#sc-edit'); sc.wait_for_timeout(200)
    sc.click('[data-step="teleFuelScored"][data-d="5"]')
    sc.click('#sc-commit'); sc.wait_for_selector('#sc-qr-dialog[open]'); sc.wait_for_timeout(300)
    save_qr(f'{W}/qr2.png')
    q2 = decode_qr(f'{W}/qr2.png')
    report['qr2_tail'] = q2.split('\t')[-2:]
    # next match: scouter + station preserved, match incremented, team from schedule
    sc.click('#sc-next'); sc.wait_for_timeout(400)
    report['next'] = {'scouter': sc.input_value('#sc-scouter'), 'match': sc.input_value('[data-in="matchNumber"]'), 'team': sc.input_value('[data-in="robot"]'),
                      'station': sc.input_value('[data-in="driverStation"]'), 'auto_fuel_reset': sc.inner_text('[data-code="autoFuelScored"] input') if False else sc.input_value('[data-in="autoFuelScored"]')}
    report['mine'] = sc.inner_text('#sc-mine')
    # reload: draft and data survive
    sc.fill('#sc-scouter', 'KL2'); sc.wait_for_timeout(500)
    sc.reload(); sc.wait_for_timeout(900)
    report['after_reload_tab_scouter'] = sc.input_value('#sc-scouter')
    sc.set_viewport_size({'width': 390, 'height': 844}); sc.wait_for_timeout(300)
    sc.screenshot(path=f'{W}/s4_phone.png')
    ctx.close()

    # ---------- a fresh hub scans both codes with the barcode scanner ----------
    ctx, hub2 = launch(p, 'hub2', {'width': 1280, 'height': 900})
    hub2.click('#tab-data'); hub2.click('#st-entries')
    for code in (q1, q2):
        parts = code.split('\t')
        for part in parts[:-1]:
            hub2.keyboard.type(part, delay=0); hub2.keyboard.press('Tab')
        hub2.keyboard.type(parts[-1], delay=0); hub2.keyboard.press('Enter'); hub2.wait_for_timeout(500)
    report['hub2_status'] = hub2.inner_text('#scan-status')
    report['hub2_entries'] = hub2.inner_text('#st-entries'); report['hub2_log'] = hub2.inner_text('#st-seq')
    hub2.click('#table tbody tr'); hub2.wait_for_selector('#editor[open]')
    report['hub2_tele_fuel'] = hub2.input_value('#f-teleFuelScored'); report['hub2_comment'] = hub2.input_value('#f-co')
    report['hub2_history'] = hub2.inner_text('.hist')
    ctx.close()

report['errors'] = errors
print(json.dumps(report, indent=1))
