// The product owner's console (admin.html): add client businesses, choose their type and parts,
// and keep their plan and licence date. It never shows a client's sales or records.
import { APP, SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { TYPES, MODULES, has } from './modules.js';
import { esc, toast } from './util.js';

const $ = s => document.querySelector(s);
const sb = window.__MOCK_SB__ || (SUPABASE_URL && SUPABASE_KEY && window.supabase
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, storageKey: 'bd-admin' } }) : null);

const V = { step: 'signin', err: '', note: '', busy: '', email: '', clients: [], edit: null, q: '' };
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
  if (d < 0) return `<span class="tag red">Expired ${-d} day${d === -1 ? '' : 's'} ago</span>`;
  if (d <= 7) return `<span class="tag gold">Ends in ${d} day${d === 1 ? '' : 's'}</span>`;
  return '<span class="tag green">Paid</span>';
}

function consoleHtml() {
  const L = V.clients.filter(c => !V.q || (c.name + ' ' + (c.owner_email || '') + ' ' + (c.contact_phone || '')).toLowerCase().includes(V.q.toLowerCase()));
  const act = V.clients.filter(c => c.status !== 'suspended');
  const soon = act.filter(c => { const d = daysLeft(c.licence_until); return d != null && d >= 0 && d <= 7; }).length;
  const late = act.filter(c => { const d = daysLeft(c.licence_until); return d != null && d < 0; }).length;
  return `<div class="adm"><div class="adm-top"><img src="img/logo.jpg" alt=""><div><h1>${esc(APP.name)} clients</h1><span class="mut small">Signed in as ${esc(V.email)}</span></div><div class="sp"></div>
    <button class="btn" data-act="reload">Refresh</button><button class="btn" data-act="out">Sign out</button></div>
    <div class="stats"><div class="card"><small class="mut">Clients</small><div class="big num">${V.clients.length}</div></div>
      <div class="card"><small class="mut">Active</small><div class="big num">${act.length}</div></div>
      <div class="card"><small class="mut">Licence ends this week</small><div class="big num">${soon}</div></div>
      <div class="card"><small class="mut">Licence expired</small><div class="big num">${late}</div></div></div>
    <div class="row" style="margin-bottom:12px"><input id="a-q" placeholder="Search by name, email or phone" value="${esc(V.q)}" data-in="q"><button class="btn pri" style="flex:none" data-act="new">+ Add a client</button></div>
    <div class="card" style="padding:6px 10px;overflow-x:auto"><table><thead><tr><th>Business</th><th>Type</th><th>Plan</th><th>Paid until</th><th>Owner</th><th>Last used</th></tr></thead><tbody>
    ${L.length ? L.map(c => `<tr class="click" data-act="open" data-id="${c.id}"><td><b>${esc(c.name)}</b>${c.contact_phone ? '<br><span class="mut small">' + esc(c.contact_phone) + '</span>' : ''}</td>
      <td>${esc((TYPES[c.type] || {}).label || c.type)}</td><td>${esc(c.plan || '—')}${c.billing ? '<br><span class="mut small">' + (c.billing === 'annual' ? 'Annual' : 'Monthly') + '</span>' : ''}</td>
      <td>${esc(c.licence_until || '—')}<br>${statusTag(c)}</td>
      <td>${esc(c.owner_email || '')}<br>${c.owner_joined ? `<span class="tag green">Joined · ${c.logins} login${c.logins === 1 ? '' : 's'}</span>` : '<span class="tag gold">Not signed up yet</span>'}</td>
      <td class="small">${c.last_used ? esc(new Date(c.last_used).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })) : '<span class="mut">never</span>'}</td></tr>`).join('')
      : `<tr><td colspan="6" class="mut" style="padding:20px">${V.clients.length ? 'No client matches.' : 'No clients yet. Tap “Add a client”.'}</td></tr>`}
    </tbody></table></div>
    <p class="mut small" style="margin-top:14px">You see each client's plan and licence only. Their sales, stock and money stay private to them.</p>
    ${V.edit ? formHtml() : ''}</div>`;
}

function formHtml() {
  const c = V.edit, isNew = !c.id, b = { type: c.type, modules: c.modules || {} };
  return `<div class="ov" data-act="ovclose"><div class="box wide" role="dialog" aria-modal="true">
    <div class="mh"><h2>${isNew ? 'Add a client' : esc(c.name)}</h2><button class="btn sm ghost" data-act="close">Close</button></div>
    <div class="grid2"><label class="f">Business name<input id="c-name" value="${esc(c.name || '')}" ${isNew ? 'autofocus' : ''}></label>
      <label class="f">Business type<select id="c-type" data-in="type">${Object.entries(TYPES).map(([k, t]) => `<option value="${k}" ${c.type === k ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select></label>
      <label class="f">Owner's email (they sign up with it)<input id="c-email" type="email" value="${esc(c.owner_email || '')}"></label>
      <label class="f">Phone<input id="c-phone" type="tel" value="${esc(c.contact_phone || '')}"></label>
      <label class="f">Plan<input id="c-plan" list="plans" value="${esc(c.plan || '')}" placeholder="Starter, Business, Pro…"><datalist id="plans"><option>Starter</option><option>Business</option><option>Pro</option></datalist></label>
      <label class="f">Pays<select id="c-billing"><option value="monthly" ${c.billing !== 'annual' ? 'selected' : ''}>Monthly</option><option value="annual" ${c.billing === 'annual' ? 'selected' : ''}>Annually</option></select></label>
      <label class="f">Paid until<input id="c-until" type="date" value="${esc(c.licence_until || '')}"></label>
      ${isNew ? '' : `<label class="f">Status<select id="c-status"><option value="active" ${c.status !== 'suspended' ? 'selected' : ''}>Active</option><option value="suspended" ${c.status === 'suspended' ? 'selected' : ''}>Suspended</option></select></label>`}</div>
    <div class="row" style="margin:-4px 0 14px;flex-wrap:wrap"><span class="mut small" style="flex:none">Payment received:</span>
      <button class="btn sm" style="flex:none" data-act="add" data-m="1">+ 1 month</button><button class="btn sm" style="flex:none" data-act="add" data-m="3">+ 3 months</button><button class="btn sm" style="flex:none" data-act="add" data-m="12">+ 12 months</button></div>
    <h3>Parts switched on</h3><p class="mut small" style="margin:2px 0 0">Ticked by the business type. Change any box for this client only. Selling, products, stock, customers, staff, money and reports are always on.</p>
    <div class="mods" id="c-mods">${modsHtml(b)}</div>
    <label class="f">Notes (only you see these)<textarea id="c-notes" rows="2">${esc(c.notes || '')}</textarea></label>
    ${isNew ? '' : `<div class="info">To start, the owner opens <b>${esc(appUrl())}</b>, taps <b>“Create your login”</b> and uses <b>${esc(c.owner_email || '')}</b>.</div>`}
    <button class="btn pri block lg" data-act="save">${isNew ? 'Add client' : 'Save changes'}</button></div></div>`;
}
const modsHtml = b => Object.entries(MODULES).map(([k, m]) => `<label><input type="checkbox" data-mod="${k}" ${has(k, b) ? 'checked' : ''}><span>${esc(m.label)}<small>${esc(m.note)}</small></span></label>`).join('');
const appUrl = () => location.href.replace(/admin\.html.*$/, '');

// Only the boxes that differ from the type's normal set are stored.
function readForm() {
  const type = $('#c-type').value, mods = {};
  for (const el of document.querySelectorAll('[data-mod]')) { const k = el.dataset.mod; if (el.checked !== TYPES[type].modules.includes(k)) mods[k] = el.checked; }
  const p = { name: $('#c-name').value.trim(), type, owner_email: $('#c-email').value.trim(), contact_phone: $('#c-phone').value.trim(), plan: $('#c-plan').value.trim(),
    billing: $('#c-billing').value, licence_until: $('#c-until').value, notes: $('#c-notes').value.trim(), modules: mods };
  if ($('#c-status')) p.status = $('#c-status').value;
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
  new: () => { V.edit = { type: 'shop', billing: 'monthly', licence_until: addMonths(today(), 1), modules: {} }; draw(); },
  open: el => { const c = V.clients.find(x => x.id === el.dataset.id); if (c) { V.edit = { ...c }; draw(); } },
  close: () => { V.edit = null; draw(); },
  ovclose: (el, ev) => { if (ev.target === el) { V.edit = null; draw(); } },
  add: el => { const i = $('#c-until'); i.value = addMonths(i.value, Number(el.dataset.m)); toast('Paid until ' + i.value + '. Tap Save to keep it.'); },
  async save() {
    const p = readForm();
    if (!p.name) return toast('Enter the business name');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.owner_email)) return toast("Enter the owner's email");
    try {
      if (V.edit.id) await rpc('admin_update_client', { p_id: V.edit.id, p });
      else await rpc('admin_create_client', { p });
      toast(V.edit.id ? 'Saved' : 'Client added. Tell the owner to create their login with ' + p.owner_email);
      V.edit = null; await load();
    } catch (e) { toast(e.message); }
  },
};
const inputs = {
  q: el => { V.q = el.value; const keep = el.selectionStart; draw(); const n = $('#a-q'); n.focus(); n.setSelectionRange(keep, keep); },
  type: el => { $('#c-mods').innerHTML = modsHtml({ type: el.value, modules: {} }); },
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
  try { V.clients = await rpc('admin_list_clients') || []; } catch (e) { toast(e.message); }
  draw();
}

document.addEventListener('click', ev => { const el = ev.target.closest('[data-act]'); if (el && acts[el.dataset.act]) acts[el.dataset.act](el, ev); });
document.addEventListener('input', ev => { const el = ev.target.closest('[data-in]'); if (el && inputs[el.dataset.in]) inputs[el.dataset.in](el, ev); });
document.addEventListener('keydown', ev => { if (ev.key !== 'Enter') return; const el = ev.target.closest('[data-enter]'); if (el && acts[el.dataset.enter]) { ev.preventDefault(); acts[el.dataset.enter](el, ev); } });

(async () => {
  if (sb) { try { const { data } = await sb.auth.getSession(); if (data.session) { V.email = data.session.user.email || ''; return enter(); } } catch (e) {} }
  draw();
})();
