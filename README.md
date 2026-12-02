# Scout Sync: QR transfer test

A prototype for moving a whole event's scouting data between devices with **no network at all**. It uses one animated QR code built on a fountain code.

- **Send** shows a QR code that changes several times a second. Each frame holds either one piece of the data or a random mix of pieces.
- **Receive** points a camera at it. Frames can be caught in any order and missed frames don't matter. Once it has slightly more frames than there are pieces, it rebuilds the data and checks it against a fingerprint.

Any device can send or receive, and **Send this onward** passes received data along to the next device.

## Try it

Open the GitHub Pages site on two devices, for example a Windows PC (Chrome or Edge) and an Android phone (Chrome).

1. On the PC: **Send** → **Start sending**.
2. On the phone: **Receive** → **Start camera**, then hold the phone so the code fills most of the guide box.
3. When it finishes, check that the fingerprint matches on both screens.

The sample data is fake. It's shaped like the 2026 QRScout "Data Entry" sheet: 124 matches, about 12 records each, roughly 66 KB compressed. You can also load your own CSV/TSV export.

Things to experiment with: **Data per frame** (smaller codes are easier to scan, bigger ones carry more) and **Speed**. After the page has loaded once it's cached, so it also opens in airplane mode.

## How it works

| File | What it does |
|---|---|
| `src/fountain.js` | Splits data into blocks; frames carry blocks or random XOR mixes; the receiver solves for blocks with Gaussian elimination over GF(2) and checks a CRC32 |
| `src/base45.js` | Encodes bytes into the QR "alphanumeric" character set (RFC 9285), the densest text mode |
| `src/app.js` | Page logic: compression (deflate), QR drawing, camera, reading (the phone's built-in `BarcodeDetector`, else ZXing) |
| `src/sample.js` | Fake data generator |
| `build.mjs` | Bundles everything into `docs/` (what GitHub Pages serves) |

Frame format: an 18-byte header (magic, session id, piece count, data length, CRC32, frame number), then the payload, then base45 encoding.

## Develop

```
npm install
npm test          # fountain-code + base45 checks
npm run build     # writes docs/
```

`test/e2e_capture.py` and `test/e2e_receive.py` run a full send → fake-camera → receive test in headless Chrome using Playwright.
