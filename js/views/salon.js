// Salon and barber shop: bookings for each stylist, who did each service, and their commission
// (added to their pay in Staff → Payroll).
import * as S from '../store.js';
import * as M from '../model.js';
import * as MOD from '../modules.js';
import { $, esc, usd, nowIso, toast, dayKey } from '../util.js';
import { A, acts, render, openModal, closeModal, mhead } from '../ui.js';
import { openOrder } from './order.js';
import { waNumber } from '../send.js';

const pad = n => String(n).padStart(2, '0');
const localDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = t => { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const fmtDay = d => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
const addDays = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return localDay(x); };

// People who do the work (not kitchen or bar staff).
export const stylists = () => M.activeStaff().filter(s => !['kitchen', 'bar', 'event'].includes(s.role));
export const services = () => S.all('menu_items', m => m.active !== false && m.area === 'Services').sort((a, b) => a.name.localeCompare(b.name));
export const commPct = s => s && s.commission_pct != null && s.commission_pct !== '' ? Number(s.commission_pct) : Number(M.settings().commPct) || 0;

// Status of a booking; a started booking is done once its bill is paid.
const statusOf = b => {
  if (b.status === 'started' && b.order_id) { const o = S.get('orders', b.order_id); if (o && o.status === 'paid') return 'done'; }
  return b.status || 'booked';
};
const TAG = { booked: ['', 'Booked'], started: ['gold', 'In the chair'], done: ['green', 'Done ✓'], no_show: ['red', 'Did not come'], cancelled: ['', 'Cancelled'] };
export const bookingsOn = d => S.all('appointments', b => localDay(new Date(b.at)) === d).sort((a, b) => a.at.localeCompare(b.at));

// Work done (paid services) by each person between two days (inclusive), with their commission.
export function workDone(from, to) {
  const st = M.settings(), out = {};
  const os = S.all('orders', o => o.status === 'paid' && !o.returns && (k => k >= from && k <= to)(dayKey(o.closed_at, st.dayEnd)));
  for (const o of os) for (const l of M.orderLines(o.id)) {
    if (l.void || !l.staff_id) continue;
    const x = out[l.staff_id] = out[l.staff_id] || { n: 0, sales: 0 };
    x.n += Number(l.qty); x.sales += M.lineTotal(l) / (l.currency === 'LRD' ? Number(o.rate || M.rate()) : 1);
  }
  for (const [id, x] of Object.entries(out)) { const s = S.get('staff', id); x.pct = commPct(s); x.comm = Math.round(x.sales * x.pct) / 100; x.sales = Math.round(x.sales * 100) / 100; }
  return out;
}
// Commission for one person for a payroll month (YYYY-MM).
export function commissionFor(s, period) {
  if (!MOD.has('commission')) return { n: 0, sales: 0, comm: 0, pct: 0 };
  const [y, m] = period.split('-').map(Number), last = new Date(y, m, 0).getDate();
  return workDone(period + '-01', period + '-' + pad(last))[s.id] || { n: 0, sales: 0, comm: 0, pct: commPct(s) };
}

// ---------------- bookings ----------------
let day = null;
export function vBookings() {
  day = day || M.today();
  const L = bookingsOn(day), P = stylists(), w = workDone(day, day);
  const col = s => {
    const mine = L.filter(b => b.staff_id === s.id);
    return `<div class="card" style="padding:12px"><div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px"><b style="flex:none">${esc(s.name)}</b><span class="mut small" style="flex:none">${mine.filter(b => !['cancelled', 'no_show'].includes(statusOf(b))).length} booked</span></div>
      ${mine.map(b => { const st = statusOf(b), [tc, tl] = TAG[st] || TAG.booked; return `<div class="bk" style="border-top:1px solid var(--line);padding:8px 0;${['cancelled', 'no_show'].includes(st) ? 'opacity:.55' : ''}">
        <div class="row" style="justify-content:space-between"><b class="num" style="flex:none">${hm(b.at)}</b><span class="tag ${tc}" style="flex:none">${tl}</span></div>
        <div>${esc(b.customer)} · ${esc(b.service || '')}</div><div class="mut small">${b.mins || 60} min${b.phone ? ' · ' + esc(b.phone) : ''}${b.note ? ' · ' + esc(b.note) : ''}</div>
        ${st === 'booked' ? `<div class="row bk-act" style="flex-wrap:wrap;gap:6px;margin-top:6px"><button class="btn sm go" data-act="bk_start" data-id="${b.id}">Start</button>${b.phone ? `<a class="btn sm" target="_blank" rel="noopener" href="https://wa.me/${waNumber(b.phone)}?text=${encodeURIComponent(`Hello ${b.customer}, this is ${M.bizName()}. A reminder of your ${b.service || 'appointment'} with ${s.name} on ${fmtDay(day)} at ${hm(b.at)}. See you!`)}">Remind</a>` : ''}<button class="btn sm ghost" data-act="bk_set" data-v="no_show" data-id="${b.id}">Did not come</button><button class="btn sm ghost" data-act="bk_set" data-v="cancelled" data-id="${b.id}">Cancel</button></div>` : ''}
        ${st === 'started' ? `<button class="btn sm" style="margin-top:6px" data-act="bk_bill" data-id="${b.id}">Open the bill</button>` : ''}</div>`; }).join('') || '<p class="mut small" style="margin:4px 0">Free all day</p>'}
      ${w[s.id] ? `<div class="mut small" style="border-top:1px solid var(--line);padding-top:8px">Today: ${w[s.id].n} service${w[s.id].n === 1 ? '' : 's'} · ${usd(w[s.id].sales)} · earns ${usd(w[s.id].comm)}</div>` : ''}</div>`;
  };
  return `<div class="page-h"><div><h1>Bookings</h1><span class="mut small">${fmtDay(day)}</span></div>
    <div class="row bk-act" style="flex:none;flex-wrap:wrap"><button class="btn" data-act="bk_day" data-v="-1">‹</button><button class="btn" data-act="bk_day" data-v="0">Today</button><button class="btn" data-act="bk_day" data-v="1">›</button><button class="btn pri" data-act="bk_new">+ New booking</button></div></div>
    ${P.length ? `<div class="bkgrid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px">${P.map(col).join('')}</div>` : '<p class="empty">Add your stylists in Settings → Staff first.</p>'}
    ${services().length ? '' : '<div class="info" style="margin-top:12px">Add your services (braids, haircut, nails…) in Settings → Services, in the Services group.</div>'}`;
}
acts.bk_day = el => { const n = Number(el.dataset.v); day = n ? addDays(day || M.today(), n) : M.today(); render(); };
acts.bk_new = () => {
  const P = stylists(), sv = services(), now = new Date(), t = pad(Math.min(20, now.getHours() + 1)) + ':00';
  openModal(`${mhead('New booking')}
    <div class="grid2"><label class="f">Customer name<input id="bk-name" autofocus autocomplete="off"></label><label class="f">Phone (for WhatsApp)<input id="bk-phone" type="tel"></label>
    <label class="f">Service<select id="bk-svc">${sv.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}<option value="">Other</option></select></label>
    <label class="f">With<select id="bk-staff">${P.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
    <label class="f">Day<input id="bk-day" type="date" value="${day || M.today()}"></label><label class="f">Time<input id="bk-time" type="time" value="${t}"></label>
    <label class="f">How long (minutes)<input id="bk-mins" type="number" min="10" step="5" value="60"></label><label class="f">Note<input id="bk-note" placeholder="e.g. long braids, bring own hair"></label></div>
    <p id="bk-msg" style="color:var(--warn);font-weight:700;min-height:20px;margin:0 0 8px"></p>
    <button class="btn pri block lg" data-act="bk_save">Save booking</button>`);
};
acts.bk_save = () => {
  const name = $('#bk-name').value.trim(), sid = $('#bk-staff').value, d = $('#bk-day').value, t = $('#bk-time').value, mins = Math.max(10, parseInt($('#bk-mins').value) || 60);
  const msg = x => { $('#bk-msg').textContent = x; };
  if (!name) return msg('Write the customer name');
  if (!sid) return msg('Choose who will do it');
  if (!d || !t) return msg('Choose the day and time');
  const at = new Date(d + 'T' + t + ':00'), end = +at + mins * 60000;
  const clash = S.all('appointments', b => b.staff_id === sid && ['booked', 'started'].includes(statusOf(b)) && +new Date(b.at) < end && +new Date(b.at) + (b.mins || 60) * 60000 > +at)[0];
  const s = S.get('staff', sid), m = S.get('menu_items', $('#bk-svc').value);
  if (clash) return msg(`${s.name} already has ${clash.customer} at ${hm(clash.at)}. Choose another time or person.`);
  S.save('appointments', { customer: name, phone: $('#bk-phone').value.trim() || null, staff_id: sid, staff_name: s.name, service_id: m ? m.id : null, service: m ? m.name : 'Other', at: at.toISOString(), mins, status: 'booked', note: $('#bk-note').value.trim() || null });
  M.log('New booking', `${name} · ${m ? m.name : 'Other'} · ${s.name} · ${d} ${t}`);
  day = d; closeModal(); render(); toast('Booked');
};
acts.bk_set = el => {
  const b = S.get('appointments', el.dataset.id); if (!b) return;
  b.status = el.dataset.v; S.save('appointments', b); M.log(el.dataset.v === 'no_show' ? 'Booking: did not come' : 'Booking cancelled', `${b.customer} · ${hm(b.at)}`); render();
};
// Start: open a bill in the customer's name with the booked service done by the booked person.
acts.bk_start = async el => {
  const b = S.get('appointments', el.dataset.id); if (!b) return;
  openOrder(null, { table_id: null, table_label: b.customer, place: 'Shop' });
  if (b.service_id && S.get('menu_items', b.service_id)) await acts.it_add({ dataset: { id: b.service_id, staff: b.staff_id } });
  b.status = 'started'; b.order_id = A.orderId || null; S.save('appointments', b);
};
acts.bk_bill = el => { const b = S.get('appointments', el.dataset.id); if (b && b.order_id) openOrder(b.order_id); };

// At the till: who did this service?
export function pickStylist(m, done) {
  const P = stylists();
  if (P.length === 1) return done(P[0].id);
  acts._pkst = el => { closeModal(); done(el.dataset.v); };
  openModal(`${mhead('Who did the ' + esc(m.name) + '?')}
    <div class="mgrid">${P.map(s => `<button class="mtile" data-act="_pkst" data-v="${s.id}"><b>${esc(s.name)}</b><span class="mut small">${commPct(s)}% commission</span></button>`).join('')}</div>`);
}

// Today screen: bookings left today.
export function bookingsLeft() {
  const now = Date.now();
  return bookingsOn(M.today()).filter(b => statusOf(b) === 'booked' && +new Date(b.at) + 30 * 60000 > now);
}
