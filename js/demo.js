// Demo mode: the whole app with made-up sample data, to show new clients what it does.
// Open the app with ?demo=restaurant (or shop, pharmacy, bar, supermarket, lodge, salon, boutique…), or tap
// "See a demo" on the first screen. The demo lives in its own storage on this device: it never touches a
// real business on the same device, never uploads anything, and "Leave the demo" deletes it.
import * as S from './store.js';
import * as M from './model.js';
import { TYPES } from './modules.js';
import { STARTER } from './seed.js';
import { uuid } from './util.js';

export const DEMO_KEY = 'bd-demo';
export const isDemo = () => { try { return !!localStorage.getItem(DEMO_KEY); } catch (e) { return false; } };
export const demoType = () => { try { return localStorage.getItem(DEMO_KEY) || ''; } catch (e) { return ''; } };
export const DEMO_PINS = { owner: '1234', manager: '2222', cashier: '1111' };
// Types offered on the demo picker (the others work too with ?demo=type).
export const DEMO_TYPES = ['restaurant', 'bar', 'shop', 'supermarket', 'pharmacy', 'lodge', 'salon', 'boutique'];
const NAMES = { restaurant: 'Mama Musu Kitchen', bar: 'Sunset Bar & Lounge', lodge: 'Palm Grove Lodge', hotel: 'Atlantic View Hotel', shop: 'Kollie General Store', supermarket: 'Paynesville Supermarket',
  pharmacy: 'Good Health Pharmacy', salon: 'Glory Beauty Salon', boutique: 'Kula Fashion House', phoneshop: 'Red Light Phone Center', hardware: 'Gbarnga Building Supply', bakery: 'Fresh Bread Bakery', water: 'Pure Life Water', hall: 'Unity Hall Rentals', church: 'Grace Chapel', momo: 'Corner Mobile Money' };

// [name, group, price, currency, cost (US$), opening stock, warn at, unit, days to expiry]
const FOOD = [['Jollof rice with chicken', 'Main meals', 6, 'USD', 2.5, 0], ['Palm butter and rice', 'Main meals', 5.5, 'USD', 2, 0], ['Cassava leaf', 'Main meals', 5, 'USD', 1.8, 0], ['Fried fish and plantain', 'Main meals', 7, 'USD', 3, 0],
  ['Pepper soup', 'Starters', 4, 'USD', 1.5, 0], ['Club beer', 'Beer', 400, 'LRD', 1.4, 96, 24, 'bottle'], ['Coca-Cola', 'Soft drinks', 200, 'LRD', 0.6, 120, 24, 'bottle'], ['Water (small)', 'Soft drinks', 100, 'LRD', 0.25, 150, 30, 'bottle'],
  ['Guinness', 'Beer', 500, 'LRD', 1.8, 60, 24, 'bottle'], ['Johnnie Walker (shot)', 'Spirits', 3, 'USD', 1, 40, 10, 'shot']];
const BAR = [['Club beer', 'Beer', 400, 'LRD', 1.4, 144, 24, 'bottle'], ['Guinness', 'Beer', 500, 'LRD', 1.8, 96, 24, 'bottle'], ['Heineken', 'Beer', 3, 'USD', 1.5, 72, 24, 'bottle'], ['Coca-Cola', 'Soft drinks', 200, 'LRD', 0.6, 96, 24, 'bottle'],
  ['Malta', 'Soft drinks', 250, 'LRD', 0.8, 60, 24, 'bottle'], ['Johnnie Walker (shot)', 'Spirits', 3, 'USD', 1, 60, 10, 'shot'], ['Red wine (glass)', 'Wine', 4, 'USD', 1.5, 30, 6, 'glass'], ['Suya', 'Snacks', 3, 'USD', 1.2, 0], ['Roasted corn', 'Snacks', 150, 'LRD', 0.3, 0]];
const SHOP = [['Rice 25 kg bag', 'Food items', 22, 'USD', 18, 40, 10, 'bag', 200], ['Vegetable oil 1 L', 'Food items', 600, 'LRD', 2.8, 60, 12, 'bottle', 120], ['Sugar 1 kg', 'Food items', 300, 'LRD', 1.4, 80, 20, 'bag', 300],
  ['Milo tin 400 g', 'Drinks', 900, 'LRD', 4.2, 30, 8, 'tin', 12], ['Peak milk tin', 'Drinks', 250, 'LRD', 1.1, 100, 24, 'tin', 9], ['Coca-Cola', 'Drinks', 200, 'LRD', 0.6, 120, 24, 'bottle', 60],
  ['Omo washing powder', 'Household', 350, 'LRD', 1.6, 50, 12, 'bag'], ['Bathing soap', 'Household', 150, 'LRD', 0.6, 90, 24, 'piece'], ['Lonestar scratch card $5', 'Phone and cards', 5, 'USD', 4.6, 40, 10, 'card'], ['Bread', 'Food items', 100, 'LRD', 0.4, 30, 10, 'loaf', 3]];
const PHARM = [['Paracetamol 500 mg (strip)', 'Pain and fever', 50, 'LRD', 0.1, 300, 50, 'strip', 400], ['Coartem (pack)', 'Malaria', 4, 'USD', 2.2, 60, 15, 'pack', 10], ['Amoxicillin 500 mg (strip)', 'Antibiotics', 250, 'LRD', 0.8, 120, 30, 'strip', 25],
  ['ORS sachet', 'Baby care', 50, 'LRD', 0.12, 200, 40, 'sachet', 300], ['Vitamin C (bottle)', 'Vitamins', 3, 'USD', 1.4, 40, 10, 'bottle', 6], ['Ibuprofen 400 mg (strip)', 'Pain and fever', 100, 'LRD', 0.3, 150, 30, 'strip', -3],
  ['Plaster (box)', 'First aid', 2, 'USD', 0.9, 30, 8, 'box', 500], ['Cough syrup', 'Other', 3.5, 'USD', 1.6, 35, 8, 'bottle', 45]];
const SALON = [['Wash and set', 'Hair', 10, 'USD', 0, 0], ['Box braids', 'Braids', 35, 'USD', 0, 0], ['Haircut (men)', 'Barbing', 400, 'LRD', 0, 0], ['Manicure', 'Nails', 8, 'USD', 0, 0], ['Hair cream', 'Hair products', 5, 'USD', 2.5, 30, 6, 'jar']];
const CLOTH = [['Lappa dress', 'Dresses', 25, 'USD', 11, 20, 4, 'piece'], ['Men\'s shirt', 'Tops and shirts', 15, 'USD', 6, 30, 6, 'piece'], ['Jeans', 'Trousers and jeans', 20, 'USD', 9, 25, 5, 'piece'], ['Sandals', 'Shoes', 12, 'USD', 5, 30, 6, 'pair'], ['Handbag', 'Bags and accessories', 18, 'USD', 8, 12, 3, 'piece']];
const ROOMS = [['Standard room (night)', 'Rooms', 35, 'USD', 0, 0], ['Breakfast', 'Meals', 6, 'USD', 2, 0], ['Jollof rice with chicken', 'Meals', 7, 'USD', 2.5, 0], ['Club beer', 'Drinks', 400, 'LRD', 1.4, 96, 24, 'bottle'], ['Water (small)', 'Drinks', 100, 'LRD', 0.25, 120, 24, 'bottle']];
const catalogue = t => ({ restaurant: FOOD, hotel: FOOD, bar: BAR, lodge: ROOMS, pharmacy: PHARM, salon: SALON, boutique: CLOTH, supermarket: SHOP }[t] || SHOP);

// A fixed random sequence, so every demo looks the same and the tests can check it.
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// Build the sample business on this device (the demo storage). Called once, right after the demo starts.
export async function buildDemo(type) {
  const t = TYPES[type] ? type : 'shop', R = rng(20261209), pick = a => a[Math.floor(R() * a.length)];
  // rows are collected here and written in one go at the end (fast, and nothing is queued for upload)
  const out = {}, now = new Date().toISOString();
  const put = (tb, row) => { row.id = row.id || uuid(); row.created_at = row.created_at || now; row.updated_at = now; row.deleted = false; (out[tb] = out[tb] || []).push(row); return row; };
  const day = n => { const d = new Date(); d.setDate(d.getDate() - n); return d; };
  const until = day(-30).toISOString().slice(0, 10), bizId = uuid();
  const settings = { ...M.DEFAULTS, address: 'Broad Street, Monrovia', phone: '0777 000 111', om: '102030', momo: '0886 000 222', tin: '500123456', footer: 'Thank you! Come again.',
    loyal: { on: true, earn: 1, cur: 'USD', value: 1, min: 100 }, expiryDays: 60 };
  await S.setMeta('business', { id: bizId, name: NAMES[t] || 'Demo Business', type: t, modules: {}, plan: 'Trial', billing: 'monthly', licence_until: until, status: 'active', settings, addons: {}, gift_addons: {}, terms_version: 'demo', ref_code: 'DEMO01' });
  await S.setMeta('account', { email: 'demo@example.com', role: 'owner' });
  const dev = { id: uuid(), name: 'Demo till', code: 'D' };
  put('devices', { ...dev, last_seen: new Date().toISOString() });
  await S.setMeta('device', dev);
  M.setRate(185);
  const st = STARTER[t] || STARTER.shop, cats = {};
  st.cats.forEach(([name, area], i) => { cats[name] = put('categories', { name, area, sort: i }); });
  for (let i = 1; i <= (TYPES[t].modules.includes('tables') ? st.tables || 6 : 0); i++) put('floor_tables', { name: 'Table ' + i, area: M.places()[0], seats: 4, x: i, y: 0, w: 10, h: 10, shape: 'square' });
  // staff with PINs: owner 1234, manager 2222, cashier 1111
  const people = [['Grace Owner', 'owner', DEMO_PINS.owner, null, null, '0777 000 111'], ['Musu Kollie', 'manager', DEMO_PINS.manager, 250, 'month', '0777 222 333'], ['James Toe', 'cashier', DEMO_PINS.cashier, 150, 'month', '0886 444 555'], ['Hawa Kamara', 'cashier', '3333', 8, 'day', '0777 666 777']];
  const staff = [];
  for (const [i, [name, role, pin, rate, unit, phone]] of people.entries()) staff.push(put('staff', { name, role, active: true, staff_no: 'ST-000' + (i + 1), pay_rate: rate, pay_unit: unit || 'month', phone, shift_start: '08:00', ...(await M.makePin(pin)) }));
  const sellers = staff.filter(s => s.role !== 'owner');
  // products with stock
  const items = [], batchOf = {};
  for (const [name, cat, price, cur, cost, qty, low, unit, exp] of catalogue(t)) {
    const c = cats[cat] || Object.values(cats)[0], area = c ? c.area : 'Products';
    let s = null;
    if (qty) {
      s = put('stock_items', { name, unit: unit || 'piece', reorder_level: low || 0, cost, cost_currency: 'USD', active: true });
      const at = day(25).toISOString();
      if (exp != null && TYPES[t].modules.includes('expiry')) batchOf[s.id] = { batch: 'B' + (100 + items.length), expiry: day(-exp).toISOString().slice(0, 10) };
      put('stock_moves', { stock_item_id: s.id, kind: 'purchase', qty, cost, ref: 'Opening stock', by_name: 'Grace Owner', at,
        ...(batchOf[s.id] || {}) });
    }
    items.push(put('menu_items', { name, category_id: c ? c.id : null, price, currency: cur, area, station: area === 'Food' ? 'kitchen' : area === 'Drinks' && TYPES[t].modules.includes('bar') ? 'bar' : 'none', options: [], sort: items.length, online: true, active: true,
      cost: cur === 'LRD' ? Math.round(cost * 185) : cost, stock_item_id: s ? s.id : null, stock_per_sale: 1, recipe: [] }));
  }
  const customers = [['Comfort Doe', '0886 123 456'], ['Peter Flomo', '0777 987 654'], ['Esther Johnson', '0770 555 222']].map(([name, phone], i) => put('customers', { name, phone, credit_limit: i === 0 ? 100 : 0, points: 0 }));
  // 14 days of sales, more on Fridays and Saturdays
  const W = ['Orange Money', 'MTN MoMo'];
  let n = 1000;
  for (let dd = 13; dd >= 0; dd--) {
    const d0 = day(dd), wk = d0.getDay(), count = Math.floor((wk === 5 || wk === 6 ? 14 : 8) + R() * 6) - (dd === 0 ? 5 : 0);
    for (let k = 0; k < count; k++) {
      const at = new Date(d0); at.setHours(9 + Math.floor(R() * 11), Math.floor(R() * 60), 0, 0);
      if (dd === 0 && at > new Date()) at.setTime(Date.now() - (k + 1) * 600000);
      const iso = at.toISOString(), who = pick(sellers), o = { id: uuid(), number: 'D-' + (++n), status: 'paid', place: M.places()[0], table_label: TYPES[t].modules.includes('tables') ? 'Table ' + (1 + Math.floor(R() * 6)) : 'Counter',
        server_name: who.name, guests: 1, discount_pct: 0, service_pct: 0, tax_pct: 0, rate: 185, opened_at: iso, closed_at: iso, created_at: iso, customer_id: R() < 0.15 ? pick(customers).id : null };
      let U = 0, L = 0;
      const lines = 1 + Math.floor(R() * 3);
      for (let j = 0; j < lines; j++) {
        const mi = pick(items), q = mi.currency === 'LRD' && R() < 0.5 ? 2 : 1;
        put('order_items', { order_id: o.id, item_id: mi.id, name: mi.name, qty: q, price: mi.price, currency: mi.currency, area: mi.area, station: mi.station, options: [], note: '', sent_qty: q, void: false, created_at: iso });
        if (mi.currency === 'LRD') L += q * mi.price; else U += q * mi.price;
      }
      o.total_usd = Math.round((U + L / 185) * 100) / 100; o.total_lrd = Math.round(U * 185 + L);
      put('orders', o);
      const r = R(), base = { order_id: o.id, created_at: iso, rate: 185, received_by: who.name, received_at: iso, receipt_no: o.number };
      if (r < 0.35) { const w = pick(W); put('payments', { ...base, method: w, currency: 'LRD', amount: o.total_lrd, ref: (w === 'Orange Money' ? 'PP' : 'MP') + iso.slice(2, 10).replace(/-/g, '') + '.' + String(1000 + n).slice(-4) + '.' + String(Math.floor(R() * 90000) + 10000) }); }
      else if (r < 0.65) put('payments', { ...base, method: 'Cash', currency: 'LRD', amount: o.total_lrd });
      else put('payments', { ...base, method: 'Cash', currency: 'USD', amount: o.total_usd });
      // take the goods out of stock
      for (const l of out.order_items.filter(x => x.order_id === o.id)) { const mi = items.find(x => x.id === l.item_id); if (mi && mi.stock_item_id) put('stock_moves', { stock_item_id: mi.stock_item_id, kind: 'sale', qty: l.qty, ref: o.number, order_id: o.id, by_name: who.name, at: iso, ...(batchOf[mi.stock_item_id] || {}) }); }
    }
    if (dd > 0) {   // money out and clock-ins
      if (R() < 0.6) put('expenses', { day: d0.toISOString().slice(0, 10), description: pick(['Transport', 'Generator fuel', 'Market: pepper and onions', 'Cleaning things']), amount: pick([500, 1000, 1500, 2500]), currency: 'LRD', taken_by: pick(sellers).name, given_by: 'Musu Kollie' });
      for (const s of sellers) { const a = new Date(d0); a.setHours(8, Math.floor(R() * 25), 0, 0); const b = new Date(a); b.setHours(18); put('attendance', { staff_id: s.id, staff_name: s.name, clock_in: a.toISOString(), clock_out: b.toISOString(), in_by: s.name }); }
    }
  }
  // a few things the owner should see: a customer who owes, a voided sale for Owner watch
  put('payments', { order_id: null, customer_id: customers[0].id, method: 'Account', currency: 'USD', amount: 45, rate: 185, received_by: 'James Toe', received_at: day(35).toISOString(), receipt_no: 'D-0999' });
  put('activity_log', { at: day(0).toISOString(), staff_name: 'James Toe', action: 'Voided an item', detail: items[0].name + ' on D-' + (n - 2) + ' · customer changed mind · approved by Musu Kollie' });
  for (const [tb, rows] of Object.entries(out)) await S.applyRemote(tb, rows);
  await S.setMeta('seq_', n);   // the next real sale follows on from the sample receipts (no second D-1001)
  // leave nothing waiting to upload: the demo never uploads
  for (const [key] of S.outboxItems()) await S.dropOutbox(key);
}

// Start the demo of a business type: a fresh demo storage, then reload into it.
export function startDemo(type) {
  try { localStorage.setItem(DEMO_KEY, type || 'shop'); localStorage.setItem('bd-demo-new', '1'); localStorage.removeItem('bd-user'); } catch (e) {}
  location.href = location.pathname;
}
// Wipe the demo storage before a new demo is built (called before anything opens it).
export function wipeDemoStore() {
  return new Promise(res => { try { const r = indexedDB.deleteDatabase('laala-demo'); r.onsuccess = r.onerror = r.onblocked = () => res(); } catch (e) { res(); } });
}
// Leave: delete the demo storage and go back to the real app on this device.
export function leaveDemo() {
  try { localStorage.removeItem(DEMO_KEY); localStorage.removeItem('bd-demo-new'); localStorage.removeItem('bd-user'); localStorage.setItem('bd-from-demo', '1'); } catch (e) {}
  const go = () => { location.href = location.pathname; };
  try { const r = indexedDB.deleteDatabase('laala-demo'); r.onsuccess = r.onerror = r.onblocked = go; } catch (e) { go(); }
}
