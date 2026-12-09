// Checks: three ways to catch money and goods that go missing.
//  1. Mobile money: paste the Orange Money / MTN MoMo messages from the business phone; the app finds each
//     mobile money sale in them (by transaction ID, then by amount) and lists sales with no money, money with
//     no sale, and transaction IDs used on two sales (an old message shown again).
//  2. Missing stock: count many items at once without seeing what the app expects, then see what is missing
//     and what it cost.
//  3. Expiring: batches that will not sell before they expire get a discount suggestion (never below cost),
//     expired ones can be written off.
// Everything works offline from the records on this device. Managers and the owner only.
import * as S from '../store.js';
import * as M from '../model.js';
import * as MOD from '../modules.js';
import { $, esc, usd, lrd, money, nowIso, toast, dayKey, dtm, LOCAL } from '../util.js';
import { A, acts, inputs, render, openModal, closeModal, mhead, ask } from '../ui.js';
import { onHand, expiringSoon, unitCostUsd } from './stock.js';
import { sendMenu } from '../send.js';

const WALLETS = ['Orange Money', 'MTN MoMo'];
const addD = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const fmtD = d => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtQ = n => (Math.round(n * 100) / 100).toLocaleString('en-US');
const r2 = v => Math.round(v * 100) / 100;
const normRef = r => String(r || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const pUsd = p => M.payUsd(p);

let tab = 'momo';
export function vChecks() {
  const tabs = [['momo', 'Mobile money'], ['stock', 'Missing stock'], ...(MOD.has('expiry') ? [['expiry', 'Expiring']] : [])];
  if (A.tab && tabs.some(t => t[0] === A.tab)) { tab = A.tab; A.tab = null; }
  if (!tabs.some(t => t[0] === tab)) tab = 'momo';
  return `<div class="page-h"><div><h1>Checks</h1><span class="mut small">Catch missing mobile money, missing stock, and goods about to expire</span></div></div>
    <div class="chips" style="margin-bottom:14px">${tabs.map(([k, l]) => `<button class="chip${tab === k ? ' on' : ''}" data-act="ck_tab" data-v="${k}">${l}</button>`).join('')}</div>
    ${tab === 'stock' ? vStockCheck() : tab === 'expiry' ? vExpiry() : vMomo()}`;
}
acts.ck_tab = el => { tab = el.dataset.v; render(); };

// =====================================================================
// 1. Mobile money check
// =====================================================================
// Mobile money received on these days (sales, deposits, debts paid): money in only, not change sent.
export const momoPays = D => { const st = M.settings(), set = new Set(D); return S.all('payments', p => WALLETS.includes(p.method) && !p.void && Number(p.amount) > 0 && set.has(dayKey(p.received_at, st.dayEnd))).sort((a, b) => a.received_at.localeCompare(b.received_at)); };

// The same transaction ID on two different sales: someone showed an old payment message again.
export function dupRefs(days = 30) {
  const since = new Date(Date.now() - days * 86400000).toISOString(), by = {};
  for (const p of S.all('payments', p => WALLETS.includes(p.method) && !p.void && Number(p.amount) > 0 && p.received_at >= since)) {
    const k = normRef(p.ref); if (k.length < 4) continue;
    (by[k] = by[k] || []).push(p);
  }
  return Object.entries(by).filter(([, L]) => new Set(L.map(p => p.order_id || p.receipt_no || p.id)).size > 1).map(([ref, L]) => ({ ref: L[0].ref, pays: L }));
}

// Payment messages pasted from the phone → [{amount, currency, ref, wallet, text}]. Messages about money
// sent out (transfers, withdrawals) are left out.
export function parseMessages(text) {
  const raw = String(text || '').replace(/\r/g, '').trim(); if (!raw) return [];
  const parts = /\n\s*\n/.test(raw) ? raw.split(/\n\s*\n/) : raw.split('\n');
  const out = [];
  for (const t0 of parts) {
    const t = t0.trim(); if (!t) continue;
    if (/\b(you have sent|sent to|transferred to|paid to|withdraw|cash out|vous avez envoy)/i.test(t) && !/receiv|reçu|credited/i.test(t)) continue;
    const m = t.match(/(US\$|USD|L\$|LRD|LD|\$)\s?([\d,]+(?:\.\d{1,2})?)/i) || t.match(/([\d,]+(?:\.\d{1,2})?)\s?(USD|LRD|LD)\b/i);
    if (!m) continue;
    const [cur, num] = /^[\d,.]/.test(m[1]) ? [m[2], m[1]] : [m[1], m[2]];
    const amount = Number(String(num).replace(/,/g, '')); if (!(amount > 0)) continue;
    const currency = /^(L\$|LRD|LD)$/i.test(cur) ? 'LRD' : 'USD';
    let ref = (t.match(/(?:trans(?:action)?\.?\s*(?:id|ref|no\.?)?|txn\s*(?:id)?|ref(?:erence)?(?:\s*no\.?)?|financial transaction id|id)\s*[:#.]?\s*([A-Za-z0-9][A-Za-z0-9.\-]{4,})/i) || [])[1] || '';
    if (!ref) ref = (t.match(/\b(?=[A-Za-z0-9.]*\d)(?=[A-Za-z0-9.]*[A-Za-z])[A-Za-z0-9.]{8,}\b/) || [])[0] || '';
    const wallet = /orange/i.test(t) ? 'Orange Money' : /mtn|momo/i.test(t) ? 'MTN MoMo' : '';
    out.push({ amount, currency, ref: ref.replace(/[.\-]+$/, ''), wallet, text: t.slice(0, 160) });
  }
  return out;
}

// Match sales with messages: same transaction ID first, then same amount and money (same wallet when known).
export function matchMoney(pays, msgs, marks = {}) {
  const used = new Set(), res = new Map();
  const refOk = (a, b) => { const x = normRef(a), y = normRef(b); return x.length >= 4 && y.length >= 4 && (x === y || (Math.min(x.length, y.length) >= 6 && (x.includes(y) || y.includes(x)))); };
  for (const p of pays) {
    const i = msgs.findIndex((m, k) => !used.has(k) && refOk(m.ref, p.ref));
    if (i >= 0) { used.add(i); res.set(p.id, { status: 'seen', how: 'id', msg: msgs[i] }); }
  }
  for (const p of pays) {
    if (res.has(p.id)) continue;
    const i = msgs.findIndex((m, k) => !used.has(k) && m.currency === p.currency && Math.abs(m.amount - Number(p.amount)) < 0.005 && (!m.wallet || m.wallet === p.method));
    if (i >= 0) { used.add(i); res.set(p.id, { status: 'seen', how: 'amount', msg: msgs[i] }); }
  }
  const lines = pays.map(p => { const mk = marks[p.id]; if (mk) return { p, status: mk, how: 'hand' }; const r = res.get(p.id); return r ? { p, ...r } : { p, status: msgs.length ? 'missing' : 'open' }; });
  return { lines, extra: msgs.filter((m, k) => !used.has(k)) };
}

// The newest saved check that covers a day.
export const checkFor = d => S.all('momo_checks', c => String(c.day).slice(0, 10) <= d && String(c.day_to || c.day).slice(0, 10) >= d).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] || null;
// For Today: mobile money not checked yesterday, and sales still missing in recent checks.
export function momoAlerts() {
  const out = [], y = addD(M.today(), -1);
  const dup = dupRefs(7);
  if (dup.length) out.push({ kind: 'bad', title: `Same transaction ID on ${dup.length === 1 ? 'two sales' : 'two sales, ' + dup.length + ' times'}`, body: dup.slice(0, 2).map(d => `${d.ref}: ${d.pays.map(p => p.receipt_no || '').join(' and ')}`).join(', ') + '. Check the money really came.', go: 'checks', tab: 'momo' });
  const miss = S.all('momo_checks', c => Number(c.missing) > 0 && String(c.day).slice(0, 10) >= addD(M.today(), -7));
  if (miss.length) { const c = miss.sort((a, b) => String(b.at).localeCompare(String(a.at)))[0]; out.push({ kind: 'bad', title: `Mobile money missing: ${c.missing} sale${c.missing === 1 ? '' : 's'}, ${usd(c.missing_usd)}`, body: `In the check of ${fmtD(String(c.day).slice(0, 10))} the money for ${c.missing === 1 ? 'one sale was' : c.missing + ' sales were'} not in the phone messages.`, go: 'checks', tab: 'momo' }); }
  else if (momoPays([y]).length && !checkFor(y)) out.push({ kind: 'info', title: "Check yesterday's mobile money", body: `${momoPays([y]).length} Orange Money / MTN MoMo payments. Paste the phone messages to be sure the money came.`, go: 'checks', tab: 'momo' });
  return out;
}

let mDay = null, mText = '', mMsgs = null, marks = {};
function vMomo() {
  const d = mDay || M.today(), pays = momoPays([d]), saved = checkFor(d);
  const savedMap = new Map(((saved && saved.lines) || []).map(l => [l.payment_id, l]));
  // with no paste yet, show what the last saved check said
  const base = mMsgs ? matchMoney(pays, mMsgs, marks) : { lines: pays.map(p => marks[p.id] ? { p, status: marks[p.id], how: 'hand' } : savedMap.get(p.id) ? { p, ...savedMap.get(p.id) } : { p, status: 'open' }), extra: (saved && !mMsgs ? saved.extra : []) || [] };
  const L = base.lines, miss = L.filter(l => l.status === 'missing'), seen = L.filter(l => l.status === 'seen'), open = L.filter(l => l.status === 'open');
  const dup = dupRefs(30), dupIds = new Set(dup.flatMap(x => x.pays.map(p => p.id)));
  const tot = w => { const a = { USD: 0, LRD: 0 }; for (const l of L) if (l.p.method === w) a[l.p.currency] += Number(l.p.amount); return a; };
  const mtot = w => { const a = { USD: 0, LRD: 0 }; for (const m of mMsgs || []) if (!m.wallet || m.wallet === w) a[m.currency] += m.amount; return a; };
  const days = [0, -1, -2, -3, -4, -5, -6].map(n => addD(M.today(), n));
  const row = l => `<div class="li ck-${l.status}"><div class="grow"><b>${money(l.p.amount, l.p.currency)}</b> · ${esc(l.p.method)} <span class="mut small">${new Date(l.p.received_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · ${esc(l.p.receipt_no || '')} · by ${esc(l.p.received_by || '')}</span><br>
      <span class="small">ID <b>${esc(l.p.ref || '—')}</b>${dupIds.has(l.p.id) ? ' <span class="tag red">ID used twice</span>' : ''}${l.status === 'seen' ? ` <span class="tag green">✓ found${l.how === 'amount' ? ' by amount' : l.how === 'hand' ? ' (ticked)' : ''}</span>` : l.status === 'missing' ? ' <span class="tag red">not in the messages</span>' : ''}</span></div>
      <button class="btn sm ${l.status === 'seen' ? 'go' : ''}" data-act="mc_mark" data-id="${l.p.id}" data-v="seen" aria-label="Money came">✓</button><button class="btn sm ${l.status === 'missing' ? 'danger' : ''}" data-act="mc_mark" data-id="${l.p.id}" data-v="missing" aria-label="Money did not come">✗</button></div>`;
  return `${dup.length ? `<div class="warnbox" id="mc-dup"><b>The same transaction ID was used on two sales.</b> Someone may have shown an old payment message. ${dup.map(x => `ID <b>${esc(x.ref)}</b>: ${x.pays.map(p => `${esc(p.receipt_no || '')} ${money(p.amount, p.currency)} by ${esc(p.received_by || '')}`).join(' and ')}`).join(' · ')}</div>` : ''}
    <div class="chips" style="margin-bottom:12px;flex-wrap:wrap">${days.map(x => `<button class="chip${x === d ? ' on' : ''}" data-act="mc_day" data-v="${x}">${x === M.today() ? 'Today' : x === addD(M.today(), -1) ? 'Yesterday' : fmtD(x)}</button>`).join('')}</div>
    <div class="cards3" style="margin-bottom:12px" id="mc-tiles">
      <div class="card"><small class="mut">Mobile money sales</small><div class="big num">${pays.length}</div><span class="mut small">${WALLETS.map(w => { const t = tot(w); return `${w.split(' ')[0]}: ${[t.USD ? usd(t.USD) : '', t.LRD ? lrd(t.LRD) : ''].filter(Boolean).join(' + ') || '—'}`; }).join(' · ')}</span></div>
      <div class="card"><small class="mut">Found in the phone</small><div class="big num" style="color:var(--pay)">${seen.length}</div>${mMsgs ? `<span class="mut small">${mMsgs.length} message${mMsgs.length === 1 ? '' : 's'} read</span>` : ''}</div>
      <div class="card"><small class="mut">Money not found</small><div class="big num ${miss.length ? 'out' : ''}">${miss.length}</div><span class="mut small">${usd(miss.reduce((a, l) => a + pUsd(l.p), 0))}</span></div></div>
    <div class="card" style="margin-bottom:12px"><h2 style="margin-top:0">Paste the payment messages</h2>
      <p class="mut small" style="margin-top:0">On the business phone, open the Orange Money and MTN MoMo messages for ${fmtD(d)}, copy them (or the statement) and paste them here. Leave a blank line between messages. The app finds each sale by its transaction ID, then by amount.</p>
      <textarea id="mc-text" rows="5" data-in="mc_text" placeholder="You have received L$1,500.00 from 0777123456. Trans ID: PP231209.1012.A12345 …">${esc(mText)}</textarea>
      <div class="row" style="margin-top:8px"><button class="btn pri" data-act="mc_run">Check</button>${mMsgs ? '<button class="btn" data-act="mc_clear">Clear</button>' : ''}</div></div>
    ${miss.length ? `<h2>Money not found (${miss.length})</h2><p class="mut small" style="margin-top:0">Ask who took these sales for the payment message. If the money never came, the customer still owes it.</p><div class="list" id="mc-miss" style="margin-bottom:14px">${miss.map(row).join('')}</div>` : ''}
    ${base.extra && base.extra.length ? `<h2>Money with no sale (${base.extra.length})</h2><p class="mut small" style="margin-top:0">Money came in, but no sale used this transaction ID. It may be a sale rung up as cash, or a debt paid.</p><div class="list" id="mc-extra" style="margin-bottom:14px">${base.extra.map(m => `<div class="li"><div class="grow"><b>${money(m.amount, m.currency)}</b>${m.wallet ? ' · ' + esc(m.wallet) : ''} · ID ${esc(m.ref || '—')}<br><span class="mut small">${esc(m.text)}</span></div></div>`).join('')}</div>` : ''}
    <h2>${open.length && !mMsgs ? 'Sales to check' : 'All mobile money sales'} (${L.length})</h2><p class="mut small" style="margin-top:0">No messages to paste? Look in the phone and tap ✓ when the money is there, ✗ when it is not.</p>
    <div class="list" id="mc-all">${L.map(row).join('') || '<p class="empty">No Orange Money or MTN MoMo payments on this day.</p>'}</div>
    ${L.length ? `<button class="btn go block lg" style="margin-top:12px" data-act="mc_save">Save this check</button>` : ''}
    ${saved ? `<p class="mut small" style="margin-top:10px">Last checked ${dtm(saved.at)} by ${esc(saved.by_name || '')}: ${saved.seen} found, ${saved.missing} not found.</p>` : ''}`;
}
acts.mc_day = el => { mDay = el.dataset.v; mMsgs = null; mText = ''; marks = {}; render(); };
inputs.mc_text = el => { mText = el.value; };
acts.mc_run = () => {
  mText = ($('#mc-text') || {}).value || mText;
  const msgs = parseMessages(mText);
  if (!msgs.length) return toast('No payment found in the text. Paste the Orange Money or MTN MoMo messages.');
  mMsgs = msgs; render();
};
acts.mc_clear = () => { mMsgs = null; mText = ''; marks = {}; render(); };
acts.mc_mark = el => { const id = el.dataset.id; marks[id] = marks[id] === el.dataset.v ? undefined : el.dataset.v; if (!marks[id]) delete marks[id]; render(); };
acts.mc_save = () => {
  const d = mDay || M.today(), pays = momoPays([d]), saved = checkFor(d);
  const savedMap = new Map(((saved && saved.lines) || []).map(l => [l.payment_id, l]));
  const res = mMsgs ? matchMoney(pays, mMsgs, marks) : { lines: pays.map(p => marks[p.id] ? { p, status: marks[p.id], how: 'hand' } : savedMap.get(p.id) ? { p, ...savedMap.get(p.id) } : { p, status: 'open' }), extra: [] };
  const lines = res.lines.map(l => ({ payment_id: l.p.id, status: l.status, how: l.how || null, ref: l.p.ref || null, amount: Number(l.p.amount), currency: l.p.currency, receipt_no: l.p.receipt_no || null, by: l.p.received_by || null }));
  const miss = res.lines.filter(l => l.status === 'missing');
  const row = S.save('momo_checks', { ...(saved && String(saved.day).slice(0, 10) === d && String(saved.day_to || saved.day).slice(0, 10) === d ? { id: saved.id, created_at: saved.created_at } : {}), day: d, day_to: d, lines, extra: res.extra.map(m => ({ amount: m.amount, currency: m.currency, ref: m.ref, wallet: m.wallet, text: m.text })),
    seen: res.lines.filter(l => l.status === 'seen').length, missing: miss.length, missing_usd: r2(miss.reduce((a, l) => a + pUsd(l.p), 0)), by_name: A.user.name, at: nowIso() });
  M.log('Checked mobile money', `${fmtD(d)} · ${row.seen} found · ${row.missing} not found${row.missing ? ' · ' + usd(row.missing_usd) : ''}`);
  marks = {}; toast(row.missing ? `Saved. ${row.missing} payment${row.missing === 1 ? '' : 's'} not found` : 'Saved. All the money is there'); render();
};

// =====================================================================
// 2. Missing stock: count many items, see what is missing
// =====================================================================
// Stock items to count (not the ones kept by size and colour: those are counted per size on the product).
const countable = () => {
  const sized = new Set(S.all('menu_items', m => m.variants && m.stock_item_id).map(m => m.stock_item_id));
  return S.all('stock_items', s => s.active !== false && !sized.has(s.id)).sort((a, b) => a.name.localeCompare(b.name));
};
const costUsd = s => s.cost == null ? null : Number(s.cost) / (s.cost_currency === 'LRD' ? M.rate() : 1);
// What was sold of one stock item since a time (sales less returns).
const soldSince = (id, since) => S.all('stock_moves', m => m.stock_item_id === id && m.at >= since && (m.kind === 'sale' || m.kind === 'return')).reduce((a, m) => a + (m.kind === 'sale' ? 1 : -1) * Number(m.qty), 0);

export function stockAlerts() {
  const last = S.all('stock_checks').sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
  if (last && Number(last.missing_usd) > 0.5 && Date.now() - new Date(last.at) < 3 * 86400000)
    return [{ kind: 'bad', title: `Stock check: ${usd(last.missing_usd)} of goods missing`, body: (last.lines || []).filter(l => l.diff < 0).sort((a, b) => (b.cost_usd || 0) * -b.diff - (a.cost_usd || 0) * -a.diff).slice(0, 3).map(l => `${fmtQ(-l.diff)} ${l.name}`).join(', '), go: 'checks', tab: 'stock' }];
  if (last && Date.now() - new Date(last.at) > 30 * 86400000) return [{ kind: 'info', title: 'Count your stock', body: 'The last full count was more than 30 days ago. A count each month shows what goes missing.', go: 'checks', tab: 'stock' }];
  return [];
}

let sMode = 'report', sQ = '', counts = {}, lastSaved = null;
function vStockCheck() {
  if (sMode === 'count') return vCount();
  const since = addD(M.today(), -30), checks = S.all('stock_checks', c => String(c.day).slice(0, 10) >= since).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const by = {};
  for (const c of checks) for (const l of c.lines || []) {
    const x = by[l.stock_item_id] = by[l.stock_item_id] || { name: l.name, unit: l.unit, missing: 0, extra: 0, value: 0 };
    if (l.diff < 0) { x.missing += -l.diff; x.value += -l.diff * (l.cost_usd || 0); } else x.extra += l.diff;
  }
  const items = Object.entries(by).filter(([, x]) => x.missing > 0).map(([id, x]) => ({ id, ...x, sold: soldSince(id, since + 'T00:00:00') })).sort((a, b) => b.value - a.value || b.missing - a.missing);
  const lost = items.reduce((a, x) => a + x.value, 0);
  return `<div class="row" style="margin-bottom:12px;flex-wrap:wrap"><p class="mut small" style="margin:0;flex:1 1 260px">Count what is on the shelf and in the store. The app compares it with what should be there after every sale, delivery and write-off.</p>
      <button class="btn pri" style="flex:none" data-act="sc_start">Count stock now</button></div>
    ${lastSaved ? resultCard(lastSaved) : ''}
    <div class="cards3" style="margin-bottom:12px"><div class="card"><small class="mut">Missing in 30 days</small><div class="big num ${lost > 0.004 ? 'out' : ''}" id="sc-lost">${usd(lost)}</div><span class="mut small">${lrd(lost * M.rate())} at cost</span></div>
      <div class="card"><small class="mut">Counts done</small><div class="big num">${checks.length}</div><span class="mut small">${checks[0] ? 'last ' + dtm(checks[0].at) : 'none yet'}</span></div>
      <div class="card"><small class="mut">Items with some missing</small><div class="big num">${items.length}</div></div></div>
    ${items.length ? `<h2>What went missing (30 days)</h2><div class="card tbl-scroll" id="sc-items"><table><thead><tr><th>Item</th><th class="n">Sold</th><th class="n">Missing</th><th class="n">% of sold</th><th class="n">Cost</th></tr></thead><tbody>
      ${items.map(x => `<tr><td><b>${esc(x.name)}</b></td><td class="n">${fmtQ(x.sold)} ${esc(x.unit || '')}</td><td class="n" style="color:var(--flame-d)"><b>${fmtQ(x.missing)}</b></td><td class="n">${x.sold > 0 ? Math.round(x.missing / x.sold * 100) + '%' : '—'}</td><td class="n">${x.value ? usd(x.value) : '—'}</td></tr>`).join('')}</tbody></table></div>
      <p class="mut small">A few missing here and there can be breakage or counting mistakes. The same item missing count after count, or a high % of what was sold, needs a closer look: who works that shelf, deliveries checked on arrival, sales rung up.</p>` : ''}
    <h2>Counts</h2><div class="list">${checks.map(c => `<div class="li"><div class="grow"><b>${fmtD(String(c.day).slice(0, 10))}</b> · ${(c.lines || []).length} items counted by ${esc(c.by_name || '')}<br><span class="mut small">${(c.lines || []).filter(l => l.diff < 0).length} short · ${(c.lines || []).filter(l => l.diff > 0).length} more than expected</span></div><b class="num ${Number(c.missing_usd) > 0.004 ? 'out' : ''}">${Number(c.missing_usd) > 0.004 ? '−' + usd(c.missing_usd) : 'all there'}</b></div>`).join('') || '<p class="empty">No stock count yet. Tap “Count stock now”.</p>'}</div>`;
}
function vCount() {
  const L = countable().filter(s => !sQ || s.name.toLowerCase().includes(sQ.toLowerCase())), n = Object.keys(counts).length;
  return `<div class="row" style="margin-bottom:12px;flex-wrap:wrap"><button class="btn" style="flex:none" data-act="sc_back">‹ Back</button><input class="search" id="sc-q" placeholder="Find an item" value="${esc(sQ)}" data-in="sc_q" style="flex:1 1 200px"></div>
    <div class="info">Count what you see and type the number. You do not see what the app expects, so the count is honest. Leave empty what you did not count.</div>
    <div class="list" id="sc-list">${L.map(s => `<label class="li"><div class="grow"><b>${esc(s.name)}</b><br><span class="mut small">count in ${esc(s.unit || 'pieces')}</span></div><input type="number" inputmode="decimal" min="0" step="any" data-in="sc_n" data-id="${s.id}" value="${counts[s.id] ?? ''}" style="width:110px;flex:none" aria-label="${esc(s.name)} counted"></label>`).join('') || '<p class="empty">No stock items. Add them in Stock first.</p>'}</div>
    <div class="row" style="margin-top:12px;position:sticky;bottom:0;background:var(--bg);padding:8px 0"><span class="mut small" style="align-self:center" id="sc-n">${n} item${n === 1 ? '' : 's'} counted</span><button class="btn go" style="flex:none" data-act="sc_save" ${n ? '' : 'disabled'}>Save the count</button></div>`;
}
const resultCard = c => {
  const short = (c.lines || []).filter(l => l.diff < 0), more = (c.lines || []).filter(l => l.diff > 0);
  return `<div class="card" id="sc-result" style="margin-bottom:14px"><h2 style="margin-top:0">Count saved: ${short.length ? `${usd(c.missing_usd)} missing` : 'nothing missing'}</h2>
    <table><thead><tr><th>Item</th><th class="n">Should be</th><th class="n">Counted</th><th class="n">Difference</th></tr></thead><tbody>${(c.lines || []).filter(l => l.diff !== 0).map(l => `<tr><td>${esc(l.name)}</td><td class="n">${fmtQ(l.expected)}</td><td class="n">${fmtQ(l.counted)}</td><td class="n" style="color:${l.diff < 0 ? 'var(--flame-d)' : 'var(--pay)'}"><b>${l.diff > 0 ? '+' : ''}${fmtQ(l.diff)}</b>${l.diff < 0 && l.cost_usd ? `<br><span class="small">${usd(-l.diff * l.cost_usd)}</span>` : ''}</td></tr>`).join('') || '<tr><td colspan="4">Everything counted is there.</td></tr>'}</tbody></table>
    ${more.length ? '<p class="mut small">More than expected usually means a delivery or a sale was not entered.</p>' : ''}<p class="mut small">Stock now shows the counted numbers.</p></div>`;
};
acts.sc_start = () => { sMode = 'count'; counts = {}; sQ = ''; lastSaved = null; render(); };
acts.sc_back = () => { sMode = 'report'; render(); };
inputs.sc_q = el => { sQ = el.value; render(); };
inputs.sc_n = el => { const v = el.value.trim(); if (v === '') delete counts[el.dataset.id]; else counts[el.dataset.id] = v; const n = Object.keys(counts).length, t = $('#sc-n'); if (t) t.textContent = n + ' item' + (n === 1 ? '' : 's') + ' counted'; const b = document.querySelector('[data-act=sc_save]'); if (b) b.disabled = !n; };
acts.sc_save = async () => {
  for (const el of document.querySelectorAll('[data-in=sc_n]')) { const v = el.value.trim(); if (v !== '') counts[el.dataset.id] = v; }
  const ids = Object.keys(counts); if (!ids.length) return toast('Type at least one count');
  if (ids.some(id => !(Number(counts[id]) >= 0))) return toast('Counts must be 0 or more');
  const at = nowIso(), lines = [];
  for (const id of ids) {
    const s = S.get('stock_items', id); if (!s) continue;
    const expected = Math.round(onHand(id) * 1000) / 1000, counted = Number(counts[id]), diff = Math.round((counted - expected) * 1000) / 1000;
    if (Math.abs(diff) > 0.0005) S.save('stock_moves', { stock_item_id: id, kind: 'count', qty: diff, ref: `Stock check: counted ${fmtQ(counted)}, expected ${fmtQ(expected)}`, by_name: A.user.name, at });
    lines.push({ stock_item_id: id, name: s.name, unit: s.unit || '', expected, counted, diff, cost_usd: costUsd(s) });
  }
  const missing = r2(lines.filter(l => l.diff < 0).reduce((a, l) => a + -l.diff * (l.cost_usd || 0), 0)), extra = r2(lines.filter(l => l.diff > 0).reduce((a, l) => a + l.diff * (l.cost_usd || 0), 0));
  lastSaved = S.save('stock_checks', { day: M.today(), lines, missing_usd: missing, extra_usd: extra, by_name: A.user.name, at });
  M.log('Counted stock', `${lines.length} items · ${lines.filter(l => l.diff < 0).length} short${missing ? ' · missing ' + usd(missing) : ''}`);
  counts = {}; sMode = 'report'; toast(missing ? 'Saved. ' + usd(missing) + ' missing' : 'Saved'); render();
};

// =====================================================================
// 3. Expiring: discount before it spoils
// =====================================================================
const stepCur = (v, cur) => cur === 'LRD' ? Math.max(LOCAL.step, Math.round(v / LOCAL.step) * LOCAL.step) : Math.round(v * 20) / 20;
// How much to take off, by days left: the closer, the bigger.
export const pctFor = days => days <= 7 ? 30 : days <= 14 ? 20 : days <= 30 ? 15 : 10;
// Each batch about to expire: will it sell in time at today's speed? If not, a price that should move it.
export function expiryPlan() {
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  return expiringSoon().map(b => {
    const mi = S.all('menu_items', m => m.stock_item_id === b.stock_item_id && m.active !== false)[0] || null;
    const perDay = Math.max(0, soldSince(b.stock_item_id, since)) / 30, sellDays = perDay > 0 ? b.qty / perDay : Infinity;
    const x = { ...b, mi, perDay, sellDays: Math.ceil(sellDays) };
    if (b.days < 0) return { ...x, action: 'remove' };
    if (!mi) return { ...x, action: 'nomenu' };
    if (sellDays <= b.days * 0.8) return { ...x, action: 'ok' };
    const was = Number(mi.was_price) || Number(mi.price), pct = pctFor(b.days);
    const c = unitCostUsd(mi), cost = c == null ? null : (mi.currency === 'LRD' ? c * M.rate() : c);
    let price = stepCur(was * (1 - pct / 100), mi.currency), atCost = false;
    if (cost != null && price < cost) { price = stepCur(cost, mi.currency); atCost = true; }
    const off = Math.max(0, Math.round((1 - price / was) * 100));
    const already = !!mi.was_price && Number(mi.price) <= price + 0.001;
    return { ...x, action: already ? 'marked' : 'discount', pct: atCost ? off : pct, was, price, cost, atCost };
  });
}
const isPharm = () => MOD.typeKey() === 'pharmacy';
function vExpiry() {
  const P = expiryPlan(), lim = Number(M.settings().expiryDays) || 90;
  const disc = P.filter(x => x.action === 'discount'), gone = P.filter(x => x.action === 'remove'), okL = P.filter(x => x.action === 'ok' || x.action === 'marked' || x.action === 'nomenu');
  const card = x => `<div class="li"><div class="grow"><b>${esc(x.name)}</b> <span class="mut small">batch ${esc(x.batch)}</span><br><span class="small">${fmtQ(x.qty)} left · expires ${esc(x.expiry)} (${x.days < 0 ? '<b style="color:var(--flame-d)">expired</b>' : x.days + ' days'}) · ${x.perDay > 0 ? `sells about ${fmtQ(x.perDay * 7)} a week` : 'not selling'}</span>
      ${x.action === 'discount' ? `<br><span class="small">Suggestion: <b>${x.atCost ? 'sell at cost' : x.pct + '% off'}</b> → ${money(x.price, x.mi.currency)} <s class="mut">${money(x.was, x.mi.currency)}</s>${x.atCost ? ' <span class="tag gold">at cost, no lower</span>' : ''}${x.cost != null ? ` <span class="mut">(cost ${money(x.cost, x.mi.currency)})</span>` : ''}</span>` : ''}
      ${x.action === 'marked' ? '<br><span class="tag green">on sale now</span>' : x.action === 'ok' ? '<br><span class="tag">will sell in time</span>' : x.action === 'nomenu' ? '<br><span class="mut small">Not on the till: add it as a product to sell it.</span>' : ''}</div>
      ${x.action === 'discount' ? `<button class="btn sm go" data-act="xd_open" data-s="${x.stock_item_id}" data-b="${esc(x.batch)}">Discount</button>` : x.action === 'remove' ? `<button class="btn sm danger" data-act="xd_off" data-s="${x.stock_item_id}" data-b="${esc(x.batch)}">Write off</button>` : ''}</div>`;
  return `<p class="mut small" style="margin-top:0">Batches that expire within ${lim} days. The app looks at how fast each one sells: if it will not sell before it expires, it suggests a discount (bigger the closer it gets, never below what you paid).${isPharm() ? ' For medicine, ask the supplier first if they take it back or swap it.' : ''}</p>
    ${disc.length ? `<h2>Discount these to sell in time (${disc.length})</h2><div class="list" id="xd-disc" style="margin-bottom:14px">${disc.map(card).join('')}</div>` : ''}
    ${gone.length ? `<h2>Expired: take off the shelf (${gone.length})</h2><div class="list" id="xd-gone" style="margin-bottom:14px">${gone.map(card).join('')}</div>` : ''}
    ${okL.length ? `<h2>Watching (${okL.length})</h2><div class="list" style="margin-bottom:14px">${okL.map(card).join('')}</div>` : ''}
    ${!P.length ? '<p class="empty">Nothing expiring soon. Batches with an expiry date show here when they get close.</p>' : ''}
    ${S.all('menu_items', m => m.was_price && m.active !== false).length ? `<button class="btn block" data-act="xd_tell">💬 Tell customers about the sale prices</button>` : ''}`;
}
export function expiryAlerts() {
  if (!MOD.has('expiry')) return [];
  const d = expiryPlan().filter(x => x.action === 'discount');
  return d.length ? [{ kind: 'warn', title: `Discount ${d.length} product${d.length === 1 ? '' : 's'} before ${d.length === 1 ? 'it expires' : 'they expire'}`, body: d.slice(0, 3).map(x => `${x.name} ${x.pct}% off`).join(', ') + '. They will not sell in time at today\'s speed.', go: 'checks', tab: 'expiry' }] : [];
}
const findPlan = (s, b) => expiryPlan().find(x => x.stock_item_id === s && x.batch === b);
acts.xd_open = el => {
  const x = findPlan(el.dataset.s, el.dataset.b); if (!x || !x.mi) return;
  openModal(`${mhead('Discount ' + esc(x.mi.name))}
    <p class="mut" style="margin-top:0">${fmtQ(x.qty)} left, expire in ${x.days} days. At today's speed they need about ${isFinite(x.sellDays) ? x.sellDays : 'many'} days to sell.</p>
    <div class="chips" style="flex-wrap:wrap;margin-bottom:12px">${[10, 15, 20, 30, 40, 50].map(p => `<button class="chip${p === x.pct ? ' on' : ''}" data-act="xd_pct" data-v="${p}" data-was="${x.was}" data-cur="${x.mi.currency}">${p}% off</button>`).join('')}</div>
    <label class="f">Sale price (${x.mi.currency === 'LRD' ? LOCAL.sym : 'US$'})<input id="xd-price" type="number" inputmode="decimal" min="0" step="0.01" value="${x.price}"></label>
    ${x.cost != null ? `<p class="mut small">You paid ${money(x.cost, x.mi.currency)} each. Below that you lose money, but still less than if it expires.</p>` : ''}
    <button class="btn go block lg" data-act="xd_save" data-id="${x.mi.id}" data-was="${x.was}">Put on sale</button>
    <p class="mut small">The till shows the old price crossed out. End the sale any time in Stock → the product.</p>`);
};
acts.xd_pct = el => { $('#xd-price').value = stepCur(Number(el.dataset.was) * (1 - Number(el.dataset.v) / 100), el.dataset.cur); };
acts.xd_save = el => {
  const m = S.get('menu_items', el.dataset.id), p = parseFloat($('#xd-price').value), was = Number(el.dataset.was);
  if (!(p > 0) || p >= was) return toast('The sale price must be lower than ' + money(was, m.currency));
  m.was_price = was; m.price = p; S.save('menu_items', m);
  M.log('Marked down a product', `${m.name} · ${money(was, m.currency)} → ${money(p, m.currency)} · expiring soon`);
  closeModal(); render(); toast('On sale now');
};
acts.xd_off = async el => {
  const x = findPlan(el.dataset.s, el.dataset.b); if (!x) return;
  if (!(await ask('Write off ' + esc(x.name) + '?', `${fmtQ(x.qty)} from batch ${esc(x.batch)} expired on ${esc(x.expiry)}. They leave your stock.`, 'Write off', true))) return;
  S.save('stock_moves', { stock_item_id: x.stock_item_id, kind: 'waste', qty: x.qty, batch: x.batch, expiry: x.expiry, ref: 'Expired', by_name: A.user.name, at: nowIso() });
  M.log('Wrote off stock', `${x.name} · ${fmtQ(x.qty)} · batch ${x.batch} expired`); toast('Written off'); render();
};
acts.xd_tell = () => {
  const L = S.all('menu_items', m => m.was_price && m.active !== false).sort((a, b) => a.name.localeCompare(b.name));
  const msg = `*${M.bizName()}* — on sale now 🏷\n\n` + L.map(m => `• ${m.name}: ${money(m.price, m.currency)} (was ${money(m.was_price, m.currency)})`).join('\n') + `\n\nWhile stock lasts. ${M.settings().address ? 'Come to ' + M.settings().address + '.' : 'Come and get it!'}`;
  sendMenu({ title: 'Sale prices', message: msg, phoneLabel: 'Send to (leave empty to choose in WhatsApp)' });
};
