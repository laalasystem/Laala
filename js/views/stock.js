// Stock: what is in the store, deliveries, waste, stock counts, and low-stock warnings.
// Menu items can be linked to a stock item, so every paid sale takes it out of stock automatically.
import * as S from '../store.js';
import * as M from '../model.js';
import { $, esc, money, nowIso, toast, dtm } from '../util.js';
import { A, acts, inputs, render, openModal, closeModal, mhead, approve } from '../ui.js';
import * as P from './purchases.js';
import * as MOD from '../modules.js';
import { vRetailStock } from './products.js';

import { serialMoves } from './phoneshop.js';
const SIGN = { purchase: 1, return: 1, sale: -1, waste: -1, adjust: 1, count: 1, make: -1, made: 1 };
const KIND = { purchase: 'Delivery', return: 'Returned (sale voided)', sale: 'Sold', waste: 'Used / spoiled', adjust: 'Correction', count: 'Stock count', make: 'Used in production', made: 'Made' };

export function onHand(itemId) {
  return S.all('stock_moves', m => m.stock_item_id === itemId).reduce((a, m) => a + SIGN[m.kind] * Number(m.qty), 0);
}
const fmtQ = n => (Math.round(n * 100) / 100).toLocaleString('en-US');

// Cost of one portion, in the item's currency.
export function recipeCost(recipe, cur) {
  const r = M.rate(); let usdCost = 0, known = true;
  for (const x of recipe || []) { const s = S.get('stock_items', x.stock_item_id); if (!s || s.cost == null) { known = false; continue; } usdCost += x.qty * Number(s.cost) / (s.cost_currency === 'LRD' ? r : 1); }
  return { cost: cur === 'LRD' ? usdCost * r : usdCost, known };
}
// What one sale of a menu item takes out of stock: its recipe, or the one linked stock item.
export function usesOf(mi) {
  if (mi.recipe && mi.recipe.length) return mi.recipe.map(r => ({ id: r.stock_item_id, qty: Number(r.qty) }));
  return mi.stock_item_id ? [{ id: mi.stock_item_id, qty: Number(mi.stock_per_sale) || 1 }] : [];
}
// Cost of one sale in US$ (recipe or linked stock item), or null when not known.
export function unitCostUsd(mi) {
  const r = M.rate(); let c = 0, any = false;
  for (const u of usesOf(mi)) { const s = S.get('stock_items', u.id); if (!s || s.cost == null) continue; any = true; c += u.qty * Number(s.cost) / (s.cost_currency === 'LRD' ? r : 1); }
  return any ? c : null;
}
// Called when a bill is paid (sign -1) or a paid sale is voided (sign +1).
// Pharmacy: medicine leaves from the batch that expires first (expired batches last).
// Boutique: each size and colour has its own stock.
export function stockForOrder(order, sign) {
  serialMoves(order, sign);
  if (sign > 0) {
    const taken = S.all('stock_moves', m => m.kind === 'sale' && (m.order_id ? m.order_id === order.id : m.ref === order.number));
    const tagged = taken.filter(m => m.order_id === order.id);
    if (tagged.length) {
      for (const m of tagged) S.save('stock_moves', { stock_item_id: m.stock_item_id, kind: 'return', qty: m.qty, batch: m.batch || null, expiry: m.expiry || null, variant: m.variant || null, order_id: order.id, ref: order.number, by_name: S.ctx.actor || '', at: nowIso() });
      return;
    }
  }
  const lines = M.orderLines(order.id).filter(l => !l.void && l.item_id);
  const tot = {};
  for (const l of lines) {
    const mi = S.get('menu_items', l.item_id); if (!mi) continue;
    for (const u of usesOf(mi)) { const k = u.id + '|' + (l.variant || ''); tot[k] = (tot[k] || 0) + Number(l.qty) * (Number(l.per) || 1) * u.qty; }
  }
  const base = { ref: order.number, order_id: order.id, by_name: S.ctx.actor || '', at: nowIso() };
  for (const [k, q] of Object.entries(tot)) {
    const [id, variant] = k.split('|'), qty = Math.round(q * 1000) / 1000;
    if (sign > 0) { S.save('stock_moves', { ...base, stock_item_id: id, kind: 'return', qty, variant: variant || null }); continue; }
    // a return sale (negative lines): the goods come back on the shelf
    if (qty < 0) { S.save('stock_moves', { ...base, stock_item_id: id, kind: 'return', qty: -qty, variant: variant || null }); continue; }
    if (variant) { S.save('stock_moves', { ...base, stock_item_id: id, kind: 'sale', qty, variant }); continue; }
    let left = qty;
    if (MOD.has('expiry')) for (const b of fefo(id)) {
      if (left <= 0) break;
      const take = Math.min(left, b.qty);
      S.save('stock_moves', { ...base, stock_item_id: id, kind: 'sale', qty: Math.round(take * 1000) / 1000, batch: b.batch, expiry: b.expiry });
      left -= take;
    }
    if (left > 0.0005) S.save('stock_moves', { ...base, stock_item_id: id, kind: 'sale', qty: Math.round(left * 1000) / 1000 });
  }
}
export const lowStock = () => S.all('stock_items', s => s.active !== false && Number(s.reorder_level) > 0 && onHand(s.id) <= Number(s.reorder_level));

// ---------- batches and expiry (pharmacy) ----------
// Stock left in each batch of one stock item: [{batch, expiry, qty, days}] (days until expiry, negative = expired).
export function batchesOf(stockId) {
  const by = {};
  for (const m of S.all('stock_moves', x => x.stock_item_id === stockId && x.batch)) {
    const b = by[m.batch] = by[m.batch] || { batch: m.batch, expiry: null, qty: 0 };
    if (m.expiry && (!b.expiry || m.kind === 'purchase')) b.expiry = String(m.expiry).slice(0, 10);
    b.qty += SIGN[m.kind] * Number(m.qty);
  }
  const t = new Date(M.today() + 'T00:00:00');
  return Object.values(by).map(b => ({ ...b, qty: Math.round(b.qty * 1000) / 1000, days: b.expiry ? Math.round((new Date(b.expiry + 'T00:00:00') - t) / 86400000) : null }))
    .sort((a, b) => (a.expiry || '9999').localeCompare(b.expiry || '9999'));
}
// Batches to sell from, first-expiry-first-out; expired batches only after good ones.
function fefo(stockId) {
  const L = batchesOf(stockId).filter(b => b.qty > 0);
  return [...L.filter(b => b.days == null || b.days >= 0), ...L.filter(b => b.days != null && b.days < 0)];
}
// Batches that expire within the warning time (default 90 days), or have expired, and still have stock.
export function expiringSoon() {
  if (!MOD.has('expiry')) return [];
  const lim = Number(M.settings().expiryDays) || 90, out = [];
  for (const s of S.all('stock_items', x => x.active !== false))
    for (const b of batchesOf(s.id)) if (b.qty > 0 && b.days != null && b.days <= lim) out.push({ ...b, name: s.name, stock_item_id: s.id });
  return out.sort((a, b) => a.days - b.days);
}
// Is everything left of this stock item expired? (warn before selling)
export function onlyExpired(stockId) {
  if (!MOD.has('expiry')) return false;
  const L = batchesOf(stockId).filter(b => b.qty > 0);
  return L.length > 0 && L.every(b => b.days != null && b.days < 0) && onHand(stockId) <= L.reduce((a, b) => a + b.qty, 0) + 0.0005;
}

// ---------- sizes and colours (boutique) ----------
export const variantKey = (colour, size) => [colour, size].filter(Boolean).join(' / ');
// Stock left for each size and colour of one stock item: { "Red / M": 3, ... }
export function variantStock(stockId) {
  const by = {};
  for (const m of S.all('stock_moves', x => x.stock_item_id === stockId && x.variant)) by[m.variant] = (by[m.variant] || 0) + SIGN[m.kind] * Number(m.qty);
  return by;
}
// Sizes that are almost gone (1 or 0 left) for products that have sizes and colours.
export function lowSizes() {
  if (!MOD.has('variants')) return [];
  const out = [];
  for (const mi of S.all('menu_items', m => m.active !== false && m.variants && m.stock_item_id)) {
    const st = variantStock(mi.stock_item_id), lim = Math.max(1, Number((S.get('stock_items', mi.stock_item_id) || {}).size_low) || 1);
    for (const [v, q] of Object.entries(st)) if (q <= lim) out.push({ item: mi, variant: v, qty: q, label: `${mi.name} ${v}${q <= 0 ? ' (sold out)' : ''}` });
  }
  return out;
}

let q = '', onlyLow = false, stab = 'stock';
acts.sk_tab = el => { stab = el.dataset.v; render(); };
export function vStock() {
  const mgr = M.isMgr(A.user);
  if (!mgr) stab = 'stock';
  const tabs = mgr ? `<div class="chips" style="margin-bottom:14px">${[['stock', 'Stock'], ['purchases', 'Purchases'], ['suppliers', 'Suppliers'], ...(MOD.servesFood() ? [['food', 'Food cost']] : [])].map(([k, l]) => `<button class="chip${stab === k ? ' on' : ''}" data-act="sk_tab" data-v="${k}">${l}</button>`).join('')}</div>` : '';
  if (stab !== 'stock') return `<div class="page-h"><h1>Stock</h1></div>${tabs}${({ purchases: P.vPurchases, suppliers: P.vSuppliers, food: P.vFoodCost })[stab]()}`;
  if (MOD.isRetail()) return vRetailStock(tabs);
  return stockList(tabs);
}
// "Needs you" cards on top of the Stock page: what is running low, what expires soon, sizes almost gone.
const few = names => { const u = [...new Set(names)]; return esc(u.slice(0, 2).join(', ')) + (u.length > 2 ? ` + ${u.length - 2} more` : ''); };
export function needsYou({ low = [], exp = [], sizes = [], see }) {
  const mgr = M.isMgr(A.user), card = (cls, n, title, sub, btn) => `<div class="sk-need ${cls}"><b class="sk-n num">${n}</b><div class="grow"><b>${title}</b><span class="mut small">${sub}</span></div>${btn}</div>`;
  const out = [];
  if (low.length) out.push(card('bad', low.length, 'Running low', few(low.map(s => s.name)), mgr ? '<button class="btn sk-act" data-act="lo_open">Order now</button>' : `<button class="btn sk-act" ${see('low')}>See them</button>`));
  if (exp.length) out.push(card('warn', exp.length, 'Expiring soon', few(exp.map(b => b.name)) + ` · ${exp.length} batch${exp.length === 1 ? '' : 'es'}`, mgr ? '<button class="btn sk-act" data-act="sh_nav" data-v="checks" data-tab="expiry">Put on sale</button>' : `<button class="btn sk-act" ${see('exp')}>See them</button>`));
  if (sizes.length) out.push(card('warn', sizes.length, 'Sizes almost gone', few(sizes.map(x => x.label)), `<button class="btn sk-act" ${see('sizes')}>See them</button>`));
  return `<h3 class="sk-h">Needs you</h3><div class="sk-needs">${out.join('') || '<div class="sk-need ok"><b class="sk-n">✓</b><div class="grow"><b>All good</b><span class="mut small">Nothing is running low or expiring.</span></div></div>'}</div>`;
}
// One row of the stock list: coloured dot, name, small line, count.
export function skRow({ act, id, name, sub, n, unit, state, pre = '', tags = '' }) {
  return `<button class="li sk-row" data-act="${act}" data-id="${id}"><i class="sk-dot ${state}" aria-hidden="true"></i>${pre}<div class="grow"><b>${esc(name)}</b>${tags}<br><span class="mut small">${sub}</span></div><b class="num sk-q ${state}">${fmtQ(n)} <small class="mut">${esc(unit || '')}</small></b></button>`;
}
function stockList(tabs) {
  const items = S.all('stock_items', s => s.active !== false).sort((a, b) => a.name.localeCompare(b.name));
  const lowL = lowStock(), low = new Set(lowL.map(s => s.id)), exp = expiringSoon(), expIds = new Set(exp.map(b => b.stock_item_id));
  const list = items.filter(s => (!q || s.name.toLowerCase().includes(q.toLowerCase())) && (!onlyLow || low.has(s.id)));
  const mgr = M.isMgr(A.user);
  const value = items.reduce((a, s) => a + Math.max(0, onHand(s.id)) * (Number(s.cost) || 0) / (s.cost_currency === 'LRD' ? M.rate() : 1), 0);
  return `<div class="page-h sk-head"><div><h1>Stock</h1><span class="mut small">${items.length} items${value && mgr ? ' · worth about ' + money(value, 'USD') : ''}</span></div>
    <div class="row" style="flex:none">${mgr ? '<button class="btn pri" data-act="sk_edit" data-id="">+ Stock item</button>' : ''}</div></div>${tabs}
    ${needsYou({ low: lowL, exp, see: () => 'data-act="sk_low"' })}
    <div class="sk-list card"><div class="sk-find"><input type="search" placeholder="Find a stock item" value="${esc(q)}" data-in="sk_q"><button class="chip${onlyLow ? ' on' : ''}" style="flex:none" data-act="sk_low">Running low</button></div>
    <div class="list">${list.map(s => { const n = onHand(s.id), isLow = low.has(s.id), state = n <= 0 ? 'out' : isLow ? 'low' : expIds.has(s.id) ? 'exp' : 'ok';
      const used = S.all('menu_items', m => m.stock_item_id === s.id || (m.recipe || []).some(r => r.stock_item_id === s.id)).map(m => esc(m.name)).join(', ') || 'not linked to the menu';
      return skRow({ act: 'sk_open', id: s.id, name: s.name, n, unit: s.unit, state, sub: `${n <= 0 ? '<b class="sk-st">out</b> · ' : isLow ? '<b class="sk-st">low</b> · ' : ''}${s.reorder_level ? 'Reorder at ' + fmtQ(s.reorder_level) + ' · ' : ''}${used}` }); }).join('') || `<p class="empty">${items.length ? 'Nothing matches.' : 'No stock items yet. Add drinks, gas, rice, chicken… and link them to the menu so sales take them out of stock.'}</p>`}</div></div>`;
}
inputs.sk_q = el => { q = el.value; render(); };
acts.sk_low = () => { onlyLow = !onlyLow; render(); };

acts.sk_edit = el => {
  const s = el.dataset.id ? S.get('stock_items', el.dataset.id) : null;
  const menu = S.all('menu_items', m => m.active !== false).sort((a, b) => a.name.localeCompare(b.name));
  const linked = new Set(s ? S.all('menu_items', m => m.stock_item_id === s.id).map(m => m.id) : []);
  openModal(`${mhead(s ? 'Edit ' + esc(s.name) : 'New stock item')}
    <div class="grid2"><label class="f">Name<input id="sk-n" value="${esc(s ? s.name : '')}" placeholder="Heineken bottle, Cooking gas, Rice 25kg…" autofocus></label>
    <label class="f">Counted in<input id="sk-u" value="${esc(s ? s.unit : 'bottle')}" list="sk-units"><datalist id="sk-units">${['bottle', 'can', 'piece', 'carton', 'crate', 'kg', 'bag', 'litre', 'gallon', 'plate', 'cylinder'].map(u => `<option value="${u}">`).join('')}</datalist></label>
    <label class="f">Warn me when it gets down to<input id="sk-r" type="number" inputmode="decimal" value="${s ? s.reorder_level : ''}"></label>
    <label class="f">Cost per ${esc(s ? s.unit : 'unit')}<div class="row" style="margin-top:5px"><input id="sk-c" type="number" inputmode="decimal" value="${s && s.cost != null ? s.cost : ''}"><select id="sk-cc" style="flex:none;width:90px"><option value="LRD">L$</option><option value="USD" ${s && s.cost_currency === 'USD' ? 'selected' : ''}>US$</option></select></div></label></div>
    <label class="f">Sold through these ${M.servesFood() ? 'menu items' : 'items or services'} (each sale takes 1 out of stock)<select id="sk-m" multiple size="6" style="height:auto">${menu.map(m => `<option value="${m.id}" ${linked.has(m.id) ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
    <p class="mut small" style="margin-top:-6px">Hold Ctrl (or long-press on phones) to pick more than one.</p>
    ${s ? '' : '<label class="f">How many do you have now<input id="sk-start" type="number" inputmode="decimal" value="0"></label>'}
    <div class="row"><button class="btn pri" data-act="sk_save" data-id="${s ? s.id : ''}">Save</button>${s ? `<button class="btn danger" data-act="sk_del" data-id="${s.id}">Remove</button>` : ''}</div>`, { wide: true });
};
acts.sk_save = el => {
  const s = el.dataset.id ? S.get('stock_items', el.dataset.id) : null, name = $('#sk-n').value.trim();
  if (!name) return toast('Enter the name');
  const c = $('#sk-c').value;
  const row = S.save('stock_items', Object.assign(s || { active: true }, { name, unit: $('#sk-u').value.trim() || 'piece', reorder_level: Number($('#sk-r').value) || 0, cost: c === '' ? null : Number(c), cost_currency: $('#sk-cc').value }));
  const pick = new Set([...$('#sk-m').selectedOptions].map(o => o.value));
  for (const m of S.all('menu_items')) {
    if (pick.has(m.id) && m.stock_item_id !== row.id) { m.stock_item_id = row.id; m.stock_per_sale = 1; S.save('menu_items', m); }
    else if (!pick.has(m.id) && m.stock_item_id === row.id) { m.stock_item_id = null; S.save('menu_items', m); }
  }
  const start = s ? 0 : Number(($('#sk-start') || {}).value) || 0;
  if (start) S.save('stock_moves', { stock_item_id: row.id, kind: 'count', qty: start, ref: 'Opening stock', by_name: A.user.name, at: nowIso() });
  M.log(s ? 'Changed a stock item' : 'Added a stock item', name);
  closeModal(); render();
};
acts.sk_del = async el => {
  const s = S.get('stock_items', el.dataset.id);
  const ok = await approve('Remove stock item ' + s.name, false); if (!ok) return;
  s.active = false; S.save('stock_items', s);
  for (const m of S.all('menu_items', m => m.stock_item_id === s.id)) { m.stock_item_id = null; S.save('menu_items', m); }
  closeModal(); render();
};

acts.sk_open = el => {
  const s = S.get('stock_items', el.dataset.id), n = onHand(s.id);
  const moves = S.all('stock_moves', m => m.stock_item_id === s.id).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40);
  openModal(`${mhead(esc(s.name))}
    <div class="due"><div><small>In stock now</small><strong class="num">${fmtQ(n)} ${esc(s.unit)}</strong></div>${s.reorder_level ? `<div style="text-align:right"><small>Reorder at</small><b>${fmtQ(s.reorder_level)}</b></div>` : ''}</div>
    <div class="grid2" style="gap:10px;margin-bottom:14px">
      <button class="btn go" data-act="sk_mv" data-id="${s.id}" data-v="purchase">+ Delivery received</button>
      <button class="btn" data-act="sk_mv" data-id="${s.id}" data-v="waste">− Used / spoiled</button>
      <button class="btn" data-act="sk_mv" data-id="${s.id}" data-v="count">Count it</button>
      ${M.isMgr(A.user) ? `<button class="btn" data-act="sk_edit" data-id="${s.id}">Edit</button>` : ''}</div>
    ${(() => { const h = P.priceHistory(s.id); return h.length ? `<h3>Price paid</h3><p class="small" style="margin:4px 0 12px">${h.map(m => `<span class="tag" style="margin:2px">${new Date(m.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} · ${money(m.cost, s.cost_currency || 'USD')}</span>`).join('')}</p>` : ''; })()}
    <h3>History</h3><table><tbody>${moves.map(m => `<tr><td class="small">${dtm(m.at)}<br><span class="mut">${esc(KIND[m.kind])}${m.ref ? ' · ' + esc(m.ref) : ''}${m.by_name ? ' · ' + esc(m.by_name) : ''}</span></td><td class="n"><b>${SIGN[m.kind] * m.qty > 0 ? '+' : ''}${fmtQ(SIGN[m.kind] * m.qty)}</b></td></tr>`).join('') || '<tr><td class="mut">Nothing yet</td></tr>'}</tbody></table>`, { wide: true });
};
acts.sk_mv = el => {
  const s = S.get('stock_items', el.dataset.id), k = el.dataset.v;
  const title = { purchase: 'Delivery received', waste: 'Used or spoiled', count: 'Count ' + s.name }[k];
  openModal(`${mhead(esc(title))}
    <label class="f">${k === 'count' ? `How many ${esc(s.unit)} are there now` : `How many ${esc(s.unit)}`}<input id="mv-q" type="number" inputmode="decimal" autofocus></label>
    ${k === 'purchase' ? `<div class="grid2"><label class="f">Supplier / note<input id="mv-r" placeholder="Supplier name, invoice no."></label><label class="f">Cost per ${esc(s.unit)} (optional)<input id="mv-c" type="number" inputmode="decimal" value="${s.cost ?? ''}"></label></div>` : `<label class="f">Note${k === 'waste' ? ' (what happened)' : ''}<input id="mv-r"></label>`}
    <button class="btn pri block lg" data-act="sk_mvgo" data-id="${s.id}" data-v="${k}">Save</button>`);
};
acts.sk_mvgo = el => {
  const s = S.get('stock_items', el.dataset.id), k = el.dataset.v, v = parseFloat($('#mv-q').value), ref = ($('#mv-r') || {}).value?.trim() || '';
  if (isNaN(v) || v < 0 || (k !== 'count' && v === 0)) return toast('Enter the number');
  if (k === 'waste' && !ref) return toast('Write what happened');
  const qty = k === 'count' ? v - onHand(s.id) : v;
  if (k === 'count' && Math.abs(qty) < 1e-9) { toast('Correct, nothing to change'); return acts.sk_open({ dataset: { id: s.id } }); }
  const cost = k === 'purchase' && $('#mv-c').value !== '' ? Number($('#mv-c').value) : null;
  S.save('stock_moves', { stock_item_id: s.id, kind: k, qty, cost, ref: k === 'count' ? (ref || 'Counted ' + v) : ref, by_name: A.user.name, at: nowIso() });
  if (cost != null && cost !== Number(s.cost)) { s.cost = cost; S.save('stock_items', s); }
  M.log({ purchase: 'Received stock', waste: 'Wrote off stock', count: 'Counted stock' }[k], `${s.name} · ${k === 'count' ? 'counted ' + v + ' (' + (qty > 0 ? '+' : '') + fmtQ(qty) + ')' : fmtQ(v) + ' ' + s.unit}${ref ? ' · ' + ref : ''}`);
  toast('Saved'); render(); acts.sk_open({ dataset: { id: s.id } });
};
