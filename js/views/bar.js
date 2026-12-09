// Bar tools: tabs with a spending limit, crates and empties with deposits, the night count of bottles,
// gate fees at the door, and happy hour (a % off drinks at set hours, see M.happyNow).
import * as S from '../store.js';
import { waDigits } from '../country.js';
import * as M from '../model.js';
import * as MOD from '../modules.js';
import { $, esc, usd, lrd, nowIso, toast, ago, dayKey } from '../util.js';
import { A, acts, inputs, render, openModal, closeModal, mhead, approve } from '../ui.js';
import { openOrder } from './order.js';
import { onHand } from './stock.js';
import { shiftId } from './shifts.js';
import * as Y from '../sync.js';

const fmtQ = n => (Math.round(n * 100) / 100).toLocaleString('en-US');
const fmtD = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const curMoney = (a, c) => c === 'LRD' ? lrd(a) : usd(a);
const toUsd = (a, c) => Number(a) / (c === 'LRD' ? M.rate() : 1);
const waText = t => `https://wa.me/?text=${encodeURIComponent(t)}`;

// =====================================================================
// Tabs: an open bill with the customer's name, phone and a spending limit.
// =====================================================================
export const isTab = o => !!(o && o.tab);
acts.tab_new = () => {
  openModal(`${mhead('Open a tab')}
    <div class="grid2"><label class="f">Customer name<input id="tab-name" autofocus autocomplete="off"></label><label class="f">Phone (for WhatsApp)<input id="tab-phone" type="tel"></label>
    <label class="f">Limit (US$)<input id="tab-limit" type="number" inputmode="decimal" min="0" value="${Number(M.settings().tabMax) || 50}"></label></div>
    <p class="mut small">When the tab goes over its limit, a manager must approve more drinks.</p>
    <button class="btn pri block lg" data-act="tab_go">Open the tab</button>`);
};
acts.tab_go = () => {
  const name = $('#tab-name').value.trim(); if (!name) return toast('Write the customer name');
  const tab = { phone: $('#tab-phone').value.trim(), limit: Math.max(0, parseFloat($('#tab-limit').value) || 0) };
  closeModal(); openOrder(null, { table_id: null, table_label: name, place: 'Tab', tab });
  M.log('Opened a tab', `${name}${tab.limit ? ' · limit ' + usd(tab.limit) : ''}`);
};
// Before adding to a tab: over the limit needs a manager (once per tab).
export async function tabOk(o, addUsd) {
  if (!o || !o.tab || !(Number(o.tab.limit) > 0) || o.tab.ok) return true;
  if (Number(o.total_usd || 0) + addUsd <= Number(o.tab.limit) + 1e-9) return true;
  const ok = await approve(`${o.table_label}'s tab goes over its limit of ${usd(o.tab.limit)}.`);
  if (!ok) return false;
  o.tab = { ...o.tab, ok: ok.by }; S.save('orders', o);
  M.log('Tab over its limit', `${o.table_label} · limit ${usd(o.tab.limit)} · approved by ${ok.by}`);
  return true;
}
export const tabLine = o => o.tab && Number(o.tab.limit) > 0 ? `limit ${usd(o.tab.limit)}${Number(o.total_usd) > Number(o.tab.limit) ? ' · over' : ''}` : 'tab';
// Tabs still open after 12 hours (the night is over).
export const oldTabs = () => S.all('orders', o => o.status === 'open' && o.tab && Date.now() - new Date(o.opened_at) > 12 * 3600000);

// =====================================================================
// Crates and empties
// =====================================================================
const dep = () => { const s = M.settings(); return { crate: Number(s.crateDep) || 0, bottle: Number(s.bottleDep) || 0, cur: s.depCur || 'LRD' }; };
export function emptiesNow() {
  const E = S.all('empties').sort((a, b) => a.at.localeCompare(b.at));
  const outs = E.filter(e => e.kind === 'out' && !e.settled);
  const held = {}; for (const e of outs) held[e.currency] = (held[e.currency] || 0) + Number(e.amount);
  const last = [...E].reverse().find(e => e.kind === 'count');
  const since = E.filter(e => !last || e.at > last.at);
  const here = k => (last ? Number(last[k]) : 0) + since.filter(e => e.kind === 'back').reduce((a, e) => a + Number(e[k]), 0) - since.filter(e => e.kind === 'to_supplier').reduce((a, e) => a + Number(e[k]), 0);
  return { E, outs, held, last, crates: here('crates'), bottles: here('bottles'), outCrates: outs.reduce((a, e) => a + Number(e.crates), 0), outBottles: outs.reduce((a, e) => a + Number(e.bottles), 0) };
}
const KIND = { out: 'Customer took', back: 'Brought back', to_supplier: 'Sent to supplier', count: 'Counted here' };
export function vEmpties() {
  const n = emptiesNow(), d = dep(), heldTxt = Object.entries(n.held).filter(x => x[1]).map(([c, a]) => curMoney(a, c)).join(' + ') || curMoney(0, d.cur);
  const cb = (c, b) => [c ? fmtQ(c) + ' crate' + (c === 1 ? '' : 's') : '', b ? fmtQ(b) + ' bottle' + (b === 1 ? '' : 's') : ''].filter(Boolean).join(', ') || '0';
  return `<div class="page-h"><div><h1>Crates and empties</h1><span class="mut small">Deposit ${curMoney(d.crate, d.cur)} a crate · ${curMoney(d.bottle, d.cur)} a bottle${M.isMgr(A.user) ? ' · change in Settings → Bar' : ''}</span></div>
    <div class="row" style="flex:none;flex-wrap:wrap"><button class="btn pri" data-act="em_out">Customer takes crates</button><button class="btn" data-act="em_sup">Send empties to supplier</button><button class="btn" data-act="em_count">Count empties</button></div></div>
    <div class="grid2" style="gap:14px;margin-bottom:16px">
      <div class="card td-sales"><span class="td-lab">Empties here</span><div class="td-big num" id="em-here">${cb(n.crates, n.bottles)}</div><span class="mut small">${n.last ? 'counted ' + ago(n.last.at) + ', plus returns, minus sent' : 'Count them once to start'}</span></div>
      <div class="card"><span class="td-lab">With customers</span><div class="num" style="font-size:26px;font-weight:800;margin:6px 0" id="em-out">${cb(n.outCrates, n.outBottles)}</div><span class="mut small">Deposit money you are holding: <b>${heldTxt}</b></span></div></div>
    <h2 style="margin:0 2px 10px">Customers who have your crates</h2>
    <div class="list">${n.outs.map(e => `<div class="li"><div class="grow"><b>${esc(e.customer)}</b> ${e.phone ? '· ' + esc(e.phone) : ''}<br><span class="mut small">${cb(Number(e.crates), Number(e.bottles))} · deposit ${curMoney(e.amount, e.currency)} · ${fmtD(e.at)}</span></div>
      ${e.phone ? `<a class="btn sm" target="_blank" rel="noopener" href="https://wa.me/${waDigits(e.phone)}?text=${encodeURIComponent(`Hello ${e.customer}, please bring back the ${cb(Number(e.crates), Number(e.bottles))} to ${M.bizName()} to get your deposit of ${curMoney(e.amount, e.currency)} back. Thank you!`)}">WhatsApp</a>` : ''}
      <button class="btn sm go" data-act="em_back" data-id="${e.id}">Brought back</button></div>`).join('') || '<p class="empty">No crates out with customers.</p>'}</div>
    <h2 style="margin:20px 2px 10px">History</h2>
    <div class="list">${[...n.E].reverse().slice(0, 25).map(e => `<div class="li"><div class="grow">${KIND[e.kind] || e.kind}${e.customer ? ' · ' + esc(e.customer) : ''}${e.ref ? ' · ' + esc(e.ref) : ''}<br><span class="mut small">${fmtD(e.at)} · ${esc(e.by_name || '')}</span></div><span class="num">${cb(Number(e.crates), Number(e.bottles))}</span>${Number(e.amount) ? `<b class="num" style="margin-left:10px">${curMoney(e.amount, e.currency)}</b>` : ''}</div>`).join('') || '<p class="empty">Nothing yet.</p>'}</div>`;
}
const cbInputs = (c = '', b = '') => `<label class="f">Crates<input id="em-c" type="number" inputmode="numeric" min="0" value="${c}" data-in="em_calc"></label><label class="f">Loose bottles<input id="em-b" type="number" inputmode="numeric" min="0" value="${b}" data-in="em_calc"></label>`;
const num = id => Math.max(0, parseFloat(($(id) || {}).value) || 0);
const PAY = [['Cash', 'Cash'], ['Orange Money', 'Orange Money'], ['MTN MoMo', 'MTN MoMo']];
acts.em_out = () => {
  const d = dep();
  openModal(`${mhead('Customer takes crates')}
    <p class="mut" style="margin-top:0">The customer pays a deposit. They get it back when they bring the crates and bottles back.</p>
    <div class="grid2"><label class="f">Customer name<input id="em-name" autofocus autocomplete="off"></label><label class="f">Phone<input id="em-phone" type="tel"></label>
    ${cbInputs()}
    <label class="f">Deposit (${d.cur === 'LRD' ? 'L$' : 'US$'})<input id="em-amt" type="number" inputmode="decimal" min="0"></label>
    <label class="f">Paid by<select id="em-m">${PAY.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
    <label class="f">Transaction ID (mobile money)<input id="em-ref"></label></div>
    <button class="btn go block lg" data-act="em_outgo">Take the deposit</button>`);
};
// Fill in the deposit from the number of crates and bottles.
inputs.em_calc = () => { const a = $('#em-amt'), d = dep(); if (a && !a.dataset.back) a.value = num('#em-c') * d.crate + num('#em-b') * d.bottle || ''; };
acts.em_outgo = () => {
  const name = $('#em-name').value.trim(), c = num('#em-c'), b = num('#em-b'), amt = num('#em-amt'), m = $('#em-m').value, ref = $('#em-ref').value.trim(), d = dep();
  if (!name) return toast('Write the customer name');
  if (!c && !b) return toast('How many crates or bottles?');
  if (m !== 'Cash' && amt && ref.length < 3) return toast('Enter the transaction ID');
  const e = S.save('empties', { kind: 'out', crates: c, bottles: b, amount: amt, currency: d.cur, customer: name, phone: $('#em-phone').value.trim(), ref: ref || null, by_name: A.user.name, at: nowIso() });
  if (amt) S.save('payments', { method: m, currency: d.cur, amount: amt, ref: 'Crate deposit · ' + name + (ref ? ' · ' + ref : ''), rate: M.rate(), received_by: A.user.name, received_at: nowIso(), shift_id: shiftId(), empties_id: e.id });
  M.log('Crate deposit taken', `${name} · ${c} crates, ${b} bottles · ${curMoney(amt, d.cur)}`);
  closeModal(); render(); toast('Deposit saved');
};
acts.em_back = el => {
  const e = S.get('empties', el.dataset.id); if (!e) return;
  openModal(`${mhead(esc(e.customer) + ' brought back')}
    <p class="mut" style="margin-top:0">They took ${fmtQ(e.crates)} crates and ${fmtQ(e.bottles)} bottles and paid ${curMoney(e.amount, e.currency)}.</p>
    <div class="grid2">${cbInputs(e.crates, e.bottles)}
    <label class="f">Deposit to give back (${e.currency === 'LRD' ? 'L$' : 'US$'})<input id="em-amt" type="number" inputmode="decimal" min="0" value="${e.amount}" data-back="1"></label></div>
    <p class="mut small">If something is missing, give back less. What you keep pays for the missing crates or bottles.</p>
    <button class="btn go block lg" data-act="em_backgo" data-id="${e.id}">Give back the deposit</button>`);
};
acts.em_backgo = el => {
  const e = S.get('empties', el.dataset.id), c = num('#em-c'), b = num('#em-b'), amt = Math.min(Number(e.amount), num('#em-amt'));
  const r = S.save('empties', { kind: 'back', crates: c, bottles: b, amount: amt, currency: e.currency, customer: e.customer, phone: e.phone, out_id: e.id, ref: Number(e.amount) - amt > 0.001 ? 'kept ' + curMoney(Number(e.amount) - amt, e.currency) : null, by_name: A.user.name, at: nowIso() });
  e.settled = true; S.save('empties', e);
  if (amt) S.save('payments', { method: 'Cash', currency: e.currency, amount: -amt, ref: 'Deposit back · ' + e.customer, rate: M.rate(), received_by: A.user.name, received_at: nowIso(), shift_id: shiftId(), empties_id: r.id });
  M.log('Crate deposit given back', `${e.customer} · ${c} crates, ${b} bottles · ${curMoney(amt, e.currency)}`);
  closeModal(); render(); toast(amt ? 'Give back ' + curMoney(amt, e.currency) + ' from the drawer' : 'Saved');
};
acts.em_sup = () => openModal(`${mhead('Send empties to the supplier')}<div class="grid2">${cbInputs()}<label class="f">Supplier or note<input id="em-note" placeholder="e.g. Club Beer truck"></label></div>
  <button class="btn pri block lg" data-act="em_supgo">Save</button>`);
acts.em_supgo = () => {
  const c = num('#em-c'), b = num('#em-b'); if (!c && !b) return toast('How many crates or bottles?');
  S.save('empties', { kind: 'to_supplier', crates: c, bottles: b, ref: $('#em-note').value.trim() || null, by_name: A.user.name, at: nowIso() });
  M.log('Empties sent to supplier', `${c} crates, ${b} bottles`); closeModal(); render();
};
acts.em_count = () => openModal(`${mhead('Count the empties here')}<div class="grid2">${cbInputs()}</div><button class="btn pri block lg" data-act="em_countgo">Save count</button>`);
acts.em_countgo = () => {
  const c = num('#em-c'), b = num('#em-b'), before = emptiesNow();
  S.save('empties', { kind: 'count', crates: c, bottles: b, ref: before.last ? `system said ${fmtQ(before.crates)} crates, ${fmtQ(before.bottles)} bottles` : null, by_name: A.user.name, at: nowIso() });
  M.log('Counted empties', `${c} crates, ${b} bottles`); closeModal(); render();
};

// =====================================================================
// Night count: count the bottles at closing; the system shows what is missing and what it is worth.
// =====================================================================
// The drink each stock item is sold as, and the price of one unit of stock.
function drinkOf(s) {
  const m = S.all('menu_items', x => x.active !== false && x.stock_item_id === s.id)[0];
  if (m) return { m, unit: Number(m.price) / (Number(m.stock_per_sale) || 1) / (m.currency === 'LRD' ? M.rate() : 1) };
  const r = S.all('menu_items', x => x.active !== false && (x.recipe || []).some(q => q.stock_item_id === s.id))[0];
  if (r) { const q = r.recipe.find(z => z.stock_item_id === s.id); return { m: r, unit: Number(r.price) / (Number(q.qty) || 1) / (r.currency === 'LRD' ? M.rate() : 1) }; }
  return null;
}
const countItems = () => {
  const all = S.all('stock_items', s => s.active !== false).map(s => ({ s, d: drinkOf(s) })).filter(x => x.d);
  const drinks = all.filter(x => x.d.m.area === 'Drinks');
  return (drinks.length ? drinks : all).sort((a, b) => a.s.name.localeCompare(b.s.name));
};
export const lastNightCount = () => S.all('night_counts').sort((a, b) => b.at.localeCompare(a.at))[0] || null;
export function vNightCount() {
  const L = countItems(), past = S.all('night_counts').sort((a, b) => b.at.localeCompare(a.at)).slice(0, 10);
  return `<div class="page-h"><div><h1>Night count</h1><span class="mut small">Count the bottles at closing. Leave a line empty to skip it.</span></div></div>
    <div class="card" style="padding:0;margin-bottom:16px"><table><thead><tr><th>Drink</th><th class="n">Should be</th><th class="n" style="width:130px">Counted</th></tr></thead>
    <tbody>${L.map(({ s }, i) => `<tr><td>${esc(s.name)} <span class="mut small">${esc(s.unit || '')}</span></td><td class="n num">${fmtQ(onHand(s.id))}</td><td class="n"><input id="nc-${i}" data-id="${s.id}" type="number" inputmode="decimal" min="0" style="width:110px;text-align:right"></td></tr>`).join('') || '<tr><td colspan="3" class="empty">No drinks linked to stock yet. Link drinks to stock in Settings → Menu.</td></tr>'}</tbody></table></div>
    ${L.length ? '<button class="btn go block lg" data-act="nc_save">Save night count</button>' : ''}
    <h2 style="margin:20px 2px 10px">Past counts</h2>
    <div class="list">${past.map(c => { const miss = (c.lines || []).filter(l => l.diff < 0); return `<div class="li"><div class="grow"><b>${fmtD(c.at)}</b> · ${esc(c.by_name || '')}<br><span class="mut small">${miss.length ? miss.map(l => `${fmtQ(-l.diff)} ${esc(l.name)}`).join(', ') + ' missing' : 'Nothing missing'}</span></div>${Number(c.missing_usd) > 0.004 ? `<span class="tag red">${M.showMain(c.missing_usd)} missing</span>` : '<span class="tag green">All correct ✓</span>'}</div>`; }).join('') || '<p class="empty">No counts yet.</p>'}</div>`;
}
acts.nc_save = () => {
  const lines = [];
  document.querySelectorAll('[id^=nc-]').forEach(inp => {
    if (inp.value === '') return;
    const s = S.get('stock_items', inp.dataset.id), counted = Math.max(0, parseFloat(inp.value) || 0), expected = onHand(s.id), diff = Math.round((counted - expected) * 100) / 100, d = drinkOf(s);
    lines.push({ name: s.name, expected, counted, diff, unit_usd: d ? Math.round(d.unit * 100) / 100 : 0 });
    if (diff) S.save('stock_moves', { stock_item_id: s.id, kind: 'count', qty: diff, ref: 'Night count', by_name: A.user.name, at: nowIso() });
  });
  if (!lines.length) return toast('Write at least one count');
  const missing = Math.round(lines.reduce((a, l) => a + (l.diff < 0 ? -l.diff * l.unit_usd : 0), 0) * 100) / 100;
  const c = S.save('night_counts', { day: M.today(), lines, missing_usd: missing, by_name: A.user.name, at: nowIso() });
  M.log('Night count', missing ? `${usd(missing)} missing` : 'all correct');
  const miss = lines.filter(l => l.diff < 0);
  const text = `${M.bizName()} night count ${fmtD(c.at)} by ${A.user.name}\n` + (miss.length ? miss.map(l => `${l.name}: ${fmtQ(-l.diff)} missing (${usd(-l.diff * l.unit_usd)})`).join('\n') + `\nTotal missing: ${usd(missing)} (${lrd(missing * M.rate())})` : 'Everything correct.');
  openModal(`${mhead('Night count saved')}
    ${miss.length ? `<div class="warnbox" style="margin-bottom:12px"><b>${M.showMain(missing)} missing</b><br>${miss.map(l => `${fmtQ(-l.diff)} ${esc(l.name)}`).join(', ')}</div>` : '<div class="info">Everything is correct. Well done.</div>'}
    <p class="mut small">Stock is now set to what was counted.</p>
    <a class="btn block" target="_blank" rel="noopener" href="${waText(text)}">Send to the owner by WhatsApp</a>`);
  render();
};

// =====================================================================
// Gate fees at the door
// =====================================================================
export const gateFees = () => { const g = M.settings().gate; return Array.isArray(g) && g.length ? g : [{ name: 'Gate fee', price: 500, cur: 'LRD' }]; };
let gm = 'Cash', gn = 1;
const gateToday = () => {
  const d = M.today(), st = M.settings();
  const os = S.all('orders', o => o.place === 'Gate' && o.status === 'paid' && dayKey(o.closed_at, st.dayEnd) === d);
  const ids = new Set(os.map(o => o.id)), L = S.all('order_items', l => ids.has(l.order_id) && !l.void);
  const P = S.all('payments', p => ids.has(p.order_id) && !p.void), cur = c => P.filter(p => p.currency === c).reduce((a, p) => a + Number(p.amount), 0);
  return { people: L.reduce((a, l) => a + Number(l.qty), 0), usd: os.reduce((a, o) => a + Number(o.total_usd), 0), lrdIn: cur('LRD'), usdIn: cur('USD'), by: L.reduce((m, l) => { m[l.name] = (m[l.name] || 0) + Number(l.qty); return m; }, {}) };
};
export function vGate() {
  const g = gateToday(), F = gateFees();
  return `<div class="page-h"><div><h1>Gate</h1><span class="mut small">Tap a fee for each person who comes in.</span></div></div>
    <div class="grid2" style="gap:14px;margin-bottom:16px">
      <div class="card td-sales"><span class="td-lab">People in tonight</span><div class="td-big num" id="gt-people">${g.people}</div><span class="mut small">${Object.entries(g.by).map(([k, v]) => esc(k.replace(/^Gate fee · /, '')) + ' ' + v).join(' · ') || 'No one yet'}</span></div>
      <div class="card"><span class="td-lab">Gate money tonight</span><div class="num" id="gt-money" style="font-size:30px;font-weight:800;margin:6px 0">${[g.lrdIn ? lrd(g.lrdIn) : '', g.usdIn ? usd(g.usdIn) : ''].filter(Boolean).join(' + ') || M.showMain(0)}</div><span class="mut small">${g.lrdIn && g.usdIn ? 'about ' + M.showMain(g.usd) + ' in all' : 'cash and mobile money at the door'}</span></div></div>
    <div class="chips" style="margin-bottom:10px">${PAY.map(([k, l]) => `<button class="chip${gm === k ? ' on' : ''}" data-act="gt_m" data-v="${k}">${l}</button>`).join('')}</div>
    ${gm === 'Cash' ? '' : '<label class="f" style="max-width:320px">Transaction ID<input id="gt-ref"></label>'}
    <div class="row" style="margin-bottom:12px;align-items:center;gap:10px"><span>People</span><div class="ctl"><button class="btn sm" data-act="gt_n" data-v="-1">−</button> <b id="gt-n" style="display:inline-block;min-width:30px;text-align:center">${gn}</b> <button class="btn sm" data-act="gt_n" data-v="1">+</button></div></div>
    <div class="mgrid">${F.map((f, i) => `<button class="mtile" data-act="gt_in" data-i="${i}" style="min-height:110px"><b style="font-size:18px">${esc(f.name)}</b><span class="num" style="font-size:22px;font-weight:800">${Number(f.price) ? curMoney(f.price, f.cur) : 'Free'}</span></button>`).join('')}</div>
    ${M.isMgr(A.user) ? '<p class="mut small" style="margin-top:12px">Change the fees in Settings → Bar.</p>' : ''}`;
}
acts.gt_m = el => { gm = el.dataset.v; render(); };
acts.gt_n = el => { gn = Math.max(1, gn + Number(el.dataset.v)); const b = $('#gt-n'); if (b) b.textContent = gn; };
acts.gt_in = el => {
  const f = gateFees()[Number(el.dataset.i)]; if (!f) return;
  const ref = (($('#gt-ref') || {}).value || '').trim();
  if (gm !== 'Cash' && Number(f.price) && ref.length < 3) return toast('Enter the transaction ID');
  const now = nowIso(), cur = f.cur === 'USD' ? 'USD' : 'LRD';
  const o = S.save('orders', { number: M.nextNumber(), status: 'open', table_id: null, table_label: 'Gate', place: 'Gate', server_id: null, server_name: '', guests: gn, discount_pct: 0, service_pct: 0, tax_pct: 0, rate: M.rate(), total_usd: 0, total_lrd: 0, opened_at: now });
  S.save('order_items', { order_id: o.id, item_id: null, name: 'Gate fee · ' + f.name, qty: gn, price: Number(f.price) || 0, currency: cur, area: 'Gate', station: 'none', options: [], note: '', sent_qty: 0, void: false });
  const t = M.refreshTotals(o);
  const amt = cur === 'LRD' ? t.lrd : t.usd;
  if (amt) S.save('payments', { order_id: o.id, method: gm, currency: cur, amount: amt, ref: ref || null, rate: M.rate(), received_by: A.user.name, received_at: now, receipt_no: o.number, shift_id: shiftId() });
  o.status = 'paid'; o.closed_at = now; S.save('orders', o);
  toast(`${gn} in · ${Number(f.price) ? curMoney(amt, cur) : 'free'}`); gn = 1; render();
};

// =====================================================================
// Settings → Bar (owner): tab limit, deposits, gate fees, happy hour.
// =====================================================================
export function barSettings() {
  const s = M.settings(), h = s.happy || {}, owner = (S.meta.account || {}).role === 'owner', dis = owner ? '' : 'disabled';
  const F = gateFees();
  return `<div class="card" style="max-width:760px">${owner ? '' : '<div class="info">Only the owner login can change these.</div>'}
    ${MOD.has('happyhour') ? `<h2>Happy hour</h2><p class="mut small" style="margin-top:4px">Drinks are cheaper at these hours. The till changes the price by itself.</p>
    <label class="row" style="gap:8px;align-items:center;margin-bottom:8px"><input type="checkbox" id="bb-hon" ${h.on ? 'checked' : ''} ${dis} style="width:auto"> Happy hour is on</label>
    <div class="grid2"><label class="f">From<input id="bb-hfrom" type="time" value="${esc(h.from || '17:00')}" ${dis}></label><label class="f">To<input id="bb-hto" type="time" value="${esc(h.to || '19:00')}" ${dis}></label>
    <label class="f">% off drinks<input id="bb-hpct" type="number" min="1" max="90" value="${Number(h.pct) || 20}" ${dis}></label></div>
    <div class="chips" id="bb-hdays">${M.DAYS.map((d, i) => `<label class="chip"><input type="checkbox" value="${i}" ${!h.days || !h.days.length || h.days.includes(i) ? 'checked' : ''} ${dis} style="width:auto;margin-right:4px">${d}</label>`).join('')}</div>` : ''}
    ${MOD.has('tabs') ? `<h2 style="margin-top:18px">Tabs</h2><label class="f" style="max-width:260px">Usual tab limit (US$)<input id="bb-tab" type="number" min="0" value="${Number(s.tabMax) || 50}" ${dis}></label>` : ''}
    ${MOD.has('empties') ? `<h2 style="margin-top:18px">Crate and bottle deposit</h2><div class="grid2"><label class="f">Deposit for a crate<input id="bb-crate" type="number" min="0" value="${Number(s.crateDep) || 0}" ${dis}></label><label class="f">Deposit for a bottle<input id="bb-bottle" type="number" min="0" value="${Number(s.bottleDep) || 0}" ${dis}></label>
      <label class="f">In<select id="bb-depcur" ${dis}><option value="LRD" ${(s.depCur || 'LRD') === 'LRD' ? 'selected' : ''}>L$</option><option value="USD" ${s.depCur === 'USD' ? 'selected' : ''}>US$</option></select></label></div>` : ''}
    ${MOD.has('gate') ? `<h2 style="margin-top:18px">Gate fees</h2><p class="mut small" style="margin-top:4px">One line each, e.g. <b>Regular, 500, L$</b> or <b>VIP, 5, US$</b> or <b>Ladies, 0</b>.</p>
      <textarea id="bb-gate" rows="4" style="width:100%" ${dis}>${esc(F.map(f => `${f.name}, ${f.price}, ${f.cur === 'USD' ? 'US$' : 'L$'}`).join('\n'))}</textarea>` : ''}
    ${owner ? '<button class="btn pri" style="margin-top:14px" data-act="bb_save">Save</button>' : ''}</div>`;
}
acts.bb_save = async () => {
  const s = { ...M.settings() }, v = id => ($(id) || {}).value;
  if ($('#bb-hon')) s.happy = { on: $('#bb-hon').checked, from: v('#bb-hfrom'), to: v('#bb-hto'), pct: Math.min(90, Math.max(0, parseFloat(v('#bb-hpct')) || 0)), area: 'Drinks', days: [...document.querySelectorAll('#bb-hdays input:checked')].map(x => Number(x.value)) };
  if ($('#bb-tab')) s.tabMax = Math.max(0, parseFloat(v('#bb-tab')) || 0);
  if ($('#bb-crate')) { s.crateDep = Math.max(0, parseFloat(v('#bb-crate')) || 0); s.bottleDep = Math.max(0, parseFloat(v('#bb-bottle')) || 0); s.depCur = v('#bb-depcur'); }
  if ($('#bb-gate')) s.gate = v('#bb-gate').split('\n').map(l => l.split(',').map(x => x.trim())).filter(x => x[0]).map(([name, price, cur]) => ({ name, price: Math.max(0, parseFloat(price) || 0), cur: /us|\$$|usd/i.test(cur || '') && !/l\$/i.test(cur || '') ? 'USD' : 'LRD' }));
  try { await Y.saveBusinessSettings(s); M.log('Changed the bar settings'); toast('Saved'); render(); }
  catch (e) { toast(navigator.onLine ? e.message : 'Connect to the internet to save'); }
};
