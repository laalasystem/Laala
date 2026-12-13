// Lodge and hotel extras: bookings calendar (future dates, deposits, no double booking),
// housekeeping (needs cleaning, clean, out of order), the guest register (ID, nationality,
// coming from / going to) with a PDF, returning guests, and the occupancy report.
import * as S from '../store.js';
import * as M from '../model.js';
import * as K from '../pdfkit.js';
import { $, esc, usd, lrd, money, nowIso, toast, dayKey, dtm } from '../util.js';
import { A, acts, inputs, render, openModal, closeModal, mhead, ask } from '../ui.js';
import { activeStay, typeLabel, roomTypes, roomItem, HK, checkInBooking } from './rooms.js';
import { saveBlob } from '../print.js';
import { shiftId } from './shifts.js';

const METH = ['Cash', 'Orange Money', 'MTN MoMo', 'Bank transfer'];
const addDays = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const fmtD = d => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const rooms = () => S.all('rooms', r => r.active !== false).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
const de = () => M.settings().dayEnd;
// A short name for a calendar box: skip titles like Mr., Ma, Pastor.
const short = n => { const w = String(n || '').split(/\s+/).filter(Boolean); return (w.length > 1 && /^(mr|mrs|ms|miss|dr|ma|pa|pastor|rev|hon|chief|madam|old ma|old pa)\.?$/i.test(w[0]) ? w[1] : w[0]) || ''; };

// ---------- tabs on the Rooms screen ----------
let tab = 'rooms';
export const lodgeTab = () => tab;
export const lodgeTabs = () => `<div class="chips" style="margin-bottom:14px">${[['rooms', 'Rooms now'], ['cal', 'Calendar'], ['guests', 'Guests'], ...(M.isMgr(A.user) ? [['report', 'Occupancy']] : [])].map(([k, l]) => `<button class="chip${tab === k ? ' on' : ''}" data-act="lg_tab" data-v="${k}">${l}</button>`).join('')}</div>`;
acts.lg_tab = el => { tab = el.dataset.v; render(); };
export function vLodgeMore() {
  const head = `<div class="page-h"><div><h1>Rooms</h1><span class="mut small">${tab === 'cal' ? 'Who is in each room, and who is coming' : tab === 'guests' ? 'Guest register' : 'How full the rooms were'}</span></div>
    <div class="row" style="flex:none"><button class="btn" data-act="lg_book">+ Booking</button></div></div>${lodgeTabs()}`;
  return head + ({ cal: vCalendar, guests: vGuests, report: vReport })[tab]();
}

// ---------- bookings ----------
// The nights a booking or stay covers: [first night, day after the last night)
const bkSpan = b => [dayKey(b.at, de()), addDays(dayKey(b.at, de()), Number(b.nights) || 1)];
const staySpan = s => [dayKey(s.check_in, de()), s.mode === 'hour' ? addDays(dayKey(s.check_in, de()), 1) : dayKey(s.checked_out_at || s.check_out_due, de())];
const overlaps = ([a1, b1], [a2, b2]) => a1 < b2 && a2 < b1;
const liveBookings = () => S.all('reservations', r => r.kind === 'room' && r.status === 'booked');
// Bookings of a room that clash with these nights.
export const bookingsFor = (roomId, from, nights) => liveBookings().filter(b => b.room_id === roomId && overlaps(bkSpan(b), [from, addDays(from, nights)]));
export const depositFor = resId => S.all('payments', p => p.reservation_id === resId && !p.order_id && !p.void);
const depositSum = resId => depositFor(resId).reduce((a, p) => { a[p.currency] = (a[p.currency] || 0) + Number(p.amount); return a; }, {});
const sumText = o => [o.LRD ? lrd(o.LRD) : '', o.USD ? usd(o.USD) : ''].filter(Boolean).join(' + ');
function roomFree(roomId, from, nights, skipBk) {
  const span = [from, addDays(from, nights)];
  if (bookingsFor(roomId, from, nights).some(b => b.id !== skipBk)) return false;
  const st = activeStay(roomId); if (st && overlaps(staySpan(st), span)) return false;
  return S.get('rooms', roomId).housekeeping !== 'out';
}

let bk = null;
acts.lg_book = el => {
  const d = el && el.dataset || {};
  bk = { room: d.room || '', day: d.day || addDays(M.today(), 0), nights: 1 };
  drawBook();
};
function drawBook(keepVals) {
  const free = rooms().filter(r => roomFree(r.id, bk.day, bk.nights));
  if (bk.room && !free.some(r => r.id === bk.room)) bk.room = '';
  const v = keepVals || {};
  openModal(`${mhead('New room booking')}<div class="grid2">
    <label class="f">Guest name<input id="bk-name" value="${esc(v.name || '')}" autofocus></label><label class="f">Phone<input id="bk-phone" type="tel" value="${esc(v.phone || '')}"></label>
    <label class="f">Arriving<input id="bk-day" type="date" min="${M.today()}" value="${bk.day}" data-in="lb_dates"></label><label class="f">Nights<input id="bk-n" type="number" min="1" value="${bk.nights}" data-in="lb_dates"></label>
    <label class="f">Room<select id="bk-room">${free.map(r => `<option value="${r.id}" ${bk.room === r.id ? 'selected' : ''}>${esc(r.name)} · ${esc(typeLabel(r.type))}</option>`).join('')}</select></label>
    <label class="f">Guests<input id="bk-g" type="number" min="1" value="${esc(v.guests || 1)}"></label></div>
    ${free.length ? '' : '<div class="warnbox">No room is free for those nights.</div>'}
    <h3>Deposit (optional)</h3><div class="grid2"><label class="f">Amount<input id="bk-dep" type="number" inputmode="decimal" min="0" value="${esc(v.dep || '')}"></label>
    <label class="f">Currency<select id="bk-cur"><option value="LRD">L$</option><option value="USD">US$</option></select></label>
    <label class="f">Paid by<select id="bk-m">${METH.map(m => `<option>${m}</option>`).join('')}</select></label><label class="f">Transaction ID<input id="bk-ref"></label></div>
    <button class="btn go block lg" data-act="lb_save" ${free.length ? '' : 'disabled'}>Save booking</button>`);
}
const bookVals = () => ({ name: $('#bk-name').value, phone: $('#bk-phone').value, guests: $('#bk-g').value, dep: $('#bk-dep').value });
let redrawing = false;   // redrawing removes the box, which can fire another change: ignore that one
inputs.lb_dates = (el, ev) => { if (ev && ev.type !== 'change' || redrawing) return; redrawing = true; try { const v = bookVals(); bk.day = $('#bk-day').value || M.today(); bk.nights = Math.max(1, parseInt($('#bk-n').value) || 1); bk.room = $('#bk-room').value; drawBook(v); } finally { redrawing = false; } };
acts.lb_save = () => {
  const name = $('#bk-name').value.trim(), room = $('#bk-room').value, day = $('#bk-day').value, nights = Math.max(1, parseInt($('#bk-n').value) || 1);
  const dep = parseFloat($('#bk-dep').value) || 0, m = $('#bk-m').value, ref = $('#bk-ref').value.trim();
  if (!name) return toast('Enter the guest name');
  if (!room) return toast('Choose a room');
  if (day < M.today()) return toast('The arrival day has passed');
  if (!roomFree(room, day, nights)) return toast('That room is taken for those nights');
  if (dep > 0 && m !== 'Cash' && ref.length < 3) return toast('Enter the transaction ID of the deposit');
  const r = S.get('rooms', room);
  const b = S.save('reservations', { kind: 'room', name, phone: $('#bk-phone').value.trim() || null, at: day + 'T14:00:00', nights, guests: parseInt($('#bk-g').value) || 1, room_type: r.type, room_id: room, status: 'booked', notes: null });
  if (dep > 0) S.save('payments', { order_id: null, method: m, currency: $('#bk-cur').value, amount: dep, ref: ref || 'Room deposit', rate: M.rate(), received_by: A.user.name, received_at: nowIso(), receipt_no: M.nextNumber('D'), shift_id: shiftId(), reservation_id: b.id });
  M.log('Booked a room', `${r.name} · ${name} · ${day} · ${nights} night(s)${dep ? ' · deposit ' + money(dep, $('#bk-cur').value) : ''}`);
  closeModal(); toast(`${r.name} booked for ${name}`); render();
};
acts.lb_open = el => {
  const b = S.get('reservations', el.dataset.id), r = b.room_id && S.get('rooms', b.room_id), dep = depositSum(b.id), [from, to] = bkSpan(b);
  openModal(`${mhead('Booking · ' + esc(b.name))}<div class="info">${r ? esc(r.name) + ' · ' : ''}${esc(typeLabel(b.room_type || ''))}<br>Arriving <b>${fmtD(from)}</b> · leaving ${fmtD(to)} · ${b.nights || 1} night(s) · ${b.guests || 1} guest(s)${b.phone ? '<br>Phone ' + esc(b.phone) : ''}${sumText(dep) ? '<br>Deposit paid: <b>' + sumText(dep) + '</b>' : ''}</div>
    <div class="grid2" style="gap:10px">${from <= M.today() ? `<button class="btn go" data-act="lb_in" data-id="${b.id}">Check in now</button>` : '<span></span>'}
    <button class="btn" data-act="lb_noshow" data-id="${b.id}">Did not come</button><button class="btn danger" data-act="lb_cancel" data-id="${b.id}">Cancel booking</button></div>`);
};
acts.lb_in = el => { closeModal(); checkInBooking(el.dataset.id); };
async function endBooking(id, status) {
  const b = S.get('reservations', id), dep = depositFor(id);
  if (dep.length && await ask('Give back the deposit?', `${esc(b.name)} paid ${sumText(depositSum(id))}. Give it back now (cash)? Choose No to keep it.`, 'Give back')) {
    for (const p of dep) S.save('payments', { order_id: null, method: 'Cash', currency: p.currency, amount: -Number(p.amount), ref: 'Deposit given back · ' + b.name, rate: M.rate(), received_by: A.user.name, received_at: nowIso(), shift_id: shiftId(), reservation_id: id });
  }
  b.status = status; S.save('reservations', b); M.log(status === 'cancelled' ? 'Cancelled a room booking' : 'Booking did not come', b.name);
  closeModal(); render();
}
acts.lb_cancel = el => endBooking(el.dataset.id, 'cancelled');
acts.lb_noshow = el => endBooking(el.dataset.id, 'no_show');

// ---------- calendar ----------
let calStart = null;
acts.cal_m = el => { calStart = addDays(calStart, Number(el.dataset.v) * 7); render(); };
function vCalendar() {
  if (!calStart || calStart < addDays(M.today(), -28)) calStart = M.today();
  const days = Array.from({ length: 14 }, (_, i) => addDays(calStart, i)), R = rooms();
  const stays = S.all('stays', s => !s.checked_out_at || dayKey(s.checked_out_at, de()) > days[0]);
  const B = liveBookings();
  const cell = (r, d) => {
    const s = stays.find(x => x.room_id === r.id && (() => { const [a, b] = staySpan(x); return a <= d && d < b; })());
    if (s) return `<td class="cal occ"><button data-act="rm_stay" data-id="${s.id}" title="${esc(s.guest_name)}">${esc(short(s.guest_name))}</button></td>`;
    const b = B.find(x => x.room_id === r.id && (() => { const [a, e] = bkSpan(x); return a <= d && d < e; })());
    if (b) return `<td class="cal bk"><button data-act="lb_open" data-id="${b.id}" title="${esc(b.name)}">${esc(short(b.name))}</button></td>`;
    if (r.housekeeping === 'out') return '<td class="cal out">×</td>';
    return d >= M.today() ? `<td class="cal"><button data-act="lg_book" data-room="${r.id}" data-day="${d}" aria-label="Book ${esc(r.name)} on ${d}">+</button></td>` : '<td class="cal"></td>';
  };
  const noRoom = B.filter(b => !b.room_id);
  return `<div class="row" style="margin-bottom:12px;gap:8px;flex-wrap:wrap"><button class="btn" style="flex:none" data-act="cal_m" data-v="-1">‹ Week</button><b style="flex:none;font-size:17px">${fmtD(days[0])} – ${fmtD(days[13])}</b><button class="btn" style="flex:none" data-act="cal_m" data-v="1">Week ›</button>
      <span class="mut small" style="flex:none"><span class="tag" style="background:var(--flame);color:#fff">In the room</span> <span class="tag gold">Booked</span></span></div>
    ${noRoom.length ? `<div class="info" style="margin-bottom:12px">Booked online without a room: ${noRoom.map(b => `${esc(b.name)} (${esc(typeLabel(b.room_type || ''))}, ${fmtD(bkSpan(b)[0])})`).join(', ')}. They show under Rooms now.</div>` : ''}
    <div class="card tbl-scroll"><table class="caltbl"><thead><tr><th>Room</th>${days.map(d => `<th class="${d === M.today() ? 'today' : ''}">${fmtD(d).replace(' ', '<br>')}</th>`).join('')}</tr></thead>
    <tbody>${R.map(r => `<tr><td><b>${esc(r.name)}</b><br><span class="mut small">${esc(typeLabel(r.type))}</span></td>${days.map(d => cell(r, d)).join('')}</tr>`).join('') || '<tr><td colspan="15" class="empty">No rooms yet.</td></tr>'}</tbody></table></div>`;
}

// ---------- housekeeping ----------
acts.hk_open = el => {
  const r = S.get('rooms', el.dataset.id), hk = r.housekeeping || 'clean';
  openModal(`${mhead(esc(r.name) + ' · ' + HK[hk])}${hk === 'out' && r.out_reason ? `<p>${esc(r.out_reason)}</p>` : ''}
    <div class="grid2" style="gap:10px">${hk === 'dirty' ? `<button class="btn go" data-act="hk_clean" data-id="${r.id}">Room is clean now</button><button class="btn" data-act="hk_anyway" data-id="${r.id}">Check in anyway</button>` : `<button class="btn go" data-act="hk_clean" data-id="${r.id}">Back in use</button>`}
    ${hk !== 'out' && M.isMgr(A.user) ? `<button class="btn" data-act="hk_out" data-id="${r.id}">Out of order</button>` : ''}</div>`);
};
acts.hk_clean = el => { const r = S.get('rooms', el.dataset.id); r.housekeeping = 'clean'; r.out_reason = null; r.cleaned_by = A.user.name; r.cleaned_at = nowIso(); S.save('rooms', r); M.log('Room cleaned', r.name); closeModal(); toast(r.name + ' is ready'); render(); };
acts.hk_anyway = el => { closeModal(); acts.rm_in({ dataset: { id: el.dataset.id } }); };
acts.hk_out = el => openModal(`${mhead('Out of order')}<label class="f">What is wrong<input id="hk-why" placeholder="AC not working, no water…" autofocus></label><button class="btn danger block lg" data-act="hk_outgo" data-id="${el.dataset.id}">Take the room out of use</button>`);
acts.hk_outgo = el => { const r = S.get('rooms', el.dataset.id); r.housekeeping = 'out'; r.out_reason = $('#hk-why').value.trim() || null; S.save('rooms', r); M.log('Room out of order', r.name + (r.out_reason ? ' · ' + r.out_reason : '')); closeModal(); render(); };

// ---------- guest register ----------
const ID_TYPES = ['National ID', 'Passport', 'Voter card', "Driver's licence", 'ECOWAS card', 'Other'];
export function guestFields(g) {
  return `<details class="card" style="padding:10px 14px;margin-bottom:12px" ${g.id_no ? 'open' : ''}><summary><b>Guest register</b> <span class="mut small">ID and where they come from</span></summary><div class="grid2" style="margin-top:8px">
    <label class="f">ID type<select id="gr-idt">${ID_TYPES.map(t => `<option ${g.id_type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label class="f">ID number<input id="gr-idn" value="${esc(g.id_no || '')}"></label>
    <label class="f">Nationality<input id="gr-nat" value="${esc(g.nationality || 'Liberian')}"></label><label class="f">Home address<input id="gr-addr" value="${esc(g.address || '')}"></label>
    <label class="f">Coming from<input id="gr-from" value="${esc(g.coming_from || '')}"></label><label class="f">Going to<input id="gr-to" value="${esc(g.going_to || '')}"></label>
    <label class="f">Reason for the visit<select id="gr-why">${['Business', 'Holiday', 'Family', 'Transit', 'Other'].map(t => `<option ${g.purpose === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label class="f">Number of guests<input id="gr-n" type="number" min="1" value="${esc(g.guests || 1)}"></label></div></details>`;
}
export function readGuest() {
  if (!$('#gr-idn')) return null;
  const v = id => $(id).value.trim() || null;
  return { id_type: $('#gr-idt').value, id_no: v('#gr-idn'), nationality: v('#gr-nat'), address: v('#gr-addr'), coming_from: v('#gr-from'), going_to: v('#gr-to'), purpose: $('#gr-why').value, guests: parseInt($('#gr-n').value) || 1 };
}
const digits = p => String(p || '').replace(/\D/g, '').slice(-7);
export function pastGuest(phone) {
  const k = digits(phone); if (k.length < 7) return '';
  const past = S.all('stays', s => digits(s.phone) === k).sort((a, b) => b.check_in.localeCompare(a.check_in));
  if (!past.length) return '';
  const s = past[0], r = S.get('rooms', s.room_id);
  return `<div class="info" style="margin-bottom:10px">Welcome back! <b>${esc(s.guest_name)}</b> stayed ${past.length} time${past.length === 1 ? '' : 's'}, last in ${esc(r ? r.name : 'a room')} on ${fmtD(dayKey(s.check_in, de()))}. <button class="btn sm" data-act="ci_past" data-id="${s.id}">Use their details</button></div>`;
}
let gq = '', gmonth = null;
inputs.gr_q = el => { gq = el.value; render(); };
acts.gr_m = el => { const [y, m] = gmonth.split('-').map(Number), d = new Date(Date.UTC(y, m - 1 + Number(el.dataset.v), 1)); gmonth = d.toISOString().slice(0, 7); render(); };
const monthName = ym => new Date(ym + '-01T12:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const staysIn = ym => S.all('stays', s => dayKey(s.check_in, de()).slice(0, 7) === ym).sort((a, b) => a.check_in.localeCompare(b.check_in));
function vGuests() {
  if (!gmonth) gmonth = M.today().slice(0, 7);
  const q = gq.trim().toLowerCase();
  const L = (q ? S.all('stays', s => [s.guest_name, s.phone, s.id_no].some(x => String(x || '').toLowerCase().includes(q))).sort((a, b) => b.check_in.localeCompare(a.check_in)).slice(0, 50) : staysIn(gmonth).reverse());
  return `<div class="row" style="margin-bottom:12px;gap:8px;flex-wrap:wrap"><input id="gr-q" placeholder="Search name, phone or ID" value="${esc(gq)}" data-in="gr_q" style="max-width:280px">
      ${q ? '' : `<button class="btn" style="flex:none" data-act="gr_m" data-v="-1">‹</button><b style="flex:none">${monthName(gmonth)}</b><button class="btn" style="flex:none" data-act="gr_m" data-v="1" ${gmonth >= M.today().slice(0, 7) ? 'disabled' : ''}>›</button>`}
      <button class="btn pri" style="flex:none" data-act="gr_pdf">Guest register PDF</button></div>
    <div class="card tbl-scroll"><table><thead><tr><th>Guest</th><th>Room</th><th>In</th><th>Out</th><th>ID</th><th>From → to</th></tr></thead><tbody>
    ${L.map(s => { const r = S.get('rooms', s.room_id); return `<tr><td><b>${esc(s.guest_name)}</b><br><span class="mut small">${esc(s.phone || '')}${s.nationality ? ' · ' + esc(s.nationality) : ''}</span></td><td>${esc(r ? r.name : '')}</td><td>${dtm(s.check_in)}</td><td>${s.checked_out_at ? dtm(s.checked_out_at) : '<span class="tag green">in</span>'}</td><td>${s.id_no ? esc(s.id_type || '') + '<br>' + esc(s.id_no) : '<span class="tag gold">missing</span>'}</td><td class="small">${esc(s.coming_from || '—')} → ${esc(s.going_to || '—')}</td></tr>`; }).join('') || '<tr><td colspan="6" class="empty">No guests.</td></tr>'}</tbody></table></div>`;
}
acts.gr_pdf = () => registerPdf(gmonth || M.today().slice(0, 7));
export async function registerPdf(ym) {
  const L = staysIn(ym), st = M.settings();
  const P = await K.newDoc('main', 'Guest register', [['Month', monthName(ym)], ['Guests', String(L.length)], ['Printed', dtm(Date.now())]], { subtitle: [st.address, st.tin && 'TIN ' + st.tin].filter(Boolean).join(' · ') });
  if (L.length) K.table(P, [{ h: '#', w: 7 }, { h: 'Name / phone', w: 36 }, { h: 'Nationality', w: 20 }, { h: 'ID', w: 30 }, { h: 'Room', w: 15 }, { h: 'In', w: 18 }, { h: 'Out', w: 18 }, { h: 'From → to', w: 36 }],
    L.map((s, i) => { const r = S.get('rooms', s.room_id); return [i + 1, s.guest_name + (s.phone ? ' · ' + s.phone : ''), s.nationality || '', [s.id_type, s.id_no].filter(Boolean).join(' '), r ? r.name : '', dtm(s.check_in), s.checked_out_at ? dtm(s.checked_out_at) : 'in', (s.coming_from || '—') + ' → ' + (s.going_to || '—')]; }));
  else K.muted(P, 'No guests this month.');
  K.signatures(P, ['Manager']); K.finish(P, M.bizName() + ' · guest register · ' + monthName(ym));
  await saveBlob(P.output('blob'), `${M.bizName()} guest register ${ym}.pdf`, 'application/pdf');
}

// ---------- occupancy report ----------
let rmonth = null;
acts.oc_m = el => { const [y, m] = rmonth.split('-').map(Number), d = new Date(Date.UTC(y, m - 1 + Number(el.dataset.v), 1)); rmonth = d.toISOString().slice(0, 7); render(); };
export function occupancy(ym) {
  const days = []; for (let d = ym + '-01'; d.slice(0, 7) === ym && d <= M.today(); d = addDays(d, 1)) days.push(d);
  const R = rooms(), stays = S.all('stays', s => s.mode !== 'hour');
  const perDay = days.map(d => [d, stays.filter(s => { const [a, b] = staySpan(s); return a <= d && d < b; }).length]);
  const sold = perDay.reduce((a, x) => a + x[1], 0), avail = R.length * days.length;
  const short = S.all('stays', s => s.mode === 'hour' && dayKey(s.check_in, de()).slice(0, 7) === ym).length;
  const paid = new Set(S.all('orders', o => o.status === 'paid' && o.closed_at && dayKey(o.closed_at, de()).slice(0, 7) === ym).map(o => o.id));
  const rateOf = id => Number((S.get('orders', id) || {}).rate) || M.rate();
  const roomMoney = S.all('order_items', l => paid.has(l.order_id) && !l.void && l.area === 'Rooms').reduce((a, l) => a + Number(l.qty) * Number(l.price) / (l.currency === 'LRD' ? rateOf(l.order_id) : 1), 0);
  const byType = roomTypes().map(t => { const ids = new Set(R.filter(r => r.type === t).map(r => r.id)); const n = stays.reduce((a, s) => { if (!ids.has(s.room_id)) return a; const [x, y] = staySpan(s); return a + days.filter(d => x <= d && d < y).length; }, 0); return [typeLabel(t), n, ids.size * days.length]; });
  return { days, perDay, sold, avail, pct: avail ? Math.round(sold / avail * 100) : 0, short, money: roomMoney, avg: sold ? roomMoney / sold : 0, byType, rooms: R.length };
}
function vReport() {
  if (!rmonth) rmonth = M.today().slice(0, 7);
  const o = occupancy(rmonth), max = Math.max(1, o.rooms);
  return `<div class="row" style="margin-bottom:12px;gap:8px"><button class="btn" style="flex:none" data-act="oc_m" data-v="-1">‹</button><b style="flex:none;font-size:18px">${monthName(rmonth)}</b><button class="btn" style="flex:none" data-act="oc_m" data-v="1" ${rmonth >= M.today().slice(0, 7) ? 'disabled' : ''}>›</button></div>
    <div class="td-tiles" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr));margin-bottom:14px">
      <div class="card tile"><span class="td-lab">Rooms filled</span><b class="num" id="oc-pct">${o.pct}%</b><span class="mut small">${o.sold} of ${o.avail} room-nights</span></div>
      <div class="card tile"><span class="td-lab">Room money</span><b class="num">${M.showMain(o.money)}</b><span class="mut small">${M.showOther(o.money)}</span></div>
      <div class="card tile"><span class="td-lab">Average per night</span><b class="num">${M.showMain(o.avg)}</b></div>
      <div class="card tile"><span class="td-lab">Short stays (hourly)</span><b class="num">${o.short}</b></div></div>
    <div class="grid2" style="gap:14px;align-items:start"><div class="card"><h2 style="margin-top:0">Rooms filled each night</h2><div class="bars">${o.perDay.map(([d, n]) => `<div class="bar"><span class="bl">${fmtD(d)}</span><span class="bt"><i style="width:${(n / max * 100).toFixed(1)}%"></i></span><b class="num">${n}/${o.rooms}</b></div>`).join('') || '<p class="mut small">No days yet.</p>'}</div></div>
    <div class="card"><h2 style="margin-top:0">By room type</h2><div class="list">${o.byType.map(([t, n, a]) => `<div class="li"><div class="grow"><b>${esc(t)}</b><br><span class="mut small">${n} of ${a} nights</span></div><b class="num">${a ? Math.round(n / a * 100) : 0}%</b></div>`).join('')}</div></div></div>`;
}
