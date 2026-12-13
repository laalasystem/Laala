// "All my businesses": an owner with more than one business sees each one's day at a glance, and the
// totals of all of them, on one screen. The numbers come from the database (my_businesses), so they need
// the internet; the last ones fetched are kept on this device and shown with their time when offline.
// This device keeps working in its own business: nothing here changes which business it sells for.
import * as S from '../store.js';
import * as M from '../model.js';
import * as Y from '../sync.js';
import { esc, usd, lrd, toast } from '../util.js';
import { A, acts, render } from '../ui.js';
import { sendMenu } from '../send.js';
import { TYPES } from '../modules.js';

const cache = () => S.meta.mine || { at: null, list: [] };
// Only the owner (owner login on this device, owner signed in with their PIN).
export const canSee = (u = A.user) => !!u && u.role === 'owner' && (S.meta.account || {}).role === 'owner';
export const hasMany = () => canSee() && cache().list.length > 1;

let busy = false, lastTry = 0;
export async function refreshMine(force = false) {
  if (busy || !canSee() || !Y.status.online) return;
  const c = cache();
  if (!force && ((c.at && Date.now() - new Date(c.at) < 5 * 60000) || Date.now() - lastTry < 60000)) return;
  busy = true; lastTry = Date.now();
  try {
    const list = await Y.rpc('my_businesses');
    await S.setMeta('mine', { at: new Date().toISOString(), list: Array.isArray(list) ? list : [] });
    render();
  } catch (e) { if (force) toast('Could not get your businesses: ' + e.message); }
  finally { busy = false; }
}

const n = v => Number(v) || 0;
const ago = t => { if (!t) return 'no sales yet'; const m = Math.round((Date.now() - new Date(t)) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };
const LIC = { trial: ['Free trial', 'blue'], paid: ['Paid', 'green'], grace: ['Licence ended: grace days', 'red'], readonly: ['Read-only', 'red'], suspended: ['Suspended', 'red'] };
const methodText = (m, k) => { const x = (m || {})[k]; if (!x) return ''; return [x.USD ? usd(x.USD) : '', x.LRD ? lrd(x.LRD) : ''].filter(Boolean).join(' + '); };
export function totals(list = cache().list) {
  const t = { sales: 0, yest: 0, month: 0, bills: 0, moneyIn: 0, exp: 0, owed: 0, low: 0, check: 0, week: Array(7).fill(0) };
  for (const b of list) {
    t.sales += n(b.sales_today); t.yest += n(b.sales_yesterday); t.month += n(b.month); t.bills += n(b.bills_today); t.moneyIn += n(b.money_in);
    t.exp += n(b.expenses); t.owed += n(b.owed); t.low += n(b.low); t.check += n(b.to_check);
    (b.week || []).forEach((v, i) => { t.week[i] += n(v); });
  }
  return t;
}
const pct = (a, b) => b > 0 ? Math.round((a - b) / b * 100) : null;
const trendPill = (a, b) => { const p = pct(a, b); return p == null ? '' : `<span class="pill ${p >= 0 ? 'up' : 'down'}">${p >= 0 ? '▲' : '▼'} ${Math.abs(p)}% vs yesterday</span>`; };
const bars = (w, on = true) => { const max = Math.max(1, ...w.map(n)); return `<div class="week" aria-label="Sales in the last 7 days">${w.map((v, i) => `<div class="wd${i === 6 && on ? ' on' : ''}" title="${usd(v)}"><i style="height:${Math.max(4, n(v) / max * 100).toFixed(0)}%"></i></div>`).join('')}</div>`; };

// The small card on Today.
export function mineCard() {
  if (!hasMany()) return '';
  const L = cache().list, t = totals(L), r = M.rate();
  return `<button class="card" id="mine-card" data-act="sh_nav" data-v="mine" style="display:block;width:100%;text-align:left;margin-bottom:14px">
    <div class="td-row"><span class="td-lab">All my businesses · ${L.length}</span>${trendPill(t.sales, t.yest)}</div>
    <div><b class="num" style="font-size:26px">${M.showMain(t.sales, r)}</b> <span class="mut small">sales today, all together · ${t.bills} sales${t.check ? ` · <b style="color:var(--flame-d)">${t.check} to check</b>` : ''}</span></div>
    <span class="mut small">${L.map(b => esc(b.name) + ' ' + usd(b.sales_today)).join(' · ')} · Tap to see each one ›</span></button>`;
}

export function vMine() {
  if (!canSee()) return '<p class="empty">Only the owner can see this page.</p>';
  refreshMine();
  const c = cache(), L = c.list, t = totals(L), r = M.rate(), maxT = Math.max(1, ...L.map(b => n(b.sales_today)));
  const head = `<div class="page-h"><div><h1>All my businesses</h1><span class="mut small">${L.length} businesses · ${c.at ? 'updated ' + ago(c.at) : 'not loaded yet'}${Y.status.online ? '' : ' · <b>offline: showing the last numbers</b>'}</span></div>
    </div>
    <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:12px"><button class="btn" style="flex:none" data-act="mn_refresh">↻ Refresh</button><button class="btn go" style="flex:none" data-act="mn_send">💬 Send to my WhatsApp</button></div>`;
  if (!L.length) return head + `<p class="empty">${Y.status.online ? 'Loading…' : 'Connect to the internet once to see your businesses.'}</p>`;
  const tile = (l, v, sub) => `<div class="card"><small class="mut">${l}</small><div class="big num">${v}</div><span class="mut small">${sub}</span></div>`;
  return head + `
    <section class="card td-sales" style="margin-bottom:14px">
      <div class="td-row"><span class="td-lab">Sales today, all businesses</span>${trendPill(t.sales, t.yest)}</div>
      <div class="td-big num" id="mn-total">${M.showMain(t.sales, r)}</div>
      <div class="mut small">${M.showOther(t.sales, r)} · ${t.bills} sale${t.bills === 1 ? '' : 's'} · this month ${usd(t.month)}</div>
      ${bars(t.week)}
    </section>
    <div class="cards3" style="margin-bottom:14px;display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px">
      ${tile('Money in today', M.showMain(t.moneyIn, r), 'cash, Orange, MTN, bank')}${tile('Money out today', M.showMain(t.exp, r), 'expenses from drawers')}
      ${tile('Customers owe you', M.showMain(t.owed, r), 'all businesses')}${tile('Running low', t.low + ' item' + (t.low === 1 ? '' : 's'), 'all businesses')}
      ${tile('To check today', `<span${t.check ? ' style="color:var(--flame-d)"' : ''}>${t.check}</span>`, 'cancelled sales, money back…')}</div>
    <div class="card" style="margin-bottom:14px"><h2>Which one sold most today</h2><div class="bars" id="mn-compare">${[...L].sort((a, b) => n(b.sales_today) - n(a.sales_today)).map(b => `<div class="bar"><span class="bl">${esc(b.name)}</span><span class="bt"><i style="width:${(n(b.sales_today) / maxT * 100).toFixed(1)}%"></i></span><b class="num">${usd(b.sales_today)}</b></div>`).join('')}</div></div>
    <div class="grid2" id="mn-list" style="gap:14px;align-items:start">${L.map(b => { const lic = LIC[b.state] || ['', '']; return `<div class="card mn-biz"${b.colour ? ` style="border-top:4px solid ${esc(b.colour)}"` : ''}>
      <div class="row" style="align-items:center;gap:10px">${b.logo ? `<img src="${esc(b.logo)}" alt="" style="width:40px;height:40px;border-radius:10px;object-fit:cover;flex:none">` : `<span style="flex:none;width:40px;height:40px;border-radius:10px;display:grid;place-items:center;background:${esc(b.colour || '#0B6E4F')};color:#fff;font-weight:800">${esc(String(b.name).split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase())}</span>`}
        <div class="grow"><b>${esc(b.name)}</b>${b.here ? ' <span class="tag">this device</span>' : ''}<br><span class="mut small">${esc((TYPES[b.type] || {}).label || b.type || '')} · last sale ${ago(b.last_sale)}</span></div>
        ${lic[0] ? `<span class="tag ${lic[1]}" style="flex:none">${lic[0]}</span>` : ''}</div>
      <div class="row" style="align-items:baseline;gap:10px;margin-top:10px;flex-wrap:wrap"><b class="num" style="font-size:24px">${M.showMain(n(b.sales_today), n(b.rate) || r)}</b><span class="mut small">today · ${b.bills_today} sale${b.bills_today === 1 ? '' : 's'}</span>${trendPill(n(b.sales_today), n(b.sales_yesterday))}</div>
      ${bars(b.week || [])}
      <table style="margin-top:8px"><tbody>
        ${['Cash', 'Orange Money', 'MTN MoMo', 'Bank transfer', 'Card'].filter(k => methodText(b.money, k)).map(k => `<tr><td>${k}</td><td class="n">${methodText(b.money, k)}</td></tr>`).join('') || '<tr><td class="mut">No money in yet today</td><td></td></tr>'}
        <tr><td>Money out</td><td class="n">${usd(b.expenses)}</td></tr>
        <tr><td>Customers owe</td><td class="n">${usd(b.owed)}</td></tr>
        <tr><td>Open bills</td><td class="n">${b.open_bills}</td></tr></tbody></table>
      <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px">${n(b.low) ? `<span class="tag gold">${b.low} running low</span>` : '<span class="tag green">stock OK</span>'}${n(b.to_check) ? ` <span class="tag red">${b.to_check} to check</span>` : ''}<span class="mut small">· rate L$${n(b.rate)} = $1</span></div>
    </div>`; }).join('')}</div>
    <p class="mut small">This ${esc(M.bizName())} device keeps selling for ${esc(M.bizName())} only. To work inside another business, use a phone or till set up for it.</p>`;
}
acts.mn_refresh = () => refreshMine(true);

export function mineText() {
  const L = cache().list, t = totals(L), r = M.rate();
  return `*All my businesses* · ${new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}\n\n` +
    `💰 Sales today: *${usd(t.sales)}* (${lrd(t.sales * r)}) · ${t.bills} sales\n` +
    L.map(b => `• ${b.name}: ${usd(b.sales_today)}${n(b.to_check) ? ' ⚠️ ' + b.to_check + ' to check' : ''}`).join('\n') +
    `\n\nMoney in: ${usd(t.moneyIn)} · Money out: ${usd(t.exp)}\nCustomers owe: ${usd(t.owed)}\nThis month so far: ${usd(t.month)}`;
}
acts.mn_send = () => sendMenu({ title: 'All my businesses', phone: M.settings().owner_wa, phoneLabel: "Owner's WhatsApp number", message: mineText() });
