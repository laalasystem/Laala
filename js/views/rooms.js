// Lodge: rooms, check-in (hourly or daily, priced in L$ from the menu), extend, check-out.
// Each stay opens a bill, so room service food and drinks go on the same bill.
import * as S from '../store.js';
import * as M from '../model.js';
import { $, esc, lrd, money, nowIso, toast, tm, dtm, mins } from '../util.js';
import { A, acts, inputs, render, openModal, closeModal, mhead, ask } from '../ui.js';
import { openOrder } from './order.js';
import { openPay } from './pay.js';
import { readPhoto } from './idcard.js';
import { lodgeTabs, lodgeTab, vLodgeMore, guestFields, readGuest, pastGuest, bookingsFor, depositFor } from './lodge.js';

export const ROOM_TYPES = { Fan: 'Fan room', AC: 'AC room', Suite: 'AC suite' };
// A business can also use its own room types ("Deluxe", "Single", "Family room"…): the name is the type.
export const typeLabel = t => ROOM_TYPES[t] || t;
export const roomTypes = () => [...new Set(S.all('rooms', r => r.active !== false).map(r => r.type))].sort((a, b) => typeLabel(a).localeCompare(typeLabel(b)));
export const HK = { clean: 'Clean', dirty: 'Needs cleaning', out: 'Out of order' };
const MODES = { hour: 'hourly', day: 'daily' };

// Price comes from the Rooms menu ("Fan room · daily" etc.) so the owner changes it in Settings → Menu.
export function roomItem(type, mode) {
  const want = typeLabel(type).toLowerCase(), m = MODES[mode];
  return S.all('menu_items', i => i.area === 'Rooms' && i.name.toLowerCase().startsWith(want) && i.name.toLowerCase().includes(m))[0] || null;
}
export const activeStay = roomId => S.all('stays', s => s.room_id === roomId && !s.checked_out_at)[0] || null;
const dueAt = (from, mode, qty) => new Date(new Date(from).getTime() + qty * (mode === 'hour' ? 3600000 : 86400000)).toISOString();

export function vRooms() {
  if (lodgeTab() !== 'rooms') return vLodgeMore();
  const rooms = S.all('rooms', r => r.active !== false).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const stays = rooms.map(r => activeStay(r.id)).filter(Boolean);
  const card = r => {
    const s = activeStay(r.id);
    const ph = (r.photos || [])[0];
    const hk = r.housekeeping || 'clean';
    if (!s && hk !== 'clean') return `<button class="tbl hk-${hk}" data-act="hk_open" data-id="${r.id}"><b>${esc(r.name)}</b><span class="meta">${esc(typeLabel(r.type))}<br><span class="tag ${hk === 'out' ? 'red' : 'gold'}">${HK[hk]}</span>${hk === 'out' && r.out_reason ? '<br>' + esc(r.out_reason) : ''}</span></button>`;
    if (!s) return `<button class="tbl${ph ? ' rphoto' : ''}" data-act="rm_in" data-id="${r.id}" ${ph ? `style="background-image:linear-gradient(rgba(0,0,0,.05),rgba(0,0,0,.65)),url(${ph})"` : ''}><b>${esc(r.name)}</b><span class="meta">${esc(typeLabel(r.type))} · free${(r.photos || []).length > 1 ? ' · 📷 ' + r.photos.length : ''}</span></button>`;
    const over = new Date(s.check_out_due) < new Date(), o = s.order_id && S.get('orders', s.order_id);
    return `<button class="tbl busy${over ? ' late' : ''}" data-act="rm_stay" data-id="${s.id}"><b>${esc(r.name)}</b>
      <span><span class="amt">${esc(s.guest_name)}</span><br><span class="meta">${over ? 'OVERDUE · ' : 'until '}${new Date(s.check_out_due).toDateString() === new Date().toDateString() ? tm(s.check_out_due) : dtm(s.check_out_due)}${o && o.status === 'paid' ? ' · paid' : ''}</span></span></button>`;
  };
  const dirty = rooms.filter(r => !activeStay(r.id) && r.housekeeping === 'dirty').length;
  return `<div class="page-h"><div><h1>Rooms</h1><span class="mut small">${stays.length} of ${rooms.length} occupied${dirty ? ' · ' + dirty + ' to clean' : ''}${stays.filter(s => new Date(s.check_out_due) < new Date()).length ? ' · ' + stays.filter(s => new Date(s.check_out_due) < new Date()).length + ' overdue' : ''}</span></div>
    <div class="row" style="flex:none"><button class="btn" data-act="lg_book">+ Booking</button>${M.isMgr(A.user) ? '<button class="btn" data-act="rm_edit" data-id="">+ Add room</button>' : ''}</div></div>
    ${lodgeTabs()}
    ${roomBookings()}
    ${rooms.length ? roomTypes().map(t => `<div class="area-h"><h3>${esc(typeLabel(t))}</h3><span class="mut small">${['hour', 'day'].map(m => { const i = roomItem(t, m); return i ? money(i.price, i.currency) + ' ' + (m === 'hour' ? '/hour' : '/day') : ''; }).filter(Boolean).join(' · ')}</span></div>
      <div class="tgrid">${rooms.filter(r => r.type === t).map(card).join('')}</div>`).join('')
      : `<p class="empty">No rooms yet.${M.isMgr(A.user) ? ' Tap “+ Add room” to add your lodge rooms.' : ' Ask a manager to add them.'}</p>`}
    ${M.isMgr(A.user) && rooms.length ? '<p class="mut small" style="margin-top:16px">Set the price of each room type when you add or edit a room. To rename a free room, tap it and choose “edit room”.</p>' : ''}`;
}

// ----- add / rename rooms (managers) -----
let rPhotos = [];
const MAXP = 6;
acts.rm_edit = el => {
  const r = el.dataset.id ? S.get('rooms', el.dataset.id) : null;
  rPhotos = [...((r && r.photos) || [])];
  openModal(`${mhead(r ? 'Edit ' + esc(r.name) : 'Add room')}
    <div class="grid2"><label class="f">Room name or number<input id="rm-name" value="${esc(r ? r.name : '')}" placeholder="Room 1" autofocus></label>
    <label class="f">Room type<input id="rm-type" list="rm-types" value="${esc(r ? typeLabel(r.type) : (roomTypes()[0] ? typeLabel(roomTypes()[0]) : 'Standard room'))}" data-in="rm_typeprice" placeholder="Standard room, Deluxe, Suite…"><datalist id="rm-types">${[...new Set([...roomTypes(), ...Object.keys(ROOM_TYPES)])].map(t => `<option value="${esc(typeLabel(t))}">`).join('')}</datalist></label></div>
    <div class="grid2" id="rm-prices">${priceFields(r ? r.type : (roomTypes()[0] || 'Standard room'))}</div>
    <label class="f">What the room has (optional)<input id="rm-desc" value="${esc(r ? r.description || '' : '')}" placeholder="Queen bed, AC, flat-screen TV, hot shower, Wi-Fi"></label>
    <label class="f">Photos (up to ${MAXP}) · the first one is the cover</label><div id="rm-ph" class="rgal">${phStrip()}</div>
    <div class="row"><button class="btn pri" data-act="rm_save" data-id="${r ? r.id : ''}">Save</button>${r ? `<button class="btn danger" data-act="rm_del" data-id="${r.id}">Remove room</button>` : ''}</div>`, { wide: true });
};
// Prices belong to the room type: every room of that type costs the same.
function priceFields(type) {
  const d = roomItem(type, 'day'), h = roomItem(type, 'hour'), cur = (d || h || {}).currency || 'LRD';
  return `<label class="f">Price per night<input id="rm-pday" type="number" inputmode="decimal" min="0" value="${d ? d.price : ''}"></label>
    <label class="f">Price per hour (empty = no hourly rooms)<input id="rm-phour" type="number" inputmode="decimal" min="0" value="${h ? h.price : ''}"></label>
    <label class="f">Currency<select id="rm-pcur"><option value="LRD" ${cur === 'LRD' ? 'selected' : ''}>L$</option><option value="USD" ${cur === 'USD' ? 'selected' : ''}>US$</option></select></label>`;
}
const typeKey = label => Object.keys(ROOM_TYPES).find(k => ROOM_TYPES[k].toLowerCase() === label.toLowerCase() || k.toLowerCase() === label.toLowerCase()) || label;
// A known room type fills in its prices (the boxes stay, so nothing typed is lost).
inputs.rm_typeprice = (el, ev) => {
  if (ev && ev.type !== 'change') return;
  const t = typeKey(el.value.trim()), d = roomItem(t, 'day'), h = roomItem(t, 'hour');
  if (d) $('#rm-pday').value = d.price; if (h) $('#rm-phour').value = h.price;
  if (d || h) $('#rm-pcur').value = (d || h).currency;
};
function savePrice(type, mode, price, cur) {
  let it = roomItem(type, mode);
  if (!(price > 0)) { if (it && it.active !== false) { it.active = false; S.save('menu_items', it); } return; }
  let cat = S.all('categories', c => c.area === 'Rooms')[0];
  if (!cat) cat = S.save('categories', { name: 'Rooms', area: 'Rooms', sort: 0 });
  S.save('menu_items', Object.assign(it || { name: `${typeLabel(type)} · ${MODES[mode]}`, category_id: cat.id, area: 'Rooms', station: 'none', options: [], sort: S.all('menu_items').length }, { price, currency: cur, active: true }));
}
const phStrip = () => rPhotos.map((p, i) => `<div class="rth" style="background-image:url(${p})">${i ? `<button class="rcov" data-act="rm_phcover" data-i="${i}" title="Make cover">★</button>` : '<span class="rcov on">Cover</span>'}<button class="pdel" data-act="rm_phdel" data-i="${i}" aria-label="Remove photo">✕</button></div>`).join('') +
  (rPhotos.length < MAXP ? `<label class="rth radd"><input type="file" accept="image/*" multiple data-in="rm_ph" style="display:none"><span>📷<br>Add photo</span></label>` : '');
inputs.rm_ph = async (el, ev) => {
  if (ev && ev.type !== 'change') return;
  const files = [...el.files].slice(0, MAXP - rPhotos.length);
  for (const f of files) { try { rPhotos.push(await readPhoto(f, 800, 600, 0.7)); } catch (e) { toast(e.message); } }
  $('#rm-ph').innerHTML = phStrip();
};
acts.rm_phdel = el => { rPhotos.splice(Number(el.dataset.i), 1); $('#rm-ph').innerHTML = phStrip(); };
acts.rm_phcover = el => { const [p] = rPhotos.splice(Number(el.dataset.i), 1); rPhotos.unshift(p); $('#rm-ph').innerHTML = phStrip(); };
acts.rm_save = el => {
  const r = el.dataset.id ? S.get('rooms', el.dataset.id) : null, name = $('#rm-name').value.trim();
  if (!name) return toast('Enter the room name');
  const had = r ? (r.photos || []).length : 0;
  const type = typeKey($('#rm-type').value.trim() || 'Standard room');
  if ($('#rm-pday')) { const cur = $('#rm-pcur').value; savePrice(type, 'day', parseFloat($('#rm-pday').value), cur); savePrice(type, 'hour', parseFloat($('#rm-phour').value), cur); }
  if (!roomItem(type, 'day') && !roomItem(type, 'hour')) return toast('Enter the price per night');
  S.save('rooms', Object.assign(r || { active: true, housekeeping: 'clean' }, { name, type, description: $('#rm-desc').value.trim() || null, photos: rPhotos }));
  if (rPhotos.length !== had) M.log('Changed room photos', name + ' · ' + rPhotos.length + ' photo(s)');
  closeModal(); render();
};
// Full-screen photos to show a guest before check-in.
acts.rm_gallery = el => {
  const r = S.get('rooms', el.dataset.id), i = Number(el.dataset.i || 0), P = r.photos || [];
  openModal(`${mhead(esc(r.name) + ' · ' + esc(typeLabel(r.type)))}
    <div class="rbig" style="background-image:url(${P[i]})">${P.length > 1 ? `<button class="rnav l" data-act="rm_gallery" data-id="${r.id}" data-i="${(i - 1 + P.length) % P.length}">‹</button><button class="rnav r" data-act="rm_gallery" data-id="${r.id}" data-i="${(i + 1) % P.length}">›</button><span class="rcount">${i + 1} / ${P.length}</span>` : ''}</div>
    ${r.description ? `<p style="margin:10px 0 0">${esc(r.description)}</p>` : ''}
    <div class="row" style="margin-top:12px">${activeStay(r.id) ? '' : `<button class="btn go block" data-act="rm_in" data-id="${r.id}">Check in to this room</button>`}</div>`, { wide: true });
};
acts.rm_del = async el => {
  const r = S.get('rooms', el.dataset.id);
  if (activeStay(r.id)) return toast('A guest is in this room');
  if (!(await ask('Remove ' + esc(r.name) + '?', 'Past stays are kept in the records.', 'Remove', true))) return;
  r.active = false; S.save('rooms', r); render();
};

// ----- check in -----
let ci = null;
acts.rm_in = el => { ci = { roomId: el.dataset.id, mode: 'day', qty: 1, ...(pendingBk ? { name: pendingBk.name, phone: pendingBk.phone, qty: pendingBk.nights || 1, bk: pendingBk.id } : {}) }; pendingBk = null; drawIn(); };

// ---------- room bookings (from the "Our rooms" page or confirmed by staff) ----------
let pendingBk = null;
const upcoming = () => S.all('reservations', r => r.kind === 'room' && r.status === 'booked' && new Date(r.at).getTime() > Date.now() - 36 * 3600000).sort((a, b) => a.at.localeCompare(b.at));
function roomBookings() {
  const L = upcoming(); if (!L.length) return '';
  return `<div class="card" style="margin-bottom:14px"><h2>Room bookings</h2><div class="list">${L.map(r => `<div class="li" style="flex-wrap:wrap"><div class="grow"><b>${esc(r.name)}</b> <span class="tag gold">${esc(typeLabel(r.room_type || ''))}</span><br>
    <span class="mut small">Arriving ${dtm(r.at)} · ${r.nights || 1} night(s) · ${r.guests || 1} guest(s)${r.phone ? ' · ' + esc(r.phone) : ''}${r.notes ? ' · ' + esc(r.notes) : ''}</span></div>
    <div class="row" style="flex:none;gap:6px"><button class="btn sm ghost" data-act="rb_cancel" data-id="${r.id}">Cancel</button><button class="btn sm go" data-act="rb_in" data-id="${r.id}">Check in</button></div></div>`).join('')}</div></div>`;
}
acts.rb_in = el => {
  const r = S.get('reservations', el.dataset.id), free = S.all('rooms', x => x.active !== false && !activeStay(x.id)).sort((a, b) => (a.type === r.room_type ? 0 : 1) - (b.type === r.room_type ? 0 : 1) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  if (!free.length) return toast('No free room right now');
  openModal(`${mhead('Check in ' + esc(r.name))}<p class="mut" style="margin-top:0">Booked: ${esc(typeLabel(r.room_type || ''))} · ${r.nights || 1} night(s). Choose the room:</p>
    <div class="tgrid">${free.map(x => `<button class="tbl" data-act="rb_pick" data-id="${x.id}" data-r="${r.id}"><b>${esc(x.name)}</b><span class="meta">${esc(typeLabel(x.type))}${x.type === r.room_type ? ' ✓' : ''}</span></button>`).join('')}</div>`, { wide: true });
};
acts.rb_pick = el => { pendingBk = S.get('reservations', el.dataset.r); acts.rm_in(el); };
// Check in a booking that already has its room (from the calendar).
export function checkInBooking(id) { const b = S.get('reservations', id); if (!b.room_id || activeStay(b.room_id)) return acts.rb_in({ dataset: { id } }); pendingBk = b; acts.rm_in({ dataset: { id: b.room_id } }); }
acts.rb_cancel = async el => {
  const r = S.get('reservations', el.dataset.id);
  if (!(await ask('Cancel this booking?', esc(r.name) + ' · ' + dtm(r.at), 'Cancel booking', true))) return;
  r.status = 'cancelled'; S.save('reservations', r); M.log('Cancelled a room booking', r.name); render();
};
function drawIn() {
  const r = S.get('rooms', ci.roomId), it = roomItem(r.type, ci.mode);
  const total = it ? it.price * ci.qty : 0;
  openModal(`${mhead('Check in · ' + esc(r.name))}
    ${(r.photos || []).length ? `<div class="rstrip">${r.photos.map((p, i) => `<button class="rth" style="background-image:url(${p})" data-act="rm_gallery" data-id="${r.id}" data-i="${i}" aria-label="Show photo ${i + 1}"></button>`).join('')}</div>` : ''}
    <p class="mut" style="margin-top:0">${esc(typeLabel(r.type))}${r.description ? ' · ' + esc(r.description) : ''}${M.isMgr(A.user) ? ` · <a href="#" data-act="rm_edit" data-id="${r.id}">${(r.photos || []).length ? 'edit room' : 'edit room / add photos'}</a>` : ''}</p>
    <div class="grid2"><label class="f">Guest name<input id="ci-name" value="${esc(ci.name || '')}" autofocus></label>
    <label class="f">Phone<input id="ci-phone" type="tel" value="${esc(ci.phone || '')}" data-in="ci_phone"></label></div>
    <div id="ci-past">${pastGuest(ci.phone)}</div>
    ${guestFields(ci.g || {})}
    <div class="chips" style="margin-bottom:12px">${Object.entries(MODES).map(([k, l]) => `<button class="chip${ci.mode === k ? ' on' : ''}" data-act="ci_mode" data-v="${k}">${l === 'hourly' ? 'By the hour' : 'By the day'}</button>`).join('')}</div>
    <label class="f">How many ${ci.mode === 'hour' ? 'hours' : 'days (nights)'}<div class="row" style="margin-top:5px"><button class="btn" data-act="ci_q" data-v="-1" style="flex:none">−</button><input id="ci-qty" type="number" min="1" value="${ci.qty}" style="text-align:center" data-in="ci_qty"><button class="btn" data-act="ci_q" data-v="1" style="flex:none">+</button></div></label>
    ${it ? `<div class="due"><div><small>Room charge</small><strong class="num">${money(total, it.currency)}</strong></div><div style="text-align:right"><small>Check-out</small><b>${dtm(dueAt(new Date(), ci.mode, ci.qty))}</b></div></div>`
      : `<div class="warnbox">No ${ci.mode === 'hour' ? 'hourly' : 'nightly'} price for ${esc(typeLabel(r.type))}.${M.isMgr(A.user) ? ' Tap “edit room” above to set it.' : ' Ask a manager to set it.'}</div>`}
    <button class="btn go block lg" data-act="ci_go" ${it ? '' : 'disabled'}>Check in</button>`);
}
const keep = () => { ci.name = ($('#ci-name') || {}).value || ci.name; ci.phone = ($('#ci-phone') || {}).value || ci.phone; ci.g = readGuest() || ci.g; };
inputs.ci_phone = (el, ev) => { if (ev && ev.type !== 'change' && el.value.replace(/\D/g, '').length < 7) return; const p = $('#ci-past'), h = pastGuest(el.value); if (p && p.innerHTML !== h) p.innerHTML = h; };   // unchanged: keep the button under the finger
acts.ci_past = el => { const s = S.get('stays', el.dataset.id); keep(); ci.name = s.guest_name; ci.phone = s.phone; ci.g = { id_type: s.id_type, id_no: s.id_no, nationality: s.nationality, address: s.address, coming_from: s.coming_from, going_to: s.going_to, purpose: s.purpose, guests: s.guests }; drawIn(); };
acts.ci_mode = el => { keep(); ci.mode = el.dataset.v; drawIn(); };
acts.ci_q = el => { keep(); ci.qty = Math.max(1, ci.qty + Number(el.dataset.v)); drawIn(); };
let redrawing = false;
inputs.ci_qty = (e, ev) => { if (redrawing) return; ci.qty = Math.max(1, parseInt(e.value) || 1); if (ev.type === 'change') { redrawing = true; try { keep(); drawIn(); } finally { redrawing = false; } } };
acts.ci_go = () => {
  keep();
  const r = S.get('rooms', ci.roomId), it = roomItem(r.type, ci.mode), name = (ci.name || '').trim();
  if (!name) return toast('Enter the guest name');
  if (activeStay(r.id)) return toast('This room is already taken');
  if (r.housekeeping === 'out') return toast(r.name + ' is out of order');
  const clash = ci.mode === 'day' ? bookingsFor(r.id, M.today(), ci.qty).filter(b => b.id !== ci.bk) : [];
  if (clash.length) return toast(`${r.name} is booked for ${clash[0].name} from ${clash[0].at.slice(0, 10)}. Choose another room or fewer nights.`);
  const st = M.settings(), now = nowIso();
  const o = S.save('orders', { number: M.nextNumber(), status: 'open', table_id: null, table_label: r.name + ' · ' + name, place: 'Lodge',
    server_id: null, server_name: '', guests: null, discount_pct: 0, service_pct: 0, tax_pct: Number(st.tax) || 0, rate: M.rate(), total_usd: 0, total_lrd: 0, opened_at: now });
  S.save('order_items', { order_id: o.id, item_id: it.id, name: `${it.name} · ${r.name}`, qty: ci.qty, price: it.price, currency: it.currency, area: 'Rooms', station: 'none', options: [], sent_qty: ci.qty, void: false });
  M.refreshTotals(o);
  const s = S.save('stays', { room_id: r.id, guest_name: name, phone: (ci.phone || '').trim() || null, mode: ci.mode, qty: ci.qty, check_in: now, check_out_due: dueAt(now, ci.mode, ci.qty), order_id: o.id, ...(ci.g || {}), reservation_id: ci.bk || null });
  if (ci.bk) {
    const bk = S.get('reservations', ci.bk);
    if (bk) { bk.status = 'arrived'; S.save('reservations', bk); }
    // a deposit paid when booking now counts against the bill
    for (const p of depositFor(ci.bk)) { p.order_id = o.id; p.receipt_no = o.number; S.save('payments', p); }
  }
  M.log('Checked in a guest', `${r.name} · ${name} · ${ci.qty} ${ci.mode === 'hour' ? 'hour(s)' : 'day(s)'}`);
  closeModal(); toast(name + ' checked in to ' + r.name);
  ci = null; stayWin(s.id);
};

// ----- an occupied room -----
acts.rm_stay = el => stayWin(el.dataset.id);
function stayWin(id) {
  const s = S.get('stays', id); if (!s) return render();
  const r = S.get('rooms', s.room_id), o = s.order_id && S.get('orders', s.order_id);
  const over = new Date(s.check_out_due) < new Date();
  const paid = o && o.status === 'paid';
  openModal(`${mhead(esc(r.name) + ' · ' + esc(s.guest_name))}
    <div class="info">In since <b>${dtm(s.check_in)}</b> · ${s.qty} ${s.mode === 'hour' ? 'hour(s)' : 'day(s)'}<br>Check-out <b>${dtm(s.check_out_due)}</b>${over ? ` <span class="tag red">overdue ${Math.floor(mins(s.check_out_due) / 60)}h ${mins(s.check_out_due) % 60}m</span>` : ''}${s.phone ? '<br>Phone ' + esc(s.phone) : ''}${s.id_no ? '<br>' + esc(s.id_type || 'ID') + ' ' + esc(s.id_no) : ''}${s.nationality ? ' · ' + esc(s.nationality) : ''}</div>
    ${o ? `<p>Bill <b>${esc(o.number)}</b>: <b class="num">${lrd(o.total_lrd)}</b> <span class="mut">(${money(o.total_usd, 'USD')})</span> ${paid ? '<span class="tag green">paid</span>' : '<span class="tag gold">not paid</span>'}</p>` : ''}
    <div class="grid2" style="gap:10px">
      <button class="btn" data-act="st_ext" data-id="${s.id}">Extend stay</button>
      ${o && !paid ? `<button class="btn" data-act="st_bill" data-id="${s.id}">Add food & drinks</button>` : '<span></span>'}
      ${o && !paid && A.user.role !== 'server' ? `<button class="btn go" data-act="st_pay" data-id="${s.id}">Take payment</button>` : '<span></span>'}
      <button class="btn pri" data-act="st_out" data-id="${s.id}">Check out</button></div>`);
}
acts.st_ext = el => {
  const s = S.get('stays', el.dataset.id);
  openModal(`${mhead('Extend stay')}<label class="f">Add how many ${s.mode === 'hour' ? 'hours' : 'days'}<input id="ex-n" type="number" min="1" value="1" autofocus data-enter="st_extgo" data-id="${s.id}"></label>
    <button class="btn go block" data-act="st_extgo" data-id="${s.id}">Extend</button>`);
};
acts.st_extgo = el => {
  const s = S.get('stays', el.dataset.id), n = parseInt($('#ex-n').value) || 0; if (n < 1) return;
  const r = S.get('rooms', s.room_id), it = roomItem(r.type, s.mode);
  let o = s.order_id && S.get('orders', s.order_id);
  if (!o || o.status !== 'open') {   // first bill already paid: the extension goes on a new bill
    o = S.save('orders', { number: M.nextNumber(), status: 'open', table_label: r.name + ' · ' + s.guest_name, place: 'Lodge', server_name: '', discount_pct: 0, service_pct: 0, tax_pct: Number(M.settings().tax) || 0, rate: M.rate(), total_usd: 0, total_lrd: 0, opened_at: nowIso() });
    s.order_id = o.id;
  }
  if (it) S.save('order_items', { order_id: o.id, item_id: it.id, name: `${it.name} · ${r.name} (extra)`, qty: n, price: it.price, currency: it.currency, area: 'Rooms', station: 'none', options: [], sent_qty: n, void: false });
  M.refreshTotals(o);
  s.qty = Number(s.qty) + n; s.check_out_due = dueAt(s.check_out_due, s.mode, n); S.save('stays', s);
  M.log('Extended a stay', `${r.name} · ${s.guest_name} · +${n} ${s.mode === 'hour' ? 'hour(s)' : 'day(s)'}`);
  toast('Extended to ' + dtm(s.check_out_due)); stayWin(s.id);
};
acts.st_bill = el => { const s = S.get('stays', el.dataset.id); closeModal(); openOrder(s.order_id); };
acts.st_pay = el => { const s = S.get('stays', el.dataset.id); openPay(s.order_id); };
acts.st_out = async el => {
  const s = S.get('stays', el.dataset.id), r = S.get('rooms', s.room_id), o = s.order_id && S.get('orders', s.order_id);
  if (o && o.status === 'open' && M.orderLines(o.id).some(l => !l.void)) {
    if (A.user.role === 'server') return toast('The bill is not paid yet. Call the cashier.');
    if (!(await ask('Bill not paid', `${esc(s.guest_name)} still owes ${lrd(o.total_lrd)}. Take payment first?`, 'Take payment'))) return;
    return openPay(o.id);
  }
  s.checked_out_at = nowIso(); S.save('stays', s);
  r.housekeeping = 'dirty'; S.save('rooms', r);
  M.log('Checked out a guest', `${r.name} · ${s.guest_name}`);
  closeModal(); toast(s.guest_name + ' checked out. ' + r.name + ' needs cleaning.'); render();
};
