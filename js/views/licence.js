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

const PLANS = ['Starter', 'Business', 'Pro'];
// The Play Store version (the Android app) must not sell or point to other ways of paying inside the app
// (Google Play payments policy), so there it only shows the licence status. Renewing happens outside the app.
export const storeApp = () => { try { return localStorage.getItem('bd-store') === 'play'; } catch (e) { return false; } };
export function detectStore() {
  try { if (/[?&]src=play\b/.test(location.search) || document.referrer.startsWith('android-app://')) localStorage.setItem('bd-store', 'play'); } catch (e) {}
}
const fmtD = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '—';
const STATE = { trial: ['Free trial', 'blue'], paid: ['Paid', 'green'], grace: ['Ended: grace days', 'gold'], readonly: ['Read-only', 'red'], suspended: ['Suspended', 'red'] };

// Which taps still work when the licence is read-only: moving around, looking, printing and renewing.
const LOOK = /^(sh_|lc_|dl_|rec_|bk_|st_backup$|mclose$|_askyes$|tb_order$|rm_stay$|rm_gallery$|tx_open$|hk_open$|rv_list$|od_sheet$|od_area$|od_cat$|od_back$)|_(tab|m|y|mode|per|place|pdf|open|q|back|list|rcpt|slip|print|share|sync)$/;
export function allowTap(act) {
  if (!A.user || !MOD.licence().readOnly || LOOK.test(act)) return true;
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
  if (L.soon && M.isMgr(A.user)) return `<div class="lcbar">${L.state === 'trial' ? 'Free trial' : 'Licence'} ends ${L.days === 0 ? 'today' : 'in ' + L.days + ' day' + (L.days === 1 ? '' : 's')} (${fmtD(L.until)}).${go}</div>`;
  return '';
}

export function vLicence() {
  const L = MOD.licence(), info = L.info || {}, prices = info.prices || {}, d = info.discount || {};
  const pend = (info.payments || []).filter(p => p.status === 'pending');
  const [label, tone] = STATE[L.state] || ['', ''];
  const plan = (k, p) => `<div class="card plan${L.plan === k ? ' on' : ''}"><h3>${k}</h3>
      <div class="num" style="font-size:26px;font-weight:800">${usd(p.monthly)}<span class="mut small"> a month</span></div>
      ${Number(p.monthly) < Number(p.base) ? `<span class="mut small"><s>${usd(p.base)}</s> · ${esc(d.pct)}% off</span>` : '<span class="mut small">&nbsp;</span>'}
      <div class="mut small" style="margin:6px 0 10px">or ${usd(p.annual)} a year (12 months for the price of 10)</div>
      <button class="btn ${L.plan === k ? 'go' : ''} block" data-act="lc_pay" data-v="${k}">${L.plan === k ? 'Renew' : 'Choose ' + k}</button></div>`;
  return `<div class="page-h"><div><h1>Licence</h1><span class="mut small">${esc(M.bizName())}</span></div></div>
    <div class="grid2" style="gap:12px;margin-bottom:14px"><div class="card"><span class="td-lab">Status</span><div style="margin:6px 0"><span class="tag ${tone}" id="lc-state">${label}</span></div>
      <span class="mut small">${L.plan ? 'Plan: <b>' + esc(L.plan) + '</b>' + (L.plan !== 'Trial' ? ' · ' + (L.billing === 'annual' ? 'yearly' : 'monthly') : '') + ' · ' : ''}${L.until ? (L.days >= 0 ? 'until ' : 'ended ') + fmtD(L.until) : 'no end date'}</span></div>
      <div class="card"><span class="td-lab">${L.days != null && L.days >= 0 ? 'Days left' : L.state === 'grace' ? 'Days before read-only' : 'Days left'}</span><div class="num" style="font-size:28px;font-weight:800" id="lc-days">${L.days == null ? '—' : L.days >= 0 ? L.days : L.state === 'grace' ? L.graceLeft : 0}</div>
      <span class="mut small">${storeApp() ? '' : d.pct ? `Your discount: ${esc(d.pct)}% (${esc(d.why)})` : 'Founding clients and owners of 3 or more businesses get a discount.'}</span></div></div>
    ${storeApp() ? `<div class="info" id="lc-store" style="margin-bottom:14px">Your licence is looked after in your ${esc(APP.name)} account, outside this app. Your records are safe whatever happens to the licence.</div>` : ''}
    ${pend.length ? `<div class="info" style="margin-bottom:14px">Payment waiting to be confirmed: ${pend.map(p => `${esc(p.method)} ${usd(p.amount_usd)} (ID ${esc(p.ref)})`).join(', ')}. ${esc(APP.name)} confirms it, usually the same day.</div>` : ''}
    ${storeApp() ? '' : Object.keys(prices).length ? `<div class="plans">${PLANS.filter(k => prices[k]).map(k => plan(k, prices[k])).join('')}</div>` : '<div class="info">Connect to the internet to see the prices.</div>'}
    <div class="grid2" style="gap:14px;margin-top:14px;align-items:start">
      ${storeApp() ? '' : `<div class="card"><h2 style="margin-top:0">Bring a friend, get a free month</h2><p>Your code: <b class="num" style="font-size:20px;letter-spacing:2px" id="lc-ref">${esc(info.ref_code || '—')}</b></p>
        <p class="mut small">When a business you bring to ${esc(APP.name)} gives this code and pays, you get ${esc(info.referral_months || 1)} month${Number(info.referral_months) === 1 || !info.referral_months ? '' : 's'} free.</p>
        ${info.ref_code ? '<button class="btn go" data-act="dl_share">Send my code on WhatsApp</button>' : ''}</div>`}
      <div class="card"><h2 style="margin-top:0">Payments</h2><div class="list">${(info.payments || []).map(p => `<div class="li"><div class="grow"><b>${p.kind === 'referral' ? 'Free month (referral)' : esc(p.plan || '') + ' · ' + (p.billing === 'annual' ? '12 months' : '1 month')}</b><br><span class="mut small">${esc(String(p.created_at).slice(0, 10))}${p.method ? ' · ' + esc(p.method) + ' ' + esc(p.ref || '') : ''}${p.note ? ' · ' + esc(p.note) : ''}</span></div>
        <span style="text-align:right">${p.amount_usd ? '<b class="num">' + usd(p.amount_usd) + '</b><br>' : ''}<span class="tag ${p.status === 'confirmed' ? 'green' : p.status === 'rejected' ? 'red' : 'gold'}">${p.status === 'confirmed' ? 'confirmed' : p.status === 'rejected' ? 'not received' : 'waiting'}</span></span></div>`).join('') || '<p class="mut small">No payments yet.</p>'}</div></div></div>
    <p class="mut small" style="margin-top:14px">After the end date you have ${L.grace} days of grace. Then the app becomes read-only until the licence is renewed: your records stay safe and you can still look at them.</p>`;
}

let pay = null;
acts.lc_pay = el => { if (storeApp()) return; pay = { plan: el.dataset.v, billing: MOD.licence().billing === 'annual' ? 'annual' : 'monthly', method: 'Orange Money' }; drawPay(); };
function drawPay() {
  const info = MOD.licence().info || {}, p = (info.prices || {})[pay.plan] || {}, amt = Number(pay.billing === 'annual' ? p.annual : p.monthly) || 0, r = M.rate();
  const num = pay.method === 'Orange Money' ? info.orange : info.mtn;
  openModal(`${mhead('Renew · ' + esc(pay.plan))}
    <div class="seg" style="margin-bottom:12px">${[['monthly', '1 month'], ['annual', '12 months (pay 10)']].map(([k, l]) => `<button class="${pay.billing === k ? 'on' : ''}" data-act="lc_bill" data-v="${k}">${l}</button>`).join('')}</div>
    <div class="due"><div><small>To pay</small><strong class="num" id="lc-amt">${usd(amt)}</strong></div><div style="text-align:right"><small>or in L$ (today's rate)</small><b>${lrd(Math.ceil(amt * r))}</b></div></div>
    <div class="chips" style="margin:12px 0">${['Orange Money', 'MTN MoMo'].map(m => `<button class="chip${pay.method === m ? ' on' : ''}" data-act="lc_meth" data-v="${m}">${m}</button>`).join('')}</div>
    <ol style="margin:0 0 12px;padding-left:20px"><li>Send <b>${usd(amt)}</b> (or ${lrd(Math.ceil(amt * r))}) by ${esc(pay.method)} to <b>${esc(num || '[number not set yet]')}</b>${info.pay_name ? ' (' + esc(info.pay_name) + ')' : ''}.</li><li>Type the transaction ID from the payment message below.</li><li>${esc(APP.name)} checks it and your licence is extended.</li></ol>
    <div class="grid2"><label class="f">Transaction ID<input id="lc-ref-in" placeholder="e.g. MP241207.1530.A12345" autofocus></label><label class="f">Phone that paid<input id="lc-phone" type="tel"></label></div>
    <button class="btn go block lg" data-act="lc_send">I have paid: send for checking</button>`);
}
acts.lc_bill = el => { pay.billing = el.dataset.v; keepPay(); drawPay(); restorePay(); };
acts.lc_meth = el => { pay.method = el.dataset.v; keepPay(); drawPay(); restorePay(); };
const keepPay = () => { pay.ref = ($('#lc-ref-in') || {}).value || pay.ref; pay.phone = ($('#lc-phone') || {}).value || pay.phone; };
const restorePay = () => { if (pay.ref) $('#lc-ref-in').value = pay.ref; if (pay.phone) $('#lc-phone').value = pay.phone; };
acts.lc_send = async () => {
  const ref = $('#lc-ref-in').value.trim();
  if (ref.length < 5) return toast('Type the transaction ID from the payment message');
  if (!navigator.onLine) return toast('Connect to the internet to send the payment');
  try {
    await Y.rpc('request_renewal', { p_plan: pay.plan, p_billing: pay.billing, p_method: pay.method, p_ref: ref, p_phone: $('#lc-phone').value.trim() });
    await Y.licenceInfo(); M.log('Sent a licence payment', `${pay.plan} · ${pay.billing} · ${pay.method} ${ref}`);
    closeModal(); toast('Sent. You will see it confirmed here.'); render();
  } catch (e) { toast(e.message); }
};
acts.lc_reload = async () => { await Y.run(); render(); };
