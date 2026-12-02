// Decode a QR code PNG with ZXing (used by the end-to-end tests).
import { readBarcodes } from 'zxing-wasm/reader';
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
const p = PNG.sync.read(readFileSync(process.argv[2]));
const r = await readBarcodes({ data: new Uint8ClampedArray(p.data), width: p.width, height: p.height, colorSpace: 'srgb' }, { formats: ['QRCode'], tryHarder: true });
if (!r.length || !r[0].isValid) { console.error('no QR found'); process.exit(1); }
process.stdout.write(r[0].text + '\n');
