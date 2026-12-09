// The product owner's console (admin.html): add client businesses, choose their type and parts,
// and keep their plan and licence date. It never shows a client's sales or records.
import { APP, SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { TYPES, MODULES, switched, PLANS_START, ADDONS_START, PLAN_NAMES } from './modules.js';
import { esc, toast } from './util.js';

const $ = s => document.querySelector(s);
const sb = window.__MOCK_SB__ || (SUPABASE_URL && SUPABASE_KEY && window.supabase
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, storageKey: 'bd-admin' } }) : null);

const V = { step: 'signin', err: '', note: '', busy: '', email: '', clients: [], edit: null, q: '', pays: [], reqs: [], plat: {}, f: 'all', rules: false, rs: [], rmap: {}, rsOpen: false, rsEdit: null };
const PLANS = ['Trial', 'Starter', 'Business', 'Pro'];
const usd = n => '$' + Number(n || 0).toFixed(2);
const wa = p => { let d = String(p || '').replace(/\D/g, ''); if (d.startsWith('0')) d = '231' + d.slice(1); return d; };
const today = () => new Date().toISOString().slice(0, 10);
function addMonths(d, n) {
  const x = new Date((d && d > today() ? d : today()) + 'T12:00:00Z');
  const day = x.getUTCDate(); x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + n);
  const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate();
  x.setUTCDate(Math.min(day, last)); return x.toISOString().slice(0, 10);
}
const daysLeft = d => d ? Math.round((new Date(d + 'T12:00:00Z') - new Date(today() + 'T12:00:00Z')) / 86400000) : null;
async function rpc(fn, args) { const { data, error } = await sb.rpc(fn, args || {}); if (error) throw new Error(error.message); return data; }

// ---------------- screens ----------------
function draw() {
  const app = $('#app');
  if (!sb) { app.innerHTML = wrap('<div class="panel"><h2>Not connected yet</h2><p class="mut">Fill in the database address in <b>js/config.js</b> first.</p></div>'); return; }
  if (V.busy) { app.innerHTML = wrap(`<p class="sub">${esc(V.busy)}</p>`); return; }
  if (V.step === 'signin' || V.step === 'signup') { app.innerHTML = signinHtml(); return; }
  if (V.step === 'denied') { app.innerHTML = wrap(`<div class="panel"><h2>Not allowed</h2><p class="mut">This login is not the product owner. The console is only for ${esc(APP.name)}'s owner.</p><button class="btn block" data-act="out">Sign out</button></div>`); return; }
  app.innerHTML = consoleHtml();
}
const wrap = inner => `<div class="login"><img src="img/logo.jpg" alt=""><h1>${esc(APP.name)} console</h1>${inner}</div>`;

function signinHtml() {
  const up = V.step === 'signup';
  return wrap(`<p class="sub">For the product owner only</p><div class="panel">
    <h2 style="margin-bottom:6px">${up ? 'Create your console login' : 'Sign in'}</h2>
    ${V.err ? `<div class="warnbox">${esc(V.err)}</div>` : ''}${V.note ? `<div class="info">${esc(V.note)}</div>` : ''}
    <label class="f">Email<input id="a-email" type="email" autocomplete="username" value="${esc(V.email)}" autofocus></label>
    <label class="f">Password<input id="a-pw" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" data-enter="${up ? 'signup' : 'signin'}"></label>
    <button class="btn pri block lg" data-act="${up ? 'signup' : 'signin'}">${up ? 'Create login' : 'Sign in'}</button>
    <p class="small" style="text-align:center;margin:14px 0 0">${up ? '<a href="#" data-act="mode" data-v="signin">I already have a login</a>' : '<a href="#" data-act="mode" data-v="signup">First time? Create your login</a>'}</p></div>`);
}

function statusTag(c) {
  if (c.status === 'suspended') return '<span class="tag red">Suspended</span>';
  const d = daysLeft(c.licence_until);
  if (d == null) return '<span class="tag">No end date</span>';
  if (c.state === 'readonly') return `<span class="tag red">Read-only · ended ${-d} days ago</span>`;
  if (c.state === 'grace') return `<span class="tag red">Ended ${-d} day${d === -1 ? '' : 's'} ago · grace</span>`;
  if (d <= (V.plat.remind_days || 7)) return `<span class="tag gold">${c.plan === 'Trial' ? 'Trial ends' : 'Ends'} in ${d} day${d === 1 ? '' : 's'}</span>`;
  return c.plan === 'Trial' ? '<span class="tag blue">Free trial</span>' : '<span class="tag green">Paid</span>';
}
const soonOf = c => { const d = daysLeft(c.licence_until); return c.status !== 'suspended' && d != null && d >= 0 && d <= (V.plat.remind_days || 7); };
const FILTERS = [['all', 'All', () => true], ['trial', 'Free trial', c => c.state === 'trial'], ['paid', 'Paid', c => c.state === 'paid'], ['soon', 'Ends soon', soonOf],
  ['grace', 'Grace days', c => c.state === 'grace'], ['readonly', 'Read-only', c => c.state === 'readonly'], ['suspended', 'Suspended', c => c.status === 'suspended'], ['founding', 'Founding', c => c.founding]];
function reminder(c) {
  const d = daysLeft(c.licence_until), when = d >= 0 ? `ends in ${d} day${d === 1 ? '' : 's'} (${c.licence_until})` : `ended on ${c.licence_until}`;
  return `Hello, your ${APP.name} ${c.plan === 'Trial' ? 'free trial' : 'licence'} for ${c.name} ${when}. Renew in the app: Licence → choose your plan → pay with Orange Money or MTN MoMo. Thank you!`;
}

function consoleHtml() {
  const fl = (FILTERS.find(f => f[0] === V.f) || FILTERS[0])[2];
  const L = V.clients.filter(c => fl(c) && (!V.q || (c.name + ' ' + (c.owner_email || '') + ' ' + (c.contact_phone || '')).toLowerCase().includes(V.q.toLowerCase())));
  const waiting = V.pays.filter(p => p.status === 'pending');
  const act = V.clients.filter(c => c.status !== 'suspended');
  const soon = act.filter(c => { const d = daysLeft(c.licence_until); return d != null && d >= 0 && d <= 7; }).length;
  const late = act.filter(c => { const d = daysLeft(c.licence_until); return d != null && d < 0; }).length;
  return `<div class="adm"><div class="adm-top"><img src="img/logo.jpg" alt=""><div><h1>${esc(APP.name)} clients</h1><span class="mut small">Signed in as ${esc(V.email)}</span></div><div class="sp"></div>
    <button class="btn" data-act="rsopen">Resellers${V.rs.some(r => Number(r.owed) > 0) ? ' · ' + usd(V.rs.reduce((a, r) => a + Number(r.owed), 0)) + ' to pay' : ''}</button><button class="btn" data-act="rules">Prices and rules</button><button class="btn" data-act="reload">Refresh</button><button class="btn" data-act="out">Sign out</button></div>
    <div class="stats"><div class="card"><small class="mut">Clients</small><div class="big num">${V.clients.length}</div></div>
      <div class="card"><small class="mut">Active</small><div class="big num">${act.length}</div></div>
      <div class="card"><small class="mut">Licence ends this week</small><div class="big num">${soon}</div></div>
      <div class="card"><small class="mut">Licence expired</small><div class="big num">${late}</div></div>
      <div class="card"><small class="mut">Payments to check</small><div class="big num" id="a-wait">${waiting.length}</div></div></div>
    ${waiting.length ? `<div class="card" style="margin-bottom:14px"><h2 style="margin-top:0">Payments to check</h2><p class="mut small" style="margin-top:0">Look for each transaction ID in your Orange Money or MTN MoMo messages. Confirm only what you received.</p>
      <table><tbody>${waiting.map(p => `<tr><td><b>${esc(p.business)}</b><br><span class="mut small">${p.kind === 'addon' ? 'Add-on: ' + esc(addonText(p.addons)) + (p.note ? ' · ' + esc(p.note) : '') : esc(p.plan) + ' · ' + (p.billing === 'annual' ? '12 months' : '1 month') + (p.addons && Object.keys(p.addons).length ? ' + ' + esc(addonText(p.addons)) : '')}${Number(p.discount_pct) ? ' · ' + p.discount_pct + '% off' : ''}</span></td>
        <td><b>${usd(p.amount_usd)}</b><br><span class="mut small">${esc(p.method)}</span></td><td>ID <b>${esc(p.ref)}</b><br><span class="mut small">${esc(p.payer_phone || '')} · ${esc(String(p.created_at).slice(0, 16).replace('T', ' '))}</span></td>
        <td style="text-align:right;white-space:nowrap"><button class="btn sm" data-act="reject" data-id="${p.id}">Not received</button> <button class="btn sm go" data-act="confirm" data-id="${p.id}">Confirm</button></td></tr>`).join('')}</tbody></table></div>` : ''}
    ${V.reqs.length ? `<div class="card" id="a-reqs" style="margin-bottom:14px"><h2 style="margin-top:0">Asked to delete their business</h2><p class="mut small" style="margin-top:0">Call or WhatsApp the owner first to be sure. Deleting removes the business and all its records and cannot be undone. Then remove their logins in Supabase → Authentication.</p>
      <table><tbody>${V.reqs.map(r => `<tr><td><b>${esc(r.business)}</b><br><span class="mut small">${esc(r.by_email || '')} · ${esc(String(r.created_at).slice(0, 16).replace('T', ' '))}</span></td><td>${esc(r.note || '')}</td>
        <td style="text-align:right"><button class="btn sm danger" data-act="delbiz" data-id="${r.business_id}" data-n="${esc(r.business)}">Delete for good</button></td></tr>`).join('')}</tbody></table></div>` : ''}
    <div class="chips" style="margin-bottom:10px;flex-wrap:wrap">${FILTERS.map(([k, l, f]) => `<button class="chip${V.f === k ? ' on' : ''}" data-act="filt" data-v="${k}">${l} (${V.clients.filter(f).length})</button>`).join('')}</div>
    <div class="row" style="margin-bottom:12px"><input id="a-q" placeholder="Search by name, email or phone" value="${esc(V.q)}" data-in="q"><button class="btn pri" style="flex:none" data-act="new">+ Add a client</button></div>
    <div class="card" style="padding:6px 10px;overflow-x:auto"><table><thead><tr><th>Business</th><th>Type</th><th>Plan</th><th>Paid until</th><th>Owner</th><th>Last used</th></tr></thead><tbody>
    ${L.length ? L.map(c => `<tr class="click" data-act="open" data-id="${c.id}"><td><b>${esc(c.name)}</b>${c.contact_phone ? '<br><span class="mut small">' + esc(c.contact_phone) + '</span>' : ''}</td>
      <td>${esc((TYPES[c.type] || {}).label || c.type)}${V.rmap[c.id] ? '<br><span class="tag">via ' + esc(V.rmap[c.id]) + '</span>' : ''}</td><td>${esc(c.plan || '—')}${c.billing && c.plan !== 'Trial' ? '<br><span class="mut small">' + (c.billing === 'annual' ? 'Annual' : 'Monthly') + (c.price_monthly != null ? ' · ' + usd(c.price_monthly) + '/mo' : '') + '</span>' : ''}${c.addons && Object.keys(c.addons).length ? '<br><span class="mut small">+ ' + esc(addonText(c.addons, c.gift_addons)) + '</span>' : ''}${c.devices != null && c.devices_used > c.devices ? `<br><span class="tag red">${c.devices_used} devices, plan allows ${c.devices}</span>` : ''}${c.founding ? '<br><span class="tag blue">Founding</span>' : ''}${c.discount && Number(c.discount.pct) && !c.founding ? '<br><span class="tag">' + c.discount.pct + '% off</span>' : ''}${c.pending ? '<br><span class="tag gold">payment to check</span>' : ''}</td>
      <td>${esc(c.licence_until || '—')}<br>${statusTag(c)}${c.contact_phone && (soonOf(c) || c.state === 'grace' || c.state === 'readonly') ? `<br><a class="small" target="_blank" rel="noopener" href="https://wa.me/${wa(c.contact_phone)}?text=${encodeURIComponent(reminder(c))}" data-act="nop">WhatsApp reminder</a>` : ''}</td>
      <td>${esc(c.owner_email || '')}<br>${c.owner_joined ? `<span class="tag green">Joined · ${c.logins} login${c.logins === 1 ? '' : 's'}</span>` : '<span class="tag gold">Not signed up yet</span>'}</td>
      <td class="small">${c.last_used ? esc(new Date(c.last_used).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })) : '<span class="mut">never</span>'}</td></tr>`).join('')
      : `<tr><td colspan="6" class="mut" style="padding:20px">${V.clients.length ? 'No client matches.' : 'No clients yet. Tap “Add a client”.'}</td></tr>`}
    </tbody></table></div>
    <p class="mut small" style="margin-top:14px">You see each client's plan and licence only. Their sales, stock and money stay private to them.</p>
    ${V.edit ? formHtml() : ''}${V.rules ? rulesHtml() : ''}${V.rsOpen ? resellersHtml() : ''}</div>`;
}

function formHtml() {
  const c = V.edit, isNew = !c.id, b = { type: c.type, modules: c.modules || {} };
  return `<div class="ov" data-act="ovclose"><div class="box wide" role="dialog" aria-modal="true">
    <div class="mh"><h2>${isNew ? 'Add a client' : esc(c.name)}</h2><button class="btn sm ghost" data-act="close">Close</button></div>
    <div class="grid2"><label class="f">Business name<input id="c-name" value="${esc(c.name || '')}" ${isNew ? 'autofocus' : ''}></label>
      <label class="f">Business type<select id="c-type" data-in="type">${Object.entries(TYPES).map(([k, t]) => `<option value="${k}" ${c.type === k ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select></label>
      <label class="f">Owner's email (they sign up with it)<input id="c-email" type="email" value="${esc(c.owner_email || '')}"></label>
      <label class="f">Phone<input id="c-phone" type="tel" value="${esc(c.contact_phone || '')}"></label>
      <label class="f">Plan<select id="c-plan">${PLANS.map(k => `<option ${(c.plan || 'Trial') === k ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
      <label class="f">Pays<select id="c-billing"><option value="monthly" ${c.billing !== 'annual' ? 'selected' : ''}>Monthly</option><option value="annual" ${c.billing === 'annual' ? 'selected' : ''}>Annually</option></select></label>
      <label class="f">Paid until<input id="c-until" type="date" value="${esc(c.licence_until || '')}"></label>
      ${isNew ? '' : `<label class="f">Status<select id="c-status"><option value="active" ${c.status !== 'suspended' ? 'selected' : ''}>Active</option><option value="suspended" ${c.status === 'suspended' ? 'selected' : ''}>Suspended</option></select></label>`}
      <label class="f">Reseller who brought them (their code)<input id="c-rs" value="${esc(V.rmap[c.id] || c.reseller || '')}" placeholder="e.g. AG-MOSES" style="text-transform:uppercase"></label>
      <label class="f">Referred by (another client's code)<input id="c-ref" value="${esc(c.referred_by || '')}" placeholder="e.g. 7F3A2C" style="text-transform:uppercase"></label>
      <label class="f" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="c-found" style="width:auto" ${c.founding || (isNew && V.clients.filter(x => x.founding).length < (V.plat.founding_limit ?? 50)) ? 'checked' : ''}> Founding client (${V.plat.founding_pct ?? 30}% off for life)</label></div>
    ${isNew ? '' : `<p class="mut small" style="margin:-6px 0 10px">Their referral code: <b>${esc(c.ref_code || '')}</b>${c.discount && Number(c.discount.pct) ? ' · discount now ' + c.discount.pct + '% (' + esc(c.discount.why) + ')' : ''}</p>`}
    <div class="row" style="margin:-4px 0 14px;flex-wrap:wrap"><span class="mut small" style="flex:none">Payment received:</span>
      <button class="btn sm" style="flex:none" data-act="add" data-m="1">+ 1 month</button><button class="btn sm" style="flex:none" data-act="add" data-m="3">+ 3 months</button><button class="btn sm" style="flex:none" data-act="add" data-m="12">+ 12 months</button></div>
    <h3>Parts switched on</h3><p class="mut small" style="margin:2px 0 0">Ticked by the business type. Change any box for this client only. Selling, products, stock, customers, staff, money and reports are always on.</p>
    <div class="mods" id="c-mods">${modsHtml({ ...b, plan: c.plan, addons: c.addons })}</div>
    ${clientAddonsHtml(c)}
    <label class="f">Notes (only you see these)<textarea id="c-notes" rows="2">${esc(c.notes || '')}</textarea></label>
    ${isNew ? '' : `<div class="info">To start, the owner opens <b>${esc(appUrl())}</b>, taps <b>“Create your login”</b> and uses <b>${esc(c.owner_email || '')}</b>.</div>`}
    <button class="btn pri block lg" data-act="save">${isNew ? 'Add client' : 'Save changes'}</button></div></div>`;
}
// ---------- resellers: agents who sign up clients and earn a cut ----------
function resellersHtml() {
  const r = V.rsEdit, f = (id, l, v, t = 'text', extra = '') => `<label class="f">${l}<input id="rs-${id}" type="${t}" value="${esc(v ?? '')}" ${extra}></label>`;
  return `<div class="ov"><div class="box wide" role="dialog" aria-modal="true"><div class="mh"><h2>Resellers</h2><button class="btn sm ghost" data-act="rsclose">Close</button></div>
    <p class="mut small" style="margin-top:0">Agents who find clients for you. They sign in at <b>${esc(appUrl())}reseller.html</b> with the email you enter here, add new clients (who start on the free trial), and see what they earned. When a client's payment is confirmed, the reseller gets their % of it. You send them the money and mark it paid here.</p>
    <table id="rs-list"><thead><tr><th>Reseller</th><th>Code</th><th>Cut</th><th>Clients</th><th>To pay</th><th></th></tr></thead><tbody>${V.rs.map(x => `<tr><td><b>${esc(x.name)}</b>${x.active ? '' : ' <span class="tag red">off</span>'}<br><span class="mut small">${esc(x.email)}${x.phone ? ' · ' + esc(x.phone) : ''}${x.joined ? '' : ' · not signed in yet'}</span></td>
      <td style="white-space:nowrap"><b>${esc(x.code)}</b></td><td>${x.pct}%${x.months ? '<br><span class="mut small">first ' + x.months + ' months</span>' : ''}</td><td>${x.clients}<br><span class="mut small">${x.paying} paying</span></td>
      <td><b>${usd(x.owed)}</b><br><span class="mut small">${usd(x.paid)} paid before</span></td>
      <td style="text-align:right;white-space:nowrap"><button class="btn sm" data-act="rsedit" data-id="${x.id}">Edit</button>${Number(x.owed) > 0 ? ` <button class="btn sm go" data-act="rspay" data-id="${x.id}">Mark paid</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="mut">No resellers yet.</td></tr>'}</tbody></table>
    <h3>${r && r.id ? 'Edit ' + esc(r.name) : 'Add a reseller'}</h3><div class="grid2">
      ${f('name', 'Name', r && r.name)}${f('email', 'Email (they sign in with it)', r && r.email, 'email')}${f('phone', 'Phone / WhatsApp', r && r.phone, 'tel')}${f('code', 'Their code (clients can give it)', r && r.code, 'text', 'placeholder="e.g. AG-MOSES" style="text-transform:uppercase"')}
      ${f('pct', 'Their cut, % of what each client pays', r ? r.pct : 20, 'number', 'min="0" max="100"')}${f('months', 'Only for the first … months of each client (empty = always)', r && r.months, 'number', 'min="1"')}
      ${f('payto', 'Pay them by (Orange / MTN number)', r && r.pay_to, 'tel')}
      <label class="f" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="rs-active" style="width:auto" ${!r || r.active ? 'checked' : ''}> Active</label></div>
    <div class="row">${r && r.id ? '<button class="btn" data-act="rsnew">Cancel</button>' : ''}<button class="btn pri" data-act="rssave">${r && r.id ? 'Save' : 'Add reseller'}</button></div></div></div>`;
}
function rulesHtml() {
  const s = V.plat, pr = s.prices || {}, f = (id, l, v, t = 'number') => `<label class="f">${l}<input id="r-${id}" type="${t}" value="${esc(v ?? '')}"></label>`;
  return `<div class="ov"><div class="box wide" role="dialog" aria-modal="true"><div class="mh"><h2>Prices and rules</h2><button class="btn sm ghost" data-act="rclose">Close</button></div>
    <h3>Prices (US$ a month). Yearly = 10 months.</h3><div class="grid2">${PLANS.slice(1).map(k => f('p' + k, k, pr[k])).join('')}</div>
    ${plansRulesHtml()}
    <h3>Trial, reminder and grace</h3><div class="grid2">${f('trial', 'Free trial (days)', s.trial_days)}${f('remind', 'Remind before the end (days)', s.remind_days)}${f('grace', 'Grace after the end, then read-only (days)', s.grace_days)}</div>
    <h3>Discounts</h3><div class="grid2">${f('mmin', 'Owners with this many businesses or more…', s.multi_min)}${f('mpct', '…get this % off each', s.multi_pct)}${f('flim', 'Founding offer: first how many clients', s.founding_limit)}${f('fpct', 'Founding: % off for life', s.founding_pct)}${f('ref', 'Referral: free months', s.referral_months)}</div>
    <p class="mut small">A client gets the bigger of its discounts, not both.</p>
    <h3>Where clients pay you</h3><div class="grid2">${f('om', 'Your Orange Money number', s.orange_number, 'tel')}${f('mtn', 'Your MTN MoMo number', s.mtn_number, 'tel')}${f('name', 'Name on the account', s.pay_name, 'text')}${f('sup', 'Support WhatsApp number', s.support_phone, 'tel')}</div>
    <button class="btn pri block lg" data-act="rsave">Save</button></div></div>`;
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
  const free = a => `<label class="small" style="display:inline-flex;gap:4px;align-items:center;margin-left:6px"><input type="checkbox" data-gift="${esc(a.key)}" ${g[a.key] ? 'checked' : ''} style="width:auto"> free</label>`;
  return `<h3>Add-ons</h3><p class="mut small" style="margin:2px 0 6px">Clients buy these in the app (Licence). You can switch any of them on here for any client. Tick <b>free</b> to give it as a gift: it is never charged, also at renewal.${c.id ? ` Devices: <b>${c.devices_used || 0}</b> in use of <b>${c.devices == null ? 'no limit' : c.devices}</b>.` : ''}</p>
    <div class="mods" id="c-adds">${addonsOf().map(a => a.qty
      ? `<label><span>${esc(a.label)} <input type="number" min="0" max="50" data-add="${esc(a.key)}" value="${Number(ad[a.key]) || 0}" style="width:70px;display:inline-block">${free(a)}<small>${usd(a.price)} a month each${g[a.key] ? ' · ' + g[a.key] + ' free' : ''}</small></span></label>`
      : `<label><input type="checkbox" data-add="${esc(a.key)}" ${ad[a.key] ? 'checked' : ''}><span>${esc(a.label)}${free(a)}<small>${usd(a.price)} a month${a.on === false ? ' · not offered now' : ''}</small></span></label>`).join('')}</div>`;
}
// Ticked boxes and numbers → { ad: add-ons on, gifts: the free ones }. A gift with no number counts 1.
const readAddons = () => {
  const ad = {}, gifts = {};
  for (const el of document.querySelectorAll('[data-add]')) { const v = el.type === 'checkbox' ? (el.checked ? 1 : 0) : Math.max(0, Math.floor(Number(el.value) || 0)); if (v) ad[el.dataset.add] = v; }
  for (const el of document.querySelectorAll('[data-gift]')) if (el.checked) { const k = el.dataset.gift; gifts[k] = ad[k] || 1; ad[k] = ad[k] || 1; }
  return { ad, gifts };
};
function plansRulesHtml() {
  const P = plansOf(), A = addonsOf(), feats = Object.entries(MODULES);
  return `<h3>Plans: what each one includes</h3><p class="mut small" style="margin:2px 0 8px">Selling, stock, customers, staff, money in US$ and L$, all payment methods, working offline, receipts, reports, the day summary and backups are in every plan. A free trial gets everything in Pro. Leave devices empty for no limit.</p>
    <div style="overflow-x:auto"><table class="pm" id="r-plans"><thead><tr><th>Part</th>${PLAN_NAMES.map(k => `<th style="text-align:center">${k}</th>`).join('')}</tr>
      <tr><td><b>Tills and phones</b></td>${PLAN_NAMES.map(k => `<td style="text-align:center"><input type="number" min="1" data-pdev="${k}" value="${P[k] && P[k].devices != null ? P[k].devices : ''}" placeholder="no limit" style="width:80px"></td>`).join('')}</tr></thead>
      <tbody>${feats.map(([f, m]) => `<tr><td>${esc(m.label)}</td>${PLAN_NAMES.map(k => `<td style="text-align:center"><input type="checkbox" data-pf="${k}" data-f="${f}" ${((P[k] || {}).features || []).includes(f) ? 'checked' : ''} style="width:auto"></td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <h3>Add-ons (US$ a month)</h3><p class="mut small" style="margin:2px 0 8px">A client on a smaller plan can buy these on top. Untick "Offered" to stop selling one (clients who have it keep it).</p>
    <div id="r-adds">${A.map(a => `<div class="card" style="padding:10px;margin-bottom:8px" data-ak="${esc(a.key)}"><div class="row" style="flex-wrap:wrap;gap:8px;align-items:center">
      <input data-al value="${esc(a.label)}" style="flex:2 1 200px"><label style="flex:none" class="small">US$ <input type="number" min="0" step="0.5" data-ap value="${esc(a.price)}" style="width:80px;display:inline-block"></label>
      <label class="small" style="flex:none"><input type="checkbox" data-aon ${a.on !== false ? 'checked' : ''} style="width:auto"> Offered</label></div>
      ${Number(a.devices) ? `<p class="mut small" style="margin:6px 0 0">Each one adds ${a.devices} till or phone.</p>` : `<details><summary class="small">Parts it gives (${(a.features || []).length})</summary><div class="mods">${feats.map(([f, m]) => `<label><input type="checkbox" data-af="${f}" ${(a.features || []).includes(f) ? 'checked' : ''}><span>${esc(m.label)}</span></label>`).join('')}</div></details>`}</div>`).join('')}</div>`;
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
const appUrl = () => location.href.replace(/admin\.html.*$/, '');

// Only the boxes that differ from the type's normal set are stored.
function readForm() {
  const type = $('#c-type').value, mods = {};
  for (const el of document.querySelectorAll('[data-mod]')) { const k = el.dataset.mod; if (el.checked !== TYPES[type].modules.includes(k)) mods[k] = el.checked; }
  const p = { name: $('#c-name').value.trim(), type, owner_email: $('#c-email').value.trim(), contact_phone: $('#c-phone').value.trim(), plan: $('#c-plan').value.trim(),
    billing: $('#c-billing').value, licence_until: $('#c-until').value, notes: $('#c-notes').value.trim(), modules: mods };
  if ($('#c-status')) p.status = $('#c-status').value;
  p.founding = $('#c-found').checked; p.referred_by = $('#c-ref').value.trim().toUpperCase();
  return p;
}

// ---------------- actions ----------------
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
  async out() { try { await sb.auth.signOut(); } catch (e) {} V.step = 'signin'; V.clients = []; V.edit = null; draw(); },
  reload: () => load(),
  async delbiz(el) {
    const n = prompt('This deletes ' + el.dataset.n + ' and ALL its records for good. Type the business name exactly to confirm:');
    if (n == null) return;
    try { const k = await rpc('admin_delete_business', { p_id: el.dataset.id, p_confirm: n.trim() }); toast('Deleted ' + el.dataset.n + ' (' + k + ' records)'); await load(); } catch (e) { toast(e.message); }
  },
  nop: () => {},
  filt: el => { V.f = el.dataset.v; draw(); },
  async confirm(el) {
    const p = V.pays.find(x => x.id === el.dataset.id);
    if (!confirm(`Confirm ${usd(p.amount_usd)} from ${p.business} by ${p.method} (ID ${p.ref})? Only if you received it.`)) return;
    try { const d = await rpc('admin_confirm_payment', { p_id: p.id }); toast(p.business + ' is paid until ' + d); await load(); } catch (e) { toast(e.message); }
  },
  async reject(el) {
    const p = V.pays.find(x => x.id === el.dataset.id), why = prompt('Why? The client sees this note.', 'Payment not found in our messages');
    if (why == null) return;
    try { await rpc('admin_reject_payment', { p_id: p.id, p_note: why }); toast('Marked as not received'); await load(); } catch (e) { toast(e.message); }
  },
  rules: () => { V.rules = true; draw(); },
  rsopen: () => { V.rsOpen = true; V.rsEdit = null; draw(); },
  rsclose: () => { V.rsOpen = false; draw(); },
  rsnew: () => { V.rsEdit = null; draw(); },
  rsedit: el => { V.rsEdit = { ...V.rs.find(x => x.id === el.dataset.id) }; draw(); },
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
  rclose: () => { V.rules = false; draw(); },
  async rsave() {
    const n = id => Number($('#r-' + id).value), prices = {};
    for (const k of PLANS.slice(1)) prices[k] = n('p' + k);
    if (Object.values(prices).some(v => !(v > 0))) return toast('Enter every price');
    const p = { prices, trial_days: n('trial'), remind_days: n('remind'), grace_days: n('grace'), multi_min: n('mmin'), multi_pct: n('mpct'), founding_limit: n('flim'), founding_pct: n('fpct'), referral_months: n('ref'),
      orange_number: $('#r-om').value, mtn_number: $('#r-mtn').value, pay_name: $('#r-name').value, support_phone: $('#r-sup').value };
    const pl = readPlans();
    if (pl.addons.some(a => !a.label)) return toast('Give every add-on a name');
    try { await rpc('admin_save_platform', { p }); await rpc('admin_save_plans', { p_plans: pl.plans, p_addons: pl.addons }); toast('Saved'); V.rules = false; await load(); } catch (e) { toast(e.message); }
  },
  new: () => { const t = new Date(); t.setUTCDate(t.getUTCDate() + (V.plat.trial_days || 30)); V.edit = { type: 'shop', plan: 'Trial', billing: 'monthly', licence_until: t.toISOString().slice(0, 10), modules: {} }; draw(); },
  open: el => { const c = V.clients.find(x => x.id === el.dataset.id); if (c) { V.edit = { ...c }; draw(); } },
  close: () => { V.edit = null; draw(); },
  ovclose: (el, ev) => { if (ev.target === el) { V.edit = null; draw(); } },
  add: el => { const i = $('#c-until'); i.value = addMonths(i.value, Number(el.dataset.m)); toast('Paid until ' + i.value + '. Tap Save to keep it.'); },
  async save() {
    const p = readForm();
    if (!p.name) return toast('Enter the business name');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.owner_email)) return toast("Enter the owner's email");
    { const rc = (($('#c-rs') || {}).value || '').trim().toUpperCase(); if (rc && !V.rs.some(r => r.code === rc)) return toast('No reseller has the code ' + rc); }
    try {
      const { ad, gifts } = readAddons(), same = (x, y) => JSON.stringify(Object.entries(x).sort()) === JSON.stringify(Object.entries(y || {}).sort());
      if (V.edit.id) await rpc('admin_update_client', { p_id: V.edit.id, p });
      const id = V.edit.id || await rpc('admin_create_client', { p });
      const rsCode = ($('#c-rs') || {}).value ? $('#c-rs').value.trim().toUpperCase() : '';
      if (rsCode !== (V.rmap[id] || '')) await rpc('admin_set_reseller', { p_id: id, p_code: rsCode });
      if (V.edit.id ? !same(ad, V.edit.addons) || !same(gifts, V.edit.gift_addons) : Object.keys(ad).length) await rpc('admin_set_addons', { p_id: id, p_addons: ad, p_gifts: gifts });
      toast(V.edit.id ? 'Saved' : 'Client added. Tell the owner to create their login with ' + p.owner_email);
      V.edit = null; await load();
    } catch (e) { toast(e.message); }
  },
};
const inputs = {
  q: el => { V.q = el.value; const keep = el.selectionStart; draw(); const n = $('#a-q'); n.focus(); n.setSelectionRange(keep, keep); },
  type: el => { $('#c-mods').innerHTML = modsHtml({ type: el.value, modules: {}, plan: V.edit.plan, addons: V.edit.addons }); },
};

async function enter() {
  V.busy = 'Opening the console…'; draw();
  try {
    const ok = await rpc('claim_product_owner');
    V.busy = '';
    if (!ok) { V.step = 'denied'; return draw(); }
    V.step = 'console'; await load();
  } catch (e) { V.busy = ''; V.step = 'signin'; V.err = e.message; draw(); }
}
async function load() {
  try { [V.clients, V.pays, V.plat, V.reqs, V.rs, V.rmap] = await Promise.all([rpc('admin_list_clients'), rpc('admin_list_payments'), rpc('admin_platform'), rpc('admin_list_requests'), rpc('admin_list_resellers').catch(() => []), rpc('admin_client_resellers').catch(() => ({}))]); V.rs = V.rs || []; V.rmap = V.rmap || {}; V.clients = V.clients || []; V.reqs = V.reqs || []; V.pays = V.pays || []; V.plat = V.plat || {}; } catch (e) { toast(e.message); }
  draw();
}

document.addEventListener('click', ev => { const el = ev.target.closest('[data-act]'); if (el && acts[el.dataset.act]) acts[el.dataset.act](el, ev); });
document.addEventListener('input', ev => { const el = ev.target.closest('[data-in]'); if (el && inputs[el.dataset.in]) inputs[el.dataset.in](el, ev); });
document.addEventListener('keydown', ev => { if (ev.key !== 'Enter') return; const el = ev.target.closest('[data-enter]'); if (el && acts[el.dataset.enter]) { ev.preventDefault(); acts[el.dataset.enter](el, ev); } });

(async () => {
  if (sb) { try { const { data } = await sb.auth.getSession(); if (data.session) { V.email = data.session.user.email || ''; return enter(); } } catch (e) {} }
  draw();
})();
