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
};

// What each business type starts with. "areas" are the groups on the selling screen.
export const TYPES = {
  restaurant:  { label: 'Restaurant', word: 'Menu', areas: ['Food', 'Drinks'], modules: ['tables', 'kitchen', 'bar', 'online', 'invoices', 'rewards', 'credit', 'giftcards', 'points'] },
  bar:         { label: 'Bar', word: 'Menu', areas: ['Drinks', 'Food'], modules: ['tables', 'bar', 'tabs', 'empties', 'nightcount', 'gate', 'happyhour', 'rewards', 'credit', 'giftcards', 'points'] },
  lodge:       { label: 'Lodge or guest house', word: 'Price list', areas: ['Rooms', 'Food', 'Drinks'], modules: ['rooms', 'credit', 'invoices', 'giftcards', 'points'] },
  hotel:       { label: 'Hotel', word: 'Price list', areas: ['Rooms', 'Food', 'Drinks'], modules: ['rooms', 'tables', 'kitchen', 'bar', 'online', 'invoices', 'rewards', 'credit', 'giftcards', 'points'] },
  shop:        { label: 'Shop or store', word: 'Products', areas: ['Products'], modules: ['barcode', 'cartons', 'credit', 'invoices', 'giftcards', 'points'] },
  supermarket: { label: 'Supermarket or wholesale', word: 'Products', areas: ['Products'], modules: ['barcode', 'expiry', 'cartons', 'wholesale', 'credit', 'rewards', 'giftcards', 'points'] },
  pharmacy:    { label: 'Pharmacy', word: 'Products', areas: ['Products'], modules: ['barcode', 'expiry', 'rx', 'insurance', 'credit', 'giftcards', 'points'] },
  salon:       { label: 'Salon or barber shop', word: 'Services', areas: ['Services', 'Products'], modules: ['appointments', 'commission', 'credit', 'rewards', 'giftcards', 'points'] },
  phoneshop:   { label: 'Phone shop', word: 'Products', areas: ['Products'], modules: ['barcode', 'serials', 'repairs', 'credit', 'giftcards', 'points'] },
  momo:        { label: 'Mobile money agent', word: 'Products', areas: ['Products'], modules: ['agent', 'barcode', 'credit'] },
  hardware:    { label: 'Hardware or building materials', word: 'Products', areas: ['Products'], modules: ['barcode', 'cartons', 'measure', 'delivery', 'invoices', 'wholesale', 'credit', 'giftcards', 'points'] },
  bakery:      { label: 'Bakery', word: 'Products', areas: ['Products'], modules: ['production', 'distributors', 'wholesale', 'credit', 'barcode', 'giftcards', 'points'] },
  water:       { label: 'Water factory (sachet and bottled)', word: 'Products', areas: ['Products'], modules: ['production', 'distributors', 'wholesale', 'cartons', 'credit'] },
  hall:        { label: 'Hall, chair and tent rental', word: 'Products', areas: ['Products'], modules: ['rentals', 'invoices', 'credit'] },
  church:      { label: 'Church or ministry', word: 'Products', areas: ['Products'], modules: ['church'] },
  boutique:    { label: 'Clothing store or boutique', word: 'Products', areas: ['Products'], modules: ['barcode', 'variants', 'layaway', 'tailoring', 'credit', 'rewards', 'giftcards', 'points'] },
};
export const DEFAULT_TYPE = 'shop';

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

// Is this part switched on for this business?
export function has(mod, b = business()) {
  const t = TYPES[b.type] || TYPES[DEFAULT_TYPE];
  const o = b.modules || {};
  if (Object.prototype.hasOwnProperty.call(o, mod)) return !!o[mod];
  return t.modules.includes(mod);
}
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

// Shops, supermarkets, pharmacies and boutiques: products are counted one by one, so each product
// has its own stock (no recipes, no kitchen).
export const isRetail = (b = business()) => (TYPES[b.type] || TYPES[DEFAULT_TYPE]).areas.join() === 'Products';
