// Licence: plan, days left, renewal with Orange Money or MTN MoMo (the product owner confirms it),
// past payments, discounts and the referral code. When the licence is read-only, people can still
// look at everything but cannot sell or change anything (the database refuses it too).
import * as S from '../store.js';
import * as M from '../model.js';
import * as MOD from '../modules.js';
import * as Y from '../sync.js';
import { $, esc, usd, lrd, toast } from '../util.js';
import { A, acts, render, openModal, closeModal, mhead } from '../ui.js';
import { APP } from '../config.js';

// The Play Store version (the Android app) must not sell or point to other ways of paying inside the app
// (Google Play payments policy), so there it only shows the licence status. Renewing happens outside the app.
export const storeApp = () => { try { return localStorage.getItem('bd-store') === 'play'; } catch (e) { return false; } };
export function detectStore() {
  try { if (/[?&]src=play\b/.test(location.search) || document.referrer.startsWith('android-app://')) localStorage.setItem('bd-store', 'play'); } catch (e) {}
}
const fmtD = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '—';
const STATE = { trial: ['Free trial', 'blue'], paid: ['Paid', 'green'], grace: ['Ended: grace days', 'gold'], readonly: ['Read-only', 'red'], suspended: ['Suspended', 'red'] };

// Which taps still work when the licence is read-only: moving around, looking, printing and renewing.
const LOOK = /^(sh_|lc_|dl_|rec_|bk_|lg_lang|lt_set$|st_backup$|mclose$|_askyes$|tb_order$|rm_stay$|rm_gallery$|tx_open$|hk_open$|rv_list$|od_sheet$|od_area$|od_cat$|od_back$)|_(tab|m|y|mode|per|place|pdf|open|q|back|list|rcpt|slip|print|share|sync)$/;
export function allowTap(act) {
  if (!A.user || LOOK.test(act)) return true;
  if (!MOD.licence().readOnly && MOD.deviceOver()) {
    if (act === 'dv_remove') return true;
    toast(`Your plan allows ${MOD.deviceLimit()} till${MOD.deviceLimit() === 1 ? '' : 's'} or phone${MOD.deviceLimit() === 1 ? '' : 's'}, and this one is extra.` + (M.isMgr(A.user) ? ' Remove an old device in Settings → Device & sync, or add an extra device in Licence.' : ' Ask the owner.'));
    return false;
  }
  if (!MOD.licence().readOnly) return true;
  toast(MOD.licence().state === 'suspended' ? `This business is suspended. Contact ${APP.name}.` : M.isMgr(A.user) ? 'The licence has ended. You can look at your records but not change them.' + (storeApp() ? '' : ' Open Licence to renew.') : 'The licence has ended. Ask the owner to renew it.');
  return false;
}

// The bar at the top of every screen when the licence needs attention.
export function licenceBar() {
  const L = MOD.licence(); if (!A.user) return '';
  const go = M.isMgr(A.user) ? ` <a href="#" data-act="sh_nav" data-v="licence">${storeApp() ? 'Licence details' : 'Renew now'}</a>` : ' Tell the owner.';
  if (L.state === 'readonly') return `<div class="lcbar bad" role="alert"><b>Read-only:</b> the licence ended on ${fmtD(L.until)}. You can look at your records, but not sell or change anything.${go}</div>`;
  if (L.state === 'suspended') return `<div class="lcbar bad" role="alert">This business is suspended. Contact ${esc(APP.name)}.</div>`;
  if (L.state === 'grace') return `<div class="lcbar warn" role="alert"><b>Licence ended on ${fmtD(L.until)}.</b> ${L.graceLeft} day${L.graceLeft === 1 ? '' : 's'} left before the app becomes read-only.${go}</div>`;
  if (MOD.deviceOver()) return `<div class="lcbar warn" role="alert"><b>This device is extra:</b> your plan allows ${MOD.deviceLimit()} till${MOD.deviceLimit() === 1 ? '' : 's'} or phone${MOD.deviceLimit() === 1 ? '' : 's'}. You can look, but not sell here.${M.isMgr(A.user) ? ` <a href="#" data-act="sh_nav" data-v="licence">Add a device</a> or <a href="#" data-act="sh_nav" data-v="settings" data-tab="device">remove an old one</a>` : ' Tell the owner.'}</div>`;
  if (L.soon && M.isMgr(A.user)) return `<div class="lcbar">${L.state === 'trial' ? 'Free trial' : 'Licence'} ends ${L.days === 0 ? 'today' : 'in ' + L.days + ' day' + (L.days === 1 ? '' : 's')} (${fmtD(L.until)}).${go}</div>`;
  return '';
}

// ---------- plans and add-ons ----------
// The part the owner tapped (with a lock) stays picked out for a minute, even if the screen redraws.
let want = null;
const wanted = () => want && Date.now() - want.at < 60000 ? want.f : null;
const r2 = v => Math.round(v * 100 + 1e-9) / 100;
const flab = f => (MOD.MODULES[f] || {}).label || f;
const devWord = n => n == null ? 'Tills and phones: no limit' : n === 1 ? '1 till or phone' : 'Up to ' + n + ' tills or phones';
// Parts this business type can use (the rest would not mean anything to it).
const mine = fs => (fs || []).filter(f => MOD.switched(f));
// Add-ons that matter to this business: extra devices, and those for parts its type uses.
const usefulAddons = () => MOD.addonList().filter(a => (a.on !== false && (Number(a.devices) > 0 || mine(a.features).length)) || MOD.myAddons()[a.key]);
// An add-on is "in" a plan when the plan has all the parts it gives (for this business).
const inPlan = (a, planKey) => { const f = mine(a.features); return !Number(a.devices) && f.length > 0 && f.every(x => (((MOD.plans()[planKey] || {}).features) || []).includes(x)); };
// Only what is not a gift is paid for (same as addons_minus in the database).
const monthOf = ad => { const g = MOD.giftAddons(); return MOD.addonList().reduce((t, a) => t + (Number(a.price) || 0) * Math.max(0, (Number(ad[a.key]) || 0) - (Number(g[a.key]) || 0)), 0); };
const pctOf = () => Number(((MOD.licence().info || {}).discount || {}).pct) || 0;
// Same sums as the database (licence_quote and addon_quote), so the client sees the right amount before paying.
function quote(planKey, billing, ad) {
  const base = Number((((MOD.licence().info || {}).prices || {})[planKey] || {}).base) || 0;
  return r2((base + monthOf(ad)) * (billing === 'annual' ? 10 : 1) * (100 - pctOf()) / 100);
}
function addonQuote(ad) {
  const L = MOD.licence(), days = Number((L.info || {}).addon_days) || 0;
  return { days, amount: r2(monthOf(ad) * (L.billing === 'annual' ? 10 / 12 : 1) * days / 30 * (100 - pctOf()) / 100) };
}
// Extra devices needed so every device in use keeps working on this plan.
function devicesNeeded(planKey) {
  const p = MOD.plans()[planKey] || {}; if (p.devices == null) return 0;
  const g = MOD.giftAddons(), free = MOD.addonList().reduce((t, a) => t + (Number(a.devices) || 0) * (Number(g[a.key]) || 0), 0);
  return Math.max(0, S.all('devices').length - Number(p.devices) - free);
}

function plansHtml(L, prices, d) {
  const P = MOD.plans(), names = MOD.PLAN_NAMES.filter(k => prices[k] && P[k]);
  return `<div class="plans">${names.map((k, i) => {
    const p = prices[k], prev = i ? P[names[i - 1]] : null, feats = mine(P[k].features).filter(f => !prev || !(prev.features || []).includes(f));
    const cur = L.plan === k, pop = k === 'Business';
    return `<div class="card plan${cur ? ' on' : ''}${pop ? ' pop' : ''}" data-plan="${k}">${pop && !cur ? '<span class="tag blue plan-tag">Most chosen</span>' : cur ? '<span class="tag green plan-tag">Your plan</span>' : ''}<h3>${k}</h3>
      <div class="num" style="font-size:26px;font-weight:800">${usd(p.monthly)}<span class="mut small"> a month</span></div>
      ${Number(p.monthly) < Number(p.base) ? `<span class="mut small"><s>${usd(p.base)}</s> · ${esc(d.pct)}% off</span>` : '<span class="mut small">&nbsp;</span>'}
      <div class="mut small" style="margin:6px 0 10px">or ${usd(p.annual)} a year (12 months for the price of 10)</div>
      <ul class="pl-list"><li class="dev">${devWord(P[k].devices)}</li>${i ? `<li class="all">Everything in ${esc(names[i - 1])}, plus:</li>` : MOD.ALWAYS.map(x => `<li>${esc(x)}</li>`).join('')}
        ${feats.map(f => `<li>${esc(flab(f))}</li>`).join('')}${i && !feats.length ? '<li class="mut">More tills and phones</li>' : ''}</ul>
      <button class="btn ${cur ? 'go' : pop ? 'pri' : ''} block" data-act="lc_pay" data-v="${k}">${cur ? 'Renew' : 'Choose ' + k}</button></div>`;
  }).join('')}</div>`;
}

function addonsHtml(L) {
  const list = usefulAddons(), have = MOD.myAddons(), trial = L.state === 'trial' || !L.plan || L.plan === 'Trial';
  if (!list.length) return '';
  return `<div class="card" id="lc-addons" style="margin-top:14px"><h2 style="margin-top:0">Add-ons</h2>
    <p class="mut small" style="margin-top:0">${trial ? 'Your free trial has everything. When you pay, choose a plan and add only what you need.' : 'Add one part without changing your plan. You pay only for the days left on your licence; after that it renews with your plan.'}</p>
    <div class="list">${list.map(a => {
      const f = mine(a.features), want = wanted() && f.includes(wanted()), inc = L.plan && inPlan(a, L.plan), n = Number(have[a.key]) || 0;
      const note = Number(a.devices) ? 'One more device can sell, each with its own receipt numbers.' : f.map(x => (MOD.MODULES[x] || {}).note || '').join(' ');
      const gift = Number(MOD.giftAddons()[a.key]) || 0;
      const st = inc ? '<span class="tag green">In your plan</span>' : gift ? `<span class="tag blue">🎁 Free gift${a.qty && gift > 1 ? ' × ' + gift : ''}</span>${n > gift ? ` <span class="tag green">${n - gift} added</span>` : ''}` : n ? `<span class="tag green">${a.qty ? n + ' added' : 'Added'}</span>` : '';
      return `<div class="li addon${want ? ' want' : ''}" data-addon="${esc(a.key)}"><div class="grow"><b>${esc(a.label)}</b> ${st}<br><span class="mut small">${esc(note)}</span></div>
        <span style="text-align:right;white-space:nowrap"><b class="num">${usd(a.price)}</b><span class="mut small"> /month${a.qty ? ' each' : ''}</span><br>
        ${storeApp() || inc || (n && !a.qty) ? '' : `<button class="btn sm ${want ? 'go' : ''}" data-act="lc_addon" data-v="${esc(a.key)}">${trial ? 'Choose when paying' : a.qty && n ? 'Add another' : 'Add'}</button>`}</span></div>`;
    }).join('')}</div></div>`;
}

function myPlanHtml(L) {
  const info = L.info || {}, have = MOD.myAddons(), lim = MOD.deviceLimit(), used = S.all('devices').length;
  const names = MOD.addonList().filter(a => have[a.key]).map(a => a.qty && have[a.key] > 1 ? have[a.key] + ' × ' + a.label : a.label);
  const trial = L.state === 'trial' || !L.plan || L.plan === 'Trial';
  return `<div class="card" id="lc-mine" style="margin-bottom:14px"><span class="td-lab">What you have</span>
    <div style="margin:6px 0 4px"><b>${trial ? 'Free trial: everything in Pro' : esc(L.plan) + ' plan'}</b>${names.length ? ' + ' + names.map(esc).join(', ') : ''}</div>
    <span class="mut small" id="lc-dev">Tills and phones: <b>${used}</b> in use${lim == null ? '' : ' of <b>' + lim + '</b> allowed'}${MOD.deviceOver() ? ' · <b style="color:var(--red,#b42318)">this device is over the limit</b>' : ''}</span>
    ${!trial && info.addons_month ? `<br><span class="mut small">Add-ons: ${usd(info.addons_month)} a month, paid with your plan.</span>` : ''}</div>`;
}

export function vLicence() {
  const L = MOD.licence(), info = L.info || {}, prices = info.prices || {}, d = info.discount || {};
  const pend = (info.payments || []).filter(p => p.status === 'pending');
  const [label, tone] = STATE[L.state] || ['', ''];
  if (A.want) { want = { f: A.want, at: Date.now() }; A.want = null; setTimeout(() => { const el = document.querySelector('.addon.want'); if (el) el.scrollIntoView({ block: 'center' }); }, 60); }
  return `<div class="page-h"><div><h1>Licence</h1><span class="mut small">${esc(M.bizName())}</span></div></div>
    <div class="grid2" style="gap:12px;margin-bottom:14px"><div class="card"><span class="td-lab">Status</span><div style="margin:6px 0"><span class="tag ${tone}" id="lc-state">${label}</span></div>
      <span class="mut small">${L.plan ? 'Plan: <b>' + esc(L.plan) + '</b>' + (L.plan !== 'Trial' ? ' · ' + (L.billing === 'annual' ? 'yearly' : 'monthly') : '') + ' · ' : ''}${L.until ? (L.days >= 0 ? 'until ' : 'ended ') + fmtD(L.until) : 'no end date'}</span></div>
      <div class="card"><span class="td-lab">${L.days != null && L.days >= 0 ? 'Days left' : L.state === 'grace' ? 'Days before read-only' : 'Days left'}</span><div class="num" style="font-size:28px;font-weight:800" id="lc-days">${L.days == null ? '—' : L.days >= 0 ? L.days : L.state === 'grace' ? L.graceLeft : 0}</div>
      <span class="mut small">${storeApp() ? '' : d.pct ? `Your discount: ${esc(d.pct)}% (${esc(d.why)})` : 'Founding clients and owners of 3 or more businesses get a discount.'}</span></div></div>
    ${(S.meta.business || {}).licence_code ? `<div class="card lic-card" id="lc-code"><div><span class="td-lab">Your licence code</span><div class="lic-v">${esc(S.meta.business.licence_code)}</div><span class="mut small">Quote it when you contact ${esc(APP.name)}.</span></div>${M.isMgr(A.user) ? '<button class="btn" data-act="lc_cert">Licence certificate (PDF)</button>' : ''}</div>` : ''}
    ${myPlanHtml(L)}
    ${storeApp() ? `<div class="info" id="lc-store" style="margin-bottom:14px">Your licence is looked after in your ${esc(APP.name)} account, outside this app. Your records are safe whatever happens to the licence.</div>` : ''}
    ${pend.length ? `<div class="info" style="margin-bottom:14px">Payment waiting to be confirmed: ${pend.map(p => `${esc(p.method)} ${usd(p.amount_usd)} (ID ${esc(p.ref)})`).join(', ')}. ${esc(APP.name)} confirms it, usually the same day.</div>` : ''}
    ${storeApp() ? '' : Object.keys(prices).length ? plansHtml(L, prices, d) : '<div class="info">Connect to the internet to see the prices.</div>'}
    ${storeApp() || !Object.keys(prices).length ? '' : addonsHtml(L)}
    <div class="grid2" style="gap:14px;margin-top:14px;align-items:start">
      ${storeApp() ? '' : `<div class="card"><h2 style="margin-top:0">Bring a friend, get a free month</h2><p>Your code: <b class="num" style="font-size:20px;letter-spacing:2px" id="lc-ref">${esc(info.ref_code || '—')}</b></p>
        <p class="mut small">When a business you bring to ${esc(APP.name)} gives this code and pays, you get ${esc(info.referral_months || 1)} month${Number(info.referral_months) === 1 || !info.referral_months ? '' : 's'} free.</p>
        ${info.ref_code ? '<button class="btn go" data-act="dl_share">Send my code on WhatsApp</button>' : ''}</div>`}
      <div class="card"><h2 style="margin-top:0">Payments</h2><div class="list">${(info.payments || []).map(p => `<div class="li"><div class="grow"><b>${p.kind === 'referral' ? 'Free month (referral)' : p.kind === 'addon' ? 'Add-on: ' + esc(addonNames(p.addons)) : esc(p.plan || '') + ' · ' + (p.billing === 'annual' ? '12 months' : '1 month') + (p.addons && Object.keys(p.addons).length ? ' + ' + esc(addonNames(p.addons)) : '')}</b><br><span class="mut small">${esc(String(p.created_at).slice(0, 10))}${p.method ? ' · ' + esc(p.method) + ' ' + esc(p.ref || '') : ''}${p.note ? ' · ' + esc(p.note) : ''}</span></div>
        <span style="text-align:right">${p.amount_usd ? '<b class="num">' + usd(p.amount_usd) + '</b><br>' : ''}<span class="tag ${p.status === 'confirmed' ? 'green' : p.status === 'rejected' ? 'red' : 'gold'}">${p.status === 'confirmed' ? 'confirmed' : p.status === 'rejected' ? 'not received' : 'waiting'}</span></span></div>`).join('') || '<p class="mut small">No payments yet.</p>'}</div></div></div>
    <p class="mut small" style="margin-top:14px">After the end date you have ${L.grace} days of grace. Then the app becomes read-only until the licence is renewed: your records stay safe and you can still look at them. If you change to a smaller plan, nothing is deleted: parts not in it are only hidden, and gift cards and points customers already have can still be used.</p>`;
}
acts.lc_cert = async () => {
  const b = S.meta.business || {}, L = MOD.licence();
  try {
    const { saveCertificate } = await import('../certificate.js');
    const f = await saveCertificate({ name: b.name, type: MOD.type().label, owner_email: b.owner_email, plan: L.plan || b.plan, billing: L.billing || b.billing, licence_until: L.until || b.licence_until, created_at: b.created_at, licence_code: b.licence_code, status: b.status },
      { name: APP.name, slogan: APP.slogan, email: APP.email });
    if (f) toast('Saved ' + f);
  } catch (e) { toast(e.message); }
};
const addonNames = ad => MOD.addonList().filter(a => (ad || {})[a.key]).map(a => a.qty && ad[a.key] > 1 ? ad[a.key] + ' × ' + a.label : a.label).join(', ');

// pay = { kind: 'renewal' | 'addon', plan, billing, method, ad: {key: qty} }
let pay = null;
acts.lc_pay = el => {
  if (storeApp()) return;
  const k = el.dataset.v, have = MOD.myAddons(), ad = {};
  // keep the add-ons the client has (unless the new plan already includes them), and enough extra devices for the devices in use
  const gift = MOD.giftAddons();
  for (const a of usefulAddons()) if (have[a.key] && !gift[a.key] && !inPlan(a, k) && !Number(a.devices)) ad[a.key] = 1;
  // extra devices: gifts are kept by themselves, so only the paid ones are counted here (plus the gifts, to show the full number)
  const dev = usefulAddons().find(a => Number(a.devices) > 0);
  if (dev) { const n = Math.ceil(devicesNeeded(k) / Number(dev.devices)) + (Number(gift[dev.key]) || 0); if (n) ad[dev.key] = n; }
  pay = { kind: 'renewal', plan: k, billing: MOD.licence().billing === 'annual' ? 'annual' : 'monthly', method: 'Orange Money', ad };
  drawPay();
};
acts.lc_addon = el => {
  if (storeApp()) return;
  const L = MOD.licence();
  if (L.state === 'trial' || !L.plan || L.plan === 'Trial') return toast('Your free trial already has everything. Choose this add-on when you pay for your plan.');
  if (L.state !== 'paid') return toast('Renew your licence first, and choose the add-on with it.');
  pay = { kind: 'addon', plan: L.plan, method: 'Orange Money', ad: { [el.dataset.v]: 1 } };
  drawPay();
};
function amountNow() {
  return pay.kind === 'addon' ? addonQuote(pay.ad).amount : quote(pay.plan, pay.billing, pay.ad);
}
function drawPay() {
  const info = MOD.licence().info || {}, amt = amountNow(), r = M.rate(), L = MOD.licence();
  const num = pay.method === 'Orange Money' ? info.orange : info.mtn;
  const extra = usefulAddons().filter(a => !inPlan(a, pay.plan) && !(MOD.giftAddons()[a.key] && !a.qty) && (pay.kind === 'renewal' || pay.ad[a.key] !== undefined));
  const need = pay.kind === 'renewal' ? devicesNeeded(pay.plan) : 0, base = Number(((info.prices || {})[pay.plan] || {}).base) || 0;
  const aq = pay.kind === 'addon' ? addonQuote(pay.ad) : null;
  openModal(`${mhead(pay.kind === 'addon' ? 'Add to your plan' : 'Renew · ' + esc(pay.plan))}
    ${pay.kind === 'renewal' ? `<div class="seg" style="margin-bottom:12px">${[['monthly', '1 month'], ['annual', '12 months (pay 10)']].map(([k, l]) => `<button class="${pay.billing === k ? 'on' : ''}" data-act="lc_bill" data-v="${k}">${l}</button>`).join('')}</div>` : ''}
    ${extra.length ? `<div class="lc-ads" id="lc-ads">${pay.kind === 'renewal' ? '<p class="mut small" style="margin:0 0 6px">Add-ons (optional)</p>' : ''}${extra.map(a => a.qty
      ? `<div class="li"><div class="grow"><b>${esc(a.label)}</b><br><span class="mut small">${usd(a.price)} a month each${Number(MOD.giftAddons()[a.key]) ? ' · ' + MOD.giftAddons()[a.key] + ' free (gift)' : ''}${need && Number(a.devices) ? ` · you use ${S.all('devices').length} devices, ${esc(pay.plan)} has ${(MOD.plans()[pay.plan] || {}).devices}` : ''}</span></div>
          <span class="qty"><button class="btn sm" data-act="lc_q" data-v="${esc(a.key)}" data-d="-1" aria-label="One less">−</button><b class="num" data-q="${esc(a.key)}">${Number(pay.ad[a.key]) || 0}</b><button class="btn sm" data-act="lc_q" data-v="${esc(a.key)}" data-d="1" aria-label="One more">+</button></span></div>`
      : `<label class="li" style="cursor:pointer"><input type="checkbox" data-act="lc_tick" data-v="${esc(a.key)}" ${pay.ad[a.key] ? 'checked' : ''} style="width:auto;margin-right:10px"><div class="grow"><b>${esc(a.label)}</b></div><span class="num">${usd(a.price)}<span class="mut small"> /month</span></span></label>`).join('')}</div>` : ''}
    ${pay.kind === 'renewal' && need && (Number(pay.ad.device) || 0) < need ? `<div class="warnbox">You use ${S.all('devices').length} tills or phones. With fewer, the newest ones stop selling until you remove some in Settings → Device & sync.</div>` : ''}
    <div class="due"><div><small>To pay${aq ? ' for the ' + aq.days + ' days left' : ''}</small><strong class="num" id="lc-amt">${usd(amt)}</strong></div><div style="text-align:right"><small>or in L$ (today's rate)</small><b>${lrd(Math.ceil(amt * r))}</b></div></div>
    <p class="mut small" id="lc-sum" style="margin:6px 0 0">${pay.kind === 'renewal' ? `${esc(pay.plan)} ${usd(base)}${monthOf(pay.ad) ? ' + add-ons ' + usd(monthOf(pay.ad)) : ''} a month${pay.billing === 'annual' ? ' × 10' : ''}${pctOf() ? ', less ' + pctOf() + '%' : ''}` : `${usd(monthOf(pay.ad))} a month, only for the days left until ${fmtD(L.until)}${pctOf() ? ', less ' + pctOf() + '%' : ''}. Then it renews with your plan.`}</p>
    <div class="chips" style="margin:12px 0">${['Orange Money', 'MTN MoMo'].map(m => `<button class="chip${pay.method === m ? ' on' : ''}" data-act="lc_meth" data-v="${m}">${m}</button>`).join('')}</div>
    <ol style="margin:0 0 12px;padding-left:20px"><li>Send <b>${usd(amt)}</b> (or ${lrd(Math.ceil(amt * r))}) by ${esc(pay.method)} to <b>${esc(num || '[number not set yet]')}</b>${info.pay_name ? ' (' + esc(info.pay_name) + ')' : ''}.</li><li>Type the transaction ID from the payment message below.</li><li>${esc(APP.name)} checks it and ${pay.kind === 'addon' ? 'switches it on' : 'your licence is extended'}.</li></ol>
    <div class="grid2"><label class="f">Transaction ID<input id="lc-ref-in" placeholder="e.g. MP241207.1530.A12345" autofocus></label><label class="f">Phone that paid<input id="lc-phone" type="tel"></label></div>
    <button class="btn go block lg" data-act="lc_send" ${amt > 0 ? '' : 'disabled'}>I have paid: send for checking</button>`);
}
const redraw = () => { keepPay(); drawPay(); restorePay(); };
acts.lc_bill = el => { pay.billing = el.dataset.v; redraw(); };
acts.lc_meth = el => { pay.method = el.dataset.v; redraw(); };
acts.lc_tick = el => { if (el.checked) pay.ad[el.dataset.v] = 1; else delete pay.ad[el.dataset.v]; redraw(); };
acts.lc_q = el => {
  const k = el.dataset.v, n = Math.max(pay.kind === 'addon' ? 1 : Number(MOD.giftAddons()[k]) || 0, Math.min(50, (Number(pay.ad[k]) || 0) + Number(el.dataset.d)));
  if (n) pay.ad[k] = n; else delete pay.ad[k];
  redraw();
};
const keepPay = () => { pay.ref = ($('#lc-ref-in') || {}).value || pay.ref; pay.phone = ($('#lc-phone') || {}).value || pay.phone; };
const restorePay = () => { if (pay.ref) $('#lc-ref-in').value = pay.ref; if (pay.phone) $('#lc-phone').value = pay.phone; };
acts.lc_send = async () => {
  const ref = $('#lc-ref-in').value.trim();
  if (ref.length < 5) return toast('Type the transaction ID from the payment message');
  if (!navigator.onLine) return toast('Connect to the internet to send the payment');
  try {
    if (pay.kind === 'addon') await Y.rpc('request_addon', { p_addons: pay.ad, p_method: pay.method, p_ref: ref, p_phone: $('#lc-phone').value.trim() });
    else await Y.rpc('request_renewal', { p_plan: pay.plan, p_billing: pay.billing, p_method: pay.method, p_ref: ref, p_phone: $('#lc-phone').value.trim(), p_addons: pay.ad });
    await Y.licenceInfo();
    M.log(pay.kind === 'addon' ? 'Sent an add-on payment' : 'Sent a licence payment', pay.kind === 'addon' ? `${addonNames(pay.ad)} · ${pay.method} ${ref}` : `${pay.plan} · ${pay.billing}${Object.keys(pay.ad).length ? ' · ' + addonNames(pay.ad) : ''} · ${pay.method} ${ref}`);
    closeModal(); toast('Sent. You will see it confirmed here.'); render();
  } catch (e) { toast(e.message); }
};
acts.lc_reload = async () => { await Y.run(); render(); };
