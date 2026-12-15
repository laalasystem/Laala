// LaaLa: keeps the app working without internet. Data goes to Supabase directly (never cached here).
const VERSION = 'laala-v38';
const SHELL = ['./', 'index.html', 'css/app.css', 'css/console.css', 'manifest.json', 'admin.html', 'console.webmanifest', 'vendor/supabase.js', 'vendor/qrcode.js', 'join.html', 'feedback.html', 'order.html', 'book.html', 'rooms.html', 'balance.html', 'terms.html', 'privacy.html', 'delete-account.html', 'css/legal.css', 'js/legal.js', 'js/xlsx.js', 'vendor/jspdf.umd.min.js',
  'img/logo.jpg', 'img/logo-print.jpg', 'img/logo-hd.jpg', 'img/icon-192.png', 'img/icon-512.png', 'img/laala-mark.svg',
  'js/app.js', 'js/config.js', 'js/country.js', 'js/lang.js', 'js/lang-fr.js', 'js/lite.js', 'js/voice.js', 'js/modules.js', 'js/util.js', 'js/db.js', 'js/store.js', 'js/sync.js', 'js/model.js', 'js/seed.js', 'js/ui.js', 'js/print.js', 'js/brandpage.js', 'js/send.js', 'js/pdfkit.js', 'js/certificate.js', 'js/admin.js', 'js/reseller.js', 'reseller.html', 'js/tax.js', 'js/theme.js',
  'js/views/backup.js', 'js/views/language.js', 'js/views/mine.js', 'js/views/bar.js', 'js/views/books.js', 'js/views/checklist.js', 'js/views/church.js', 'js/views/club.js', 'js/views/customers.js', 'js/views/dash.js', 'js/views/delight.js', 'js/views/docs.js', 'js/views/events.js', 'js/views/extras.js', 'js/views/giftcards.js', 'js/views/hardware.js', 'js/views/idcard.js', 'js/views/importer.js', 'js/views/insights.js', 'js/views/insurance.js', 'js/views/kitchen.js', 'js/views/licence.js', 'js/views/lodge.js', 'js/views/loyalty.js', 'js/views/login.js', 'js/views/momo.js', 'js/views/money.js', 'js/views/nightly.js', 'js/views/online.js', 'js/views/order.js', 'js/views/orders.js', 'js/views/pay.js', 'js/views/phoneshop.js', 'js/views/production.js', 'js/views/products.js', 'js/views/purchases.js', 'js/views/records.js', 'js/views/rental.js', 'js/views/rooms.js', 'js/views/salon.js', 'js/views/settings.js', 'js/views/setup.js', 'js/views/shifts.js', 'js/views/split.js', 'js/views/stock.js', 'js/views/tables.js', 'js/views/taxes.js', 'js/views/team.js', 'js/views/today.js', 'js/views/watch.js', 'js/views/checks.js', 'js/demo.js'];

self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
// Tiny data mode (js/lite.js tells us): open the app from the copy on the phone, no download.
// Otherwise: the newest files from the internet, but if the internet is slow (4 seconds), the saved copy.
// A new version of the app always comes with a new VERSION above: the phone then downloads it once.
let lite = null;
const FLAG = new Request('./__lite');
self.addEventListener('message', e => {
  if (!e.data || typeof e.data.lite !== 'boolean') return;
  lite = e.data.lite;
  e.waitUntil(caches.open(VERSION).then(c => c.put(FLAG, new Response(lite ? '1' : '0'))));
});
const liteOn = async () => { if (lite == null) { const r = await caches.match(FLAG); lite = r ? (await r.text()) === '1' : false; } return lite; };
const save = (r, res) => { if (res.ok) { const c = res.clone(); caches.open(VERSION).then(x => x.put(r, c)); } return res; };
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.hostname.endsWith('supabase.co')) return;
  if (u.origin !== location.origin && !u.hostname.includes('fonts.g')) return;
  e.respondWith((async () => {
    const saved = () => caches.match(r, { ignoreSearch: true }).then(m => m || caches.match('index.html'));
    if (await liteOn()) { const m = await caches.match(r, { ignoreSearch: true }); if (m) return m; return fetch(r).then(res => save(r, res)).catch(saved); }
    const net = fetch(r).then(res => save(r, res)); net.catch(() => {});
    const slow = new Promise(res => setTimeout(() => res(null), 4000));
    try {
      const first = await Promise.race([net, slow]);
      if (first) return first;
      const m = await caches.match(r, { ignoreSearch: true });
      return m || await net;
    } catch (x) { return saved(); }
  })());
});
