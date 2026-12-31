// Settings for owners and managers: business, exchange rate, staff, tables, menu, this device.
import * as S from '../store.js';
import { countryCard, liteCard } from './language.js';
import * as M from '../model.js';
import * as Y from '../sync.js';
import { $, esc, money, toast, dtm, icon } from '../util.js';
import { country } from '../country.js';
import { A, acts, inputs, render, openModal, closeModal, mhead, ask } from '../ui.js';
import { importPanel } from './importer.js';
import { recipeCost } from './stock.js';
import { productForm } from './products.js';
import { backupCard, downloadBackup } from './backup.js';
import { recordsCard } from './records.js';
import { ensureStaffNo, readPhoto, showCard, cardPdf } from './idcard.js';
import * as MOD from '../modules.js';
import { APP } from '../config.js';
import { THEMES, BGS, LOGO_STYLES, themeOf, themeShown, logoStyle, logoHtml, setDraft, getDraft, draftSettings, applyTheme } from '../theme.js';

export const goTab = t => { tab = t; };
let tab = 'home';
import { barSettings } from './bar.js';
import { agentSettings } from './momo.js';
import { giftSettings } from './giftcards.js';
import { loyaltySettings } from './loyalty.js';
import { hasOpts, optsText, parseOpts } from './split.js';
const TABS = () => [['business', 'Business'], ['staff', 'Staff'], ...(MOD.has('tables') ? [['tables', 'Tables']] : []), ['menu', MOD.itemsWord()], ...(MOD.has('events') ? [['events_brand', 'Events brand']] : []), ...(['tabs', 'empties', 'gate', 'happyhour'].some(x => MOD.has(x)) ? [['bar', 'Bar']] : []), ...(MOD.has('agent') ? [['agent', 'Mobile money']] : []), ...(MOD.has('points') ? [['points', 'Loyalty points']] : []), ...(MOD.has('giftcards') ? [['gift', 'Gift cards']] : []), ['device', 'Device & sync'], ['import', 'Restore backup']];

export function vSettings() {
  if (A.tab) { tab = A.tab; A.tab = null; }
  if (tab !== 'home' && !TABS().some(t => t[0] === tab)) tab = 'home';
  if (tab === 'home') return settingsHome();
  const name = (TABS().find(t => t[0] === tab) || [])[1] || 'Settings';
  return `<div class="page-h sg-head"><button class="btn sg-back" data-act="st_tab" data-v="home" aria-label="All settings">${icon('back')}<span>All settings</span></button><h1>${esc(name)}</h1></div>
    <div class="chips sg-chips" style="margin-bottom:16px">${TABS().map(([k, l]) => `<button class="chip${tab === k ? ' on' : ''}" data-act="st_tab" data-v="${k}">${l}</button>`).join('')}</div>
    ${({ business, staff, tables, menu, device, import: importPanel, events_brand: eventsBrand, bar: barSettings, agent: agentSettings, gift: giftSettings, points: loyaltySettings })[tab]()}`;
}
// Settings home (design A, grouped lists): each part of Settings as one row that shows its value.
function settingsHome() {
  const s = M.settings(), c = country(), T = new Set(TABS().map(t => t[0]));
  const row = (v, ic, title, val, to) => `<button class="sg-row" data-act="st_tab" data-v="${v}"${to ? ` data-to="${to}"` : ''}><span class="sg-ic">${icon(ic)}</span><b>${title}</b>${val ? `<span class="sg-val">${val}</span>` : ''}<span class="sg-go">${icon('chev')}</span></button>`;
  const grp = (h, rows) => rows.filter(Boolean).length ? `<h3 class="mg-h">${h}</h3><div class="sg-list">${rows.filter(Boolean).join('')}</div>` : '';
  const staffN = S.all('staff', x => x.active !== false).length, itemsN = S.all('menu_items', m => m.active !== false).length;
  const st = Y.status || {}, n = S.pendingCount ? S.pendingCount() : 0;
  const sync = !st.online ? 'Offline' + (n ? ' · ' + n + ' waiting' : '') : st.error ? 'Sync problem' : n ? n + ' uploading' : 'All saved';
  const b = MOD.business();
  return `<div class="page-h"><h1>Settings</h1></div>
    ${grp('Every day', [row('business', 'rate', 'Exchange rate', `L$${esc(String(M.rate()))} for US$1`, 'rt-card')])}
    ${grp('Your business', [row('business', 'globe', 'Country and language', esc(c.name) + ' · ' + esc(c.w.join(', ')), 'cn-card'), row('business', 'paint', 'Your look', '', 'look'), row('business', 'docs', 'Business profile', esc(s.phone || ''), 'bs-card'), row('business', 'id', 'Your plan', esc([MOD.type().label, b.plan].filter(Boolean).join(' · ')), 'pl-card')])}
    ${grp('People and things', [row('staff', 'team', 'Staff and PINs', staffN ? staffN + (staffN === 1 ? ' person' : ' people') : ''), T.has('tables') && row('tables', 'tables', 'Tables', ''), row('menu', 'stock', esc(MOD.itemsWord()), itemsN ? String(itemsN) : ''), T.has('events_brand') && row('events_brand', 'docs', 'Events brand', ''), T.has('bar') && row('bar', 'bar', 'Bar', ''), T.has('agent') && row('agent', 'money', 'Mobile money', ''), T.has('points') && row('points', 'star', 'Loyalty points', ''), T.has('gift') && row('gift', 'gift', 'Gift cards', '')])}
    ${grp('This phone', [row('device', 'phone', 'Device and sync', esc(sync)), row('import', 'save', 'Restore backup', '')])}`;
}
acts.st_tab = el => {
  tab = el.dataset.v; const to = el.dataset.to; render();
  const m = document.getElementById('main'); if (m) m.scrollTop = 0;
  if (to) requestAnimationFrame(() => { const t = document.getElementById(to); if (t) t.scrollIntoView({ block: 'start' }); });
};

// ---------- business ----------
function business() {
  const s = M.settings(), owner = (S.meta.account || {}).role === 'owner';
  return `<div class="card" id="rt-card" style="max-width:720px;margin-bottom:16px"><h2>Exchange rate</h2><p class="mut small">Set today's rate every morning. Every sale keeps the rate it was made at.</p>
    <div class="row"><label class="f" style="margin:0">L$ for US$1<input id="st-rate" type="number" inputmode="decimal" min="1" step="0.01" value="${M.rate()}"></label><button class="btn go" data-act="st_rate" style="flex:none;align-self:flex-end">Save rate</button></div></div>
    ${countryCard()}
    ${lookCard()}
    <div class="card" id="bs-card" style="max-width:760px"><h2>Business profile</h2><p class="mut small" style="margin:4px 0 0">Your logo and details print on receipts, invoices and reports.</p>${owner ? '' : '<div class="info" style="margin-top:10px">Only the owner login can change these. Sign this device in with the owner login, or change them from the owner\'s phone.</div>'}
    <div class="logo-pick"><span class="lp-img" id="bs-logo-prev" style="${lookLogo() ? `background-image:url('${esc(lookLogo())}')` : ''}">${lookLogo() ? '' : 'Logo'}</span>
      ${owner ? `<div><label class="btn sm" style="cursor:pointer">Choose logo<input id="bs-logo-file" type="file" accept="image/*" data-in="bs_logo" hidden></label>${lookLogo() ? ' <button class="btn sm ghost" data-act="bs_logo_rm">Remove</button>' : ''}<p class="mut small" style="margin:6px 0 0">A square picture works best.</p></div>` : ''}</div>
    ${PROFILE.map(([h, rows]) => `<h3 style="margin:16px 0 8px">${h}</h3><div class="grid2">${rows.map(([k, l, ph]) => `<label class="f">${l}<input id="bs-${k}" value="${esc((k === 'name' ? M.bizName() : s[k]) ?? '')}" placeholder="${esc(ph || '')}" ${owner ? '' : 'disabled'}></label>`).join('')}</div>`).join('')}
    ${owner ? '<button class="btn pri" data-act="st_biz">Save business profile</button>' : ''}</div>
    ${plan()}
    ${M.isMgr(A.user) ? backupCard() : ''}
    ${recordsCard()}
    ${owner && S.meta.ckHidden ? '<button class="btn" style="margin-top:16px" data-act="ck_show">Show the setup checklist</button>' : ''}`;
}
acts.st_rate = () => { const v = parseFloat($('#st-rate').value); if (!(v > 0)) return toast('Enter a valid rate'); M.setRate(v); M.log('Changed the exchange rate', 'L$' + v + ' = $1'); toast('Rate saved: L$' + v + ' = $1'); render(); };
// The business profile: [group, [[setting, label, example]]]. Numbers are listed in NUMS.
const PROFILE = [
  ['Who you are', [['name', 'Business name'], ['address', 'Address', 'Broad Street, Monrovia'], ['phone', 'Phone', '0777 123 456'], ['whatsapp', 'WhatsApp', '0886 123 456'], ['email', 'Email'], ['hours', 'Opening hours', 'Mon–Sat 8 AM – 8 PM'], ['social', 'Facebook or Instagram', '@yourshop']]],
  ['Tax and registration', [['tin', 'TIN (tax number)', 'Printed on receipts'], ['reg_no', 'Business registration number']]],
  ['How customers pay you', [['om', 'Orange Money merchant code'], ['momo', 'MTN MoMo pay code'], ['bank', 'Bank account for invoices', 'Bank, account name and number']]],
  ['Rules for staff', [['staffDiscMax', 'Staff can give a discount up to (%) without the manager', '0'], ...(MOD.isRetail() ? [['exchangeDays', 'Exchanges allowed within (days)', '7']] : []), ...(MOD.has('layaway') ? [['layawayDays', '"Keep it for me": days to pay the rest', '30']] : [])]],
  ['Receipts and reports', [['footer', 'Message at the bottom of receipts', 'Thank you! Come again.'], ['owner_wa', "Owner's WhatsApp for the daily report", '0777 123 456'], ['nightAt', "Remind staff to send the day's summary at (empty = never)", '21:00'], ['service', 'Service charge %'], ['tax', 'Tax % added to sales'], ['dayEnd', 'Business day ends at (hour, 5 = 5 AM)'], ...(MOD.has('expiry') ? [['expiryDays', 'Warn about expiry this many days before', '90']] : [])]],
];
const NUMS = { service: 0, tax: 0, pts: 0, expiryDays: 90, staffDiscMax: 0, exchangeDays: 7, layawayDays: 30 };
acts.st_biz = async () => {
  const s = { ...M.settings() };
  for (const [, rows] of PROFILE) for (const [k] of rows) { if (k === 'name') continue; const v = $('#bs-' + k).value.trim(); s[k] = k in NUMS ? Math.max(0, parseFloat(v) || NUMS[k]) : v; }
  s.dayEnd = Math.min(12, Math.max(0, parseInt($('#bs-dayEnd').value) || 0));
  if (s.nightAt) { const m = /^(\d{1,2})(?:[:.h ]?(\d{2}))?\s*(am|pm)?$/i.exec(s.nightAt); if (!m || +m[1] > 23 || +(m[2] || 0) > 59) return toast('Write the summary time like 21:00'); let h = +m[1]; if (m[3] && /pm/i.test(m[3]) && h < 12) h += 12; if (m[3] && /am/i.test(m[3]) && h === 12) h = 0; s.nightAt = String(h).padStart(2, '0') + ':' + (m[2] || '00'); }
  if (logoDraft !== undefined) s.logo = logoDraft || null;
  const d = getDraft(); if (d) Object.assign(s, lookSettings(d));
  try { await Y.saveBusinessSettings(s); logoDraft = undefined; setDraft(null); M.log('Changed the business profile'); toast('Saved'); render(); }
  catch (e) { toast(navigator.onLine ? e.message : 'Connect to the internet to save the business profile'); }
};
// The logo is made small (256 px) so it stays light for slow internet and receipt printers.
let logoDraft;
// ---------- Your look: a full colour theme and how the logo sits (js/theme.js) ----------
// The draft holds { main, accent, menu ('' = worked out from main), bg, logoStyle } while the owner tries things.
const lookNow = () => getDraft() || { ...themeOf(M.settings()), logoStyle: logoStyle(M.settings()) };
const lookSettings = d => ({ ...draftSettings(d), logoStyle: d.logoStyle || 'tile' });
const lookLogo = () => logoDraft !== undefined ? logoDraft : M.settings().logo;
function lookCard() {
  const owner = (S.meta.account || {}).role === 'owner', dis = owner ? '' : 'disabled', t = lookNow(), d = getDraft(), c = themeShown(t);
  const same = x => x.main === t.main && x.accent === t.accent && (x.menu || '') === (t.menu || '') && x.bg === t.bg;
  const swatch = (x, i) => { const v = themeShown(x); return `<button class="look-t${same(x) ? ' on' : ''}" data-act="lk_pick" data-v="${i}" ${dis} aria-label="${esc(x.name)} theme">
      <span class="lt-mock" style="background:${v.bg}"><span class="lt-menu" style="background:${v.menu}"><i></i><i></i><i></i></span><span class="lt-body"><span class="lt-card" style="background:${v.surface};border-color:${v.line}"><i style="background:${v.accent}"></i></span><span class="lt-btn" style="background:${v.main}"></span></span></span>
      <b>${esc(x.name)}</b></button>`; };
  const pick = (id, key, label, hint, val) => `<label class="look-c"><input type="color" id="${id}" value="${esc(val)}" data-in="lk_col" data-k="${key}" ${dis}><span><b>${label}</b><small>${hint}</small></span></label>`;
  return `<div class="card look" style="max-width:860px;margin-bottom:16px" id="look"><h2>Your look</h2>
    <p class="mut small" style="margin:4px 0 0">A full colour theme for your business. The app, lock screen, receipts, reports, invoices, quotations, gift cards and staff ID cards all use it.</p>
    <h3 class="look-h">1. Pick a theme</h3>
    <div class="look-themes">${THEMES.map(swatch).join('')}</div>
    <h3 class="look-h">2. Make it your own</h3>
    <div class="look-own">
      ${pick('lk-main', 'main', 'Buttons', 'New sale, Pay, Save', t.main)}
      ${pick('lk-acc', 'accent', 'Highlights', 'Badges, stripes on papers', t.accent)}
      ${pick('lk-menu', 'menu', 'Menu and headers', t.menu ? 'Side menu, top of papers' : 'Now: worked out from Buttons', t.menu || c.menu)}
      ${pick('lk-bg', 'bg', 'Background', 'Behind the cards', t.bg)}
    </div>
    <div class="look-g" style="margin-top:10px">${BGS.map(([h, l]) => `<button class="look-bg${t.bg === h ? ' on' : ''}" data-act="lk_bg" data-v="${h}" style="background:${h}" title="${esc(l)}" aria-label="Background: ${esc(l)}" ${dis}></button>`).join('')}
      ${t.menu ? `<button class="chip" data-act="lk_menuauto" ${dis}>Menu colour: work it out for me</button>` : ''}${lookLogo() && owner ? '<button class="chip" data-act="lk_fromlogo">🎨 Colours from my logo</button>' : ''}</div>
    <h3 class="look-h">3. Your logo</h3>
    <div class="look-logo"><div class="look-g">${LOGO_STYLES.map(([k, l]) => `<button class="look-ls${t.logoStyle === k ? ' on' : ''}" data-act="lk_ls" data-v="${k}" ${dis}><span class="ls-demo" style="background:${c.menu}">${logoHtml(lookLogo(), k, M.bizName(), 'ls-lg')}</span><b>${l}</b></button>`).join('')}</div>
      ${owner ? `<p class="mut small" style="margin:8px 0 0">${lookLogo() ? '“Just the logo” looks best when your logo has a see-through background (a PNG file).' : 'No logo yet: your initials are used. Add your logo in Business profile below.'}</p>` : ''}</div>
    <h3 class="look-h">4. How it looks on your things</h3>
    ${lookPreview(t, c)}
    ${owner ? `<div class="row" style="margin-top:16px">${d ? '<button class="btn" data-act="lk_undo">Back to how it was</button>' : ''}<button class="btn go" data-act="lk_save" ${d ? '' : 'disabled'}>Use this look</button></div>
      <p class="mut small" style="margin:8px 0 0">${d ? 'You are trying this look: the app already shows it. Tap “Use this look” to keep it on every device.' : 'Words are made dark or light for you, so they stay easy to read on any colour.'}</p>` : '<p class="mut small" style="margin:10px 0 0">Only the owner login can change the look.</p>'}</div>`;
}
// Small drawings of the app, an A4 invoice, a receipt and a gift card in the look being tried.
function lookPreview(t, c) {
  const s = M.settings(), logo = lookLogo(), name = M.bizName(), ls = t.logoStyle;
  return `<div class="look-prev">
    <figure><div class="lp-app" style="background:${c.bg}"><div class="lp-menu" style="background:${c.menu}">${logoHtml(logo, ls, name, 'lp-lg')}<i></i><i class="on" style="background:${c.main}"></i><i></i><i></i></div>
      <div class="lp-body"><div class="lp-card" style="background:${c.surface};border-color:${c.line};color:${c.ink}"><small style="color:${c.mut}">Sales today</small><b>$29.46</b><span class="lp-badge" style="background:${c.accent};color:${c.onAccent}">6</span></div>
      <span class="lp-btn" style="background:${c.main}">New sale</span></div></div><figcaption>The app</figcaption></figure>
    <figure><div class="lp-a4"><div class="lp-band" style="background:${c.menu}">${logoHtml(logo, ls, name, 'lp-lg')}<span><b>${esc(name.toUpperCase())}</b><small style="color:${c.accentOnMenu}">${esc(s.tagline || MOD.type().label)}</small></span></div>
      <div class="lp-stripe" style="background:${c.main}"></div><div class="lp-stripe2" style="background:${c.accent}"></div>
      <div class="lp-doc"><b>INVOICE</b><i></i><i></i><i class="s"></i><span class="lp-tot"><small>Total</small><b style="color:${c.main}">$120.00</b></span></div></div><figcaption>Invoices and reports</figcaption></figure>
    <figure><div class="lp-rc">${logo ? `<img src="${esc(logo)}" alt="">` : ''}<b>${esc(name.toUpperCase())}</b><i></i><i></i><i class="s"></i><span><b>TOTAL</b><b>$29.46</b></span></div><figcaption>Receipt (black and white)</figcaption></figure>
    <figure><div class="lp-gc" style="background:linear-gradient(120deg,${c.main},${c.menu})">${logoHtml(logo, ls, name, 'lp-lg')}<small style="color:${c.accentOnMenu}">GIFT CARD</small><b>$25.00</b><span>${esc(name)}</span></div><figcaption>Gift card</figcaption></figure>
  </div>`;
}
const tryLook = ch => { setDraft({ ...lookNow(), ...ch }); render(); };
acts.lk_pick = el => { const x = THEMES[+el.dataset.v]; tryLook({ main: x.main, accent: x.accent, menu: x.menu, bg: x.bg }); };
acts.lk_bg = el => tryLook({ bg: el.dataset.v });
acts.lk_ls = el => tryLook({ logoStyle: el.dataset.v });
acts.lk_menuauto = () => tryLook({ menu: '' });
acts.lk_fromlogo = async () => {
  const src = lookLogo(); if (!src) return;
  const img = new Image(); img.src = src; try { await img.decode(); } catch (e) { return toast('That logo could not be read'); }
  const cv = document.createElement('canvas'); cv.width = img.naturalWidth; cv.height = img.naturalHeight; cv.getContext('2d').drawImage(img, 0, 0);
  const [a, b] = logoColours(cv);
  if (!a) return toast('Your logo has no strong colours: pick a theme instead');
  tryLook({ main: a, accent: b || lookNow().accent, menu: '' }); toast('Colours taken from your logo. Tap “Use this look” to keep them.');
};
// colour wheels: show the colour at once, redraw the card when the person lets go
inputs.lk_col = el => { setDraft({ ...lookNow(), [el.dataset.k]: el.value.toLowerCase() }); applyTheme(M.settings()); $('[data-act=lk_save]')?.removeAttribute('disabled'); clearTimeout(lkT); lkT = setTimeout(() => { if (!document.activeElement || document.activeElement.type !== 'color') render(); }, 700); };
let lkT;
acts.lk_undo = () => { setDraft(null); render(); };
acts.lk_save = async () => {
  const t = getDraft(); if (!t) return;
  const s = { ...M.settings(), ...lookSettings(t) }; if (logoDraft !== undefined) s.logo = logoDraft || null;
  try { await Y.saveBusinessSettings(s); logoDraft = undefined; setDraft(null); M.log('Changed the look', `${t.main} · ${t.accent} · ${t.menu || 'auto'} · ${t.bg} · logo ${t.logoStyle}`); toast('Your new look is saved'); render(); }
  catch (e) { toast(navigator.onLine ? e.message : 'Connect to the internet to save the look'); }
};
// The two strongest colours in the logo (ignores white, black, greys and see-through parts).
function logoColours(c) {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, bins = {};
  for (let i = 0; i < d.length; i += 16) {
    const r = d[i], g = d[i + 1], b = d[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (d[i + 3] < 128 || mx - mn < 40 || mx < 50 || mn > 225) continue;
    const k = (r >> 5) + ',' + (g >> 5) + ',' + (b >> 5); (bins[k] = bins[k] || [0, 0, 0, 0]); bins[k][0]++; bins[k][1] += r; bins[k][2] += g; bins[k][3] += b;
  }
  const hx = x => '#' + [1, 2, 3].map(j => Math.round(x[j] / x[0]).toString(16).padStart(2, '0')).join('');
  const L = Object.values(bins).sort((a, b) => b[0] - a[0]); if (!L.length) return [null, null];
  const far = L.slice(1).find(x => Math.abs(x[1] / x[0] - L[0][1] / L[0][0]) + Math.abs(x[2] / x[0] - L[0][2] / L[0][0]) + Math.abs(x[3] / x[0] - L[0][3] / L[0][0]) > 120 && x[0] > L[0][0] * 0.05);
  return [hx(L[0]), far ? hx(far) : null];
}
inputs.bs_logo = el => {
  const f = el.files && el.files[0]; if (!f) return;
  const img = new Image(), url = URL.createObjectURL(f);
  img.onload = () => {
    const k = Math.min(1, 320 / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const g = c.getContext('2d'); g.drawImage(img, 0, 0, c.width, c.height);
    // a logo with a see-through background stays a PNG (so it can sit on any colour); others become a small JPEG
    const px = g.getImageData(0, 0, c.width, c.height).data; let clear = false; for (let i = 3; i < px.length; i += 16) if (px[i] < 250) { clear = true; break; }
    if (!clear) { g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
    logoDraft = clear ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.85); URL.revokeObjectURL(url);
    if (!M.settings().color) { const [a, b] = logoColours(c); if (a) setDraft({ ...lookNow(), main: a, accent: b || lookNow().accent, menu: '', ...(clear ? { logoStyle: 'plain' } : {}) }); }
    render();
    const p = $('#bs-logo-prev'); if (p) { p.style.backgroundImage = `url('${logoDraft}')`; p.textContent = ''; }
    toast('Logo ready. Tap "Use this look" or "Save business profile" to keep it.');
  };
  img.onerror = () => toast('That picture could not be opened');
  img.src = url;
};
acts.bs_logo_rm = () => { logoDraft = null; render(); };

// What this business has switched on. Set by the product owner when the client is added.
function plan() {
  const b = MOD.business(), on = MOD.modulesOn();
  return `<div class="card" id="pl-card" style="max-width:720px;margin-top:16px"><h2>Your plan</h2>
    <p class="mut small" style="margin-top:0">Business type: <b>${esc(MOD.type().label)}</b>${b.plan ? ' · Plan: <b>' + esc(b.plan) + '</b>' : ''}${b.licence_until ? ' · Paid until <b>' + esc(b.licence_until) + '</b>' : ''}</p>
    <p class="small" style="margin:0">Switched on: ${on.length ? on.map(m => '<span class="tag green">' + esc(MOD.MODULES[m].label) + '</span>').join(' ') : 'the basic parts only'}</p>
    <p class="mut small">To add or remove parts, contact ${esc(APP.name)}. <a href="#" data-act="sh_nav" data-v="licence">Licence</a></p></div>`;
}

// ---------- events brand (an optional second name for events and catering) ----------
function eventsBrand() {
  const b = M.brand('events'), raw = { ...M.EVENTS_BRAND, ...(M.settings().bailey || {}), ...(M.settings().events_brand || {}) }, owner = (S.meta.account || {}).role === 'owner';
  return `<div class="card" style="max-width:760px"><div class="bc-head" style="margin-bottom:6px">${b.logo ? `<img src="${esc(b.logo)}" alt="">` : ''}<div><h2 style="margin:0">${esc(b.name)}</h2><span class="mut small">${esc(b.tagline)} · shown on its quotations, proformas, invoices, event sheets and staff ID cards</span></div></div>
    ${owner ? '' : '<div class="info">Only the owner login can change these.</div>'}
    <p class="mut small">Leave a box empty to use the main business details for it.</p>
    <div class="grid2">${[['name', 'Business name'], ['tagline', 'Slogan'], ['phone', 'Phone'], ['email', 'Email'], ['address', 'Address'], ['tin', 'TIN (tax number)'], ['om', 'Orange Money merchant code'], ['momo', 'MTN MoMo merchant number'], ['bank', 'Bank details']]
      .map(([k, l]) => `<label class="f">${l}<input id="bc-${k}" value="${esc(raw[k] || '')}" placeholder="${esc(k === 'name' || k === 'tagline' ? '' : (M.settings()[k] || ''))}" ${owner ? '' : 'disabled'}></label>`).join('')}</div>
    <label class="f">Terms on quotations<textarea id="bc-terms_quote" rows="2" ${owner ? '' : 'disabled'}>${esc(raw.terms_quote || '')}</textarea></label>
    <label class="f">Terms on proforma invoices<textarea id="bc-terms_proforma" rows="2" ${owner ? '' : 'disabled'}>${esc(raw.terms_proforma || '')}</textarea></label>
    ${owner ? '<button class="btn pri" data-act="st_events_brand">Save events brand details</button>' : ''}</div>`;
}
acts.st_events_brand = async () => {
  const b = {}; for (const k of ['name', 'tagline', 'phone', 'email', 'address', 'tin', 'om', 'momo', 'bank', 'terms_quote', 'terms_proforma']) b[k] = $('#bc-' + k).value.trim();
  if (!b.name) b.name = M.EVENTS_BRAND.name;
  try { await Y.saveBusinessSettings({ ...M.settings(), bailey: undefined, events_brand: b }); M.log('Changed events brand details'); toast('Saved'); render(); }
  catch (e) { toast(navigator.onLine ? e.message : 'Connect to the internet to save these details'); }
};

// ---------- staff ----------
function staff() {
  const list = S.all('staff').sort((a, b) => a.name.localeCompare(b.name));
  return `<div class="page-h"><h2>Staff</h2><div class="row" style="flex:none"><button class="btn" data-act="sf_cards">Print all ID cards</button><button class="btn pri" data-act="sf_edit" data-id="">+ Add staff</button></div></div>
    <div class="list">${list.map(s => `<button class="li" data-act="sf_edit" data-id="${s.id}">${s.photo ? `<img src="${s.photo}" alt="" style="width:40px;height:50px;object-fit:cover;border-radius:8px;flex:none">` : ''}<div class="grow"><b>${esc(s.name)}</b> <span class="mut small">${esc(s.staff_no || '')}</span> <span class="tag">${M.ROLES[s.role]}</span>${M.isEventsUnit(s.unit) ? ' <span class="tag gold">' + esc(M.brand('events').name) + '</span>' : ''}${!s.pin_hash ? ' <span class="tag">no login</span>' : ''}${s.active === false ? ' <span class="tag red">off</span>' : ''}${M.openShift(s.id) ? ' <span class="tag green">at work</span>' : ''}<br><span class="mut small">${s.shift_start ? 'Shift ' + esc(s.shift_start) : 'No shift time'}${s.phone ? ' · ' + esc(s.phone) : ''}</span></div><span class="mut">Edit ›</span></button>`).join('')}</div>
    <p class="mut small" style="margin-top:14px"><b>Owner / Manager:</b> everything. <b>Cashier:</b> sell, payments, bills. ${M.servesFood() ? '<b>Server:</b> take orders and send them; cannot take payment. ' : ''}${MOD.has('kitchen') || MOD.has('bar') ? '<b>Kitchen / Bar:</b> only their order screen.' : ''}</p>`;
}
let newPhoto;
acts.sf_edit = el => {
  const s = el.dataset.id ? S.get('staff', el.dataset.id) : null, meOwner = A.user.role === 'owner';
  newPhoto = undefined;
  const presetUnit = el.dataset.unit || (s && M.isEventsUnit(s.unit) ? 'events' : 'main'), presetRole = el.dataset.role || (s ? s.role : 'server');
  // cashiers (on the events page) can only add event staff
  const roles = M.roleList().filter(([k]) => (k !== 'owner' || meOwner || (s && s.role === 'owner')) && (M.isMgr(A.user) || M.isEventRole(k)));
  openModal(`${mhead(s ? 'Edit ' + esc(s.name) + (s.staff_no ? ' · ' + esc(s.staff_no) : '') : 'Add staff')}
    <div class="row" style="align-items:center;margin-bottom:12px"><div id="sf-ph" style="flex:none;width:72px;height:90px;border-radius:10px;background:var(--line) center/cover;${s && s.photo ? `background-image:url(${s.photo})` : ''}"></div>
      <div><label class="btn sm" style="display:inline-flex">${s && s.photo ? 'Change photo' : 'Add photo'}<input type="file" accept="image/*" capture="user" data-in="sf_photo" style="display:none"></label>
      <p class="mut small" style="margin:6px 0 0">${s && s.staff_no ? 'ID number ' + esc(s.staff_no) : 'An ID number is given when you save.'}</p></div></div>
    <div class="grid2"><label class="f">Full name (as on the ID card)<input id="sf-name" value="${esc(s ? s.name : '')}" autofocus></label>
    <label class="f">Role<select id="sf-role">${roles.map(([k, l]) => `<option value="${k}" ${presetRole === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    ${M.UNITS().length > 1 ? `<label class="f">Works for<select id="sf-unit">${M.UNITS().map(([k, n]) => `<option value="${k}" ${presetUnit === k ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>` : '<input type="hidden" id="sf-unit" value="main">'}
    <label class="f">${s ? (s.pin_hash ? 'New PIN (leave empty to keep)' : 'PIN (only if they will use the tills)') : 'PIN (4 to 6 numbers · not needed for event staff)'}<input id="sf-pin" type="password" inputmode="numeric" maxlength="6"></label>
    <label class="f">Skills / jobs they can do<input id="sf-skills" value="${esc(s ? s.skills || '' : '')}" placeholder="Waiter, cook, usher, decorator…"></label>
    <div class="row"><label class="f" style="margin:0">Pay rate (US$)<input id="sf-rate" type="number" inputmode="decimal" value="${s && s.pay_rate != null ? s.pay_rate : ''}"></label>
      <label class="f" style="margin:0">Per<select id="sf-per">${['event', 'day', 'hour', 'month'].map(u => `<option ${(s ? s.pay_unit : (M.isEventRole(presetRole) ? 'event' : 'month')) === u ? 'selected' : ''}>${u}</option>`).join('')}</select></label></div>
    ${MOD.has('commission') ? `<label class="f">Commission % on their services<input id="sf-comm" type="number" min="0" max="100" value="${s && s.commission_pct != null ? s.commission_pct : ''}" placeholder="e.g. 40"></label>` : ''}
    <label class="f">Shift starts (to see who is late)<input id="sf-shift" type="time" value="${esc(s ? s.shift_start || '' : '')}"></label>
    <label class="f">Phone<input id="sf-phone" type="tel" value="${esc(s ? s.phone || '' : '')}"></label>
    <label class="f">Status<select id="sf-active"><option value="1">Working here</option><option value="0" ${s && s.active === false ? 'selected' : ''}>Left / switched off</option></select></label></div>
    <div class="row"><button class="btn pri" data-act="sf_save" data-id="${s ? s.id : ''}">Save</button>${s ? `<button class="btn" data-act="sf_card" data-id="${s.id}">ID card</button>` : ''}</div>`);
};
inputs.sf_photo = async el => {
  const f = el.files && el.files[0]; if (!f) return;
  try { newPhoto = await readPhoto(f); const b = $('#sf-ph'); if (b) b.style.backgroundImage = `url(${newPhoto})`; } catch (e) { toast(e.message); }
};
acts.sf_card = el => showCard(el.dataset.id);
acts.sf_cards = () => { const L = S.all('staff', x => x.active !== false).sort((a, b) => (a.staff_no || '').localeCompare(b.staff_no || '')); if (!L.length) return toast('No staff yet'); cardPdf(L, 'a4').catch(e => toast(e.message)); };
acts.sf_save = async el => {
  const s = el.dataset.id ? S.get('staff', el.dataset.id) : null;
  const name = $('#sf-name').value.trim(), role = $('#sf-role').value, pin = $('#sf-pin').value.trim(), active = $('#sf-active').value === '1';
  if (!name) return toast('Enter the name');
  const needPin = !s && !M.isEventRole(role) || (s && !s.pin_hash && !M.isEventRole(role));
  if ((needPin || pin) && !/^\d{4,6}$/.test(pin)) return toast('The PIN must be 4 to 6 numbers' + (needPin ? ' (this role signs in to the tills)' : ''));
  if (role === 'event' && pin) return toast('Event staff do not sign in. Leave the PIN empty, or make them Event supervisor.');
  if (s && s.role === 'owner' && A.user.role !== 'owner') return toast('Only the owner can change the owner');
  const mgrs = S.all('staff', x => M.isMgr(x) && x.active !== false && (!s || x.id !== s.id));
  if (s && M.isMgr(s) && (!['owner', 'manager'].includes(role) || !active) && !mgrs.length) return toast('Keep at least one owner or manager');
  if (pin) for (const x of S.all('staff')) if ((!s || x.id !== s.id) && await M.checkPin(x, pin)) return toast('Choose a different PIN');
  const rate = $('#sf-rate').value;
  const row = Object.assign(s || {}, { name, role, active, shift_start: $('#sf-shift').value || null, phone: $('#sf-phone').value.trim() || null,
    unit: $('#sf-unit').value, skills: $('#sf-skills').value.trim() || null, pay_rate: rate === '' ? null : Number(rate), pay_unit: $('#sf-per').value }, $('#sf-comm') ? { commission_pct: $('#sf-comm').value === '' ? null : Math.min(100, Math.max(0, Number($('#sf-comm').value))) } : {}, pin ? await M.makePin(pin) : {}, newPhoto ? { photo: newPhoto } : {});
  ensureStaffNo(row);
  S.save('staff', row); M.log(s ? 'Changed staff details' : 'Added staff', name + ' (' + M.ROLES[role] + ') · ' + row.staff_no);
  render();
  if (s) { closeModal(); toast('Saved ' + name); } else { toast(name + ' added · ID ' + row.staff_no); showCard(row.id); }
};

// ---------- tables ----------
function tables() {
  const list = S.all('floor_tables').sort((a, b) => (a.area + a.name).localeCompare(b.area + b.name, undefined, { numeric: true }));
  const areas = [...new Set([...M.places(), ...list.map(t => t.area)])];
  return `<div class="page-h"><h2>Tables</h2><div class="row" style="flex:none;gap:8px"><button class="btn" data-act="tq_print" ${list.length ? '' : 'disabled'}>🖨 Print table numbers</button><button class="btn pri" data-act="tt_edit" data-id="">+ Add table</button></div></div>
    ${areas.filter(a => list.some(t => t.area === a)).map(a => `<div class="area-h"><h3>${esc(a)}</h3></div><div class="tgrid">${list.filter(t => t.area === a).map(t => `<button class="tbl" data-act="tt_edit" data-id="${t.id}"><b>${esc(t.name)}</b><span class="meta">${t.seats} seats · edit</span></button>`).join('')}</div>`).join('')}`;
}
acts.tt_edit = el => {
  const t = el.dataset.id ? S.get('floor_tables', el.dataset.id) : null;
  openModal(`${mhead(t ? 'Edit ' + esc(t.name) : 'Add table')}
    <div class="grid2"><label class="f">Table name<input id="tt-name" value="${esc(t ? t.name : '')}" placeholder="T9, VIP 1, Pool side…" autofocus></label>
    <label class="f">Area<select id="tt-area">${M.places().map(p => `<option ${(t ? t.area : 'Restaurant') === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
    <label class="f">Seats<input id="tt-seats" type="number" min="1" value="${t ? t.seats : 4}"></label>
    <label class="f">Shape on the floor map<select id="tt-shape"><option value="square">Square</option><option value="round" ${t && t.shape === 'round' ? 'selected' : ''}>Round</option></select></label></div>
    <div class="row"><button class="btn pri" data-act="tt_save" data-id="${t ? t.id : ''}">Save</button>${t ? `<button class="btn danger" data-act="tt_del" data-id="${t.id}">Remove</button>` : ''}</div>`);
};
acts.tt_save = el => {
  const t = el.dataset.id ? S.get('floor_tables', el.dataset.id) : null, name = $('#tt-name').value.trim();
  if (!name) return toast('Enter the table name');
  S.save('floor_tables', Object.assign(t || { x: 0, y: 0, w: 10, h: 10, shape: 'square' }, { name, area: $('#tt-area').value, seats: parseInt($('#tt-seats').value) || 4, shape: $('#tt-shape').value }));
  closeModal(); render();
};
acts.tt_del = async el => {
  const t = S.get('floor_tables', el.dataset.id);
  if (S.all('orders', o => o.status === 'open' && o.table_id === t.id).length) return toast('This table has an open bill');
  if (!(await ask('Remove ' + esc(t.name) + '?', 'The table will be removed from the floor.', 'Remove', true))) return;
  S.remove('floor_tables', t); render();
};

// ---------- menu ----------
let mArea = '';
let photoMode = false;
acts.mn_photos = () => { photoMode = !photoMode; render(); };
// Quick photo mode: every item as a big tile; tap a tile to take or choose its picture.
function photoGrid(items, cats) {
  const done = items.filter(m => m.image).length;
  return `<div class="info">Tap a box to take a photo with the camera or choose one from the gallery. It saves at once and shows on the online / QR menu. ${done} of ${items.length} ${esc(mArea.toLowerCase())} items have a photo.</div>
    ${[...cats, { id: null, name: 'Other' }].map(c => { const L = items.filter(m => c.id ? m.category_id === c.id : !cats.some(x => x.id === m.category_id)); return L.length ? `<div class="area-h"><h3>${esc(c.name)}</h3></div>
      <div class="pgrid">${L.map(m => `<label class="ptile" style="${m.image ? `background-image:url(${m.image})` : ''}"><input type="file" accept="image/*" data-in="mn_pic" data-id="${m.id}" style="display:none">
        ${m.image ? '' : '<span class="pcam">📷</span>'}<span class="pname">${esc(m.name)}</span>${m.image ? `<button class="pdel" data-act="mn_picdel" data-id="${m.id}" aria-label="Remove photo">✕</button>` : ''}</label>`).join('')}</div>` : ''; }).join('')}`;
}
inputs.mn_pic = async (el, ev) => {
  if (ev && ev.type !== 'change') return;
  const f = el.files[0], m = S.get('menu_items', el.dataset.id); if (!f || !m) return;
  try { m.image = await readPhoto(f, 320, 320, 0.7); S.save('menu_items', m); M.log('Added a menu photo', m.name); toast('Photo saved · ' + m.name); render(); } catch (e) { toast(e.message); }
};
acts.mn_picdel = async (el, ev) => {
  if (ev) { ev.preventDefault(); ev.stopPropagation(); }
  const m = S.get('menu_items', el.dataset.id);
  if (!(await ask('Remove the photo?', esc(m.name), 'Remove', true))) return;
  m.image = null; S.save('menu_items', m); render();
};
function menu() {
  if (!M.areas().includes(mArea)) mArea = M.areas()[0];
  const one = M.areas().length < 2;
  const cats = S.all('categories', c => one || c.area === mArea).sort((a, b) => (a.sort || 0) - (b.sort || 0));
  const items = S.all('menu_items', m => one || m.area === mArea).sort((a, b) => (a.sort || 0) - (b.sort || 0));
  return `<div class="page-h"><div class="chips">${(M.areas().length > 1 ? M.areas() : []).map(a => `<button class="chip${mArea === a ? ' on' : ''}" data-act="mn_area" data-v="${a}">${a}</button>`).join('')}</div>
    <div class="row" style="flex:none"><button class="btn${photoMode ? ' go' : ''}" data-act="mn_photos">${photoMode ? '✓ Done' : '📷 Add photos'}</button><button class="btn" data-act="mn_cat" data-id="">+ Category</button><button class="btn pri" data-act="mn_edit" data-id="">+ Item</button></div></div>
    ${photoMode ? photoGrid(items, cats) : cats.map(c => `<div class="area-h"><h3>${esc(c.name)}</h3><button class="btn sm ghost" data-act="mn_cat" data-id="${c.id}">Rename</button></div>
      <div class="list">${items.filter(m => m.category_id === c.id).map(m => `<button class="li" data-act="mn_edit" data-id="${m.id}">${m.image ? `<span class="mph sm" style="background-image:url(${m.image})"></span>` : ''}<div class="grow"><b>${esc(m.name)}</b>${m.active === false ? ' <span class="tag red">hidden</span>' : ''}<br><span class="mut small">${m.station === 'bar' && MOD.has('bar') ? 'Goes to the bar' : m.station === 'kitchen' && MOD.has('kitchen') ? 'Goes to the kitchen' : M.servesFood() ? 'Not sent' : esc(c.name)}${m.special ? ' · special ' + money(m.special.price, m.currency) + ' ' + esc(m.special.from) + '–' + esc(m.special.to) : ''}${m.cost != null && Number(m.price) ? (M.servesFood() ? ' · food cost ' : ' · cost ') + Math.round(m.cost / m.price * 100) + '%' : ''}${m.online === false ? ' · not online' : ''}</span></div><b class="num">${money(m.price, m.currency)}</b></button>`).join('') || '<p class="mut small">No items</p>'}</div>`).join('')}
    ${!photoMode && items.filter(m => !cats.some(c => c.id === m.category_id)).length ? `<div class="area-h"><h3>Other</h3></div><div class="list">${items.filter(m => !cats.some(c => c.id === m.category_id)).map(m => `<button class="li" data-act="mn_edit" data-id="${m.id}"><div class="grow"><b>${esc(m.name)}</b></div><b class="num">${money(m.price, m.currency)}</b></button>`).join('')}</div>` : ''}`;
}
acts.mn_area = el => { mArea = el.dataset.v; render(); };
acts.mn_cat = el => {
  const c = el.dataset.id ? S.get('categories', el.dataset.id) : null;
  openModal(`${mhead(c ? 'Rename category' : 'New category')}<label class="f">Name<input id="mc-name" value="${esc(c ? c.name : '')}" autofocus data-enter="mn_catsave" data-id="${c ? c.id : ''}"></label><button class="btn pri block" data-act="mn_catsave" data-id="${c ? c.id : ''}">Save</button>`);
};
acts.mn_catsave = el => {
  const c = el.dataset.id ? S.get('categories', el.dataset.id) : null, name = $('#mc-name').value.trim(); if (!name) return;
  S.save('categories', Object.assign(c || { area: mArea, sort: S.all('categories').length }, { name })); closeModal(); render();
};
acts.mn_edit = el => {
  const m = el.dataset.id ? S.get('menu_items', el.dataset.id) : null;
  if (MOD.isRetail()) return productForm(m);
  const cats = S.all('categories').sort((a, b) => (a.area + a.sort).localeCompare(b.area + b.sort));
  const sp = (m && m.special) || {}, days = sp.days || [];
  mPhoto = m ? m.image || null : null;
  openModal(`${mhead(m ? 'Edit ' + esc(m.name) : MOD.itemsWord() === 'Products' ? 'New product' : 'New item')}
    <div class="row" style="align-items:flex-start;gap:14px"><div style="flex:none;text-align:center"><div id="mi-ph" class="mph" style="${mPhoto ? `background-image:url(${mPhoto})` : ''}">${mPhoto ? '' : '📷'}</div>
      <label class="btn sm" style="margin-top:6px">Photo<input type="file" accept="image/*" data-in="mi_photo" style="display:none"></label>${mPhoto ? '<button class="btn sm ghost" data-act="mi_nophoto">Remove</button>' : ''}</div>
    <div class="grow" style="flex:1"><label class="f">Name<input id="mi-name" value="${esc(m ? m.name : '')}" autofocus></label>
    <label class="f">Short description (shown on the online menu)<input id="mi-desc" value="${esc(m ? m.description || '' : '')}" placeholder="Grilled half chicken with fries and coleslaw"></label></div></div>
    <div class="grid2"><label class="f">Category<select id="mi-cat">${cats.map(c => `<option value="${c.id}" ${(m ? m.category_id : '') === c.id ? 'selected' : ''}>${M.areas().length > 1 ? esc(c.area) + ' · ' : ''}${esc(c.name)}</option>`).join('')}</select></label>
    <label class="f">Price<input id="mi-price" type="number" inputmode="decimal" min="0" step="0.01" value="${m ? m.price : ''}" data-in="mi_cost"></label>
    <label class="f">Currency<select id="mi-cur" data-in="mi_cost"><option value="USD">US$</option><option value="LRD" ${m && m.currency === 'LRD' ? 'selected' : ''}>L$</option></select></label>
    ${MOD.has('barcode') ? `<label class="f">Barcode (scan or type)<input id="mi-bc" value="${esc(m ? m.barcode || '' : '')}" autocomplete="off"></label>` : ''}
    ${!(MOD.has('kitchen') || MOD.has('bar')) ? '<input type="hidden" id="mi-st" value="none">' : ''}<label class="f" ${MOD.has('kitchen') || MOD.has('bar') ? '' : 'hidden'}>Send to<select id="mi-st${MOD.has('kitchen') || MOD.has('bar') ? '' : '-x'}">${(() => { const st = m ? m.station : mArea === 'Drinks' ? 'bar' : mArea === 'Rooms' ? 'none' : 'kitchen'; return [['kitchen', 'Kitchen (food)'], ['bar', 'Bar (drinks)'], ['none', 'Nowhere (rooms, services)']].map(([v, l]) => `<option value="${v}" ${st === v ? 'selected' : ''}>${l}</option>`).join(''); })()}</select></label>
    <label class="f">Show on the menu<select id="mi-act"><option value="1">Yes</option><option value="0" ${m && m.active === false ? 'selected' : ''}>No, hide it</option></select></label>
    <label class="f" ${MOD.has('online') ? '' : 'hidden'}>On the online / QR menu<select id="mi-on"><option value="1">Yes</option><option value="0" ${m && m.online === false ? 'selected' : ''}>No</option></select></label></div>
    <details class="card" style="padding:10px 14px;margin-bottom:12px" ${sp.price != null && sp.price !== '' ? 'open' : ''}><summary><b>Special price / happy hour</b> <span class="mut small">e.g. drinks $2 from 4 to 7 PM</span></summary>
      <div class="grid2" style="margin-top:10px"><label class="f">Special price<input id="sp-price" type="number" inputmode="decimal" value="${sp.price ?? ''}" placeholder="Empty = no special"></label>
      <label class="f">From<input id="sp-from" type="time" value="${esc(sp.from || '16:00')}"></label><label class="f">To<input id="sp-to" type="time" value="${esc(sp.to || '19:00')}"></label></div>
      <div class="chips" style="flex-wrap:wrap">${M.DAYS.map((d, i) => `<label class="chip${!days.length || days.includes(i) ? ' on' : ''}"><input type="checkbox" class="sp-day" value="${i}" ${!days.length || days.includes(i) ? 'checked' : ''} style="display:none" data-in="sp_day">${d}</label>`).join('')}</div></details>
    <details class="card" style="padding:10px 14px;margin-bottom:12px" ${hasOpts(m) ? 'open' : ''}><summary><b>Choices and extras</b> <span class="mut small">chicken or fish, extra pepper…</span></summary>
      <label class="f" style="margin-top:8px">One group per line. A price after + is added to the item.<textarea id="mi-opts" rows="3" placeholder="Choose: Chicken, Fish +1, Beef&#10;Extras: Extra pepper +0.25, No onion, Plantain +1">${esc(optsText(m))}</textarea></label></details>
    <details class="card" style="padding:10px 14px;margin-bottom:12px;${MOD.has('kitchen') || MOD.has('bar') ? '' : 'display:none'}" ${m && (m.recipe || []).length ? 'open' : ''}><summary><b>Recipe & food cost</b> <span class="mut small">ingredients taken out of stock for each one sold</span></summary>
      <div id="mi-rec" style="margin-top:10px">${((m && m.recipe) || []).map(recRow).join('')}</div>
      <button class="btn sm" data-act="mi_recadd">+ Ingredient</button>
      <p class="mut small" id="mi-costline" style="margin:10px 0 0"></p></details>
    <button class="btn pri block" data-act="mn_save" data-id="${m ? m.id : ''}">Save</button>`, { wide: true });
  costLine();
};
let mPhoto = null;
const stockList = () => S.all('stock_items', s => s.active !== false).sort((a, b) => a.name.localeCompare(b.name));
const recRow = r => `<div class="row rec" style="margin-bottom:8px"><select class="rec-i" data-in="mi_cost"><option value="">Choose…</option>${stockList().map(s => `<option value="${s.id}" ${r.stock_item_id === s.id ? 'selected' : ''}>${esc(s.name)} (${esc(s.unit)})</option>`).join('')}</select>
  <input class="rec-q" type="number" inputmode="decimal" step="any" value="${r.qty ?? ''}" placeholder="How much" style="flex:none;width:110px" data-in="mi_cost"><button class="btn sm ghost" style="flex:none" data-act="mi_recrm">✕</button></div>`;
acts.mi_recadd = () => { if (!stockList().length) return toast('Add stock items first (Stock → + Stock item)'); $('#mi-rec').insertAdjacentHTML('beforeend', recRow({})); };
acts.mi_recrm = el => { el.closest('.rec').remove(); costLine(); };
inputs.mi_cost = () => costLine();
inputs.sp_day = el => el.parentElement.classList.toggle('on', el.checked);
const readRecipe = () => [...document.querySelectorAll('#mi-rec .rec')].map(r => ({ stock_item_id: r.querySelector('.rec-i').value, qty: parseFloat(r.querySelector('.rec-q').value) })).filter(r => r.stock_item_id && r.qty > 0);
function costLine() {
  const el = $('#mi-costline'); if (!el) return;
  const rec = readRecipe(), cur = $('#mi-cur').value, price = parseFloat($('#mi-price').value) || 0;
  if (!rec.length) { el.textContent = 'No ingredients yet. Add them to see the food cost and profit per plate.'; return; }
  const c = recipeCost(rec, cur), pct = price ? c.cost / price * 100 : 0;
  el.innerHTML = `Cost per plate <b>${money(c.cost, cur)}</b> · profit <b>${money(price - c.cost, cur)}</b> · food cost <b style="color:${pct > 40 ? 'var(--flame-d)' : 'var(--pay)'}">${pct.toFixed(0)}%</b>${c.known ? '' : ' · <span style="color:var(--flame-d)">some ingredients have no cost yet</span>'}`;
}
inputs.mi_photo = async el => {
  const f = el.files[0]; if (!f) return;
  try { mPhoto = await readPhoto(f, 320, 320, 0.7); const ph = $('#mi-ph'); ph.style.backgroundImage = `url(${mPhoto})`; ph.textContent = ''; } catch (e) { toast(e.message); }
};
acts.mi_nophoto = () => { mPhoto = null; const ph = $('#mi-ph'); ph.style.backgroundImage = ''; ph.textContent = '📷'; };
acts.mn_save = el => {
  const m = el.dataset.id ? S.get('menu_items', el.dataset.id) : null, name = $('#mi-name').value.trim(), price = parseFloat($('#mi-price').value);
  if (!name || isNaN(price) || price < 0) return toast('Enter the name and price');
  const cat = S.get('categories', $('#mi-cat').value), cur = $('#mi-cur').value;
  const spp = $('#sp-price').value, days = [...document.querySelectorAll('.sp-day')].filter(x => x.checked).map(x => Number(x.value));
  const special = spp === '' ? null : { price: Number(spp), from: $('#sp-from').value || '00:00', to: $('#sp-to').value || '23:59', days: days.length === 7 ? [] : days };
  const recipe = readRecipe(), cost = recipe.length ? Math.round(recipeCost(recipe, cur).cost * 100) / 100 : null;
  const old = m ? money(m.price, m.currency) : '';
  const row = S.save('menu_items', Object.assign(m || { sort: S.all('menu_items').length, options: [] }, { name, price, currency: cur, category_id: cat ? cat.id : null, area: cat ? cat.area : mArea, station: $('#mi-st').value, active: $('#mi-act').value === '1',
    online: $('#mi-on').value === '1', barcode: $('#mi-bc') ? $('#mi-bc').value.trim() || null : (m ? m.barcode || null : null), description: $('#mi-desc').value.trim() || null, image: mPhoto, special, recipe, cost, options: $('#mi-opts') ? parseOpts($('#mi-opts').value) : (m ? m.options || [] : []) }));
  M.log(m ? 'Changed a menu item' : 'Added a menu item', name + ' · ' + (old && old !== money(row.price, row.currency) ? old + ' → ' : '') + money(row.price, row.currency) + (special ? ' · special ' + money(special.price, cur) + ' ' + special.from + '–' + special.to : ''));
  closeModal(); render();
};

// ---------- device & sync ----------
function device() {
  const d = S.meta.device || {}, acc = S.meta.account || {}, st = Y.status, errs = S.meta.syncErrors || [];
  return `${liteCard()}<div class="card" style="max-width:720px;margin-bottom:16px"><h2>This device</h2>
    <p><b>${esc(d.name)}</b> · code <b>${esc(d.code)}</b> (receipt numbers start with ${esc(d.code)}-)<br><span class="mut small">Signed in as ${esc(acc.email || '')} (${acc.role === 'owner' ? 'owner login' : 'staff devices login'})</span></p>
    <p class="mut small">${st.online ? 'Online' : 'Offline'} · ${S.pendingCount()} change(s) waiting to upload · last sync ${st.last ? dtm(st.last) : 'not yet'}</p>
    ${st.error ? `<div class="warnbox">${esc(st.error)}</div>` : ''}
    ${S.meta.dbUpdate ? `<div class="warnbox"><b>Database update needed.</b> This version needs a small update to the database. Nothing is lost: the records wait on this device. Please tell ${esc(APP.name)} support. When they have updated it, tap Sync now.<br><span class="small">${esc(S.meta.dbUpdate.msg || '')}</span></div>` : ''}
    <div class="row"><button class="btn" data-act="dv_sync">Sync now</button><button class="btn danger" data-act="dv_signout">Sign this device out</button></div></div>
    ${acc.role === 'owner' ? `<div class="card" style="max-width:720px;margin-bottom:16px"><h2>Staff devices login</h2>
      <p class="mut small">Staff phones and tablets sign in with a separate login, so the owner's password stays private. Type an email for the staff devices here and allow it. Then, on each staff device, choose “Create your login” with that email (once), and sign in.</p>
      <div class="row"><label class="f" style="margin:0">Login email<input id="dv-email" type="email" value="" placeholder="e.g. shop.devices@gmail.com"></label></div>
      <div class="row" style="margin-top:10px"><button class="btn go" data-act="dv_allow">Allow this login</button><button class="btn danger" data-act="dv_block">Block this login</button></div></div>` : ''}
    <div class="card" style="max-width:720px" id="dv-list"><h2>Devices</h2>${devLimitLine()}<div class="list" style="margin-top:10px">${S.all('devices').map(x => `<div class="li"><div class="grow"><b>${esc(x.name)}</b> <span class="tag">${esc(x.code)}</span>${x.id === d.id ? ' <span class="tag blue">this device</span>' : ''}</div>${x.id !== d.id && M.isMgr(A.user) ? `<button class="btn sm" data-act="dv_remove" data-id="${x.id}">Remove</button>` : ''}</div>`).join('')}</div>
    ${errs.length ? `<h3 style="margin-top:14px">Upload problems</h3><p class="mut small">${errs.slice(-5).map(e => esc(dtm(e.at) + ' · ' + e.table + ' · ' + e.msg)).join('<br>')}</p>` : ''}</div>`;
}
function devLimitLine() {
  const lim = MOD.deviceLimit(), n = S.all('devices').length;
  if (lim == null) return '';
  return `<p class="mut small" style="margin:4px 0 0">${n} of ${lim} allowed by your plan are in use. Remove a device you no longer use (a lost or broken phone) to free its place. Its sales stay in your records.${MOD.deviceOver() ? ' <b>This device is over the limit.</b>' : ''}</p>`;
}
acts.dv_remove = async el => {
  const x = S.get('devices', el.dataset.id); if (!x) return;
  if (!(await ask('Remove ' + x.name + '?', 'It can no longer be used until it is set up again. Its sales and records stay.', 'Remove', true))) return;
  S.remove('devices', x); M.log('Removed a device', x.name + ' (' + x.code + ')'); toast(x.name + ' removed'); render();
};
acts.dv_sync = async () => { await Y.run(true); toast(Y.status.error ? 'Sync problem: ' + Y.status.error : 'Up to date'); render(); };
acts.dv_allow = async () => {
  try {
    const r = await Y.rpc('add_device_account', { device_email: $('#dv-email').value.trim() });
    toast(r === 'invited' ? 'Allowed. On each staff device choose "Create your login" with this email.' : r === 'already' ? 'This login is already allowed.' : 'Allowed. Staff devices can now sign in with it.');
  } catch (e) { toast(e.message); }
};
acts.dv_block = async () => { if (!(await ask('Block this login?', 'Every device signed in with it stops syncing straight away.', 'Block', true))) return; try { await Y.rpc('remove_device_account', { device_email: $('#dv-email').value.trim() }); toast('Blocked'); } catch (e) { toast(e.message); } };
acts.dv_signout = async () => {
  if (S.pendingCount()) return toast('Some changes have not uploaded yet. Connect to the internet and sync first.');
  if (!(await ask('Sign this device out?', 'The data is removed from this device (it stays safe online). You will need the login email and password to use it again.', 'Sign out', true))) return;
  await Y.signOut(); await S.wipe(); try { localStorage.removeItem('bd-user'); } catch (e) {}
  location.reload();
};

// ---------- backup ----------
acts.st_backup = async () => { await downloadBackup(); render(); };
