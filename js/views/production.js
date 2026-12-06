// Bakery and water factory: making goods from materials (flour, sugar, sachet rolls…), what each
// piece really costs, spoiled goods, and distributors who take goods on credit and pay later.
import * as S from '../store.js';
import * as M from '../model.js';
import { $, esc, usd, money, nowIso, toast, dayKey } from '../util.js';
import { A, acts, render, openModal, closeModal, mhead, approve } from '../ui.js';
import { onHand, stockForOrder } from './stock.js';
import { accountOf } from './shifts.js';

const fmtQ = n => (Math.round(n * 1000) / 1000).toLocaleString('en-US');
const r2 = v => Math.round(v * 100) / 100;
const costUsd = s => s && s.cost != null ? Number(s.cost) / (s.cost_currency === 'LRD' ? M.rate() : 1) : 0;
// Finished goods (products with their own stock) and materials (stock not sold on its own).
export const goods = () => S.all('menu_items', m => m.stock_item_id && m.active !== false).sort((a, b) => a.name.localeCompare(b.name));
export const materials = () => { const sold = new Set(S.all('menu_items', m => m.stock_item_id).map(m => m.stock_item_id)); return S.all('stock_items', s => s.active !== false && !sold.has(s.id)).sort((a, b) => a.name.localeCompare(b.name)); };
const recipeOf = m => m.production && Number(m.production.yield) > 0 && (m.production.inputs || []).length ? m.production : null;
const runsOn = d => S.all('production_runs', r => r.day === d).sort((a, b) => b.at.localeCompare(a.at));
export const madeToday = () => runsOn(M.today()).reduce((a, r) => a + Number(r.qty_made), 0);

let ptab = 'make';
export function vProduction() {
  const tabs = `<div class="chips" style="margin-bottom:14px">${[['make', 'Make'], ['recipes', 'Recipes'], ['materials', 'Materials']].map(([k, l]) => `<button class="chip${ptab === k ? ' on' : ''}" data-act="pn_tab" data-v="${k}">${l}</button>`).join('')}</div>`;
  const head = `<div class="page-h"><div><h1>Production</h1><span class="mut small">Record what you make; materials go down and goods go up</span></div>
    <div class="row" style="flex:none"><button class="btn" data-act="pn_spoil">Spoiled or left over</button><button class="btn pri" data-act="pn_make">+ Record production</button></div></div>${tabs}`;
  if (ptab === 'recipes') return head + vRecipes();
  if (ptab === 'materials') return head + vMaterials();
  const R = runsOn(M.today()), by = {};
  for (const r of R) by[r.name] = (by[r.name] || 0) + Number(r.qty_made);
  return head + `<div class="td-tiles" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr));margin-bottom:14px">${Object.entries(by).map(([k, v]) => `<div class="card tile"><span class="td-lab">${esc(k)} made today</span><b class="num">${fmtQ(v)}</b></div>`).join('') || '<div class="card tile"><span class="td-lab">Made today</span><b class="num">0</b></div>'}</div>
    <h2 style="margin:0 2px 10px">Today</h2>
    <div class="list">${R.map(r => `<div class="li"><div class="grow"><b>${esc(r.name)}</b> · ${fmtQ(r.qty_made)} made${Number(r.qty_made) < Number(r.qty_expected) ? ` <span class="tag gold">${fmtQ(r.qty_expected - r.qty_made)} lost</span>` : ''}<br><span class="mut small">${new Date(r.at).toTimeString().slice(0, 5)} · ${esc(r.by_name || '')} · ${fmtQ(r.batches)} batch${Number(r.batches) === 1 ? '' : 'es'} · ${esc((r.materials || []).map(x => fmtQ(x.qty) + ' ' + x.unit + ' ' + x.name).join(', '))}</span></div><span class="mut small">cost ${usd(r.unit_cost)} each</span></div>`).join('') || '<p class="empty">Nothing made yet today.</p>'}</div>`;
}
acts.pn_tab = el => { ptab = el.dataset.v; render(); };

// ---------- recipes ----------
function vRecipes() {
  const G = goods();
  return `<div class="list">${G.map(m => { const r = recipeOf(m), c = r ? unitCost(r) : null; return `<button class="li" data-act="pn_recipe" data-id="${m.id}"><div class="grow"><b>${esc(m.name)}</b><br><span class="mut small">${r ? `One batch makes ${fmtQ(r.yield)} · uses ${esc(r.inputs.map(x => { const s = S.get('stock_items', x.stock_item_id); return s ? fmtQ(x.qty) + ' ' + s.unit + ' ' + s.name : ''; }).join(', '))}` : 'No recipe yet. Tap to add one.'}</span></div>${c != null ? `<span class="small">costs ${usd(c)} · sells ${money(m.price, m.currency)}</span>` : ''}</button>`; }).join('') || '<p class="empty">Add your products first (Settings → Products).</p>'}</div>`;
}
// Materials cost of one finished piece, in US$.
const unitCost = r => r2(r.inputs.reduce((a, x) => a + Number(x.qty) * costUsd(S.get('stock_items', x.stock_item_id)), 0) / Number(r.yield) * 100) / 100;
acts.pn_recipe = el => {
  const m = S.get('menu_items', el.dataset.id), r = m.production || { yield: '', inputs: [] }, MT = materials();
  if (!MT.length) return toast('Add your materials first (Production → Materials)');
  const rows = [...r.inputs, ...Array(Math.max(2, 6 - r.inputs.length)).fill({})].slice(0, 8);
  openModal(`${mhead('Recipe · ' + esc(m.name))}
    <label class="f" style="max-width:280px">One batch makes how many ${esc((S.get('stock_items', m.stock_item_id) || {}).unit || 'pieces')}<input id="rc-yield" type="number" min="0" inputmode="decimal" value="${r.yield}" autofocus></label>
    <h3>Materials for one batch</h3>
    ${rows.map((x, i) => `<div class="row" style="margin-bottom:8px"><select id="rc-m${i}"><option value="">—</option>${MT.map(s => `<option value="${s.id}" ${x.stock_item_id === s.id ? 'selected' : ''}>${esc(s.name)} (${esc(s.unit)})</option>`).join('')}</select><input id="rc-q${i}" type="number" inputmode="decimal" min="0" step="0.001" placeholder="How much" value="${x.qty ?? ''}" style="max-width:140px"></div>`).join('')}
    <button class="btn pri block lg" data-act="pn_recsave" data-id="${m.id}" data-n="${rows.length}">Save recipe</button>`);
};
acts.pn_recsave = el => {
  const m = S.get('menu_items', el.dataset.id), y = parseFloat($('#rc-yield').value), inputs = [];
  for (let i = 0; i < Number(el.dataset.n); i++) { const id = $('#rc-m' + i).value, q = parseFloat($('#rc-q' + i).value); if (id && q > 0) inputs.push({ stock_item_id: id, qty: q }); }
  if (!(y > 0)) return toast('How many does one batch make?');
  if (!inputs.length) return toast('Add at least one material');
  m.production = { yield: y, inputs }; S.save('menu_items', m);
  M.log('Changed a recipe', `${m.name} · makes ${y}`); closeModal(); render(); toast('Recipe saved');
};

// ---------- materials ----------
function vMaterials() {
  const MT = materials();
  return `<div class="row" style="justify-content:flex-end;margin-bottom:10px"><button class="btn" style="flex:none" data-act="pn_mat">+ Material</button></div>
    <div class="list">${MT.map(s => { const n = onHand(s.id), low = Number(s.reorder_level) > 0 && n <= Number(s.reorder_level); return `<div class="li"><div class="grow"><b>${esc(s.name)}</b>${low ? ' <span class="tag red">low</span>' : ''}<br><span class="mut small">${s.cost != null ? 'cost ' + money(s.cost, s.cost_currency) + ' a ' + esc(s.unit) : 'no cost yet'}</span></div><b class="num" id="mat-${s.id}">${fmtQ(n)} ${esc(s.unit)}</b><button class="btn sm go" data-act="sk_mv" data-id="${s.id}" data-v="purchase">Received</button></div>`; }).join('') || '<p class="empty">No materials yet: add flour, sugar, yeast, sachet rolls…</p>'}</div>`;
}
acts.pn_mat = () => openModal(`${mhead('New material')}
  <div class="grid2"><label class="f">Name<input id="mt-name" placeholder="Flour, sugar, sachet roll…" autofocus></label><label class="f">Counted in<input id="mt-unit" list="mt-units" placeholder="kg, bag, roll"><datalist id="mt-units">${['kg', 'bag', 'roll', 'litre', 'piece', 'carton', 'gallon'].map(u => `<option value="${u}">`).join('')}</datalist></label>
  <label class="f">Cost of one (US$)<input id="mt-cost" type="number" inputmode="decimal" min="0" step="0.01"></label><label class="f">How much you have now<input id="mt-qty" type="number" inputmode="decimal" min="0"></label>
  <label class="f">Warn me when it gets down to<input id="mt-low" type="number" inputmode="decimal" min="0"></label></div>
  <button class="btn pri block lg" data-act="pn_matsave">Save</button>`);
acts.pn_matsave = () => {
  const name = $('#mt-name').value.trim(); if (!name) return toast('Write the name');
  const c = $('#mt-cost').value, q = parseFloat($('#mt-qty').value) || 0;
  const s = S.save('stock_items', { name, unit: $('#mt-unit').value.trim() || 'kg', cost: c === '' ? null : Number(c), cost_currency: 'USD', reorder_level: parseFloat($('#mt-low').value) || 0, active: true });
  if (q > 0) S.save('stock_moves', { stock_item_id: s.id, kind: 'count', qty: q, ref: 'Opening stock', by_name: A.user.name, at: nowIso() });
  M.log('Added a material', name); closeModal(); render();
};

// ---------- record production ----------
acts.pn_make = () => {
  const G = goods().filter(recipeOf);
  if (!G.length) return toast('Add a recipe first (Production → Recipes)');
  const pick = $('#pm-item') ? $('#pm-item').value : G[0].id, m = S.get('menu_items', pick) || G[0], r = recipeOf(m), b = parseFloat(($('#pm-b') || {}).value) || 1;
  const need = r.inputs.map(x => { const s = S.get('stock_items', x.stock_item_id) || {}; return { s, need: x.qty * b, have: onHand(s.id) }; });
  openModal(`${mhead('Record production')}
    <div class="grid2"><label class="f">What did you make<select id="pm-item">${G.map(x => `<option value="${x.id}" ${x.id === m.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
    <label class="f">How many batches<input id="pm-b" type="number" inputmode="decimal" min="0" step="0.5" value="${b}"></label></div>
    <button class="btn sm" data-act="pn_make" style="margin-bottom:10px">Work out the materials</button>
    <table class="small" style="margin-bottom:12px"><thead><tr><th>Material</th><th class="n">Needed</th><th class="n">In stock</th></tr></thead><tbody>${need.map(x => `<tr><td>${esc(x.s.name || '?')}</td><td class="n">${fmtQ(x.need)} ${esc(x.s.unit || '')}</td><td class="n" style="${x.have < x.need ? 'color:var(--red-d);font-weight:700' : ''}">${fmtQ(x.have)}</td></tr>`).join('')}</tbody></table>
    <label class="f">How many came out good (expected ${fmtQ(r.yield * b)})<input id="pm-good" type="number" inputmode="decimal" min="0" value="${r.yield * b}"></label>
    <p class="mut small">Each one costs about ${usd(unitCost(r))} in materials.</p>
    <button class="btn go block lg" data-act="pn_makego" data-id="${m.id}">Save production</button>`);
  $('#pm-item').addEventListener('change', () => acts.pn_make());
};
acts.pn_makego = el => {
  const m = S.get('menu_items', el.dataset.id), r = recipeOf(m), b = parseFloat($('#pm-b').value), good = parseFloat($('#pm-good').value);
  if (!(b > 0)) return toast('How many batches?');
  if (!(good >= 0)) return toast('How many came out good?');
  const now = nowIso(), mats = [];
  for (const x of r.inputs) {
    const s = S.get('stock_items', x.stock_item_id), q = Math.round(x.qty * b * 1000) / 1000;
    if (onHand(s.id) + 1e-9 < q) return toast(`Not enough ${s.name}: you need ${fmtQ(q)} ${s.unit} and have ${fmtQ(onHand(s.id))}. Record what was received first.`);
    mats.push({ s, q });
  }
  const total = mats.reduce((a, x) => a + x.q * costUsd(x.s), 0), uc = good > 0 ? r2(total / good) : 0;
  for (const x of mats) S.save('stock_moves', { stock_item_id: x.s.id, kind: 'make', qty: x.q, ref: 'Used to make ' + m.name, by_name: A.user.name, at: now });
  const fs = S.get('stock_items', m.stock_item_id);
  if (good > 0) S.save('stock_moves', { stock_item_id: fs.id, kind: 'made', qty: good, cost: uc, ref: 'Made', by_name: A.user.name, at: now });
  if (good > 0 && total > 0) { fs.cost = uc; fs.cost_currency = 'USD'; S.save('stock_items', fs); }
  S.save('production_runs', { item_id: m.id, name: m.name, batches: b, qty_expected: r.yield * b, qty_made: good, unit_cost: uc, materials: mats.map(x => ({ name: x.s.name, unit: x.s.unit, qty: x.q })), day: M.today(), by_name: A.user.name, at: now });
  M.log('Production', `${m.name} · ${fmtQ(good)} made from ${fmtQ(b)} batch(es)`);
  closeModal(); ptab = 'make'; render(); toast(`${fmtQ(good)} ${m.name} added to stock`);
};
acts.pn_spoil = () => {
  const G = goods();
  openModal(`${mhead('Spoiled or left over')}<p class="mut" style="margin-top:0">Old bread, burst sachets, broken bottles: take them out of stock so the count stays right.</p>
    <div class="grid2"><label class="f">What<select id="sp-item">${G.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label><label class="f">How many<input id="sp-q" type="number" inputmode="decimal" min="0" autofocus></label>
    <label class="f">Why<input id="sp-why" placeholder="Old, burnt, burst…"></label></div><button class="btn pri block lg" data-act="pn_spoilgo">Save</button>`);
};
acts.pn_spoilgo = () => {
  const m = S.get('menu_items', $('#sp-item').value), q = parseFloat($('#sp-q').value); if (!(q > 0)) return toast('How many?');
  S.save('stock_moves', { stock_item_id: m.stock_item_id, kind: 'waste', qty: q, ref: $('#sp-why').value.trim() || 'Spoiled', by_name: A.user.name, at: nowIso() });
  M.log('Spoiled goods', `${m.name} · ${fmtQ(q)}`); closeModal(); render(); toast('Saved');
};

// =====================================================================
// Distributors: they take goods on credit (load out), bring back what did not sell, and pay later.
// =====================================================================
export const distributors = () => S.all('customers', c => c.distributor).sort((a, b) => a.name.localeCompare(b.name));
const dPrice = m => m.wholesale_price != null && m.wholesale_price !== '' ? Number(m.wholesale_price) : Number(m.price);
const toU = (a, c) => Number(a) / (c === 'LRD' ? M.rate() : 1);
function loadedToday(c) {
  const d = M.today(), de = M.settings().dayEnd;
  const os = S.all('orders', o => o.customer_id === c.id && o.place === 'Distributor' && o.status === 'paid' && dayKey(o.closed_at, de) === d);
  const ls = os.flatMap(o => M.orderLines(o.id).filter(l => !l.void));
  return { out: ls.filter(l => l.qty > 0).reduce((a, l) => a + Number(l.qty), 0), back: -ls.filter(l => l.qty < 0).reduce((a, l) => a + Number(l.qty), 0) };
}
export function vDistributors() {
  const D = distributors(), owed = D.reduce((a, c) => a + Math.max(0, accountOf(c).bal), 0);
  return `<div class="page-h"><div><h1>Distributors</h1><span class="mut small">${D.length} distributors · they owe ${usd(owed)}</span></div><button class="btn pri" data-act="ds_new">+ Distributor</button></div>
    <div class="list">${D.map(c => { const a = accountOf(c), t = loadedToday(c), over = Number(c.credit_limit) > 0 && a.bal > Number(c.credit_limit); return `<div class="li" style="flex-wrap:wrap"><div class="grow"><b>${esc(c.name)}</b>${c.route ? ' · ' + esc(c.route) : ''}${over ? ' <span class="tag red">over limit</span>' : ''}<br><span class="mut small">${esc(c.phone || '')} · limit ${Number(c.credit_limit) ? usd(c.credit_limit) : 'none'} · today: took ${fmtQ(t.out)}, brought back ${fmtQ(t.back)}</span></div>
      <b class="num" id="ds-owe-${c.id}" style="font-size:18px">${usd(a.bal)}</b>
      <div class="row" style="flex:none;gap:6px"><button class="btn sm pri" data-act="ds_load" data-id="${c.id}" data-v="out">Load out</button><button class="btn sm" data-act="ds_load" data-id="${c.id}" data-v="back">Brought back</button><button class="btn sm go" data-act="ac_pay" data-id="${c.id}">Paid</button></div></div>`; }).join('') || '<p class="empty">Add the people who sell your goods on credit.</p>'}</div>`;
}
acts.ds_new = () => openModal(`${mhead('New distributor')}
  <div class="grid2"><label class="f">Name<input id="ds-name" autofocus></label><label class="f">Phone<input id="ds-phone" type="tel"></label>
  <label class="f">Area or route<input id="ds-route" placeholder="Red Light, Duala…"></label><label class="f">Credit limit (US$)<input id="ds-lim" type="number" min="0" inputmode="decimal"></label></div>
  <button class="btn pri block lg" data-act="ds_save">Save</button>`);
acts.ds_save = () => {
  const name = $('#ds-name').value.trim(); if (!name) return toast('Write the name');
  S.save('customers', { name, phone: $('#ds-phone').value.trim() || null, route: $('#ds-route').value.trim() || null, credit_limit: parseFloat($('#ds-lim').value) || 0, distributor: true });
  M.log('Added a distributor', name); closeModal(); render();
};
acts.ds_load = el => {
  const c = S.get('customers', el.dataset.id), back = el.dataset.v === 'back', G = goods();
  openModal(`${mhead((back ? 'Brought back by ' : 'Load out for ') + esc(c.name))}
    <p class="mut" style="margin-top:0">${back ? 'What did not sell comes back into stock and comes off what they owe.' : 'They take these on credit at the distributor price.'}</p>
    <table><tbody>${G.map((m, i) => `<tr><td>${esc(m.name)}<br><span class="mut small">${money(dPrice(m), m.currency)} each${back ? '' : ' · ' + fmtQ(onHand(m.stock_item_id)) + ' in stock'}</span></td><td class="n"><input id="dl-${i}" data-id="${m.id}" type="number" inputmode="numeric" min="0" style="width:100px;text-align:right"></td></tr>`).join('')}</tbody></table>
    <button class="btn ${back ? '' : 'go'} block lg" style="margin-top:12px" data-act="ds_loadgo" data-id="${c.id}" data-v="${el.dataset.v}">${back ? 'Take back' : 'Load out on credit'}</button>`);
};
acts.ds_loadgo = async el => {
  const c = S.get('customers', el.dataset.id), back = el.dataset.v === 'back', L = [];
  document.querySelectorAll('[id^=dl-]').forEach(i => { const q = parseFloat(i.value); if (q > 0) L.push({ m: S.get('menu_items', i.dataset.id), q }); });
  if (!L.length) return toast('Write how many');
  for (const x of L) if (!back && onHand(x.m.stock_item_id) + 1e-9 < x.q) return toast(`Only ${fmtQ(onHand(x.m.stock_item_id))} ${x.m.name} in stock`);
  const totU = L.reduce((a, x) => a + toU(dPrice(x.m) * x.q, x.m.currency), 0);
  if (!back && Number(c.credit_limit) > 0 && accountOf(c).bal + totU > Number(c.credit_limit) + 0.005) {
    const ok = await approve(`${c.name} would owe ${usd(accountOf(c).bal + totU)}, over their limit of ${usd(c.credit_limit)}.`); if (!ok) return;
  }
  const now = nowIso(), sign = back ? -1 : 1;
  const o = S.save('orders', { number: M.nextNumber(), status: 'open', table_id: null, table_label: (back ? 'Returned by ' : 'Load out · ') + c.name, place: 'Distributor', customer_id: c.id, server_id: null, server_name: '', discount_pct: 0, service_pct: 0, tax_pct: 0, rate: M.rate(), total_usd: 0, total_lrd: 0, opened_at: now, returns: back || null });
  for (const x of L) S.save('order_items', { order_id: o.id, item_id: x.m.id, name: x.m.name, qty: sign * x.q, price: dPrice(x.m), currency: x.m.currency, area: x.m.area, station: 'none', options: [], note: '', sent_qty: 0, void: false });
  const t = M.refreshTotals(o);
  S.save('payments', { order_id: o.id, customer_id: c.id, method: 'Account', currency: 'USD', amount: r2(t.usd), rate: M.rate(), received_by: A.user.name, received_at: now, receipt_no: o.number, ref: back ? 'Returned goods' : 'Load out' });
  o.status = 'paid'; o.closed_at = now; S.save('orders', o);
  if (back) for (const x of L) S.save('stock_moves', { stock_item_id: x.m.stock_item_id, kind: 'return', qty: x.q, order_id: o.id, ref: o.number, by_name: A.user.name, at: now });
  else stockForOrder(o, -1);
  M.log(back ? 'Distributor brought back goods' : 'Distributor load out', `${c.name} · ${L.map(x => fmtQ(x.q) + ' ' + x.m.name).join(', ')} · ${usd(Math.abs(t.usd))}`);
  closeModal(); render(); toast(`${back ? 'Taken back' : 'Loaded'} · ${c.name} now owes ${usd(accountOf(c).bal)}`);
};
