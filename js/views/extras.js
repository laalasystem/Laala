// Extras for clothing stores and supermarkets:
//  - "Keep it for me" (layaway): a deposit holds the item until the customer pays the rest
//  - tailoring orders: measurements, sewing stages, WhatsApp "ready" message, deposit and balance
//  - exchanges and returns (7-day rule; money back only with owner or manager approval)
//  - new-arrival messages to customers by WhatsApp, slow sellers and markdowns, price tags with barcodes
//  - pieces or cartons at the till, wholesale prices, sales by till
import * as S from '../store.js';
import * as M from '../model.js';
import * as MOD from '../modules.js';
import { $, esc, usd, lrd, money, nowIso, toast, dtm, dayKey } from '../util.js';
import { A, acts, inputs, render, openModal, closeModal, mhead, approve, ask } from '../ui.js';
import { stockForOrder, onHand, variantStock, variantKey } from './stock.js';
import { findOrCreate } from './customers.js';
import { waNumber } from '../send.js';
import { showReceipt } from './pay.js';

import { packName } from './hardware.js';
const PAYS = [['cash_usd', 'Cash US$', 'Cash', 'USD'], ['cash_lrd', 'Cash L$', 'Cash', 'LRD'], ['om', 'Orange Money', 'Orange Money', null], ['momo', 'MTN MoMo', 'MTN MoMo', null]];
const isoIn = d => { const x = new Date(); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); };
const fmtD = d => d ? new Date(String(d).slice(0, 10) + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';
const fmtQ = n => (Math.round(n * 100) / 100).toLocaleString('en-US');
const r2 = v => Math.round(v * 100) / 100;
const payUsdSum = L => L.reduce((a, p) => a + M.payUsd(p), 0);

// A small "take money" box used by layaway and tailoring. Reads #xp-amt, #xp-ref and the chosen method.
let xpm = 'cash_usd';
export const payBox = (dueUsd, label = 'Amount') => `<div class="methods" style="grid-template-columns:repeat(4,1fr)">${PAYS.map(([k, l]) => `<button class="${xpm === k ? 'on' : ''}" data-act="xp_m" data-v="${k}">${l}</button>`).join('')}</div>
  ${xpm === 'om' || xpm === 'momo' ? `<div class="chips" style="margin-bottom:10px"><button class="chip${xpCur === 'USD' ? ' on' : ''}" data-act="xp_cur" data-v="USD">US$</button><button class="chip${xpCur === 'LRD' ? ' on' : ''}" data-act="xp_cur" data-v="LRD">L$</button></div>` : ''}
  <div class="grid2"><label class="f">${label} (${curNow() === 'LRD' ? 'L$' : 'US$'})<input id="xp-amt" type="number" inputmode="decimal" min="0" step="0.01" placeholder="${curNow() === 'LRD' ? Math.round(dueUsd * M.rate()) : r2(dueUsd)}"></label>
  ${xpm === 'om' || xpm === 'momo' ? '<label class="f">Transaction ID<input id="xp-ref"></label>' : ''}</div>`;
let xpCur = 'USD', redraw = null;
export const setRedraw = f => { redraw = f; };
const curNow = () => (PAYS.find(p => p[0] === xpm) || [])[3] || xpCur;
acts.xp_m = el => { xpm = el.dataset.v; if (redraw) redraw(); };
acts.xp_cur = el => { xpCur = el.dataset.v; if (redraw) redraw(); };
// Read the box: returns a payment (not saved) or null with a message shown.
export function readPay(maxUsd) {
  const a = parseFloat(($('#xp-amt') || {}).value), cur = curNow(), m = PAYS.find(p => p[0] === xpm)[2], ref = (($('#xp-ref') || {}).value || '').trim();
  if (!(a > 0)) { toast('Enter the amount received'); return null; }
  if (m !== 'Cash' && ref.length < 3) { toast('Enter the transaction ID'); return null; }
  const u = cur === 'LRD' ? a / M.rate() : a;
  if (maxUsd != null && u > maxUsd + 0.01) { toast('That is more than what is owed (' + usd(maxUsd) + ')'); return null; }
  return { method: m, currency: cur, amount: a, ref: ref || null, rate: M.rate(), received_by: A.user.name, received_at: nowIso() };
}

// =====================================================================
// "Keep it for me" (layaway)
// =====================================================================
export const isLayaway = o => o && o.place === 'Layaway';
const layPaid = o => payUsdSum(S.all('payments', p => p.order_id === o.id && !p.void && M.isMoney(p)));
export function layawayStart(o) {
  const t = M.totals(o, M.orderLines(o.id));
  redraw = () => layawayStart(o);
  openModal(`${mhead('Keep it for the customer')}
    <p class="mut" style="margin-top:0">The customer pays a deposit now. The items are taken off the shelf and kept until they pay the rest.</p>
    <div class="due"><div><small>Total</small><strong class="num">${t.onlyLrd ? lrd(t.lrd) : usd(t.usd)}</strong></div></div>
    <div class="grid2"><label class="f">Customer name<input id="ly-name" value="${esc((($('#ly-name') || {}).value) || '')}" autofocus></label><label class="f">Phone<input id="ly-phone" type="tel" value="${esc((($('#ly-phone') || {}).value) || '')}"></label>
    <label class="f">Pay the rest by<input id="ly-due" type="date" value="${isoIn(Number(M.settings().layawayDays) || 30)}"></label></div>
    ${payBox(t.usd, 'Deposit')}
    <button class="btn go block lg" data-act="ly_save" data-id="${o.id}">Keep it and take the deposit</button>`);
}
acts.ly_save = el => {
  const o = S.get('orders', el.dataset.id), name = $('#ly-name').value.trim(), phone = $('#ly-phone').value.trim();
  if (!name || !phone) return toast('Write the customer name and phone');
  const t = M.refreshTotals(o), p = readPay(t.usd); if (!p) return;
  if (M.payUsd(p) >= t.usd - 0.005) return toast('That pays it all. Use Pay instead.');
  const c = findOrCreate({ name, phone });
  Object.assign(o, { place: 'Layaway', table_label: 'Kept for ' + name, customer_id: c.id, layaway: { due: $('#ly-due').value || isoIn(30), reserved: true, since: nowIso() } });
  S.save('orders', o);
  S.save('payments', { ...p, order_id: o.id, receipt_no: o.number, ref: p.ref || 'Deposit' });
  stockForOrder(o, -1);
  M.log('Kept items for a customer', `${o.number} · ${name} · deposit ${money(p.amount, p.currency)} of ${usd(t.usd)}`);
  closeModal(); A.orderId = null; A.view = 'sell'; render();
  toast(`Kept for ${name}. Deposit ${money(p.amount, p.currency)} saved.`);
};

export function vLayaway() {
  const L = S.all('orders', o => isLayaway(o) && o.status === 'open').sort((a, b) => (a.layaway?.due || '').localeCompare(b.layaway?.due || ''));
  const done = S.all('orders', o => isLayaway(o) && o.status !== 'open').sort((a, b) => (b.closed_at || '').localeCompare(a.closed_at || '')).slice(0, 15);
  const today = M.today();
  return `<div class="page-h"><div><h1>Kept for customers</h1><span class="mut small">${L.length} waiting · start one from Sell → “Keep it for me”</span></div></div>
    <div class="list">${L.map(o => { const paid = layPaid(o), left = Math.max(0, Number(o.total_usd) - paid), late = o.layaway && o.layaway.due < today, c = S.get('customers', o.customer_id) || {};
      return `<button class="li" data-act="ly_open" data-id="${o.id}"><div class="grow"><b>${esc(c.name || o.table_label)}</b> ${late ? '<span class="tag red">late</span>' : ''}<br><span class="mut small">${esc(M.orderLines(o.id).filter(l => !l.void).map(l => l.qty + '× ' + l.name).join(', '))} · pay by ${fmtD(o.layaway && o.layaway.due)}</span></div>
        <div style="text-align:right"><b class="num">${usd(left)}</b><br><span class="mut small">paid ${usd(paid)} of ${usd(o.total_usd)}</span></div></button>`; }).join('') || '<p class="empty">Nothing is being kept right now.</p>'}</div>
    ${done.length ? `<h2 style="margin:20px 2px 10px">Finished</h2><div class="list">${done.map(o => `<div class="li"><div class="grow">${esc(o.table_label)}<br><span class="mut small">${o.status === 'paid' ? 'Collected ' + fmtD(o.closed_at) : 'Cancelled'}</span></div><b class="num">${usd(o.total_usd)}</b></div>`).join('')}</div>` : ''}`;
}
acts.ly_open = el => {
  const o = S.get('orders', el.dataset.id), c = S.get('customers', o.customer_id) || {}, paid = layPaid(o), left = Math.max(0, r2(Number(o.total_usd) - paid));
  const pays = S.all('payments', p => p.order_id === o.id && !p.void).sort((a, b) => a.received_at.localeCompare(b.received_at));
  redraw = () => acts.ly_open(el);
  openModal(`${mhead(esc(c.name || o.table_label))}
    <div class="due"><div><small>Still to pay</small><strong class="num">${usd(left)}</strong></div><div style="text-align:right"><small>Total ${usd(o.total_usd)}</small><br><b>Pay by ${fmtD(o.layaway && o.layaway.due)}</b></div></div>
    <p class="small">${esc(M.orderLines(o.id).filter(l => !l.void).map(l => l.qty + '× ' + l.name).join(', '))}</p>
    <table style="margin-bottom:12px"><tbody>${pays.map(p => `<tr><td class="small">${dtm(p.received_at)} · ${esc(p.method)}</td><td class="n">${money(p.amount, p.currency)}</td></tr>`).join('')}</tbody></table>
    ${payBox(left, 'Payment')}
    <button class="btn go block lg" data-act="ly_pay" data-id="${o.id}">Take payment</button>
    <div class="row" style="margin-top:10px">${c.phone ? `<a class="btn" target="_blank" rel="noopener" href="https://wa.me/${waNumber(c.phone)}?text=${encodeURIComponent(`Hello ${c.name}, your items are kept at ${M.bizName()}. Still to pay: ${usd(left)} by ${fmtD(o.layaway && o.layaway.due)}. Thank you!`)}">WhatsApp reminder</a>` : ''}<button class="btn danger" data-act="ly_cancel" data-id="${o.id}">Cancel</button></div>`);
};
acts.ly_pay = el => {
  const o = S.get('orders', el.dataset.id), left = Math.max(0, Number(o.total_usd) - layPaid(o)), p = readPay(left); if (!p) return;
  S.save('payments', { ...p, order_id: o.id, receipt_no: o.number });
  const rest = Number(o.total_usd) - layPaid(o);
  M.log('Payment on kept items', `${o.number} · ${money(p.amount, p.currency)}`);
  if (rest < 0.01) {
    Object.assign(o, { status: 'paid', closed_at: nowIso(), rate: M.rate() }); S.save('orders', o);
    M.log('Customer collected kept items', o.number);
    closeModal(); render(); showReceipt(o.id, true); toast('Fully paid. Give the customer the items.');
  } else { closeModal(); render(); toast('Saved. Still to pay ' + usd(rest)); }
};
acts.ly_cancel = async el => {
  const o = S.get('orders', el.dataset.id), paid = layPaid(o);
  const ok = await approve(`Cancel ${o.table_label}. The items go back on the shelf.`, true); if (!ok) return;
  const give = paid > 0 && await ask('Give the money back?', `The customer paid ${usd(paid)}. Give it back in cash now? Choose Cancel to keep it.`, 'Give it back');
  stockForOrder(o, 1);
  if (give) S.save('payments', { order_id: o.id, method: 'Cash', currency: 'USD', amount: -r2(paid), ref: 'Deposit given back', rate: M.rate(), received_by: A.user.name, received_at: nowIso(), receipt_no: o.number });
  Object.assign(o, { status: 'void', closed_at: nowIso(), void_reason: ok.reason, void_by: ok.by }); S.save('orders', o);
  M.log('Cancelled kept items', `${o.number} · ${ok.reason} · ${give ? 'deposit given back' : 'deposit kept'} · approved by ${ok.by}`);
  closeModal(); render(); toast('Cancelled. Put the items back on the shelf.');
};

// =====================================================================
// Tailoring orders
// =====================================================================
const STAGES = [['measured', 'Measured'], ['cutting', 'Cutting'], ['sewing', 'Sewing'], ['ready', 'Ready'], ['collected', 'Collected']];
const MEAS = ['Bust / chest', 'Waist', 'Hips', 'Shoulder', 'Sleeve', 'Length', 'Neck', 'Inseam'];
const jobPaid = j => payUsdSum(S.all('payments', p => p.job_id === j.id && !p.void));
const jobUsd = j => Number(j.price) / (j.currency === 'LRD' ? M.rate() : 1);
let jstage = 'open';
export function vTailoring() {
  const all = S.all('tailoring_jobs').sort((a, b) => (a.due || '').localeCompare(b.due || ''));
  const L = all.filter(j => jstage === 'open' ? j.stage !== 'collected' : j.stage === jstage);
  const today = M.today();
  return `<div class="page-h"><div><h1>Tailoring</h1><span class="mut small">${all.filter(j => j.stage !== 'collected').length} orders in work · ${all.filter(j => j.stage === 'ready').length} ready</span></div><button class="btn pri" data-act="tj_new">+ Tailoring order</button></div>
    <div class="chips" style="margin-bottom:12px">${[['open', 'In work'], ...STAGES].map(([k, l]) => `<button class="chip${jstage === k ? ' on' : ''}" data-act="tj_tab" data-v="${k}">${l} (${k === 'open' ? all.filter(j => j.stage !== 'collected').length : all.filter(j => j.stage === k).length})</button>`).join('')}</div>
    <div class="list">${L.map(j => { const left = Math.max(0, jobUsd(j) - jobPaid(j)), late = j.due && j.due < today && !['ready', 'collected'].includes(j.stage);
      return `<button class="li" data-act="tj_open" data-id="${j.id}"><div class="grow"><b>${esc(j.name)}</b> · ${esc(j.garment)} ${late ? '<span class="tag red">late</span>' : ''}<br><span class="mut small">${esc(j.number || '')} · ${esc((STAGES.find(s => s[0] === j.stage) || [])[1] || '')} · due ${fmtD(j.due)}</span></div>
        <div style="text-align:right"><span class="tag ${j.stage === 'ready' ? 'green' : ''}">${esc((STAGES.find(s => s[0] === j.stage) || [])[1])}</span><br><span class="mut small">${left > 0.005 ? 'owes ' + usd(left) : 'paid'}</span></div></button>`; }).join('') || '<p class="empty">No tailoring orders here.</p>'}</div>`;
}
acts.tj_tab = el => { jstage = el.dataset.v; render(); };
acts.tj_new = () => {
  redraw = acts.tj_new;
  const v = id => esc((($(id) || {}).value) || '');
  openModal(`${mhead('New tailoring order')}
    <div class="grid2"><label class="f">Customer name<input id="tj-name" value="${v('#tj-name')}" autofocus></label><label class="f">Phone<input id="tj-phone" type="tel" value="${v('#tj-phone')}"></label>
    <label class="f">What to sew<input id="tj-garment" list="tj-gl" value="${v('#tj-garment')}" placeholder="Dress, suit, kaftan…"><datalist id="tj-gl">${['Dress', 'Skirt and blouse', 'Suit', 'Shirt', 'Trousers', 'Kaftan', 'Lappa suit', 'School uniform'].map(x => `<option value="${x}">`).join('')}</datalist></label>
    <label class="f">Ready by<input id="tj-due" type="date" value="${v('#tj-due') || isoIn(7)}"></label>
    <label class="f">Style<input id="tj-style" value="${v('#tj-style')}" placeholder="Long sleeves, fitted, V-neck"></label><label class="f">Fabric<input id="tj-fabric" value="${v('#tj-fabric')}" placeholder="Customer's own, or ours"></label></div>
    <h3>Measurements (inches)</h3><div class="grid2" style="grid-template-columns:repeat(auto-fill,minmax(120px,1fr))">${MEAS.map((m, i) => `<label class="f">${m}<input id="tj-m${i}" type="number" inputmode="decimal" step="0.25" value="${v('#tj-m' + i)}"></label>`).join('')}</div>
    <div class="grid2"><label class="f">Price<input id="tj-price" type="number" inputmode="decimal" min="0" value="${v('#tj-price')}"></label><label class="f">Currency<select id="tj-cur"><option value="USD">US$</option><option value="LRD">L$</option></select></label></div>
    ${payBox(0, 'Deposit now')}
    <button class="btn go block lg" data-act="tj_save">Save order</button>`, { wide: true });
};
acts.tj_save = () => {
  const g = id => $(id).value.trim(), name = g('#tj-name'), price = parseFloat(g('#tj-price'));
  if (!name || !g('#tj-phone')) return toast('Write the customer name and phone');
  if (!g('#tj-garment')) return toast('Write what to sew');
  if (!(price > 0)) return toast('Enter the price');
  const meas = {}; MEAS.forEach((m, i) => { const x = g('#tj-m' + i); if (x) meas[m] = Number(x); });
  let p = null; if (($('#xp-amt') || {}).value) { p = readPay(null); if (!p) return; }
  const c = findOrCreate({ name, phone: g('#tj-phone') });
  const j = S.save('tailoring_jobs', { number: M.nextNumber('T'), customer_id: c.id, name, phone: g('#tj-phone'), garment: g('#tj-garment'), style: g('#tj-style'), fabric: g('#tj-fabric'),
    measurements: meas, price, currency: $('#tj-cur').value, due: g('#tj-due') || null, stage: 'measured', stages: { measured: nowIso() } });
  if (p) S.save('payments', { ...p, job_id: j.id, receipt_no: j.number, ref: p.ref || 'Tailoring deposit' });
  M.log('New tailoring order', `${j.number} · ${name} · ${j.garment} · ${money(price, j.currency)}`);
  closeModal(); A.view = 'tailoring'; render(); toast('Tailoring order ' + j.number + ' saved');
};
acts.tj_open = el => {
  const j = S.get('tailoring_jobs', el.dataset.id), paid = jobPaid(j), left = Math.max(0, r2(jobUsd(j) - paid));
  redraw = () => acts.tj_open(el);
  const msg = `Hello ${j.name}, your ${j.garment} is ready at ${M.bizName()}! ${left > 0.005 ? 'Balance to pay: ' + usd(left) + '. ' : ''}Thank you.`;
  openModal(`${mhead(esc(j.name) + ' · ' + esc(j.garment))}
    <div class="due"><div><small>${left > 0.005 ? 'Still to pay' : 'Fully paid'}</small><strong class="num">${usd(left)}</strong></div><div style="text-align:right"><small>${esc(j.number || '')} · price ${money(j.price, j.currency)}</small><br><b>Due ${fmtD(j.due)}</b></div></div>
    <div class="steps" style="margin-bottom:12px">${STAGES.map(([k, l]) => `<button class="chip${j.stage === k ? ' on' : ''}" data-act="tj_stage" data-id="${j.id}" data-v="${k}">${l}</button>`).join('')}</div>
    <p class="small">${j.style ? '<b>Style:</b> ' + esc(j.style) + ' · ' : ''}${j.fabric ? '<b>Fabric:</b> ' + esc(j.fabric) : ''}</p>
    <table class="small" style="margin-bottom:12px"><tbody><tr>${Object.entries(j.measurements || {}).map(([k, v]) => `<td><span class="mut">${esc(k)}</span><br><b>${v}"</b></td>`).join('') || '<td class="mut">No measurements</td>'}</tr></tbody></table>
    ${left > 0.005 ? payBox(left, 'Payment') + `<button class="btn go block" data-act="tj_pay" data-id="${j.id}">Take payment</button>` : ''}
    <a class="btn block" style="margin-top:10px" target="_blank" rel="noopener" href="https://wa.me/${waNumber(j.phone)}?text=${encodeURIComponent(msg)}" data-act="tj_wa" data-id="${j.id}">Send “ready” message on WhatsApp</a>`, { wide: true });
};
acts.tj_stage = el => {
  const j = S.get('tailoring_jobs', el.dataset.id), k = el.dataset.v;
  if (k === 'collected' && jobUsd(j) - jobPaid(j) > 0.01) return toast('Take the balance first');
  j.stage = k; j.stages = { ...(j.stages || {}), [k]: nowIso() }; S.save('tailoring_jobs', j);
  M.log('Tailoring stage', `${j.number} · ${j.name} · ${k}`);
  render(); acts.tj_open(el);
  if (k === 'ready') toast('Ready! Send the customer the WhatsApp message.');
};
acts.tj_pay = el => {
  const j = S.get('tailoring_jobs', el.dataset.id), p = readPay(jobUsd(j) - jobPaid(j)); if (!p) return;
  S.save('payments', { ...p, job_id: j.id, receipt_no: j.number, ref: p.ref || 'Tailoring' });
  M.log('Tailoring payment', `${j.number} · ${money(p.amount, p.currency)}`);
  render(); acts.tj_open(el); toast('Payment saved');
};
acts.tj_wa = () => M.log('Sent tailoring ready message');

// =====================================================================
// Exchanges and returns
// =====================================================================
export const exchangeDays = () => Number(M.settings().exchangeDays) || 7;
const returnedQty = (o, lineId) => (o.returns || []).filter(r => r.line_id === lineId).reduce((a, r) => a + Number(r.qty), 0);
// Find a receipt by its number (or pick a recent one).
export function findReceipt() {
  const st = M.settings(), from = isoIn(-exchangeDays() - 1);
  const recent = S.all('orders', o => o.status === 'paid' && !o.return_of && o.place !== 'Return' && o.closed_at && dayKey(o.closed_at, st.dayEnd) >= from).sort((a, b) => b.closed_at.localeCompare(a.closed_at)).slice(0, 30);
  openModal(`${mhead('Exchange or return')}
    <label class="f">Receipt number<input id="ex-no" placeholder="e.g. A-1001" data-enter="ex_find" autofocus></label>
    <button class="btn pri block" data-act="ex_find">Find</button>
    <h3 style="margin-top:16px">Recent sales</h3><div class="list">${recent.map(o => `<button class="li" data-act="ex_open" data-id="${o.id}"><div class="grow"><b>${esc(o.number)}</b><br><span class="mut small">${dtm(o.closed_at)} · ${esc(M.orderLines(o.id).filter(l => !l.void).map(l => l.name).join(', ').slice(0, 70))}</span></div><b class="num">${usd(o.total_usd)}</b></button>`).join('') || '<p class="mut">No sales in the last days.</p>'}</div>`, { wide: true });
}
acts.ex_start = () => findReceipt();
acts.ex_find = () => {
  const n = $('#ex-no').value.trim().toUpperCase(), o = S.all('orders', x => String(x.number).toUpperCase() === n && x.status === 'paid')[0];
  if (!o) return toast('No paid sale with that number');
  acts.ex_open({ dataset: { id: o.id } });
};
acts.ex_open = async el => {
  const o = S.get('orders', el.dataset.id), days = Math.floor((Date.now() - new Date(o.closed_at)) / 86400000);
  if (days > exchangeDays()) { const ok = await approve(`Sale ${o.number} was ${days} days ago (the rule is ${exchangeDays()} days)`, true); if (!ok) return; }
  const lines = M.orderLines(o.id).filter(l => !l.void && l.item_id && Number(l.qty) > 0);
  openModal(`${mhead('What is coming back? · ' + esc(o.number))}
    <p class="mut small" style="margin-top:0">Sold ${dtm(o.closed_at)}. Choose how many of each item the customer brings back.</p>
    <table><tbody>${lines.map(l => { const max = Number(l.qty) - returnedQty(o, l.id); return `<tr><td>${esc(l.name)}<br><span class="mut small">${money(l.price, l.currency)} each${max < Number(l.qty) ? ' · ' + (Number(l.qty) - max) + ' already returned' : ''}</span></td>
      <td class="n"><select class="ex-q" data-id="${l.id}" style="width:80px">${Array.from({ length: max + 1 }, (_, i) => `<option>${i}</option>`).join('')}</select></td></tr>`; }).join('')}</tbody></table>
    <div class="grid2" style="margin-top:14px;gap:10px"><button class="btn go lg" data-act="ex_swap" data-id="${o.id}">Exchange for something else</button><button class="btn lg" data-act="ex_refund" data-id="${o.id}">Give money back</button></div>
    <p class="mut small">Giving money back needs the owner or a manager.</p>`, { wide: true });
};
function chosen(o) {
  return [...document.querySelectorAll('.ex-q')].map(s => ({ l: S.get('order_items', s.dataset.id), q: Number(s.value) })).filter(x => x.q > 0 && x.l);
}
// Put the returned pieces back in stock (same size/colour, same number of pieces per carton).
function backInStock(o, pick, by) {
  for (const { l, q } of pick) {
    const mi = S.get('menu_items', l.item_id);
    if (mi && mi.stock_item_id) S.save('stock_moves', { stock_item_id: mi.stock_item_id, kind: 'return', qty: q * (Number(l.per) || 1) * (Number(mi.stock_per_sale) || 1), variant: l.variant || null, ref: 'Return ' + o.number, by_name: by, at: nowIso() });
  }
  o.returns = [...(o.returns || []), ...pick.map(({ l, q }) => ({ line_id: l.id, qty: q, at: nowIso(), by }))];
  S.save('orders', o);
}
const negLines = (orderId, pick) => pick.forEach(({ l, q }) => S.save('order_items', { order_id: orderId, item_id: null, name: 'Returned: ' + l.name, qty: -q, price: l.price, currency: l.currency, area: l.area, station: 'none', options: [], note: '', sent_qty: 0, void: false, variant: l.variant || null }));
acts.ex_swap = el => {
  const o = S.get('orders', el.dataset.id), pick = chosen(o); if (!pick.length) return toast('Choose what is coming back');
  backInStock(o, pick, A.user.name);
  const n = S.save('orders', { number: M.nextNumber(), status: 'open', place: 'Counter', table_label: 'Exchange for ' + o.number, return_of: o.id, customer_id: o.customer_id || null,
    discount_pct: 0, service_pct: 0, tax_pct: 0, rate: M.rate(), total_usd: 0, total_lrd: 0, opened_at: nowIso() });
  negLines(n.id, pick); M.refreshTotals(n);
  M.log('Exchange started', `${o.number} · ${pick.map(x => x.q + '× ' + x.l.name).join(', ')}`);
  closeModal(); A.view = 'sell'; A.orderId = n.id; render();
  toast('Items are back in stock. Now add what the customer takes instead.');
};
acts.ex_refund = async el => {
  const o = S.get('orders', el.dataset.id), pick = chosen(o); if (!pick.length) return toast('Choose what is coming back');
  const r = o.rate || M.rate(), usdBack = pick.reduce((a, { l, q }) => a + q * Number(l.price) / (l.currency === 'LRD' ? r : 1), 0) * (1 - (Number(o.discount_pct) || 0) / 100);
  const allLrd = pick.every(x => x.l.currency === 'LRD');
  const ok = await approve(`Give back ${allLrd ? lrd(usdBack * r) : usd(usdBack)} for ${pick.map(x => x.q + '× ' + x.l.name).join(', ')} (sale ${o.number})`, true); if (!ok) return;
  backInStock(o, pick, ok.by);
  const now = nowIso();
  const n = S.save('orders', { number: M.nextNumber(), status: 'paid', place: 'Return', table_label: 'Money back for ' + o.number, return_of: o.id, customer_id: o.customer_id || null,
    discount_pct: Number(o.discount_pct) || 0, service_pct: 0, tax_pct: 0, rate: r, total_usd: 0, total_lrd: 0, opened_at: now, closed_at: now, note: ok.reason });
  negLines(n.id, pick); M.refreshTotals(n);
  S.save('payments', { order_id: n.id, method: 'Cash', currency: allLrd ? 'LRD' : 'USD', amount: allLrd ? -Math.round(usdBack * r) : -r2(usdBack), ref: 'Money given back', rate: r, received_by: A.user.name, received_at: now, receipt_no: n.number });
  M.log('Gave money back', `${o.number} · ${usd(usdBack)} · ${ok.reason} · approved by ${ok.by}`);
  closeModal(); render(); showReceipt(n.id, true); toast('Give the customer ' + (allLrd ? lrd(usdBack * r) : usd(usdBack)));
};

// =====================================================================
// Customers: sizes and new-arrival messages
// =====================================================================
acts.na_open = () => {
  const size = (($('#na-size') || {}).value || '').trim().toLowerCase();
  const msg = ($('#na-msg') || {}).value ?? `Hello {name}! New arrivals just landed at ${M.bizName()} 👗✨ Come and see before they are gone.${M.settings().address ? ' ' + M.settings().address : ''}`;
  const L = S.all('customers', c => c.phone && !c.blocked && (!size || String(c.sizes || '').toLowerCase().split(/[ ,]+/).includes(size))).sort((a, b) => a.name.localeCompare(b.name));
  openModal(`${mhead('Tell customers about new arrivals')}
    <label class="f">Message ({name} becomes the customer's first name)<textarea id="na-msg" rows="3">${esc(msg)}</textarea></label>
    <label class="f">Only customers who wear this size (optional)<input id="na-size" value="${esc(size)}" placeholder="M, 38, XL…" data-enter="na_open"></label>
    <p class="mut small">${L.length} customer${L.length === 1 ? '' : 's'}. Tap Send for each one: WhatsApp opens with the message ready.</p>
    <div class="list">${L.map(c => `<div class="li"><div class="grow"><b>${esc(c.name)}</b><br><span class="mut small">${esc(c.phone)}${c.sizes ? ' · sizes ' + esc(c.sizes) : ''}</span></div><button class="btn sm go" data-act="na_send" data-id="${c.id}">Send</button></div>`).join('')}</div>`, { wide: true });
};
acts.na_send = el => {
  const c = S.get('customers', el.dataset.id), text = $('#na-msg').value.replace(/\{name\}/g, String(c.name).split(' ')[0]);
  window.open(`https://wa.me/${waNumber(c.phone)}?text=${encodeURIComponent(text)}`, '_blank');
  el.textContent = 'Sent ✓'; el.classList.remove('go'); M.log('Sent new-arrivals message', c.name);
};

// =====================================================================
// Slow sellers and markdowns
// =====================================================================
// Products with stock that have not sold for 30 days (and were added more than 30 days ago).
export function slowSellers(days = 30) {
  const since = new Date(Date.now() - days * 86400000).toISOString(), out = [];
  const sold = new Set(S.all('stock_moves', m => m.kind === 'sale' && m.at >= since).map(m => m.stock_item_id));
  for (const m of S.all('menu_items', x => x.stock_item_id && x.active !== false && x.created_at < since))
    if (!sold.has(m.stock_item_id) && onHand(m.stock_item_id) > 0) out.push(m);
  return out;
}
acts.md_open = el => {
  const m = S.get('menu_items', el.dataset.id), was = Number(m.was_price) || Number(m.price);
  openModal(`${mhead('Mark down ' + esc(m.name))}
    <p class="mut" style="margin-top:0">Normal price ${money(was, m.currency)}. The till shows the old price crossed out.</p>
    <div class="chips" style="flex-wrap:wrap;margin-bottom:12px">${[10, 20, 30, 40, 50].map(p => `<button class="chip" data-act="md_pct" data-v="${p}" data-was="${was}">${p}% off</button>`).join('')}</div>
    <label class="f">New price<input id="md-price" type="number" inputmode="decimal" min="0" step="0.01" value="${m.was_price ? m.price : ''}"></label>
    <button class="btn go block lg" data-act="md_save" data-id="${m.id}">Save the sale price</button>
    ${m.was_price ? `<button class="btn block" style="margin-top:10px" data-act="md_end" data-id="${m.id}">End the sale (back to ${money(m.was_price, m.currency)})</button>` : ''}`);
};
acts.md_pct = el => { $('#md-price').value = r2(Number(el.dataset.was) * (1 - Number(el.dataset.v) / 100)); };
acts.md_save = el => {
  const m = S.get('menu_items', el.dataset.id), p = parseFloat($('#md-price').value), was = Number(m.was_price) || Number(m.price);
  if (!(p >= 0) || p >= was) return toast('The sale price must be lower than ' + money(was, m.currency));
  m.was_price = was; m.price = p; S.save('menu_items', m);
  M.log('Marked down a product', `${m.name} · ${money(was, m.currency)} → ${money(p, m.currency)}`);
  closeModal(); render(); toast('Sale price saved');
};
acts.md_end = el => {
  const m = S.get('menu_items', el.dataset.id); m.price = Number(m.was_price); m.was_price = null; S.save('menu_items', m);
  M.log('Ended a markdown', m.name); closeModal(); render(); toast('Back to the normal price');
};

// =====================================================================
// Price tags with barcodes (Code 128)
// =====================================================================
const C128 = '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'.split(' ');
// An SVG barcode a normal scanner reads.
export function barcodeSvg(text, h = 40) {
  const vals = [...String(text)].map(c => Math.max(0, Math.min(94, c.charCodeAt(0) - 32)));
  const sum = vals.reduce((a, v, i) => a + v * (i + 1), 104) % 103;
  const codes = [104, ...vals, sum, 106];
  let x = 10, bars = '';
  for (const c of codes) [...C128[c]].forEach((w, i) => { if (i % 2 === 0) bars += `<rect x="${x}" y="0" width="${w}" height="${h}"/>`; x += Number(w); });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x + 10} ${h}" preserveAspectRatio="none" style="width:100%;height:${h}px">${bars}</svg>`;
}
acts.tg_open = el => {
  const m = S.get('menu_items', el.dataset.id);
  const rows = m.variants ? (m.variants.colours.length ? m.variants.colours : ['']).flatMap(c => m.variants.sizes.map(z => variantKey(c, z))) : [''];
  const st = m.variants ? variantStock(m.stock_item_id) : null, n = Math.max(0, Math.round(onHand(m.stock_item_id)));
  openModal(`${mhead('Price tags · ' + esc(m.name))}
    <p class="mut" style="margin-top:0">How many tags to print. Each tag has the price and a barcode the till can scan.</p>
    <table><tbody>${rows.map((v, i) => `<tr><td>${esc(v || m.name)}</td><td class="n"><input class="tg-n" data-v="${esc(v)}" type="number" min="0" style="width:80px" value="${v ? Math.max(0, Math.round(st[v] || 0)) : n}"></td></tr>`).join('')}</tbody></table>
    <button class="btn pri block lg" style="margin-top:12px" data-act="tg_print" data-id="${m.id}">Print tags</button>`);
};
acts.tg_print = el => {
  const m = S.get('menu_items', el.dataset.id);
  if (!m.barcode) { m.barcode = '20' + String(Date.now()).slice(-10); S.save('menu_items', m); }
  const tags = [];
  for (const i of document.querySelectorAll('.tg-n')) for (let k = 0; k < Math.min(200, Number(i.value) || 0); k++) tags.push(i.dataset.v);
  if (!tags.length) return toast('Choose how many tags');
  const w = window.open('', '_blank'); if (!w) return toast('Allow pop-ups to print tags');
  w.document.write(`<!doctype html><title>Price tags</title><style>body{font-family:Inter,Arial,sans-serif;margin:8mm}.g{display:grid;grid-template-columns:repeat(4,1fr);gap:4mm}.t{border:1px dashed #999;padding:3mm;text-align:center;break-inside:avoid}.b{font-size:9px;color:#555}.n{font-weight:700;font-size:12px}.v{font-size:11px}.p{font-size:18px;font-weight:800;margin:1mm 0}.c{font:10px monospace}s{color:#777;font-size:11px}@media print{.t{border-color:#ccc}}</style>
    <div class="g">${tags.map(v => `<div class="t"><div class="b">${esc(M.bizName())}</div><div class="n">${esc(m.name)}</div>${v ? `<div class="v">${esc(v)}</div>` : ''}<div class="p">${m.was_price ? `<s>${money(m.was_price, m.currency)}</s> ` : ''}${money(m.price, m.currency)}</div>${barcodeSvg(m.barcode)}<div class="c">${esc(m.barcode)}</div></div>`).join('')}</div><script>setTimeout(()=>print(),300)<\/script>`);
  w.document.close();
  M.log('Printed price tags', `${m.name} · ${tags.length}`);
  closeModal();
};

// =====================================================================
// Supermarket: piece or carton, wholesale prices
// =====================================================================
export function pickUnit(m, wholesale, onPick) {
  const each = wholesale && m.wholesale_price != null ? Number(m.wholesale_price) : M.priceNow(m);
  const carton = Number(m.pack_price) || each * Number(m.pack_size);
  acts._pu = el => { closeModal(); onPick(el.dataset.v); };
  openModal(`${mhead(esc(m.name))}<div class="sizes" style="grid-template-columns:1fr 1fr">
    <button class="sz" data-act="_pu" data-v="piece"><b>One piece</b><small>${money(each, m.currency)}</small></button>
    <button class="sz" data-act="_pu" data-v="carton"><b>${(n => n[0].toUpperCase() + n.slice(1))(packName(m))} of ${fmtQ(m.pack_size)}</b><small>${money(carton, m.currency)}</small></button></div>`);
}
// The price of one line for this bill: wholesale piece price, or carton price.
export function unitPrice(m, unit, wholesale) {
  const each = wholesale && m.wholesale_price != null ? Number(m.wholesale_price) : M.priceNow(m);
  return unit === 'carton' ? (Number(m.pack_price) || each * Number(m.pack_size)) : each;
}
// Switch a bill to wholesale prices (or back) and re-price its lines.
export function setWholesale(o, on) {
  o.wholesale = on; S.save('orders', o);
  for (const l of M.orderLines(o.id)) {
    if (l.void || !l.item_id || Number(l.qty) < 0) continue;
    const m = S.get('menu_items', l.item_id); if (!m) continue;
    const p = unitPrice(m, Number(l.per) > 1 ? 'carton' : 'piece', on);
    if (Number(l.price) !== p) { l.price = p; S.save('order_items', l); }
  }
  M.refreshTotals(o);
  M.log(on ? 'Wholesale prices on' : 'Wholesale prices off', o.number);
}

// Money: sales by till (each device is a till).
export function byTill(pays) {
  const names = Object.fromEntries(S.all('devices').map(d => [d.code, d.name]));
  const by = {}; for (const p of pays) { const k = names[p.device] || (p.device ? 'Till ' + p.device : 'This device'); by[k] = (by[k] || 0) + M.payUsd(p); }
  return Object.entries(by).sort((a, b) => b[1] - a[1]);
}
