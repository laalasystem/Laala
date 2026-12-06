// Phone shop: every phone has its own IMEI (or serial number). Phones are received by IMEI, sold by
// IMEI, and the warranty is checked by IMEI. Repairs get a ticket that goes Received → Fixing →
// Ready → Collected, with a WhatsApp message when ready.
import * as S from '../store.js';
import * as M from '../model.js';
import * as MOD from '../modules.js';
import { $, esc, usd, money, nowIso, toast } from '../util.js';
import { A, acts, inputs, render, openModal, closeModal, mhead } from '../ui.js';
import { waNumber } from '../send.js';
import { payBox, readPay, setRedraw } from './extras.js';

const fmtD = d => d ? new Date(String(d).length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const isoIn = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const r2 = v => Math.round(v * 100) / 100;

// ---------------- IMEIs ----------------
export const cleanImei = v => String(v || '').replace(/[\s-]/g, '').toUpperCase();
export const imeiList = v => [...new Set(String(v || '').split(/[\n,;]+/).map(cleanImei).filter(Boolean))];
export const serialOf = imei => S.all('serials', x => x.imei === cleanImei(imei)).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))[0] || null;
export const inStock = m => S.all('serials', x => x.item_id === m.id && x.status === 'in_stock').sort((a, b) => a.imei.localeCompare(b.imei));
// IMEIs already on an open bill (so two sellers cannot sell the same phone).
const onOpenBills = () => new Set(S.all('orders', o => o.status === 'open').flatMap(o => M.orderLines(o.id).filter(l => !l.void && l.serial).map(l => l.serial)));
// Check a list of new IMEIs: returns an error message or ''.
export function checkNew(L) {
  for (const i of L) { if (i.length < 6) return `"${i}" is too short for an IMEI or serial number`; const x = serialOf(i); if (x && x.status === 'in_stock') return `${i} is already in stock`; }
  return '';
}
// Add phones to stock by IMEI.
export function addSerials(m, s, L, cost) {
  for (const imei of L) S.save('serials', { imei, item_id: m.id, stock_item_id: s.id, status: 'in_stock', cost: cost ?? null });
}
// Called from stockForOrder: a sale marks the phones sold (with the warranty date); a void or a
// return puts them back in stock.
export function serialMoves(o, sign) {
  if (!MOD.has('serials')) return;
  const c = o.customer_id ? S.get('customers', o.customer_id) : null;
  for (const l of M.orderLines(o.id).filter(l => !l.void && l.serial)) {
    const x = serialOf(l.serial); if (!x) continue;
    const sold = sign < 0 && Number(l.qty) > 0;
    if (sold) {
      const m = S.get('menu_items', l.item_id) || {}, days = m.warranty_days != null && m.warranty_days !== '' ? Number(m.warranty_days) : Number(M.settings().warrantyDays) || 0;
      Object.assign(x, { status: 'sold', order_id: o.id, sold_at: nowIso(), customer: c ? c.name : (o.table_label && !/^Counter/.test(o.table_label) ? o.table_label : null), phone: c ? c.phone || null : null, warranty_until: days ? isoIn(days) : null });
    } else Object.assign(x, { status: 'in_stock', order_id: null, sold_at: null, customer: null, phone: null, warranty_until: null, note: Number(l.qty) < 0 ? 'Returned ' + M.today() : 'Sale voided' });
    S.save('serials', x);
  }
}
// At the till: pick the phone by IMEI (scan or tap).
export function pickSerial(m, done) {
  const busy = onOpenBills(), L = inStock(m).filter(x => !busy.has(x.imei));
  if (!L.length) return toast(`No ${m.name} in stock`);
  acts._psel = el => { closeModal(); done(el.dataset.v); };
  acts._pscan = el => { const v = cleanImei(el.value); const x = L.find(x => x.imei === v); if (!x) { toast('That IMEI is not in stock for ' + m.name); el.value = ''; return; } closeModal(); done(x.imei); };
  openModal(`${mhead('Which ' + esc(m.name) + '?')}
    <label class="f">Scan or type the IMEI<input id="ps-scan" data-enter="_pscan" autocomplete="off" autofocus inputmode="numeric"></label>
    <div class="list">${L.map(x => `<button class="li" data-act="_psel" data-v="${esc(x.imei)}"><div class="grow num">${esc(x.imei)}</div><span class="mut small">tap</span></button>`).join('')}</div>`);
}
// The warranty of one IMEI, in plain words.
export function warrantyOf(imei) {
  const x = serialOf(imei); if (!x) return null;
  const m = S.get('menu_items', x.item_id) || {};
  const valid = x.status === 'sold' && x.warranty_until && x.warranty_until >= M.today();
  return { x, m, valid, text: x.status === 'in_stock' ? 'In stock, not sold yet' : x.status !== 'sold' ? x.status : x.warranty_until ? (valid ? 'Under warranty until ' + fmtD(x.warranty_until) : 'Warranty ended ' + fmtD(x.warranty_until)) : 'Sold with no warranty' };
}

// ---------------- repairs ----------------
const STAGES = [['received', 'Received'], ['fixing', 'Fixing'], ['waiting', 'Waiting for parts'], ['ready', 'Ready'], ['collected', 'Collected']];
const stageName = k => (STAGES.find(s => s[0] === k) || [k, k])[1];
const repUsd = r => r.under_warranty ? 0 : Number(r.price || 0) / (r.currency === 'LRD' ? M.rate() : 1);
const repPaid = r => S.all('payments', p => p.repair_id === r.id && !p.void && M.isMoney(p)).reduce((a, p) => a + M.payUsd(p), 0);
export const repairsReady = () => S.all('repairs', r => r.status === 'ready');
let rtab = 'open', wq = '';
export function vRepairs() {
  const all = S.all('repairs').sort((a, b) => (a.due || '9').localeCompare(b.due || '9'));
  const L = all.filter(r => rtab === 'open' ? r.status !== 'collected' : r.status === rtab), today = M.today();
  const w = wq ? warrantyOf(wq) : null;
  return `<div class="page-h"><div><h1>Repairs</h1><span class="mut small">${all.filter(r => r.status !== 'collected').length} phones in the shop · ${repairsReady().length} ready</span></div><button class="btn pri" data-act="rp_new">+ Repair ticket</button></div>
    <div class="card" style="margin-bottom:14px"><h2>Check an IMEI or warranty</h2>
      <div class="row"><input id="wq" placeholder="Scan or type the IMEI" value="${esc(wq)}" data-enter="wq_go" autocomplete="off"><button class="btn" style="flex:none" data-act="wq_go">Check</button></div>
      ${wq ? (w ? `<div id="wq-res" class="${w.valid ? 'info' : 'warnbox'}" style="margin-top:10px"><b>${esc(w.m.name || 'Phone')}</b> · IMEI ${esc(w.x.imei)}<br>${esc(w.text)}${w.x.sold_at ? ` · sold ${fmtD(w.x.sold_at)}${w.x.customer ? ' to ' + esc(w.x.customer) : ''}` : ''}</div>` : '<div id="wq-res" class="warnbox" style="margin-top:10px">This IMEI was not sold here.</div>') : ''}</div>
    <div class="chips" style="margin-bottom:12px">${[['open', 'In the shop'], ...STAGES].map(([k, l]) => `<button class="chip${rtab === k ? ' on' : ''}" data-act="rp_tab" data-v="${k}">${l} (${k === 'open' ? all.filter(r => r.status !== 'collected').length : all.filter(r => r.status === k).length})</button>`).join('')}</div>
    <div class="list">${L.map(r => { const late = r.due && r.due < today && !['ready', 'collected'].includes(r.status);
      return `<button class="li" data-act="rp_open" data-id="${r.id}"><div class="grow"><b>${esc(r.customer)}</b> · ${esc(r.device)} ${late ? '<span class="tag red">late</span>' : ''}${r.under_warranty ? ' <span class="tag green">warranty</span>' : ''}<br><span class="mut small">${esc(r.number)} · ${esc(r.problem || '')} · ${stageName(r.status)}${r.technician ? ' · ' + esc(r.technician) : ''}</span></div><b class="num">${r.under_warranty ? 'Free' : money(r.price || 0, r.currency)}</b></button>`; }).join('') || '<p class="empty">No repairs here.</p>'}</div>`;
}
acts.wq_go = () => { wq = cleanImei(($('#wq') || {}).value); render(); };
acts.rp_tab = el => { rtab = el.dataset.v; render(); };
const techs = () => M.activeStaff().filter(s => !['kitchen', 'bar', 'event'].includes(s.role));
acts.rp_new = () => {
  setRedraw(acts.rp_new);
  const v = id => esc((($(id) || {}).value) || '');
  openModal(`${mhead('New repair ticket')}
    <div class="grid2"><label class="f">Customer name<input id="rp-name" value="${v('#rp-name')}" autofocus></label><label class="f">Phone<input id="rp-phone" type="tel" value="${v('#rp-phone')}"></label>
    <label class="f">Phone model<input id="rp-dev" value="${v('#rp-dev')}" placeholder="Tecno Spark 10, iPhone 11…"></label><label class="f">IMEI (optional)<input id="rp-imei" value="${v('#rp-imei')}" data-in="rp_imei" autocomplete="off"></label>
    <label class="f">What is wrong<input id="rp-prob" value="${v('#rp-prob')}" placeholder="Broken screen, not charging…"></label><label class="f">Left with the phone<input id="rp-left" value="${v('#rp-left')}" placeholder="Charger, case, SIM, memory card"></label>
    <label class="f">Technician<select id="rp-tech"><option value="">—</option>${techs().map(s => `<option>${esc(s.name)}</option>`).join('')}</select></label><label class="f">Ready by<input id="rp-due" type="date" value="${v('#rp-due') || isoIn(2)}"></label>
    <label class="f">Price<input id="rp-price" type="number" inputmode="decimal" min="0" value="${v('#rp-price')}"></label><label class="f">Currency<select id="rp-cur"><option value="USD">US$</option><option value="LRD">L$</option></select></label></div>
    <div id="rp-war"></div>
    <p class="mut small">Never write the customer's phone password here.</p>
    ${payBox(0, 'Deposit now (optional)')}
    <button class="btn go block lg" data-act="rp_save">Save ticket</button>`, { wide: true });
  inputs.rp_imei($('#rp-imei'));
};
// Typing an IMEI shows the warranty when the phone was sold here.
inputs.rp_imei = el => {
  const box = $('#rp-war'); if (!box || !el) return;
  const w = el.value.trim().length >= 6 ? warrantyOf(el.value) : null;
  box.innerHTML = w && w.x.status === 'sold' ? `<div class="${w.valid ? 'info' : 'warnbox'}">${esc(w.m.name || '')} sold here ${fmtD(w.x.sold_at)}. ${esc(w.text)}.</div>${w.valid ? '<label class="tgl"><input type="checkbox" id="rp-warr" checked><span><b>Fix under warranty (free)</b></span></label>' : ''}` : '';
  if (w && w.m.name && !$('#rp-dev').value) $('#rp-dev').value = w.m.name;
};
acts.rp_save = () => {
  const g = id => $(id).value.trim(), name = g('#rp-name'), price = parseFloat(g('#rp-price')) || 0, warr = !!($('#rp-warr') || {}).checked;
  if (!name || !g('#rp-phone')) return toast('Write the customer name and phone');
  if (!g('#rp-dev') || !g('#rp-prob')) return toast('Write the phone model and what is wrong');
  let p = null; if (($('#xp-amt') || {}).value) { p = readPay(null); if (!p) return; }
  const r = S.save('repairs', { number: M.nextNumber('RP'), customer: name, phone: g('#rp-phone'), device: g('#rp-dev'), imei: cleanImei(g('#rp-imei')) || null, problem: g('#rp-prob'), left_items: g('#rp-left') || null,
    technician: g('#rp-tech') || null, due: g('#rp-due') || null, price: warr ? 0 : price, currency: $('#rp-cur').value, under_warranty: warr, status: 'received', stages: { received: nowIso() } });
  if (p) S.save('payments', { ...p, repair_id: r.id, receipt_no: r.number, ref: p.ref || 'Repair deposit' });
  M.log('New repair ticket', `${r.number} · ${name} · ${r.device}${warr ? ' · warranty' : ''}`);
  closeModal(); rtab = 'open'; render(); acts.rp_open({ dataset: { id: r.id } });
};
acts.rp_open = el => {
  const r = S.get('repairs', el.dataset.id); if (!r) return;
  const paid = repPaid(r), left = Math.max(0, r2(repUsd(r) - paid));
  setRedraw(() => acts.rp_open(el));
  const ready = `Hello ${r.customer}, your ${r.device} is ready at ${M.bizName()}. ${left > 0.005 ? 'To pay: ' + usd(left) + '. ' : ''}Ticket ${r.number}. Thank you!`;
  const ticket = `${M.bizName()}: we have your ${r.device} for repair (${r.problem}). Ticket ${r.number}.${r.due ? ' Ready by ' + fmtD(r.due) + '.' : ''}${r.left_items ? ' Left with it: ' + r.left_items + '.' : ''} Bring this message to collect it.`;
  openModal(`${mhead(esc(r.customer) + ' · ' + esc(r.device))}
    <div class="due"><div><small>${r.under_warranty ? 'Under warranty' : left > 0.005 ? 'Still to pay' : 'Fully paid'}</small><strong class="num">${r.under_warranty ? 'Free' : usd(left)}</strong></div><div style="text-align:right"><small>${esc(r.number)} · price ${r.under_warranty ? 'free' : money(r.price || 0, r.currency)}</small><br><b>Ready by ${fmtD(r.due)}</b></div></div>
    <div class="steps chips" style="margin-bottom:12px">${STAGES.map(([k, l]) => `<button class="chip${r.status === k ? ' on' : ''}" data-act="rp_stage" data-id="${r.id}" data-v="${k}">${l}</button>`).join('')}</div>
    <p class="small"><b>Problem:</b> ${esc(r.problem)}${r.imei ? ' · <b>IMEI</b> ' + esc(r.imei) : ''}${r.left_items ? '<br><b>Left with it:</b> ' + esc(r.left_items) : ''}${r.technician ? '<br><b>Technician:</b> ' + esc(r.technician) : ''}</p>
    ${!r.under_warranty && r.status !== 'collected' ? `<div class="row" style="margin-bottom:10px"><label class="f" style="margin:0">Price (${r.currency === 'LRD' ? 'L$' : 'US$'})<input id="rp-p2" type="number" inputmode="decimal" min="0" value="${r.price || 0}"></label><button class="btn" style="flex:none;align-self:flex-end" data-act="rp_price" data-id="${r.id}">Change price</button></div>` : ''}
    ${left > 0.005 ? payBox(left, 'Payment') + `<button class="btn go block" data-act="rp_pay" data-id="${r.id}">Take payment</button>` : ''}
    <div class="row" style="margin-top:10px;flex-wrap:wrap"><a class="btn" target="_blank" rel="noopener" href="https://wa.me/${waNumber(r.phone)}?text=${encodeURIComponent(ticket)}">Send ticket by WhatsApp</a>
    ${r.status === 'ready' ? `<a class="btn go" target="_blank" rel="noopener" href="https://wa.me/${waNumber(r.phone)}?text=${encodeURIComponent(ready)}">Send “ready” message</a>` : ''}</div>`, { wide: true });
};
acts.rp_stage = el => {
  const r = S.get('repairs', el.dataset.id), k = el.dataset.v;
  if (k === 'collected' && repUsd(r) - repPaid(r) > 0.01) return toast('Take the payment first');
  r.status = k; r.stages = { ...(r.stages || {}), [k]: nowIso() }; S.save('repairs', r);
  M.log('Repair ' + stageName(k).toLowerCase(), `${r.number} · ${r.customer} · ${r.device}`);
  render(); acts.rp_open(el);
  if (k === 'ready') toast('Ready! Send the customer the WhatsApp message.');
};
acts.rp_price = el => {
  const r = S.get('repairs', el.dataset.id), v = parseFloat($('#rp-p2').value);
  if (!(v >= 0)) return toast('Enter the price');
  M.log('Repair price changed', `${r.number} · ${money(r.price || 0, r.currency)} → ${money(v, r.currency)}`);
  r.price = v; S.save('repairs', r); render(); acts.rp_open(el);
};
acts.rp_pay = el => {
  const r = S.get('repairs', el.dataset.id), p = readPay(repUsd(r) - repPaid(r)); if (!p) return;
  S.save('payments', { ...p, repair_id: r.id, receipt_no: r.number, ref: p.ref || 'Repair' });
  M.log('Repair payment', `${r.number} · ${money(p.amount, p.currency)}`);
  render(); acts.rp_open(el); toast('Payment saved');
};
