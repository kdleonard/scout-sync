# Scout Sync

Offline-first FRC scouting data hub. It collects QRScout entries, keeps every correction, and moves a whole event's data between devices with an animated QR code. No Wi-Fi or hotspot is needed, so it stays clear of the event wireless rules (E301).

**Open it:** https://kdleonard.github.io/scout-sync/. After the first load it works with no signal. On iPads, use Share → Add to Home Screen.

## What it does

- **Scout tab:** the scouting form, built from the same QRScout `config.json`. It works fully offline and has big touch targets for tablets. Supported inputs: counters, choice buttons, toggles, tags, action trackers (tap or hold) and timers. With a match schedule loaded it fills in the team from the match and driver station. **Commit** shows a QRScout-compatible code, so the hub's barcode scanner, or an old Google Sheet, reads it as before, and saves the entry on the device. If an entry is changed after committing, the new code ends with `~rep:<id>` so the hub files it as a correction rather than a second entry. **Next match** keeps scouter and station and moves the match number on by one.
- **Analysis tab:** ranks teams by any number on the form (bar = average per match, line = middle half of matches), compares up to three teams side by side, and has a sortable all-teams table. The comparison covers per-match trends, every metric against the field, outcome breakdowns, how often things happen, tags, and a timeline of when actions happen in each phase. Double-scouted matches use the highest count by default (like the team's 2026 sheet), or the average.
- **Data tab:** a barcode scanner (in keyboard mode) or the camera adds QRScout codes. Scanning the same code twice is ignored. The table shows the current version of every entry. Click a row to correct it or see its history. **Copy for Sheets/Excel** copies rows in Data Entry column order; **Download CSV** saves them.
- **Send / Receive:** move records between any two devices with one animated QR code. A full event (about 1,500 entries) takes roughly 8 seconds. **Since #** sends only what's new, and the Receive screen tells you which number to ask for next time. Receive also reads single QRScout codes, so a phone can collect scans as well.
- **Corrections:** any device can correct an entry. A correction is a new record that says which version it replaces, so syncing in any order gives every device the same result. If two devices correct the same entry without syncing in between, the entry is flagged ⚠ and someone picks the right version.
- **Setup:** device name, current event, the QRScout `config.json` (the built-in one is team 6329's 2026 config), the match schedule (downloaded from The Blue Alliance with a read key, or pasted), CSV/TSV import, full backup and restore, and two test events: **real 2026 Hopper data** (team 6329's Championship scouting, comments removed, scouters anonymised) and a fake one. Every transfer also carries the sender's schedule (adopted if newer), plus its form and event name (offered, not forced), so only the hub needs to be set up online. With a schedule loaded, the Data tab flags entries whose team isn't in that match.

## How it works

| File | |
|---|---|
| `src/records.js` | Record format. Records are only ever added; a correction lists the ids it replaces (`rep`). `resolve()` groups records into entries and finds the current version, disagreements and deletions. The result doesn't depend on arrival order. |
| `src/db.js` | On-device storage (IndexedDB). Each new record gets this device's next arrival number (`seq`). |
| `src/packets.js` | Transfer contents: a slice of one device's log, compressed. |
| `src/fountain.js`, `src/base45.js` | Fountain-coded animated QR. Frames can be caught in any order; any ~K of them rebuild the data. |
| `src/qrscout.js` | Reads QRScout configs and scans. Column order matches QRScout's output and the Data Entry sheet. |
| `src/scout.js` | The scout form. |
| `src/analysis.js`, `src/analysis-ui.js` | Team statistics (driven by the config) and the Analysis tab's charts. |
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
python3 test/e2e_scout.py schedule.csv   # scout form, QR output, Hopper data and Analysis tab
```
