// Voice search on the till: tap the microphone and say an item, like "two Club beer" or "rice".
// One clear match is added to the bill at once (with the number said); otherwise the words go into
// the search box so the person taps the right item. Uses the phone's own speech recognition
// (Chrome on Android). It needs internet, unless the phone can listen without it.
import { current } from './lang.js';
import { countryKey } from './country.js';

const Rec = () => window.SpeechRecognition || window.webkitSpeechRecognition || null;
export const supported = () => !!Rec();

// The language the phone listens for.
export function speechLang() {
  if (current() === 'fr') return 'fr-FR';
  return { NG: 'en-NG', GH: 'en-GH', SL: 'en-GB', GM: 'en-GB' }[countryKey()] || 'en-US';
}

const NUMS = { one: 1, a: 1, an: 1, two: 2, to: 2, too: 2, three: 3, four: 4, for: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12 };
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

// "two club beer" → { qty: 2, words: 'club beer' }. Only small numbers at the start count.
export function splitQty(text) {
  const w = norm(text).split(' ').filter(Boolean);
  let qty = 1;
  if (w.length > 1) {
    const n = /^\d{1,2}$/.test(w[0]) ? Number(w[0]) : NUMS[w[0]];
    if (n && n <= 50) { qty = n; w.shift(); }
  }
  // "beer times two", "rice x 3"
  if (w.length > 2 && ['times', 'x', 'fois'].includes(w[w.length - 2])) { const n = /^\d{1,2}$/.test(w[w.length - 1]) ? Number(w[w.length - 1]) : NUMS[w[w.length - 1]]; if (n) { qty = n; w.splice(-2); } }
  return { qty, words: w.join(' ') };
}

// How alike two words are, 0 to 1 (small spelling and hearing slips are forgiven).
function like(a, b) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const m = a.length, n = b.length; let p = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const c = [i]; for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; }
  return 1 - p[n] / Math.max(m, n);
}
// How well the spoken words fit an item name, 0 to 1.
export function score(said, name) {
  const s = norm(said), n = norm(name);
  if (!s || !n) return 0;
  if (s === n) return 1;
  const sw = s.split(' '), nw = n.split(' ');
  // each spoken word against its best word in the name, and the name's words that were said
  const a = sw.reduce((t, w) => t + Math.max(...nw.map(x => like(w, x) * (x.startsWith(w) && w.length >= 3 ? 1 : 0.95))), 0) / sw.length;
  const b = nw.reduce((t, x) => t + Math.max(...sw.map(w => like(w, x))), 0) / nw.length;
  const whole = like(s.replace(/ /g, ''), n.replace(/ /g, ''));
  return Math.max(whole, a * 0.65 + b * 0.35);
}

// The best items for what was heard (several guesses from the phone). items: [{ id, name }].
// Returns { qty, words, best: [{ item, score }], sure } where sure = one clear winner.
export function match(guesses, items) {
  let out = null;
  for (const g of guesses) {
    const { qty, words } = splitQty(g);
    if (!words) continue;
    const best = items.map(item => ({ item, score: score(words, item.name) })).filter(x => x.score >= 0.5).sort((x, y) => y.score - x.score).slice(0, 6);
    const top = best[0] ? best[0].score : 0;
    if (!out || top > out.top) out = { qty, words, best, top };
  }
  if (!out) return { qty: 1, words: '', best: [], sure: false };
  const [a, b] = out.best;
  out.sure = !!a && a.score >= 0.75 && (!b || a.score - b.score >= 0.12);
  return out;
}

let rec = null;
export const listening = () => !!rec;
export function stop() { if (rec) { try { rec.abort(); } catch (e) {} rec = null; } }
// Listen once. onDone(guesses[]) with what was heard, onFail(message).
export function listen(onDone, onFail, onEnd) {
  const R = Rec(); if (!R) return onFail('This phone cannot listen here. Use Chrome, or type instead.');
  stop();
  const r = new R(); rec = r;
  r.lang = speechLang(); r.interimResults = false; r.maxAlternatives = 5; r.continuous = false;
  // newer Chrome can listen without internet when the phone has the language saved
  if (!navigator.onLine && 'processLocally' in r) r.processLocally = true;
  let got = false;
  r.onresult = e => { got = true; const res = e.results[0]; onDone([...res].map(x => x.transcript)); };
  r.onerror = e => {
    got = true;
    const m = { 'not-allowed': 'Allow the microphone for this app (tap the lock next to the address, then Microphone).', 'service-not-allowed': 'Allow the microphone for this app (tap the lock next to the address, then Microphone).',
      network: 'Voice search needs internet on this phone. Type the name instead.', 'no-speech': 'Nothing heard. Tap the microphone and say the item name.',
      'audio-capture': 'No microphone found.', 'language-not-supported': 'This phone cannot listen in this language without internet.' }[e.error];
    if (e.error !== 'aborted') onFail(m || 'Voice search did not work. Type the name instead.');
  };
  r.onend = () => { if (rec === r) rec = null; if (!got) onFail('Nothing heard. Tap the microphone and say the item name.'); onEnd && onEnd(); };
  try { r.start(); } catch (e) { rec = null; onFail('Voice search did not start. Try again.'); }
}
