// Hardware and building materials: selling by length, weight or measure (2.5 metres of wire,
// 3 kg of nails), big packs with their own name (bundle of zinc, bag of cement, box of nails),
// and deliveries to the building site with a delivery note.
// Quotes use the existing Quotes and invoices part.
import * as S from '../store.js';
import * as M from '../model.js';
import * as MOD from '../modules.js';
import { $, esc, money, nowIso, toast } from '../util.js';
import { A, acts, render, openModal, closeModal, mhead } from '../ui.js';
import { waNumber } from '../send.js';

const fmtQ = n => (Math.round(n * 1000) / 1000).toLocaleString('en-US');
const fmtD = d => d ? new Date(String(d).length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '—';
const isoIn = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

// ---------------- selling by measure ----------------
const MEASURED = ['kg', 'metre', 'meter', 'm', 'foot', 'feet', 'ft', 'yard', 'yd', 'litre', 'liter', 'gallon', 'lb', 'pound'];
export const unitOf = m => { const s = m && m.stock_item_id ? S.get('stock_items', m.stock_item_id) : null; return s ? String(s.unit || '').trim() : ''; };
export const isMeasured = m => MOD.has('measure') && MEASURED.includes(unitOf(m).toLowerCase());
export function askQty(m, done) {
  const u = unitOf(m);
  acts._mqv = el => { $('#mq-q').value = el.dataset.v; };
  acts._mq = () => { const q = parseFloat($('#mq-q').value); if (!(q > 0)) return toast('Enter how much'); closeModal(); done(Math.round(q * 1000) / 1000); };
  openModal(`${mhead(esc(m.name))}
    <p class="mut" style="margin-top:0">${money(m.price, m.currency)} a ${esc(u)}</p>
    <label class="f">How many ${esc(u)}<input id="mq-q" type="number" inputmode="decimal" min="0" step="0.01" autofocus data-enter="_mq"></label>
    <div class="chips" style="margin-bottom:10px">${[0.5, 1, 2, 5, 10].map(n => `<button class="chip" data-act="_mqv" data-v="${n}">${n}</button>`).join('')}</div>
    <button class="btn pri block lg" data-act="_mq">Add</button>`);
}
export const packName = m => (m && m.pack_name) || 'carton';

// ---------------- deliveries ----------------
const STAGES = [['waiting', 'Waiting'], ['on_the_way', 'On the way'], ['delivered', 'Delivered']];
export const deliveriesWaiting = () => S.all('deliveries', d => d.status !== 'delivered');
acts.od_deliver = () => {
  const o = S.get('orders', A.orderId); if (!o) return;
  const ex = S.all('deliveries', d => d.order_id === o.id)[0], c = o.customer_id ? S.get('customers', o.customer_id) : null;
  if (ex) return acts.dl_open({ dataset: { id: ex.id } });
  const drivers = M.activeStaff().filter(s => !['kitchen', 'bar', 'event'].includes(s.role));
  openModal(`${mhead('Deliver this order')}
    <div class="grid2"><label class="f">Customer name<input id="dl-name" value="${esc(c ? c.name : (o.table_label && !/^Counter/.test(o.table_label) ? o.table_label : ''))}" autofocus></label><label class="f">Phone<input id="dl-phone" type="tel" value="${esc(c ? c.phone || '' : '')}"></label>
    <label class="f">Where to deliver<input id="dl-addr" placeholder="e.g. Paynesville, Red Light, behind the market"></label><label class="f">Day<input id="dl-day" type="date" value="${isoIn(0)}"></label>
    <label class="f">Driver<input id="dl-driver" list="dl-drivers" placeholder="Name"><datalist id="dl-drivers">${drivers.map(s => `<option value="${esc(s.name)}">`).join('')}</datalist></label><label class="f">Truck or pickup (optional)<input id="dl-veh" placeholder="Plate number"></label>
    <label class="f">Delivery fee (empty = free)<input id="dl-fee" type="number" inputmode="decimal" min="0"></label><label class="f">Currency<select id="dl-cur"><option value="LRD">L$</option><option value="USD">US$</option></select></label></div>
    <button class="btn pri block lg" data-act="dl_save" data-id="${o.id}">Save delivery</button>`);
};
acts.dl_save = el => {
  const o = S.get('orders', el.dataset.id), g = id => $(id).value.trim();
  if (!g('#dl-name') || !g('#dl-phone')) return toast('Write the customer name and phone');
  if (!g('#dl-addr')) return toast('Write where to deliver');
  const fee = parseFloat(g('#dl-fee')) || 0, cur = $('#dl-cur').value;
  if (fee > 0) { S.save('order_items', { order_id: o.id, item_id: null, name: 'Delivery · ' + g('#dl-addr'), qty: 1, price: fee, currency: cur, area: 'Products', station: 'none', options: [], note: '', sent_qty: 0, void: false }); M.refreshTotals(o); }
  const d = S.save('deliveries', { order_id: o.id, number: o.number, customer: g('#dl-name'), phone: g('#dl-phone'), address: g('#dl-addr'), due: g('#dl-day') || null, driver: g('#dl-driver') || null, vehicle: g('#dl-veh') || null, fee, currency: cur, status: 'waiting', stages: { waiting: nowIso() } });
  if (!o.table_label || /^Counter/.test(o.table_label)) { o.table_label = 'Delivery · ' + d.customer; S.save('orders', o); }
  M.log('Delivery booked', `${o.number} · ${d.customer} · ${d.address}`);
  closeModal(); render(); toast('Delivery saved. Take the payment as usual.');
};
const itemsOf = d => M.orderLines(d.order_id).filter(l => !l.void && l.item_id);
let dtab = 'open';
export function vDeliveries() {
  const all = S.all('deliveries').sort((a, b) => (a.due || '').localeCompare(b.due || ''));
  const L = all.filter(d => dtab === 'open' ? d.status !== 'delivered' : d.status === dtab);
  return `<div class="page-h"><div><h1>Deliveries</h1><span class="mut small">${deliveriesWaiting().length} to deliver · start one from a bill with “Deliver”</span></div></div>
    <div class="chips" style="margin-bottom:12px">${[['open', 'To deliver'], ...STAGES].map(([k, l]) => `<button class="chip${dtab === k ? ' on' : ''}" data-act="dl_tab" data-v="${k}">${l} (${k === 'open' ? all.filter(d => d.status !== 'delivered').length : all.filter(d => d.status === k).length})</button>`).join('')}</div>
    <div class="list">${L.map(d => { const o = S.get('orders', d.order_id) || {}; return `<button class="li" data-act="dl_open" data-id="${d.id}"><div class="grow"><b>${esc(d.customer)}</b> · ${esc(d.address)} ${o.status === 'paid' ? '<span class="tag green">paid</span>' : '<span class="tag gold">not paid</span>'}<br><span class="mut small">${esc(d.number)} · ${fmtD(d.due)} · ${(STAGES.find(s => s[0] === d.status) || [])[1]}${d.driver ? ' · ' + esc(d.driver) : ''} · ${esc(itemsOf(d).map(l => fmtQ(l.qty) + ' ' + l.name).join(', '))}</span></div></button>`; }).join('') || '<p class="empty">Nothing here.</p>'}</div>`;
}
acts.dl_tab = el => { dtab = el.dataset.v; render(); };
acts.dl_open = el => {
  const d = S.get('deliveries', el.dataset.id); if (!d) return;
  const o = S.get('orders', d.order_id) || {}, items = itemsOf(d);
  const way = `Hello ${d.customer}, your order ${d.number} from ${M.bizName()} is on the way to ${d.address}.${d.driver ? ' Driver: ' + d.driver + '.' : ''}${d.vehicle ? ' Truck ' + d.vehicle + '.' : ''}${o.status !== 'paid' ? ' Please have ' + money(o.total_usd, 'USD') + ' ready.' : ''}`;
  openModal(`${mhead('Delivery · ' + esc(d.customer))}
    <p style="margin-top:0"><b>${esc(d.address)}</b> · ${esc(d.phone)}<br><span class="mut small">${esc(d.number)} · ${fmtD(d.due)} · ${o.status === 'paid' ? 'paid' : 'not paid yet'}${d.driver ? ' · driver ' + esc(d.driver) : ''}</span></p>
    <table class="small" style="margin-bottom:12px"><tbody>${items.map(l => `<tr><td>${esc(l.name)}</td><td class="n">${fmtQ(l.qty)}</td></tr>`).join('')}</tbody></table>
    <div class="steps chips" style="margin-bottom:12px">${STAGES.map(([k, l]) => `<button class="chip${d.status === k ? ' on' : ''}" data-act="dl_stage" data-id="${d.id}" data-v="${k}">${l}</button>`).join('')}</div>
    ${d.status === 'delivered' ? `<div class="info">Delivered ${fmtD(d.stages && d.stages.delivered)}${d.received_by ? ', received by ' + esc(d.received_by) : ''}.</div>` : `<label class="f">Received by (name on site)<input id="dl-rcv" placeholder="Who signed for it"></label>`}
    <div class="row" style="flex-wrap:wrap;margin-top:10px"><button class="btn" data-act="dl_note" data-id="${d.id}">Print delivery note</button><a class="btn" target="_blank" rel="noopener" href="https://wa.me/${waNumber(d.phone)}?text=${encodeURIComponent(way)}">WhatsApp “on the way”</a></div>`);
};
acts.dl_stage = el => {
  const d = S.get('deliveries', el.dataset.id), k = el.dataset.v;
  if (k === 'delivered') { const r = (($('#dl-rcv') || {}).value || '').trim(); if (!r) return toast('Write who received it'); d.received_by = r; }
  d.status = k; d.stages = { ...(d.stages || {}), [k]: nowIso() }; S.save('deliveries', d);
  M.log('Delivery ' + k.replace(/_/g, ' '), `${d.number} · ${d.customer}`);
  render(); acts.dl_open(el);
};
acts.dl_note = el => {
  const d = S.get('deliveries', el.dataset.id), st = M.settings(), items = itemsOf(d);
  const w = window.open('', '_blank'); if (!w) return toast('Allow pop-ups to print the delivery note');
  w.document.write(`<!doctype html><title>Delivery note ${esc(d.number)}</title><style>body{font:14px "Plus Jakarta Sans",Arial,sans-serif;margin:14mm;color:#14201B}table{width:100%;border-collapse:collapse;margin:14px 0}td,th{border-bottom:1px solid #ccc;padding:8px;text-align:left}.sig{display:flex;gap:40px;margin-top:50px}.sig div{flex:1;border-top:1px solid #000;padding-top:6px}</style>
    <h1 style="margin:0">${esc(M.bizName())}</h1><div>${esc(st.address || '')} ${st.phone ? '· Tel ' + esc(st.phone) : ''}</div>
    <h2>Delivery note ${esc(d.number)}</h2><div>To: <b>${esc(d.customer)}</b> · ${esc(d.phone)}<br>Deliver to: <b>${esc(d.address)}</b><br>Date: ${fmtD(d.due)}${d.driver ? ' · Driver: ' + esc(d.driver) : ''}${d.vehicle ? ' · Truck: ' + esc(d.vehicle) : ''}</div>
    <table><thead><tr><th>Item</th><th>Quantity</th></tr></thead><tbody>${items.map(l => `<tr><td>${esc(l.name)}</td><td>${fmtQ(l.qty)}</td></tr>`).join('')}</tbody></table>
    <p>Check the goods before signing.</p><div class="sig"><div>Driver</div><div>Received by (name and signature)</div></div><script>setTimeout(()=>print(),300)<\/script>`);
  w.document.close();
};
