// "Install app": puts Scout Sync on the home screen so it opens like an app,
// works offline and keeps its data.
//
// Chrome / Edge / Samsung Internet (Android, Windows, ChromeOS) let a page open the real
// install dialog (the beforeinstallprompt event). Safari on iPhone and iPad doesn't allow
// that, so there the button shows where to tap instead.

let deferred = null;
const listeners = new Set();
const changed = () => listeners.forEach(f => f());

window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; changed(); });
window.addEventListener('appinstalled', () => { deferred = null; askPersist(); changed(); });

export const onInstallChange = f => listeners.add(f);

export function isInstalled() {
  return matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
}

export function platform() {
  const ua = navigator.userAgent;
  const iPad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const iPhone = /iPhone|iPod/.test(ua);
  if (iPhone || iPad) {
    const browser = /CriOS/.test(ua) ? 'chrome' : /FxiOS/.test(ua) ? 'firefox' : /EdgiOS/.test(ua) ? 'edge' : /GSA|FBAN|FBAV|Instagram|Line\//.test(ua) ? 'inapp' : 'safari';
    return { os: iPad ? 'ipad' : 'iphone', browser };
  }
  if (/Silk\//.test(ua) || /; KF[A-Z]{2,}/.test(ua)) return { os: 'fire', browser: /Silk\//.test(ua) ? 'silk' : 'chrome' }; // Amazon Fire tablets
  if (/Android/.test(ua)) return { os: 'android', browser: /SamsungBrowser/.test(ua) ? 'samsung' : /Firefox/.test(ua) ? 'firefox' : 'chrome' };
  return { os: 'desktop', browser: /Firefox/.test(ua) ? 'firefox' : /Edg\//.test(ua) ? 'edge' : /Chrome/.test(ua) ? 'chrome' : /Safari/.test(ua) ? 'safari' : 'other' };
}

export const canPrompt = () => !!deferred;

// Opens the browser's own install dialog. Resolves 'accepted', 'dismissed' or null (not available).
export async function promptInstall() {
  if (!deferred) return null;
  const e = deferred; deferred = null;
  e.prompt();
  const { outcome } = await e.userChoice;
  if (outcome === 'accepted') askPersist();
  changed();
  return outcome;
}

// Ask the browser to never clear this site's data. Installed apps are usually allowed.
export async function askPersist() {
  try { return await navigator.storage?.persist?.(); } catch { return false; }
}

const SHARE_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" style="vertical-align:-5px"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 11H6a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const DOTS = '<b>⋮</b>';

// Step-by-step instructions for browsers that can't open the dialog themselves.
export function instructions() {
  const { os, browser } = platform();
  if (os === 'iphone' || os === 'ipad') {
    if (browser === 'inapp') return { title: 'Open in Safari first', steps: ['This page is open inside another app. Tap the <b>…</b> or compass button and choose <b>Open in Safari</b>.', 'Then tap <b>Install app</b> again.'] };
    const where = browser === 'safari'
      ? (os === 'iphone' ? 'at the bottom of the screen (tap <b>…</b> first if you only see the address bar)' : 'at the top right, next to the address bar')
      : browser === 'chrome' ? 'in the address bar (top right)' : 'in the toolbar';
    return {
      title: 'Add to Home Screen',
      arrow: browser === 'safari' ? (os === 'iphone' ? 'down' : 'up') : null,
      steps: [
        `Tap the <b>Share</b> button ${SHARE_ICON} ${where}.`,
        'Scroll down and tap <b>Add to Home Screen</b>. (If you don\'t see it, tap <b>View More</b> or <b>Edit Actions</b>.)',
        'Leave <b>Open as Web App</b> switched on and tap <b>Add</b>.',
        'Open Scout Sync from its new icon on your home screen from now on.',
      ],
    };
  }
  if (os === 'fire' && browser === 'chrome') return {
    title: 'Add it to the home screen',
    steps: [
      'Tap the <b>⋮</b> menu at the top right.',
      'Tap <b>Add to Home screen</b> (or <b>Install app</b>), then <b>Add</b>.',
      "If that option isn't there, Fire OS is blocking it. Bookmark the page instead (☆ in the ⋮ menu) and open it from the bookmark. It works offline either way.",
    ],
  };
  if (os === 'fire') return {
    title: 'Fire tablets can\'t install web apps',
    steps: [
      "Amazon's Fire OS doesn't allow web apps to be installed, in Silk or any other browser. Scout Sync still works fully in a Silk tab, offline included.",
      'Open it once while online so it saves itself, then <b>bookmark it</b>: tap the <b>☰</b> or <b>⋮</b> menu, then <b>Add Bookmark</b> (or the ☆ star).',
      'From then on, open it from that bookmark, even with no internet.',
      'Data in a browser tab is slightly more likely to be cleared than in an installed app, so sync or send to the hub regularly.',
    ],
  };
  if (os === 'android') {
    if (browser === 'firefox') return { title: 'Install the app', steps: [`Tap the ${DOTS} menu.`, 'Tap <b>Install</b> or <b>Add to Home screen</b>.'] };
    if (browser === 'samsung') return { title: 'Install the app', steps: ['Tap the <b>☰</b> menu at the bottom.', 'Tap <b>Add page to</b>, then <b>Home screen</b>.'] };
    return { title: 'Install the app', steps: [`Tap the ${DOTS} menu at the top right.`, 'Tap <b>Add to Home screen</b> or <b>Install app</b>, then <b>Install</b>.'] };
  }
  if (browser === 'safari') return { title: 'Add to Dock', steps: ['In the menu bar, choose <b>File → Add to Dock…</b>', 'Click <b>Add</b>.'] };
  if (browser === 'firefox') return { title: 'Use Chrome or Edge to install', steps: ["Firefox on computers can't install web apps. It still works fine in a tab.", 'To install it, open this page in Chrome or Edge and click <b>Install app</b> there.'] };
  return { title: 'Install the app', steps: ['Click the install icon at the right end of the address bar, or open the <b>⋮</b> menu.', 'Choose <b>Install Scout Sync</b> (it may be under <b>Cast, save and share</b>), then <b>Install</b>.'] };
}
