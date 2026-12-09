// Tiny data mode, for cheap phones and slow or costly internet. Each device has its own switch
// (Settings → Device & sync, or More). It starts by itself on phones that ask to save data,
// on 2G-speed internet and on phones with very little memory, unless someone switched it off.
// When it is on:
//  * the app opens from what is saved on the phone, without downloading itself again (sw.js),
//  * no web fonts and no product photos on the till (less data, less memory),
//  * no moving effects, lighter shadows (faster on slow phones),
//  * the phone checks for other devices' changes every 2 minutes instead of every 20 seconds
//    (live changes still arrive, and sales still upload at once).
const K = 'bd-lite';
const conn = () => navigator.connection || navigator.mozConnection || navigator.webkitConnection || null;

// Why this phone would want it: '' when it does not.
export function reason() {
  const c = conn();
  if (c && c.saveData) return 'This phone is set to save data.';
  if (c && /(^|-)2g$/.test(c.effectiveType || '')) return 'The internet here is very slow (2G).';
  if (navigator.deviceMemory && navigator.deviceMemory <= 1) return 'This phone has little memory.';
  return '';
}
export function choice() { try { return localStorage.getItem(K) || ''; } catch (e) { return ''; } }   // '1', '0' or '' (automatic)
export const isOn = () => choice() === '1' || (choice() === '' && !!reason());
export function set(v) {
  try { localStorage.setItem(K, v === true ? '1' : v === false ? '0' : ''); } catch (e) {}
  applyLite();
}
export function applyLite() {
  const on = isOn();
  document.documentElement.classList.toggle('lite', on);
  // tell the offline helper, so it opens the app from the phone's copy
  try { if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.controller.postMessage({ lite: on }); } catch (e) {}
  return on;
}
// How often to check for changes made on other devices.
export const pullEvery = () => isOn() ? 120000 : 20000;

// Data this device used for syncing (rough count of what was downloaded and sent), per month.
const DK = 'bd-data';
export function count(bytes) {
  if (!(bytes > 0)) return;
  try {
    const m = new Date().toISOString().slice(0, 7), d = JSON.parse(localStorage.getItem(DK) || '{}');
    const o = d.m === m ? d : { m, b: 0 }; o.b += bytes; localStorage.setItem(DK, JSON.stringify(o));
  } catch (e) {}
}
export function used() {
  try { const d = JSON.parse(localStorage.getItem(DK) || '{}'); return d.m === new Date().toISOString().slice(0, 7) ? d.b : 0; } catch (e) { return 0; }
}
export const mb = b => b < 1e6 ? Math.max(1, Math.round(b / 1000)) + ' KB' : (Math.round(b / 1e5) / 10) + ' MB';
