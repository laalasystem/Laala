// LaaLa Console (admin.html): the product owner and their team run LaaLa here.
// Clients, payments, renewals, resellers, plans and prices, support, the team and who did what.
// It never shows a client's sales or records. What each person can do is checked again by the database.
import { APP, SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { TYPES, MODULES, switched, PLANS_START, ADDONS_START, PLAN_NAMES } from './modules.js';
import { esc, toast } from './util.js';

const $ = s => document.querySelector(s);
const sb = window.__MOCK_SB__ || (SUPABASE_URL && SUPABASE_KEY && window.supabase
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, storageKey: 'bd-admin' } }) : null);

const V = { step: 'signin', err: '', note: '', busy: '', email: '', me: null, page: 'home', cid: null, ctab: 'overview', more: false,
  clients: [], pays: [], reqs: [], plat: {}, rs: [], rmap: {}, income: [], log: [], team: null, detail: {},
  f: 'all', q: '', pf: 'pending', lq: '', edit: null, rsEdit: null, tEdit: null, sent: {} };
const PLANS = ['Trial', 'Starter', 'Business', 'Pro'];
const ROLES = { owner: 'Owner', manager: 'Manager', payments: 'Payments', support: 'Support', resellers: 'Resellers', viewer: 'Viewer' };
const ROLE_NOTE = { manager: 'Everything except prices, deleting a business and the team.', payments: 'Checks and confirms payments, sends reminders, sees money collected.',
  support: 'Adds clients, edits their details and notes, sends reminders.', resellers: 'Adds resellers and marks them paid.', viewer: 'Looks only. Sees money collected.' };
const PERMS = [['clients', 'Add clients, edit details and notes'], ['remind', 'Send reminders'], ['payments', 'Confirm or refuse payments'],
  ['licence', 'Change plan, parts, add-ons, paid-until date'], ['suspend', 'Suspend or reopen a client'], ['resellers', 'Add resellers and mark them paid'], ['money', 'See money collected']];
const OWNER_ONLY = [['prices', 'Change prices, plans and payment numbers'], ['delete', 'Delete a business for good'], ['team', 'Invite, change or remove team members']];
const ROLE_PERMS = { owner: [...PERMS, ...OWNER_ONLY].map(p => p[0]), manager: ['clients', 'remind', 'payments', 'licence', 'suspend', 'resellers', 'money'],
  payments: ['remind', 'payments', 'money'], support: ['clients', 'remind'], resellers: ['resellers'], viewer: ['money'] };

const usd = n => 'US$ ' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd0 = n => 'US$ ' + Math.round(Number(n || 0)).toLocaleString('en-US');
const wa = p => { let d = String(p || '').replace(/\D/g, ''); if (d.startsWith('0')) d = '231' + d.slice(1); return d; };
const today = () => new Date().toISOString().slice(0, 10);
const fmtD = d => d ? new Date(String(d).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const fmtT = t => { if (!t) return ''; const d = new Date(t), m = (Date.now() - d) / 60000;
  if (m < 1) return 'just now'; if (m < 60) return Math.round(m) + ' min ago'; if (m < 60 * 24 && d.getDate() === new Date().getDate()) return 'today ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); };
function addMonths(d, n) {
  const x = new Date((d && d > today() ? d : today()) + 'T12:00:00Z');
  const day = x.getUTCDate(); x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + n);
  const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate();
  x.setUTCDate(Math.min(day, last)); return x.toISOString().slice(0, 10);
}
const daysLeft = d => d ? Math.round((new Date(d + 'T12:00:00Z') - new Date(today() + 'T12:00:00Z')) / 86400000) : null;
const plural = (n, w, many) => n + ' ' + (n === 1 ? w : many || w + 's');
const initials = s => String(s || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
async function rpc(fn, args) { const { data, error } = await sb.rpc(fn, args || {}); if (error) throw new Error(error.message); return data; }
const can = k => !!(V.me && (V.me.perms || []).includes(k));
const appUrl = () => location.href.replace(/admin\.html.*$/, '').replace(/#.*$/, '');

// ---------------- icons (2px line, round ends) ----------------
const IC = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  clients: '<path d="M4 21V5a1 1 0 0 1 1-1h9l6 6v11z"/><path d="M8 13h8M8 17h5"/>',
  payments: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/>',
  renewals: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  resellers: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3 3-5 6-5s6 2 6 5M17 11h4M19 9v4"/>',
  plans: '<path d="M4 6h16M4 12h10M4 18h6"/>',
  support: '<path d="M21 12a8 8 0 0 1-11.5 7.2L4 20l1-4.5A8 8 0 1 1 21 12z"/>',
  team: '<circle cx="8" cy="9" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M2 20c0-3 3-5 6-5s6 2 6 5M15 15c3 0 6 1.5 6 4"/>',
  log: '<path d="M4 4h16v16H4zM8 9h8M8 13h8M8 17h4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  wa: '<path d="M21 12a8 8 0 0 1-11.5 7.2L4 20l1-4.5A8 8 0 1 1 21 12z"/><path d="M9 10c.5 2 2 3.5 4 4"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  check: '<path d="M5 12l5 5 9-10"/>', refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>', down: '<path d="M12 4v12M6 11l6 6 6-6M5 20h14"/>',
};
const ic = k => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${IC[k] || ''}</svg>`;

// ---------------- pages ----------------
const PAGES = [
  ['home', 'Home', () => true], ['clients', 'Clients', () => true], ['payments', 'Payments', () => can('money')], ['renewals', 'Renewals', () => true],
  ['resellers', 'Resellers', () => can('resellers')], ['plans', 'Plans and prices', () => true], ['support', 'Support', () => true],
  ['-'], ['team', 'Team', () => can('team')], ['log', 'Who did what', () => true], ['settings', 'Settings', () => true]];
const pageOk = p => { const x = PAGES.find(q => q[0] === p); return p === 'client' || !!(x && x[2] && x[2]()); };

// ---------------- numbers used on several pages ----------------
const live = () => V.clients.filter(c => c.status !== 'suspended');
const soonOf = c => { const d = daysLeft(c.licence_until); return c.status !== 'suspended' && d != null && d >= 0 && d <= (V.plat.remind_days || 7); };
const notJoined = c => !c.owner_joined && c.status !== 'suspended';
const quiet = c => c.owner_joined && c.status !== 'suspended' && (!c.last_used || (Date.now() - new Date(c.last_used)) > 14 * 86400000);
const pending = () => V.pays.filter(p => p.status === 'pending');
const monthly = c => c.plan && c.plan !== 'Trial' && ['paid', 'grace'].includes(c.state) ? Number(c.price_monthly || 0) : 0;
function counts() {
  const L = live();
  return { all: V.clients.length, paying: L.filter(c => c.state === 'paid' && c.plan !== 'Trial').length, trial: L.filter(c => c.state === 'trial').length,
    trialSoon: L.filter(c => c.state === 'trial' && soonOf(c)).length, grace: V.clients.filter(c => c.state === 'grace').length, ro: V.clients.filter(c => c.state === 'readonly').length,
    soon: L.filter(soonOf).length, mrr: V.clients.reduce((a, c) => a + monthly(c), 0), owed: V.rs.reduce((a, r) => a + Number(r.owed || 0), 0),
    wait: pending().length, nj: V.clients.filter(notJoined).length, reqs: V.reqs.length };
}
function statusTag(c) {
  if (c.status === 'suspended') return '<span class="tag red">Suspended</span>';
  const d = daysLeft(c.licence_until);
  if (d == null) return '<span class="tag">No end date</span>';
  if (c.state === 'readonly') return `<span class="tag red">Read-only · ended ${plural(-d, 'day')} ago</span>`;
  if (c.state === 'grace') return `<span class="tag red">Ended ${plural(-d, 'day')} ago · grace</span>`;
  if (d <= (V.plat.remind_days || 7)) return `<span class="tag gold">${c.plan === 'Trial' ? 'Trial ends' : 'Ends'} in ${plural(d, 'day')}</span>`;
  return c.plan === 'Trial' ? `<span class="tag blue">Free trial · ${plural(d, 'day')} left</span>` : '<span class="tag green">Paid</span>';
}
const FILTERS = [['all', 'All', () => true], ['trial', 'Free trial', c => c.state === 'trial'], ['paid', 'Paid', c => c.state === 'paid'], ['soon', 'Ends soon', soonOf],
  ['grace', 'Grace days', c => c.state === 'grace'], ['readonly', 'Read-only', c => c.state === 'readonly'], ['suspended', 'Suspended', c => c.status === 'suspended'],
  ['founding', 'Founding', c => c.founding], ['nojoin', 'Not signed up', notJoined]];
function reminder(c) {
  const d = daysLeft(c.licence_until), when = d >= 0 ? `ends in ${plural(d, 'day')} (${fmtD(c.licence_until)})` : `ended on ${fmtD(c.licence_until)}`;
  return `Hello, your ${APP.name} ${c.plan === 'Trial' ? 'free trial' : 'licence'} for ${c.name} ${when}. Renew in the app: Licence → choose your plan → pay with Orange Money or MTN MoMo. Thank you!`;
}
const signupMsg = c => `Hello, your ${APP.name} account for ${c.name} is ready. Open ${appUrl()} , tap "Create your login" and use the email ${c.owner_email}. Call us if you need help.`;
const waLink = (phone, text) => `https://wa.me/${wa(phone)}?text=${encodeURIComponent(text)}`;
const typeLabel = t => (TYPES[t] || {}).label || t || '';

// ---------------- drawing ----------------
function draw() {
  const app = $('#app');
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', '#073B2C');
  if (!sb) { app.innerHTML = loginWrap('<h2>Not connected yet</h2><p class="mut">Fill in the database address in <b>js/config.js</b> first.</p>'); return; }
  if (V.busy) { app.innerHTML = `<div class="boot"><div><img src="img/laala-mark.svg" alt=""><p>${esc(V.busy)}</p></div></div>`; return; }
  if (V.step === 'signin' || V.step === 'signup') { app.innerHTML = signinHtml(); return; }
  if (V.step === 'denied') { app.innerHTML = loginWrap(`<h2>Not allowed</h2><p class="mut">This login is not on the ${esc(APP.name)} team. If the owner invited you, sign in with the email they invited.</p><button class="btn block lg" data-act="out">Sign out</button>`); return; }
  if (!pageOk(V.page)) V.page = 'home';
  // Phone status bar: dark green on sign-in, the page colour inside (on laptops the side menu is green).
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', matchMedia('(max-width:860px)').matches ? '#F7F1E3' : '#073B2C');
  const y = window.scrollY, keep = V.page === V._lastPage;
  app.innerHTML = shellHtml();
  V._lastPage = V.page;
  if (keep) window.scrollTo(0, y);
}
function loginWrap(inner) {
  return `<div class="login"><div class="art"><div class="brand"><img src="img/laala-mark.svg" alt=""><div><h1>${esc(APP.name)} Console</h1><p class="lead">Run ${esc(APP.name)} from here.</p></div></div>
    <ul class="why"><li><b>Clients and licences</b><span>Add businesses, see who is on trial, who paid and who ends soon.</span></li>
      <li><b>Payments</b><span>Check Orange Money and MTN MoMo payments and renew licences.</span></li>
      <li><b>Your team</b><span>Give each person only the parts they need. Every change is written down.</span></li></ul>
    <p class="slogan foot">${esc(APP.slogan || 'Run your business on trust.')}</p></div><div class="form"><div>${inner}</div></div></div>`;
}
function signinHtml() {
  const up = V.step === 'signup';
  return loginWrap(`<h2>${up ? 'Create your console login' : 'Sign in'}</h2><p class="mut" style="margin:0 0 16px">${up ? 'Use the email the owner invited, or yours if you are the owner.' : 'For the LaaLa team only.'}</p>
    ${V.err ? `<div class="warnbox" role="alert">${esc(V.err)}</div>` : ''}${V.note ? `<div class="info">${esc(V.note)}</div>` : ''}
    <label class="f">Email<input id="a-email" type="email" autocomplete="username" value="${esc(V.email)}" autofocus></label>
    <label class="f">Password<input id="a-pw" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" data-enter="${up ? 'signup' : 'signin'}"></label>
    <button class="btn pri block lg" data-act="${up ? 'signup' : 'signin'}">${up ? 'Create login' : 'Sign in'}</button>
    <p class="small" style="text-align:center;margin:16px 0 0">${up ? '<a href="#" data-act="mode" data-v="signin">I already have a login</a>' : '<a href="#" data-act="mode" data-v="signup">First time? Create your login</a>'}</p>`);
}
function navHtml() {
  const k = counts(), badge = { payments: [k.wait, true, 'a-wait'], renewals: [k.soon + k.grace], support: [k.reqs + k.nj], clients: [k.all] };
  return PAGES.map(p => {
    if (p[0] === '-') return '<hr>';
    if (!p[2]()) return '';
    const b = badge[p[0]], on = V.page === p[0] || (p[0] === 'clients' && V.page === 'client');
    return `<a href="#/${p[0]}" data-act="go" data-v="${p[0]}" class="${on ? 'on' : ''}" ${on ? 'aria-current="page"' : ''}>${ic(p[0])}${esc(p[1])}${b ? `<span class="cnt${b[1] && b[0] ? ' hot' : ''}${b[0] ? '' : ' zero'}"${b[2] ? ` id="${b[2]}"` : ''}>${b[0]}</span>` : ''}</a>`;
  }).join('');
}
function shellHtml() {
  const me = V.me || {}, k = counts();
  const bottom = [['home', 'Home'], ['clients', 'Clients'], can('money') ? ['payments', 'Payments'] : ['renewals', 'Renewals'], can('money') ? ['renewals', 'Renewals'] : ['support', 'Support']];
  const bc = { payments: k.wait, renewals: k.soon + k.grace, support: k.reqs + k.nj };
  return `<div class="shell"><aside class="side"><a class="brand" href="#/home" data-act="go" data-v="home"><img src="img/laala-mark.svg" alt=""><div><b>${esc(APP.name)}</b><span>CONSOLE</span></div></a>
    <nav aria-label="Console">${navHtml()}</nav>
    <div class="me"><div class="av ${me.role === 'owner' ? 'gold' : ''}">${esc(initials(me.name || me.email))}</div><div style="min-width:0"><b>${esc(me.name || (me.email || '').split('@')[0])}</b><br><small>${esc(ROLES[me.role] || '')}${me.role === 'owner' ? ' · full access' : ''}</small></div></div></aside>
    <main class="page" id="main">${pageHtml()}</main></div>
    <nav class="bottom" aria-label="Console">${bottom.map(([p, l]) => `<a href="#/${p}" data-act="go" data-v="${p}" class="${V.page === p ? 'on' : ''}">${ic(p)}${l}${bc[p] != null ? `<span class="cnt${bc[p] ? '' : ' zero'}">${bc[p]}</span>` : ''}</a>`).join('')}
      <a href="#" data-act="more" class="${V.more ? 'on' : ''}">${ic('more')}More</a></nav>
    <div class="sheet${V.more ? ' open' : ''}" data-act="moreclose"><div class="in"><nav>${PAGES.filter(p => p[0] !== '-' && p[2]()).map(p => `<a href="#/${p[0]}" data-act="go" data-v="${p[0]}">${ic(p[0])}${esc(p[1])}</a>`).join('')}</nav></div></div>
    ${V.edit ? formHtml() : ''}${V.tEdit ? teamFormHtml() : ''}`;
}
function pageHtml() {
  switch (V.page) {
    case 'clients': return clientsPage(); case 'client': return clientPage(); case 'payments': return paymentsPage(); case 'renewals': return renewalsPage();
    case 'resellers': return resellersPage(); case 'plans': return plansPage(); case 'support': return supportPage(); case 'team': return teamPage();
    case 'log': return logPage(); case 'settings': return settingsPage(); default: return homePage();
  }
}
const head = (title, sub, right = '') => `<div class="head"><div class="t"><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${right}
  <button class="btn ghost hide-phone" data-act="reload" title="Refresh">${ic('refresh')}<span class="hide-phone">Refresh</span></button></div>`;
const addBtn = () => can('clients') ? '<button class="btn pri" data-act="new">+ Add a client</button>' : '';
const privacy = (w = 'You and your team see each client\'s plan and licence only. Their sales, stock and money stay private to them.') => `<p class="privacy">${ic('lock')}${w}</p>`;

// ----- Home -----
function homePage() {
  const k = counts(), h = new Date().getHours(), hi = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const name = (V.me.name || '').split(' ')[0];
  const inc = V.income || [], thisM = inc.length ? Number(inc[inc.length - 1].usd) : 0, lastM = inc.length > 1 ? Number(inc[inc.length - 2].usd) : 0;
  const kp = (l, v, s, cls = '') => `<div class="card kpi ${cls}"><div class="l">${l}</div><div class="v num">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;
  const kpis = [
    can('money') ? kp('Money each month', usd0(k.mrr), 'from ' + plural(k.paying, 'paying client')) : kp('Clients', k.all, plural(live().length, 'active business', 'active businesses')),
    kp('Paying clients', k.paying, 'of ' + plural(k.all, 'business', 'businesses')),
    kp('On free trial', k.trial, k.trialSoon ? k.trialSoon + ' end this week' : 'none end this week'),
    `<div class="card kpi"><div class="l">Ended, not renewed</div><div class="v num${k.grace + k.ro ? ' red' : ''}">${k.grace + k.ro}</div><div class="s">${k.grace} in grace, ${k.ro} read-only</div></div>`,
    can('money') ? kp('Collected this month', usd0(thisM), (lastM ? usd0(lastM) + ' last month' : 'confirmed payments') + (k.owed ? ' · ' + usd0(k.owed) + ' owed to resellers' : ''), 'dark') : ''].join('');
  const todo = [
    k.wait && (can('payments') || can('money')) ? ['hot', k.wait, 'Payments to check', 'Look for each transaction ID in your Orange Money or MTN MoMo messages', 'payments', 'Check'] : null,
    k.soon ? ['', k.soon, 'Licences end soon', `In the next ${V.plat.remind_days || 7} days. Send each owner a WhatsApp reminder.`, 'renewals', can('remind') ? 'Remind' : 'See'] : null,
    k.grace ? ['bad', k.grace, 'Ended, in grace days', 'They become read-only soon', 'renewals', can('remind') ? 'Remind' : 'See'] : null,
    k.nj ? ['', k.nj, 'Owners not signed up yet', 'Help them create their login', 'support', 'Help'] : null,
    k.owed && can('resellers') ? ['', V.rs.filter(r => Number(r.owed) > 0).length, 'Resellers to pay', usd(k.owed) + ' earned', 'resellers', 'Pay'] : null,
    k.reqs ? ['bad', k.reqs, 'Asked to delete their business', can('delete') ? 'Only you can do this. Call the owner first.' : 'Only the owner can do this', 'support', 'Open'] : null].filter(Boolean);
  const six = inc.slice(-6), max = Math.max(1, ...six.map(m => Number(m.usd)));
  const newest = [...V.clients].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 5);
  return `${head(`${hi}${name ? ', ' + esc(name) : ''}`, new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
      `<label class="search"><span class="hide-phone" style="position:absolute;left:-9999px">Find a client</span>${ic('search')}<input id="h-q" placeholder="Find a client, email or phone" data-enter="hsearch" aria-label="Find a client"></label>${addBtn()}`)}
    <div class="kpis">${kpis}</div>
    ${can('money') && pending().length ? paysToCheck(pending()) : ''}
    ${V.reqs.length && can('delete') ? reqsCard() : ''}
    <div class="cols"><section class="card wide" style="display:block"><div class="ch"><h2>To do today</h2><span class="r mut small">${todo.length ? plural(todo.length, 'thing') : ''}</span></div>
      ${todo.length ? `<div class="todo">${todo.map(t => `<div class="it ${t[0]}"><span class="tag ${t[0] === 'hot' ? 'solid' : t[0] === 'bad' ? 'red' : 'green'}">${t[1]}</span><div class="tx"><b>${t[2]}</b><div>${t[3]}</div></div><a href="#/${t[4]}" data-act="go" data-v="${t[4]}">${t[5]}</a></div>`).join('')}</div>`
        : `<div class="done">${ic('check')} All done. Nothing is waiting for you.</div>`}</section>
      ${can('money') ? `<section class="card narrow" style="display:block"><div class="ch"><h2>Money collected, last 6 months</h2></div>
        ${six.some(m => Number(m.usd) > 0) ? `<div class="chart" role="img" aria-label="Money collected each month">${six.map((m, i) => `<div class="b${i === six.length - 1 ? ' now' : ''}"><span>${Math.round(m.usd).toLocaleString('en-US')}</span><i style="height:${Math.max(2, Math.round(Number(m.usd) / max * 120))}px"></i></div>`).join('')}</div>
        <div class="chartx">${six.map(m => `<span>${new Date(m.month + '-15').toLocaleDateString('en-GB', { month: 'short' })}</span>`).join('')}</div>`
        : `<div class="chart-empty">${ic('check')}<div><b>No money collected yet</b><span>When you confirm a client's payment, each month shows here as a bar.</span></div></div>`}
        <div class="facts" style="margin-top:14px;grid-template-columns:repeat(3,minmax(0,1fr))">${PLAN_NAMES.map(p => `<div><div class="l">${p}</div><div class="v">${live().filter(c => c.plan === p && c.state !== 'readonly').length}</div></div>`).join('')}</div></section>` : ''}</div>
    <div class="cols"><section class="card flush wide" style="display:block"><div class="ch" style="padding-top:12px"><h2>Newest clients</h2><a class="r small" href="#/clients" data-act="go" data-v="clients">See all ${V.clients.length}</a></div>
      <div class="tw"><table class="newest"><thead><tr><th>Business</th><th>Type</th><th>Plan</th><th>Licence</th></tr></thead><tbody>
      ${newest.length ? newest.map(c => `<tr class="click" data-act="open" data-id="${c.id}"><td><b>${esc(c.name)}</b><div class="sub">${c.owner_joined ? esc(c.owner_email || '') : 'Not signed up yet'}</div></td><td class="ty">${esc(typeLabel(c.type))}</td>
        <td class="pl">${esc(c.plan === 'Trial' ? 'Free trial' : c.plan || '—')}${c.founding ? ' <span class="tag blue">Founding</span>' : ''}</td><td class="st">${statusTag(c)}${c.pending ? ' <span class="tag gold">payment to check</span>' : ''}</td></tr>`).join('')
        : `<tr><td colspan="4" class="empty">No clients yet. Tap “Add a client”.</td></tr>`}</tbody></table></div></section>
      <section class="card narrow" style="display:block"><div class="ch"><h2>Who did what</h2><a class="r small" href="#/log" data-act="go" data-v="log">All</a></div>${feedHtml(V.log.slice(0, 40), 6)}</section></div>
    ${privacy()}`;
}
function feedHtml(L, most = Infinity) {
  if (!L.length) return '<p class="mut">Nothing yet. Every change made in the console shows here, with who made it.</p>';
  const mine = (V.me.name || V.me.email);
  // The same person doing the same thing several times in a row shows once, with "× N".
  const G = [];
  for (const e of L) { const p = G[G.length - 1]; if (p && p.who === e.who && p.action === e.action && (p.detail || '') === (e.detail || '')) p.n++; else G.push({ ...e, n: 1 }); }
  L = G.slice(0, most);
  return `<div class="feed">${L.map(e => `<div class="e"><div class="av ${e.role === 'owner' ? 'gold' : e.role === 'support' ? 'sand' : ''}">${esc(initials(e.who))}</div>
    <div><b>${esc(e.who === mine ? 'You' : e.who || 'Someone')}</b>${e.role && e.who !== mine ? ` <span class="mut small">(${esc(ROLES[e.role] || e.role)})</span>` : ''} ${esc(e.action.charAt(0).toLowerCase() + e.action.slice(1))}${e.detail ? ': ' + esc(e.detail) : ''}${e.n > 1 ? ` <span class="tag">× ${e.n}</span>` : ''}<div class="w">${esc(fmtT(e.at))}</div></div></div>`).join('')}</div>`;
}
function paysToCheck(L) {
  return `<section class="card warm"><div class="ch"><h2>Payments to check</h2></div><p class="mut small" style="margin:-4px 0 8px">Look for each transaction ID in your Orange Money or MTN MoMo messages. Confirm only what you received.</p>
    <div class="tw"><table><tbody>${L.map(p => `<tr><td><a href="#/client/${p.business_id}" data-act="open" data-id="${p.business_id}"><b>${esc(p.business)}</b></a><div class="sub">${p.kind === 'addon' ? 'Add-on: ' + esc(addonText(p.addons)) + (p.note ? ' · ' + esc(p.note) : '') : esc(p.plan) + ' · ' + (p.billing === 'annual' ? '12 months' : '1 month') + (p.addons && Object.keys(p.addons).length ? ' + ' + esc(addonText(p.addons)) : '')}${Number(p.discount_pct) ? ' · ' + p.discount_pct + '% off' : ''}</div></td>
      <td><b class="money">${usd(p.amount_usd)}</b><div class="sub">${esc(p.method)}</div></td><td>ID <b>${esc(p.ref)}</b><div class="sub">${esc(p.payer_phone || '')} · ${esc(fmtT(p.created_at))}</div></td>
      <td class="right nowrap">${can('payments') ? `<button class="btn sm danger" data-act="reject" data-id="${p.id}">Not received</button> <button class="btn sm go" data-act="confirm" data-id="${p.id}">Confirm</button>` : '<span class="mut small">Waiting for someone who can confirm</span>'}</td></tr>`).join('')}</tbody></table></div></section>`;
}
function reqsCard() {
  return `<section class="card warn" id="a-reqs"><div class="ch"><h2>Asked to delete their business</h2></div><p class="mut small" style="margin:-4px 0 8px">Call or WhatsApp the owner first to be sure. Deleting removes the business and all its records and cannot be undone. Then remove their logins in Supabase → Authentication.</p>
    <div class="tw"><table><tbody>${V.reqs.map(r => `<tr><td><b>${esc(r.business)}</b><div class="sub">${esc(r.by_email || '')} · ${esc(fmtT(r.created_at))}</div></td><td>${esc(r.note || '')}</td>
      <td class="right">${can('delete') ? `<button class="btn sm danger" data-act="delbiz" data-id="${r.business_id}" data-n="${esc(r.business)}">Delete for good</button>` : '<span class="mut small">Only the owner can delete</span>'}</td></tr>`).join('')}</tbody></table></div></section>`;
}

// ----- Clients -----
function clientsPage() {
  const fl = (FILTERS.find(f => f[0] === V.f) || FILTERS[0])[2], q = V.q.toLowerCase();
  const L = V.clients.filter(c => fl(c) && (!q || (c.name + ' ' + (c.owner_email || '') + ' ' + (c.contact_phone || '') + ' ' + typeLabel(c.type)).toLowerCase().includes(q)));
  return `${head('Clients', plural(V.clients.length, 'business', 'businesses') + ' use ' + esc(APP.name), addBtn())}
    <div class="row" style="flex-wrap:wrap"><label class="search" style="flex:1 1 300px">${ic('search')}<input id="a-q" placeholder="Search by name, email, phone or type" value="${esc(V.q)}" data-in="q" aria-label="Search clients"></label>
      <button class="btn" data-act="csv">${ic('down')}Download list</button></div>
    <div class="chips">${FILTERS.map(([k, l, f]) => `<button class="chip${V.f === k ? ' on' : ''}" data-act="filt" data-v="${k}">${l} (${V.clients.filter(f).length})</button>`).join('')}</div>
    <div class="card flush tw"><table><thead><tr><th>Business</th><th>Type</th><th>Plan</th><th>Paid until</th><th>Owner</th><th>Last used</th></tr></thead><tbody>
    ${L.length ? L.map(c => `<tr class="click" data-act="open" data-id="${c.id}"><td><b>${esc(c.name)}</b>${c.contact_phone ? '<div class="sub">' + esc(c.contact_phone) + '</div>' : ''}</td>
      <td>${esc(typeLabel(c.type))}${V.rmap[c.id] ? '<br><span class="tag">via ' + esc(V.rmap[c.id]) + '</span>' : ''}${(V.smap || {})[c.id] === 'self' ? '<br><span class="tag blue">Signed up in the app</span>' : ''}${copiesOf(c).length ? '<br><span class="tag gold">Looks like a copy</span>' : ''}</td>
      <td>${esc(c.plan === 'Trial' ? 'Free trial' : c.plan || '—')}${c.billing && c.plan !== 'Trial' ? '<div class="sub">' + (c.billing === 'annual' ? 'Annual' : 'Monthly') + (c.price_monthly != null && can('money') ? ' · ' + usd(c.price_monthly) + '/mo' : '') + '</div>' : ''}${c.addons && Object.keys(c.addons).length ? '<div class="sub">+ ' + esc(addonText(c.addons, c.gift_addons)) + '</div>' : ''}${c.devices != null && c.devices_used > c.devices ? `<br><span class="tag red">${c.devices_used} devices, plan allows ${c.devices}</span>` : ''}${c.founding ? ' <span class="tag blue">Founding</span>' : ''}${c.discount && Number(c.discount.pct) && !c.founding ? ' <span class="tag">' + c.discount.pct + '% off</span>' : ''}${c.pending ? '<br><span class="tag gold">payment to check</span>' : ''}</td>
      <td>${esc(fmtD(c.licence_until))}<br>${statusTag(c)}</td>
      <td>${esc(c.owner_email || '')}<br>${c.owner_joined ? `<span class="tag green">Joined · ${plural(c.logins, 'login')}</span>` : '<span class="tag gold">Not signed up yet</span>'}</td>
      <td class="small">${c.last_used ? esc(fmtD(c.last_used)) : '<span class="mut">never</span>'}</td></tr>`).join('')
      : `<tr><td colspan="6" class="empty">${V.clients.length ? 'No client matches.' : 'No clients yet. Tap “Add a client”.'}</td></tr>`}</tbody></table></div>${privacy()}`;
}

// ----- One client -----
function clientPage() {
  const c = V.clients.find(x => x.id === V.cid);
  if (!c) return `${head('Client not found', '')}<p><a href="#/clients" data-act="go" data-v="clients">Back to clients</a></p>`;
  const D = V.detail[c.id] || {}, d = daysLeft(c.licence_until), total = c.plan === 'Trial' ? (V.plat.trial_days || 30) : c.billing === 'annual' ? 365 : 30;
  const pct = d == null ? 100 : Math.max(0, Math.min(100, Math.round(d / total * 100)));
  const mods = Object.keys(MODULES).filter(k => switched(k, { type: c.type, modules: c.modules, addons: {} }));
  const P = (D.payments || []), wait = V.pays.filter(p => p.status === 'pending' && p.business_id === c.id);
  return `<div class="crumb"><a href="#/clients" data-act="go" data-v="clients">Clients</a> / ${esc(c.name)}</div>
    <div class="head"><div class="av lg">${esc(initials(c.name))}</div><div class="t"><h1>${esc(c.name)}</h1><p>${esc(typeLabel(c.type))} · client since ${esc(fmtD(c.created_at))}${c.ref_code ? ' · referral code ' + esc(c.ref_code) : ''}</p></div>
      ${c.contact_phone ? `<a class="btn" target="_blank" rel="noopener" href="https://wa.me/${wa(c.contact_phone)}">${ic('wa')}WhatsApp owner</a>` : ''}
      ${can('clients') ? '<button class="btn" data-act="edit">Edit</button>' : ''}${can('licence') ? '<button class="btn pri" data-act="edit" data-v="pay">Record a payment</button>' : ''}</div>
    <div class="cols"><div class="wide">
      <section class="card"><div class="ch"><h2>Licence</h2>${statusTag(c)}${c.pending ? ' <span class="tag gold">Payment to check</span>' : ''}</div>
        ${(V.lmap || {})[c.id] ? `<div class="lic-code"><div><div class="l">Licence code</div><div class="v" id="c-code">${esc(V.lmap[c.id])}</div></div><button class="btn" data-act="cert">${ic('clients')}Licence certificate (PDF)</button></div>` : ''}
        <div class="facts"><div><div class="l">Plan</div><div class="v">${esc(c.plan === 'Trial' ? 'Free trial' : (c.plan || '—') + ', ' + (c.billing === 'annual' ? 'annual' : 'monthly'))}</div></div>
          ${can('money') && c.price_monthly != null ? `<div><div class="l">Price</div><div class="v money" style="font-size:20px">${usd(c.price_monthly)}<span class="mut small" style="font-family:var(--body);font-weight:500"> / month</span></div>${c.founding ? '<div class="small" style="color:var(--gold-ink);font-weight:700">Founding ' + (V.plat.founding_pct ?? 30) + '% off</div>' : c.discount && Number(c.discount.pct) ? '<div class="small mut">' + c.discount.pct + '% off · ' + esc(c.discount.why || '') + '</div>' : ''}</div>` : ''}
          <div><div class="l">Paid until</div><div class="v">${esc(fmtD(c.licence_until))}</div><div class="small mut">${d == null ? '' : d >= 0 ? plural(d, 'day') + ' left' : 'ended ' + plural(-d, 'day') + ' ago'}</div></div></div>
        <div class="bar ${d != null && d < 0 ? 'red' : d != null && d <= (V.plat.remind_days || 7) ? 'gold' : ''}" style="margin-top:14px"><i style="width:${pct}%"></i></div>
        ${wait.map(p => `<div class="todo" style="margin-top:14px"><div class="it hot" style="flex-wrap:wrap"><div class="tx"><b>${usd(p.amount_usd)} by ${esc(p.method)}</b><div>ID ${esc(p.ref)} · ${esc(p.payer_phone || '')} · ${esc(fmtT(p.created_at))}</div></div>
          ${can('payments') ? `<button class="btn sm danger" data-act="reject" data-id="${p.id}">Not received</button><button class="btn sm go" data-act="confirm" data-id="${p.id}">Confirm</button>` : ''}</div></div>`).join('')}
        ${c.contact_phone && can('remind') && (soonOf(c) || ['grace', 'readonly'].includes(c.state)) ? `<p style="margin:12px 0 0"><a target="_blank" rel="noopener" href="${waLink(c.contact_phone, reminder(c))}" data-act="sent" data-id="${c.id}" data-k="renew">${ic('wa')} Send a renewal reminder</a>${D.reminded ? ' <span class="mut small">· last sent ' + esc(fmtT(D.reminded)) + '</span>' : ''}</p>` : ''}</section>
      <section class="card"><div class="ch"><h2>Parts switched on</h2></div><div class="chips">${mods.map(k => `<span class="tag green" style="font-size:13.5px;padding:5px 12px">${esc(MODULES[k].label)}</span>`).join('') || '<span class="mut">Only the basic parts</span>'}
        ${addonsOf().filter(a => (c.addons || {})[a.key]).map(a => `<span class="tag gold" style="font-size:13.5px;padding:5px 12px">${esc((c.addons[a.key] > 1 ? c.addons[a.key] + ' × ' : '') + a.label)}${(c.gift_addons || {})[a.key] ? ' · free gift' : can('money') ? ' · add-on ' + usd(a.price) : ''}</span>`).join('')}</div></section>
      ${can('money') ? `<section class="card flush"><div class="ch" style="padding-top:12px"><h2>Payments</h2></div><div class="tw"><table><tbody>${P.length ? P.map(p => `<tr><td class="nowrap">${esc(fmtD(p.created_at))}</td><td>${p.kind === 'addon' ? 'Add-on' : p.kind === 'referral' ? 'Referral reward' : esc((p.plan || '') + ', ' + (p.months || 1) + ' month' + ((p.months || 1) === 1 ? '' : 's'))}</td><td>${esc(p.method || '—')}${p.ref ? '<div class="sub">ID ' + esc(p.ref) + '</div>' : ''}</td>
        <td class="right"><b class="money">${usd(p.amount_usd)}</b></td><td class="right">${p.status === 'confirmed' ? '<span class="tag green">Confirmed</span>' : p.status === 'rejected' ? '<span class="tag red">Not received</span>' : '<span class="tag gold">To check</span>'}</td></tr>`).join('') : '<tr><td class="empty">No payments yet.</td></tr>'}</tbody></table></div></section>` : ''}
      <section class="card"><div class="ch"><h2>History</h2></div>${feedHtml(D.log || [])}</section>
    </div><div class="narrow">
      <section class="card"><div class="ch"><h2>Owner</h2></div><div style="line-height:1.7">${esc(c.owner_email || '')}${c.contact_phone ? '<br>' + esc(c.contact_phone) : ''}</div>
        <p style="margin:10px 0 0">${c.owner_joined ? `<span class="tag green">Signed up · ${plural(c.logins, 'login')}</span>` : '<span class="tag gold">Not signed up yet</span>'}</p>
        ${!c.owner_joined && c.contact_phone && can('remind') ? `<p style="margin:10px 0 0"><a target="_blank" rel="noopener" href="${waLink(c.contact_phone, signupMsg(c))}" data-act="sent" data-id="${c.id}" data-k="signup">${ic('wa')} Send sign-up help</a></p>` : ''}</section>
      <section class="card"><div class="ch"><h2>Use</h2></div>
        <div class="kv"><span>Last used</span><b>${c.last_used ? esc(fmtT(c.last_used)) : 'never'}</b></div>
        <div class="kv"><span>Tills and phones</span><b>${c.devices_used || 0} of ${c.devices == null ? 'no limit' : c.devices}</b></div>
        ${V.rmap[c.id] ? `<div class="kv"><span>Brought by</span><b>Reseller ${esc(V.rmap[c.id])}</b></div>` : ''}${c.referred_by ? `<div class="kv"><span>Referred by</span><b>${esc(c.referred_by)}</b></div>` : ''}
        ${(D.others || []).length ? `<div class="kv"><span>Owner's other businesses</span><b>${esc(D.others.join(', '))}</b></div>` : ''}</section>
      <section class="card"><div class="ch"><h2>Notes</h2><span class="r mut small">Only your team sees these</span></div>
        ${c.notes ? `<div class="note" style="margin-bottom:10px">${esc(c.notes)}</div>` : ''}
        ${(D.notes || []).map(n => `<div class="note" style="margin-bottom:10px">${esc(n.body)}<div class="w">${esc(n.who || '')} · ${esc(fmtT(n.at))}</div></div>`).join('')}
        ${can('clients') ? `<label class="f" style="margin:0"><span class="hide-phone" style="position:absolute;left:-9999px">New note</span><textarea id="n-body" rows="2" placeholder="Write a note about this client"></textarea></label><button class="btn sm" style="margin-top:8px" data-act="addnote">Add note</button>` : (!c.notes && !(D.notes || []).length ? '<p class="mut" style="margin:0">No notes.</p>' : '')}</section>
      ${can('suspend') ? `<section class="card warn"><div class="ch"><h2>Careful</h2></div>${c.status === 'suspended'
        ? '<button class="btn" data-act="suspend" data-v="active">Reopen this client</button><p class="mut small" style="margin:8px 0 0">They can sell again at once.</p>'
        : '<button class="btn danger" data-act="suspend" data-v="suspended">Suspend this client</button><p class="mut small" style="margin:8px 0 0">They can still sign in and download their records, but cannot sell.</p>'}</section>` : ''}
      ${can('delete') ? `<section class="card warn" id="c-del"><div class="ch"><h2>Delete this client</h2></div>${copiesOf(c).length ? `<p class="small" style="margin:0 0 10px"><span class="tag gold">Looks like a copy</span> ${plural(copiesOf(c).length, 'other client')} with the same name and owner email. Keep the one the owner signed up to${c.owner_joined ? ' (this one)' : ''} and delete the others.</p>` : ''}
        <button class="btn danger" data-act="delbiz" data-id="${c.id}" data-n="${esc(c.name)}">Delete for good</button><p class="mut small" style="margin:8px 0 0">Removes the business and all its records. This cannot be undone. You will type the name to confirm.</p></section>` : ''}
    </div></div>${privacy('This page never shows the business\'s sales, stock or money.')}`;
}

// Other clients with the same name and owner email (added twice by mistake).
const copiesOf = c => V.clients.filter(x => x.id !== c.id && String(x.name).trim().toLowerCase() === String(c.name).trim().toLowerCase() && String(x.owner_email || '').toLowerCase() === String(c.owner_email || '').toLowerCase());

// ----- Payments -----
function paymentsPage() {
  const tabs = [['pending', 'To check'], ['confirmed', 'Confirmed'], ['rejected', 'Not received'], ['all', 'All']];
  const L = V.pays.filter(p => V.pf === 'all' || p.status === V.pf);
  const inc = V.income || [], yr = inc.reduce((a, m) => a + Number(m.usd), 0);
  return `${head('Payments', 'What clients paid you for their licences and add-ons', `<button class="btn" data-act="pcsv">${ic('down')}Download</button>`)}
    <div class="kpis"><div class="card kpi"><div class="l">To check</div><div class="v num">${pending().length}</div><div class="s">${usd(pending().reduce((a, p) => a + Number(p.amount_usd), 0))}</div></div>
      <div class="card kpi"><div class="l">Collected this month</div><div class="v num">${usd0(inc.length ? inc[inc.length - 1].usd : 0)}</div></div>
      <div class="card kpi"><div class="l">Last 12 months</div><div class="v num">${usd0(yr)}</div></div>
      <div class="card kpi"><div class="l">Owed to resellers</div><div class="v num">${usd0(counts().owed)}</div></div></div>
    ${pending().length ? paysToCheck(pending()) : ''}
    <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${V.pf === k}" class="${V.pf === k ? 'on' : ''}" data-act="pf" data-v="${k}">${l} (${V.pays.filter(p => k === 'all' || p.status === k).length})</button>`).join('')}</div>
    <div class="card flush tw"><table><thead><tr><th>Date</th><th>Business</th><th>For</th><th>Paid by</th><th class="right">Amount</th><th class="right">Status</th></tr></thead><tbody>
      ${L.length ? L.map(p => `<tr class="click" data-act="open" data-id="${p.business_id}"><td class="nowrap">${esc(fmtD(p.created_at))}</td><td><b>${esc(p.business)}</b></td><td>${p.kind === 'addon' ? 'Add-on' : p.kind === 'referral' ? 'Referral reward' : esc((p.plan || '') + ' · ' + (p.billing === 'annual' ? '12 months' : (p.months || 1) + ' month' + ((p.months || 1) === 1 ? '' : 's')))}${p.note ? '<div class="sub">' + esc(p.note) + '</div>' : ''}</td>
        <td>${esc(p.method || '—')}${p.ref ? '<div class="sub">ID ' + esc(p.ref) + '</div>' : ''}</td><td class="right"><b class="money">${usd(p.amount_usd)}</b></td>
        <td class="right">${p.status === 'confirmed' ? '<span class="tag green">Confirmed</span>' : p.status === 'rejected' ? '<span class="tag red">Not received</span>' : '<span class="tag gold">To check</span>'}</td></tr>`).join('')
        : '<tr><td colspan="6" class="empty">Nothing here.</td></tr>'}</tbody></table></div>`;
}

// ----- Renewals -----
function renewalsPage() {
  const by = (a, b) => String(a.licence_until).localeCompare(String(b.licence_until));
  const groups = [['Ending soon', `Paid clients whose licence ends in the next ${V.plat.remind_days || 7} days`, live().filter(c => soonOf(c) && c.plan !== 'Trial').sort(by)],
    ['Free trials ending soon', 'A good time to call and help them choose a plan', live().filter(c => soonOf(c) && c.plan === 'Trial').sort(by)],
    ['In grace days', `Ended, still open for ${V.plat.grace_days || 7} days, then read-only`, V.clients.filter(c => c.state === 'grace').sort(by)],
    ['Read-only', 'Ended. They can look at their records but cannot sell', V.clients.filter(c => c.state === 'readonly').sort(by)]];
  const rowsOf = L => L.map(c => `<tr><td><a href="#/client/${c.id}" data-act="open" data-id="${c.id}"><b>${esc(c.name)}</b></a><div class="sub">${esc(typeLabel(c.type))} · ${esc(c.plan === 'Trial' ? 'Free trial' : c.plan || '')}</div></td>
    <td>${esc(fmtD(c.licence_until))}<br>${statusTag(c)}</td><td>${esc(c.contact_phone || 'No phone')}<div class="sub">${esc(c.owner_email || '')}</div></td>
    <td class="right">${!can('remind') ? '' : c.contact_phone ? `<a class="btn sm${V.sent[c.id] ? '' : ' go'}" target="_blank" rel="noopener" href="${waLink(c.contact_phone, reminder(c))}" data-act="sent" data-id="${c.id}" data-k="renew">${ic('wa')}${V.sent[c.id] ? 'Sent' : 'Remind'}</a>` : c.owner_email ? `<a class="btn sm" href="mailto:${esc(c.owner_email)}?subject=${encodeURIComponent(APP.name + ' licence')}&body=${encodeURIComponent(reminder(c))}">Email</a>` : ''}</td></tr>`).join('');
  const any = groups.some(g => g[2].length);
  return `${head('Renewals', 'Remind owners before their licence ends. Each reminder opens WhatsApp with the message ready.')}
    ${any ? groups.filter(g => g[2].length).map(g => `<section class="card flush"><div class="ch" style="padding-top:12px"><h2>${g[0]} (${g[2].length})</h2></div><p class="mut small" style="margin:-6px 0 6px">${g[1]}</p>
      <div class="tw"><table><tbody>${rowsOf(g[2])}</tbody></table></div></section>`).join('') : `<div class="done">${ic('check')} No licence ends in the next ${V.plat.remind_days || 7} days.</div>`}`;
}

// ----- Resellers -----
function resellersPage() {
  const r = V.rsEdit, f = (id, l, v, t = 'text', extra = '') => `<label class="f">${l}<input id="rs-${id}" type="${t}" value="${esc(v ?? '')}" ${extra}></label>`;
  return `${head('Resellers', `Agents who find clients for you. They sign in at <b>${esc(appUrl())}reseller.html</b> with the email you enter here, add new clients (who start on the free trial) and see what they earned.`)}
    <section class="card flush tw"><table id="rs-list"><thead><tr><th>Reseller</th><th>Code</th><th>Cut</th><th>Clients</th><th>To pay</th><th></th></tr></thead><tbody>${V.rs.map(x => `<tr><td><b>${esc(x.name)}</b>${x.active ? '' : ' <span class="tag red">off</span>'}<div class="sub">${esc(x.email)}${x.phone ? ' · ' + esc(x.phone) : ''}${x.joined ? '' : ' · not signed in yet'}</div></td>
      <td class="nowrap"><b>${esc(x.code)}</b></td><td>${x.pct}%${x.months ? '<div class="sub">first ' + x.months + ' months</div>' : ''}</td><td>${x.clients}<div class="sub">${x.paying} paying</div></td>
      <td><b class="money">${usd(x.owed)}</b><div class="sub">${usd(x.paid)} paid before</div></td>
      <td class="right nowrap"><button class="btn sm" data-act="rsedit" data-id="${x.id}">Edit</button>${Number(x.owed) > 0 ? ` <button class="btn sm go" data-act="rspay" data-id="${x.id}">Mark paid</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">No resellers yet.</td></tr>'}</tbody></table></section>
    <section class="card"><div class="ch"><h2>${r && r.id ? 'Edit ' + esc(r.name) : 'Add a reseller'}</h2></div><div class="grid2">
      ${f('name', 'Name', r && r.name)}${f('email', 'Email (they sign in with it)', r && r.email, 'email')}${f('phone', 'Phone / WhatsApp', r && r.phone, 'tel')}${f('code', 'Their code (clients can give it)', r && r.code, 'text', 'placeholder="e.g. AG-MOSES" style="text-transform:uppercase"')}
      ${f('pct', 'Their cut, % of what each client pays', r ? r.pct : 20, 'number', 'min="0" max="100"')}${f('months', 'Only for the first … months of each client (empty = always)', r && r.months, 'number', 'min="1"')}
      ${f('payto', 'Pay them by (Orange / MTN number)', r && r.pay_to, 'tel')}
      <label class="check" style="align-self:center"><input type="checkbox" id="rs-active" ${!r || r.active ? 'checked' : ''}> Active</label></div>
      <div class="row">${r && r.id ? '<button class="btn" data-act="rsnew">Cancel</button>' : ''}<button class="btn pri" data-act="rssave">${r && r.id ? 'Save' : 'Add reseller'}</button></div></section>`;
}

// ----- Plans and prices -----
function plansPage() {
  const s = V.plat, pr = s.prices || {}, ro = !can('prices'), dis = ro ? 'disabled' : '';
  const f = (id, l, v, t = 'number') => `<label class="f">${l}<input id="r-${id}" type="${t}" value="${esc(v ?? '')}" ${dis}></label>`;
  return `${head('Plans and prices', ro ? 'Only the owner can change these.' : 'What clients pay, what each plan includes, and your rules.', ro ? '' : '<button class="btn pri" data-act="rsave">Save</button>')}
    <section class="card"><div class="ch"><h2>Prices (US$ a month)</h2><span class="r mut small">Yearly = 10 months</span></div><div class="grid2">${PLANS.slice(1).map(k => f('p' + k, k, pr[k])).join('')}</div></section>
    <section class="card">${plansRulesHtml(dis)}</section>
    <div class="cols"><section class="card wide" style="display:block"><div class="ch"><h2>Trial, reminder and grace</h2></div><div class="grid2">${f('trial', 'Free trial (days)', s.trial_days)}${f('remind', 'Remind before the end (days)', s.remind_days)}${f('grace', 'Grace after the end, then read-only (days)', s.grace_days)}</div>
      <div class="ch" style="margin-top:6px"><h2>Discounts</h2></div><div class="grid2">${f('mmin', 'Owners with this many businesses or more…', s.multi_min)}${f('mpct', '…get this % off each', s.multi_pct)}${f('flim', 'Founding offer: first how many clients', s.founding_limit)}${f('fpct', 'Founding: % off for life', s.founding_pct)}${f('ref', 'Referral: free months', s.referral_months)}</div>
      <p class="mut small" style="margin:0">A client gets the bigger of its discounts, not both.</p></section>
    <section class="card narrow" style="display:block"><div class="ch"><h2>Where clients pay you</h2></div>${f('om', 'Your Orange Money number', s.orange_number, 'tel')}${f('mtn', 'Your MTN MoMo number', s.mtn_number, 'tel')}${f('name', 'Name on the account', s.pay_name, 'text')}${f('sup', 'Support WhatsApp number', s.support_phone, 'tel')}</section></div>
    ${ro ? '' : '<button class="btn pri lg" data-act="rsave">Save</button>'}`;
}

// ----- Support -----
function supportPage() {
  const nj = V.clients.filter(notJoined), qt = V.clients.filter(quiet);
  return `${head('Support', 'Owners who need a hand. Support WhatsApp number: ' + (V.plat.support_phone ? '<b>' + esc(V.plat.support_phone) + '</b>' : '<a href="#/plans" data-act="go" data-v="plans">not set yet</a>'))}
    ${V.reqs.length ? reqsCard() : ''}
    <section class="card flush"><div class="ch" style="padding-top:12px"><h2>Owners not signed up yet (${nj.length})</h2></div><p class="mut small" style="margin:-6px 0 6px">Send them the link and the email to use.</p>
      <div class="tw"><table><tbody>${nj.length ? nj.map(c => `<tr><td><a href="#/client/${c.id}" data-act="open" data-id="${c.id}"><b>${esc(c.name)}</b></a><div class="sub">added ${esc(fmtD(c.created_at))}</div></td><td>${esc(c.owner_email || '')}<div class="sub">${esc(c.contact_phone || 'No phone')}</div></td>
        <td class="right">${c.contact_phone && can('remind') ? `<a class="btn sm${V.sent['s' + c.id] ? '' : ' go'}" target="_blank" rel="noopener" href="${waLink(c.contact_phone, signupMsg(c))}" data-act="sent" data-id="${c.id}" data-k="signup">${ic('wa')}${V.sent['s' + c.id] ? 'Sent' : 'Send help'}</a>` : ''}</td></tr>`).join('') : '<tr><td class="empty">Everyone has signed up.</td></tr>'}</tbody></table></div></section>
    <section class="card flush"><div class="ch" style="padding-top:12px"><h2>Not used in 2 weeks (${qt.length})</h2></div><p class="mut small" style="margin:-6px 0 6px">They may need training, or may be about to leave. A call helps.</p>
      <div class="tw"><table><tbody>${qt.length ? qt.map(c => `<tr><td><a href="#/client/${c.id}" data-act="open" data-id="${c.id}"><b>${esc(c.name)}</b></a><div class="sub">${esc(typeLabel(c.type))}</div></td><td>Last used ${c.last_used ? esc(fmtD(c.last_used)) : 'never'}</td>
        <td class="right">${c.contact_phone ? `<a class="btn sm" target="_blank" rel="noopener" href="https://wa.me/${wa(c.contact_phone)}">${ic('wa')}WhatsApp</a>` : ''}</td></tr>`).join('') : '<tr><td class="empty">Every client used the app in the last 2 weeks.</td></tr>'}</tbody></table></div></section>`;
}

// ----- Team -----
function teamPage() {
  const T = V.team || { people: [], invites: [] }, yes = '<td class="perm-yes">Yes</td>', no = '<td class="perm-no">No</td>';
  const roleKeys = Object.keys(ROLES);
  return `${head('Team', `People who help you run ${esc(APP.name)}. Each one signs in with their own email and sees only what their role allows.`, '<button class="btn pri" data-act="tnew">+ Invite a person</button>')}
    <section class="card flush tw"><table><thead><tr><th>Person</th><th>Role</th><th>Last signed in</th><th>Status</th><th></th></tr></thead><tbody>
      ${T.people.map(p => `<tr><td><div class="row"><div class="av ${p.role === 'owner' ? 'gold' : 'sand'}">${esc(initials(p.name || p.email))}</div><div><b>${esc(p.name || p.email.split('@')[0])}</b>${p.me ? ' (you)' : ''}<div class="sub">${esc(p.email)}</div></div></div></td>
        <td><b>${esc(ROLES[p.role])}</b>${p.role !== 'owner' && Object.keys(p.perms || {}).length ? '<div class="sub">with changes</div>' : ''}</td><td>${p.last_seen ? esc(fmtT(p.last_seen)) : '<span class="mut">Not yet</span>'}</td><td><span class="tag green">Active</span></td>
        <td class="right">${p.role === 'owner' ? `<button class="btn sm" data-act="tedit" data-id="${p.user_id}">Edit name</button>` : `<button class="btn sm" data-act="tedit" data-id="${p.user_id}">Edit</button>`}</td></tr>`).join('')}
      ${T.invites.map(i => `<tr><td><div class="row"><div class="av grey">${esc(initials(i.name || i.email))}</div><div><b>${esc(i.name || i.email.split('@')[0])}</b><div class="sub">${esc(i.email)}</div></div></div></td><td>${esc(ROLES[i.role])}</td><td class="mut">Not yet</td>
        <td><span class="tag gold">Invited</span></td><td class="right"><button class="btn sm danger" data-act="tcancel" data-id="${i.id}">Cancel invite</button></td></tr>`).join('')}</tbody></table></section>
    <p class="info" style="margin:0">To join, an invited person opens <b>${esc(appUrl())}admin.html</b>, taps <b>“First time? Create your login”</b> and uses the email you invited.</p>
    <section class="card"><div class="ch"><h2>What each role can do</h2></div><p class="mut small" style="margin:-6px 0 10px">You can also tick or untick single boxes for one person (Edit). Nobody but the owner can see this page.</p>
      <div class="tw"><table class="roles"><thead><tr><th>Can…</th>${roleKeys.map(r => `<th>${ROLES[r]}</th>`).join('')}</tr></thead><tbody>
      ${[['view', 'See clients, plans and licences'], ...PERMS].map(([k, l]) => `<tr><td>${l}</td>${roleKeys.map(r => k === 'view' || ROLE_PERMS[r].includes(k) ? yes : no).join('')}</tr>`).join('')}
      ${OWNER_ONLY.map(([k, l]) => `<tr class="own"><td>${l}</td>${roleKeys.map(r => r === 'owner' ? yes : no).join('')}</tr>`).join('')}</tbody></table></div></section>
    <section class="card warm"><div class="ch"><h2>Kept safe</h2></div><ul style="margin:0;padding-left:20px;line-height:1.8">
      <li>Every change by every person is written in <a href="#/log" data-act="go" data-v="log">Who did what</a>, with their name and the time.</li>
      <li>Remove a person and the console stops working for them at once.</li><li>No one on your team can ever see a client's sales, stock or money.</li>
      <li>Only you can change prices, delete a business or change the team. The database checks every role too, not only this screen.</li></ul></section>`;
}
function teamFormHtml() {
  const t = V.tEdit, isNew = !t.user_id, owner = t.role === 'owner', base = ROLE_PERMS[t.role] || [], ov = t.perms || {};
  return `<div class="ov" data-act="tovclose"><div class="box" role="dialog" aria-modal="true" aria-labelledby="t-h"><div class="mh"><h2 id="t-h">${isNew ? 'Invite a person' : 'Edit ' + esc(t.name || t.email)}</h2><button class="btn sm ghost" data-act="tclose">Close</button></div>
    <label class="f">Their name<input id="t-name" value="${esc(t.name || '')}" ${isNew ? 'autofocus' : ''}></label>
    ${isNew ? '<label class="f">Their email (they sign in with it)<input id="t-email" type="email"></label>' : `<p class="mut" style="margin:-4px 0 12px">${esc(t.email)}</p>`}
    ${owner ? '<p class="info">The owner always has every power.</p>' : `<label class="f">Role<select id="t-role" data-in="trole">${Object.keys(ROLE_NOTE).map(r => `<option value="${r}" ${t.role === r ? 'selected' : ''}>${ROLES[r]}</option>`).join('')}</select><small id="t-note">${esc(ROLE_NOTE[t.role] || '')}</small></label>
      <details ${Object.keys(ov).length ? 'open' : ''}><summary class="small" style="cursor:pointer;font-weight:700">Change single boxes for this person</summary><div class="mods" id="t-perms" style="grid-template-columns:1fr">
        ${PERMS.map(([k, l]) => `<label><input type="checkbox" data-perm="${k}" ${(k in ov ? ov[k] : base.includes(k)) ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div></details>`}
    <div class="row" style="margin-top:14px">${!isNew && !owner ? '<button class="btn danger" data-act="tremove">Remove from team</button>' : ''}<span style="flex:1"></span><button class="btn pri" data-act="tsave">${isNew ? 'Send invite' : 'Save'}</button></div></div></div>`;
}

// ----- Who did what -----
function logPage() {
  const q = V.lq.toLowerCase(), L = V.log.filter(e => !q || ((e.who || '') + ' ' + e.action + ' ' + (e.detail || '')).toLowerCase().includes(q));
  return `${head('Who did what', 'Every change made in the console, with who made it and when.')}
    <label class="search" style="flex:none;max-width:420px">${ic('search')}<input id="l-q" placeholder="Search by person, client or action" value="${esc(V.lq)}" data-in="lq" aria-label="Search the log"></label>
    <section class="card">${feedHtml(L)}</section>`;
}

// ----- Settings -----
function settingsPage() {
  return `${head('Settings', '')}
    <div class="cols"><section class="card wide" style="display:block"><div class="ch"><h2>Your account</h2></div>
      <div class="kv"><span>Signed in as</span><b>${esc(V.email)}</b></div><div class="kv"><span>Role</span><b>${esc(ROLES[V.me.role] || '')}</b></div>
      <h3>Change your password</h3><div class="row" style="flex-wrap:wrap"><input id="s-pw" type="password" autocomplete="new-password" placeholder="New password, 8 characters or more" style="flex:1 1 240px" aria-label="New password"><button class="btn" data-act="pw">Change password</button></div>
      <button class="btn danger" style="margin-top:18px" data-act="out">Sign out</button></section>
    <section class="card narrow" style="display:block"><div class="ch"><h2>Links</h2></div>
      <div class="kv"><span>Clients use</span><a href="${esc(appUrl())}" target="_blank" rel="noopener">${esc(appUrl())}</a></div>
      <div class="kv"><span>Resellers use</span><a href="${esc(appUrl())}reseller.html" target="_blank" rel="noopener">reseller.html</a></div>
      <div class="kv"><span>Your team uses</span><a href="${esc(appUrl())}admin.html">admin.html</a></div>
      ${V.install ? '<button class="btn pri block" style="margin-top:12px" data-act="install">Install the console on this device</button>' : '<p class="mut small">To put the console on your phone\'s home screen, open the browser menu and choose “Install app” or “Add to Home screen”.</p>'}</section></div>`;
}

// ---------------- the client form (add / edit) ----------------
function formHtml() {
  const c = V.edit, isNew = !c.id, b = { type: c.type, modules: c.modules || {} }, lic = can('licence');
  return `<div class="ov" data-act="ovclose"><div class="box wide" role="dialog" aria-modal="true" aria-labelledby="c-h">
    <div class="mh"><h2 id="c-h">${isNew ? 'Add a client' : esc(c.name)}</h2><button class="btn sm ghost" data-act="close">Close</button></div>
    <div class="grid2"><label class="f">Business name<input id="c-name" value="${esc(c.name || '')}" ${isNew ? 'autofocus' : ''}></label>
      <label class="f">Business type<select id="c-type" data-in="type" ${lic || isNew ? '' : 'disabled'}>${Object.entries(TYPES).map(([k, t]) => `<option value="${k}" ${c.type === k ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select></label>
      <label class="f">Owner's email (they sign up with it)<input id="c-email" type="email" value="${esc(c.owner_email || '')}"></label>
      <label class="f">Phone / WhatsApp<input id="c-phone" type="tel" value="${esc(c.contact_phone || '')}"></label>
      ${lic ? `<label class="f">Plan<select id="c-plan">${PLANS.map(k => `<option ${(c.plan || 'Trial') === k ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
      <label class="f">Pays<select id="c-billing"><option value="monthly" ${c.billing !== 'annual' ? 'selected' : ''}>Monthly</option><option value="annual" ${c.billing === 'annual' ? 'selected' : ''}>Annually</option></select></label>
      <label class="f">Paid until<input id="c-until" type="date" value="${esc(c.licence_until || '')}"></label>` : ''}
      ${!isNew && can('suspend') ? `<label class="f">Status<select id="c-status"><option value="active" ${c.status !== 'suspended' ? 'selected' : ''}>Active</option><option value="suspended" ${c.status === 'suspended' ? 'selected' : ''}>Suspended</option></select></label>` : ''}
      <label class="f">Reseller who brought them (their code)<input id="c-rs" value="${esc(V.rmap[c.id] || c.reseller || '')}" placeholder="e.g. AG-MOSES" style="text-transform:uppercase"></label>
      ${lic ? `<label class="f">Referred by (another client's code)<input id="c-ref" value="${esc(c.referred_by || '')}" placeholder="e.g. 7F3A2C" style="text-transform:uppercase"></label>
      <label class="check" style="align-self:center"><input type="checkbox" id="c-found" ${c.founding || (isNew && V.clients.filter(x => x.founding).length < (V.plat.founding_limit ?? 50)) ? 'checked' : ''}> Founding client (${V.plat.founding_pct ?? 30}% off for life)</label>` : ''}</div>
    ${!lic ? `<p class="info">${isNew ? 'New clients start on the free trial.' : 'Your role cannot change the plan, parts or paid-until date.'}</p>` : ''}
    ${isNew || !lic ? '' : `<p class="mut small" style="margin:-4px 0 10px">Their referral code: <b>${esc(c.ref_code || '')}</b>${c.discount && Number(c.discount.pct) ? ' · discount now ' + c.discount.pct + '% (' + esc(c.discount.why) + ')' : ''}</p>`}
    ${lic ? `<div class="row card warm" style="flex-wrap:wrap;padding:12px;margin:0 0 14px" id="c-paybox"><span class="small" style="font-weight:700;flex:none">Payment received:</span>
      <button class="btn sm" data-act="add" data-m="1">+ 1 month</button><button class="btn sm" data-act="add" data-m="3">+ 3 months</button><button class="btn sm" data-act="add" data-m="12">+ 12 months</button></div>
    <h3>Parts switched on</h3><p class="mut small" style="margin:2px 0 0">Ticked by the business type. Change any box for this client only. Selling, products, stock, customers, staff, money and reports are always on.</p>
    <div class="mods" id="c-mods">${modsHtml({ ...b, plan: c.plan, addons: c.addons })}</div>${clientAddonsHtml(c)}` : ''}
    ${can('clients') ? `<label class="f">Notes (only your team sees these)<textarea id="c-notes" rows="2">${esc(c.notes || '')}</textarea></label>` : ''}
    ${isNew ? '' : `<div class="info">To start, the owner opens <b>${esc(appUrl())}</b>, taps <b>“Create your login”</b> and uses <b>${esc(c.owner_email || '')}</b>.</div>`}
    <button class="btn pri block lg" data-act="save">${isNew ? 'Add client' : 'Save changes'}</button></div></div>`;
}
const modsHtml = b => Object.entries(MODULES).map(([k, m]) => `<label><input type="checkbox" data-mod="${k}" ${switched(k, { type: b.type, modules: b.modules, addons: {} }) ? 'checked' : ''}><span>${esc(m.label)}${notInPlan(k, b) ? ' <em class="tag gold" style="font-style:normal">not in plan</em>' : ''}<small>${esc(m.note)}</small></span></label>`).join('');
// ---------- plans and add-ons ----------
const plansOf = () => V.plat.plans || PLANS_START, addonsOf = () => V.plat.addons || ADDONS_START;
// A part switched on but not in the client's plan or add-ons: the client sees it locked, with an offer to add it.
function notInPlan(k, b) {
  if (!b.plan || b.plan === 'Trial' || !plansOf()[b.plan] || !switched(k, b)) return false;
  if ((plansOf()[b.plan].features || []).includes(k) || !Object.values(plansOf()).some(p => (p.features || []).includes(k))) return false;
  return !addonsOf().some(a => (b.addons || {})[a.key] && (a.features || []).includes(k));
}
const addonText = (ad, g = {}) => addonsOf().filter(a => (ad || {})[a.key]).map(a => (a.qty && ad[a.key] > 1 ? ad[a.key] + ' × ' + a.label : a.label) + ((g || {})[a.key] ? ' (free)' : '')).join(', ');
function clientAddonsHtml(c) {
  const ad = c.addons || {}, g = c.gift_addons || {};
  const free = a => `<label class="small" style="display:inline-flex;gap:4px;align-items:center;margin-left:6px"><input type="checkbox" data-gift="${esc(a.key)}" ${g[a.key] ? 'checked' : ''}> free</label>`;
  return `<h3>Add-ons</h3><p class="mut small" style="margin:2px 0 6px">Clients buy these in the app (Licence). You can switch any of them on here for any client. Tick <b>free</b> to give it as a gift: it is never charged, also at renewal.${c.id ? ` Devices: <b>${c.devices_used || 0}</b> in use of <b>${c.devices == null ? 'no limit' : c.devices}</b>.` : ''}</p>
    <div class="mods" id="c-adds">${addonsOf().map(a => a.qty
      ? `<label><span>${esc(a.label)} <input type="number" min="0" max="50" data-add="${esc(a.key)}" value="${Number(ad[a.key]) || 0}" style="width:70px;display:inline-block;min-height:36px">${free(a)}<small>${usd(a.price)} a month each${g[a.key] ? ' · ' + g[a.key] + ' free' : ''}</small></span></label>`
      : `<label><input type="checkbox" data-add="${esc(a.key)}" ${ad[a.key] ? 'checked' : ''}><span>${esc(a.label)}${free(a)}<small>${usd(a.price)} a month${a.on === false ? ' · not offered now' : ''}</small></span></label>`).join('')}</div>`;
}
// Ticked boxes and numbers → { ad: add-ons on, gifts: the free ones }. A gift with no number counts 1.
const readAddons = () => {
  const ad = {}, gifts = {};
  for (const el of document.querySelectorAll('[data-add]')) { const v = el.type === 'checkbox' ? (el.checked ? 1 : 0) : Math.max(0, Math.floor(Number(el.value) || 0)); if (v) ad[el.dataset.add] = v; }
  for (const el of document.querySelectorAll('[data-gift]')) if (el.checked) { const k = el.dataset.gift; gifts[k] = ad[k] || 1; ad[k] = ad[k] || 1; }
  return { ad, gifts };
};
function plansRulesHtml(dis = '') {
  const P = plansOf(), A = addonsOf(), feats = Object.entries(MODULES);
  return `<div class="ch"><h2>Plans: what each one includes</h2></div><p class="mut small" style="margin:-4px 0 8px">Selling, stock, customers, staff, money in US$ and L$, all payment methods, working offline, receipts, reports, the day summary and backups are in every plan. A free trial gets everything in Pro. Leave devices empty for no limit.</p>
    <div class="tw"><table class="roles" id="r-plans"><thead><tr><th>Part</th>${PLAN_NAMES.map(k => `<th>${k}</th>`).join('')}</tr>
      <tr><td><b>Tills and phones</b></td>${PLAN_NAMES.map(k => `<td><input type="number" min="1" data-pdev="${k}" value="${P[k] && P[k].devices != null ? P[k].devices : ''}" placeholder="no limit" style="width:96px;margin:auto" aria-label="Tills and phones in ${k}" ${dis}></td>`).join('')}</tr></thead>
      <tbody>${feats.map(([f, m]) => `<tr><td>${esc(m.label)}</td>${PLAN_NAMES.map(k => `<td><input type="checkbox" data-pf="${k}" data-f="${f}" ${((P[k] || {}).features || []).includes(f) ? 'checked' : ''} aria-label="${esc(m.label)} in ${k}" ${dis}></td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <div class="ch" style="margin-top:18px"><h2>Add-ons (US$ a month)</h2></div><p class="mut small" style="margin:-4px 0 8px">A client on a smaller plan can buy these on top. Untick "Offered" to stop selling one (clients who have it keep it).</p>
    <div id="r-adds">${A.map(a => `<div class="card" style="padding:10px 12px;margin-bottom:8px" data-ak="${esc(a.key)}"><div class="row" style="flex-wrap:wrap;gap:10px">
      <input data-al value="${esc(a.label)}" style="flex:2 1 200px" aria-label="Add-on name" ${dis}><label style="flex:none;display:flex;align-items:center;gap:6px" class="small">US$ <input type="number" min="0" step="0.5" data-ap value="${esc(a.price)}" style="width:90px" ${dis}></label>
      <label class="small check" style="flex:none;margin:0"><input type="checkbox" data-aon ${a.on !== false ? 'checked' : ''} ${dis}> Offered</label></div>
      ${Number(a.devices) ? `<p class="mut small" style="margin:6px 0 0">Each one adds ${a.devices} till or phone.</p>` : `<details><summary class="small" style="cursor:pointer;margin-top:6px">Parts it gives (${(a.features || []).length})</summary><div class="mods">${feats.map(([f, m]) => `<label><input type="checkbox" data-af="${f}" ${(a.features || []).includes(f) ? 'checked' : ''} ${dis}><span>${esc(m.label)}</span></label>`).join('')}</div></details>`}</div>`).join('')}</div>`;
}
function readPlans() {
  const plans = {};
  for (const k of PLAN_NAMES) {
    const dv = $(`[data-pdev="${k}"]`).value.trim();
    plans[k] = { devices: dv === '' ? null : Math.max(1, Math.floor(Number(dv))), features: [...document.querySelectorAll(`[data-pf="${k}"]`)].filter(x => x.checked).map(x => x.dataset.f) };
  }
  const addons = [...document.querySelectorAll('[data-ak]')].map(el => {
    const old = addonsOf().find(a => a.key === el.dataset.ak) || {};
    return { ...old, label: el.querySelector('[data-al]').value.trim(), price: Number(el.querySelector('[data-ap]').value) || 0, on: el.querySelector('[data-aon]').checked,
      features: old.devices ? [] : [...el.querySelectorAll('[data-af]')].filter(x => x.checked).map(x => x.dataset.af) };
  });
  return { plans, addons };
}

// Only the boxes that differ from the type's normal set are stored. Fields the person's role cannot change are left out.
function readForm() {
  const v = id => { const el = $('#' + id); return el ? el.value.trim() : null; }, p = { name: v('c-name'), owner_email: v('c-email'), contact_phone: v('c-phone') };
  if ($('#c-type') && !$('#c-type').disabled) p.type = $('#c-type').value;
  if ($('#c-mods')) { const type = $('#c-type').value, mods = {}; for (const el of document.querySelectorAll('[data-mod]')) { const k = el.dataset.mod; if (el.checked !== TYPES[type].modules.includes(k)) mods[k] = el.checked; } p.modules = mods; }
  if ($('#c-plan')) { p.plan = v('c-plan'); p.billing = v('c-billing'); p.licence_until = v('c-until'); p.founding = $('#c-found').checked; p.referred_by = v('c-ref').toUpperCase(); }
  if ($('#c-status')) p.status = v('c-status');
  if ($('#c-notes')) p.notes = v('c-notes');
  return p;
}
function csv(rows, file) {
  const s = rows.map(r => r.map(x => { const t = String(x ?? ''); return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; }).join(',')).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + s], { type: 'text/csv' })); a.download = file; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------------- actions ----------------
function go(page, id) {
  V.page = page; V.more = false; if (id) V.cid = id;
  const h = page === 'client' ? '#/client/' + V.cid : '#/' + page;
  if (location.hash !== h) history.pushState(null, '', h);
  draw(); window.scrollTo(0, 0); afterGo();
}
async function afterGo() {
  try {
    if (V.page === 'team' && can('team')) { V.team = await rpc('admin_team'); draw(); }
    if (V.page === 'log') { V.log = await rpc('admin_log', { p_limit: 300 }) || []; draw(); }
    if (V.page === 'client' && V.cid) { V.detail[V.cid] = await rpc('admin_client', { p_id: V.cid }) || {}; draw(); }
  } catch (e) { toast(e.message); }
}
const acts = {
  mode: (el, ev) => { ev.preventDefault(); V.email = $('#a-email').value.trim(); V.step = el.dataset.v; V.err = ''; V.note = ''; draw(); },
  async signin() {
    V.email = $('#a-email').value.trim(); const pw = $('#a-pw').value;
    if (!V.email || !pw) { V.err = 'Enter the email and password.'; return draw(); }
    V.err = ''; V.busy = 'Signing in…'; draw();
    const { error } = await sb.auth.signInWithPassword({ email: V.email, password: pw });
    V.busy = '';
    if (error) { V.err = error.message === 'Invalid login credentials' ? 'Wrong email or password' : error.message; return draw(); }
    await enter();
  },
  async signup() {
    V.email = $('#a-email').value.trim(); const pw = $('#a-pw').value;
    if (!V.email || pw.length < 8) { V.err = 'Enter your email and a password of at least 8 characters.'; return draw(); }
    V.err = ''; V.busy = 'Creating your login…'; draw();
    const { data, error } = await sb.auth.signUp({ email: V.email, password: pw });
    V.busy = '';
    if (error) { V.err = error.message; return draw(); }
    if (!data.session) { V.step = 'signin'; V.note = 'We sent an email to ' + V.email + '. Confirm it, then sign in.'; return draw(); }
    await enter();
  },
  async out() { try { await sb.auth.signOut(); } catch (e) {} V.step = 'signin'; V.me = null; V.clients = []; V.edit = null; V.tEdit = null; draw(); },
  reload: () => load(),
  go: (el, ev) => { ev.preventDefault(); go(el.dataset.v); },
  more: (el, ev) => { ev.preventDefault(); V.more = !V.more; draw(); },
  moreclose: (el, ev) => { if (ev.target === el) { V.more = false; draw(); } },
  hsearch: () => { V.q = $('#h-q').value.trim(); V.f = 'all'; go('clients'); },
  async delbiz(el) {
    const n = prompt('This deletes ' + el.dataset.n + ' and ALL its records for good. Type the business name exactly to confirm:');
    if (n == null) return;
    try {
      const k = await rpc('admin_delete_business', { p_id: el.dataset.id, p_confirm: n.trim() }); toast('Deleted ' + el.dataset.n + ' (' + k + ' records)');
      V.clients = V.clients.filter(x => x.id !== el.dataset.id);
      if (V.page === 'client' && V.cid === el.dataset.id) go('clients');
      await load();
    } catch (e) { toast(e.message); }
  },
  nop: () => {},
  async cert() {
    const c = V.clients.find(x => x.id === V.cid); if (!c) return;
    try {
      const { saveCertificate } = await import('./certificate.js');
      const f = await saveCertificate({ ...c, type: typeLabel(c.type), licence_code: (V.lmap || {})[c.id] }, { name: APP.name, slogan: APP.slogan, email: APP.email });
      if (f) toast('Saved ' + f + '. Send it to the owner on WhatsApp.');
    } catch (e) { toast(e.message); }
  },
  filt: el => { V.f = el.dataset.v; draw(); },
  pf: el => { V.pf = el.dataset.v; draw(); },
  async confirm(el) {
    const p = V.pays.find(x => x.id === el.dataset.id);
    if (!confirm(`Confirm ${usd(p.amount_usd)} from ${p.business} by ${p.method} (ID ${p.ref})? Only if you received it.`)) return;
    try { const d = await rpc('admin_confirm_payment', { p_id: p.id }); toast(p.business + ' is paid until ' + fmtD(d)); await load(); } catch (e) { toast(e.message); }
  },
  async reject(el) {
    const p = V.pays.find(x => x.id === el.dataset.id), why = prompt('Why? The client sees this note.', 'Payment not found in our messages');
    if (why == null) return;
    try { await rpc('admin_reject_payment', { p_id: p.id, p_note: why }); toast('Marked as not received'); await load(); } catch (e) { toast(e.message); }
  },
  rules: () => go('plans'),
  rsopen: () => go('resellers'),
  rsnew: () => { V.rsEdit = null; draw(); },
  rsedit: el => { V.rsEdit = { ...V.rs.find(x => x.id === el.dataset.id) }; draw(); $('#rs-name').scrollIntoView({ block: 'center' }); },
  async rssave() {
    const v = id => $('#rs-' + id).value.trim();
    const p = { id: V.rsEdit && V.rsEdit.id || '', name: v('name'), email: v('email'), phone: v('phone'), code: v('code'), pct: Number(v('pct')), months: v('months'), pay_to: v('payto'), active: $('#rs-active').checked };
    try { await rpc('admin_save_reseller', { p }); toast(p.id ? 'Saved' : 'Reseller added. Tell them to sign in at ' + appUrl() + 'reseller.html with ' + p.email); V.rsEdit = null; await load(); } catch (e) { toast(e.message); }
  },
  async rspay(el) {
    const x = V.rs.find(r => r.id === el.dataset.id), ref = prompt(`You sent ${usd(x.owed)} to ${x.name}${x.pay_to ? ' (' + x.pay_to + ')' : ''}? Type the transaction ID of the money you sent:`);
    if (ref == null) return;
    try { const t = await rpc('admin_pay_reseller', { p_id: x.id, p_ref: ref }); toast(usd(t) + ' marked paid to ' + x.name); await load(); } catch (e) { toast(e.message); }
  },
  async rsave() {
    const n = id => Number($('#r-' + id).value), prices = {};
    for (const k of PLANS.slice(1)) prices[k] = n('p' + k);
    if (Object.values(prices).some(v => !(v > 0))) return toast('Enter every price');
    const p = { prices, trial_days: n('trial'), remind_days: n('remind'), grace_days: n('grace'), multi_min: n('mmin'), multi_pct: n('mpct'), founding_limit: n('flim'), founding_pct: n('fpct'), referral_months: n('ref'),
      orange_number: $('#r-om').value, mtn_number: $('#r-mtn').value, pay_name: $('#r-name').value, support_phone: $('#r-sup').value };
    const pl = readPlans();
    if (pl.addons.some(a => !a.label)) return toast('Give every add-on a name');
    try { await rpc('admin_save_platform', { p }); await rpc('admin_save_plans', { p_plans: pl.plans, p_addons: pl.addons }); toast('Saved'); await load(); } catch (e) { toast(e.message); }
  },
  csv: () => csv([['Business', 'Type', 'Plan', 'Billing', 'Paid until', 'State', 'Owner email', 'Phone', 'Signed up', 'Last used', 'Reseller', 'Founding'],
    ...V.clients.map(c => [c.name, typeLabel(c.type), c.plan, c.billing, c.licence_until, c.status === 'suspended' ? 'suspended' : c.state, c.owner_email, c.contact_phone, c.owner_joined ? 'yes' : 'no', c.last_used ? String(c.last_used).slice(0, 10) : '', V.rmap[c.id] || '', c.founding ? 'yes' : ''])], 'laala-clients-' + today() + '.csv'),
  pcsv: () => csv([['Date', 'Business', 'Kind', 'Plan', 'Billing', 'Amount US$', 'Method', 'Transaction ID', 'Status'],
    ...V.pays.map(p => [String(p.created_at).slice(0, 10), p.business, p.kind, p.plan, p.billing, p.amount_usd, p.method, p.ref, p.status])], 'laala-payments-' + today() + '.csv'),
  new: () => { const t = new Date(); t.setUTCDate(t.getUTCDate() + (V.plat.trial_days || 30)); V.edit = { type: 'shop', plan: 'Trial', billing: 'monthly', licence_until: t.toISOString().slice(0, 10), modules: {} }; draw(); },
  open: (el, ev) => { if (ev) ev.preventDefault(); if (V.clients.some(x => x.id === el.dataset.id)) go('client', el.dataset.id); },
  edit: el => { const c = V.clients.find(x => x.id === V.cid); if (c) { V.edit = { ...c }; draw(); if (el.dataset.v === 'pay' && $('#c-paybox')) $('#c-paybox').scrollIntoView({ block: 'center' }); } },
  close: () => { V.edit = null; draw(); },
  ovclose: (el, ev) => { if (ev.target === el) { V.edit = null; draw(); } },
  add: el => { const i = $('#c-until'); i.value = addMonths(i.value, Number(el.dataset.m)); toast('Paid until ' + fmtD(i.value) + '. Tap Save to keep it.'); },
  async save(el) {
    if (V.saving) return;                     // one tap = one client, even if the internet is slow
    const p = readForm();
    if (!p.name) return toast('Enter the business name');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.owner_email)) return toast("Enter the owner's email");
    const rsCode = ($('#c-rs') || {}).value ? $('#c-rs').value.trim().toUpperCase() : '';
    if (rsCode && !V.rs.some(r => r.code === rsCode) && rsCode !== (V.rmap[V.edit.id] || '')) return toast('No reseller has the code ' + rsCode);
    const btn = el && el.closest('button'), label = btn ? btn.textContent : '';
    V.saving = true; if (btn) { btn.disabled = true; btn.textContent = V.edit.id ? 'Saving…' : 'Adding…'; }
    try {
      const { ad, gifts } = readAddons(), same = (x, y) => JSON.stringify(Object.entries(x).sort()) === JSON.stringify(Object.entries(y || {}).sort());
      if (V.edit.id) await rpc('admin_update_client', { p_id: V.edit.id, p });
      const id = V.edit.id || await rpc('admin_create_client', { p });
      if (rsCode !== (V.rmap[id] || '')) await rpc('admin_set_reseller', { p_id: id, p_code: rsCode });
      if ($('#c-adds') && (V.edit.id ? !same(ad, V.edit.addons) || !same(gifts, V.edit.gift_addons) : Object.keys(ad).length)) await rpc('admin_set_addons', { p_id: id, p_addons: ad, p_gifts: gifts });
      toast(V.edit.id ? 'Saved' : 'Client added. Tell the owner to create their login with ' + p.owner_email);
      V.edit = null; V.saving = false; await load();
    } catch (e) { V.saving = false; if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = label; } toast(e.message); }
  },
  async suspend(el) {
    const c = V.clients.find(x => x.id === V.cid), off = el.dataset.v === 'suspended';
    if (!confirm(off ? `Suspend ${c.name}? They will not be able to sell until you reopen them.` : `Reopen ${c.name}?`)) return;
    try { await rpc('admin_update_client', { p_id: c.id, p: { status: el.dataset.v } }); toast(off ? 'Suspended' : 'Reopened'); await load(); } catch (e) { toast(e.message); }
  },
  async addnote() {
    const t = $('#n-body').value.trim(); if (!t) return toast('Write the note first');
    try { await rpc('admin_add_note', { p_biz: V.cid, p_body: t }); toast('Note added'); await afterGo(); } catch (e) { toast(e.message); }
  },
  // A reminder link opens WhatsApp; the console writes it in Who did what.
  sent: el => {
    const k = el.dataset.k; V.sent[(k === 'signup' ? 's' : '') + el.dataset.id] = true;
    rpc('admin_note_action', { p_action: k === 'signup' ? 'Sent a sign-up reminder' : 'Sent a renewal reminder', p_biz: el.dataset.id }).then(() => rpc('admin_log', { p_limit: 300 })).then(l => { V.log = l || []; draw(); }).catch(() => draw());
  },
  tnew: () => { V.tEdit = { role: 'support', perms: {} }; draw(); },
  tedit: el => { const p = V.team.people.find(x => x.user_id === el.dataset.id); V.tEdit = { ...p, perms: { ...(p.perms || {}) } }; draw(); },
  tclose: () => { V.tEdit = null; draw(); },
  tovclose: (el, ev) => { if (ev.target === el) { V.tEdit = null; draw(); } },
  async tsave() {
    const t = V.tEdit, role = $('#t-role') ? $('#t-role').value : t.role, base = ROLE_PERMS[role] || [], perms = {};
    for (const el of document.querySelectorAll('[data-perm]')) if (el.checked !== base.includes(el.dataset.perm)) perms[el.dataset.perm] = el.checked;
    const p = { name: $('#t-name').value.trim(), role, perms };
    try {
      if (!t.user_id) { p.email = $('#t-email').value.trim(); if (!p.name) return toast('Enter their name'); await rpc('admin_team_invite', { p }); toast('Invited. Tell ' + p.name + ' to open the console and create a login with ' + p.email); }
      else { await rpc('admin_team_save', { p_user: t.user_id, p }); toast('Saved'); }
      V.tEdit = null; await load();
    } catch (e) { toast(e.message); }
  },
  async tremove() {
    const t = V.tEdit; if (!confirm(`Remove ${t.name || t.email} from the team? The console stops working for them at once.`)) return;
    try { await rpc('admin_team_remove', { p_user: t.user_id }); toast('Removed'); V.tEdit = null; await load(); } catch (e) { toast(e.message); }
  },
  async tcancel(el) { try { await rpc('admin_team_remove', { p_invite: el.dataset.id }); toast('Invite cancelled'); await load(); } catch (e) { toast(e.message); } },
  async pw() {
    const pw = $('#s-pw').value; if (pw.length < 8) return toast('Use 8 characters or more');
    const { error } = await sb.auth.updateUser({ password: pw }); toast(error ? error.message : 'Password changed'); if (!error) $('#s-pw').value = '';
  },
  async install() { if (!V.install) return; V.install.prompt(); try { await V.install.userChoice; } catch (e) {} V.install = null; draw(); },
};
const inputs = {
  q: el => { V.q = el.value; const keep = el.selectionStart; draw(); const n = $('#a-q'); n.focus(); n.setSelectionRange(keep, keep); },
  lq: el => { V.lq = el.value; const keep = el.selectionStart; draw(); const n = $('#l-q'); n.focus(); n.setSelectionRange(keep, keep); },
  type: el => { if ($('#c-mods')) $('#c-mods').innerHTML = modsHtml({ type: el.value, modules: {}, plan: V.edit.plan, addons: V.edit.addons }); },
  trole: el => { const base = ROLE_PERMS[el.value] || []; $('#t-note').textContent = ROLE_NOTE[el.value] || ''; for (const c of document.querySelectorAll('[data-perm]')) c.checked = base.includes(c.dataset.perm); },
};

async function enter() {
  V.busy = 'Opening the console…'; draw();
  try {
    const me = await rpc('console_me');
    V.busy = '';
    if (!me) { V.step = 'denied'; return draw(); }
    V.me = { ...me, perms: me.perms || [] }; V.step = 'console';
    const m = location.hash.match(/^#\/(client)\/([\w-]+)|^#\/(\w+)/);
    if (m) { V.page = m[1] ? 'client' : m[3]; if (m[2]) V.cid = m[2]; }
    await load(); afterGo();
  } catch (e) { V.busy = ''; V.step = 'signin'; V.err = e.message; draw(); }
}
async function load() {
  const opt = (fn, args, d) => rpc(fn, args).catch(() => d);
  try {
    [V.clients, V.plat, V.reqs, V.rs, V.rmap, V.smap, V.lmap, V.pays, V.income, V.log] = await Promise.all([rpc('admin_list_clients'), rpc('admin_platform'), rpc('admin_list_requests'),
      opt('admin_list_resellers', null, []), opt('admin_client_resellers', null, {}), opt('admin_client_sources', null, {}), opt('admin_licence_codes', null, {}), can('money') ? opt('admin_list_payments', null, []) : [], can('money') ? opt('admin_income', null, []) : [],
      opt('admin_log', { p_limit: 300 }, [])]);
    V.clients = V.clients || []; V.reqs = V.reqs || []; V.rs = V.rs || []; V.rmap = V.rmap || {}; V.pays = V.pays || []; V.plat = V.plat || {}; V.income = V.income || []; V.log = V.log || [];
    if (V.page === 'team' && can('team')) V.team = await rpc('admin_team');
    if (V.page === 'client' && V.cid) V.detail[V.cid] = await opt('admin_client', { p_id: V.cid }, {});
  } catch (e) {
    if (/team/i.test(e.message)) { V.step = 'denied'; V.me = null; }       // removed from the team while signed in
    toast(e.message);
  }
  draw();
}

document.addEventListener('click', ev => { const el = ev.target.closest('[data-act]'); if (el && acts[el.dataset.act]) acts[el.dataset.act](el, ev); });
document.addEventListener('input', ev => { const el = ev.target.closest('[data-in]'); if (el && inputs[el.dataset.in]) inputs[el.dataset.in](el, ev); });
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && (V.edit || V.tEdit || V.more)) { V.edit = null; V.tEdit = null; V.more = false; draw(); return; }
  if (ev.key !== 'Enter') return; const el = ev.target.closest('[data-enter]'); if (el && acts[el.dataset.enter]) { ev.preventDefault(); acts[el.dataset.enter](el, ev); }
});
window.addEventListener('popstate', () => {
  if (V.step !== 'console') return;
  const m = location.hash.match(/^#\/(client)\/([\w-]+)|^#\/(\w+)/);
  V.page = m ? (m[1] ? 'client' : m[3]) : 'home'; if (m && m[2]) V.cid = m[2]; V.edit = null; V.tEdit = null; draw(); afterGo();
});
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); V.install = e; if (V.page === 'settings') draw(); });
// Fresh numbers every 2 minutes while the console is open and nothing is being typed.
setInterval(() => { if (V.step === 'console' && !V.edit && !V.tEdit && !document.hidden && !['INPUT', 'TEXTAREA', 'SELECT'].includes((document.activeElement || {}).tagName)) load(); }, 120000);

(async () => {
  if (sb) { try { const { data } = await sb.auth.getSession(); if (data.session) { V.email = data.session.user.email || ''; return enter(); } } catch (e) {} }
  draw();
})();
