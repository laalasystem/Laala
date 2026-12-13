// Business types and the parts (modules) each one switches on.
// The product owner picks the type when adding a client, and can switch any
// module on or off for that one client (businesses.modules, e.g. {"rooms": true}).
import * as S from './store.js';

// Parts every business always gets: selling, products, stock, customers, staff, money, reports.
export const MODULES = {
  tables:   { label: 'Tables and open bills', note: 'Seat customers at tables and keep their bill open.' },
  kitchen:  { label: 'Kitchen screen', note: 'Orders go to a kitchen screen or printer.' },
  bar:      { label: 'Bar screen', note: 'Drink orders go to a bar screen or printer.' },
  rooms:    { label: 'Rooms and guest stays', note: 'Check guests in and out, charge per night or per day.' },
  online:   { label: 'Online orders and bookings', note: 'Customers order or book from a QR code or link.' },
  invoices: { label: 'Quotes and invoices', note: 'Make quotations, pro-formas and invoices.' },
  events:   { label: 'Events and catering', note: 'Plan events, event staff and their pay.' },
  rewards:  { label: 'Rewards club', note: 'Points and rewards for loyal customers.' },
  credit:   { label: 'Customer credit (pay later)', note: 'Customers buy now and pay later.' },
  barcode:  { label: 'Barcode scanning', note: 'Scan products at the till.' },
  expiry:   { label: 'Batches and expiry dates', note: 'Track expiry dates and warn before stock expires.' },
  rx:       { label: 'Prescriptions', note: 'Record the doctor and patient when selling medicine that needs a prescription.' },
  insurance:{ label: 'Insurance claims', note: 'Charge medicine to an insurance card and claim it from the company.' },
  variants: { label: 'Sizes and colours', note: 'Stock for each size and colour; pick them when selling.' },
  layaway:  { label: 'Keep it for me (deposits)', note: 'A customer pays a deposit; the item is kept for them until they pay the rest.' },
  tailoring:{ label: 'Tailoring orders', note: 'Measurements, sewing stages and a WhatsApp message when it is ready.' },
  cartons:  { label: 'Pieces and cartons', note: 'Sell one piece or a whole carton; stock is counted in pieces.' },
  wholesale:{ label: 'Wholesale prices', note: 'A lower price for wholesale customers and shops that buy to resell.' },
  tabs:     { label: 'Tabs', note: 'Open a tab in a customer\'s name with a spending limit.' },
  empties:  { label: 'Crates and empties', note: 'Crate and bottle deposits from customers, empties sent back to the supplier.' },
  nightcount:{ label: 'Night count', note: 'Count the bottles at closing and see what is missing.' },
  gate:     { label: 'Gate fees', note: 'Charge entry at the door and count people in.' },
  happyhour:{ label: 'Happy hour', note: 'Drinks cheaper at set hours, priced by the till.' },
  serials:  { label: 'IMEI / serial numbers', note: 'Each phone has its own IMEI: receive, sell and check warranty by IMEI.' },
  repairs:  { label: 'Repair tickets', note: 'Take phones in for repair, track them and tell the customer when ready.' },
  agent:    { label: 'Mobile money agent', note: 'Orange and MTN float, cash in and cash out, commission.' },
  measure:  { label: 'Sell by length or weight', note: 'Metres of wire, kg of nails: the till asks how much.' },
  delivery: { label: 'Deliveries', note: 'Deliver orders to the site, with driver, WhatsApp and a delivery note.' },
  production:{ label: 'Production', note: 'Recipes, materials and what you make each day, with the real cost of each piece.' },
  distributors:{ label: 'Distributors', note: 'Distributors take goods on credit, bring back what did not sell, and pay later.' },
  rentals:  { label: 'Rentals', note: 'Rent out halls, chairs, tables and tents by date, with deposits and missing-item charges.' },
  church:   { label: 'Church tools', note: 'Giving, pledges, members, attendance and spending approved by the pastor.' },
  appointments:{ label: 'Bookings', note: 'Book customers for each stylist, with WhatsApp reminders.' },
  commission:{ label: 'Commission', note: 'Record who did each service and pay them a % of it with their salary.' },
  points:   { label: 'Loyalty points', note: 'Customers earn points when they buy and pay with them later, in US$ or L$.' },
  giftcards:{ label: 'Gift cards', note: 'Sell gift cards in US$ or L$; customers spend them at the till, a bit at a time.' },
  books:    { label: 'Books and taxes', note: 'Profit and loss, what you own and owe, and the taxes worked out for you.' },
  watch:    { label: 'Owner watch', note: 'See cancelled sales, removed items, discounts, money given back and short tills, by staff, with the things to check.' },
};

// What each business type starts with. "areas" are the groups on the selling screen.
export const TYPES = {
  restaurant:  { label: 'Restaurant', word: 'Menu', areas: ['Food', 'Drinks'], modules: ['tables', 'kitchen', 'bar', 'online', 'invoices', 'rewards', 'credit', 'giftcards', 'points'] },
  bar:         { label: 'Bar', word: 'Menu', areas: ['Drinks', 'Food'], modules: ['tables', 'bar', 'tabs', 'empties', 'nightcount', 'gate', 'happyhour', 'rewards', 'credit', 'giftcards', 'points', 'invoices'] },
  lodge:       { label: 'Lodge or guest house', word: 'Price list', areas: ['Rooms', 'Food', 'Drinks'], modules: ['rooms', 'credit', 'invoices', 'giftcards', 'points'] },
  hotel:       { label: 'Hotel', word: 'Price list', areas: ['Rooms', 'Food', 'Drinks'], modules: ['rooms', 'tables', 'kitchen', 'bar', 'online', 'invoices', 'rewards', 'credit', 'giftcards', 'points'] },
  shop:        { label: 'Shop or store', word: 'Products', areas: ['Products'], modules: ['barcode', 'expiry', 'cartons', 'credit', 'invoices', 'giftcards', 'points'] },
  supermarket: { label: 'Supermarket or wholesale', word: 'Products', areas: ['Products'], modules: ['barcode', 'expiry', 'cartons', 'wholesale', 'credit', 'rewards', 'giftcards', 'points', 'invoices'] },
  pharmacy:    { label: 'Pharmacy', word: 'Products', areas: ['Products'], modules: ['barcode', 'expiry', 'rx', 'insurance', 'credit', 'giftcards', 'points', 'invoices'] },
  salon:       { label: 'Salon or barber shop', word: 'Services', areas: ['Services', 'Products'], modules: ['appointments', 'commission', 'credit', 'rewards', 'giftcards', 'points', 'invoices'] },
  phoneshop:   { label: 'Phone shop', word: 'Products', areas: ['Products'], modules: ['barcode', 'serials', 'repairs', 'credit', 'giftcards', 'points', 'invoices'] },
  momo:        { label: 'Mobile money agent', word: 'Products', areas: ['Products'], modules: ['agent', 'barcode', 'credit'] },
  hardware:    { label: 'Hardware or building materials', word: 'Products', areas: ['Products'], modules: ['barcode', 'cartons', 'measure', 'delivery', 'invoices', 'wholesale', 'credit', 'giftcards', 'points'] },
  bakery:      { label: 'Bakery', word: 'Products', areas: ['Products'], modules: ['production', 'distributors', 'wholesale', 'credit', 'barcode', 'giftcards', 'points', 'invoices'] },
  water:       { label: 'Water factory (sachet and bottled)', word: 'Products', areas: ['Products'], modules: ['production', 'distributors', 'wholesale', 'cartons', 'credit', 'invoices'] },
  hall:        { label: 'Hall, chair and tent rental', word: 'Products', areas: ['Products'], modules: ['rentals', 'invoices', 'credit'] },
  church:      { label: 'Church or ministry', word: 'Products', areas: ['Products'], modules: ['church'] },
  boutique:    { label: 'Clothing store or boutique', word: 'Products', areas: ['Products'], modules: ['barcode', 'variants', 'layaway', 'tailoring', 'credit', 'rewards', 'giftcards', 'points', 'invoices'] },
};
// Every type has Books and taxes (it is a part so plans can include it or not).
// Every type has Owner watch too (Business and Pro plans, or an add-on).
for (const t of Object.values(TYPES)) t.modules.push('books', 'watch');
export const DEFAULT_TYPE = 'shop';

// ---------- plans and add-ons ----------
// The product owner sets these in the console; the database sends them with the licence (licence_info).
// These are the starting values, used only until this device has fetched the real ones.
const CORE = ['tables', 'kitchen', 'bar', 'rooms', 'credit', 'barcode', 'expiry', 'rx', 'variants', 'cartons', 'tabs', 'happyhour', 'serials', 'repairs', 'agent', 'measure', 'production', 'rentals', 'church', 'appointments'];
const GROW = ['books', 'invoices', 'points', 'giftcards', 'layaway', 'tailoring', 'wholesale', 'empties', 'nightcount', 'gate', 'delivery', 'distributors', 'commission', 'watch'];
export const PLAN_NAMES = ['Starter', 'Business', 'Pro'];
export const PLANS_START = {
  Starter: { devices: 1, features: CORE },
  Business: { devices: 3, features: [...CORE, ...GROW] },
  Pro: { devices: 10, features: [...CORE, ...GROW, 'online', 'rewards', 'insurance', 'events'] },
};
export const ADDONS_START = [
  { key: 'device', label: 'Extra till or phone', price: 3, devices: 1, qty: true, features: [], on: true },
  { key: 'books', label: 'Books and taxes', price: 5, features: ['books'], on: true },
  { key: 'giftpoints', label: 'Gift cards and loyalty points', price: 5, features: ['giftcards', 'points'], on: true },
  { key: 'invoices', label: 'Quotes and invoices', price: 3, features: ['invoices'], on: true },
  { key: 'trade', label: 'Wholesale, deliveries and distributors', price: 4, features: ['wholesale', 'delivery', 'distributors'], on: true },
  { key: 'barcontrol', label: 'Bar control: night count, crates, gate', price: 4, features: ['nightcount', 'empties', 'gate'], on: true },
  { key: 'keepsew', label: 'Keep-it-for-me and tailoring', price: 3, features: ['layaway', 'tailoring'], on: true },
  { key: 'commission', label: 'Staff commission', price: 3, features: ['commission'], on: true },
  { key: 'online', label: 'Online orders and bookings', price: 8, features: ['online'], on: true },
  { key: 'rewards', label: 'Rewards club', price: 4, features: ['rewards'], on: true },
  { key: 'insurance', label: 'Insurance claims', price: 8, features: ['insurance'], on: true },
  { key: 'events', label: 'Events and catering', price: 5, features: ['events'], on: true },
  { key: 'watch', label: 'Owner watch: theft and void alerts', price: 3, features: ['watch'], on: true },
];
// What every plan gives, whatever the product owner sets: selling, stock, customers, staff and PINs, money,
// US$ and L$, cash / Orange / MTN, working offline, receipts, Today and reports, the nightly summary,
// backups and records download. These are never locked.
export const ALWAYS = ['Sell, stock and customers', 'Staff with PINs', 'Money in US$ and L$', 'Cash, Orange Money and MTN MoMo, split as the customer likes',
  'Works with no internet', 'Receipts by WhatsApp or print', 'Today screen and reports', 'Day summary to the owner', 'Daily backup and records download'];
export const plans = () => (S.meta.licenceInfo || {}).plans || PLANS_START;
export const addonList = () => (S.meta.licenceInfo || {}).addons || ADDONS_START;
export const myAddons = (b = business()) => b.addons || (S.meta.licenceInfo || {}).my_addons || {};
// Add-ons the product owner gave free: never charged.
export const giftAddons = (b = business()) => b.gift_addons || (S.meta.licenceInfo || {}).gift_addons || {};
// The plan whose parts this business gets: a free trial (or no plan) gets everything in Pro.
export function planOf(b = business()) {
  const P = plans(), k = b.plan && b.plan !== 'Trial' && P[b.plan] ? b.plan : null;
  return { key: k || 'Pro', trial: !k, ...(P[k || 'Pro'] || PLANS_START.Pro) };
}
// Does the plan (or a paid add-on) include this part? A part that no plan mentions is never locked.
export function planAllows(mod, b = business()) {
  const P = plans(), p = planOf(b);
  if (p.trial || (p.features || []).includes(mod)) return true;
  if (!Object.values(P).some(x => (x.features || []).includes(mod))) return true;
  const mine = myAddons(b);
  return addonList().some(a => mine[a.key] && (a.features || []).includes(mod));
}
// Add-ons that would unlock this part.
export const addonsFor = mod => addonList().filter(a => a.on !== false && (a.features || []).includes(mod));
// The cheapest plan that includes this part.
export const planFor = mod => PLAN_NAMES.find(k => ((plans()[k] || {}).features || []).includes(mod)) || null;
// How many tills/phones this business may use (null = no limit).
export function deviceLimit(b = business()) {
  const info = S.meta.licenceInfo || {};
  if (info.devices !== undefined && b === business()) return info.devices;
  const p = planOf(b); if (p.devices == null) return null;
  const mine = myAddons(b);
  return Number(p.devices) + addonList().reduce((a, x) => a + (Number(x.devices) || 0) * (Number(mine[x.key]) || 0), 0);
}
// Is this device beyond the plan's number of devices? The oldest devices keep working.
export function deviceOver() {
  const lim = deviceLimit(), me = (S.meta.device || {}).id;
  if (lim == null || !me) return false;
  const list = S.all('devices').sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')) || String(a.code).localeCompare(String(b.code)));
  const i = list.findIndex(d => d.id === me);
  return i >= lim;
}

export const business = () => S.meta.business || {};
// Licence on this device (works offline): trial / paid / grace / readonly / suspended.
// The database applies the same rule, so changing this file cannot unlock a read-only business.
export function licence() {
  const b = business(), info = S.meta.licenceInfo || {}, grace = Number(info.grace_days) || 7, remind = Number(info.remind_days) || 7;
  const until = b.licence_until && /^\d{4}-\d{2}-\d{2}/.test(String(b.licence_until)) ? String(b.licence_until).slice(0, 10) : null, today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const days = until ? Math.round((new Date(until + 'T12:00:00Z') - new Date(today + 'T12:00:00Z')) / 86400000) : null;
  let state = b.status === 'suspended' ? 'suspended' : days == null ? 'paid' : days >= 0 ? (b.plan === 'Trial' ? 'trial' : 'paid') : -days <= grace ? 'grace' : 'readonly';
  return { state, until, days, grace, graceLeft: days != null && days < 0 ? grace + days : null, plan: b.plan || '', billing: b.billing || 'monthly',
    readOnly: state === 'readonly' || state === 'suspended', soon: days != null && days >= 0 && days <= remind, info };
}
export const typeKey = () => (TYPES[business().type] ? business().type : DEFAULT_TYPE);
export const type = () => TYPES[typeKey()];

// Is this part switched on for this business (by its type, or by the product owner)?
export function switched(mod, b = business()) {
  const t = TYPES[b.type] || TYPES[DEFAULT_TYPE];
  const o = b.modules || {};
  if (Object.prototype.hasOwnProperty.call(o, mod)) return !!o[mod];
  // an add-on the business has (bought or given) switches its parts on, even if the type does not use them
  return t.modules.includes(mod) || addonList().some(a => (myAddons(b) || {})[a.key] && (a.features || []).includes(mod));
}
// Can this business use this part now: switched on, and in its plan or an add-on it paid for?
export const has = (mod, b = business()) => switched(mod, b) && planAllows(mod, b);
// Switched on for this business type, but its plan does not include it: shown with a lock, to add.
export const locked = (mod, b = business()) => switched(mod, b) && !planAllows(mod, b);
export const modulesOn = (b = business()) => Object.keys(MODULES).filter(m => has(m, b));

// Groups on the selling screen: the type's list, plus Rooms when the rooms part is on.
export function areas() {
  const a = [...type().areas];
  if (has('rooms') && !a.includes('Rooms')) a.push('Rooms');
  if (!has('rooms')) return a.filter(x => x !== 'Rooms');
  return a;
}
// Restaurants say "Menu"; shops say "Products".
export const itemsWord = () => type().word;
// Does this business serve food or drinks (tables, a kitchen or a bar)? Restaurant-only words and tips show only then.
export const servesFood = (b = business()) => ['tables', 'kitchen', 'bar'].some(m => has(m, b));

// Shops, supermarkets, pharmacies and boutiques: products are counted one by one, so each product
// has its own stock (no recipes, no kitchen).
export const isRetail = (b = business()) => (TYPES[b.type] || TYPES[DEFAULT_TYPE]).areas.join() === 'Products';
