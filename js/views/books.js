// Books: profit and loss by month or year, the cash book, what the business owns and owes,
// bills to pay (suppliers, rent, light…) and the monthly report PDF for the bank or the owner.
// Everything here is worked out from what the till already records.
import * as S from '../store.js';
import * as M from '../model.js';
import * as MOD from '../modules.js';
import * as Y from '../sync.js';
import * as K from '../pdfkit.js';
import { $, esc, usd, lrd, money, nowIso, toast, dayKey, dtm } from '../util.js';
import { A, acts, render, openModal, closeModal, mhead } from '../ui.js';
import { unitCostUsd, onHand } from './stock.js';
import { owedOf, owedUsd, openPurchase } from './purchases.js';
import { accountOf } from './shifts.js';
import { insuranceOwed } from './insurance.js';
import { saveBlob } from '../print.js';
import { taxSet, salesTax, taxPart, monthDays, monthName, addMonths } from '../tax.js';
import { taxItems } from './taxes.js';
import { owedOnCards, expiredLeft, masked as gcMasked } from './giftcards.js';

const r2 = v => Math.round(v * 100) / 100;
const toUsd = (a, c, r = M.rate()) => Number(a) / (c === 'LRD' ? r : 1);
export const PAID_FROM = [['drawer', 'Cash from the drawer'], ['office', 'Cash from the office / safe'], ['bank', 'Bank'], ['orange', 'Orange Money'], ['mtn', 'MTN MoMo']];
const fromLabel = k => (PAID_FROM.find(x => x[0] === k) || [k, k])[1];
const thisMonth = () => M.today().slice(0, 7);
export const yearDays = y => { const out = [], t = M.today(); for (let m = 1; m <= 12; m++) for (const d of monthDays(`${y}-${String(m).padStart(2, '0')}`)) if (d <= t) out.push(d); return out; };

// ---------- Profit and loss ----------
const OTHER = [['gift_type', 'Giving'], ['document_id', 'Invoices paid'], ['job_id', 'Tailoring'], ['rental_id', 'Rentals'], ['repair_id', 'Repairs']];
export function profitLoss(D) {
  const st = M.settings(), t = taxSet(), set = new Set(D), inP = x => x && set.has(dayKey(x, st.dayEnd));
  const months = [...new Set(D.map(d => d.slice(0, 7)))];
  const paid = S.all('orders', o => o.status === 'paid' && inP(o.closed_at));
  const sales = paid.reduce((a, o) => a + Number(o.total_usd || 0), 0);
  // tax inside sales (GST now, VAT once switched on)
  let tax = 0; const taxName = new Set();
  if (t.gstOn) for (const o of paid) { const s = salesTax(dayKey(o.closed_at, st.dayEnd), t); taxName.add(s.name); tax += taxPart(Number(o.total_usd || 0), s.pct, t.included); }
  // what the goods sold cost (from the cost price of each item or recipe)
  const ids = new Set(paid.map(o => o.id)); let cogs = 0, noCost = new Set();
  for (const l of S.all('order_items', l => ids.has(l.order_id) && !l.void && l.item_id)) {
    const mi = S.get('menu_items', l.item_id); if (!mi) continue;
    const c = unitCostUsd(mi);
    if (c == null) { if (mi.stock_item_id || (mi.recipe || []).length) noCost.add(mi.name); continue; }
    cogs += Number(l.qty) * (Number(l.per) || 1) * c;
  }
  // other money that is income but not a sale at the till
  const other = {};
  for (const p of S.all('payments', p => !p.void && !p.old && !p.order_id && M.isMoney(p) && inP(p.received_at))) {
    const k = OTHER.find(([f]) => p[f]); if (k) other[k[1]] = (other[k[1]] || 0) + M.payUsd(p);
    // a room deposit kept when the guest cancelled or did not come
    if (p.reservation_id) { const b = S.get('reservations', p.reservation_id); if (b && ['cancelled', 'no_show'].includes(b.status)) other['Room deposits kept'] = (other['Room deposits kept'] || 0) + M.payUsd(p); }
  }
  const momo = S.all('momo_tx', x => inP(x.at) && Number(x.commission)).reduce((a, x) => a + toUsd(x.commission, x.currency, M.rateOn(dayKey(x.at, st.dayEnd))), 0);
  if (momo) other['Mobile money commission'] = momo;
  // gift cards that ended with money still on them: the business keeps that money
  const gcGone = MOD.has('giftcards') || S.all('gift_cards').length ? expiredLeft(D) : 0;
  if (gcGone > 0.004) other['Gift cards ended, not spent'] = gcGone;
  const otherTot = Object.values(other).reduce((a, v) => a + v, 0);
  // costs: every expense except stock bought (already in "cost of goods") and salaries (from payroll)
  const costs = {};
  for (const e of S.all('expenses', e => set.has(e.day) && !/^Supplier/.test(e.description) && !/^Salary/.test(e.description))) {
    const k = String(e.description).split(/[:·(]/)[0].trim() || 'Other';
    costs[k] = (costs[k] || 0) + toUsd(e.amount, e.currency, M.rateOn(e.day));   // L$ costs at that day's rate, so past months do not change when the rate moves
  }
  const slips = S.all('payroll', x => months.includes(x.period) && x.status === 'paid');
  // staff pay, plus what the business adds for NASSCORP (the worker's part is inside their pay)
  const staff = slips.reduce((a, x) => a + Number(x.base || 0) + Number(x.commission || 0) + Number(x.bonus || 0) + Number(x.nass_er || 0), 0);
  if (staff) costs['Staff pay'] = staff;
  const costRows = Object.entries(costs).sort((a, b) => b[1] - a[1]);
  const costTot = costRows.reduce((a, x) => a + x[1], 0);
  const net = sales - tax, gross = net - cogs;
  return { D, months, paid, sales, tax, taxName: [...taxName].join(' / ') || 'GST', net, cogs, noCost: [...noCost], gross, other, otherTot, costRows, costTot, staff, profit: gross + otherTot - costTot };
}

// ---------- Cash book: every bit of money in and out, day by day ----------
export function cashBook(ym) {
  const st = M.settings(), days = monthDays(ym).filter(d => d <= M.today());
  const rows = [];
  for (const p of S.all('payments', p => !p.void && !p.old && M.isMoney(p) && days.includes(dayKey(p.received_at, st.dayEnd))))
    rows.push({ day: dayKey(p.received_at, st.dayEnd), at: p.received_at, what: inWhat(p), how: p.method, cur: p.currency, amt: Number(p.amount) });
  for (const e of S.all('expenses', e => days.includes(e.day)))
    rows.push({ day: e.day, at: e.created_at || e.day, what: e.description, how: fromLabel(e.paid_from || 'drawer'), cur: e.currency, amt: -Number(e.amount) });
  for (const p of S.all('purchases')) for (const x of p.payments || []) if (days.includes(x.date) && x.method !== 'Cash from the drawer')
    rows.push({ day: x.date, at: x.at || x.date, what: 'Supplier: ' + (p.supplier_name || '') + ' (' + p.number + ')', how: x.method, cur: p.currency, amt: -Number(x.amount) });
  for (const x of S.all('payroll', x => x.status === 'paid' && x.paid_at && x.method !== 'Cash from the drawer' && days.includes(dayKey(x.paid_at, st.dayEnd))))
    rows.push({ day: dayKey(x.paid_at, st.dayEnd), at: x.paid_at, what: 'Salary ' + monthName(x.period) + ': ' + x.staff_name, how: x.method, cur: x.currency, amt: -(x.currency === 'LRD' ? Math.round(Number(x.net) * M.rate()) : Number(x.net)) });
  for (const x of S.all('tax_payments', x => days.includes(x.paid_on)))
    rows.push({ day: x.paid_on, at: x.created_at || x.paid_on, what: 'Tax: ' + x.name, how: x.method || 'Bank', cur: x.currency, amt: -Number(x.amount) });
  rows.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const tot = { inU: 0, inL: 0, outU: 0, outL: 0 };
  for (const x of rows) tot[(x.amt >= 0 ? 'in' : 'out') + (x.cur === 'LRD' ? 'L' : 'U')] += Math.abs(x.amt);
  return { rows, tot };
}
function inWhat(p) {
  if (p.order_id) { const o = S.get('orders', p.order_id); return (Number(p.amount) < 0 ? 'Change · sale ' : 'Sale ') + ((o && o.number) || p.receipt_no || ''); }
  if (p.gift_type) return p.gift_type + (p.giver ? ' · ' + p.giver : '');
  if (p.gift_card_id) { const g = S.get('gift_cards', p.gift_card_id); return 'Gift card sold' + (g ? ' · ' + gcMasked(g.code) + (g.to_name ? ' · for ' + g.to_name : '') : ''); }
  if (p.customer_id) { const c = S.get('customers', p.customer_id); return 'Paid on account · ' + ((c && c.name) || ''); }
  return p.ref || p.receipt_no || 'Money in';
}

// ---------- What you own and what you owe ----------
export function ownOwe() {
  const r = M.rate(), b = (M.settings().books || {});
  const stock = S.all('stock_items', s => s.active !== false && s.cost != null).reduce((a, s) => a + Math.max(0, onHand(s.id)) * toUsd(s.cost, s.cost_currency, r), 0);
  const cc = S.all('cash_counts', c => c.counted_usd != null).sort((a, b) => String(b.day).localeCompare(String(a.day)))[0];
  const custs = S.all('customers').reduce((a, c) => a + Math.max(0, accountOf(c).bal), 0);
  const ins = insuranceOwed();
  const own = [
    ['Cash in the drawer' + (cc ? ' (count of ' + cc.day + ')' : ''), cc ? Number(cc.counted_usd) + toUsd(cc.counted_lrd || 0, 'LRD', r) : 0],
    ...['safe', 'bank', 'orange', 'mtn'].map(k => [({ safe: 'Cash in the office / safe', bank: 'Money in the bank', orange: 'Orange Money balance', mtn: 'MTN MoMo balance' })[k], toUsd(b[k] || 0, b[k + 'Cur'] || 'USD', r)]),
    ['Stock on the shelf (at cost)', stock],
    ['Customers owe you', custs],
    ...(ins > 0.004 ? [['Insurance companies owe you', ins]] : []),
    ['Equipment, furniture, vehicles', toUsd(b.equipment || 0, b.equipmentCur || 'USD', r)],
  ];
  const sup = S.all('purchases', p => p.status !== 'cancelled').reduce((a, p) => a + owedUsd(p), 0);
  const bills = openBills().reduce((a, x) => a + toUsd(x.amount, x.currency, r), 0);
  const taxes = taxItems().filter(x => !x.paid && x.amountUsd > 0.004 && x.due <= addMonths(thisMonth(), 1) + '-28').reduce((a, x) => a + x.amountUsd, 0);
  const owe = [['Suppliers', sup], ['Bills not paid yet', bills], ['Taxes worked out, not paid yet', taxes], ...(MOD.has('giftcards') || S.all('gift_cards').length ? [['Gift cards not spent yet', owedOnCards()]] : []), ['Loans', toUsd(b.loans || 0, b.loansCur || 'USD', r)]];
  const ownTot = own.reduce((a, x) => a + x[1], 0), oweTot = owe.reduce((a, x) => a + x[1], 0);
  return { own, owe, ownTot, oweTot, worth: ownTot - oweTot, asOf: b.at || null };
}

// ---------- Bills to pay (rent, light, water, internet…) ----------
export const openBills = () => S.all('bills', x => x.status !== 'paid').sort((a, b) => String(a.due || '9').localeCompare(String(b.due || '9')));
export const billsDue = () => openBills().filter(x => x.due && x.due <= addDays(M.today(), 3));
const addDays = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };

// ===================== screen =====================
let tab = 'pl', mode = 'month', ym = null, yr = null;
export const goBooks = t => { tab = t; };
export function vBooks() {
  if (!ym) ym = thisMonth(); if (!yr) yr = M.today().slice(0, 4);
  const owner = M.isMgr(A.user);
  const tabs = `<div class="chips" style="margin-bottom:14px">${[['pl', 'Profit and loss'], ['cash', 'Cash book'], ['own', 'Own and owe'], ['bills', 'Bills to pay' + (openBills().length ? ' (' + openBills().length + ')' : '')]].map(([k, l]) => `<button class="chip${tab === k ? ' on' : ''}" data-act="bk_tab" data-v="${k}">${l}</button>`).join('')}</div>`;
  const head = `<div class="page-h"><div><h1>Books</h1><span class="mut small">Worked out from your sales, costs and staff pay</span></div>
    <div class="row" style="flex:none">${owner ? '<button class="btn" data-act="bk_cost">+ Add a cost</button>' : ''}<button class="btn pri" data-act="bk_pdf">Monthly report PDF</button></div></div>${tabs}`;
  return head + ({ pl: vPL, cash: vCash, own: vOwn, bills: vBills })[tab]();
}
acts.bk_tab = el => { tab = el.dataset.v; render(); };
acts.bk_m = el => { ym = addMonths(ym, Number(el.dataset.v)); render(); };
acts.bk_y = el => { yr = String(Number(yr) + Number(el.dataset.v)); render(); };
acts.bk_mode = el => { mode = el.dataset.v; render(); };
const monthNav = () => `<div class="row" style="margin-bottom:12px;flex-wrap:wrap;gap:8px"><button class="btn" style="flex:none" data-act="bk_m" data-v="-1" aria-label="Month before">‹</button><b style="flex:none;font-size:18px" id="bk-period">${monthName(ym)}</b><button class="btn" style="flex:none" data-act="bk_m" data-v="1" ${ym >= thisMonth() ? 'disabled' : ''} aria-label="Next month">›</button></div>`;
const yearNav = () => `<div class="row" style="margin-bottom:12px;flex-wrap:wrap;gap:8px"><button class="btn" style="flex:none" data-act="bk_y" data-v="-1">‹</button><b style="flex:none;font-size:18px" id="bk-period">Year ${yr}</b><button class="btn" style="flex:none" data-act="bk_y" data-v="1" ${yr >= M.today().slice(0, 4) ? 'disabled' : ''}>›</button></div>`;
const both = u => `<b class="num">${M.showMain(u)}</b><br><span class="mut small">${M.showOther(u)}</span>`;
const line = (l, u, cls = '', id = '') => `<tr class="${cls}"><td>${l}</td><td class="n"${id ? ` id="${id}"` : ''}>${both(u)}</td></tr>`;

function vPL() {
  const D = mode === 'year' ? yearDays(yr) : monthDays(ym).filter(d => d <= M.today());
  const p = profitLoss(D);
  return `<div class="seg" style="margin-bottom:12px">${[['month', 'Month'], ['year', 'Year']].map(([k, l]) => `<button class="${mode === k ? 'on' : ''}" data-act="bk_mode" data-v="${k}">${l}</button>`).join('')}</div>
    ${mode === 'year' ? yearNav() : monthNav()}
    <div class="grid2" style="gap:14px;align-items:start"><div class="card tbl-scroll"><table><tbody>
      ${line(`Sales (${p.paid.length} sale${p.paid.length === 1 ? '' : 's'})`, p.sales)}
      ${p.tax ? line(`− ${p.taxName} inside your prices`, -p.tax) : ''}
      ${p.tax ? line('<b>Sales without tax</b>', p.net) : ''}
      ${line('− What the goods you sold cost you', -p.cogs)}
      ${line('<b>Gross profit</b>', p.gross, '', 'pl-gross')}
      ${Object.entries(p.other).map(([k, v]) => line('+ ' + esc(k), v)).join('')}
      ${p.costRows.map(([k, v]) => line('− ' + esc(k), -v)).join('')}
      <tr><td><b style="font-size:17px">${p.profit < 0 ? 'Loss' : 'Profit'}</b></td><td class="n" id="pl-profit"><b class="num ${p.profit < 0 ? 'out' : 'in'}" style="font-size:20px">${M.showMain(p.profit)}</b><br><span class="mut small">${M.showOther(p.profit)}</span></td></tr>
    </tbody></table></div>
    <div><div class="card"><h2 style="margin-top:0">In plain words</h2><p>You sold <b>${M.showMain(p.sales)}</b>${p.tax ? `, of which <b>${M.showMain(p.tax)}</b> is ${p.taxName} that belongs to the government` : ''}. The goods cost you <b>${M.showMain(p.cogs)}</b> and running the business cost <b>${M.showMain(p.costTot)}</b>${p.staff ? ` (staff pay ${M.showMain(p.staff)})` : ''}.</p>
      <p>${p.profit >= 0 ? 'You made' : 'You lost'} <b>${M.showMain(Math.abs(p.profit))}</b>${p.sales > 0 ? `, that is ${Math.round(p.profit / p.sales * 100)} cents on every dollar sold` : ''}.</p></div>
      ${p.noCost.length ? `<div class="info" style="margin-top:12px">No cost price yet for ${p.noCost.slice(0, 5).map(esc).join(', ')}${p.noCost.length > 5 ? '…' : ''}. Add the cost in Stock so the profit is right.</div>` : ''}
      <p class="mut small" style="margin-top:12px">Stock you bought is counted when it is sold, not when you pay the supplier. Staff pay comes from the payslips marked paid.</p></div></div>`;
}

function vCash() {
  const { rows, tot } = cashBook(ym);
  return monthNav() + `<div class="grid2" style="gap:12px;margin-bottom:14px"><div class="card"><span class="td-lab">Money in</span><div class="num" style="font-size:22px;font-weight:800" id="cb-in">${usd(tot.inU)} + ${lrd(tot.inL)}</div></div>
      <div class="card"><span class="td-lab">Money out</span><div class="num out" style="font-size:22px;font-weight:800" id="cb-out">${usd(tot.outU)} + ${lrd(tot.outL)}</div></div></div>
    <div class="card tbl-scroll"><table><thead><tr><th>Day</th><th>What</th><th>How</th><th class="n">In</th><th class="n">Out</th></tr></thead><tbody>
    ${rows.map(x => `<tr><td>${x.day.slice(8)}</td><td>${esc(x.what)}</td><td class="mut small">${esc(x.how)}</td><td class="n">${x.amt >= 0 ? money(x.amt, x.cur) : ''}</td><td class="n">${x.amt < 0 ? money(-x.amt, x.cur) : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">Nothing this month.</td></tr>'}
    </tbody></table></div>`;
}

function vOwn() {
  const o = ownOwe(), owner = M.isMgr(A.user);
  const list = L => L.map(([k, v]) => `<div class="li"><div class="grow">${esc(k)}</div><b class="num">${M.showMain(v)}</b></div>`).join('');
  return `<div class="grid2" style="gap:14px;align-items:start">
    <div class="card made"><h2 style="margin-top:0">What you own</h2><div class="list">${list(o.own)}</div><div class="mrow big" style="margin-top:8px"><span>Total</span><b class="num" id="oo-own">${M.showMain(o.ownTot)}</b></div></div>
    <div class="card made"><h2 style="margin-top:0">What you owe</h2><div class="list">${list(o.owe)}</div><div class="mrow big" style="margin-top:8px"><span>Total</span><b class="num out" id="oo-owe">${M.showMain(o.oweTot)}</b></div></div></div>
    <div class="card made" style="margin-top:14px"><div class="mrow big"><span>What the business is worth</span><b class="num ${o.worth < 0 ? 'out' : 'in'}" id="oo-worth">${M.showMain(o.worth)}</b></div><div class="mut small" style="text-align:right">${M.showOther(o.worth)}</div></div>
    ${owner ? `<p class="mut small">Bank, safe, mobile money, equipment and loans are the numbers you type in${o.asOf ? ' (last updated ' + esc(o.asOf) + ')' : ''}. <button class="btn sm" data-act="bk_bal">Update balances</button></p>` : ''}`;
}
acts.bk_bal = () => {
  const b = M.settings().books || {}, f = (k, l) => `<label class="f">${l}<span class="row" style="gap:6px"><input id="bb-${k}" type="number" inputmode="decimal" min="0" value="${b[k] || ''}"><select id="bb-${k}Cur" style="flex:none;width:80px"><option value="USD">US$</option><option value="LRD" ${b[k + 'Cur'] === 'LRD' ? 'selected' : ''}>L$</option></select></span></label>`;
  openModal(`${mhead('Update balances')}<p class="mut" style="margin-top:0">Type what you have today. Leave empty for none.</p>
    <div class="grid2">${f('safe', 'Cash in the office / safe')}${f('bank', 'Money in the bank')}${f('orange', 'Orange Money balance')}${f('mtn', 'MTN MoMo balance')}${f('equipment', 'Equipment, furniture, vehicles (value)')}${f('loans', 'Loans you still owe')}</div>
    <button class="btn go block lg" data-act="bk_balgo">Save</button>`);
};
acts.bk_balgo = async () => {
  const b = { at: M.today() };
  for (const k of ['safe', 'bank', 'orange', 'mtn', 'equipment', 'loans']) { b[k] = Math.max(0, parseFloat($('#bb-' + k).value) || 0); b[k + 'Cur'] = $('#bb-' + k + 'Cur').value; }
  try { await Y.saveBusinessSettings({ ...M.settings(), books: b }); M.log('Updated the balances in Books'); closeModal(); toast('Saved'); render(); }
  catch (e) { toast(navigator.onLine ? e.message : 'Connect to the internet to save'); }
};

function vBills() {
  const sup = S.all('purchases', p => owedOf(p) > 0.004).sort((a, b) => String(a.due_date || '9').localeCompare(String(b.due_date || '9')));
  const t = M.today(), late = d => d && d < t;
  const paid = S.all('bills', x => x.status === 'paid').sort((a, b) => String(b.paid_at).localeCompare(String(a.paid_at))).slice(0, 10);
  return `<div class="page-h" style="margin:0 0 8px"><h2>Bills</h2><button class="btn pri" data-act="bl_new">+ Add a bill</button></div>
    <div class="list" style="margin-bottom:16px">${openBills().map(x => `<div class="li"><div class="grow"><b>${esc(x.name)}</b>${x.repeat === 'month' ? ' <span class="tag">every month</span>' : ''} ${late(x.due) ? '<span class="tag red">late</span>' : ''}<br><span class="mut small">${x.payee ? esc(x.payee) + ' · ' : ''}${x.due ? 'due ' + esc(x.due) : 'no due date'}</span></div><b class="num">${money(x.amount, x.currency)}</b><button class="btn sm go" data-act="bl_pay" data-id="${x.id}">Pay</button></div>`).join('') || '<p class="empty">No bills waiting. Add rent, light, water, internet or loan payments so you never forget them.</p>'}</div>
    <h2 style="margin:0 2px 8px">Suppliers you owe</h2>
    <div class="list" style="margin-bottom:16px">${sup.map(p => `<button class="li" data-act="bl_po" data-id="${p.id}"><div class="grow"><b>${esc(p.supplier_name || 'Supplier')}</b> · ${esc(p.number)} ${late(p.due_date) ? '<span class="tag red">late</span>' : ''}<br><span class="mut small">${p.due_date ? 'due ' + esc(p.due_date) : 'no due date'}</span></div><b class="num">${money(owedOf(p), p.currency)}</b></button>`).join('') || '<p class="empty">You owe no supplier.</p>'}</div>
    ${paid.length ? `<h2 style="margin:0 2px 8px">Paid lately</h2><div class="list">${paid.map(x => `<div class="li"><div class="grow">${esc(x.name)}<br><span class="mut small">${esc(String(x.paid_at).slice(0, 10))} · ${esc(fromLabel(x.paid_from))}</span></div><span class="tag green">${money(x.amount, x.currency)}</span></div>`).join('')}</div>` : ''}`;
}
acts.bl_po = el => openPurchase(el.dataset.id);
acts.bl_new = () => openModal(`${mhead('Add a bill')}<div class="grid2">
  <label class="f">What for<input id="bl-n" placeholder="Rent, light, water, internet…" autofocus></label><label class="f">Pay to (optional)<input id="bl-p"></label>
  <label class="f">Amount<input id="bl-a" type="number" inputmode="decimal" min="0"></label><label class="f">Currency<select id="bl-c"><option value="USD">US$</option><option value="LRD">L$</option></select></label>
  <label class="f">Due date<input id="bl-d" type="date" value="${M.today()}"></label><label class="f">Comes back<select id="bl-r"><option value="none">Only once</option><option value="month">Every month</option></select></label></div>
  <button class="btn go block lg" data-act="bl_save">Save bill</button>`);
acts.bl_save = () => {
  const name = $('#bl-n').value.trim(), a = parseFloat($('#bl-a').value);
  if (!name) return toast('Write what the bill is for'); if (!(a > 0)) return toast('Enter the amount');
  S.save('bills', { name, payee: $('#bl-p').value.trim() || null, amount: a, currency: $('#bl-c').value, due: $('#bl-d').value || null, repeat: $('#bl-r').value, status: 'open' });
  M.log('Added a bill', `${name} · ${money(a, $('#bl-c').value)}`); closeModal(); render();
};
acts.bl_pay = el => {
  const x = S.get('bills', el.dataset.id);
  openModal(`${mhead('Pay ' + esc(x.name))}<div class="grid2"><label class="f">Amount (${x.currency === 'LRD' ? 'L$' : 'US$'})<input id="bp-a" type="number" inputmode="decimal" value="${x.amount}" autofocus></label>
    <label class="f">Paid from<select id="bp-f">${PAID_FROM.map(([k, l]) => `<option value="${k}" ${k === 'bank' ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="f">Reference (optional)<input id="bp-r"></label></div><button class="btn go block lg" data-act="bl_paygo" data-id="${x.id}">Mark paid</button>`);
};
acts.bl_paygo = el => {
  const x = S.get('bills', el.dataset.id), a = parseFloat($('#bp-a').value), from = $('#bp-f').value;
  if (!(a > 0)) return toast('Enter the amount');
  S.save('bills', { ...x, amount: a, status: 'paid', paid_at: nowIso(), paid_from: from, ref: $('#bp-r').value.trim() || null, paid_by: A.user.name });
  S.save('expenses', { day: M.today(), description: x.name + (x.payee ? ' · ' + x.payee : ''), amount: a, currency: x.currency, taken_by: x.payee || x.name, given_by: A.user.name, paid_from: from });
  if (x.repeat === 'month') S.save('bills', { name: x.name, payee: x.payee, amount: x.amount, currency: x.currency, due: x.due ? addMonths(x.due.slice(0, 7), 1) + x.due.slice(7) : null, repeat: 'month', status: 'open' });
  M.log('Paid a bill', `${x.name} · ${money(a, x.currency)} · ${fromLabel(from)}`); closeModal(); render(); toast('Paid');
};

// A cost paid from the bank, the office safe or mobile money (not from the till drawer).
acts.bk_cost = () => openModal(`${mhead('Cost paid from the bank or office')}<p class="mut" style="margin-top:0">For money that did not come out of the till drawer: rent from the bank, fuel from the office safe…</p>
  <label class="f">What for<input id="bc-d" placeholder="Rent, generator fuel, repairs…" autofocus></label>
  <div class="grid2"><label class="f">Amount<input id="bc-a" type="number" inputmode="decimal" min="0"></label><label class="f">Currency<select id="bc-c"><option value="USD">US$</option><option value="LRD">L$</option></select></label>
  <label class="f">Paid from<select id="bc-f">${PAID_FROM.filter(x => x[0] !== 'drawer').map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label><label class="f">Day<input id="bc-day" type="date" value="${M.today()}"></label></div>
  <button class="btn go block lg" data-act="bk_costgo">Save</button>`);
acts.bk_costgo = () => {
  const d = $('#bc-d').value.trim(), a = parseFloat($('#bc-a').value);
  if (!d) return toast('Write what it was for'); if (!(a > 0)) return toast('Enter the amount');
  S.save('expenses', { day: $('#bc-day').value || M.today(), description: d, amount: a, currency: $('#bc-c').value, taken_by: null, given_by: A.user.name, paid_from: $('#bc-f').value });
  M.log('Recorded a cost', `${d} · ${money(a, $('#bc-c').value)} · ${fromLabel($('#bc-f').value)}`); closeModal(); render(); toast('Saved');
};

// ===================== Monthly report PDF =====================
acts.bk_pdf = () => monthlyPdf(ym || thisMonth());
export async function monthlyPdf(month) {
  const D = monthDays(month).filter(d => d <= M.today()), p = profitLoss(D), cb = cashBook(month), o = ownOwe(), st = M.settings(), r = M.rate();
  const prev = profitLoss(monthDays(addMonths(month, -1)));
  const P = await K.newDoc('main', 'Monthly report', [['Month', monthName(month)], ['TIN', st.tin || '—'], ['Exchange rate', 'L$' + r + ' = US$1'], ['Printed', dtm(Date.now()) + (A.user ? ' · ' + A.user.name : '')]], { subtitle: M.bizName() });
  const pct = (a, b) => b ? (a >= b ? '+' : '') + Math.round((a - b) / Math.abs(b) * 100) + '% on last month' : '';
  K.tiles(P, [
    { label: 'Sales', value: usd(p.sales), sub: pct(p.sales, prev.sales) || p.paid.length + ' sale(s)' },
    { label: p.profit < 0 ? 'Loss' : 'Profit', value: usd(p.profit), sub: lrd(p.profit * r), tone: p.profit < 0 ? 'bad' : 'good' },
    { label: 'Money in', value: usd(cb.tot.inU), sub: '+ ' + lrd(cb.tot.inL) },
    { label: 'Money out', value: usd(cb.tot.outU), sub: '+ ' + lrd(cb.tot.outL) }]);
  K.heading(P, 'Profit and loss', 'in US$');
  K.table(P, [{ h: '', w: 130 }, { h: 'US$', w: 50, a: 'right' }], [
    ['Sales', usd(p.sales)], ...(p.tax ? [[p.taxName + ' inside prices', '-' + usd(p.tax)], ['Sales without tax', usd(p.net)]] : []),
    ['Cost of goods sold', '-' + usd(p.cogs)], ['Gross profit', usd(p.gross)],
    ...Object.entries(p.other).map(([k, v]) => ['+ ' + k, usd(v)]), ...p.costRows.map(([k, v]) => ['- ' + k, '-' + usd(v)])],
    { total: [p.profit < 0 ? 'Loss' : 'Profit', usd(p.profit)] });
  K.heading(P, 'What the business owns and owes', 'today');
  K.table(P, [{ h: 'Owns', w: 60 }, { h: 'US$', w: 30, a: 'right' }, { h: 'Owes', w: 60 }, { h: 'US$', w: 30, a: 'right' }],
    Array.from({ length: Math.max(o.own.length, o.owe.length) }, (_, i) => [o.own[i] ? o.own[i][0] : '', o.own[i] ? usd(o.own[i][1]) : '', o.owe[i] ? o.owe[i][0] : '', o.owe[i] ? usd(o.owe[i][1]) : '']),
    { total: ['Total', usd(o.ownTot), 'Total', usd(o.oweTot)] });
  K.muted(P, 'Net worth: ' + usd(o.worth) + ' (' + lrd(o.worth * r) + ')');
  const tx = taxItems().filter(x => x.months.includes(month) || x.due.slice(0, 7) === addMonths(month, 1));
  K.heading(P, 'Taxes');
  if (tx.length) K.table(P, [{ h: 'Tax', w: 70 }, { h: 'Due', w: 30 }, { h: 'Amount', w: 40, a: 'right' }, { h: 'Status', w: 40 }], tx.map(x => [x.title, x.due, lrd(x.amountLrd), x.paid ? 'Paid ' + (x.paid.receipt_no || '') : 'Not paid']));
  else K.muted(P, 'No taxes for this month.');
  K.heading(P, 'Cash book', cb.rows.length + ' entries');
  if (cb.rows.length) K.table(P, [{ h: 'Day', w: 16 }, { h: 'What', w: 78 }, { h: 'How', w: 36 }, { h: 'In', w: 25, a: 'right' }, { h: 'Out', w: 25, a: 'right' }],
    cb.rows.map(x => [x.day.slice(8), x.what, x.how, x.amt >= 0 ? money(x.amt, x.cur) : '', x.amt < 0 ? money(-x.amt, x.cur) : '']),
    { total: ['', 'Total', '', usd(cb.tot.inU) + ' + ' + lrd(cb.tot.inL), usd(cb.tot.outU) + ' + ' + lrd(cb.tot.outL)] });
  else K.muted(P, 'No money in or out.');
  K.signatures(P, ['Prepared by', 'Owner']);
  K.finish(P, M.bizName() + (st.tin ? ' · TIN ' + st.tin : '') + ' · monthly report · ' + monthName(month));
  await saveBlob(P.output('blob'), `${M.bizName()} monthly report ${month}.pdf`, 'application/pdf');
}
