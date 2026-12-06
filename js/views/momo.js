// Mobile money agent: the e-money float on each Orange and MTN line, the cash in the drawer,
// cash in / cash out for customers, buying or selling float, commission earned, and a balance count.
import * as S from '../store.js';
import * as M from '../model.js';
import { $, esc, usd, lrd, nowIso, toast, ago, dayKey } from '../util.js';
import * as Y from '../sync.js';
import { A, acts, inputs, render, openModal, closeModal, mhead } from '../ui.js';

const NETS = ['Orange', 'MTN'], CURS = ['LRD', 'USD'];
const cm = (a, c) => c === 'LRD' ? lrd(a) : usd(a);
const r2 = v => Math.round(v * 100) / 100;
export const KINDS = {
  cash_in: { label: 'Cash in', note: 'The customer gives you cash; you send them e-money.', cash: 1, float: -1 },
  cash_out: { label: 'Cash out', note: 'The customer sends you e-money; you give them cash.', cash: -1, float: 1 },
  float_buy: { label: 'Buy float', note: 'You give cash to the super-agent or bank and get e-money.', cash: -1, float: 1 },
  float_sell: { label: 'Sell float', note: 'You send e-money to the super-agent and get cash.', cash: 1, float: -1 },
};
const keyF = (n, c) => n + '|' + c, keyC = c => 'Cash|' + c;
const settingsA = () => ({ commIn: 0, commOut: 0, lowLRD: 10000, lowUSD: 50, idOver: 0, ...(M.settings().agent || {}) });

// Balances now: the last count plus every movement after it.
export function balances() {
  const T = S.all('momo_tx').sort((a, b) => a.at.localeCompare(b.at));
  const last = [...T].reverse().find(t => t.kind === 'count');
  const b = {}; for (const n of NETS) for (const c of CURS) b[keyF(n, c)] = 0; for (const c of CURS) b[keyC(c)] = 0;
  if (last) Object.assign(b, last.balances || {});
  for (const t of T) {
    if (last && t.at <= last.at) continue;
    const k = KINDS[t.kind]; if (!k) continue;
    b[keyF(t.network, t.currency)] = r2((b[keyF(t.network, t.currency)] || 0) + k.float * Number(t.amount));
    b[keyC(t.currency)] = r2((b[keyC(t.currency)] || 0) + k.cash * Number(t.amount));
  }
  return { b, last, counted: !!last };
}
// Float lines that are getting low.
export function lowFloat() {
  const { b, counted } = balances(), s = settingsA(); if (!counted) return [];
  const out = [];
  for (const n of NETS) for (const c of CURS) { const v = b[keyF(n, c)], min = Number(c === 'LRD' ? s.lowLRD : s.lowUSD) || 0; if (min > 0 && v < min && (v !== 0 || S.all('momo_tx', t => t.network === n && t.currency === c).length)) out.push({ n, c, v }); }
  for (const c of CURS) { const v = b[keyC(c)], min = Number(c === 'LRD' ? s.lowLRD : s.lowUSD) || 0; if (min > 0 && v < min && S.all('momo_tx', t => t.currency === c).length) out.push({ n: 'Cash', c, v }); }
  return out;
}
export function commission(from) {
  const de = M.settings().dayEnd;
  return S.all('momo_tx', t => dayKey(t.at, de) >= from && KINDS[t.kind]).reduce((a, t) => { a[t.currency] = (a[t.currency] || 0) + Number(t.commission || 0); return a; }, {});
}

let net = 'Orange', cur = 'LRD';
export function vAgent() {
  const { b, last } = balances(), low = new Set(lowFloat().map(x => x.n + '|' + x.c)), today = M.today(), month = today.slice(0, 8) + '01';
  const T = S.all('momo_tx', t => dayKey(t.at, M.settings().dayEnd) === today && KINDS[t.kind]).sort((a, b) => b.at.localeCompare(a.at));
  const cT = commission(today), cMo = commission(month), cTxt = c => [c.LRD ? lrd(c.LRD) : '', c.USD ? usd(c.USD) : ''].filter(Boolean).join(' + ') || '0';
  const tile = (title, k, c) => `<div class="card tile${low.has(k) ? ' hot' : ''}" id="bal-${esc(k.replace('|', '-'))}"><span class="td-lab">${title}</span><b class="num">${cm(b[k] || 0, c)}</b></div>`;
  return `<div class="page-h"><div><h1>Mobile money</h1><span class="mut small">${last ? 'Balances counted ' + ago(last.at) + ', plus every movement since' : 'Count your balances once to start'}</span></div>
    <div class="row" style="flex:none"><button class="btn" data-act="mm_count">Count balances</button></div></div>
    <div class="td-tiles" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));margin-bottom:12px">
      ${NETS.flatMap(n => CURS.map(c => tile(n + ' float ' + (c === 'LRD' ? 'L$' : 'US$'), keyF(n, c), c))).join('')}
      ${CURS.map(c => tile('Cash ' + (c === 'LRD' ? 'L$' : 'US$'), keyC(c), c)).join('')}</div>
    ${low.size ? `<div class="warnbox" style="margin-bottom:12px">Running low: ${[...low].map(k => { const [n, c] = k.split('|'); return esc(n) + ' ' + (c === 'LRD' ? 'L$' : 'US$'); }).join(', ')}. Buy float or bring cash before customers are turned away.</div>` : ''}
    <div class="mgrid" style="margin-bottom:14px">${Object.entries(KINDS).map(([k, x]) => `<button class="mtile" data-act="mm_new" data-v="${k}"><b style="font-size:17px">${x.label}</b><span class="mut small">${x.note}</span></button>`).join('')}</div>
    <div class="grid2" style="gap:12px;margin-bottom:14px"><div class="card"><span class="td-lab">Commission today</span><div class="num" id="mm-comm" style="font-size:24px;font-weight:800">${cTxt(cT)}</div><span class="mut small">${T.length} transaction${T.length === 1 ? '' : 's'} today</span></div>
      <div class="card"><span class="td-lab">Commission this month</span><div class="num" style="font-size:24px;font-weight:800">${cTxt(cMo)}</div><span class="mut small">Check it against the network's statement</span></div></div>
    <h2 style="margin:0 2px 10px">Today</h2>
    <div class="list">${T.map(t => `<div class="li"><div class="grow"><b>${KINDS[t.kind].label}</b> · ${esc(t.network)}${t.customer ? ' · ' + esc(t.customer) : ''}${t.phone ? ' · ' + esc(t.phone) : ''}<br><span class="mut small">${new Date(t.at).toTimeString().slice(0, 5)} · ${esc(t.by_name || '')}${t.ref ? ' · ID ' + esc(t.ref) : ''}${t.id_no ? ' · ' + esc(t.id_no) : ''}</span></div><b class="num">${cm(t.amount, t.currency)}</b>${Number(t.commission) ? `<span class="tag green" style="margin-left:8px">+${cm(t.commission, t.currency)}</span>` : ''}</div>`).join('') || '<p class="empty">No transactions yet today.</p>'}</div>`;
}
acts.mm_new = el => {
  const k = el.dataset.v, x = KINDS[k], s = settingsA(), cust = k === 'cash_in' || k === 'cash_out';
  openModal(`${mhead(x.label)}<p class="mut" style="margin-top:0">${x.note}</p>
    <div class="chips" style="margin-bottom:8px">${NETS.map(n => `<button class="chip${net === n ? ' on' : ''}" data-act="mm_net" data-v="${n}" data-k="${k}">${n}</button>`).join('')}<span style="width:12px"></span>${CURS.map(c => `<button class="chip${cur === c ? ' on' : ''}" data-act="mm_cur" data-v="${c}" data-k="${k}">${c === 'LRD' ? 'L$' : 'US$'}</button>`).join('')}</div>
    <div class="grid2"><label class="f">Amount (${cur === 'LRD' ? 'L$' : 'US$'})<input id="mm-amt" type="number" inputmode="decimal" min="0" autofocus data-in="mm_calc" data-k="${k}"></label>
    <label class="f">Your commission (${cur === 'LRD' ? 'L$' : 'US$'})<input id="mm-comm-in" type="number" inputmode="decimal" min="0"></label>
    ${cust ? `<label class="f">Customer phone<input id="mm-phone" type="tel"></label><label class="f">Customer name<input id="mm-name"></label>
    <label class="f">ID card number${Number(s.idOver) > 0 ? ` (needed over ${cm(s.idOver, 'USD')})` : ' (optional)'}<input id="mm-id"></label>` : ''}
    <label class="f">Transaction ID from the SMS<input id="mm-ref"></label></div>
    <p id="mm-msg" style="color:var(--warn);font-weight:700;min-height:20px;margin:0 0 8px"></p>
    <button class="btn go block lg" data-act="mm_save" data-v="${k}">Save</button>`);
};
acts.mm_net = el => { net = el.dataset.v; acts.mm_new({ dataset: { v: el.dataset.k } }); };
acts.mm_cur = el => { cur = el.dataset.v; acts.mm_new({ dataset: { v: el.dataset.k } }); };
// Fill in the commission from the % in settings.
inputs.mm_calc = el => { const s = settingsA(), pct = Number(el.dataset.k === 'cash_in' ? s.commIn : el.dataset.k === 'cash_out' ? s.commOut : 0) || 0, a = parseFloat(el.value) || 0, c = $('#mm-comm-in'); if (c && pct) c.value = cur === 'LRD' ? Math.round(a * pct / 100) : r2(a * pct / 100); };
acts.mm_save = el => {
  const k = el.dataset.v, x = KINDS[k], a = parseFloat($('#mm-amt').value), s = settingsA(), { b } = balances(), msg = t => { $('#mm-msg').textContent = t; };
  if (!(a > 0)) return msg('Enter the amount');
  const fk = keyF(net, cur), ck = keyC(cur);
  if (x.float < 0 && a > (b[fk] || 0) + 1e-9) return msg(`Not enough ${net} float: you have ${cm(b[fk] || 0, cur)}. Buy float first.`);
  if (x.cash < 0 && a > (b[ck] || 0) + 1e-9) return msg(`Not enough cash: you have ${cm(b[ck] || 0, cur)}.`);
  const phone = ($('#mm-phone') || {}).value?.trim() || '', idNo = ($('#mm-id') || {}).value?.trim() || '';
  if ((k === 'cash_in' || k === 'cash_out') && phone.replace(/\D/g, '').length < 7) return msg('Write the customer phone number');
  const usdA = cur === 'LRD' ? a / M.rate() : a;
  if (Number(s.idOver) > 0 && usdA > Number(s.idOver) && (k === 'cash_in' || k === 'cash_out') && !idNo) return msg('Write the customer ID card number for this amount');
  const ref = $('#mm-ref').value.trim();
  if ((k === 'cash_in' || k === 'cash_out') && ref.length < 3) return msg('Write the transaction ID from the SMS');
  const t = S.save('momo_tx', { kind: k, network: net, currency: cur, amount: a, commission: parseFloat($('#mm-comm-in').value) || 0, phone: phone || null, customer: ($('#mm-name') || {}).value?.trim() || null, id_no: idNo || null, ref: ref || null, by_name: A.user.name, at: nowIso() });
  M.log('Mobile money ' + x.label.toLowerCase(), `${net} ${cm(a, cur)}${phone ? ' · ' + phone : ''}`);
  closeModal(); render(); toast(`${x.label} saved · ${cm(a, cur)}`);
  return t;
};
acts.mm_count = () => {
  const { b } = balances(), row = (k, l, c) => `<label class="f">${l} (${c === 'LRD' ? 'L$' : 'US$'})<input id="mc-${k.replace('|', '-')}" type="number" inputmode="decimal" min="0" value="${b[k] || ''}"></label>`;
  openModal(`${mhead('Count your balances')}<p class="mut" style="margin-top:0">Check the balance on each line (dial the balance code) and count the cash in the drawer.</p>
    <div class="grid2">${NETS.flatMap(n => CURS.map(c => row(keyF(n, c), n + ' float', c))).join('')}${CURS.map(c => row(keyC(c), 'Cash', c)).join('')}</div>
    <button class="btn pri block lg" data-act="mm_countgo">Save count</button>`);
};
acts.mm_countgo = () => {
  const before = balances(), nb = {}, diff = [];
  for (const k of Object.keys(before.b)) { nb[k] = parseFloat(($('#mc-' + k.replace('|', '-')) || {}).value) || 0; const d = r2(nb[k] - (before.b[k] || 0)); if (before.counted && Math.abs(d) > 0.004) diff.push(`${k.replace('|', ' ')} ${d > 0 ? '+' : ''}${d}`); }
  S.save('momo_tx', { kind: 'count', balances: nb, ref: diff.length ? 'Difference: ' + diff.join(', ') : null, by_name: A.user.name, at: nowIso() });
  M.log('Counted mobile money balances', diff.length ? diff.join(', ') : 'all correct');
  closeModal(); render(); toast(diff.length ? 'Saved. Difference: ' + diff.join(', ') : 'Saved');
};

// Settings → Agent (owner): commission %, low float warning, ID rule.
export function agentSettings() {
  const s = settingsA(), owner = (S.meta.account || {}).role === 'owner', dis = owner ? '' : 'disabled';
  return `<div class="card" style="max-width:760px">${owner ? '' : '<div class="info">Only the owner login can change these.</div>'}<h2>Mobile money agent</h2>
    <div class="grid2"><label class="f">Commission on cash in (%)<input id="ag-in" type="number" step="0.01" min="0" value="${s.commIn}" ${dis}></label><label class="f">Commission on cash out (%)<input id="ag-out" type="number" step="0.01" min="0" value="${s.commOut}" ${dis}></label>
    <label class="f">Warn when float or cash is below (L$)<input id="ag-lowl" type="number" min="0" value="${s.lowLRD}" ${dis}></label><label class="f">Warn when below (US$)<input id="ag-lowu" type="number" min="0" value="${s.lowUSD}" ${dis}></label>
    <label class="f">Ask for the ID card over (US$, 0 = never)<input id="ag-id" type="number" min="0" value="${s.idOver}" ${dis}></label></div>
    ${owner ? '<button class="btn pri" data-act="ag_save">Save</button>' : ''}</div>`;
}
acts.ag_save = async () => {
  const n = id => Math.max(0, parseFloat($(id).value) || 0);
  const s = { ...M.settings(), agent: { commIn: n('#ag-in'), commOut: n('#ag-out'), lowLRD: n('#ag-lowl'), lowUSD: n('#ag-lowu'), idOver: n('#ag-id') } };
  try { await Y.saveBusinessSettings(s); M.log('Changed the mobile money settings'); toast('Saved'); render(); }
  catch (e) { toast(navigator.onLine ? e.message : 'Connect to the internet to save'); }
};
