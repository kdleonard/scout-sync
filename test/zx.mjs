import { readBarcodes, prepareZXingModule } from 'zxing-wasm/reader';
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
for (const f of ['/tmp/clean_frame.png', '/tmp/rough_frame.png']) {
  const p = PNG.sync.read(readFileSync(f));
  const img = { data: new Uint8ClampedArray(p.data), width: p.width, height: p.height, colorSpace: 'srgb' };
  const t = Date.now();
  const r = await readBarcodes(img, { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 1 });
  console.log(f, r.length && r[0].isValid ? 'OK ' + r[0].text.length : 'FAIL', Date.now() - t + 'ms');
}
