// Taking payment: cash in US$ or L$, Orange Money, MTN MoMo, card, bank — or several together.
import * as S from '../store.js';
import * as M from '../model.js';
import { $, esc, usd, lrd, money, nowIso, toast } from '../util.js';
import { A, acts, inputs, render, openModal, closeModal, mhead, approve } from '../ui.js';
import { receiptHtml, printReceipt, receiptSlipPdf, paper, setPaper } from '../print.js';
import { sendMenu } from '../send.js';
import { receiptA4 } from '../pdfkit.js';
import { redeem, unredeem } from './club.js';
import { stockForOrder } from './stock.js';
import { addPoints, custDatalist, fromLabel } from './customers.js';
import { shiftId, canCharge, shiftGate } from './shifts.js';
import * as MOD from '../modules.js';
import { localFirst, isLiberia } from '../country.js';
import { insurers } from './insurance.js';
import { findCard, canTake, leftOn, stateOf, masked, spendCards, giveBackUses, camBtn, expOf, maskedPlain } from './giftcards.js';

const METHODS = [
  { k: 'cash_usd', label: 'Cash US$', method: 'Cash', cur: 'USD' },
  { k: 'cash_lrd', label: 'Cash L$', method: 'Cash', cur: 'LRD' },
  { k: 'om', label: 'Orange Money', method: 'Orange Money' },
  { k: 'momo', label: 'MTN MoMo', method: 'MTN MoMo' },
  { k: 'card', label: 'Card', method: 'Card' },
  { k: 'bank', label: 'Bank', method: 'Bank transfer' },
  { k: 'account', label: 'On account', method: 'Account', cur: 'USD' },
  { k: 'ins', label: 'Insurance card', method: 'Insurance', cur: 'USD' },
  { k: 'gift', label: 'Gift card', method: 'Gift card' },
];
let P = null;   // { orderId, m, cur, list: [...] }

function state() {
  const o = S.get('orders', P.orderId), lines = M.orderLines(o.id), t = M.totals(o, lines);
  const paid = P.list.reduce((a, p) => a + (p.currency === 'LRD' ? p.amount / t.rate : p.amount), 0);
  const rem = t.exact - paid;
  const done = rem < 0.005 || rem * t.rate < 0.5;
  return { o, lines, t, rem: Math.max(0, rem), done };
}
const method = () => METHODS.find(x => x.k === P.m);
const curOf = () => method().cur || P.cur;
const dueIn = (s, cur) => cur === 'LRD' ? Math.round(s.rem * s.t.rate) : Math.round(s.rem * 100) / 100;

export function openPay(orderId, skipGate, pick) {
  if (!skipGate && shiftGate(skip => openPay(orderId, skip, pick))) return;
  const o = S.get('orders', orderId), t = M.totals(o, M.orderLines(o.id));
  // an exchange where the new items cost less than what came back: the difference is given back
  if (t.exact < -0.005) return giveBack(o, t);
  const loc = t.onlyLrd || localFirst();
  P = { orderId, m: loc ? 'cash_lrd' : 'cash_usd', cur: loc ? 'LRD' : 'USD', list: [] };
  if (pick && METHODS.some(x => x.k === pick)) P.m = pick;   // a fast pay button on the bill (Orange Money, MTN MoMo)
  draw();
}
async function giveBack(o, t) {
  const back = t.onlyLrd ? lrd(-t.lrd) : usd(-t.exact);
  const ok = await approve(`The new items cost less. Give back ${back} on ${o.number}`, true); if (!ok) return;
  P = { orderId: o.id, m: 'cash_usd', cur: 'USD', list: [{ method: 'Cash', currency: t.onlyLrd ? 'LRD' : 'USD', amount: t.onlyLrd ? t.lrd : Math.round(t.exact * 100) / 100, ref: 'Money given back · ' + ok.by }] };
  M.log('Gave money back on an exchange', `${o.number} · ${back} · ${ok.reason} · approved by ${ok.by}`);
  finish();
}
function draw() {
  const s = state(), m = method(), cur = curOf(), due = dueIn(s, cur), st = M.settings();
  const cash = m.method === 'Cash', needRef = ['Orange Money', 'MTN MoMo', 'Bank transfer'].includes(m.method);
  const quick = cash ? [due, ...(cur === 'LRD' ? [500, 1000, 2000, 5000, 10000] : [5, 10, 20, 50, 100])].filter((v, i, a) => i === 0 || (v > due && a.indexOf(v) === i)).slice(0, 5) : [due];
  openModal(`${mhead('Payment · ' + esc(s.o.table_label || s.o.number))}
    <div class="due"><div><small>${s.done ? 'Fully paid' : P.list.length ? 'Still to pay' : 'Amount due'}</small><strong class="num">${cur === 'LRD' ? lrd(s.rem * s.t.rate) : usd(s.rem)}</strong>${!s.done && P.list.length ? `<span class="num small" id="py-other" style="display:block;opacity:.85">or ${cur === 'LRD' ? usd(s.rem) : lrd(s.rem * s.t.rate)}</span>` : ''}</div>
      <div style="text-align:right"><small>Bill total</small><b class="num">${usd(s.t.usd)}</b><br><span class="num small" style="opacity:.8">${lrd(s.t.lrd)} · L$${s.t.rate}/$1</span></div></div>
    ${P.chg ? "" : custBox(s)}
    ${P.chg || s.done || !MOD.has('rewards') ? '' : `<div class="row" style="margin-bottom:10px"><input id="py-code" placeholder="🎁 Reward code" class="upper-in" aria-label="Reward code, for example 9CCMV6" data-enter="py_code"><button class="btn sm" style="flex:none" data-act="py_code">Use code</button></div>`}
    ${P.list.length ? `<table style="margin-bottom:12px"><tbody>${P.list.map((p, i) => `<tr><td>${p.amount < 0 ? (p.method === 'Cash' ? 'Change given' : 'Change sent by ' + esc(p.method)) : esc(p.method) + (p.method === 'Cash' ? ' ' + (p.currency === 'LRD' ? 'L$' : 'US$') : '') + (p.ref ? ' · ' + esc(p.ref) : '')}</td><td class="n">${p.amount < 0 ? '−' + money(-p.amount, p.currency) : money(p.amount, p.currency)}</td><td class="n"><button class="btn sm ghost" data-act="py_rm" data-i="${i}">Remove</button></td></tr>`).join('')}</tbody></table>` : ''}
    ${P.chg ? changeBox(s) : s.done ? `<button class="btn go block lg" data-act="py_finish">Complete sale</button>` : `
    <div class="methods">${METHODS.filter(x => (x.k !== 'account' || MOD.has('credit')) && (x.k !== 'ins' || MOD.has('insurance')) && (x.k !== 'gift' || MOD.has('giftcards') || cardsHeld())).map(x => `<button class="${P.m === x.k ? 'on' : ''}" data-act="py_m" data-v="${x.k}">${x.label}</button>`).join('')}</div>
    ${m.method === 'Gift card' ? giftPanel(s) : `${m.cur ? '' : `<div class="chips" style="margin-bottom:10px"><button class="chip${cur === 'LRD' ? ' on' : ''}" data-act="py_cur" data-v="LRD">Paid in L$</button><button class="chip${cur === 'USD' ? ' on' : ''}" data-act="py_cur" data-v="USD">Paid in US$</button></div>`}
    ${m.method === 'Orange Money' ? `<div class="info">Merchant code <b>${esc(st.om)}</b> · ${isLiberia() ? 'guest dials <b>*144*253#</b> (L$) or <b>*144*164#</b> (US$), or scans the QR.' : 'or the customer scans the QR.'}</div>` : ''}
    ${m.method === 'Insurance' ? `<div class="info">The insurance company pays this part later (Insurance claims). The patient pays any rest now.</div>
      <div class="grid2"><label class="f">Insurance company<input id="py-ins" list="py-insl" autocomplete="off" value="${esc(P.ins || '')}"><datalist id="py-insl">${insurers().map(x => `<option value="${esc(x)}">`).join('')}</datalist></label>
      <label class="f">Card number<input id="py-card" autocomplete="off"></label><label class="f">Patient name<input id="py-pat" value="${esc(((s.o.rx || [])[0] || {}).patient || '')}"></label></div>` : ''}
    ${m.method === 'Account' ? `<div class="info">The customer pays later. It is added to their account (Money → Customer accounts).</div>` : ''}
    ${m.method === 'MTN MoMo' ? `<div class="info">Merchant number <b>${esc(st.momo)}</b> · guest dials <b>*156*3#</b> or scans the MoMoPay QR.</div>` : ''}
    ${cash ? `<div class="notes-h"><span>Tap the ${cur === 'LRD' ? 'L$' : 'US$'} notes they give you</span><button class="linkbtn" data-act="py_nclear">Clear</button></div>
    <div class="notes${cur === 'LRD' ? ' ld' : ''}">${notesFor(cur).map(v => `<button class="note" data-act="py_note" data-v="${v}">${money(v, cur).replace(/\.00$/, '')}</button>`).join('')}<button class="note exact chip" data-act="py_q" data-v="${due}">Exact ${money(due, cur)}</button></div>` : ''}
    <label class="f">${cash ? 'Cash received' : 'Amount received'} (${cur === 'LRD' ? 'L$' : 'US$'})<input id="py-amt" type="number" inputmode="decimal" min="0" step="${cur === 'LRD' ? 1 : 0.01}" ${cash ? '' : 'autofocus'} data-enter="py_add" data-in="py_amt"></label>
    ${cash ? '<div class="give" id="py-give" hidden></div>' : `<div class="chips" style="margin:-4px 0 12px">${quick.map((v, i) => `<button class="chip" data-act="py_q" data-v="${v}">${i === 0 ? 'Exact ' : ''}${money(v, cur)}</button>`).join('')}</div>`}
    ${needRef ? '<label class="f">Transaction ID (from the payment SMS)<input id="py-ref" autocomplete="off" data-enter="py_add"></label>' : m.method === 'Card' ? '<label class="f">Card slip number (optional)<input id="py-ref" autocomplete="off"></label>' : ''}
    <p id="py-msg" style="color:var(--warn);font-weight:700;min-height:20px;margin:0 0 6px"></p>
    <button class="btn go block lg" data-act="py_add" id="py-take">Take ${m.label}</button>`}`}`, { wide: false });
}
acts.py_m = el => { P.m = el.dataset.v; draw(); };
// Cash: tap each note the customer hands over; the till adds them up and shows the change.
const notesFor = cur => cur === 'LRD' ? (isLiberia() ? [20, 50, 100, 500, 1000] : [500, 1000, 2000, 5000, 10000]) : [1, 5, 10, 20, 50, 100];
function showGive() {
  const el = $('#py-amt'), g = $('#py-give'), tk = $('#py-take'); if (!el || !g) return;
  const s = state(), cur = curOf(), due = dueIn(s, cur), a = parseFloat(el.value);
  if (isNaN(a) || a <= 0) { g.hidden = true; if (tk) tk.textContent = 'Take ' + method().label; return; }
  g.hidden = false;
  const back = Math.round((a - due) * 100) / 100;
  g.className = 'give' + (back < -0.004 ? ' short' : '');
  g.innerHTML = back < -0.004 ? `<span>Still short</span><b class="num">${money(-back, cur)}</b>` : `<span>Give back</span><b class="num">${money(Math.max(0, back), cur)}</b>`;
  if (tk) tk.textContent = back > 0.004 ? 'Done · give back ' + money(back, cur) : back < -0.004 ? 'Take ' + money(a, cur) + ' now' : 'Done · exact money';
}
acts.py_note = el => { const i = $('#py-amt'); const v = (parseFloat(i.value) || 0) + Number(el.dataset.v); i.value = Math.round(v * 100) / 100; el.classList.add('hit'); setTimeout(() => el.classList.remove('hit'), 180); showGive(); };
acts.py_nclear = () => { const i = $('#py-amt'); if (i) i.value = ''; showGive(); };
inputs.py_amt = () => showGive();
acts.py_cur = el => { P.cur = el.dataset.v; draw(); };
acts.py_q = el => { $('#py-amt').value = el.dataset.v; acts.py_add(); };
acts.py_rm = el => {
  const i = Number(el.dataset.i), p = P.list[i];
  if (p.tendered != null || p.amount < 0) P.list = P.list.filter(x => x.tendered == null && !(x.amount < 0));   // the cash and its change go together
  else P.list.splice(i, 1);
  draw();
};
acts.py_add = () => {
  const s = state(), m = method(), cur = curOf(), due = dueIn(s, cur);
  const a = parseFloat($('#py-amt').value), ref = ($('#py-ref') || {}).value?.trim() || '';
  const msg = t => { $('#py-msg').textContent = t; };
  if (isNaN(a) || a <= 0) return msg('Enter the amount received');
  if (['Orange Money', 'MTN MoMo', 'Bank transfer'].includes(m.method) && ref.length < 3) return msg('Enter the transaction ID');
  let extra = {};
  if (m.method === 'Insurance') {
    const ins = $('#py-ins').value.trim(), card = $('#py-card').value.trim(), pat = $('#py-pat').value.trim();
    if (!ins || !card || !pat) return msg('Write the insurance company, card number and patient');
    if (a > due + 1e-9) return msg('That is more than the bill.');
    extra = { insurer: ins, patient: pat }; P.ins = ins;
    P.list.push({ method: 'Insurance', currency: cur, amount: a, ref: card, ...extra });
    if (state().done) finish(); else { P.m = 'cash_usd'; draw(); }
    return;
  }
  if (m.method === 'Account') {
    const c = s.o.customer_id && S.get('customers', s.o.customer_id);
    if (!c) return msg('Link the customer first (box above)');
    const k = canCharge(c, a);
    if (!k.lim) return msg(c.name + ' has no credit limit. Set one in Customers first.');
    if (!k.ok) return msg(`Over the limit: owes ${usd(k.bal)} of ${usd(k.lim)}.`);
    if (a > due + 1e-9) return msg('That is more than the bill.');
  }
  if (a > due + 1e-9) {
    if (!CHANGE_OK.includes(m.method)) return msg('That is more than the bill. Check the amount.');
    // More than the bill (cash, or a customer who sent too much by mobile money): ask how the change is given.
    const chgUsd = (cur === 'LRD' ? a / s.t.rate : a) - s.rem;
    P.chg = { method: m.method, ref, cur, a, chgUsd, mode: changeMode(cur, chgUsd), usdPart: Math.floor(chgUsd + 1e-9), mcur: 'LRD', mref: '' };
    return draw();
  }
  P.list.push({ method: m.method, currency: cur, amount: a, ref });
  if (state().done) finish(); else draw();
};
// ---------- gift cards ----------
const giftUsed = id => P.list.filter(p => p.card_id === id).reduce((a, p) => a + Number(p.amount), 0);
function giftPanel(s) {
  const g = P.gc && S.get('gift_cards', P.gc);
  const msgP = '<p id="py-msg" style="color:var(--warn);font-weight:700;min-height:20px;margin:0 0 6px"></p>';
  const k = canTake();
  if (!k.ok) return `<div class="warnbox" id="py-gcno">${esc(k.why)}</div>`;
  if (!g) return `<div class="info">Type the code on the gift card, or scan its QR code.</div>
    <div class="row" style="margin-bottom:6px"><input id="py-gc" placeholder="Gift card code" style="text-transform:uppercase" data-enter="py_gc" autocomplete="off" autofocus>${camBtn('py-gc', 'py_gc')}<button class="btn pri" style="flex:none" data-act="py_gc">Check card</button></div>${msgP}`;
  const left = Math.round((leftOn(g) - giftUsed(g.id)) * 100) / 100, due = dueIn(s, g.currency), use = Math.min(left, due);
  return `<div class="due" style="background:var(--pay)"><div><small>On gift card ${esc(masked(g.code))}${g.to_name ? ' · ' + esc(g.to_name) : ''}</small><strong class="num" id="py-gcleft">${money(left, g.currency)}</strong></div><div style="text-align:right"><small>${expOf(g) ? 'Use before ' + esc(expOf(g)) : 'No end date'}</small></div></div>
    <label class="f">Take from the card (${g.currency === 'LRD' ? 'L$' : 'US$'})<input id="py-gamt" type="number" inputmode="decimal" min="0" step="${g.currency === 'LRD' ? 1 : 0.01}" value="${use}" data-enter="py_gcuse"></label>
    ${left < due - 0.004 ? `<p class="mut small" style="margin:-4px 0 8px">The card does not cover the whole bill. The customer pays the rest another way.</p>` : ''}${msgP}
    <div class="row"><button class="btn" style="flex:none" data-act="py_gcx">Other card</button><button class="btn go lg" data-act="py_gcuse">Use gift card</button></div>`;
}
acts.py_gc = async () => {
  const el = $('#py-gc'), msg = t => { const m = $('#py-msg'); if (m) m.textContent = t; };
  msg('Checking…');
  const r = await findCard(el ? el.value : ''); if (!P) return;
  if (r.err) return msg(r.err);
  const g = r.g, st = stateOf(g);
  if (st !== 'active') return msg(st === 'used' ? 'Nothing is left on this gift card.' : st === 'expired' ? 'This gift card expired on ' + expOf(g) + '.' : st === 'blocked' ? 'This gift card was stopped (lost or stolen). Ask the owner.' : 'This gift card was cancelled.');
  if (leftOn(g) - giftUsed(g.id) < 0.005) return msg('This card is already used on this bill.');
  P.gc = g.id; draw();
};
acts.py_gcx = () => { P.gc = null; draw(); };
acts.py_gcuse = () => {
  const s = state(), g = S.get('gift_cards', P.gc), msg = t => { $('#py-msg').textContent = t; }; if (!g) return;
  const a = Math.round(parseFloat($('#py-gamt').value) * 100) / 100, left = leftOn(g) - giftUsed(g.id), due = dueIn(s, g.currency);
  if (!(a > 0)) return msg('Enter the amount to take from the card');
  if (a > left + 0.004) return msg('Only ' + money(left, g.currency) + ' is left on the card.');
  if (a > due + 0.004) return msg('That is more than the bill.');
  P.list.push({ method: 'Gift card', currency: g.currency, amount: a, ref: maskedPlain(g.code) + ' · left ' + money(left - a, g.currency), card_id: g.id });
  P.gc = null;
  if (state().done) finish(); else { P.m = 'cash_usd'; draw(); }
};
// ---------- change: in US$, in L$, some of each, or sent by mobile money ----------
// Liberia: US$ coins are not used, so change under US$1 (and the cents) is given in L$.
// When the drawer has no small notes, the change can be sent from the business's Orange Money or MTN MoMo.
const CHANGE_OK = ['Cash', 'Orange Money', 'MTN MoMo', 'Bank transfer'];
const WALLET = { OM: 'Orange Money', MTN: 'MTN MoMo' };
const r2 = v => Math.round(v * 100) / 100;
export function changeMode(cur, chgUsd) {
  if (cur === 'LRD' || chgUsd < 1 - 1e-9) return 'LRD';
  return Math.abs(chgUsd - Math.round(chgUsd)) < 0.005 ? 'USD' : 'BOTH';
}
// What to give: u = US$ notes, l = L$, or by mobile money { by, cur, amt }.
export function changeParts(c = P.chg, r = state().t.rate) {
  if (WALLET[c.mode]) return c.mcur === 'USD' ? { by: WALLET[c.mode], cur: 'USD', amt: r2(c.chgUsd) } : { by: WALLET[c.mode], cur: 'LRD', amt: Math.round(c.chgUsd * r) };
  if (c.mode === 'USD') return { u: r2(c.chgUsd), l: 0 };
  if (c.mode === 'LRD') return { u: 0, l: Math.round(c.chgUsd * r) };
  const u = Math.min(Math.max(0, Math.floor(Number(c.usdPart) || 0)), Math.floor(c.chgUsd + 1e-9));
  return { u, l: Math.round((c.chgUsd - u) * r) };
}
const giveText = p => p.by ? money(p.amt, p.cur) : [p.u ? usd(p.u) : '', p.l ? lrd(p.l) : ''].filter(Boolean).join(' + ') || '—';
function changeBox(s) {
  const c = P.chg, p = changeParts(), r = s.t.rate, wallet = WALLET[c.mode], st = M.settings();
  const modes = [['USD', 'All in US$'], ['LRD', 'All in L$'], ['BOTH', 'US$ + L$'], ['OM', 'Send by Orange Money'], ['MTN', 'Send by MTN MoMo']]
    .filter(([k]) => !(k === 'USD' && c.chgUsd < 1 - 1e-9) && !(k === 'BOTH' && c.chgUsd < 1 - 1e-9));
  return `<div class="info" style="font-size:15px">Customer ${c.method === 'Cash' ? 'gave' : 'sent by ' + esc(c.method)} <b>${money(c.a, c.cur)}</b> · still to pay ${c.cur === 'LRD' ? lrd(s.rem * r) : usd(s.rem)}<br>Change: <b>${usd(c.chgUsd)}</b> = <b>${lrd(c.chgUsd * r)}</b></div>
    <p style="font-weight:800;margin:12px 0 8px">How are you giving the change?</p>
    <div class="methods">${modes.map(([k, l]) => `<button class="${c.mode === k ? 'on' : ''}" data-act="py_chm" data-v="${k}">${l}</button>`).join('')}</div>
    ${c.mode === 'BOTH' ? `<label class="f">US$ notes in the change<input id="py-cu" type="number" inputmode="numeric" min="0" step="1" value="${Math.floor(Number(c.usdPart) || 0)}" data-in="py_cu"></label><p class="mut small" style="margin:-6px 0 8px">The rest is given in L$ (no US$ coins).</p>` : ''}
    ${wallet ? `<div class="chips" style="margin-bottom:8px"><button class="chip${c.mcur === 'LRD' ? ' on' : ''}" data-act="py_chc" data-v="LRD">Send L$</button><button class="chip${c.mcur === 'USD' ? ' on' : ''}" data-act="py_chc" data-v="USD">Send US$</button></div>
      <div class="info">Send the change from the business ${esc(wallet)}${wallet === 'Orange Money' && st.om ? ' (' + esc(st.om) + ')' : wallet === 'MTN MoMo' && st.momo ? ' (' + esc(st.momo) + ')' : ''} to the customer's phone.</div>
      <label class="f">Transaction ID of the change (optional)<input id="py-chref" autocomplete="off" value="${esc(c.mref || '')}" data-in="py_chref"></label>` : ''}
    <div class="due" style="background:var(--pay)"><div><small>${wallet ? 'Send the customer by ' + esc(wallet) : 'Give the customer'}</small><strong class="num" id="py-give">${giveText(p)}</strong></div></div>
    <div class="row"><button class="btn" data-act="py_chback">Back</button><button class="btn go lg" data-act="py_chok">${wallet ? 'Change sent ✓' : 'Change given ✓'}</button></div>`;
}
acts.py_chm = el => { P.chg.mode = el.dataset.v; draw(); };
acts.py_chc = el => { P.chg.mcur = el.dataset.v; draw(); };
inputs.py_chref = el => { P.chg.mref = el.value.trim(); };
inputs.py_cu = el => { P.chg.usdPart = Number(el.value) || 0; const g = $('#py-give'); if (g) g.textContent = giveText(changeParts()); };
acts.py_chback = () => { P.chg = null; draw(); };
acts.py_chok = () => {
  const c = P.chg, p = changeParts();
  P.list.push({ method: c.method, currency: c.cur, amount: c.a, tendered: c.a, ref: c.ref || '' });
  if (p.by) { if (p.amt) P.list.push({ method: p.by, currency: p.cur, amount: -p.amt, ref: 'Change sent' + (c.mref ? ' · ' + c.mref : ''), change: p.amt }); }
  else {
    if (p.u) P.list.push({ method: 'Cash', currency: 'USD', amount: -p.u, ref: 'Change given', change: p.u });
    if (p.l) P.list.push({ method: 'Cash', currency: 'LRD', amount: -p.l, ref: 'Change given', change: p.l });
  }
  P.chg = null;
  if (state().done) finish(); else draw();
};
acts.py_finish = () => finish();

// The customer's phone, if we know it (linked customer or room guest).
export function phoneFor(o) {
  const c = o.customer_id && S.get('customers', o.customer_id); if (c && c.phone) return c.phone;
  const st = S.all('stays', x => x.order_id === o.id && x.phone)[0]; return st ? st.phone : '';
}
// ---------- Rewards Club codes ----------
acts.py_code = () => {
  const code = ($('#py-code') || {}).value || ''; if (!code.trim()) return toast('Type the reward code');
  const o = S.get('orders', P.orderId), err = redeem(code, o);
  if (err) return toast(err);
  toast('🎁 Reward applied'); draw();
};
// Gift cards customers already hold can always be spent, even when the plan no longer sells new ones.
const cardsHeld = () => MOD.locked('giftcards') && S.all('gift_cards', g => stateOf(g) === 'active').length > 0;
// ---------- loyalty points ----------
function custBox(s) {
  const L = M.loyal(), c = s.o.customer_id && S.get('customers', s.o.customer_id);
  if (!L.on && !L.spendOnly) return '';
  if (!c) return s.done ? '' : `<div class="row" style="margin-bottom:10px"><input id="py-cust" list="py-custs" placeholder="Customer name or phone" aria-label="${L.on ? 'Customer name or phone (earns points)' : 'Customer name or phone (to use their points)'}">${custDatalist('py-custs')}<button class="btn sm" style="flex:none" data-act="py_link">Link</button></div>`;
  const used = P.list.some(p => p.method === 'Loyalty points'), pts = M.pointsOf(c), can = pts >= L.min && M.pointsWorth(pts, L) > 0;
  return `<div class="info" id="py-pts" style="display:flex;justify-content:space-between;align-items:center;gap:8px"><span>⭐ <b>${esc(c.name)}</b> has <b>${pts}</b> points${can ? ` (worth ${M.pointsMoney(pts, L)})` : pts ? ` · can pay from ${L.min} points` : ''}</span>
    ${!used && !s.done && can ? '<button class="btn sm go" data-act="py_pts">Use points</button>' : ''}</div>`;
}
acts.py_link = () => {
  const c = fromLabel(($('#py-cust') || {}).value); if (!c) return toast('Type the customer name or phone');
  const o = S.get('orders', P.orderId); o.customer_id = c.id; S.save('orders', o); draw();
};
acts.py_pts = () => {
  const s = state(), c = S.get('customers', s.o.customer_id), L = M.loyal(), per = Number(L.value) / 100, pts = M.pointsOf(c);
  const rem = L.cur === 'LRD' ? Math.round(s.rem * s.t.rate) : s.rem;
  const use = Math.min(pts, Math.ceil(rem / per - 1e-9));
  if (use < 1 || pts < L.min) return;
  const amount = L.cur === 'LRD' ? Math.min(Math.floor(use * per + 1e-9), rem) : Math.round(Math.min(use * per, rem) * 100) / 100;
  if (!(amount > 0)) return;
  P.list.push({ method: 'Loyalty points', currency: L.cur, amount, ref: use + ' points' }); draw();
};

async function finish() {
  const s = state(), o = s.o;
  if (!s.done || P.busy) return;
  // gift cards are spent first: if a card cannot be used, the sale is not finished
  const gifts = P.list.filter(p => p.method === 'Gift card');
  if (gifts.length) {
    P.busy = true;
    try { await spendCards(gifts.map(p => ({ card_id: p.card_id, amount: p.amount })), o.id); }
    catch (e) { P.busy = false; P.list = P.list.filter(p => p.method !== 'Gift card'); P.m = 'gift'; P.gc = null; draw(); const m = $('#py-msg'); if (m) m.textContent = e.message; toast(e.message); return; }
  }
  const now = nowIso();
  for (const p of P.list) S.save('payments', { order_id: o.id, method: p.method, currency: p.currency, amount: p.amount, tendered: p.tendered, change: p.change, ref: p.ref || null, rate: s.t.rate, received_by: A.user.name, received_at: now, receipt_no: o.number, shift_id: shiftId(), customer_id: p.method === 'Account' ? o.customer_id : null, insurer: p.insurer || null, patient: p.patient || null });
  o.status = 'paid'; o.closed_at = now; o.rate = s.t.rate; o.total_usd = s.t.usd; o.total_lrd = s.t.lrd;
  S.save('orders', o);
  stockForOrder(o, -1); addPoints(o, 1);
  M.log('Took payment', `${o.number} · ${o.table_label || ''} · ${P.list.map(p => (p.amount < 0 ? 'change ' + money(-p.amount, p.currency) : p.method + ' ' + money(p.amount, p.currency))).join(' + ')}`);
  P = null; A.view = M.home(); A.orderId = null; render();
  showReceipt(o.id, true);
}

// Print, A4, invoice and WhatsApp buttons under a receipt, with the paper size for this device's printer.
export const receiptButtons = (pre = 'rc') => `<div class="rc-acts"><button class="btn go" data-act="${pre}_send">WhatsApp receipt</button><button class="btn" data-act="${pre}_print">Print receipt</button><button class="btn" data-act="${pre}_a4">A4 receipt</button><button class="btn" data-act="${pre}_inv">Invoice</button></div>
  <div class="rp-paper" role="group" aria-label="Receipt paper"><span class="mut small" style="align-self:center">Printer paper</span>${['80', '58'].map(v => `<button class="chip${paper() === v ? ' on' : ''}" data-act="rc_paper" data-v="${v}">${v} mm</button>`).join('')}</div>`;

// Receipt for a paid bill (also used to reprint later).
export function showReceipt(orderId, fresh = false) {
  const o = S.get('orders', orderId) || S.raw('orders', orderId); if (!o) return;
  const pays = S.all('payments', p => p.order_id === o.id);
  const txt = M.receiptText(o, M.orderLines(o.id), pays.filter(p => !p.void), { cashier: (pays[0] || {}).received_by });
  const rd = M.receiptData(o, M.orderLines(o.id), pays.filter(p => !p.void), { cashier: (pays[0] || {}).received_by });
  const change = pays.filter(p => !p.void && (p.amount < 0 || (p.change && p.amount > 0)));
  const real = pays.filter(p => !p.void && p.amount > 0 && (M.isMoney(p) || p.method === 'Gift card')), how = [...new Set(real.map(p => p.method))].join(' + ') || 'Pay later';
  const top = fresh ? `<div class="paid"><div class="tick"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></div>
      <h2>Paid ${o.total_usd && !(o.total_lrd && M.orderLines(o.id).every(l => l.currency === 'LRD')) ? usd(o.total_usd) : lrd(o.total_lrd)}</h2>
      <p>${M.orderLines(o.id).every(l => l.currency === 'LRD') ? usd(o.total_usd) : lrd(o.total_lrd)} · ${esc(how)} · Receipt ${esc(o.number)}</p>
      <p class="small">${navigator.onLine ? 'Saved.' : 'Saved on this device. It sends by itself when the internet is back.'}</p></div>` : '';
  openModal(`${fresh ? '<div class="mh"><span></span><button class="btn sm ghost" data-act="mclose">Close</button></div>' : mhead('Receipt ' + esc(o.number))}${top}
    ${change.length ? `<div class="due" style="background:var(--pay)"><div><small>Give change</small><strong class="num">${change.map(p => money(p.amount < 0 ? -p.amount : p.change, p.currency) + (p.method !== 'Cash' && p.amount < 0 ? ' by ' + esc(p.method) : '')).join(' + ')}</strong></div></div>` : ''}
    ${fresh ? `<details style="margin:8px 0 4px"><summary class="mut small" style="font-weight:700">See the receipt</summary><div style="margin-top:8px">${receiptHtml(rd)}</div></details>` : receiptHtml(rd)}
    ${receiptButtons()}
    ${!fresh && o.status === 'paid' && MOD.isRetail() && o.place !== 'Return' && ['owner', 'manager', 'cashier'].includes(A.user.role) ? `<button class="btn block" style="margin-top:10px" data-act="ex_open" data-id="${o.id}">Exchange or return</button>` : ''}
    ${!fresh && o.status === 'paid' && ['owner', 'manager', 'cashier'].includes(A.user.role) ? '<button class="btn danger block" style="margin-top:10px" data-act="rc_void">Void this sale</button>' : ''}
    <button class="btn dark block lg" style="margin-top:10px" data-act="mclose">${fresh ? 'New sale' : 'Done'}</button>`);
  acts.rc_print = () => printReceipt(rd);
  acts.rc_a4 = () => receiptA4(S.get('orders', o.id) || o);
  acts.rc_inv = () => receiptA4(S.get('orders', o.id) || o, { invoice: true });
  acts.rc_paper = el => { setPaper(el.dataset.v); document.querySelectorAll('[data-act=rc_paper]').forEach(b => b.classList.toggle('on', b.dataset.v === paper())); toast('Receipt paper: ' + paper() + ' mm'); };
  acts.rc_send = () => sendMenu({ title: 'Receipt ' + o.number, phone: phoneFor(o), print: () => printReceipt(rd),
    message: `*${M.bizName()}* — receipt ${o.number}\n\`\`\`\n${txt}\n\`\`\``, makePdf: () => receiptA4(S.get('orders', o.id)), makePdfSlip: () => receiptSlipPdf(rd, 'Receipt ' + o.number + '.pdf') });
  acts.rc_void = async () => {
    const ok = await approve(`Void sale ${o.number} (${usd(o.total_usd)}). The money must be given back.`, true); if (!ok) return;
    o.status = 'void'; o.void_reason = ok.reason; o.void_by = ok.by; S.save('orders', o);
    stockForOrder(o, 1); addPoints(o, -1); unredeem(o);
    giveBackUses(o.id, 'Sale ' + o.number + ' voided: ' + ok.reason);
    for (const p of pays) if (!p.void) { p.void = true; p.void_reason = ok.reason; S.save('payments', p); }
    M.log('Voided a sale', `${o.number} · ${usd(o.total_usd)} · ${ok.reason} · approved by ${ok.by}`);
    closeModal(); toast('Sale ' + o.number + ' voided'); render();
  };
}
