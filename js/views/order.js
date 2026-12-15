// Taking an order: menu on the left, the bill on the right (a sheet on phones).
import * as S from '../store.js';
import * as M from '../model.js';
import { $, esc, usd, lrd, money, nowIso, toast, ago } from '../util.js';
import { A, acts, inputs, render, openModal, closeModal, mhead, approve, ask } from '../ui.js';
import { openPay, showReceipt, phoneFor } from './pay.js';
import { receiptHtml, printReceipt, receiptSlipPdf } from '../print.js';
import { sendMenu } from '../send.js';
import { receiptA4 } from '../pdfkit.js';
import { billToInvoice } from './docs.js';
import { custLabel, custDatalist, fromLabel } from './customers.js';
import * as MOD from '../modules.js';
import { pickVariant, askRx, leftOf, stockOf } from './products.js';
import { layawayStart, pickUnit, unitPrice, setWholesale } from './extras.js';
import { onlyExpired } from './stock.js';
import { tabOk } from './bar.js';
import { pickStylist } from './salon.js';
import { pickSerial, serialOf } from './phoneshop.js';
import { isMeasured, askQty, packName } from './hardware.js';
import { hasOpts, pickOptions } from './split.js';
import * as V from '../voice.js';
import * as Lite from '../lite.js';
import { isLiberia } from '../country.js';

let draft = null;   // a new bill that has no items yet

export function openOrder(id, d) {
  A.orderId = id; draft = id ? null : d; A.view = 'order'; A.sheet = false; A.q = '';
  if (!A.area || !id) A.area = M.areas()[0];
  render();
}
const order = () => A.orderId ? S.get('orders', A.orderId) : null;

// The till for shops, supermarkets and pharmacies (and quick counter sales anywhere):
// the same screen as a bill, started fresh every time with no table.
export function vSell() {
  const o = order();
  if (!o || o.status !== 'open') { A.orderId = null; if (!draft) draft = { place: 'Counter', table_label: 'Counter sale' }; }
  return vOrder();
}

function ensureOrder() {
  let o = order(); if (o) return o;
  const me = A.user, st = M.settings();
  o = S.save('orders', {
    number: M.nextNumber(), status: 'open', table_id: draft.table_id, table_label: draft.table_label, place: draft.place, tab: draft.tab || null,
    server_id: me.role === 'server' ? me.id : null, server_name: me.role === 'server' ? me.name : '',
    guests: null, discount_pct: 0, service_pct: Number(st.service) || 0, tax_pct: Number(st.tax) || 0,
    rate: M.rate(), total_usd: 0, total_lrd: 0, opened_at: nowIso(),
  });
  A.orderId = o.id; draft = null;
  M.log('Opened a bill', o.number + ' · ' + (o.table_label || ''));
  return o;
}

// First letter of the product name, shown in a coloured square when there is no photo
const initial = name => (String(name || '').match(/\p{L}/u) || ['•'])[0].toUpperCase();

function itemsGrid() {
  const q = A.q.trim().toLowerCase(), o = order(), lines = o ? M.orderLines(o.id) : [];
  const counts = {}; for (const l of lines) if (!l.void) counts[l.item_id] = (counts[l.item_id] || 0) + Number(l.qty);
  const one = M.areas().length < 2;
  const list = heard && !q ? heard.ids.map(id => S.get('menu_items', id)).filter(m => m && m.active !== false)
    : S.all('menu_items', m => m.active !== false && (q ? (m.name.toLowerCase().includes(q) || (m.barcode && String(m.barcode) === q)) : (one || m.area === A.area) && (!A.cat || m.category_id === A.cat)))
    .sort((a, b) => (a.sort || 0) - (b.sort || 0));
  const lite = Lite.isOn();
  if (!list.length) return heard && !q ? '<p class="empty">No item sounds like that. Try again, or type the name.</p>' : '<p class="empty">No items here.</p>';
  const retail = MOD.isRetail();
  const cats = S.all('categories').sort((x, y) => (x.sort || 0) - (y.sort || 0) || String(x.name).localeCompare(String(y.name))).map(c => c.id);
  return list.map(m => {
    const ph = m.image && !lite, now = M.priceNow(m), deal = now !== Number(m.price), c = counts[m.id] || 0;
    const st = retail && m.stock_item_id ? stockOf(m) : null, n = st ? leftOf(m) : null;
    const lvl = st == null ? '' : n <= 0 ? 'none' : (Number(st.reorder_level) > 0 && n <= Number(st.reorder_level)) ? 'low' : '';
    const left = st == null ? '' : `<small class="left${lvl ? ' ' + lvl : ''}">${n <= 0 ? 'none left' : (Math.round(n * 100) / 100) + ' left'}</small>`;
    const price = deal ? `<s>${money(m.price, m.currency)}</s> ${money(now, m.currency)}` : `${m.was_price ? `<s>${money(m.was_price, m.currency)}</s> ` : ''}${money(m.price, m.currency)}`;
    return `<button class="it${ph ? ' wph' : ''}${c ? ' sel' : ''}${lvl === 'none' ? ' out' : ''}" style="--tc:var(--tc${Math.max(0, cats.indexOf(m.category_id)) % 6})" data-act="it_add" data-id="${m.id}">`
      + (ph ? `<i class="ph" style="background-image:url(${m.image})"></i>` : '')
      + `<span class="it-top">${ph ? '' : `<i class="ini" aria-hidden="true">${esc(initial(m.name))}</i>`}${left}</span>`
      + `<span class="nm">${esc(m.name)}</span>`
      + `<span class="ft"><b>${price}</b>${c ? `<i class="q">×${c}</i>` : ''}</span>`
      + (deal ? `<i class="hh">${M.specialNow(m) != null ? 'Special' : 'Happy hour'}</i>` : '')
      + '</button>';
  }).join('');
}

function ticketHtml() {
  const o = order(), d = draft || {};
  const label = o ? o.table_label : d.table_label, lines = o ? M.orderLines(o.id) : [];
  const t = o ? M.totals(o, lines) : null;
  const unsent = lines.filter(l => !l.void && l.station !== 'none' && Number(l.qty) > Number(l.sent_qty || 0)).length;
  const live = lines.filter(l => !l.void).length;
  return `<div class="th"><div style="flex:1"><h2>${esc(label || 'New bill')}</h2><span class="mut small">${o ? esc(o.number) + ' · ' + ago(o.opened_at) : 'Not started'}${o && o.server_name ? ' · ' + esc(o.server_name) : ''}</span></div>
    ${o ? '<button class="btn sm" data-act="od_more">More</button>' : ''}<button class="btn sm ghost mob" data-act="od_sheet" style="display:${innerWidth <= 860 ? 'inline-flex' : 'none'}">Close</button></div>
    ${t && live ? `<div class="tk-total"><div><small>Total · ${(n => n + ' item' + (n === 1 ? '' : 's'))(lines.filter(l => !l.void).reduce((a, l) => a + Number(l.qty), 0))}</small><b class="num" id="tk-total">${t.onlyLrd ? lrd(t.lrd) : usd(t.usd)}</b></div><span class="num">${t.onlyLrd ? usd(t.usd) : lrd(t.lrd)}<br>at L$${t.rate}</span></div>` : ''}
    <div class="lines">${lines.length ? lines.map(l => {
      const sent = Number(l.sent_qty || 0);
      return `<div class="ln${l.void ? ' void' : ''}"><div><div class="nm">${esc(l.name)}</div>
        <div class="sub">${money(l.price, l.currency)} each${sent && !l.void ? ` · <span class="tag green">${sent >= l.qty ? 'sent' : sent + ' sent'}</span>` : ''}${l.void ? ' · <span class="tag red">voided</span>' : ''}${l.note ? ' · ' + esc(l.note) : ''}</div></div>
        <div style="text-align:right"><b class="num">${money(M.lineTotal(l), l.currency)}</b></div>
        ${l.void ? '' : `<div class="ctl"><button data-act="ln_dec" data-id="${l.id}" aria-label="One less">−</button><span>${l.qty}</span><button data-act="ln_inc" data-id="${l.id}" aria-label="One more">+</button><button data-act="ln_note" data-id="${l.id}" style="width:auto;padding:0 10px;font-size:13px">Note</button></div>`}
      </div>`;
    }).join('') : `<p class="empty">${M.servesFood() ? 'Tap items on the menu to add them.' : 'Tap products to add them.'}</p>`}</div>
    <div class="tf">${t ? `${t.disc || t.svc || t.tax ? `<div class="tot"><span>Subtotal</span><span class="num">${usd(t.sub)}</span></div>` : ''}
      ${t.disc ? `<div class="tot"><span>Discount ${o.discount_pct}%</span><span class="num">−${usd(t.disc)}</span></div>` : ''}
      ${t.svc ? `<div class="tot"><span>Service ${o.service_pct}%</span><span class="num">${usd(t.svc)}</span></div>` : ''}
      ${t.tax ? `<div class="tot"><span>Tax ${o.tax_pct}%</span><span class="num">${usd(t.tax)}</span></div>` : ''}
      <div class="tot big"><span>Total</span><span class="num">${t.onlyLrd ? lrd(t.lrd) : usd(t.usd)}</span></div>
      <div class="tot"><span></span><span class="num small">${t.onlyLrd ? usd(t.usd) : lrd(t.lrd)} at L$${t.rate}</span></div>` : ''}
      <div class="acts">${MOD.has('kitchen') || MOD.has('bar') ? `<button class="btn" data-act="od_send" ${unsent ? '' : 'disabled'}>Send${unsent ? ' (' + unsent + ')' : ''}</button>` : ''}
      <button class="btn" data-act="od_bill" ${live ? '' : 'disabled'}>Bill or quote</button>
      ${o && MOD.has('layaway') && A.user.role !== 'server' && !o.return_of ? `<button class="btn" data-act="od_keep" ${live ? '' : 'disabled'}>Keep it for me</button>` : ''}
      ${o && MOD.has('delivery') && !o.return_of ? `<button class="btn" data-act="od_deliver" ${live ? '' : 'disabled'}>Deliver</button>` : ''}
      ${o && MOD.has('wholesale') ? `<button class="btn${o.wholesale ? ' dark' : ''}" data-act="od_whole">Wholesale ${o.wholesale ? 'on' : 'off'}</button>` : ''}
      ${A.user.role === 'server' ? '<p class="mut small" style="grid-column:1/-1;margin:4px 0 0">The cashier takes payment.</p>' : `<div class="fastpay"><span class="fp-lab">${live ? 'Pay with one tap' : 'Add items, then pay'}</span>
        <button class="btn fp fp-cash" data-act="od_pay" ${live ? '' : 'disabled'}>Cash${t ? `<small class="num">${t.onlyLrd ? lrd(t.lrd) : usd(t.usd)}</small>` : ''}</button>
        <button class="btn fp fp-om${isLiberia() ? ' lr' : ''}" data-act="od_pay" data-m="om" ${live ? '' : 'disabled'}>Orange Money</button>
        <button class="btn fp fp-momo${isLiberia() ? ' lr' : ''}" data-act="od_pay" data-m="momo" ${live ? '' : 'disabled'}>MTN MoMo</button>
        <button class="btn fp-other" data-act="od_pay" data-m="more" ${live ? '' : 'disabled'}>Other ways or split</button></div>`}</div></div>`;
}

export function vOrder() {
  if (!M.areas().includes(A.area)) A.area = M.areas()[0];
  const one = M.areas().length < 2;
  const cats = S.all('categories', c => one || c.area === A.area).sort((a, b) => (a.sort || 0) - (b.sort || 0));
  const o = order(), lines = o ? M.orderLines(o.id).filter(l => !l.void) : [];
  const n = lines.reduce((a, l) => a + Number(l.qty), 0), t = o ? M.totals(o, M.orderLines(o.id)) : null;
  return `<div class="ord"><section class="menu">
    <div class="row" style="flex-wrap:wrap">${A.view === 'sell' ? '' : `<button class="btn sm" data-act="od_back" style="flex:none">← ${M.home() === 'tables' ? 'Tables' : 'Till'}</button>`}
      <div class="chips" style="flex:1">${(M.areas().length > 1 ? M.areas() : []).map(a => `<button class="chip${A.area === a && !A.q ? ' on' : ''}" data-act="od_area" data-v="${a}">${a}</button>`).join('')}</div></div>
    ${(h => h ? `<div class="info" id="hh-on" style="margin:8px 0">🍻 Happy hour: ${h.pct}% off ${esc((h.area || 'drinks').toLowerCase())} until ${esc(h.to)}</div>` : '')(M.happyNow(null))}
    <div class="srch"><input class="search" type="search" placeholder="${MOD.has('barcode') ? 'Scan a barcode or search' : 'Search'}" value="${esc(A.q)}" data-in="od_q" data-enter="od_scan" autocomplete="off">${A.view === 'sell' && MOD.isRetail() && A.user.role !== 'server' ? '<button class="btn srch-ex" data-act="ex_start" title="Exchange or return" aria-label="Exchange or return"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h13l-3-3M20 17H7l3 3"/></svg><span>Exchange</span></button>' : ''}${V.supported() ? `<button class="mic${V.listening() ? ' on' : ''}" data-act="od_voice" aria-label="Say the item name" title="Say the item name"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0014 0M12 17v4M8 21h8"/></svg></button>` : ''}</div>
    <div id="od-voice">${voiceHint()}</div>
    ${A.q || heard ? '' : `<div class="chips" style="margin-bottom:10px"><button class="chip${!A.cat ? ' on' : ''}" data-act="od_cat" data-v="">All</button>${cats.map(c => `<button class="chip${A.cat === c.id ? ' on' : ''}" data-act="od_cat" data-v="${c.id}">${esc(c.name)}</button>`).join('')}</div>`}
    <div class="items" id="od-items">${itemsGrid()}</div></section>
    <aside class="ticket${A.sheet ? ' open' : ''}" id="od-ticket">${ticketHtml()}</aside></div>
    <button class="mbar" data-act="od_sheet"><span>${n} item${n === 1 ? '' : 's'} · ${t ? (t.onlyLrd ? lrd(t.lrd) : usd(t.usd)) : '$0.00'}</span><span>View bill ›</span></button>`;
}
function refresh() {
  const g = $('#od-items'), tk = $('#od-ticket');
  if (!g || !tk) return render();
  g.innerHTML = itemsGrid(); tk.innerHTML = ticketHtml(); tk.classList.toggle('open', A.sheet);
  const mb = $('.mbar'); if (mb) { const o = order(); const ls = o ? M.orderLines(o.id) : []; const t = o ? M.totals(o, ls) : null; const n = ls.filter(l => !l.void).reduce((a, l) => a + Number(l.qty), 0); mb.firstElementChild.textContent = `${n} item${n === 1 ? '' : 's'} · ${t ? (t.onlyLrd ? lrd(t.lrd) : usd(t.usd)) : '$0.00'}`; }
}
export const refreshOrder = refresh;

acts.od_keep = () => { const o = order(); if (o) layawayStart(o); };
acts.od_whole = () => { const o = order(); if (o) { setWholesale(o, !o.wholesale); refresh(); } };
acts.od_back = () => { A.view = M.home(); A.orderId = null; draft = null; render(); };
// A barcode scanner types the code and presses Enter: add that product at once.
acts.od_scan = el => {
  const q = String(el.value || '').trim(); if (!q) return;
  const all = S.all('menu_items', m => m.active !== false);
  const hit = all.find(m => m.barcode && String(m.barcode) === q) || (() => { const f = all.filter(m => m.name.toLowerCase().includes(q.toLowerCase())); return f.length === 1 ? f[0] : null; })();
  if (!hit && MOD.has('serials')) { const x = serialOf(q); if (x && x.status === 'in_stock') { acts.it_add({ dataset: { id: x.item_id, serial: x.imei } }); A.q = ''; el.value = ''; return; } if (x) return toast('That phone was already sold (' + x.status + ')'); }
  if (!hit) return toast('No product with that code');
  acts.it_add({ dataset: { id: hit.id } });
  A.q = ''; el.value = ''; const g = $('#od-items'); if (g) g.innerHTML = itemsGrid();
};
acts.od_area = el => { A.area = el.dataset.v; A.cat = ''; A.q = ''; heard = null; render(); };
acts.od_cat = el => { A.cat = el.dataset.v; render(); };
acts.od_sheet = () => { A.sheet = !A.sheet; refresh(); };
inputs.od_q = el => { A.q = el.value; heard = null; const v = $('#od-voice'); if (v) v.innerHTML = ''; $('#od-items').innerHTML = itemsGrid(); };

// ---------- voice search ----------
let heard = null;   // { words, ids } when what was said fits more than one item, or none
function voiceHint() {
  if (V.listening()) return '<p class="voice-hint mut" role="status">Listening… say the item name, like “two rice”.</p>';
  if (!heard) return '';
  return `<p class="voice-hint" role="status">Heard “<b>${esc(heard.words)}</b>”. ${heard.ids.length ? 'Tap the right one.' : ''} <a href="#" data-act="od_voice_clear">Clear</a></p>`;
}
const voiceRefresh = () => { const v = $('#od-voice'), b = $('.mic'); if (v) v.innerHTML = voiceHint(); if (b) b.classList.toggle('on', V.listening()); const g = $('#od-items'); if (g) g.innerHTML = itemsGrid(); };
acts.od_voice_clear = (el, ev) => { ev && ev.preventDefault(); heard = null; render(); };
acts.od_voice = () => {
  if (V.listening()) { V.stop(); return voiceRefresh(); }
  heard = null; A.q = ''; const q = $('input.search'); if (q) q.value = '';
  V.listen(guesses => heardSaid(guesses), msg => { toast(msg); voiceRefresh(); }, voiceRefresh);
  voiceRefresh();
};
// What was heard: add the item when it is clear, else show the closest items.
export function heardSaid(guesses) {
  const items = S.all('menu_items', m => m.active !== false);
  const r = V.match(guesses, items);
  if (r.sure) {
    const m = r.best[0].item; heard = null; voiceRefresh();
    acts.it_add({ dataset: r.qty > 1 ? { id: m.id, qty: String(r.qty) } : { id: m.id } });
    toast('Added ' + (r.qty > 1 ? r.qty + ' × ' : '') + m.name);
    return r;
  }
  heard = { words: (guesses[0] || r.words || '').trim(), ids: r.best.map(x => x.item.id) };
  voiceRefresh();
  return r;
}

acts.it_add = async el => {
  const m = S.get('menu_items', el.dataset.id); if (!m) return;
  const variant = el.dataset.variant || null;
  // clothing: pick the colour and size first
  if (!variant && MOD.has('variants') && m.variants && (m.variants.sizes || []).length) return pickVariant(m, v => acts.it_add({ dataset: { id: m.id, variant: v } }));
  // pharmacy: never sell expired medicine; write down the prescription when one is needed
  if (m.stock_item_id && onlyExpired(m.stock_item_id)) return toast(`Only expired ${m.name} is left. Do not sell it: take it off the shelf.`);
  const unit = el.dataset.unit || null;
  // supermarket: one piece or a whole carton
  if (!unit && MOD.has('cartons') && Number(m.pack_size) > 1) return pickUnit(m, !!(order() || {}).wholesale, u => acts.it_add({ dataset: { id: m.id, variant: variant || '', unit: u } }));
  const mq = el.dataset.qty ? Number(el.dataset.qty) : null;
  if (!mq && unit !== 'carton' && isMeasured(m)) return askQty(m, q => acts.it_add({ dataset: { id: m.id, qty: q, unit: unit || '' } }));
  const serial = el.dataset.serial || null;
  if (!serial && m.serial && MOD.has('serials')) return pickSerial(m, imei => acts.it_add({ dataset: { id: m.id, serial: imei } }));
  // restaurant: choices and extras (chicken or fish, extra pepper)
  const opts = el.dataset.opts ? JSON.parse(el.dataset.opts) : null;
  if (!opts && hasOpts(m) && !MOD.isRetail()) return pickOptions(m, c => acts.it_add({ dataset: { id: m.id, opts: JSON.stringify(c) } }));
  const staffId = el.dataset.staff || null;
  if (!staffId && MOD.has('commission') && m.area === 'Services') return pickStylist(m, sid => acts.it_add({ dataset: { id: m.id, staff: sid } }));
  const who = staffId ? S.get('staff', staffId) : null;
  let rx = null;
  if (m.rx && MOD.has('rx') && !((order() || {}).rx || []).some(r => r.item === m.name)) { rx = await askRx(m); if (!rx) return; }
  const o = ensureOrder();
  if (rx) { o.rx = [...(o.rx || []), rx]; S.save('orders', o); M.log('Recorded a prescription', `${m.name} · ${rx.patient} · ${rx.doctor}`); }
  const per = unit === 'carton' ? Number(m.pack_size) : null;
  const price = MOD.isRetail() ? unitPrice(m, unit, o.wholesale) : Math.round((M.priceNow(m) + (opts ? opts.extra : 0)) * 100) / 100;
  if (!(await tabOk(o, price / (m.currency === 'LRD' ? M.rate() : 1)))) return;
  const ex = M.orderLines(o.id).find(l => l.item_id === m.id && (l.variant || null) === variant && (Number(l.per) || null) === per && !l.void && !Number(l.sent_qty) && !l.note && Number(l.price) === price && (l.staff_id || null) === staffId && !serial && !l.serial && (!mq || !isMeasured(m)) && JSON.stringify(l.options || []) === JSON.stringify(opts ? opts.names : []));
  if (ex) { ex.qty = Number(ex.qty) + (mq || 1); S.save('order_items', ex); }
  else S.save('order_items', { order_id: o.id, item_id: m.id, name: opts && opts.names.length ? `${m.name} (${opts.names.join(', ')})` : variant ? `${m.name} (${variant})` : per ? `${m.name} (${packName(m)} of ${per})` : who ? `${m.name} · ${who.name}` : serial ? `${m.name} · IMEI ${serial}${Number(m.warranty_days) > 0 ? ' · ' + m.warranty_days + ' days warranty' : ''}` : m.name, variant, per, serial, staff_id: staffId, staff_name: who ? who.name : null, qty: mq || 1, price, currency: m.currency, area: m.area, station: m.station, options: opts ? opts.names : [], note: '', sent_qty: 0, void: false });
  M.refreshTotals(o); refresh();
};
acts.ln_inc = async el => { const l = S.get('order_items', el.dataset.id); if (!l) return; if (l.serial) return toast('Each phone has its own IMEI. Tap the product again to add another.'); if (!(await tabOk(order(), Number(l.price) / (l.currency === 'LRD' ? M.rate() : 1)))) return; l.qty = Number(l.qty) + 1; S.save('order_items', l); M.refreshTotals(order()); refresh(); };
acts.ln_dec = async el => {
  const l = S.get('order_items', el.dataset.id); if (!l) return;
  const sent = Number(l.sent_qty || 0);
  if (Number(l.qty) - 1 < sent) {
    const ok = await approve(`Remove ${l.name} that was already sent to the ${stationOf(l)}`, true); if (!ok) return;
    if (Number(l.qty) <= 1) { l.void = true; } else { l.qty = Number(l.qty) - 1; l.sent_qty = Math.min(sent, l.qty); }
    S.save('order_items', l);
    if (l.station !== 'none') { const o = order(); S.save('kitchen_tickets', { order_id: o.id, number: o.number, station: stationOf(l), table_label: o.table_label, server_name: A.user.name,
      items: [{ name: l.name, qty: 1, note: '' }], note: 'CANCEL: do not make this · ' + ok.reason, cancel: true, status: 'new', times: { new: nowIso() } }); }
    M.log('Voided an item', `${l.name} on ${order().number} · ${ok.reason} · approved by ${ok.by}`);
  } else if (Number(l.qty) <= 1) S.remove('order_items', l);
  else { l.qty = Number(l.qty) - 1; S.save('order_items', l); }
  M.refreshTotals(order()); refresh();
};
acts.ln_note = el => {
  const l = S.get('order_items', el.dataset.id); if (!l) return;
  openModal(`${mhead('Note for ' + esc(l.name))}<label class="f">Note<input id="ln-note" value="${esc(l.note || '')}" placeholder="No pepper, well done, extra ice…" autofocus data-enter="ln_notesave" data-id="${l.id}"></label>
    <button class="btn pri block" data-act="ln_notesave" data-id="${l.id}">Save note</button>`);
};
acts.ln_notesave = el => {
  const l = S.get('order_items', el.dataset.id); if (!l) return;
  const note = $('#ln-note').value.trim();
  if (Number(l.sent_qty) && note !== (l.note || '')) {   // a note on items already sent: split the unsent part
    if (Number(l.qty) > Number(l.sent_qty)) { const rest = Number(l.qty) - Number(l.sent_qty); l.qty = l.sent_qty; S.save('order_items', l); S.save('order_items', { ...l, id: undefined, created_at: undefined, created_by: undefined, qty: rest, sent_qty: 0, note }); }
    else { toast('Already sent. Tell the kitchen directly.'); closeModal(); return; }
  } else { l.note = note; S.save('order_items', l); }
  closeModal(); refresh();
};

// Send new items to the kitchen and bar screens.
// Where a line is prepared: its own station, or by area when missing (drinks never go to the kitchen).
export const stationOf = l => l.station || (l.area === 'Drinks' ? 'bar' : 'kitchen');
// Send items not yet sent to the kitchen and bar screens. Returns the stations used.
export function sendLines(o, by) {
  const lines = M.orderLines(o.id).filter(l => !l.void && l.station !== 'none' && Number(l.qty) > Number(l.sent_qty || 0));
  if (!lines.length) return [];
  for (const st of ['kitchen', 'bar']) {
    const L = lines.filter(l => stationOf(l) === st);
    if (!L.length) continue;
    S.save('kitchen_tickets', { order_id: o.id, number: o.number, station: st, table_label: o.table_label, server_name: o.server_name || by,
      items: L.map(l => ({ name: l.name, qty: Number(l.qty) - Number(l.sent_qty || 0), note: l.note || '' })), note: o.channel && o.channel !== 'pos' ? (o.delivery ? 'DELIVERY' : o.channel === 'qr' ? 'Ordered from the table QR' : 'TAKEAWAY') + (o.note ? ' · ' + o.note : '') : '', status: 'new', times: { new: nowIso() } });
  }
  for (const l of lines) { l.sent_qty = Number(l.qty); S.save('order_items', l); }
  M.log('Sent to kitchen/bar', o.number + ' · ' + lines.length + ' item(s)');
  return [...new Set(lines.map(stationOf))];
}
acts.od_send = () => {
  const o = order(); if (!o) return;
  const st = sendLines(o, A.user.name); if (!st.length) return;
  toast('Sent to the ' + st.join(' and ')); refresh();
};

acts.od_bill = () => {
  const o = order(); if (!o) return;
  const txt = M.receiptText(o, M.orderLines(o.id), [], { bill: true }), rd = M.receiptData(o, M.orderLines(o.id), [], { bill: true });
  openModal(`${mhead('Bill · ' + esc(o.table_label || o.number))}${receiptHtml(rd)}
    <div class="rc-acts"><button class="btn go" data-act="od_billshare">WhatsApp bill</button><button class="btn" data-act="od_billprint">Print bill</button><button class="btn" data-act="od_billa4">A4 bill</button><button class="btn" data-act="od_quote">Quotation</button></div>`);
  acts.od_billprint = () => printReceipt(rd);
  acts.od_billa4 = () => receiptA4(o, { bill: true });
  acts.od_quote = () => receiptA4(o, { quote: true });
  acts.od_billshare = () => sendMenu({ title: 'Bill ' + o.number, phone: phoneFor(o), print: () => printReceipt(rd),
    message: `*${M.bizName()}* — your bill (not paid yet)\n\`\`\`\n${txt}\n\`\`\``, makePdf: () => receiptA4(o, { bill: true }), makePdfSlip: () => receiptSlipPdf(rd, 'Bill ' + o.number + '.pdf') });
};

acts.od_pay = el => { const o = order(); if (o) { A.sheet = false; openPay(o.id, false, el && el.dataset ? el.dataset.m : ''); } };

acts.od_more = () => {
  const o = order(); if (!o) return;
  const servers = M.activeStaff().filter(s => ['server', 'cashier', 'manager', 'owner'].includes(s.role));
  const tables = S.all('floor_tables').sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  openModal(`${mhead('Bill ' + esc(o.number))}
    <div class="grid2"><label class="f">Name on the bill<input id="om-label" value="${esc(o.table_label || '')}"></label>
    <label class="f">Server<select id="om-server"><option value="">—</option>${servers.map(s => `<option value="${s.id}" ${o.server_id === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
    <label class="f">Guests<input id="om-guests" type="number" inputmode="numeric" min="0" value="${esc(o.guests ?? '')}"></label>
    <label class="f">Customer (for points and history)<input id="om-cust" list="om-custs" value="${esc(o.customer_id && S.get('customers', o.customer_id) ? custLabel(S.get('customers', o.customer_id)) : '')}" placeholder="Type name or phone">${custDatalist('om-custs')}</label>
    <label class="f">Move to table<select id="om-table"><option value="">Keep where it is</option>${tables.map(t => `<option value="${t.id}">${esc(t.name)} (${esc(t.area)})</option>`).join('')}</select></label></div>
    <button class="btn pri block" data-act="om_save">Save</button><div class="sep"></div>
    ${o.status === 'open' ? `<div class="row" style="margin-bottom:10px"><button class="btn" data-act="om_split">Split the bill</button><button class="btn" data-act="om_join">Join with another bill</button></div>` : ''}
    <div class="row"><button class="btn" data-act="om_disc">Discount${o.discount_pct ? ' (' + o.discount_pct + '%)' : ''}</button><button class="btn danger" data-act="om_void">Cancel this bill</button></div>
    ${A.user.role !== 'server' && M.orderLines(o.id).some(l => !l.void) ? '<button class="btn block" style="margin-top:10px" data-act="om_inv">Customer pays later → make invoice</button>' : ''}`);
};
acts.om_inv = () => billToInvoice(order());
acts.om_save = () => {
  const o = order(); const sid = $('#om-server').value, tid = $('#om-table').value;
  const sv = sid ? S.get('staff', sid) : null;
  o.server_id = sv ? sv.id : null; o.server_name = sv ? sv.name : '';
  o.guests = $('#om-guests').value ? Number($('#om-guests').value) : null;
  o.table_label = $('#om-label').value.trim() || o.table_label;
  { const c = fromLabel($('#om-cust').value); o.customer_id = c ? c.id : null; }
  if (tid) {
    const busy = S.all('orders', x => x.status === 'open' && x.table_id === tid && x.id !== o.id)[0];
    if (busy) { toast('That table already has a bill. Use “Join with another bill” to put them together.'); return; }
    const t = S.get('floor_tables', tid); o.table_id = t.id; o.table_label = t.name; o.place = t.area; M.log('Moved a bill', o.number + ' to ' + t.name);
  }
  S.save('orders', o); closeModal(); refresh();
};
acts.om_disc = async () => {
  const o = order();
  openModal(`${mhead('Discount')}<div class="chips" style="flex-wrap:wrap">${[0, 5, 10, 15, 20, 25, 50, 100].map(p => `<button class="chip${Number(o.discount_pct) === p ? ' on' : ''}" data-act="om_discset" data-v="${p}">${p ? p + '%' : 'None'}</button>`).join('')}</div>`);
};
acts.om_discset = async el => {
  const o = order(), p = Number(el.dataset.v);
  if (p > Number(o.discount_pct || 0) && p > (Number(M.settings().staffDiscMax) || 0)) { const ok = await approve(`Give ${p}% discount on ${o.number}`); if (!ok) return; M.log('Gave a discount', `${p}% on ${o.number} · approved by ${ok.by}`); }
  else closeModal();
  o.discount_pct = p; M.refreshTotals(o); refresh();
};
acts.om_void = async () => {
  const o = order();
  const lines = M.orderLines(o.id).filter(l => !l.void);
  if (lines.length) {
    const ok = await approve(`Cancel the whole bill ${o.number} (${usd(o.total_usd)})`, true); if (!ok) return;
    o.void_reason = ok.reason; o.void_by = ok.by; M.log('Cancelled a bill', `${o.number} · ${usd(o.total_usd)} · ${ok.reason} · by ${ok.by}`);
  } else closeModal();
  o.status = 'void'; o.closed_at = nowIso(); S.save('orders', o);
  A.view = M.home(); A.orderId = null; draft = null; render(); toast('Bill cancelled');
};
export { showReceipt };
