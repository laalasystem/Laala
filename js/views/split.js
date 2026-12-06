// Restaurant tools on a bill: join two tables' bills, split a bill into two, share it equally,
// and choices and extras on a menu item ("Chicken or fish", "Extra pepper +L$50").
import * as S from '../store.js';
import * as M from '../model.js';
import { $, esc, usd, lrd, money, nowIso, toast } from '../util.js';
import { A, acts, inputs, render, openModal, closeModal, mhead, ask } from '../ui.js';

const order = () => A.orderId ? S.get('orders', A.orderId) : null;
const live = o => M.orderLines(o.id).filter(l => !l.void);
const hasPay = o => M.paymentsFor(o.id).length > 0;

// ---------- join: put this bill into another table's bill ----------
acts.om_join = () => {
  const o = order(), others = S.all('orders', x => x.status === 'open' && x.id !== o.id && x.place !== 'Layaway').sort((a, b) => String(a.table_label).localeCompare(String(b.table_label), undefined, { numeric: true }));
  openModal(`${mhead('Join with another bill')}<p class="mut" style="margin-top:0">Everything on <b>${esc(o.table_label || o.number)}</b> moves to the bill you choose. One bill, paid once.</p>
    <div class="list">${others.map(x => `<button class="li" data-act="om_joingo" data-id="${x.id}"><div class="grow"><b>${esc(x.table_label || x.number)}</b><br><span class="mut small">${esc(x.number)} · ${esc(x.server_name || '—')}</span></div><b class="num">${usd(x.total_usd)}</b></button>`).join('') || '<p class="empty">No other open bill.</p>'}</div>`);
};
acts.om_joingo = async el => {
  const o = order(), t = S.get('orders', el.dataset.id);
  if (!(await ask('Join the bills?', `${esc(o.table_label || o.number)} goes into ${esc(t.table_label || t.number)}.`, 'Join'))) return;
  for (const l of M.orderLines(o.id)) { l.order_id = t.id; S.save('order_items', l); }
  for (const p of M.paymentsFor(o.id)) { p.order_id = t.id; S.save('payments', p); }
  for (const k of S.all('kitchen_tickets', k => k.order_id === o.id)) { k.order_id = t.id; S.save('kitchen_tickets', k); }
  if (!t.customer_id && o.customer_id) t.customer_id = o.customer_id;
  t.guests = (Number(t.guests) || 0) + (Number(o.guests) || 0) || null;
  o.status = 'merged'; o.merged_into = t.id; o.closed_at = nowIso(); o.total_usd = 0; o.total_lrd = 0; S.save('orders', o);
  M.refreshTotals(t);
  M.log('Joined two bills', `${o.number} (${o.table_label || ''}) into ${t.number} (${t.table_label || ''})`);
  closeModal(); toast('Bills joined'); A.orderId = t.id; render();
};

// ---------- split: move some items to a new bill ----------
let pick = {};
acts.om_split = () => {
  const o = order();
  if (hasPay(o)) return toast('Part of this bill is already paid. Finish paying it, or split before paying.');
  if (live(o).reduce((a, l) => a + Number(l.qty), 0) < 2) return toast('Only one item on this bill');
  pick = {}; drawSplit();
};
function drawSplit() {
  const o = order(), L = live(o), t = M.totals(o, L);
  const moved = L.reduce((a, l) => a + (pick[l.id] || 0) * Number(l.price) / (l.currency === 'LRD' ? Number(o.rate) || M.rate() : 1), 0);
  openModal(`${mhead('Split the bill')}<p class="mut" style="margin-top:0">Tap the items that go on a separate bill (for the person paying apart).</p>
    <div class="list">${L.map(l => `<div class="li"><div class="grow"><b>${esc(l.name)}</b><br><span class="mut small">${Number(l.qty)} × ${money(l.price, l.currency)}</span></div>
      <div class="row" style="flex:none;gap:6px"><button class="btn sm" data-act="sp_q" data-id="${l.id}" data-v="-1">−</button><b class="num" style="min-width:44px;text-align:center" id="sp-${l.id}">${pick[l.id] || 0} / ${Number(l.qty)}</b><button class="btn sm" data-act="sp_q" data-id="${l.id}" data-v="1">+</button></div></div>`).join('')}</div>
    <div class="due" style="margin-top:12px"><div><small>New bill (before service and tax)</small><strong class="num" id="sp-new">${usd(moved)}</strong></div><div style="text-align:right"><small>Stays here</small><b>${usd(Math.max(0, t.usd - moved))}</b></div></div>
    <button class="btn go block lg" data-act="sp_go" ${moved > 0 ? '' : 'disabled'}>Make the separate bill</button>
    <div class="sep"></div><h3>Or share it equally</h3><div class="chips">${[2, 3, 4, 5, 6].map(n => `<button class="chip" data-act="sp_eq" data-v="${n}">${n} people</button>`).join('')}</div><div id="sp-eq"></div>`);
}
acts.sp_q = el => {
  const l = S.get('order_items', el.dataset.id), n = Math.max(0, Math.min(Number(l.qty), (pick[l.id] || 0) + Number(el.dataset.v)));
  pick[l.id] = n; drawSplit();
};
acts.sp_eq = el => {
  const o = order(), n = Number(el.dataset.v), t = M.totals(o, live(o));
  $('#sp-eq').innerHTML = `<div class="info" style="margin-top:10px">Each of the ${n} people pays <b>${usd(t.usd / n)}</b> or <b>${lrd(Math.ceil(t.lrd / n))}</b>. Take the payments one after the other on this bill.</div>`;
};
acts.sp_go = () => {
  const o = order(), L = live(o).filter(l => pick[l.id] > 0);
  if (!L.length) return;
  const n = S.all('orders', x => x.table_id && x.table_id === o.table_id && x.status === 'open').length + 1;
  const nw = S.save('orders', { number: M.nextNumber(), status: 'open', table_id: o.table_id || null, table_label: (o.table_label || o.number).replace(/ · bill \d+$/, '') + ' · bill ' + n, place: o.place,
    server_id: o.server_id || null, server_name: o.server_name || '', guests: null, discount_pct: Number(o.discount_pct) || 0, service_pct: Number(o.service_pct) || 0, tax_pct: Number(o.tax_pct) || 0, rate: o.rate || M.rate(), total_usd: 0, total_lrd: 0, opened_at: nowIso(), customer_id: null });
  for (const l of L) {
    const q = pick[l.id], all = q >= Number(l.qty);
    if (all) { l.order_id = nw.id; S.save('order_items', l); continue; }
    const sent = Math.min(q, Number(l.sent_qty) || 0);
    const { id, created_at, updated_at, ...rest } = l;
    S.save('order_items', { ...rest, order_id: nw.id, qty: q, sent_qty: sent });
    l.qty = Number(l.qty) - q; l.sent_qty = Math.max(0, (Number(l.sent_qty) || 0) - sent); S.save('order_items', l);
  }
  M.refreshTotals(o); M.refreshTotals(nw);
  M.log('Split a bill', `${o.number} → new bill ${nw.number} (${usd(nw.total_usd)})`);
  closeModal(); toast('Separate bill ' + nw.number + ' made'); A.orderId = nw.id; render();
};

// ---------- choices and extras on a menu item ----------
// Stored on menu_items.options as [{ name, many, list: [{ n, p }] }]; p is added to the price.
export function parseOpts(text) {
  return String(text || '').split('\n').map(l => l.trim()).filter(Boolean).map(line => {
    const i = line.indexOf(':'), head = i > 0 ? line.slice(0, i).trim() : 'Choose', body = i > 0 ? line.slice(i + 1) : line;
    const many = /\((any|many|extras?)\)/i.test(head) || /^extras?\b/i.test(head);
    const list = body.split(',').map(x => x.trim()).filter(Boolean).map(x => { const m = x.match(/^(.*?)\s*\+\s*([\d.]+)$/); return m ? { n: m[1].trim(), p: Number(m[2]) } : { n: x, p: 0 }; });
    return { name: head.replace(/\s*\((any|many)\)\s*/i, '').trim() || 'Choose', many, list };
  }).filter(g => g.list.length);
}
export const optsText = m => ((m && m.options) || []).filter(g => g && g.list).map(g => `${g.name}${g.many && !/^extras?$/i.test(g.name) ? ' (any)' : ''}: ${g.list.map(x => x.n + (x.p ? ' +' + x.p : '')).join(', ')}`).join('\n');
export const hasOpts = m => ((m && m.options) || []).some(g => g && (g.list || []).length);

let opt = null;
export function pickOptions(m, done) {
  opt = { m, done, sel: m.options.map(g => g.many ? [] : [0]) };
  drawOpts();
}
function drawOpts() {
  const { m } = opt;
  openModal(`${mhead(esc(m.name))}${m.options.map((g, gi) => `<div class="optg"><h3>${esc(g.name)} <span class="mut small">${g.many ? 'choose any' : 'choose one'}</span></h3><div class="chips" style="flex-wrap:wrap">${g.list.map((x, xi) => `<button class="chip${opt.sel[gi].includes(xi) ? ' on' : ''}" data-act="op_pick" data-g="${gi}" data-x="${xi}">${esc(x.n)}${x.p ? ' +' + money(x.p, m.currency) : ''}</button>`).join('')}</div></div>`).join('')}
    <button class="btn go block lg" data-act="op_go">Add · ${money(Number(M.priceNow(m)) + extra(), m.currency)}</button>`);
}
const extra = () => opt.m.options.reduce((a, g, gi) => a + opt.sel[gi].reduce((b, xi) => b + (Number(g.list[xi].p) || 0), 0), 0);
acts.op_pick = el => {
  const gi = Number(el.dataset.g), xi = Number(el.dataset.x), g = opt.m.options[gi];
  if (g.many) opt.sel[gi] = opt.sel[gi].includes(xi) ? opt.sel[gi].filter(v => v !== xi) : [...opt.sel[gi], xi];
  else opt.sel[gi] = [xi];
  // update in place: no flash on every tap
  document.querySelectorAll(`[data-act=op_pick][data-g="${gi}"]`).forEach(b => b.classList.toggle('on', opt.sel[gi].includes(Number(b.dataset.x))));
  const go = $('[data-act=op_go]'); if (go) go.textContent = 'Add · ' + money(Number(M.priceNow(opt.m)) + extra(), opt.m.currency);
};
acts.op_go = () => {
  const names = opt.m.options.flatMap((g, gi) => opt.sel[gi].map(xi => g.list[xi].n));
  const o = opt; opt = null; closeModal();
  o.done({ names, extra: Math.round(o.m.options.reduce((a, g, gi) => a + o.sel[gi].reduce((b, xi) => b + (Number(g.list[xi].p) || 0), 0), 0) * 100) / 100 });
};
