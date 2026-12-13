// Business rules: settings, exchange rate, order totals, staff PINs, logging, attendance.
import { paperColours, readable } from './theme.js';
import * as S from './store.js';
import { sha256, randomSalt, dayKey, nowIso, pad, stableId, usd, lrd, LOCAL } from './util.js';
import * as MOD from './modules.js';
import { APP } from './config.js';
import { localFirst, country, isLiberia } from './country.js';

export const ROLES = { owner: 'Owner', manager: 'Manager', cashier: 'Cashier', server: 'Server', kitchen: 'Kitchen', bar: 'Bar', event_lead: 'Event supervisor', event: 'Event staff' };
// Staff can work for the main business or for its events brand (when the events part is on).
export const UNITS = () => MOD.has('events') ? [['main', bizName()], ['events', brand('events').name]] : [['main', bizName()]];
export const isEventsUnit = u => u === 'events' || u === 'Bailey Caters';   // second name: staff imported from the older app
export const unitName = u => isEventsUnit(u) ? brand('events').name : bizName();
export const isEventRole = r => r === 'event' || r === 'event_lead';
// Roles offered when adding staff (event roles only when the events part is on).
// Server, Kitchen and Bar roles only for businesses that serve food or drinks.
export const roleList = () => Object.entries(ROLES).filter(([k]) => (MOD.has('events') || !isEventRole(k)) && (k !== 'server' || MOD.servesFood()) && (k !== 'kitchen' || MOD.has('kitchen')) && (k !== 'bar' || MOD.has('bar')));
// Who issues documents: the business itself ('main'), or its events/catering brand ('events').
// Records made before December 2026 may still say 'cg' / 'bailey' for these two: isEventsBrand reads both.
export const isEventsBrand = k => k === 'events' || k === 'bailey';
const rgbOf = h => /^#[0-9a-f]{6}$/i.test(h || '') ? [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) : null;
export function brand(key) {
  const s = settings(), color = rgbOf(s.color) || [11, 110, 79];
  if (isEventsBrand(key)) {
    const b = { ...EVENTS_BRAND, ...(s.bailey || {}), ...(s.events_brand || {}) };
    for (const k of ['address', 'om', 'momo', 'bank', 'tin']) if (!b[k]) b[k] = s[k];
    return { key: 'events', logo: b.logo || s.logo || '', hex: s.color || '', color, dark: [17, 20, 32], ...b };
  }
  const pc = paperColours(s);
  return { key: 'main', name: bizName(), tagline: s.tagline || MOD.type().label, logo: s.logo || '', hex: s.color || '', color, dark: pc.deep, second: readable(pc.accent, pc.deep, 4.5).map(Math.round),
    address: s.address, phone: s.phone, email: s.email, om: s.om, momo: s.momo, bank: s.bank, tin: s.tin };
}
export const EVENTS_BRAND = { name: 'Events & Catering', tagline: 'Events · Catering', phone: '', email: '', address: '', om: '', momo: '', bank: '', tin: '',
  terms_quote: 'Prices valid until the date above. A deposit confirms your event date.', terms_proforma: 'Please pay the deposit to confirm the booking. The balance is due before the event.' };
// Groups on the selling screen and places for tables depend on the business type.
export const areas = () => MOD.areas();
export const servesFood = () => MOD.servesFood();
export const itemsWord = () => MOD.itemsWord();
export const places = () => [MOD.has('tables') ? (MOD.typeKey() === 'bar' ? 'Bar' : 'Restaurant') : 'Shop', ...(MOD.has('bar') && MOD.typeKey() !== 'bar' ? ['Bar'] : []), ...(MOD.has('rooms') ? ['Lodge'] : [])];
// The first screen after signing in: tables for restaurants and bars, the till for everyone else.
export const home = () => MOD.has('tables') ? 'tables' : 'sell';
export const isMgr = s => !!s && (s.role === 'owner' || s.role === 'manager');

// Points and "on account" sales are not money received. Account sales are paid later (Money → Accounts).
// Gift cards were paid for when the card was sold, so spending one is not new money either.
export const isMoney = p => p.method !== 'Loyalty points' && p.method !== 'Account' && p.method !== 'Insurance' && p.method !== 'Gift card';

// Time specials and happy hour: { price, from: '16:00', to: '19:00', days: [0..6] } (empty days = every day).
export function specialNow(m, d = new Date()) {
  const sp = m && m.special; if (!sp || sp.price == null || sp.price === '') return null;
  const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  if (hm < (sp.from || '00:00') || hm > (sp.to || '23:59')) return null;
  if (sp.days && sp.days.length && !sp.days.includes(d.getDay())) return null;
  return Number(sp.price);
}
// Bar happy hour for the whole business: settings.happy = { on, from, to, days, pct, area: 'Drinks' }.
export function happyNow(m, d = new Date()) {
  const h = settings().happy; if (!h || !h.on || !(Number(h.pct) > 0) || !MOD.has('happyhour')) return null;
  if (m && h.area && m.area !== h.area) return null;
  const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  if (hm < (h.from || '00:00') || hm >= (h.to || '23:59')) return null;
  if (h.days && h.days.length && !h.days.includes(d.getDay())) return null;
  return h;
}
export const priceNow = m => {
  const p = specialNow(m); if (p != null) return p;
  const h = happyNow(m); if (!h) return Number(m.price);
  const v = Number(m.price) * (1 - Number(h.pct) / 100);
  return m.currency === 'LRD' ? Math.round(v / LOCAL.step) * LOCAL.step : Math.round(v * 100) / 100;
};
export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DEFAULTS = {
  nightAt: '21:00',
  address: '',
  phone: '', email: '', tin: '',
  om: '', momo: '', bank: '',
  rate: 160, service: 0, tax: 0, dayEnd: 5,
  footer: 'Thank you! Come again.',
};
export const settings = () => ({ ...DEFAULTS, ...((S.meta.business || {}).settings || {}) });
export const bizName = () => (S.meta.business || {}).name || APP.name;

// Today's exchange rate: the newest rate entered, or the business default.
export function rate() {
  const r = S.all('rates').sort((a, b) => (b.day + b.updated_at).localeCompare(a.day + a.updated_at))[0];
  return r ? Number(r.rate) : Number(settings().rate) || 160;
}
// The rate that was in use on a past day (the newest rate entered on or before it).
export function rateOn(day) {
  const d = String(day || '').slice(0, 10);
  const r = S.all('rates', x => x.day <= d).sort((a, b) => (b.day + b.updated_at).localeCompare(a.day + a.updated_at))[0];
  return r ? Number(r.rate) : rate();
}
export function setRate(v) {
  const day = dayKey(Date.now(), settings().dayEnd);
  const ex = S.all('rates', r => r.day === day)[0];
  S.save('rates', Object.assign(ex || { id: stableId(((S.meta.business || {}).id || '') + ':rate:' + day), day }, { rate: Number(v) }));
}
export const today = () => dayKey(Date.now(), settings().dayEnd);

// The currency the owner likes to read money in (each device remembers its own choice).
export const cur = () => { let v = null; try { v = localStorage.getItem('bd-cur'); } catch (e) {} return v ? (v === 'LRD' ? 'LRD' : 'USD') : localFirst() ? 'LRD' : 'USD'; };
export const setCur = c => { try { localStorage.setItem('bd-cur', c === 'LRD' ? 'LRD' : 'USD'); } catch (e) {} };
// A US$ amount shown in the chosen currency, and in the other one.
export const showMain = (u, r = rate()) => cur() === 'LRD' ? lrd(u * r) : usd(u);
export const showOther = (u, r = rate()) => cur() === 'LRD' ? usd(u) : lrd(u * r);

// ---------- order totals ----------
export const lineTotal = l => (Number(l.qty) || 0) * (Number(l.price) || 0);
export function orderLines(orderId) {
  return S.all('order_items', l => l.order_id === orderId).sort((a, b) => a.created_at.localeCompare(b.created_at));
}
// All prices are in US$ or L$. Totals are kept exactly, and shown in both currencies.
export function totals(order, lines, r = rate()) {
  let U = 0, L = 0;
  for (const l of lines) { if (l.void) continue; if (l.currency === 'LRD') L += lineTotal(l); else U += lineTotal(l); }
  const sub = U + L / r;
  const disc = sub * (Number(order.discount_pct) || 0) / 100;
  const base = sub - disc;
  const svc = base * (Number(order.service_pct) || 0) / 100;
  const tax = base * (Number(order.tax_pct) || 0) / 100;
  const exact = base + svc + tax;
  return { sub, disc, svc, tax, exact, usd: Math.round(exact * 100) / 100, lrd: Math.round(exact * r), onlyLrd: L > 0 && U === 0, rate: r };
}
export function refreshTotals(order) {
  const t = totals(order, orderLines(order.id));
  order.total_usd = t.usd; order.total_lrd = t.lrd; order.rate = t.rate;
  S.save('orders', order);
  return t;
}
export const paymentsFor = orderId => S.all('payments', p => p.order_id === orderId && !p.void);
// How much of a payment counts towards the bill, in US$.
// ---------- loyalty points ----------
// settings.loyal = { on, earn (points for each US$1), cur ('USD' or 'LRD'), value (what 100 points pay, in cur), min (points needed before they can be used) }.
// Older businesses only had settings.pts (US$ value of 100 points): that still works.
export function loyal() {
  const s = settings(), L = s.loyal || (Number(s.pts) > 0 ? { on: true, earn: 1, cur: 'USD', value: Number(s.pts), min: 100 } : { on: false });
  const out = { earn: 1, cur: 'USD', value: 1, min: 100, ...L };
  out.on = !!L.on && Number(out.value) > 0 && MOD.has('points');
  // The plan no longer includes points: customers can still spend what they earned, but earn no more.
  out.spendOnly = !out.on && !!L.on && Number(out.value) > 0 && MOD.locked('points');
  return out;
}
// A customer's points: what they had before the points list existed, plus every earn and use since.
// Each sale adds its own lines (never changes a total), so two tills working offline never lose points.
export const pointMoves = c => S.all('points_moves', m => m.customer_id === c.id && !m.void);
export const pointsOf = c => !c ? 0 : Math.max(0, Math.round((Number(c.points) || 0) + pointMoves(c).reduce((a, m) => a + Number(m.points || 0), 0)));
// What points pay, in the business's points currency (US$ rounded down to the cent, L$ to the dollar).
export const pointsWorth = (pts, L = loyal()) => L.cur === 'LRD' ? Math.floor(pts * L.value / 100) : Math.floor(pts * L.value + 1e-9) / 100;
export const pointsMoney = (pts, L = loyal()) => { const w = pointsWorth(pts, L), r = rate(); return L.cur === 'LRD' ? lrd(w) + ' (' + usd(w / r) + ')' : usd(w) + ' (' + lrd(w * r) + ')'; };
export const payUsd = p => p.currency === 'LRD' ? Number(p.amount) / Number(p.rate || rate()) : Number(p.amount);

export function nextNumber(prefix = '') {
  const code = (S.meta.device || {}).code || 'A';
  const k = 'seq_' + prefix;
  const n = (S.meta[k] || 1000) + 1;
  S.setMeta(k, n);
  return prefix ? prefix + '-' + code + n : code + '-' + n;
}

// ---------- staff ----------
export async function makePin(pin) { const salt = randomSalt(); return { pin_salt: salt, pin_hash: await sha256(salt + ':' + pin) }; }
export async function checkPin(staff, pin) { return !!staff.pin_hash && (await sha256(staff.pin_salt + ':' + pin)) === staff.pin_hash; }
export async function findManagerByPin(pin) {
  for (const s of S.all('staff', x => x.active !== false && isMgr(x))) if (await checkPin(s, pin)) return s;
  return null;
}
export const activeStaff = () => S.all('staff', s => s.active !== false).sort((a, b) => a.name.localeCompare(b.name));
// People who can sign in on a till (event staff without a PIN cannot).
export const loginStaff = () => activeStaff().filter(s => s.pin_hash);

export function log(action, detail) {
  S.save('activity_log', { at: nowIso(), staff_name: S.ctx.actor || '', action, detail: detail || '' });
}
export const openShift = staffId => S.all('attendance', a => a.staff_id === staffId && !a.clock_out)[0] || null;
export function clockIn(st, by) {
  if (openShift(st.id)) return;
  S.save('attendance', { staff_id: st.id, staff_name: st.name, clock_in: nowIso(), in_by: by || st.name });
  S.save('activity_log', { at: nowIso(), staff_name: st.name, action: 'Clocked in', detail: by && by !== st.name ? 'by ' + by : '' });
}
export function clockOut(st, by) {
  const a = openShift(st.id); if (!a) return;
  a.clock_out = nowIso(); a.out_by = by || st.name; S.save('attendance', a);
  const h = (new Date(a.clock_out) - new Date(a.clock_in)) / 3600000;
  S.save('activity_log', { at: nowIso(), staff_name: st.name, action: 'Clocked out', detail: (by && by !== st.name ? 'by ' + by + ' · ' : '') + h.toFixed(1) + ' hours' });
}

// ---------- receipt text (32 characters wide, for receipt printers) ----------
export function receiptText(order, lines, pays, opts = {}) {
  const st = settings(), W = 32, line = '-'.repeat(W);
  const c = x => x.length >= W ? x : ' '.repeat(Math.floor((W - x.length) / 2)) + x;
  const r = (l, v) => { l = String(l); v = String(v); return l.length + v.length + 1 > W ? l + '\n' + v.padStart(W) : l + ' '.repeat(W - l.length - v.length) + v; };
  const m = (v, cur) => (v < 0 ? '-' : '') + (cur === 'LRD' ? LOCAL.sym + Math.abs(Math.round(v)).toLocaleString('en-US') : '$' + Math.abs(Number(v)).toFixed(2));
  const t = totals(order, lines, order.rate || rate());
  const o = [c(bizName().toUpperCase()), c(st.tagline || MOD.type().label)];
  (st.address || '').match(/.{1,32}(\s|$)/g)?.forEach(x => o.push(c(x.trim())));
  if (st.phone || st.whatsapp) o.push(c([st.phone ? 'Tel ' + st.phone : '', st.whatsapp ? 'WhatsApp ' + st.whatsapp : ''].filter(Boolean).join(' · ')).slice(0, 64));
  if (st.tin) o.push(c('TIN ' + st.tin));
  o.push(line, c(opts.bill ? 'BILL - NOT PAID' : order.status === 'void' ? '*** VOIDED ***' : 'RECEIPT ' + order.number));
  o.push(c(new Date(order.closed_at || Date.now()).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })));
  if (order.table_label && order.place !== 'Counter' && order.table_label !== 'Counter') o.push('Table: ' + order.table_label);
  if (order.server_name) o.push('Server: ' + order.server_name);
  if (opts.cashier) o.push('Cashier: ' + opts.cashier);
  o.push(line);
  for (const l of lines) if (!l.void) o.push(r(l.qty + ' x ' + l.name, m(lineTotal(l), l.currency)));
  o.push(line, r('Subtotal', m(t.sub, 'USD')));
  if (t.disc) o.push(r('Discount ' + order.discount_pct + '%', '-' + m(t.disc, 'USD')));
  if (t.svc) o.push(r('Service ' + order.service_pct + '%', m(t.svc, 'USD')));
  if (t.tax) o.push(r('Tax ' + order.tax_pct + '%', m(t.tax, 'USD')));
  o.push(r('TOTAL', m(t.usd, 'USD')), r('', m(t.lrd, 'LRD')), r('Rate', LOCAL.sym + t.rate + ' = $1'));
  if (!opts.bill && pays && pays.length) {
    o.push(line);
    for (const p of pays) {
      if (p.amount < 0) { o.push(r(p.method === 'Cash' ? 'Change given' : 'Change by ' + p.method, m(-p.amount, p.currency))); continue; }
      o.push(r(p.method === 'Cash' ? (p.currency === 'LRD' ? 'Cash ' + LOCAL.sym : 'Cash US$') + (p.tendered != null ? ' given' : '') : p.method, m(p.amount, p.currency)));
      if (p.ref) o.push(r('  Ref', p.ref));
      if (p.change) o.push(r('  Cash given', m(p.tendered, p.currency)), r('  Change', m(p.change, p.currency)));
    }
  }
  if (opts.bill) {
    if (st.om || st.momo) o.push(line);
    const W = country().w, lr = isLiberia();
    if (st.om) o.push('Pay by ' + W[0], '  Merchant code ' + st.om, ...(lr ? ['  L$ *144*253#  US$ *144*164#'] : []));
    if (st.momo) o.push('Pay by ' + W[1], '  Merchant no. ' + st.momo, ...(lr ? ['  Dial *156*3#'] : []));
  }
  if (!opts.bill && order.customer_id && order.status === 'paid' && loyal().on) {
    const cu = S.get('customers', order.customer_id), mv = S.all('points_moves', m => m.order_id === order.id && !m.void);
    const got = mv.filter(m => m.kind === 'earn').reduce((a, m) => a + Number(m.points), 0), used = -mv.filter(m => m.kind === 'use').reduce((a, m) => a + Number(m.points), 0);
    if (cu) { o.push(line, 'Customer: ' + cu.name); if (used) o.push(r('Points used', String(used))); o.push(r('Points earned', String(got)), r('Points now', String(pointsOf(cu)))); }
  }
  o.push(line, c(st.footer || ''));
  if (st.social) o.push(c(st.social));
  return o.join('\n');
}
// The same receipt as parts, for the printed slip, the slip PDF and the receipt shown on screen
// (big, bold and black; the WhatsApp text above stays plain).
export function receiptData(order, lines, pays, opts = {}) {
  const st = settings(), t = totals(order, lines, order.rate || rate());
  const m = (v, cur) => (v < 0 ? '-' : '') + (cur === 'LRD' ? LOCAL.sym + Math.abs(Math.round(v)).toLocaleString('en-US') : '$' + Math.abs(Number(v)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const d = { logo: st.logo || '', name: bizName(), tagline: st.tagline || MOD.type().label, address: st.address || '',
    contact: [st.phone ? 'Tel ' + st.phone : '', st.whatsapp ? 'WhatsApp ' + st.whatsapp : ''].filter(Boolean).join(' · '), tin: st.tin ? 'TIN ' + st.tin : '',
    title: opts.bill ? 'BILL · NOT PAID' : order.status === 'void' ? 'VOIDED' : 'RECEIPT', number: order.number,
    date: new Date(order.closed_at || Date.now()).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }), meta: [], items: [], sums: [], pays: [], extra: [], how: [], footer: st.footer || '', social: st.social || '' };
  if (order.table_label && order.place !== 'Counter' && order.table_label !== 'Counter') d.meta.push(['Table', order.table_label]);
  if (order.server_name && order.server_name !== opts.cashier) d.meta.push(['Served by', order.server_name]);
  if (opts.cashier) d.meta.push(['Cashier', opts.cashier]);
  const cu = order.customer_id && S.get('customers', order.customer_id); if (cu) d.meta.push(['Customer', cu.name]);
  for (const l of lines) if (!l.void) d.items.push({ qty: Number(l.qty), name: l.name, note: l.note || '', each: m(l.price, l.currency), amount: m(lineTotal(l), l.currency) });
  if (t.disc || t.svc || t.tax) d.sums.push(['Subtotal', m(t.sub, 'USD')]);
  if (t.disc) d.sums.push(['Discount ' + order.discount_pct + '%', '-' + m(t.disc, 'USD')]);
  if (t.svc) d.sums.push(['Service ' + order.service_pct + '%', m(t.svc, 'USD')]);
  if (t.tax) d.sums.push(['Tax ' + order.tax_pct + '%', m(t.tax, 'USD')]);
  d.total = m(t.usd, 'USD'); d.totalLocal = m(t.lrd, 'LRD'); d.rate = LOCAL.sym + t.rate + ' = $1';
  if (!opts.bill && pays && pays.length) for (const p of pays) {
    if (p.amount < 0) { d.pays.push([p.method === 'Cash' ? 'Change given' : 'Change by ' + p.method, m(-p.amount, p.currency)]); continue; }
    d.pays.push([p.method === 'Cash' ? (p.currency === 'LRD' ? 'Cash ' + LOCAL.sym : 'Cash US$') : p.method, m(p.amount, p.currency), p.ref ? 'Ref ' + p.ref : '']);
    if (p.change) d.pays.push(['Cash given', m(p.tendered, p.currency)], ['Change', m(p.change, p.currency)]);
  }
  if (opts.bill) {
    const W = country().w, lr = isLiberia();
    if (st.om) d.how.push('Pay by ' + W[0] + ': merchant code ' + st.om + (lr ? ' (L$ *144*253#, US$ *144*164#)' : ''));
    if (st.momo) d.how.push('Pay by ' + W[1] + ': merchant no. ' + st.momo + (lr ? ' (dial *156*3#)' : ''));
  }
  if (!opts.bill && cu && order.status === 'paid' && loyal().on) {
    const mv = S.all('points_moves', x => x.order_id === order.id && !x.void);
    const got = mv.filter(x => x.kind === 'earn').reduce((a, x) => a + Number(x.points), 0), used = -mv.filter(x => x.kind === 'use').reduce((a, x) => a + Number(x.points), 0);
    if (used) d.extra.push(['Points used', String(used)]); d.extra.push(['Points earned', String(got)], ['Points now', String(pointsOf(cu))]);
  }
  return d;
}
export const pad2 = pad;
