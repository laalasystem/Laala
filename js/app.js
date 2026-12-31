// LaaLa: app start, the main frame (top bar + navigation) and screen routing.
import * as S from './store.js';
import * as Y from './sync.js';
import * as M from './model.js';
import { $, esc, icon, toast } from './util.js';
import { A, acts, wire, setRender, render, modalOpen, closeModal, setGate } from './ui.js';
import { needsSetup, vSetup } from './views/setup.js';
import { vLogin, shownName } from './views/login.js';
import { vTables } from './views/tables.js';
import { vOrder, vSell } from './views/order.js';
import * as MOD from './modules.js';
import { vOrders } from './views/orders.js';
import { vKitchen, autoPrintTick } from './views/kitchen.js';
import { autoBackupTick } from './views/backup.js';
import './views/checklist.js';
import { vSettings } from './views/settings.js';
import { vRooms } from './views/rooms.js';
import { vDocs } from './views/docs.js';
import { vMoney } from './views/money.js';
import { vDash } from './views/dash.js';
import { vStock, lowStock } from './views/stock.js';
import { vCustomers } from './views/customers.js';
import { vEvents, vTeam } from './views/events.js';
import { vClub, followUps } from './views/club.js';
import { vOnline, onlineCount, newOrders } from './views/online.js';
import { vTeam as vStaffPage } from './views/team.js';
import { vToday } from './views/today.js';
import { vLayaway, vTailoring } from './views/extras.js';
import { vGiving, vMembers, vServices } from './views/church.js';
import { vRentals } from './views/rental.js';
import { vProduction, vDistributors } from './views/production.js';
import { vDeliveries } from './views/hardware.js';
import { vAgent } from './views/momo.js';
import { vRepairs } from './views/phoneshop.js';
import { vBookings } from './views/salon.js';
import { vGate, vEmpties, vNightCount } from './views/bar.js';
import { vClaims } from './views/insurance.js';
import { vBooks } from './views/books.js';
import { vGiftCards } from './views/giftcards.js';
import { vTaxes } from './views/taxes.js';
import { vLicence, licenceBar, allowTap, detectStore } from './views/licence.js';
import { APP } from './config.js';
import { nightBar } from './views/nightly.js';
import { helpBtn } from './views/delight.js';
import { vWatch } from './views/watch.js';
import { vChecks } from './views/checks.js';
import { vMine, hasMany } from './views/mine.js';
import { applyCountry } from './country.js';
import * as Lang from './lang.js';
import * as Lite from './lite.js';
import { langButton } from './views/language.js';
import { picked } from './views/login.js';
import { isDemo, demoType, buildDemo, wipeDemoStore, startDemo, leaveDemo, DEMO_TYPES } from './demo.js';
import { TYPES } from './modules.js';
import { applyTheme, setDraft, getDraft, logoHtml, logoStyle } from './theme.js';

const LOCK_MIN = 10;              // lock the screen after 10 minutes without use
let started = false, lastUse = Date.now();

const floor = u => !['kitchen', 'bar', 'event_lead', 'event'].includes(u.role), till = u => ['owner', 'manager', 'cashier'].includes(u.role);
// [view, label, icon, who may see it, part that must be switched on (none = every business)]
const NAV = [
  ['today', 'Today', 'home', u => M.isMgr(u)],
  ['dash', 'Reports', 'dash', u => M.isMgr(u)],
  ['mine', 'All my businesses', 'dash', u => u.role === 'owner' && hasMany()],
  ['sell', 'Sell', 'orders', till],
  ['tables', 'Tables', 'tables', floor, 'tables'],
  ['online', 'Online orders', 'online', till, 'online'],
  ['orders', 'Bills', 'orders', floor],
  ['rooms', 'Rooms', 'rooms', floor, 'rooms'],
  ['kitchen', 'Kitchen', 'kitchen', u => u.role !== 'bar', 'kitchen'],
  ['bar', 'Bar', 'bar', u => u.role !== 'kitchen', 'bar'],
  ['docs', 'Invoices', 'docs', u => till(u) || u.role === 'event_lead', 'invoices'],
  ['club', 'Rewards Club', 'gift', till, 'rewards'],
  ['giftcards', 'Gift cards', 'gift', till, 'giftcards'],
  ['layaway', 'Kept for customers', 'bag', till, 'layaway'],
  ['tailoring', 'Tailoring', 'scissors', till, 'tailoring'],
  ['claims', 'Insurance claims', 'docs', u => M.isMgr(u), 'insurance'],
  ['giving', 'Giving', 'gift', till, 'church'],
  ['members', 'Members', 'customers', till, 'church'],
  ['services', 'Attendance', 'team', till, 'church'],
  ['rentals', 'Rentals', 'rooms', till, 'rentals'],
  ['production', 'Production', 'kitchen', u => u.role !== 'server', 'production'],
  ['distributors', 'Distributors', 'customers', till, 'distributors'],
  ['deliveries', 'Deliveries', 'online', till, 'delivery'],
  ['agent', 'Mobile money', 'money', till, 'agent'],
  ['repairs', 'Repairs', 'settings', till, 'repairs'],
  ['bookings', 'Bookings', 'rooms', till, 'appointments'],
  ['gate', 'Gate', 'id', till, 'gate'],
  ['empties', 'Crates and empties', 'stock', till, 'empties'],
  ['nightcount', 'Night count', 'bar', u => M.isMgr(u) || u.role === 'bar', 'nightcount'],
  ['customers', 'Customers', 'customers', till],
  ['stock', 'Stock', 'stock', u => u.role !== 'server'],
  ['checks', 'Checks', 'eye', u => M.isMgr(u)],
  ['money', 'Money', 'money', till],
  ['books', 'Books', 'book', u => M.isMgr(u), 'books'],
  ['taxes', 'Taxes', 'tax', u => M.isMgr(u) && !MOD.switched('church'), 'books'],
  ['watch', 'Owner watch', 'eye', u => u.role === 'owner', 'watch'],
  ['team', 'Staff', 'team', u => M.isMgr(u)],
  ['settings', 'Settings', 'settings', u => M.isMgr(u)],
  ['licence', 'Licence', 'id', u => M.isMgr(u)],
];
const navOn = n => !n[4] || MOD.has(n[4]) || (n[0] === 'docs' && MOD.has('events'));
// Parts this business type uses but its plan does not include: managers see them with a lock, to add them.
const navLocked = (n, u) => !navOn(n) && n[4] && MOD.locked(n[4]) && M.isMgr(u) && n[3](u) && !(n[0] === 'docs' && MOD.switched('events'));
const LOCK = '<svg class="lk" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-label="Not in your plan"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/></svg>';
const allowed = (u, v) => v === 'more' ? true : v === 'order' ? floor(u) : (n => !!n && navOn(n) && n[3](u))(NAV.find(n => n[0] === v));
const label = (v, l) => v === 'docs' && MOD.has('events') ? M.brand('events').name : v === 'orders' && !MOD.has('tables') ? 'Held sales' : l;

function syncPill() {
  if (isDemo()) return '<button class="sync" data-act="dm_bar" title="Demo: nothing is uploaded"><i></i><span>Demo</span></button>';
  const st = Y.status, n = S.pendingCount();
  const cls = !st.online ? 'off' : st.error ? 'err' : '';
  const txt = !st.online ? 'Offline' + (n ? ' · ' + n + ' waiting' : '') : st.error ? 'Sync problem' : st.syncing ? 'Saving…' : n ? n + ' uploading' : 'All saved';
  return `<button class="sync ${cls}" data-act="sh_sync" title="${esc(st.error || txt)}"><i></i><span>${txt}</span></button>`;
}
// Demo mode: a band on every screen, to change the business type or leave.
const demoBar = () => isDemo() ? `<div class="demobar" role="status"><span><b>Demo with made-up data.</b><em> Try anything: nothing goes online.</em></span><button class="btn sm" data-act="dm_type">Another type</button><button class="btn sm pri" data-act="dm_exit">Start my own business</button></div>` : '';
const offBar = () => isDemo() ? demoBar() : Y.status.online ? '' : `<div class="offbar" role="status"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M2 2l20 20M8.5 16.5a5 5 0 017 0M5 12.5a10 10 0 015.2-2.8M19 12.5a10 10 0 00-2.2-1.6M12 20h.01"/></svg><span>No internet. Keep selling: everything is saved on this device and sends by itself later.</span></div>`;

// The five tabs at the bottom of a phone: Today, Sell, Stock, Money and More.
const SELLISH = ['sell', 'tables', 'order', 'orders', 'online'];
function tabsFor(u) {
  const want = ['today', M.home(), 'stock', 'money'].filter(v => allowed(u, v));
  for (const n of NAV) if (want.length < 4 && !want.includes(n[0]) && allowed(u, n[0]) && n[0] !== 'settings') want.push(n[0]);
  return [...want, 'more'];
}
const navLabel = v => label(v, (NAV.find(n => n[0] === v) || [])[1] || '');
const tabLabel = v => v === 'more' ? 'More' : v === M.home() ? (v === 'tables' ? 'Tables' : 'Sell') : navLabel(v);
const tabIcon = v => v === 'more' ? 'more' : (NAV.find(n => n[0] === v) || [])[2];
function tabOn(v, tabs) {
  if (v === A.view) return true;
  if (v === M.home() && SELLISH.includes(A.view) && !tabs.includes(A.view)) return true;
  return v === 'more' && !tabs.includes(A.view) && !SELLISH.includes(A.view);
}
const titleOf = v => v === 'more' ? 'More' : v === 'order' ? 'Bill' : navLabel(v);
const initials = t => String(t || '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || 'BD';

function shell(body) {
  const u = A.user, open = S.all('orders', o => o.status === 'open' && o.place !== 'Layaway').length;
  const newK = S.all('kitchen_tickets', k => k.status === 'new' && (k.station || 'kitchen') === 'kitchen').length;
  const newB = S.all('kitchen_tickets', k => k.status === 'new' && k.station === 'bar').length;
  const overdue = S.all('stays', x => !x.checked_out_at && new Date(x.check_out_due) < new Date()).length;
  const badge = { orders: open, kitchen: newK, bar: newB, rooms: overdue, stock: M.isMgr(u) ? lowStock().length : 0, club: till(u) ? followUps().length : 0, online: till(u) ? onlineCount() : 0 };
  const tabs = tabsFor(u), logo = M.settings().logo, cur = M.cur();
  return `<div class="shell">
    <nav class="nav" aria-label="Screens"><div class="brand">${logoHtml(logo, (getDraft() || {}).logoStyle || logoStyle(M.settings()), M.bizName(), 'bmark')}<div><b>${esc(M.bizName())}</b><small>${esc(APP.name)}</small></div></div>
      ${NAV.filter(n => (navOn(n) && n[3](u)) || navLocked(n, u)).map(([v, l, ic, , part]) => navLocked(NAV.find(n => n[0] === v), u)
        ? `<a href="#" class="locked" data-act="sh_locked" data-v="${part}" title="Not in your plan: tap to add it">${icon(ic)}<span>${label(v, l)}</span>${LOCK}</a>`
        : `<a href="#" class="${A.view === v || (v === 'tables' && A.view === 'order') ? 'on' : ''}" data-act="sh_nav" data-v="${v}">${icon(ic)}<span>${label(v, l)}</span>${badge[v] ? `<span class="bd">${badge[v]}</span>` : ''}</a>`).join('')}
      <div class="nav-foot">Rate today<br><b>L$${M.rate()} = $1</b></div></nav>
    <header class="top"><div class="tt"><small>${esc(M.bizName())} · ${esc((S.meta.device || {}).name || '')}</small><b>${esc(titleOf(A.view))}</b></div>
      <div class="seg cur" role="group" aria-label="Show money in"><button class="${cur === 'USD' ? 'on' : ''}" data-act="sh_cur" data-v="USD">US$</button><button class="${cur === 'LRD' ? 'on' : ''}" data-act="sh_cur" data-v="LRD">L$</button></div>
      <div id="syncpill">${syncPill()}</div>
      <div class="who"><span class="av">${esc(shownName(u).slice(0, 1).toUpperCase())}</span><span class="nm">${esc(shownName(u))}</span></div>
      <button class="btn sm dk" data-act="sh_lock" title="Lock the screen for the next person">Lock</button>
      <button class="btn sm dk" data-act="sh_out" title="End your shift">Clock out</button></header>
    <div id="offbar">${offBar()}${licenceBar()}${nightBar()}</div>
    <main class="main" id="main">${body}</main>
    <nav class="tabs" aria-label="Main">${tabs.map(v => `<button class="${tabOn(v, tabs) ? 'on' : ''}" data-act="sh_nav" data-v="${v}">${icon(tabIcon(v))}<span>${esc(tabLabel(v))}</span>${badge[v] ? `<i class="bd">${badge[v]}</i>` : ''}</button>`).join('')}</nav></div>`;
}

// "More" on phones (design A, grouped lists): the business and who is signed in, then every other
// screen sorted into groups, each row with a short value, then this phone and me.
const MORE_GROUPS = [['Selling', null], ['Money and books', ['dash', 'mine', 'money', 'checks', 'books', 'taxes', 'stock']], ['Your business', ['today', 'team', 'watch', 'settings', 'licence']]];
function moreValue(v, u) {
  if (v === 'orders') { const n = S.all('orders', o => o.status === 'open' && o.place !== 'Layaway').length; return n ? n + ' waiting' : ''; }
  if (v === 'customers') { const n = S.all('customers', c => c.active !== false).length; return n ? String(n) : ''; }
  if (v === 'team') { const n = S.all('attendance', a => !a.clock_out).length; return n + ' at work'; }
  if (v === 'licence') { const p = MOD.business().plan; return p ? esc(p) : ''; }
  if (v === 'stock' && M.isMgr(u)) { const n = lowStock().length; return n ? n + ' low' : ''; }
  if (v === 'online' && till(u)) { const n = onlineCount(); return n ? n + ' new' : ''; }
  return '';
}
function vMore() {
  const u = A.user, tabs = tabsFor(u);
  const me = S.all('attendance', a => !a.clock_out && a.staff_name === u.name)[0];
  const rest = NAV.filter(n => navOn(n) && n[3](u) && !tabs.includes(n[0]));
  const known = new Set(MORE_GROUPS.flatMap(g => g[1] || []));
  const row = ([v, l, ic]) => { const val = moreValue(v, u); return `<button class="mtile mrow" data-act="sh_nav" data-v="${v}"><span class="mr-ic">${icon(ic)}</span><b>${esc(label(v, l))}</b>${val ? `<span class="mr-val">${val}</span>` : ''}<span class="mr-go">${icon('chev')}</span></button>`; };
  const groups = MORE_GROUPS.map(([g, vs]) => [g, rest.filter(n => vs ? vs.includes(n[0]) : !known.has(n[0]))]).filter(g => g[1].length);
  const logo = M.settings().logo;
  return `<div class="more-me card">${logoHtml(logo, logoStyle(M.settings()), M.bizName(), 'bmark mm-logo')}<div class="grow"><b>${esc(M.bizName())}</b><span class="mut small">${esc(shownName(u))}${me ? ' · in since ' + new Date(me.clock_in).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''}</span></div><button class="btn sm" data-act="sh_lock">Lock</button></div>
    ${groups.map(([g, L]) => `<h3 class="mg-h">${esc(g)}</h3><div class="mgrid mlist">${L.map(row).join('')}</div>`).join('')}
    ${NAV.some(n => navLocked(n, u)) ? `<h3 class="mg-h">Add to your plan</h3><p class="mut small" style="margin:-2px 4px 8px">Your business type can use these too. Tap one to see the price.</p>
    <div class="mlist">${NAV.filter(n => navLocked(n, u)).map(([v, l, ic, , part]) => `<button class="mtile mrow locked" data-act="sh_locked" data-v="${part}"><span class="mr-ic">${icon(ic)}</span><b>${esc(label(v, l))}</b><span class="mr-go">${icon('lock')}</span></button>`).join('')}</div>` : ''}
    <h3 class="mg-h">This phone and me</h3>
    <div class="mlist"><div class="mrow mr-tools">${langButton('btn')}<button class="btn" data-act="sh_lite">${Lite.isOn() ? '📶 Tiny data mode: on' : '📶 Tiny data mode: off'}</button></div></div>
    <div class="row more-end"><button class="btn" data-act="sh_lock">Lock the screen</button><button class="btn" data-act="sh_out">Clock out</button></div>
    ${helpBtn('btn ghost block') ? `<div style="margin-top:12px">${helpBtn('btn ghost block')}</div>` : ''}`;
}

function screen() {
  if (needsSetup()) return vSetup();
  if (!A.user) return vLogin();
  const u = A.user;
  if (!allowed(u, A.view)) A.view = floor(u) ? M.home() : u.role === 'event_lead' ? 'docs' : u.role === 'bar' ? 'bar' : 'kitchen';
  if (A.view === 'order' && !A.orderId && !document.querySelector('.ord')) { /* draft bill */ }
  const v = { checks: vChecks, mine: vMine, watch: vWatch, giftcards: vGiftCards, licence: vLicence, books: vBooks, taxes: vTaxes, giving: vGiving, members: vMembers, services: vServices, rentals: vRentals, production: vProduction, distributors: vDistributors, deliveries: vDeliveries, agent: vAgent, repairs: vRepairs, bookings: vBookings, gate: vGate, empties: vEmpties, nightcount: vNightCount, claims: vClaims, layaway: vLayaway, tailoring: vTailoring, more: vMore, today: vToday, tables: vTables, sell: vSell, order: vOrder, orders: vOrders, kitchen: () => vKitchen('kitchen'), bar: () => vKitchen('bar'), settings: vSettings, rooms: vRooms, docs: () => vDocs((t, head) => t === 'events' ? vEvents(head) : vTeam(head)), money: vMoney, dash: vDash, stock: vStock, customers: vCustomers, club: vClub, online: vOnline, team: vStaffPage }[A.view] || vTables;
  return shell(v());
}

function draw() {
  if (S.meta.account && !started) { started = true; Y.start(); }
  applyCountry();
  if (A.view !== 'settings') setDraft(null);
  applyTheme(M.settings());
  Lang.apply(A.user || picked());
  const main = $('#main'), y = main ? main.scrollTop : 0, view = A.view;
  // keep what someone is typing (search boxes, notes)
  const f = document.activeElement, fid = f && f.id && $('#app').contains(f) ? f.id : null, sel = fid && f.selectionStart;
  try { $('#app').innerHTML = screen(); }
  catch (e) { console.error(e); $('#app').innerHTML = `<div class="login"><h1>Something went wrong</h1><p class="sub">${esc(e.message)}</p><button class="btn pri" onclick="location.reload()">Reload</button></div>`; }
  const m2 = $('#main'); if (m2 && view === lastView) m2.scrollTop = y; lastView = view;
  if (fid) { const n = document.getElementById(fid); if (n) { n.focus(); try { n.setSelectionRange(sel, sel); } catch (e) {} } }
}
let lastView = '';

// Data changed (here, from another device, or the sync status): redraw without
// interrupting someone who is typing.
const later = (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => { if (!busyTyping()) draw(); else later(); }, 250); }; })();
const busyTyping = () => { const a = document.activeElement; return a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && !modalOpen() && $('#app').contains(a) && a.id !== 'od-q'; };
// A new online order: ring and show a banner on tills.
let knownNew = null;
function ring() {
  try { const C = new (window.AudioContext || window.webkitAudioContext)(); [0, .25, .5].forEach(d => { const o = C.createOscillator(), g = C.createGain(); o.frequency.value = 880; o.connect(g); g.connect(C.destination); g.gain.setValueAtTime(.25, C.currentTime + d); g.gain.exponentialRampToValueAtTime(.001, C.currentTime + d + .2); o.start(C.currentTime + d); o.stop(C.currentTime + d + .22); }); } catch (e) {}
}
function checkNew() {
  const ids = new Set(newOrders().map(o => o.id));
  if (knownNew && A.user && till(A.user)) { const fresh = [...ids].filter(i => !knownNew.has(i)); if (fresh.length) { ring(); toast('🛎 New online order! Open “Online orders”.'); } }
  knownNew = ids;
}
S.on(t => {
  if (t !== 'sync' && t !== 'meta') { checkNew(); if (A.user) autoPrintTick(); }
  if (t === 'sync' && A.user) autoBackupTick();
  if (t === 'sync' || t === 'meta') { const p = $('#syncpill'); if (p) p.innerHTML = syncPill(); const ob = $('#offbar'); if (ob) ob.innerHTML = offBar() + licenceBar() + nightBar(); if (t === 'sync') return; }
  if (modalOpen()) return;      // payment and edit windows refresh themselves
  later();
});

acts.dm_bar = () => acts.dm_type();
acts.dm_exit = () => leaveDemo();
acts.dm_type = async () => {
  const { openModal, mhead } = await import('./ui.js');
  openModal(`${mhead('Show another business')}<p class="mut small" style="margin-top:0">The demo starts again with sample data for that type of business.</p>
    <div class="mgrid" id="dm-types">${DEMO_TYPES.map(k => `<button class="mtile" data-act="dm_go" data-v="${k}"><span>${esc(TYPES[k].label)}</span></button>`).join('')}</div>`);
};
acts.dm_go = el => startDemo(el.dataset.v);
acts.sh_nav = (el, ev) => { ev && ev.preventDefault(); A.view = el.dataset.v; A.orderId = null; A.tab = el.dataset.tab || null; render(); };
acts.sh_locked = (el, ev) => { ev && ev.preventDefault(); A.view = 'licence'; A.want = el.dataset.v; A.orderId = null; render(); };
acts.sh_cur = el => { M.setCur(el.dataset.v); render(); };
acts.sh_sync = async () => { await Y.run(true); toast(Y.status.error ? 'Sync problem: ' + Y.status.error : !Y.status.online ? 'Offline. Sales are saved on this device and upload when the internet is back.' : 'Up to date'); };
acts.sh_lock = () => lock();
acts.sh_lite = () => { Lite.set(!Lite.isOn()); toast(Lite.isOn() ? 'Tiny data mode is on: less data, faster on slow phones' : 'Tiny data mode is off'); render(); };
acts.sh_out = async () => {
  const { ask } = await import('./ui.js');
  if (!(await ask('Clock out?', esc(A.user.name) + ', this ends your shift.', 'Clock out'))) return;
  M.clockOut(A.user); toast(A.user.name + ' clocked out. Goodbye!'); lock();
};
function lock() {
  if (A.user) M.log('Locked the screen');
  A.user = null; S.ctx.actor = ''; A.view = M.home(); A.orderId = null;
  try { localStorage.removeItem('bd-user'); } catch (e) {}
  if (modalOpen()) closeModal();
  render();
}

// auto-lock
for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { lastUse = Date.now(); try { if (A.user) localStorage.setItem('bd-user', JSON.stringify({ id: A.user.id, at: lastUse })); } catch (x) {} }, true);
setInterval(() => { if (A.user && !['kitchen', 'bar'].includes(A.user.role) && Date.now() - lastUse > LOCK_MIN * 60000) lock(); }, 30000);
// keep "15 min ago" and late tables fresh
setInterval(() => { if (A.user && !modalOpen() && !busyTyping()) draw(); }, 60000);

async function boot() {
  try {
    // ?demo=restaurant (or any type) opens the demo with sample data
    const want = new URLSearchParams(location.search).get('demo');
    if (want != null) { startDemo(TYPES[want] ? want : 'shop'); return; }
    let fresh = false; try { fresh = isDemo() && !!localStorage.getItem('bd-demo-new'); } catch (e) {}
    if (fresh) await wipeDemoStore();
    await S.load();
    if (fresh || (isDemo() && !S.meta.device)) { $('#app').innerHTML = '<div class="boot"><p>Making the demo…</p></div>'; await buildDemo(demoType()); try { localStorage.removeItem('bd-demo-new'); } catch (e) {} }
    wire();
    setGate(allowTap); detectStore();
    setRender(draw);
    try {
      const s = JSON.parse(localStorage.getItem('bd-user') || 'null');
      const st = s && S.get('staff', s.id);
      if (st && st.active !== false && Date.now() - s.at < LOCK_MIN * 60000) { A.user = st; S.ctx.actor = st.name; A.view = st.role === 'kitchen' ? 'kitchen' : st.role === 'bar' ? 'bar' : M.isMgr(st) ? 'today' : M.home(); }
    } catch (e) {}
    draw();
  } catch (e) {
    console.error(e);
    $('#app').innerHTML = `<div class="login"><h1>Could not start</h1><p class="sub">${esc(e.message || e)}</p><p class="sub">Private browsing can block storage. Open the app in a normal browser window.</p></div>`;
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => setTimeout(Lite.applyLite, 500)).catch(() => {});
  Lite.applyLite();
  // the internet got slower or faster: tiny data mode on Automatic follows it
  const c = navigator.connection; if (c && c.addEventListener) c.addEventListener('change', () => { const was = document.documentElement.classList.contains('lite'); if (Lite.applyLite() !== was) render(); });
}
boot();
