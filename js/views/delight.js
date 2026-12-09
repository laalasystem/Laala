// Small things that make owners happy to use the app and tell others about it:
//  • a cheer on the Today screen on a best day or a sales milestone (100th sale, 1,000th sale…),
//  • a one-tap WhatsApp message to tell another business owner, with this business's referral code
//    (shown at those happy moments, and gently once a month after the first two weeks),
//  • help on WhatsApp with the details support needs already filled in.
// Not shown in the Play Store app (no referral rewards there, like the Licence page).
import * as S from '../store.js';
import * as M from '../model.js';
import * as MOD from '../modules.js';
import { esc, usd, dayKey } from '../util.js';
import { A, acts, render } from '../ui.js';
import { APP } from '../config.js';
import { storeApp } from './licence.js';
import { waNumber } from '../send.js';

const MILES = [10, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000];
const addDays = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const nth = n => (n % 100 >= 11 && n % 100 <= 13) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th';
const bizId = () => (S.meta.business || {}).id || '';
const key = k => 'bd-cheer-' + bizId() + '-' + k;
const seen = k => { try { return localStorage.getItem(key(k)); } catch (e) { return null; } };
const remember = (k, v) => { try { localStorage.setItem(key(k), v); } catch (e) {} };

export const refCode = () => ((MOD.licence() || {}).info || {}).ref_code || '';
export const canShare = () => !storeApp() && !!refCode();
export function shareText(code = refCode()) {
  return `Hello! I use ${APP.name} to run my business: sales, stock, staff and money, in US$ and L$, with cash, Orange Money and MTN MoMo. It keeps working when the internet is off.\n\nTry it free.${code ? ` When you join, give my code *${code}*.` : ''}`;
}

// Good news for today, newest first. Each has a key so "Thanks" hides it.
export function cheers(today = M.today()) {
  const de = M.settings().dayEnd, by = {}; let n = 0, nToday = 0, first = null;
  for (const o of S.all('orders', o => o.status === 'paid' && o.closed_at && o.place !== 'Return')) {
    const d = dayKey(o.closed_at, de); by[d] = (by[d] || 0) + Number(o.total_usd || 0); n++;
    if (d === today) nToday++;
    if (!first || d < first) first = d;
  }
  const out = [], t = by[today] || 0, from = addDays(today, -30);
  const past = Object.entries(by).filter(([d]) => d < today && d >= from);
  if (t > 0 && past.length >= 6 && past.every(([, v]) => t > v + 0.004))
    out.push({ k: 'best-' + today, title: 'Best day in 30 days! 🎉', body: `${usd(t)} of sales today. Well done to you and your team.`, happy: true });
  const m = MILES.filter(x => n - nToday < x && n >= x).pop();
  if (m) out.push({ k: 'sale-' + m, title: `Your ${m.toLocaleString('en-US')}${nth(m)} sale with ${APP.name}! 🎉`, body: m >= 1000 ? 'A big business. Thank you for growing with us.' : 'Your business is growing. Thank you for selling with us.', happy: true });
  // a gentle "tell a friend", once a month, after two weeks and 20 sales
  const last = Number(seen('invite') || 0);
  if (!out.length && first && first <= addDays(today, -14) && n >= 20 && Date.now() - last > 30 * 864e5)
    out.push({ k: 'invite', title: `Enjoying ${APP.name}?`, body: 'Tell another business owner about it.', invite: true });
  return out.filter(x => x.k === 'invite' || !seen(x.k));
}
export function cheerCard() {
  if (!A.user || !M.isMgr(A.user)) return '';
  const c = cheers()[0]; if (!c) return '';
  if (c.invite && !canShare()) return '';
  const share = canShare();
  return `<section class="card cheer" id="cheer" data-k="${esc(c.k)}"><div class="grow"><b style="font-size:17px">${esc(c.title)}</b><br><span class="mut">${esc(c.body)}</span>
      ${share ? `<p class="small" style="margin:8px 0 0">Know a business owner who would like this? When they join with your code <b class="num">${esc(refCode())}</b>, you get a free month.</p>` : ''}</div>
    <div class="row cheer-b">${share ? '<button class="btn go" data-act="dl_share">Tell a friend</button>' : ''}<button class="btn" data-act="dl_ok" data-k="${esc(c.k)}">${c.invite ? 'Not now' : 'Thanks'}</button></div></section>`;
}
acts.dl_ok = el => { const k = el.dataset.k; remember(k, k === 'invite' ? String(Date.now()) : '1'); render(); };
acts.dl_share = () => {
  if (!canShare()) return;
  remember('invite', String(Date.now()));
  M.log('Shared the app with a friend', 'WhatsApp');
  window.open('https://wa.me/?text=' + encodeURIComponent(shareText()), '_blank', 'noopener');
};

// Help on WhatsApp: support sees who is asking and whether the device still has changes waiting.
export const helpBtn = (cls = 'btn') => APP.support ? `<button class="${cls}" data-act="dl_help">💬 Help on WhatsApp</button>` : '';
acts.dl_help = () => {
  const wait = S.pendingCount();
  const text = `Hello ${APP.name}, I need help.\n\nBusiness: ${M.bizName()}\nMy name: ${(A.user || {}).name || ''} (${M.ROLES[(A.user || {}).role] || ''})\nInternet: ${navigator.onLine ? 'on' : 'off'} · ${wait} change(s) waiting to upload\n\nMy question: `;
  window.open('https://wa.me/' + waNumber(APP.support) + '?text=' + encodeURIComponent(text), '_blank', 'noopener');
};
