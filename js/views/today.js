// "Today": the owner's first screen. Sales, cash, mobile money, money owed and what needs attention,
// in plain words, in US$ or L$. Ends with "Close the day", which sends the owner the day's report.
import * as S from '../store.js';
import * as M from '../model.js';
import * as MOD from '../modules.js';
import { esc, usd, lrd, dayKey, icon } from '../util.js';
import { A, acts, render } from '../ui.js';
import { summary } from './dash.js';
import { dayMoney, closeDay } from './money.js';
import { lowStock, expiringSoon, lowSizes } from './stock.js';
import { cheerCard, helpBtn } from './delight.js';
import { accountOf, oweSince, toRemind } from './shifts.js';
import { insuranceOwed } from './insurance.js';
import { bookingsLeft } from './salon.js';
import { repairsReady } from './phoneshop.js';
import { deliveriesWaiting } from './hardware.js';
import { madeToday, distributors } from './production.js';
import { goingOutToday, dueBackToday } from './rental.js';
import { givingToday } from './church.js';
import { lowFloat, balances as momoBal } from './momo.js';
import { oldTabs, lastNightCount, emptiesNow } from './bar.js';
import { taxesDue } from './taxes.js';
import { billsDue } from './books.js';
import { termsOk } from './records.js';
import { storeApp } from './licence.js';
import { watchSummary } from './watch.js';
import { mineCard, refreshMine } from './mine.js';
import { momoAlerts, stockAlerts, expiryAlerts } from './checks.js';

const MOMO = ['Orange Money', 'MTN MoMo'];
const lastDays = n => { const out = [], t = new Date(M.today() + 'T12:00:00'); for (let i = n - 1; i >= 0; i--) { const d = new Date(t); d.setDate(t.getDate() - i); out.push(d.toISOString().slice(0, 10)); } return out; };

// Customers who owe money (pay later), largest first.
export function owing() {
  if (!MOD.has('credit')) return [];
  return S.all('customers').map(c => ({ c, bal: accountOf(c).bal })).filter(x => x.bal > 0.005).sort((a, b) => b.bal - a.bal);
}

// Everything the owner should look at today.
export function alerts() {
  const out = [], r = M.rate();
  const low = lowStock();
  if (low.length) out.push({ kind: 'warn', title: `${low.length} item${low.length === 1 ? '' : 's'} running low`, body: low.slice(0, 4).map(s => s.name).join(', ') + (low.length > 4 ? '…' : ''), go: 'stock' });
  const sz = lowSizes();
  if (sz.length) out.push({ kind: 'warn', title: `${sz.length} size${sz.length === 1 ? '' : 's'} almost sold out`, body: sz.slice(0, 4).map(x => x.label).join(', ') + (sz.length > 4 ? '…' : ''), go: 'stock' });
  const ex = expiringSoon();
  const gone = ex.filter(b => b.days < 0), soon = ex.filter(b => b.days >= 0);
  if (gone.length) out.push({ kind: 'bad', title: `${gone.length} batch${gone.length === 1 ? ' has' : 'es have'} expired`, body: 'Take off the shelf: ' + gone.slice(0, 3).map(b => b.name + ' (' + b.batch + ')').join(', '), go: 'stock' });
  if (soon.length) out.push({ kind: 'warn', title: `${soon.length} batch${soon.length === 1 ? '' : 'es'} expire within ${M.settings().expiryDays || 90} days`, body: soon.slice(0, 3).map(b => `${b.name} in ${b.days} days`).join(', '), go: 'stock' });
  const ow = owing();
  const over = ow.filter(x => Number(x.c.credit_limit) > 0 && x.bal > Number(x.c.credit_limit));
  if (over.length) out.push({ kind: 'bad', title: `${over.length} customer${over.length === 1 ? ' is' : 's are'} over their credit limit`, body: over.slice(0, 3).map(x => `${x.c.name} owes ${usd(x.bal)}`).join(', '), go: 'money' });
  { const late = ow.filter(x => (oweSince(x.c) || 0) > 30), tr = toRemind();
    if (late.length && tr.length) out.push({ kind: 'warn', title: `${late.length} customer${late.length === 1 ? ' has' : 's have'} owed you for more than 30 days`, body: `${usd(late.reduce((a, x) => a + x.bal, 0))} in all. ${tr.length} to remind: tap, then "Remind them all".`, go: 'money', tab: 'accounts' }); }
  if (!S.all('rates', x => x.day === M.today()).length) out.push({ kind: 'info', title: "Set today's exchange rate", body: `Using L$${r} = $1 from before. Change it in Settings if the rate moved.`, go: 'settings' });
  if (A.user && A.user.role === 'owner' && (S.meta.account || {}).role === 'owner' && !termsOk()) out.push({ kind: 'warn', title: 'Please accept the Terms of use', body: 'Read the Terms of use and Privacy note, then accept them in Settings → Your records.', go: 'settings', tab: 'business' });
  { const L = MOD.licence();
    if (L.state === 'readonly') out.push({ kind: 'bad', title: 'Read-only: your licence has ended', body: 'You can look at your records but not sell.' + (storeApp() ? '' : ' Renew with Orange Money or MTN MoMo.'), go: 'licence' });
    else if (L.state === 'grace') out.push({ kind: 'bad', title: `Your licence has ended: ${L.graceLeft} day${L.graceLeft === 1 ? '' : 's'} before read-only`, body: storeApp() ? 'See Licence for the details.' : 'Renew with Orange Money or MTN MoMo to keep selling.', go: 'licence' });
    else if (L.soon) out.push({ kind: 'warn', title: `Your ${L.state === 'trial' ? 'free trial' : 'licence'} ends in ${L.days} day${L.days === 1 ? '' : 's'}`, body: storeApp() ? 'See Licence for the details.' : 'Renew with Orange Money or MTN MoMo to keep selling without stopping.', go: 'licence' }); }
  if (MOD.has('tabs')) { const ot = oldTabs(); if (ot.length) out.push({ kind: 'warn', title: `${ot.length} tab${ot.length === 1 ? ' is' : 's are'} still open from last night`, body: ot.slice(0, 3).map(o => `${o.table_label} ${usd(o.total_usd)}`).join(', '), go: 'tables' }); }
  if (MOD.has('nightcount')) { const nc = lastNightCount(); if (nc && Number(nc.missing_usd) > 0.004 && Date.now() - new Date(nc.at) < 36 * 3600000) out.push({ kind: 'bad', title: `Night count: ${usd(nc.missing_usd)} of drinks missing`, body: nc.lines.filter(l => l.diff < 0).slice(0, 4).map(l => `${-l.diff} ${l.name}`).join(', '), go: 'nightcount' }); }
  if (MOD.has('agent')) { const lf = lowFloat(); if (lf.length) out.push({ kind: 'warn', title: 'Mobile money running low', body: lf.map(x => `${x.n} ${x.c === 'LRD' ? lrd(x.v) : usd(x.v)}`).join(', '), go: 'agent' }); if (!momoBal().counted) out.push({ kind: 'info', title: 'Count your mobile money balances', body: 'Enter the float on each line and the cash, once, to start.', go: 'agent' }); }
  if (!MOD.has('church')) { const tx = taxesDue(); if (tx.length) { const late = tx.filter(x => x.due < M.today()); out.push({ kind: late.length ? 'bad' : 'warn', title: late.length ? `${late.length} tax payment${late.length === 1 ? ' is' : 's are'} late` : `Tax to pay by ${tx[tx.length - 1].due}`, body: tx.slice(0, 3).map(x => `${x.title}: ${lrd(x.amountLrd)}`).join(', '), go: 'taxes' }); } }
  const bd = billsDue(); if (bd.length && M.isMgr(A.user)) out.push({ kind: bd.some(x => x.due < M.today()) ? 'bad' : 'warn', title: `${bd.length} bill${bd.length === 1 ? '' : 's'} to pay`, body: bd.slice(0, 3).map(x => `${x.name} ${x.currency === 'LRD' ? lrd(x.amount) : usd(x.amount)} (${x.due})`).join(', '), go: 'books' });
  if (MOD.has('rooms')) {
    const de = M.settings().dayEnd, arr = S.all('reservations', r => r.kind === 'room' && r.status === 'booked' && dayKey(r.at, de) <= M.today());
    if (arr.length) out.push({ kind: arr.some(r => dayKey(r.at, de) < M.today()) ? 'warn' : 'info', title: `${arr.length} guest${arr.length === 1 ? '' : 's'} arriving`, body: arr.slice(0, 4).map(r => r.name).join(', '), go: 'rooms' });
    const dirty = S.all('rooms', r => r.active !== false && r.housekeeping === 'dirty' && !S.all('stays', s => s.room_id === r.id && !s.checked_out_at).length);
    if (dirty.length) out.push({ kind: 'info', title: `${dirty.length} room${dirty.length === 1 ? '' : 's'} to clean`, body: dirty.slice(0, 5).map(r => r.name).join(', '), go: 'rooms' });
  }
  if (M.isMgr(A.user)) out.push(...momoAlerts(), ...stockAlerts(), ...expiryAlerts());
  if (A.user && A.user.role === 'owner') { const fl = watchSummary([M.today()]); if (fl.length) out.push({ kind: fl.some(f => f.bad) ? 'bad' : 'warn', title: `Owner watch: ${fl.length} thing${fl.length === 1 ? '' : 's'} to check today`, body: fl.slice(0, 2).map(f => f.text).join(', ') + (fl.length > 2 ? '…' : ''), go: 'watch' }); }
  const errs = (S.meta.syncErrors || []).length;
  if (errs) out.push({ kind: 'bad', title: 'Some changes could not upload', body: errs + ' change(s). Open Settings → Device & sync.', go: 'settings' });
  return out;
}

const RANK = { bad: 0, warn: 1, info: 2 };
// The owner's most used jobs, one tap from the first screen.
function quick() {
  const q = [[M.home(), 'New sale', 'orders']];
  if (MOD.has('invoices')) q.push(['docs', 'Quote or invoice', 'docs']);
  q.push(['stock', 'Stock', 'stock'], ['money', 'Money', 'money'], ['customers', 'Customers', 'customers'], ['dash', 'Reports', 'dash']);
  return q;
}
const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

export function vToday() {
  refreshMine();
  const d = M.today(), D = lastDays(7), s = summary(D), r = M.rate();
  const sales = s.perDay[s.perDay.length - 1][1], yest = s.perDay[s.perDay.length - 2][1];
  const count = s.paid.filter(o => dayKey(o.closed_at, M.settings().dayEnd) === d).length;
  const m = dayMoney(d);
  const momoU = m.pays.filter(p => MOMO.includes(p.method)).reduce((a, p) => a + M.payUsd(p), 0);
  const ow = owing(), owed = ow.reduce((a, x) => a + x.bal, 0);
  const low = lowStock().length + lowSizes().length;
  const al = alerts();
  const max = Math.max(1, ...s.perDay.map(x => x[1]));
  const trend = yest > 0 ? Math.round((sales - yest) / yest * 100) : null;
  const closed = S.all('cash_counts', c => c.day === d && c.closed_at)[0];
  const first = String(A.user.name || '').split(' ')[0];
  return `<div class="today">
    <div class="hello"><div><span class="mut small">${esc(new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }))}</span><h1>${greet()}, ${esc(first)}</h1></div></div>
    <nav class="td-quick" aria-label="Quick actions">${quick().map(([v, l, ic, tab]) => `<button class="td-q" data-act="sh_nav" data-v="${v}"${tab ? ` data-tab="${tab}"` : ''}><span class="td-qi">${icon(ic)}</span><span>${l}</span></button>`).join('')}</nav>
    ${cheerCard()}
    ${mineCard()}
    <div class="td-grid">
    <section class="card td-sales">
      <div class="td-row"><span class="td-lab">Sales today</span>${trend == null ? '' : `<span class="pill ${trend >= 0 ? 'up' : 'down'}">${trend >= 0 ? '▲' : '▼'} ${Math.abs(trend)}% vs yesterday</span>`}</div>
      <div class="td-big num" id="td-sales">${M.showMain(sales, r)}</div>
      <div class="mut small">${M.showOther(sales, r)} · ${count} sale${count === 1 ? '' : 's'}</div>
      <div class="week" aria-label="Sales in the last 7 days">${s.perDay.map(([k, v], i) => `<div class="wd${i === 6 ? ' on' : ''}" title="${esc(k)}: ${usd(v)}"><i style="height:${Math.max(4, v / max * 100).toFixed(0)}%"></i><small>${M.DAYS[new Date(k + 'T12:00:00').getDay()].slice(0, 2)}</small></div>`).join('')}</div>
    </section>
    <div class="td-tiles">
      <div class="card tile"><span class="td-lab">Cash in drawer</span><b class="num">${usd(m.expectU)}</b><span class="mut small">+ ${lrd(m.expectL)}</span></div>
      <div class="card tile"><span class="td-lab">Mobile money</span><b class="num">${M.showMain(momoU, r)}</b><span class="mut small">Orange + MTN</span></div>
      ${MOD.has('credit') ? `<button class="card tile" data-act="sh_nav" data-v="money"><span class="td-lab">Customers owe you</span><b class="num">${M.showMain(owed, r)}</b><span class="mut small">${ow.length} customer${ow.length === 1 ? '' : 's'}</span></button>` : ''}
      ${MOD.has('church') ? (g => `<button class="card tile" data-act="sh_nav" data-v="giving"><span class="td-lab">Giving today</span><b class="num">${[g.LRD ? lrd(g.LRD) : '', g.USD ? usd(g.USD) : ''].filter(Boolean).join(' + ') || '0'}</b><span class="mut small">${S.all('expense_requests', r => r.status === 'pending').length} spending requests waiting</span></button>`)(givingToday()) : ''}
      ${MOD.has('rentals') ? `<button class="card tile" data-act="sh_nav" data-v="rentals"><span class="td-lab">Rentals going out today</span><b class="num">${goingOutToday().length}</b><span class="mut small">${dueBackToday().length} due back</span></button>` : ''}
      ${MOD.has('production') ? `<button class="card tile" data-act="sh_nav" data-v="production"><span class="td-lab">Made today</span><b class="num">${madeToday()}</b><span class="mut small">Production</span></button>` : ''}
      ${MOD.has('distributors') ? (D => `<button class="card tile" data-act="sh_nav" data-v="distributors"><span class="td-lab">Distributors owe</span><b class="num">${M.showMain(D.reduce((a, c) => a + Math.max(0, accountOf(c).bal), 0), r)}</b><span class="mut small">${D.length} distributors</span></button>`)(distributors()) : ''}
      ${MOD.has('delivery') ? (L => `<button class="card tile" data-act="sh_nav" data-v="deliveries"><span class="td-lab">Deliveries to make</span><b class="num">${L.length}</b><span class="mut small">${L.filter(d => d.status === 'on_the_way').length} on the way</span></button>`)(deliveriesWaiting()) : ''}
      ${MOD.has('repairs') ? (L => `<button class="card tile" data-act="sh_nav" data-v="repairs"><span class="td-lab">Repairs ready to collect</span><b class="num">${L.length}</b><span class="mut small">${S.all('repairs', r => r.status !== 'collected').length} in the shop</span></button>`)(repairsReady()) : ''}
      ${MOD.has('appointments') ? (L => `<button class="card tile" data-act="sh_nav" data-v="bookings"><span class="td-lab">Bookings still to come today</span><b class="num">${L.length}</b><span class="mut small">${L[0] ? 'Next: ' + esc(L[0].customer) + ' ' + new Date(L[0].at).toTimeString().slice(0, 5) : 'Bookings'}</span></button>`)(bookingsLeft()) : ''}
      ${MOD.has('empties') ? (n => `<button class="card tile" data-act="sh_nav" data-v="empties"><span class="td-lab">Crates with customers</span><b class="num">${n.outCrates}</b><span class="mut small">Empties</span></button>`)(emptiesNow()) : ''}
      ${MOD.has('insurance') ? `<button class="card tile" data-act="sh_nav" data-v="claims"><span class="td-lab">Insurance owes you</span><b class="num">${M.showMain(insuranceOwed(), r)}</b><span class="mut small">Claims</span></button>` : ''}
      <button class="card tile${low ? ' hot' : ''}" data-act="sh_nav" data-v="stock"><span class="td-lab">Running low</span><b class="num">${low} item${low === 1 ? '' : 's'}</b><span class="mut small">Tap to see</span></button>
    </div>
    </div>
    <div class="td-row" style="margin:22px 2px 10px"><h2>Needs your eye</h2><span class="mut small">${al.length} alert${al.length === 1 ? '' : 's'}</span></div>
    ${(() => { const one = a => `<button class="li alert ${a.kind}" data-act="sh_nav" data-v="${a.go}"${a.tab ? ` data-tab="${a.tab}"` : ''}><span class="ai">!</span><div class="grow"><b>${esc(a.title)}</b><br><span class="mut small">${esc(a.body)}</span></div><span class="td-go" aria-hidden="true">›</span></button>`;
      const sorted = [...al].sort((a, b) => RANK[a.kind] - RANK[b.kind]), top = sorted.slice(0, 4), rest = sorted.slice(4);
      return `<div class="list td-alerts">${top.map(one).join('') || '<div class="li"><span class="ai ok">✓</span><div class="grow"><b>All good</b><br><span class="mut small">Nothing needs you right now.</span></div></div>'}</div>
      ${rest.length ? `<details class="td-more"><summary>Show ${rest.length} more</summary><div class="list td-alerts">${rest.map(one).join('')}</div></details>` : ''}`; })()}
    ${closed ? `<div class="info" style="margin-top:16px">✓ Today was closed by ${esc(closed.closed_by || '')}. <button class="btn sm" data-act="td_report">Send the report again</button></div>`
      : `<button class="btn dark lg block" style="margin-top:18px" data-act="td_close">Close the day and send report</button>`}
    ${helpBtn('btn ghost block') ? `<div style="margin-top:12px">${helpBtn('btn ghost block')}</div>` : ''}
  </div>`;
}

acts.td_close = () => closeDay(M.today());
acts.td_report = async () => { const { sendReport } = await import('./dash.js'); sendReport([M.today()]); };
acts.td_cur = el => { M.setCur(el.dataset.v); render(); };
