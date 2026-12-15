// Products for shops, supermarkets, pharmacies and clothing stores (Phase 2).
// Each product has its own stock. Pharmacies keep batches with expiry dates; clothing stores keep
// stock for every size and colour. Here: the product form, the Stock screen, receiving stock,
// the size-and-colour picker at the till, and the prescription record.
import * as S from '../store.js';
import * as M from '../model.js';
import * as MOD from '../modules.js';
import { $, esc, money, nowIso, toast, dtm } from '../util.js';
import { A, acts, inputs, render, openModal, closeModal, mhead } from '../ui.js';
import { lowBtn } from './purchases.js';
import { onHand, batchesOf, expiringSoon, lowStock, lowSizes, variantStock, variantKey } from './stock.js';
import { readPhoto } from './idcard.js';
import { slowSellers } from './extras.js';
import { imeiList, checkNew, addSerials, inStock } from './phoneshop.js';

const fmtQ = n => (Math.round(n * 100) / 100).toLocaleString('en-US');
const SIGN = { purchase: 1, return: 1, sale: -1, waste: -1, adjust: 1, count: 1, make: -1, made: 1 };
// Ready-made size sets for clothing stores.
export const SIZE_SETS = [
  ['Clothes', ['S', 'M', 'L', 'XL', 'XXL']],
  ['Waist', ['28', '30', '32', '34', '36', '38', '40']],
  ['Shoes', ['36', '37', '38', '39', '40', '41', '42', '43', '44', '45']],
  ['Children', ['2-3', '4-5', '6-7', '8-9', '10-11']],
  ['One size', ['One size']],
];
const list = v => String(v || '').split(',').map(x => x.trim()).filter(Boolean);
export const stockOf = m => m && m.stock_item_id ? S.get('stock_items', m.stock_item_id) : null;
const costUsd = s => s && s.cost != null ? Number(s.cost) / (s.cost_currency === 'LRD' ? M.rate() : 1) : null;

// ---------------- product form ----------------
let photo = null, grid = null;      // grid: draft sizes/colours while the form is open
export function productForm(m) {
  const s = stockOf(m), cats = S.all('categories').sort((a, b) => (a.sort || 0) - (b.sort || 0));
  photo = m ? m.image || null : null;
  grid = { sizes: (m && m.variants && m.variants.sizes) || [], colours: (m && m.variants && m.variants.colours) || [] };
  const V = MOD.has('variants'), X = MOD.has('expiry');
  openModal(`${mhead(m ? 'Edit ' + esc(m.name) : 'New product')}
    <div class="row" style="align-items:flex-start;gap:14px"><div style="flex:none;text-align:center"><div id="mi-ph" class="mph" style="${photo ? `background-image:url(${photo})` : ''}">${photo ? '' : '📷'}</div>
      <label class="btn sm" style="margin-top:6px">Photo<input type="file" accept="image/*" data-in="pd_photo" style="display:none"></label></div>
    <div style="flex:1"><label class="f">Name<input id="mi-name" value="${esc(m ? m.name : '')}" placeholder="${V ? 'Ankara wrap dress' : MOD.has('rx') ? 'Amoxicillin 500mg capsules' : 'Rice 25kg bag'}" autofocus></label>
      <label class="f">Group<select id="mi-cat">${cats.map(c => `<option value="${c.id}" ${(m ? m.category_id : '') === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label></div></div>
    <div class="grid2">
      <label class="f">Selling price<input id="mi-price" type="number" inputmode="decimal" min="0" step="0.01" value="${m ? m.price : ''}" data-in="pd_profit"></label>
      <label class="f">Currency<select id="mi-cur" data-in="pd_profit"><option value="USD">US$</option><option value="LRD" ${m && m.currency === 'LRD' ? 'selected' : ''}>L$</option></select></label>
      <label class="f">What you paid for one (cost)<input id="pr-cost" type="number" inputmode="decimal" min="0" step="0.01" value="${s && s.cost != null ? (s.cost_currency === (m ? m.currency : 'USD') ? s.cost : (s.cost_currency === 'LRD' ? (s.cost / M.rate()).toFixed(2) : Math.round(s.cost * M.rate()))) : ''}" data-in="pd_profit"></label>
      <p class="mut small" id="pr-profit" style="align-self:center;margin:0 0 12px"></p>
      ${MOD.has('barcode') ? `<label class="f">Barcode (scan or type)<input id="mi-bc" value="${esc(m ? m.barcode || '' : '')}" autocomplete="off"></label>` : ''}
      <label class="f">Counted in<input id="pr-unit" value="${esc(s ? s.unit : V ? 'piece' : MOD.has('rx') ? 'pack' : 'piece')}" list="pr-units"><datalist id="pr-units">${['piece', 'pack', 'box', 'bottle', 'strip', 'tablet', 'carton', 'bag', 'kg', 'litre', 'pair'].map(u => `<option value="${u}">`).join('')}</datalist></label>
      <label class="f">Warn me when it gets down to<input id="pr-low" type="number" inputmode="decimal" min="0" value="${s ? s.reorder_level || '' : ''}" placeholder="e.g. 5"></label>
      ${MOD.has('cartons') ? `<label class="f">Pieces in a carton (empty = sold by piece only)<input id="pr-pack" type="number" inputmode="numeric" min="0" value="${m && m.pack_size ? m.pack_size : ''}"></label>
      <label class="f">Name of the big pack<input id="pr-packn" value="${esc(m && m.pack_name || '')}" placeholder="carton, bundle, bag, box"></label>
      <label class="f">Price of a whole pack<input id="pr-packp" type="number" inputmode="decimal" min="0" step="0.01" value="${m && m.pack_price != null ? m.pack_price : ''}" placeholder="Empty = pieces × price"></label>` : ''}
      ${MOD.has('wholesale') ? `<label class="f">Wholesale price (one piece)<input id="pr-whole" type="number" inputmode="decimal" min="0" step="0.01" value="${m && m.wholesale_price != null ? m.wholesale_price : ''}"></label>` : ''}
      <label class="f">Show at the till<select id="mi-act"><option value="1">Yes</option><option value="0" ${m && m.active === false ? 'selected' : ''}>No, hide it</option></select></label>
    </div>
    ${MOD.has('serials') ? `<label class="tgl"><input type="checkbox" id="pr-serial" ${m && m.serial ? 'checked' : ''} ${m ? 'disabled' : ''}><span><b>Each one has an IMEI or serial number</b><br><span class="mut small">Phones, tablets, laptops. Received and sold by IMEI; warranty checked by IMEI.</span></span></label>
      <label class="f" style="max-width:260px">Warranty (days, 0 = none)<input id="pr-warr" type="number" min="0" value="${m && m.warranty_days != null ? m.warranty_days : ''}" placeholder="e.g. 90"></label>
      ${m ? '' : '<label class="f">IMEI numbers of the ones you have now (one per line, phones only)<textarea id="pr-imeis" rows="3" placeholder="356789101112131"></textarea></label>'}` : ''}
    ${MOD.has('rx') ? `<label class="tgl"><input type="checkbox" id="pr-rx" ${m && m.rx ? 'checked' : ''}><span><b>Needs a prescription</b><br><span class="mut small">The seller writes the doctor and patient when selling it.</span></span></label>` : ''}
    ${V ? `<div class="card" style="padding:12px 14px;margin-bottom:12px"><h3>Sizes and colours</h3>
      <div class="chips" style="flex-wrap:wrap;margin:8px 0">${SIZE_SETS.map(([n, L]) => `<button class="chip" data-act="pd_sizeset" data-v="${esc(L.join(','))}">${n}</button>`).join('')}</div>
      <div class="grid2"><label class="f">Sizes (comma between)<input id="pr-sizes" value="${esc(grid.sizes.join(', '))}" data-in="pd_grid" placeholder="S, M, L, XL"></label>
      <label class="f">Colours (comma between)<input id="pr-cols" value="${esc(grid.colours.join(', '))}" data-in="pd_grid" placeholder="Red, Blue, Black"></label></div>
      ${m ? '<p class="mut small" style="margin:0">To add pieces, use Stock → Receive new stock.</p>' : '<div id="pr-grid"></div>'}</div>`
    : m ? '' : `<div class="grid2"><label class="f">How many do you have now<input id="pr-qty" type="number" inputmode="decimal" min="0" value=""></label>
      ${X ? `<label class="f">Batch number<input id="pr-batch" placeholder="On the box, e.g. B2409"></label><label class="f">Expiry date<input id="pr-exp" type="date"></label>` : ''}</div>`}
    <button class="btn pri block lg" data-act="pd_save" data-id="${m ? m.id : ''}">Save</button>`, { wide: true });
  profitLine(); drawGrid();
}
function profitLine() {
  const el = $('#pr-profit'); if (!el) return;
  const p = parseFloat($('#mi-price').value), c = parseFloat($('#pr-cost').value), cur = $('#mi-cur').value;
  el.innerHTML = p > 0 && c >= 0 && !isNaN(c) ? `Profit on each: <b style="color:${p - c >= 0 ? 'var(--pay)' : 'var(--red-d)'}">${money(p - c, cur)}</b> (${Math.round((p - c) / p * 100)}%)` : 'Add the cost to see your profit on each.';
}
inputs.pd_profit = () => profitLine();
inputs.pd_photo = async el => {
  const f = el.files[0]; if (!f) return;
  try { photo = await readPhoto(f, 320, 320, 0.7); const p = $('#mi-ph'); p.style.backgroundImage = `url(${photo})`; p.textContent = ''; } catch (e) { toast(e.message); }
};
// Opening stock for every colour and size.
function drawGrid() {
  const g = $('#pr-grid'); if (!g) return;
  // keep numbers already typed when sizes or colours change
  const typed = {}; for (const i of g.querySelectorAll('input')) if (i.value !== '') typed[i.getAttribute('aria-label')] = i.value;
  const sizes = list(($('#pr-sizes') || {}).value), colours = list(($('#pr-cols') || {}).value);
  if (g.dataset.k === sizes.join() + '|' + colours.join()) return;    // nothing changed: keep the table as it is
  g.dataset.k = sizes.join() + '|' + colours.join(); grid.sizes = sizes; grid.colours = colours;
  const cols = grid.colours.length ? grid.colours : [''];
  g.innerHTML = grid.sizes.length ? variantTable('pv', cols, grid.sizes, (c, z) => esc(typed[variantKey(c, z)] || '')) + '<p class="mut small" style="margin:6px 0 0">How many of each you have now. Leave empty for none.</p>' : '';
}
const variantTable = (pre, cols, sizes, val) => `<div class="tbl-scroll"><table class="vgrid"><thead><tr><th></th>${sizes.map(z => `<th>${esc(z)}</th>`).join('')}</tr></thead><tbody>${cols.map((c, i) => `<tr><th>${esc(c || 'Pieces')}</th>${sizes.map((z, j) => `<td><input type="number" inputmode="numeric" min="0" id="${pre}-${i}-${j}" value="${val(c, z)}" aria-label="${esc(variantKey(c, z))}"></td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
inputs.pd_grid = () => drawGrid();
acts.pd_sizeset = el => { $('#pr-sizes').value = el.dataset.v.split(',').join(', '); drawGrid(); };

acts.pd_save = el => {
  const m = el.dataset.id ? S.get('menu_items', el.dataset.id) : null;
  const name = $('#mi-name').value.trim(), price = parseFloat($('#mi-price').value), cur = $('#mi-cur').value;
  const costV = $('#pr-cost').value, cost = costV === '' ? null : Number(costV);
  if (!name) return toast('Write the product name');
  if (!(price >= 0)) return toast('Enter the selling price');
  const V = MOD.has('variants');
  if (V) { grid.sizes = list($('#pr-sizes').value); grid.colours = list($('#pr-cols').value); }
  const variants = V && grid.sizes.length ? { sizes: grid.sizes, colours: grid.colours } : null;
  const batch = ($('#pr-batch') || {}).value?.trim() || '', exp = ($('#pr-exp') || {}).value || '';
  const serial = m ? !!m.serial : !!($('#pr-serial') || {}).checked, imeis = imeiList(($('#pr-imeis') || {}).value);
  if (!m && serial) { const e = checkNew(imeis); if (e) return toast(e); if (Number(($('#pr-qty') || {}).value) > 0 && !imeis.length) return toast('Write the IMEI of each phone'); }
  const qty = serial ? imeis.length : Number(($('#pr-qty') || {}).value) || 0;
  if (!m && qty > 0 && MOD.typeKey() === 'pharmacy' && (!batch || !exp)) return toast('Write the batch number and expiry date');
  const num = id => { const v = ($(id) || {}).value; return v == null || v === '' ? null : Number(v); };
  let s = stockOf(m);
  s = S.save('stock_items', Object.assign(s || { active: true }, { name, unit: $('#pr-unit').value.trim() || 'piece', reorder_level: Number($('#pr-low').value) || 0, cost, cost_currency: cur }));
  const row = S.save('menu_items', Object.assign(m || { area: 'Products', station: 'none', options: [], sort: S.all('menu_items').length, online: false }, {
    name, category_id: $('#mi-cat').value || null, price, currency: cur, active: $('#mi-act').value === '1', image: photo,
    barcode: $('#mi-bc') ? $('#mi-bc').value.trim() || null : (m ? m.barcode || null : null), rx: !!($('#pr-rx') || {}).checked,
    variants, cost, stock_item_id: s.id, stock_per_sale: 1, recipe: [], serial,
    ...($('#pr-warr') ? { warranty_days: num('#pr-warr') } : {}),
    ...($('#pr-pack') ? { pack_size: num('#pr-pack') > 1 ? num('#pr-pack') : null, pack_name: ($('#pr-packn').value || '').trim().toLowerCase() || null, pack_price: num('#pr-packp') } : {}),
    ...($('#pr-whole') ? { wholesale_price: num('#pr-whole') } : {}) }));
  const base = { stock_item_id: s.id, kind: 'count', ref: 'Opening stock', by_name: A.user.name, at: nowIso() };
  if (!m && variants) {
    const cols = variants.colours.length ? variants.colours : [''];
    cols.forEach((c, i) => variants.sizes.forEach((z, j) => { const n = Number(($(`#pv-${i}-${j}`) || {}).value) || 0; if (n > 0) S.save('stock_moves', { ...base, qty: n, variant: variantKey(c, z) }); }));
  } else if (!m && qty > 0) S.save('stock_moves', { ...base, qty, batch: batch || null, expiry: exp || null });
  if (!m && serial && imeis.length) addSerials(row, s, imeis, cost);
  M.log(m ? 'Changed a product' : 'Added a product', `${name} · ${money(price, cur)}`);
  closeModal(); toast('Saved · ' + name); render();
  return row;
};

// ---------------- Stock screen ----------------
let q = '', show = 'all';
export function vRetailStock(tabs = '') {
  const mgr = M.isMgr(A.user), X = MOD.has('expiry'), V = MOD.has('variants');
  const items = S.all('menu_items', m => m.stock_item_id).sort((a, b) => a.name.localeCompare(b.name));
  const low = new Set(lowStock().map(s => s.id)), exp = expiringSoon(), sz = lowSizes();
  const expIds = new Set(exp.map(b => b.stock_item_id)), szIds = new Set(sz.map(x => x.item.id));
  const value = items.reduce((a, m) => { const s = stockOf(m); return a + Math.max(0, s ? onHand(s.id) : 0) * (costUsd(s) || 0); }, 0);
  const ql = q.toLowerCase();
  const L = items.filter(m => (!ql || m.name.toLowerCase().includes(ql) || String(m.barcode || '') === q) && (show === 'all' || (show === 'low' && low.has(m.stock_item_id)) || (show === 'exp' && expIds.has(m.stock_item_id)) || (show === 'sizes' && szIds.has(m.id)) || (show === 'slow' && slow.has(m.id))));
  const slow = new Set(slowSellers().map(m => m.id));
  const chips = [['all', 'All'], ['low', `Running low (${low.size})`], ['slow', `Not selling (${slow.size})`], ...(X ? [['exp', `Expiring (${exp.length})`]] : []), ...(V ? [['sizes', `Sizes low (${szIds.size})`]] : [])];
  return `<div class="page-h"><div><h1>Stock</h1><span class="mut small">${items.length} products</span></div>
      <div class="row" style="flex:none">${lowBtn('btn go')}${mgr ? '<button class="btn" data-act="pd_new">+ Product</button>' : ''}<button class="btn pri" data-act="pd_recv" data-id="">Receive new stock</button></div></div>${tabs}
    <div class="td-tiles" style="grid-template-columns:repeat(auto-fit,minmax(105px,1fr));margin-bottom:14px">
      <button class="card tile${low.size ? ' hot' : ''}" data-act="pd_show" data-v="low"><span class="td-lab">Running low</span><b class="num">${low.size}</b></button>
      ${X ? `<button class="card tile${exp.length ? ' hot' : ''}" data-act="pd_show" data-v="exp"><span class="td-lab">Expiring soon</span><b class="num">${exp.length} batch${exp.length === 1 ? '' : 'es'}</b></button>` : ''}
      ${V ? `<button class="card tile${sz.length ? ' hot' : ''}" data-act="pd_show" data-v="sizes"><span class="td-lab">Sizes almost gone</span><b class="num">${sz.length}</b></button>` : ''}
      ${mgr ? `<div class="card tile"><span class="td-lab">Stock value (cost)</span><b class="num">${M.showMain(value)}</b></div>` : ''}</div>
    <input type="search" placeholder="Search or scan a product" value="${esc(q)}" data-in="pd_q" style="margin-bottom:10px">
    <div class="chips" style="margin-bottom:12px">${chips.map(([k, l]) => `<button class="chip${show === k ? ' on' : ''}" data-act="pd_show" data-v="${k}">${l}</button>`).join('')}</div>
    <div class="list">${L.map(m => row(m, low, expIds)).join('') || `<p class="empty">${items.length ? 'Nothing here.' : 'No products yet. Tap “+ Product” to add your first one.'}</p>`}</div>`;
}
function row(m, low, expIds) {
  const s = stockOf(m), n = s ? onHand(s.id) : 0;
  let sub = money(m.price, m.currency);
  if (m.variants) { const st = variantStock(m.stock_item_id), cols = m.variants.colours.length ? m.variants.colours : ['']; sub += ' · ' + m.variants.sizes.map(z => `${esc(z)}: ${fmtQ(cols.reduce((a, c) => a + (st[variantKey(c, z)] || 0), 0))}`).join(' · '); }
  if (MOD.has('expiry') && s) { const b = batchesOf(s.id).filter(x => x.qty > 0 && x.expiry)[0]; if (b) sub += ` · next expiry ${new Date(b.expiry + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`; }
  return `<button class="li" data-act="pd_open" data-id="${m.id}">${m.image ? `<span class="mph sm" style="background-image:url(${m.image})"></span>` : ''}<div class="grow"><b>${esc(m.name)}</b>${low.has(m.stock_item_id) ? ' <span class="tag red">low</span>' : ''}${expIds.has(m.stock_item_id) ? ' <span class="tag gold">expiry</span>' : ''}${m.rx ? ' <span class="tag blue">Rx</span>' : ''}<br><span class="mut small">${sub}</span></div>
    <b class="num" style="font-size:18px${n <= 0 ? ';color:var(--red-d)' : ''}">${fmtQ(n)} <small class="mut">${esc(s ? s.unit : '')}</small></b></button>`;
}
inputs.pd_q = el => { q = el.value.trim(); render(); };
acts.pd_show = el => { show = show === el.dataset.v && el.dataset.v !== 'all' ? 'all' : el.dataset.v; render(); };
acts.pd_new = () => productForm(null);

// One product: what is left, batches or sizes, history.
acts.pd_open = el => {
  const m = S.get('menu_items', el.dataset.id), s = stockOf(m); if (!m || !s) return;
  const n = onHand(s.id), mgr = M.isMgr(A.user);
  const moves = S.all('stock_moves', x => x.stock_item_id === s.id).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30);
  const KIND = { purchase: 'Received', return: 'Returned (sale voided)', sale: 'Sold', waste: 'Used / spoiled', adjust: 'Correction', count: 'Stock count', make: 'Used in production', made: 'Made' };
  const bt = MOD.has('expiry') ? batchesOf(s.id).filter(b => Math.abs(b.qty) > 0.0005) : [];
  let sizes = '';
  if (m.variants) {
    const st = variantStock(s.id), cols = m.variants.colours.length ? m.variants.colours : [''];
    sizes = `<h3>Sizes and colours</h3><div class="tbl-scroll"><table class="vgrid"><thead><tr><th></th>${m.variants.sizes.map(z => `<th>${esc(z)}</th>`).join('')}</tr></thead><tbody>${cols.map(c => `<tr><th>${esc(c || 'Pieces')}</th>${m.variants.sizes.map(z => { const v = st[variantKey(c, z)] || 0; return `<td class="${v <= 0 ? 'out' : v <= 1 ? 'lowv' : ''}">${fmtQ(v)}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  if (m.serial) { const L = inStock(m); sizes += `<h3>IMEIs in stock (${L.length})</h3><p class="small num" id="pd-imeis">${L.map(x => esc(x.imei)).join('<br>') || 'None'}</p>`; }
  openModal(`${mhead(esc(m.name))}
    <div class="due"><div><small>In stock now</small><strong class="num">${fmtQ(n)} ${esc(s.unit)}</strong></div><div style="text-align:right"><small>Sells for</small><b>${money(m.price, m.currency)}</b>${s.cost != null ? `<br><small>Cost ${money(s.cost, s.cost_currency)}</small>` : ''}</div></div>
    <div class="grid2" style="gap:10px;margin-bottom:14px">
      <button class="btn go" data-act="pd_recv" data-id="${m.id}">+ Receive stock</button>
      ${m.variants || bt.length ? '' : `<button class="btn" data-act="sk_mv" data-id="${s.id}" data-v="count">Count it</button>`}
      <button class="btn" data-act="sk_mv" data-id="${s.id}" data-v="waste">− Used / spoiled</button>
      ${mgr ? `<button class="btn" data-act="pd_edit" data-id="${m.id}">Edit product</button><button class="btn" data-act="md_open" data-id="${m.id}">${m.was_price ? 'On sale · change' : 'Mark down (sale price)'}</button>` : ''}
      ${MOD.has('barcode') ? `<button class="btn" data-act="tg_open" data-id="${m.id}">Print price tags</button>` : ''}</div>
    ${bt.length ? `<h3>Batches</h3><table style="margin-bottom:12px"><thead><tr><th>Batch</th><th>Expires</th><th class="n">Left</th></tr></thead><tbody>${bt.map(b => `<tr><td>${esc(b.batch)}</td><td>${b.expiry ? esc(b.expiry) : '—'} ${b.days != null && b.days < 0 ? '<span class="tag red">expired</span>' : b.days != null && b.days <= (Number(M.settings().expiryDays) || 90) ? `<span class="tag gold">${b.days} days</span>` : ''}</td><td class="n"><b>${fmtQ(b.qty)}</b></td></tr>`).join('')}</tbody></table>` : ''}
    ${sizes}
    <h3 style="margin-top:12px">History</h3><table><tbody>${moves.map(x => `<tr><td class="small">${dtm(x.at)}<br><span class="mut">${esc(KIND[x.kind])}${x.variant ? ' · ' + esc(x.variant) : ''}${x.batch ? ' · batch ' + esc(x.batch) : ''}${x.ref ? ' · ' + esc(x.ref) : ''}${x.by_name ? ' · ' + esc(x.by_name) : ''}</span></td><td class="n"><b>${SIGN[x.kind] * x.qty > 0 ? '+' : ''}${fmtQ(SIGN[x.kind] * x.qty)}</b></td></tr>`).join('') || '<tr><td class="mut">Nothing yet</td></tr>'}</tbody></table>`, { wide: true });
};
acts.pd_edit = el => { closeModal(); productForm(S.get('menu_items', el.dataset.id)); };

// ---------------- receive new stock ----------------
acts.pd_recv = el => {
  const items = S.all('menu_items', m => m.stock_item_id && m.active !== false).sort((a, b) => a.name.localeCompare(b.name));
  if (!items.length) return toast('Add a product first');
  recvForm(el.dataset.id ? S.get('menu_items', el.dataset.id) : null, items);
};
function recvForm(m, items) {
  const s = stockOf(m), X = MOD.has('expiry');
  let body = '';
  if (m) {
    if (m.variants) { const cols = m.variants.colours.length ? m.variants.colours : ['']; body = `<h3>How many of each came in</h3>${variantTable('rv', cols, m.variants.sizes, () => '')}`; }
    else if (m.serial) body = `<label class="f">Scan the IMEI of each phone (one per line)<textarea id="rv-imeis" rows="4" autofocus></textarea></label>`;
    else body = `<label class="f">How many ${esc(s.unit)} came in<input id="rv-qty" type="number" inputmode="decimal" min="0" autofocus></label>`;
    body += `<div class="grid2"><label class="f">Cost of one (${m.currency === 'LRD' ? 'L$' : 'US$'})<input id="rv-cost" type="number" inputmode="decimal" min="0" step="0.01" value="${s && s.cost != null && s.cost_currency === m.currency ? s.cost : ''}"></label>
      <label class="f">Transport, customs and other costs for this delivery (optional)<input id="rv-extra" type="number" inputmode="decimal" min="0" step="0.01" placeholder="Shared over every piece"></label>
      <label class="f">Supplier (optional)<input id="rv-sup" list="rv-sups"><datalist id="rv-sups">${S.all('suppliers').map(x => `<option value="${esc(x.name)}">`).join('')}</datalist></label>
      ${X ? `<label class="f">Batch number<input id="rv-batch" placeholder="On the box"></label><label class="f">Expiry date<input id="rv-exp" type="date"></label>` : ''}</div>
      <button class="btn pri block lg" data-act="prv_save" data-id="${m.id}">Save</button>`;
  }
  openModal(`${mhead('Receive new stock')}
    <label class="f">Product<select id="rv-item" data-in="prv_item"><option value="">Choose or scan…</option>${items.map(x => `<option value="${x.id}" ${m && m.id === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
    ${MOD.has('barcode') && !m ? '<label class="f">Or scan the barcode<input id="rv-scan" data-enter="prv_scan" autocomplete="off" autofocus></label>' : ''}
    ${body}`, { wide: !!(m && m.variants) });
}
inputs.prv_item = el => { if (el.value) recvForm(S.get('menu_items', el.value), S.all('menu_items', m => m.stock_item_id && m.active !== false).sort((a, b) => a.name.localeCompare(b.name))); };
acts.prv_scan = el => { const v = el.value.trim(), m = S.all('menu_items', x => x.stock_item_id && String(x.barcode || '') === v)[0]; if (!m) return toast('No product with that code'); inputs.prv_item({ value: m.id }); };
acts.prv_save = el => {
  const m = S.get('menu_items', el.dataset.id), s = stockOf(m);
  const costV = $('#rv-cost').value, cost = costV === '' ? null : Number(costV), sup = $('#rv-sup').value.trim();
  const batch = ($('#rv-batch') || {}).value?.trim() || '', exp = ($('#rv-exp') || {}).value || '';
  const base = { stock_item_id: s.id, kind: 'purchase', cost, ref: sup, by_name: A.user.name, at: nowIso() };
  let total = 0;
  if (m.variants) {
    const cols = m.variants.colours.length ? m.variants.colours : [''];
    cols.forEach((c, i) => m.variants.sizes.forEach((z, j) => { const n = Number(($(`#rv-${i}-${j}`) || {}).value) || 0; if (n > 0) { total += n; S.save('stock_moves', { ...base, qty: n, variant: variantKey(c, z) }); } }));
  } else {
    const imeis = m.serial ? imeiList($('#rv-imeis').value) : [];
    if (m.serial) { const e = checkNew(imeis); if (e) return toast(e); }
    total = m.serial ? imeis.length : Number($('#rv-qty').value) || 0;
    if (m.serial && total) addSerials(m, s, imeis, cost);
    if (total > 0 && MOD.typeKey() === 'pharmacy' && (!batch || !exp)) return toast('Write the batch number and expiry date');
    if (total > 0) S.save('stock_moves', { ...base, qty: total, batch: batch || null, expiry: exp || null });
  }
  if (!(total > 0)) return toast('Enter how many came in');
  // transport, customs and other costs of this delivery are shared over every piece: the real cost of one
  const extra = Number(($('#rv-extra') || {}).value) || 0, real = cost != null && total > 0 ? Math.round((cost + extra / total) * 100) / 100 : null;
  if (extra && real != null) for (const x of S.all('stock_moves', x => x.stock_item_id === s.id && x.kind === 'purchase' && x.cost === cost && x.at === base.at)) { x.cost = real; S.save('stock_moves', x); }
  if (cost != null) { s.cost = real; s.cost_currency = m.currency; S.save('stock_items', s); }
  M.log('Received stock', `${m.name} · ${fmtQ(total)} ${s.unit}${batch ? ' · batch ' + batch + ' exp ' + exp : ''}${sup ? ' · ' + sup : ''}`);
  closeModal(); toast(`Received ${fmtQ(total)} ${s.unit} · ${m.name}`); render();
};

// ---------------- at the till ----------------
// Clothing: pick the colour, then the size. Sizes that are sold out cannot be picked.
let pickCol = '';
export function pickVariant(m, onPick) {
  const cols = m.variants.colours.length ? m.variants.colours : [''];
  if (!cols.includes(pickCol)) pickCol = cols[0];
  const st = variantStock(m.stock_item_id);
  acts._vp_col = el => { pickCol = el.dataset.v; pickVariant(m, onPick); };
  acts._vp_size = el => { closeModal(); onPick(variantKey(pickCol, el.dataset.v)); };
  openModal(`${mhead(esc(m.name))}
    <div class="row" style="align-items:center;gap:14px;margin-bottom:12px">${m.image ? `<span class="mph" style="background-image:url(${m.image})"></span>` : ''}<div><b style="font-size:20px">${money(m.price, m.currency)}</b><br><span class="mut small">Pick the colour, then the size</span></div></div>
    ${cols.length > 1 || cols[0] ? `<h3>Colour</h3><div class="chips" style="flex-wrap:wrap;margin:8px 0 14px">${cols.map(c => `<button class="chip${c === pickCol ? ' on' : ''}" data-act="_vp_col" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
    <h3>Size</h3><div class="sizes">${m.variants.sizes.map(z => { const n = st[variantKey(pickCol, z)] || 0; return `<button class="sz" data-act="_vp_size" data-v="${esc(z)}" ${n <= 0 ? 'disabled' : ''}><b>${esc(z)}</b><small>${n <= 0 ? 'sold out' : fmtQ(n) + ' left'}</small></button>`; }).join('')}</div>`);
}

// Pharmacy: medicine that needs a prescription. Resolves {doctor, patient, ref} or null.
export function askRx(m) {
  return new Promise(res => {
    let done = false;
    acts._rx_ok = () => {
      const doctor = $('#rx-doc').value.trim(), patient = $('#rx-pat').value.trim(), ref = $('#rx-ref').value.trim();
      if (!doctor || !patient) { $('#rx-msg').textContent = 'Write the doctor or clinic and the patient name.'; return; }
      done = true; closeModal(); res({ item: m.name, doctor, patient, ref, at: nowIso(), by: A.user.name });
    };
    openModal(`${mhead('Prescription needed')}<p class="mut" style="margin-top:0"><b>${esc(m.name)}</b> needs a prescription. Write it down before selling.</p>
      <label class="f">Doctor or clinic<input id="rx-doc" autofocus></label><label class="f">Patient name<input id="rx-pat"></label>
      <label class="f">Prescription number or note (optional)<input id="rx-ref"></label>
      <p id="rx-msg" style="color:var(--red-d);font-weight:700;min-height:20px;margin:0 0 8px"></p>
      <button class="btn go block lg" data-act="_rx_ok">Save and add to the sale</button>`, { onClose: () => { if (!done) res(null); } });
  });
}
// How many are left, for the till tiles.
export const leftOf = m => { const s = stockOf(m); return s ? onHand(s.id) : null; };
