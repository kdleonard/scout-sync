# Scout Sync

Offline-first FRC scouting data hub. It collects QRScout entries, stores the data locally, and moves a whole event's data between devices with an animated QR code. No Wi-Fi or hotspot is required, but a CloudFlare database can manage syncing between devices that _are_ connected.

**Try it:** https://kdleonard.github.io/scout-sync/ (no cloud). After the first load it works with no signal. On iPads, use Share → Add to Home Screen.

## Guide

Plain-language docs for teams, no coding needed:

- **[How it works](guide/how-it-works.md)**: records and corrections, animated QR transfers, the cloud.
- **[Setting up your team's copy](guide/setup.md)**: about 20 minutes, once a season.
- **[Cloudflare setup guide](guide/cloudflare.md)**: your team's free cloud, step by step.
- **[Using it at an event](guide/event-day.md)**: before, during and after a competition.
- **[Troubleshooting](guide/troubleshooting.md)**

Fastest way to get your own copy with a cloud (details in the [Cloudflare guide](guide/cloudflare.md)):

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/kdleonard/scout-sync)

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
- **Cloud (Cloudflare):** the site can run as a Cloudflare Worker with a D1 database (free plan: 500 MB, far more than a season). Then the cloud is built in: open the Cloudflare address, type the team password in Setup → Cloud, and every device with internet pushes its new records and pulls everyone else's (on start, on reconnect, every 2 minutes and shortly after new entries). Picklists and the form config sync too, and QR transfers hand the cloud settings to devices that don't have them. Setup → Cloud lists each event in the cloud with **Archive** (a backup file that Setup → Import loads into any copy of the site), **CSV** (current entries in Data Entry column order) and **Clear…** (removes that event from the cloud only), so one database can be reused event after event. A Google Sheet can pull the live CSV with `IMPORTDATA` (the formula is shown in Setup). Copies of the site without a Worker (like GitHub Pages) can still sync to it by entering its address under Cloud address.
- **Send / Receive:** move records between any two devices with one animated QR code (a full event takes about 7 seconds). **Since #** sends only what's new. **Save as a GIF or video** turns the same transfer into a file to text, email or AirDrop; the other device opens it in Receive → **Open a GIF or video** (or plays it on any screen for a camera). A transfer also carries the sender's schedule, TBA data and picklist (adopted when newer), plus its form and event name (offered, not forced).
- **Setup:** device name, current event, the form config (editor with checks, load from URL or file, download, reset), the match schedule, TBA event and API keys, import and backup, and test events. With TBA keys set, the device refreshes OPRs, component OPRs, rankings, results and the schedule (plus Statbotics EPA) whenever it's online, every few minutes.

Optional `scoutSync.phases` in the config names the game's phases for timelines, for example `{"name": "Shift 1", "field": "teleopActions", "from": 10, "to": 35}`. QRScout ignores this key.

## How the code is organised

| File | |
|---|---|
| `src/records.js` | Record format. Records are only ever added; a correction lists the ids it replaces (`rep`). `resolve()` groups records into entries and finds the current version, disagreements and deletions. The result doesn't depend on arrival order. |
| `src/db.js` | On-device storage (IndexedDB). Each new record gets this device's next arrival number (`seq`). |
| `src/packets.js` | Transfer contents: a slice of one device's log, compressed. |
| `src/qrfile.js` | Writes the transfer as a looping GIF or a recorded video, and reads GIFs frame by frame. |
| `src/fountain.js`, `src/base45.js` | Fountain-coded animated QR. Frames can be caught in any order; any ~K of them rebuild the data. |
| `src/qrscout.js` | Reads QRScout configs and scans. Column order matches QRScout's output and the Data Entry sheet. |
| `src/scout.js` | The scout form. |
| `src/analysis.js` | Team statistics, driven by the config. |
| `src/views.js`, `src/charts.js` | The Data sub-pages and the chart helpers they share. |
| `src/tba.js` | TBA and Statbotics fetching, and merging what transfers bring. |
| `src/config-editor.js` | The config editor and its checks. |
| `src/cloud.js` | Cloud sync, app side. |
| `worker/index.js`, `migrations/`, `wrangler.jsonc` | Cloud side: a Cloudflare Worker serving `docs/` and `/api/*` (sync, events, clear, password, CSV and archive export) on D1. |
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
python3 test/e2e_qrfile.py   # save GIF and video, read each (and a re-compressed video) on fresh devices
python3 test/e2e_views.py tba-fixtures/  # Data pages, TBA sync, picklist, config editor
TBA_KEY=... python3 test/e2e_custom.py  # live TBA sync and the Customize dialog (key is read from the environment)
TBA_KEY=... python3 test/e2e_colors.py  # team colours, scatter labels, touch taps
npx wrangler dev --port 8787 &         # local Worker + local D1 (tables are created on the first request)
curl -X POST -d '{"action":"claim","newKey":"test-pass-123"}' http://127.0.0.1:8787/api/sync   # set the first password
python3 test/e2e_cloud.py              # two devices syncing only through the cloud, plus CSV, archive, clear, password change
CLOUD_SITE=https://… CLOUD_KEY=… python3 test/e2e_cloud.py   # the same against a live site (it clears what it adds)
```

### Deploying the cloud

See the [Cloudflare setup guide](guide/cloudflare.md). In short: Workers Builds on this repo (Worker name = `name` in `wrangler.jsonc`, empty build command since `docs/` is committed prebuilt, deploy command `npx wrangler deploy`). `wrangler.jsonc` has no database id, so the first deploy provisions the D1 database automatically. The Worker creates its tables on the first request (`migrations/0001_init.sql` documents the same schema), and the first visitor sets the team password from Setup → Cloud (`claim`, which only works while no password exists).
