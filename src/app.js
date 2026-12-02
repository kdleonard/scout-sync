import qrcode from 'qrcode-generator';
import { readBarcodes, prepareZXingModule } from 'zxing-wasm/reader';
import * as b45 from './base45.js';
import { Encoder, Decoder, parseFrame } from './fountain.js';
import { sampleTSV } from './sample.js';

const $ = id => document.getElementById(id);
const kb = n => (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';

async function deflate(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
}
async function inflate(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
}
async function fingerprint(bytes) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...h.slice(0, 4)].map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}
function describe(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  const sep = lines[0]?.includes('\t') ? '\t' : ',';
  const rows = lines.slice(1).map(l => l.split(sep));
  const matches = new Set(rows.map(r => r[2]).filter(Boolean));
  return { records: rows.length, matches: matches.size };
}

/* ---------- tabs ---------- */
function show(tab) {
  for (const t of ['send', 'receive']) {
    $('tab-' + t).setAttribute('aria-selected', t === tab);
    $('panel-' + t).hidden = t !== tab;
  }
  if (tab !== 'receive') stopCamera();
  if (tab !== 'send') pause();
}
$('tab-send').onclick = () => show('send');
$('tab-receive').onclick = () => show('receive');

/* ---------- send ---------- */
let source = null; // {name, bytes(raw), zipped, fp}
let enc = null, seq = 0, timer = null;

async function setSource(name, raw) {
  const zipped = await deflate(raw);
  const text = new TextDecoder().decode(raw);
  source = { name, raw, zipped, fp: await fingerprint(raw), ...describe(text) };
  $('src-name').textContent = name;
  $('src-records').textContent = `${source.records.toLocaleString()} records · ${source.matches} matches`;
  $('src-size').textContent = `${kb(raw.length)} → ${kb(zipped.length)} compressed`;
  $('src-fp').textContent = source.fp;
  rebuild();
}

function rebuild() {
  if (!source) return;
  const B = +$('frame-size').value;
  enc = new Encoder(source.zipped, B);
  seq = 0;
  $('frames-needed').textContent = enc.K;
  const fps = +$('fps').value;
  $('fps-out').textContent = fps + '/s';
  $('eta').textContent = `≈ ${Math.ceil((enc.K * 1.1) / fps)} s to transfer if every frame is caught`;
  drawFrame();
  if (timer) play();
}

function drawFrame() {
  const qr = qrcode(0, 'M');
  qr.addData(b45.encode(enc.frame(seq)), 'Alphanumeric');
  qr.make();
  const n = qr.getModuleCount(), quiet = 4;
  const c = $('qr');
  const size = Math.min(c.parentElement.clientWidth, window.innerHeight * 0.78, 900);
  const px = Math.max(1, Math.floor(size / (n + quiet * 2)));
  const dim = px * (n + quiet * 2);
  c.width = c.height = dim;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, dim, dim);
  g.fillStyle = '#000';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) g.fillRect((x + quiet) * px, (y + quiet) * px, px, px);
  $('frame-no').textContent = `frame ${seq + 1}`;
  $('qr-version').textContent = `${n}×${n} grid`;
}

function play() {
  clearInterval(timer);
  timer = setInterval(() => { seq++; drawFrame(); }, 1000 / +$('fps').value);
  $('play').textContent = 'Pause';
}
function pause() { clearInterval(timer); timer = null; $('play').textContent = 'Start sending'; }

$('play').onclick = () => (timer ? pause() : play());
$('frame-size').onchange = rebuild;
$('fps').oninput = rebuild;
$('use-sample').onclick = async () => setSource('Sample event (fake data)', new TextEncoder().encode(sampleTSV()));
$('file').onchange = async e => {
  const f = e.target.files[0];
  if (f) await setSource(f.name, new Uint8Array(await f.arrayBuffer()));
};
window.addEventListener('resize', () => enc && drawFrame());

/* ---------- receive ---------- */
let stream = null, dec = null, stats = null, scanning = false, received = null;
const detector = 'BarcodeDetector' in window ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;
const scratch = document.createElement('canvas');

function resetStats() { stats = { reads: 0, useful: 0, repeats: 0, start: 0 }; }

// The ZXing engine is served next to this page (not from a CDN) so it works offline.
prepareZXingModule({ overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? new URL('zxing_reader.wasm', location.href).href : prefix + path) } });
const useBuiltIn = () => detector && $('reader').value !== 'zxing';

async function readCodes(video) {
  if (useBuiltIn()) {
    try { return (await detector.detect(video)).map(c => c.rawValue); } catch { /* fall through to ZXing */ }
  }
  const w = video.videoWidth, h = video.videoHeight;
  scratch.width = w; scratch.height = h;
  const g = scratch.getContext('2d', { willReadFrequently: true });
  g.drawImage(video, 0, 0, w, h);
  const found = await readBarcodes(g.getImageData(0, 0, w, h), { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 1 });
  return found.filter(r => r.isValid).map(r => r.text);
}

function renderStats() {
  if (!dec) return;
  const secs = stats.start ? (performance.now() - stats.start) / 1000 : 0;
  $('progress').max = dec.K; $('progress').value = dec.rank;
  $('rx-pct').textContent = Math.floor((100 * dec.rank) / dec.K) + '%';
  $('rx-detail').textContent = `${dec.rank} of ${dec.K} pieces · ${dec.seen.size} different frames caught · ${secs.toFixed(1)} s`;
}

async function handle(text) {
  let f;
  try { f = parseFrame(b45.decode(text)); } catch { f = null; }
  if (!f) {
    $('rx-status').textContent = text.includes('\t') ? 'That looks like a single QRScout entry, not a transfer.' : 'Saw a QR code that isn\'t a transfer.';
    return;
  }
  if (!dec || (!dec.matches(f) && !dec.result)) {
    dec = new Decoder(f); resetStats(); stats.start = performance.now();
    $('rx-status').textContent = 'Receiving… keep the code in view.';
    $('rx-done').hidden = true;
  }
  if (!dec.matches(f)) return;
  stats.reads++;
  let r;
  try { r = dec.add(f); } catch (err) { $('rx-status').textContent = 'Checksum failed: ' + err.message + '. Restarting.'; dec = null; return; }
  if (r === 'useful') stats.useful++; else if (r === 'repeat') stats.repeats++;
  renderStats();
  if (r === 'done') await finish();
}

async function finish() {
  const secs = (performance.now() - stats.start) / 1000;
  const raw = await inflate(dec.result);
  const info = describe(new TextDecoder().decode(raw));
  received = raw;
  stopCamera();
  $('rx-status').textContent = 'Transfer complete.';
  $('rx-done').hidden = false;
  $('rx-summary').textContent = `${info.records.toLocaleString()} records · ${info.matches} matches · ${kb(raw.length)} in ${secs.toFixed(1)} s`;
  const engine = useBuiltIn() ? 'built-in reader' : 'ZXing reader';
  $('rx-extra').textContent = `Caught ${dec.seen.size} different frames to rebuild ${dec.K} pieces, using the ${engine}.`;
  $('rx-fp').textContent = await fingerprint(raw);
  if (navigator.vibrate) navigator.vibrate(200);
}

async function scanLoop(video) {
  scanning = true;
  while (scanning) {
    if (video.readyState >= 2) {
      const codes = await readCodes(video);
      for (const t of codes) await handle(t);
    }
    await new Promise(r => requestAnimationFrame(r));
  }
}

async function startCamera() {
  stopCamera();
  dec = null; resetStats();
  $('rx-done').hidden = true;
  const id = $('camera').value;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: id ? { deviceId: { exact: id }, width: { ideal: 1920 }, height: { ideal: 1080 } }
        : { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false,
    });
  } catch (err) {
    $('rx-status').textContent = 'Camera unavailable: ' + err.message;
    return;
  }
  const video = $('video');
  video.srcObject = stream;
  await video.play();
  $('cam-btn').textContent = 'Stop camera';
  $('rx-status').textContent = 'Point the camera at the sending screen.';
  $('rx-engine').textContent = useBuiltIn() ? 'Using this device\'s built-in QR reader.' : 'Using the ZXing QR reader.';
  if (!$('camera').options.length || $('camera').options.length === 1) await listCameras();
  scanLoop(video);
}
function stopCamera() {
  scanning = false;
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null;
  $('cam-btn').textContent = 'Start camera';
}
async function listCameras() {
  const cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
  const sel = $('camera');
  const cur = sel.value;
  sel.innerHTML = '<option value="">Default (back camera)</option>';
  for (const c of cams) {
    const o = document.createElement('option');
    o.value = c.deviceId; o.textContent = c.label || 'Camera';
    sel.append(o);
  }
  sel.value = cur;
}
$('cam-btn').onclick = () => (stream ? stopCamera() : startCamera());
$('camera').onchange = () => stream && startCamera();
$('reader').onchange = () => stream && startCamera();
if (!detector) $('reader').disabled = true;
$('send-on').onclick = async () => { await setSource('Received data', received); show('send'); };
$('save').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([received], { type: 'text/tab-separated-values' }));
  a.download = 'received-scouting-data.tsv';
  a.click();
};

/* ---------- start ---------- */
if (!('CompressionStream' in window)) $('warn').hidden = false;
$('use-sample').click();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
