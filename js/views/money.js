// Money for the day: what came in (by method and currency), expenses paid from the drawer,
// and the end-of-day cash count compared with what should be there.
import * as S from '../store.js';
import * as M from '../model.js';
import { $, esc, usd, lrd, money, nowIso, toast, tm, dayKey, stableId } from '../util.js';
import { A, acts, inputs, render, openModal, closeModal, mhead, approve, ask } from '../ui.js';
import { sendReport } from './dash.js';
import { vShifts, vAccounts, shiftBanner, shiftId } from './shifts.js';
import { deviceCopy } from './backup.js';
import { byTill } from './extras.js';

let day = null;
const shift = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };

export function dayMoney(d) {
  const st = M.settings();
  const pays = S.all('payments', p => !p.void && !p.old && M.isMoney(p) && dayKey(p.received_at, st.dayEnd) === d);
  const exp = S.all('expenses', e => e.day === d && (!e.paid_from || e.paid_from === 'drawer'));   // costs paid from the bank or office are in Books
  const by = {};
  for (const p of pays) { const k = p.method; by[k] = by[k] || { USD: 0, LRD: 0, n: 0 }; by[k][p.currency] += Number(p.amount); if (Number(p.amount) > 0) by[k].n++; }
  const sum = (L, cur) => L.filter(x => x.currency === cur).reduce((a, x) => a + Number(x.amount), 0);
  const cash = pays.filter(p => p.method === 'Cash');
  const count = S.all('cash_counts', c => c.day === d)[0] || null;
  const r = { pays, exp, by, inU: sum(pays, 'USD'), inL: sum(pays, 'LRD'), cashU: sum(cash, 'USD'), cashL: sum(cash, 'LRD'), expU: sum(exp, 'USD'), expL: sum(exp, 'LRD'), count };
  r.expectU = (Number(count && count.float_usd) || 0) + r.cashU - r.expU;
  r.expectL = (Number(count && count.float_lrd) || 0) + r.cashL - r.expL;
  return r;
}

export const goTab = t => { mtab = t; };
let mtab = 'overview', mper = 'today';
acts.mo_tab = el => { mtab = el.dataset.v; render(); };
acts.mo_per = el => { mper = el.dataset.v; render(); };
// Days in a period, oldest first: today, this week (from Monday) or this month.
function periodDays(p) {
  const t = M.today(), out = [];
  const start = new Date(t + 'T12:00:00');
  if (p === 'week') start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  if (p === 'month') start.setDate(1);
  for (const d = new Date(start); d.toISOString().slice(0, 10) <= t; d.setDate(d.getDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
}
// Money screen v2 ("drawer first"): what should be in the drawer now, mobile money, count the drawer,
// then every money in and out of the period, newest first, beside what you made and how customers paid.
function vOverview(tabs) {
  const D = periodDays(mper), r = M.rate(), ms = D.map(dayMoney), t = M.today(), now = dayMoney(t);
  const inUsd = ms.reduce((a, m) => a + m.pays.reduce((b, p) => b + M.payUsd(p), 0), 0);
  const exps = ms.flatMap(m => m.exp);
  const expUsd = e => Number(e.amount) / (e.currency === 'LRD' ? r : 1);
  const outUsd = exps.reduce((a, e) => a + expUsd(e), 0), made = inUsd - outUsd;
  const mix = {}; for (const m of ms) for (const p of m.pays) { const k = p.method === 'Cash' ? 'Cash' : p.method; mix[k] = (mix[k] || 0) + M.payUsd(p); }
  const mixRows = Object.entries(mix).sort((a, b) => b[1] - a[1]), mixMax = Math.max(1, ...mixRows.map(x => x[1]));
  const grp = {}; for (const e of exps) { const k = /^Supplier/.test(e.description) ? 'Suppliers' : /^Salary/.test(e.description) ? 'Staff pay' : e.description; grp[k] = (grp[k] || 0) + expUsd(e); }
  const till = ['owner', 'manager', 'cashier'].includes(A.user.role);
  // mobile money and other non-cash methods taken today
  const wal = {}; for (const p of now.pays) if (p.method !== 'Cash') wal[p.method] = (wal[p.method] || 0) + M.payUsd(p);
  const walRows = Object.entries(wal).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const c = now.count, counted = c && c.counted_usd != null;
  const okU = counted && Math.abs(Number(c.counted_usd) - now.expectU) < 0.01, okL = counted && Math.abs(Number(c.counted_lrd || 0) - now.expectL) < 1;
  const hero = `<section class="mo-hero">
      <div class="mh-top"><span class="mh-lab">Should be in the drawer now</span><span class="mh-time">Today · ${tm(nowIso())}</span></div>
      <div class="mh-big"><b class="num">${usd(now.expectU)}</b><b class="num mh-l">${lrd(now.expectL)}</b></div>
      <div class="mh-wal${walRows.length > 1 ? '' : ' one'}">${walRows.map(([k, v]) => `<div><span>${esc(k)}</span><b class="num">${M.showMain(v, r)}</b></div>`).join('') || '<div><span>Mobile money today</span><b class="num">None yet</b></div>'}</div>
      ${counted ? `<p class="mh-done">${okU && okL ? '✓ Counted' : '! Counted'} by ${esc(c.counted_by || '')}: ${okU && okL ? 'the drawer is correct' : 'it does not match'}</p>` : ''}
      ${till ? `<button class="btn mh-count" data-act="mo_tab" data-v="day">${counted ? 'See the count' : 'Count the drawer'}</button>` : ''}
    </section>`;
  const feed = [
    ...ms.flatMap(m => m.pays).map(p => ({ at: p.received_at, name: Number(p.amount) < 0 ? `Change${p.receipt_no ? ' · sale ' + p.receipt_no : ''}` : p.receipt_no ? 'Sale ' + p.receipt_no : 'Money in', sub: p.method, amt: Number(p.amount), cur: p.currency })),
    ...exps.map(e => ({ at: e.created_at, name: e.description, sub: 'Money out' + (e.taken_by ? ' · ' + e.taken_by : ''), amt: -Number(e.amount), cur: e.currency }))
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const when = x => mper === 'today' ? tm(x.at) : new Date(x.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + '<br>' + tm(x.at);
  return `<div class="page-h"><h1>Money</h1></div>${tabs}
    <div class="mo-wrap"><div class="mo-left">${hero}
    ${till ? `<div class="mo-btns"><button class="btn mo-out" data-act="ex_new">− Money out</button><button class="btn" data-act="mo_tab" data-v="shifts">Cashier shifts</button></div>` : ''}</div>
    <div class="mo-right"><div class="mo-feed-h"><div class="seg">${[['today', 'Today'], ['week', 'This week'], ['month', 'Month']].map(([k, l]) => `<button class="${mper === k ? 'on' : ''}" data-act="mo_per" data-v="${k}">${l}</button>`).join('')}</div><b class="mo-madel ${made < 0 ? 'out' : ''}">Made ${M.showMain(made, r)}</b></div>
    <div class="card mo-feed"><h2>In and out</h2>${feed.slice(0, 40).map(x => `<div class="mo-li"><span class="mo-t">${when(x)}</span><div class="grow"><b>${esc(x.name)}</b><span class="mut small">${esc(x.sub)}</span></div><b class="num ${x.amt < 0 ? 'out' : 'in'}">${x.amt < 0 ? '− ' : '+ '}${money(Math.abs(x.amt), x.cur)}</b></div>`).join('') || '<p class="mut">No money in or out yet.</p>'}${feed.length > 40 ? `<p class="mut small" style="margin:8px 0 0">Showing the newest 40 of ${feed.length}.</p>` : ''}</div>
    </div></div>
    <div class="grid2 mo-sum" style="gap:14px;align-items:start">
    <div class="card made">
      <div class="mrow"><span>Money in</span><b class="num">${M.showMain(inUsd, r)}</b></div>
      <div class="mrow"><span>Money out</span><b class="num out">− ${M.showMain(outUsd, r)}</b></div>
      <div class="sep"></div>
      <div class="mrow big"><span>What you made</span><b class="num ${made < 0 ? 'out' : 'in'}">${M.showMain(made, r)}</b></div>
      <div class="mut small" style="text-align:right">${M.showOther(made, r)}</div>
    </div>
    <div class="card"><h2>How customers paid</h2>${mixRows.length ? mixRows.map(([k, v]) => `<div class="mix"><div class="mrow"><span>${esc(k)}</span><span class="num">${M.showMain(v, r)}</span></div><div class="mbar2"><i style="width:${(v / mixMax * 100).toFixed(0)}%"></i></div></div>`).join('') : '<p class="mut">No money in yet.</p>'}</div>
    </div>
    ${(t => t.length > 1 ? `<h2 style="margin:20px 2px 10px">Money in by till</h2><div class="list">${t.map(([k, v]) => `<div class="li"><div class="grow">${esc(k)}</div><b class="num">${M.showMain(v, r)}</b></div>`).join('')}</div>` : '')(byTill(ms.flatMap(m => m.pays)))}
    ${Object.keys(grp).length ? `<h2 style="margin:20px 2px 10px">Where money went</h2>
    <div class="list">${Object.entries(grp).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="li"><div class="grow">${esc(k)}</div><b class="num">${M.showMain(v, r)}</b></div>`).join('')}</div>` : ''}`;
}
export function vMoney() {
  if (A.tab) { mtab = A.tab; A.tab = null; }
  const tabs = `<div class="chips" style="margin-bottom:14px">${[['overview', 'Overview'], ['day', 'Day & cash count'], ['shifts', 'Cashier shifts'], ['accounts', 'Customer accounts']].map(([k, l]) => `<button class="chip${mtab === k ? ' on' : ''}" data-act="mo_tab" data-v="${k}">${l}</button>`).join('')}</div>`;
  if (mtab === 'shifts') return `<div class="page-h"><h1>Money</h1></div>${tabs}${vShifts()}`;
  if (mtab === 'accounts') return `<div class="page-h"><h1>Money</h1></div>${tabs}${vAccounts()}`;
  if (mtab === 'overview') return vOverview(tabs);
  return vDay(tabs);
}
function vDay(tabs) {
  const today = M.today(); day = day || today;
  const m = dayMoney(day), c = m.count, mgr = M.isMgr(A.user), closed = !!(c && c.closed_at), till = ['owner', 'manager', 'cashier'].includes(A.user.role);
  const edit = !closed && A.user.role !== 'server';
  const diff = (got, want, cur) => { const d = Number(got) - want; const t = Math.abs(d) < (cur === 'LRD' ? 1 : 0.01) ? 'Correct' : (d > 0 ? 'Over by ' : 'Short by ') + money(Math.abs(d), cur); return `<span class="tag ${t === 'Correct' ? 'green' : d > 0 ? 'gold' : 'red'}">${t}</span>`; };
  return `<div class="page-h"><div><h1>Money</h1><span class="mut small">Business day ${esc(day)}${day === today ? ' (today)' : ''} · ends ${M.settings().dayEnd}:00 next morning</span></div>
    <div class="row" style="flex:none"><button class="btn" data-act="mo_day" data-v="-1">‹ Day before</button>${day !== today ? '<button class="btn" data-act="mo_day" data-v="1">Next day ›</button>' : ''}${till && !closed ? '<button class="btn pri" data-act="dc_close">Close the day</button>' : ''}</div></div>${tabs}${shiftBanner()}
    ${closed ? `<div class="info" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><span>🔒 This day was <b>closed</b> by ${esc(c.closed_by || '')} at ${tm(c.closed_at)}. Expenses and the cash count are locked.${c.note ? '<br>Note: ' + esc(c.note) : ''}</span><span class="row" style="flex:none"><button class="btn sm" data-act="dc_rep">Report PDF</button>${mgr ? '<button class="btn sm ghost" data-act="dc_reopen">Reopen</button>' : ''}</span></div>` : ''}
    <div class="cards3">
      <div class="card"><small class="mut">Received US$</small><div class="big num">${usd(m.inU)}</div></div>
      <div class="card"><small class="mut">Received L$</small><div class="big num">${lrd(m.inL)}</div></div>
      <div class="card"><small class="mut">Expenses</small><div class="big num">${usd(m.expU)}${m.expL ? ' + ' + lrd(m.expL) : ''}</div></div></div>
    <div class="card" style="margin:14px 0"><h2>How it was paid</h2><table><thead><tr><th>Method</th><th class="n">US$</th><th class="n">L$</th><th class="n">Payments</th></tr></thead><tbody>
      ${Object.entries(m.by).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="n">${v.USD ? usd(v.USD) : '—'}</td><td class="n">${v.LRD ? lrd(v.LRD) : '—'}</td><td class="n">${v.n}</td></tr>`).join('') || '<tr><td colspan="4" class="mut">Nothing received yet.</td></tr>'}
      <tr><td><b>Total</b></td><td class="n"><b>${usd(m.inU)}</b></td><td class="n"><b>${lrd(m.inL)}</b></td><td class="n">${m.pays.filter(p => Number(p.amount) > 0).length}</td></tr></tbody></table><p class="mut small" style="margin:8px 0 0">Amounts are after change given back. Example: a customer paid US$20 and got L$1,400 change → +$20.00 and −L$1,400.</p></div>
    <div class="card" style="margin-bottom:14px"><div class="page-h" style="margin:0 0 8px"><h2>Expenses</h2>${edit ? '<button class="btn pri" data-act="ex_new">+ Expense</button>' : ''}</div>
      <div class="list">${m.exp.sort((a, b) => b.created_at.localeCompare(a.created_at)).map(e => `<div class="li"><div class="grow"><b>${esc(e.description)}</b>${e.photo ? ' <button class="tag green" style="border:0;cursor:pointer" data-act="ex_view" data-id="' + e.id + '">📷 receipt</button>' : ''}<br><span class="mut small">${tm(e.created_at)} · taken by ${esc(e.taken_by || '—')} · given by ${esc(e.given_by || '—')}</span></div><b class="num">${money(e.amount, e.currency)}</b>${mgr && !closed ? `<button class="btn sm ghost" data-act="ex_del" data-id="${e.id}" aria-label="Remove">✕</button>` : ''}</div>`).join('') || '<p class="mut small">No expenses.</p>'}</div></div>
    <div class="card"><h2>Cash count</h2><p class="mut small">Count the cash in the drawer at closing. “Float” is the change money that was in the drawer at the start.</p>
      <table><tbody>
      <tr><td>Float at start</td><td class="n">${usd(c ? c.float_usd || 0 : 0)}</td><td class="n">${lrd(c ? c.float_lrd || 0 : 0)}</td></tr>
      <tr><td>+ Cash taken in (after change given)</td><td class="n">${usd(m.cashU)}</td><td class="n">${lrd(m.cashL)}</td></tr>
      <tr><td>− Expenses</td><td class="n">${usd(m.expU)}</td><td class="n">${lrd(m.expL)}</td></tr>
      <tr><td><b>Should be in the drawer</b></td><td class="n"><b>${usd(m.expectU)}</b></td><td class="n"><b>${lrd(m.expectL)}</b></td></tr>
      ${c && c.counted_usd != null ? `<tr><td><b>Counted</b> by ${esc(c.counted_by || '')}</td><td class="n"><b>${usd(c.counted_usd)}</b><br>${diff(c.counted_usd, m.expectU, 'USD')}</td><td class="n"><b>${lrd(c.counted_lrd)}</b><br>${diff(c.counted_lrd, m.expectL, 'LRD')}</td></tr>` : ''}
      </tbody></table>
      ${edit ? `<div class="grid2" style="margin-top:12px">
        <label class="f">Float US$<input id="cc-fu" type="number" inputmode="decimal" value="${c ? c.float_usd ?? '' : ''}"></label><label class="f">Float L$<input id="cc-fl" type="number" inputmode="decimal" value="${c ? c.float_lrd ?? '' : ''}"></label>
        <label class="f">Counted US$<input id="cc-u" type="number" inputmode="decimal" value="${c ? c.counted_usd ?? '' : ''}"></label><label class="f">Counted L$<input id="cc-l" type="number" inputmode="decimal" value="${c ? c.counted_lrd ?? '' : ''}"></label></div>
        <button class="btn go block" data-act="cc_save">Save cash count</button>` : ''}</div>`;
}
acts.mo_day = el => { day = shift(day, Number(el.dataset.v)); if (day > M.today()) day = M.today(); render(); };

acts.ex_new = () => {
  const staff = M.activeStaff();
  openModal(`${mhead('Expense from the drawer')}
    <label class="f">What for<input id="ex-d" placeholder="Charcoal, gas, ice, transport…" autofocus></label>
    <div class="grid2"><label class="f">Amount<input id="ex-a" type="number" inputmode="decimal"></label>
    <label class="f">Currency<select id="ex-c"><option value="LRD">L$</option><option value="USD">US$</option></select></label></div>
    <label class="f">Who took the money<input id="ex-t" list="ex-staff" placeholder="Name"><datalist id="ex-staff">${staff.map(s => `<option value="${esc(s.name)}">`).join('')}</datalist></label>
    <div class="row" style="align-items:center;margin-bottom:12px"><div id="ex-ph" style="flex:none;width:64px;height:64px;border-radius:10px;background:var(--line) center/cover;display:grid;place-items:center;font-size:24px">📷</div>
      <div><label class="btn sm" style="display:inline-flex">Photo of the receipt<input type="file" accept="image/*" capture="environment" data-in="ex_photo" style="display:none"></label>
      <br><span class="mut small">The owner sees it. Please add one for anything over US$20.</span></div></div>
    <button class="btn pri block lg" data-act="ex_save">Save expense</button>`);
  exPhoto = null;
};
let exPhoto = null;
// A photo of the receipt, made small (about 60 KB) but still readable.
export function shrinkPhoto(file, max = 900) {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.65)); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Could not read that picture')); };
    img.src = url;
  });
}
inputs.ex_photo = async el => {
  const f = el.files && el.files[0]; if (!f) return;
  try { exPhoto = await shrinkPhoto(f); const b = $('#ex-ph'); if (b) { b.style.backgroundImage = `url(${exPhoto})`; b.textContent = ''; } } catch (e) { toast(e.message); }
};
acts.ex_view = el => {
  const e = S.get('expenses', el.dataset.id); if (!e || !e.photo) return;
  openModal(`${mhead(esc(e.description) + ' · ' + money(e.amount, e.currency))}<img src="${e.photo}" alt="Receipt" style="width:100%;border-radius:10px">
    <p class="mut small">${esc(e.day)} · taken by ${esc(e.taken_by || '—')} · given by ${esc(e.given_by || '—')}</p>`);
};
acts.ex_save = () => {
  if (isClosed(day || M.today())) return toast('This day is closed. Ask a manager to reopen it.');
  const d = $('#ex-d').value.trim(), a = parseFloat($('#ex-a').value), c = $('#ex-c').value, t = $('#ex-t').value.trim();
  if (!d) return toast('Write what the money was for');
  if (!(a > 0)) return toast('Enter the amount');
  if (!t) return toast('Write who took the money');
  S.save('expenses', Object.assign({ day: day || M.today(), description: d, amount: a, currency: c, taken_by: t, given_by: A.user.name, shift_id: shiftId() }, exPhoto ? { photo: exPhoto } : {}));
  M.log('Paid an expense', `${d} · ${money(a, c)} · taken by ${t}${exPhoto ? ' · with receipt photo' : ''}`); exPhoto = null;
  closeModal(); toast('Expense saved'); render();
};
acts.ex_del = async el => {
  const e = S.get('expenses', el.dataset.id);
  const ok = await approve(`Remove expense “${e.description}” (${money(e.amount, e.currency)})`, true); if (!ok) return;
  S.remove('expenses', e); M.log('Removed an expense', `${e.description} · ${money(e.amount, e.currency)} · ${ok.reason}`); render();
};
const isClosed = d => !!(S.all('cash_counts', x => x.day === d && x.closed_at)[0]);
acts.cc_save = () => {
  if (isClosed(day)) return toast('This day is closed');
  const n = id => { const v = $(id).value; return v === '' ? null : Number(v); };
  const c = countRow(day);

  Object.assign(c, { float_usd: n('#cc-fu'), float_lrd: n('#cc-fl'), counted_usd: n('#cc-u'), counted_lrd: n('#cc-l'), counted_by: A.user.name });
  S.save('cash_counts', c);
  M.log('Saved the cash count', `${day} · counted ${usd(c.counted_usd || 0)} + ${lrd(c.counted_lrd || 0)}`);
  toast('Cash count saved'); render();
};

function countRow(d) {
  const id = stableId(((S.meta.business || {}).id || '') + ':cash:' + d);
  const c = S.all('cash_counts', x => x.day === d)[0] || S.raw('cash_counts', id) || { id, day: d };
  c.deleted = false; return c;
}

// ---------- end of day ----------
acts.dc_close = () => {
  const m = dayMoney(day), c = m.count || {}, open = S.all('orders', o => o.status === 'open');
  const openU = open.reduce((a, o) => a + Number(o.total_usd || 0), 0);
  const kOpen = S.all('kitchen_tickets', k => k.status !== 'served').length, atWork = S.all('attendance', a => !a.clock_out);
  const v = x => x == null ? '' : x;
  openModal(`${mhead('Close the day · ' + esc(day))}
    ${open.length ? `<div class="warnbox">${open.length} bill(s) still open (${usd(openU)}). They stay open and move to tomorrow. Take payment first if the customers are leaving.</div>` : '<div class="info">All bills are paid. ✓</div>'}
    ${kOpen ? `<div class="warnbox">${kOpen} kitchen/bar order(s) not marked served.</div>` : ''}
    ${atWork.length ? `<div class="info">Still clocked in: ${atWork.map(a => esc(a.staff_name)).join(', ')}. They can clock out from the login screen.</div>` : ''}
    <table style="margin-bottom:12px"><tbody><tr><td>Received today</td><td class="n">${usd(m.inU)}</td><td class="n">${lrd(m.inL)}</td></tr>
    <tr><td>Cash that should be in the drawer</td><td class="n"><b>${usd(m.expectU)}</b></td><td class="n"><b>${lrd(m.expectL)}</b></td></tr></tbody></table>
    <h3>Count the cash</h3><div class="grid2">
    <label class="f">Float at start US$<input id="dc-fu" type="number" inputmode="decimal" value="${v(c.float_usd)}"></label><label class="f">Float at start L$<input id="dc-fl" type="number" inputmode="decimal" value="${v(c.float_lrd)}"></label>
    <label class="f">Counted US$<input id="dc-u" type="number" inputmode="decimal" value="${v(c.counted_usd)}" autofocus></label><label class="f">Counted L$<input id="dc-l" type="number" inputmode="decimal" value="${v(c.counted_lrd)}"></label></div>
    <label class="f">Note for the owner (optional)<input id="dc-note" placeholder="Anything she should know about today"></label>
    <button class="btn pri block lg" data-act="dc_go">Close the day and make the report</button>
    <p class="mut small">After closing, expenses and the cash count for ${esc(day)} are locked. Then you can send the report to the owner by WhatsApp or save it as PDF. The owner also sees it on her dashboard.</p>`, { wide: true });
};
acts.dc_go = async () => {
  const n = id => { const x = $(id).value; return x === '' ? null : Number(x); };
  if (n('#dc-u') == null || n('#dc-l') == null) return toast('Count the cash first (enter 0 if none)');
  const m0 = dayMoney(day), c = countRow(day);
  Object.assign(c, { float_usd: n('#dc-fu'), float_lrd: n('#dc-fl'), counted_usd: n('#dc-u'), counted_lrd: n('#dc-l'), counted_by: A.user.name, closed_at: nowIso(), closed_by: A.user.name, note: $('#dc-note').value.trim() || null });
  S.save('cash_counts', c);
  const m = dayMoney(day), dU = c.counted_usd - m.expectU, dL = c.counted_lrd - m.expectL;
  M.log('Closed the day', `${day} · counted ${usd(c.counted_usd)} + ${lrd(c.counted_lrd)} · ${Math.abs(dU) < 0.01 && Math.abs(dL) < 1 ? 'drawer correct' : 'difference ' + usd(dU) + ' / ' + lrd(dL)}`);
  closeModal(); render(); toast('Day closed');
  deviceCopy('day closed');
  sendReport([day]);
};
acts.dc_rep = () => sendReport([day]);
// "Close the day" from the Today screen.
export function closeDay(d) { day = d; acts.dc_close(); }
acts.dc_reopen = async () => {
  const ok = await approve('Reopen ' + day + ' so expenses and the cash count can be changed', true); if (!ok) return;
  const c = countRow(day); c.closed_at = null; c.closed_by = null; S.save('cash_counts', c);
  M.log('Reopened a closed day', day + ' · ' + ok.reason + ' · by ' + ok.by); render();
};
