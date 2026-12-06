// Hall, chair and tent rental: what you own (halls, chairs, tables, tents, canopies, sound…),
// bookings with dates so nothing is booked twice, deposits and balance, going out and coming back,
// and charges for missing or broken items.
import * as S from '../store.js';
import * as M from '../model.js';
import { $, esc, usd, money, nowIso, toast } from '../util.js';
import { A, acts, inputs, render, openModal, closeModal, mhead } from '../ui.js';
import { waNumber } from '../send.js';
import { payBox, readPay, setRedraw } from './extras.js';

const pad = n => String(n).padStart(2, '0');
const localDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addD = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return localDay(x); };
const days = (a, b) => Math.max(1, Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000) + 1);
const fmtD = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '—';
const r2 = v => Math.round(v * 100) / 100;
const toU = (a, c) => Number(a) / (c === 'LRD' ? M.rate() : 1);
const STAGES = [['booked', 'Booked'], ['out', 'Out with customer'], ['returned', 'Returned'], ['cancelled', 'Cancelled']];
const stageName = k => (STAGES.find(s => s[0] === k) || [k, k])[1];

export const things = () => S.all('rental_items', x => x.active !== false).sort((a, b) => (a.kind === 'hall' ? 0 : 1) - (b.kind === 'hall' ? 0 : 1) || a.name.localeCompare(b.name));
const live = r => ['booked', 'out'].includes(r.status);
// How many of an item are free for every day from a to b (not counting booking `skip`).
export function freeQty(it, a, b, skip) {
  let used = 0;
  for (let d = a; d <= b; d = addD(d, 1)) {
    const u = S.all('rentals', r => r.id !== skip && live(r) && r.start <= d && r.finish >= d).reduce((s, r) => s + (r.lines || []).filter(l => l.item_id === it.id).reduce((x, l) => x + Number(l.qty), 0), 0);
    used = Math.max(used, u);
  }
  return Math.max(0, Number(it.qty_owned) - used);
}
const lineUsd = (l, n) => toU(Number(l.price) * Number(l.qty) * (l.per === 'event' ? 1 : n), l.currency);
export const rentTotal = r => r2((r.lines || []).reduce((a, l) => a + lineUsd(l, days(r.start, r.finish)), 0) + Number(r.charges_usd || 0));
const rentPaid = r => r2(S.all('payments', p => p.rental_id === r.id && !p.void && M.isMoney(p)).reduce((a, p) => a + M.payUsd(p), 0));
export const goingOutToday = () => S.all('rentals', r => r.status === 'booked' && r.start === M.today());
export const dueBackToday = () => S.all('rentals', r => r.status === 'out' && r.finish <= M.today());

let rtab = 'upcoming', aday = null;
export function vRentals() {
  aday = aday || M.today();
  const all = S.all('rentals').sort((a, b) => a.start.localeCompare(b.start)), T = things(), today = M.today();
  const L = rtab === 'upcoming' ? all.filter(r => r.status === 'booked') : rtab === 'out' ? all.filter(r => r.status === 'out') : all.filter(r => ['returned', 'cancelled'].includes(r.status)).reverse().slice(0, 30);
  return `<div class="page-h"><div><h1>Rentals</h1><span class="mut small">${goingOutToday().length} going out today · ${dueBackToday().length} due back</span></div>
    <div class="row" style="flex:none"><button class="btn" data-act="rn_items">What we rent out</button><button class="btn pri" data-act="rn_new">+ Booking</button></div></div>
    <div class="card" style="margin-bottom:14px"><div class="row" style="align-items:center;justify-content:space-between;flex-wrap:wrap"><h2 style="margin:0">Free on ${fmtD(aday)}</h2><input type="date" id="rn-day" value="${aday}" style="max-width:180px" data-enter="rn_day"><button class="btn sm" style="flex:none" data-act="rn_day">Show</button></div>
      <div class="td-tiles" style="grid-template-columns:repeat(auto-fit,minmax(140px,1fr));margin-top:10px">${T.map(it => { const f = freeQty(it, aday, aday); return `<div class="card tile${f === 0 ? ' hot' : ''}" id="free-${it.id}"><span class="td-lab">${esc(it.name)}</span><b class="num">${f} of ${it.qty_owned}</b></div>`; }).join('') || '<p class="mut">Add what you rent out first.</p>'}</div></div>
    <div class="chips" style="margin-bottom:12px">${[['upcoming', 'Booked'], ['out', 'Out now'], ['done', 'Finished']].map(([k, l]) => `<button class="chip${rtab === k ? ' on' : ''}" data-act="rn_tab" data-v="${k}">${l}</button>`).join('')}</div>
    <div class="list">${L.map(r => { const due = rentTotal(r) - rentPaid(r), late = r.status === 'out' && r.finish < today; return `<button class="li" data-act="rn_open" data-id="${r.id}"><div class="grow"><b>${esc(r.customer)}</b>${r.event ? ' · ' + esc(r.event) : ''} ${late ? '<span class="tag red">late back</span>' : ''}<br><span class="mut small">${esc(r.number)} · ${fmtD(r.start)}${r.finish !== r.start ? ' to ' + fmtD(r.finish) : ''} · ${esc((r.lines || []).map(l => l.qty + ' ' + l.name).join(', '))}</span></div><span class="num">${due > 0.005 ? `<b>${usd(due)}</b> <span class="mut small">to pay</span>` : '<span class="tag green">paid</span>'}</span></button>`; }).join('') || '<p class="empty">Nothing here.</p>'}</div>`;
}
acts.rn_tab = el => { rtab = el.dataset.v; render(); };
acts.rn_day = () => { aday = $('#rn-day').value || M.today(); render(); };

// ---------- what we rent out ----------
acts.rn_items = () => {
  const T = things();
  openModal(`${mhead('What we rent out')}
    <div class="list" style="margin-bottom:12px">${T.map(it => `<div class="li"><div class="grow"><b>${esc(it.name)}</b> ${it.kind === 'hall' ? '<span class="tag">hall</span>' : ''}<br><span class="mut small">${it.qty_owned} owned · ${money(it.price, it.currency)} ${it.per === 'event' ? 'per event' : 'a day'}${Number(it.replace_cost) ? ' · replace ' + money(it.replace_cost, it.currency) : ''}</span></div></div>`).join('') || '<p class="empty">Nothing yet.</p>'}</div>
    <h3>Add</h3><div class="grid2"><label class="f">Name<input id="ri-name" placeholder="Plastic chair, Main hall, 10x10 tent…" autofocus></label><label class="f">Type<select id="ri-kind"><option value="item">Chairs, tables, tents, equipment</option><option value="hall">Hall or space</option></select></label>
    <label class="f">How many you own<input id="ri-qty" type="number" min="1" value="1"></label><label class="f">Price<input id="ri-price" type="number" inputmode="decimal" min="0"></label>
    <label class="f">Currency<select id="ri-cur"><option value="LRD">L$</option><option value="USD">US$</option></select></label><label class="f">Price is<select id="ri-per"><option value="day">per day</option><option value="event">per event</option></select></label>
    <label class="f">Cost to replace one (if lost or broken)<input id="ri-rep" type="number" inputmode="decimal" min="0"></label></div>
    <button class="btn pri block" data-act="rn_itemsave">Add</button>`);
};
acts.rn_itemsave = () => {
  const name = $('#ri-name').value.trim(), price = parseFloat($('#ri-price').value);
  if (!name) return toast('Write the name'); if (!(price >= 0)) return toast('Enter the price');
  const hall = $('#ri-kind').value === 'hall';
  S.save('rental_items', { name, kind: hall ? 'hall' : 'item', qty_owned: hall ? 1 : Math.max(1, parseInt($('#ri-qty').value) || 1), price, currency: $('#ri-cur').value, per: $('#ri-per').value, replace_cost: parseFloat($('#ri-rep').value) || 0, active: true });
  M.log('Added a rental item', name); render(); acts.rn_items();
};

// ---------- bookings ----------
let draft = null;
acts.rn_new = () => { draft = { start: aday || M.today(), end: aday || M.today() }; drawNew(); };
function drawNew() {
  setRedraw(drawNew);
  const T = things(); if (!T.length) return toast('Add what you rent out first');
  const v = id => esc((($(id) || {}).value) || '');
  if ($('#rn-start')) { draft.start = $('#rn-start').value || draft.start; draft.end = $('#rn-end').value || draft.start; }
  if (draft.end < draft.start) draft.end = draft.start;
  const typed = {}; T.forEach(it => { const i = $('#rq-' + it.id); if (i) typed[it.id] = i.value; });
  openModal(`${mhead('New booking')}
    <div class="grid2"><label class="f">Customer name<input id="rn-name" value="${v('#rn-name')}" autofocus></label><label class="f">Phone<input id="rn-phone" type="tel" value="${v('#rn-phone')}"></label>
    <label class="f">Event<input id="rn-event" value="${v('#rn-event')}" placeholder="Wedding, funeral, birthday…"></label><label class="f">Deliver to (empty = customer collects)<input id="rn-addr" value="${v('#rn-addr')}"></label>
    <label class="f">From<input id="rn-start" type="date" value="${draft.start}" data-in="rn_dates"></label><label class="f">To<input id="rn-end" type="date" value="${draft.end}" data-in="rn_dates"></label></div>
    <table style="margin-bottom:12px"><thead><tr><th>Item</th><th class="n">Free</th><th class="n">How many</th></tr></thead><tbody>${T.map(it => { const f = freeQty(it, draft.start, draft.end); return `<tr><td>${esc(it.name)}<br><span class="mut small">${money(it.price, it.currency)} ${it.per === 'event' ? 'per event' : 'a day'}</span></td><td class="n">${f}</td><td class="n"><input id="rq-${it.id}" type="number" min="0" max="${f}" inputmode="numeric" style="width:90px;text-align:right" value="${esc(typed[it.id] || '')}" ${f ? '' : 'disabled'}></td></tr>`; }).join('')}</tbody></table>
    ${payBox(0, 'Deposit now (optional)')}
    <button class="btn go block lg" data-act="rn_save">Save booking</button>`, { wide: true });
}
inputs.rn_dates = () => drawNew();
acts.rn_save = () => {
  const g = id => $(id).value.trim(), name = g('#rn-name'), start = g('#rn-start'), end = g('#rn-end') || start;
  if (!name || !g('#rn-phone')) return toast('Write the customer name and phone');
  if (!start || end < start) return toast('Check the dates');
  const lines = [];
  for (const it of things()) {
    const q = parseInt(($('#rq-' + it.id) || {}).value) || 0; if (!q) continue;
    const f = freeQty(it, start, end); if (q > f) return toast(`Only ${f} ${it.name} free on those days`);
    lines.push({ item_id: it.id, name: it.name, qty: q, price: Number(it.price), currency: it.currency, per: it.per || 'day', replace_cost: Number(it.replace_cost) || 0 });
  }
  if (!lines.length) return toast('Write how many of each item');
  let p = null; if (($('#xp-amt') || {}).value) { p = readPay(null); if (!p) return; }
  const r = S.save('rentals', { number: M.nextNumber('RN'), customer: name, phone: g('#rn-phone'), event: g('#rn-event') || null, address: g('#rn-addr') || null, start, finish: end, lines, status: 'booked', charges_usd: 0, stages: { booked: nowIso() } });
  if (p) S.save('payments', { ...p, rental_id: r.id, receipt_no: r.number, ref: p.ref || 'Rental deposit' });
  M.log('New rental booking', `${r.number} · ${name} · ${start} to ${end} · ${usd(rentTotal(r))}`);
  closeModal(); rtab = 'upcoming'; render(); acts.rn_open({ dataset: { id: r.id } });
};
acts.rn_open = el => {
  const r = S.get('rentals', el.dataset.id); if (!r) return;
  setRedraw(() => acts.rn_open(el));
  const n = days(r.start, r.finish), tot = rentTotal(r), paid = rentPaid(r), left = Math.max(0, r2(tot - paid));
  const msg = `Hello ${r.customer}, your booking ${r.number} at ${M.bizName()}: ${r.lines.map(l => l.qty + ' ' + l.name).join(', ')} from ${fmtD(r.start)} to ${fmtD(r.finish)}. Total ${usd(tot)}, paid ${usd(paid)}${left > 0.005 ? ', balance ' + usd(left) : ''}. Thank you!`;
  openModal(`${mhead(esc(r.customer) + (r.event ? ' · ' + esc(r.event) : ''))}
    <div class="due"><div><small>${left > 0.005 ? 'Still to pay' : 'Fully paid'}</small><strong class="num">${usd(left)}</strong></div><div style="text-align:right"><small>${esc(r.number)} · total ${usd(tot)}</small><br><b>${fmtD(r.start)}${r.finish !== r.start ? ' to ' + fmtD(r.finish) : ''} · ${n} day${n === 1 ? '' : 's'}</b></div></div>
    <table class="small" style="margin-bottom:10px"><tbody>${r.lines.map(l => `<tr><td>${l.qty} × ${esc(l.name)}</td><td class="mut">${money(l.price, l.currency)} ${l.per === 'event' ? 'per event' : '× ' + n + ' day' + (n === 1 ? '' : 's')}</td><td class="n">${usd(lineUsd(l, n))}</td></tr>`).join('')}
      ${Number(r.charges_usd) ? `<tr><td colspan="2">Missing or broken: ${esc(r.charges_note || '')}</td><td class="n">${usd(r.charges_usd)}</td></tr>` : ''}</tbody></table>
    ${r.address ? `<p class="small" style="margin:0 0 10px"><b>Deliver to:</b> ${esc(r.address)}</p>` : ''}
    <div class="steps chips" style="margin-bottom:12px">${STAGES.map(([k, l]) => `<button class="chip${r.status === k ? ' on' : ''}" data-act="rn_stage" data-id="${r.id}" data-v="${k}">${l}</button>`).join('')}</div>
    ${left > 0.005 && r.status !== 'cancelled' ? payBox(left, 'Payment') + `<button class="btn go block" data-act="rn_pay" data-id="${r.id}">Take payment</button>` : ''}
    <a class="btn block" style="margin-top:10px" target="_blank" rel="noopener" href="https://wa.me/${waNumber(r.phone)}?text=${encodeURIComponent(msg)}">Send booking by WhatsApp</a>`, { wide: true });
};
acts.rn_stage = el => {
  const r = S.get('rentals', el.dataset.id), k = el.dataset.v;
  if (k === 'returned') return checkIn(r);
  if (k === 'out' && rentTotal(r) - rentPaid(r) > 0.01 && !confirmOut(r)) return;
  r.status = k; r.stages = { ...(r.stages || {}), [k]: nowIso() }; S.save('rentals', r);
  M.log('Rental ' + stageName(k).toLowerCase(), `${r.number} · ${r.customer}`);
  render(); acts.rn_open(el);
};
// Going out unpaid is allowed, but say so once.
const warned = new Set();
function confirmOut(r) { if (warned.has(r.id)) return true; warned.add(r.id); toast('Not fully paid yet. Tap “Out” again to give the items anyway.'); return false; }
// Coming back: count what came back; missing or broken pieces are charged at their replacement cost.
function checkIn(r) {
  openModal(`${mhead('What came back · ' + esc(r.customer))}
    <table><thead><tr><th>Item</th><th class="n">Went out</th><th class="n">Came back good</th></tr></thead><tbody>${r.lines.map((l, i) => `<tr><td>${esc(l.name)}${l.replace_cost ? `<br><span class="mut small">replace ${money(l.replace_cost, l.currency)} each</span>` : ''}</td><td class="n">${l.qty}</td><td class="n"><input id="ci-${i}" type="number" min="0" max="${l.qty}" value="${l.qty}" style="width:90px;text-align:right"></td></tr>`).join('')}</tbody></table>
    <button class="btn go block lg" style="margin-top:12px" data-act="rn_checkin" data-id="${r.id}">Save</button>`);
}
acts.rn_checkin = el => {
  const r = S.get('rentals', el.dataset.id); let ch = 0; const notes = [];
  r.lines.forEach((l, i) => { const back = Math.min(l.qty, Math.max(0, parseInt($('#ci-' + i).value) || 0)), miss = l.qty - back; l.back = back; if (miss) { ch += toU(miss * (l.replace_cost || 0), l.currency); notes.push(miss + ' ' + l.name); } });
  r.charges_usd = r2(ch); r.charges_note = notes.join(', ') || null;
  r.status = 'returned'; r.stages = { ...(r.stages || {}), returned: nowIso() }; S.save('rentals', r);
  M.log('Rental returned', `${r.number} · ${r.customer}${notes.length ? ' · missing ' + notes.join(', ') + ' · ' + usd(ch) : ''}`);
  closeModal(); render(); acts.rn_open(el);
  if (notes.length) toast('Missing or broken: ' + notes.join(', ') + ' · ' + usd(ch) + ' added to the bill');
};
acts.rn_pay = el => {
  const r = S.get('rentals', el.dataset.id), p = readPay(rentTotal(r) - rentPaid(r)); if (!p) return;
  S.save('payments', { ...p, rental_id: r.id, receipt_no: r.number, ref: p.ref || 'Rental' });
  M.log('Rental payment', `${r.number} · ${money(p.amount, p.currency)}`);
  render(); acts.rn_open(el); toast('Payment saved');
};
