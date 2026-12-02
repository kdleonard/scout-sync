# Scout Sync

Offline-first FRC scouting data hub. It collects QRScout entries, keeps every correction, and moves a whole event's data between devices with an animated QR code. No Wi-Fi or hotspot is needed, so it stays clear of the event wireless rules (E301).

**Open it:** https://kdleonard.github.io/scout-sync/. After the first load it works with no signal. On iPads, use Share → Add to Home Screen.

## What it does

- **Scout:** the scouting form, built from a QRScout `config.json`, laid out like QRScout (one column per section; the whole 2026 form fits a 1366×768 laptop, and the sections stack on phones). It works fully offline. **Commit** shows a QRScout-compatible code, so a barcode scanner or an old Google Sheet reads it unchanged. If an entry is changed after committing, the new code ends with `~rep:<id>` so the hub files it as a correction. With a schedule loaded it fills in the team from the match and station. **Edit config** and **Copy column names** sit at the bottom, as in QRScout.
- **Data:** one section with sub-pages:
  - **Entries:** every scanned or synced entry. Sortable by any column (match number by default). Click a row to correct it or see its history. Disagreements between devices are flagged ⚠, and entries that don't match the schedule are highlighted. Copy for Sheets/Excel, or download a CSV.
  - **Teams:** rank teams by any metric (scouting averages, how often, OPR/DPR/CCWM, rank, EPA, component OPRs), plus a sortable all-teams table with column groups.
  - **Team** (teamref): rank, OPR, EPA and percentiles, then every scheduled and scouted match (partners, opponents, result, scouted numbers, flags, tags). Also a per-match action timeline across the game's phases, per-match trends against the event average, outcomes, rates and tags.
  - **Match** (matchref): both alliances with each robot's numbers, alliance predictions (scouted sums, OPR, EPA) compared with the actual result, what was scouted in that match, and the official score breakdown. Includes an "Our next match" button.
  - **Compare** (teamcompare): up to three teams side by side, covering every metric against the field, outcomes, rates, component OPRs, tags and when they act.
  - **Picklist:** Tiers 1–5 and Do not pick, with drag-and-drop or tap-to-move and "picked" marks. The pool is sorted by any metric. The picklist travels with transfers.
  - **Charts:** scatter of any two metrics (with presets like the sheet's cOPR and scouted charts), consistency box plots, a strengths heatmap, distributions, event scoring trend, and a scouting check (how far apart double scouts were, by field and by scout).
- **Team colours:** charts show each team in its own colours from [frc-colors.com](https://frc-colors.com), fetched for the whole event whenever the device is online and passed along in transfers. Colours too dark for the black background fall back to the team's other colour, or are lightened. Two teams with similar colours in a comparison get different ones. You can turn this off in Setup.
- **Scatter plots:** every dot has a small team-number label. The dot nearest the pointer (or finger) grows and shows its numbers. Click it, or on a touchscreen tap it a second time, to open that team.
- **Customize** (on every Data page): tick or untick what's shown. Sections apply to the page you're on, metrics apply to every Data page, and chart types apply to Charts. On Entries it picks the table's columns. Settings are saved on the device.
- **Cloud (team Google Sheet):** paste `apps-script/Code.gs` into a Google Sheet's Apps Script, set a team password from the sheet's Scout Sync menu, and deploy it as a web app (execute as you, access: anyone). Enter the web app URL and password in Setup → Cloud. Any device with internet then pushes its new records and pulls everyone else's: on start, on reconnect, every 2 minutes and shortly after new entries. The sheet keeps every record in `_scout_sync_records`, and rebuilds the **Data Entry** tab with the current version of each entry for the chosen event (Scout Sync menu), so the sheet's formulas keep working. Picklists sync too, and QR transfers hand the cloud settings to devices that don't have them yet. **The Data Entry tab is replaced on every sync**, so import any rows that only exist in the sheet into the app first.
- **Send / Receive:** move records between any two devices with one animated QR code (a full event takes about 7 seconds). **Since #** sends only what's new. A transfer also carries the sender's schedule, TBA data and picklist (adopted when newer), plus its form and event name (offered, not forced).
- **Setup:** device name, current event, the form config (editor with checks, load from URL or file, download, reset), the match schedule, TBA event and API keys, import and backup, and test events. With TBA keys set, the device refreshes OPRs, component OPRs, rankings, results and the schedule (plus Statbotics EPA) whenever it's online, every few minutes.

Optional `scoutSync.phases` in the config names the game's phases for timelines, for example `{"name": "Shift 1", "field": "teleopActions", "from": 10, "to": 35}`. QRScout ignores this key.

## How it works

| File | |
|---|---|
| `src/records.js` | Record format. Records are only ever added; a correction lists the ids it replaces (`rep`). `resolve()` groups records into entries and finds the current version, disagreements and deletions. The result doesn't depend on arrival order. |
| `src/db.js` | On-device storage (IndexedDB). Each new record gets this device's next arrival number (`seq`). |
| `src/packets.js` | Transfer contents: a slice of one device's log, compressed. |
| `src/fountain.js`, `src/base45.js` | Fountain-coded animated QR. Frames can be caught in any order; any ~K of them rebuild the data. |
| `src/qrscout.js` | Reads QRScout configs and scans. Column order matches QRScout's output and the Data Entry sheet. |
| `src/scout.js` | The scout form. |
| `src/analysis.js` | Team statistics, driven by the config. |
| `src/views.js`, `src/charts.js` | The Data sub-pages and the chart helpers they share. |
| `src/tba.js` | TBA and Statbotics fetching, and merging what transfers bring. |
| `src/config-editor.js` | The config editor and its checks. |
| `src/cloud.js`, `apps-script/Code.gs` | Cloud sync: the app side and the Google Sheet side. |
| `src/hub.js`, `src/index.html` | The app. |
| `tools/sheet_to_event.py` | Turns a Data Entry sheet into a publishable event file (removes comments, anonymises scouters). |
| `src/transfer-test.*` | The original transfer prototype, at `/transfer-test.html`. |

A record looks like `{ id, t, dev, ev, rep: [ids it replaces], del?, v: { fieldCode: value } }`. Scanned QRScout codes get an id derived from their content, which is why re-scanning is harmless.

## Develop

```
npm install
npm test            # unit tests
npm run build       # writes docs/ (served by GitHub Pages)
python3 -m http.server 8766 -d docs &
python3 test/e2e_hub.py   # two-device sync test in headless Chrome (needs Playwright + ffmpeg)
python3 test/e2e_scout.py schedule.csv   # scout form, QR output, Hopper data, schedule checks
python3 test/e2e_views.py tba-fixtures/  # Data pages, TBA sync, picklist, config editor
TBA_KEY=... python3 test/e2e_custom.py  # live TBA sync and the Customize dialog (key is read from the environment)
TBA_KEY=... python3 test/e2e_colors.py  # team colours, scatter labels, touch taps
node test/fake-apps-script.mjs 8788 robots &   # runs apps-script/Code.gs in a stand-in for Google Sheets
python3 test/e2e_cloud.py              # two devices syncing only through that sheet
```
