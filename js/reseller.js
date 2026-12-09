// The reseller page (reseller.html): agents who find clients sign in here, add new clients (who start on the
// free trial), see their clients' plan and licence (never their sales or records), and what they earned.
// The product owner adds resellers and their % in the console (Resellers).
import { APP, SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { TYPES } from './modules.js';
import { DEMO_TYPES } from './demo.js';
import { esc, toast } from './util.js';

const $ = s => document.querySelector(s);
const sb = window.__MOCK_SB__ || (SUPABASE_URL && SUPABASE_KEY && window.supabase
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, storageKey: 'bd-reseller' } }) : null);
const V = { step: 'signin', err: '', note: '', busy: '', email: '', home: null, adding: false, last: null };
const usd = n => '$' + Number(n || 0).toFixed(2);
const wa = p => { let d = String(p || '').replace(/\D/g, ''); if (d.startsWith('0')) d = '231' + d.slice(1); return d; };
const appUrl = () => location.href.replace(/reseller\.html.*$/, '');
const fmtD = d => d ? new Date(String(d).slice(0, 10) + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
async function rpc(fn, args) { const { data, error } = await sb.rpc(fn, args || {}); if (error) throw new Error(error.message); return data; }

const wrap = inner => `<div class="login"><img src="img/logo.jpg" alt=""><h1>${esc(APP.name)} resellers</h1>${inner}</div>`;
function draw() {
  const app = $('#app');
  if (!sb) { app.innerHTML = wrap('<div class="panel"><h2>Not connected yet</h2></div>'); return; }
  if (V.busy) { app.innerHTML = wrap(`<p class="sub">${esc(V.busy)}</p>`); return; }
  if (V.step === 'signin' || V.step === 'signup') {
    const up = V.step === 'signup';
    app.innerHTML = wrap(`<p class="sub">For ${esc(APP.name)} resellers. Find businesses, earn a part of what they pay.</p><div class="panel">
      <h2 style="margin-bottom:6px">${up ? 'Create your login' : 'Sign in'}</h2>
      ${V.err ? `<div class="warnbox">${esc(V.err)}</div>` : ''}${V.note ? `<div class="info">${esc(V.note)}</div>` : ''}
      <label class="f">Email (the one ${esc(APP.name)} has for you)<input id="r-email" type="email" autocomplete="username" value="${esc(V.email)}" autofocus></label>
      <label class="f">Password${up ? ' (at least 8 characters)' : ''}<input id="r-pw" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" data-enter="${up ? 'signup' : 'signin'}"></label>
      <button class="btn pri block lg" data-act="${up ? 'signup' : 'signin'}">${up ? 'Create login' : 'Sign in'}</button>
      <p class="small" style="text-align:center;margin:14px 0 0">${up ? '<a href="#" data-act="mode" data-v="signin">I already have a login</a>' : '<a href="#" data-act="mode" data-v="signup">First time? Create your login</a>'}</p></div>`);
    return;
  }
  if (V.step === 'denied') { app.innerHTML = wrap(`<div class="panel"><h2>Not a reseller yet</h2><p class="mut">This email is not on the reseller list. Ask ${esc(APP.name)} to add you as a reseller with this email.</p><button class="btn block" data-act="out">Sign out</button></div>`); return; }
  app.innerHTML = homeHtml();
}

const stateTag = c => c.status === 'suspended' ? '<span class="tag red">Suspended</span>' : c.state === 'trial' ? `<span class="tag blue">Free trial to ${fmtD(c.licence_until)}</span>`
  : c.state === 'paid' ? `<span class="tag green">Paid to ${fmtD(c.licence_until)}</span>` : c.state === 'grace' ? '<span class="tag gold">Ended: renew now</span>' : '<span class="tag red">Read-only: not renewed</span>';
function homeHtml() {
  const h = V.home, me = h.me, owed = h.earnings.filter(e => e.status === 'owed').reduce((a, e) => a + Number(e.amount_usd), 0), paid = h.earnings.filter(e => e.status === 'paid').reduce((a, e) => a + Number(e.amount_usd), 0);
  const paying = h.clients.filter(c => c.plan && c.plan !== 'Trial' && (c.state === 'paid' || c.state === 'grace')).length;
  const prices = Object.entries(h.prices || {}).sort((a, b) => Number(a[1]) - Number(b[1])).map(([k, v]) => `${k} ${usd(v)}/month`).join(' · ');
  return `<div class="adm"><div class="adm-top"><img src="img/logo.jpg" alt=""><div><h1>Hello, ${esc(me.name)}</h1><span class="mut small">Your code <b>${esc(me.code)}</b> · you earn <b>${me.pct}%</b> of what your clients pay${me.months ? ' in their first ' + me.months + ' months' : ''}</span></div><div class="sp"></div>
      <button class="btn pri" data-act="add">+ Sign up a client</button><button class="btn" data-act="out">Sign out</button></div>
    <div class="stats" id="r-stats"><div class="card"><small class="mut">Your clients</small><div class="big num">${h.clients.length}</div></div>
      <div class="card"><small class="mut">Paying now</small><div class="big num">${paying}</div></div>
      <div class="card"><small class="mut">Money to come to you</small><div class="big num" id="r-owed">${usd(owed)}</div>${me.pay_to ? `<span class="mut small">sent to ${esc(me.pay_to)}</span>` : ''}</div>
      <div class="card"><small class="mut">Paid to you so far</small><div class="big num">${usd(paid)}</div></div></div>
    ${V.last ? `<div class="info" id="r-done"><b>${esc(V.last.name)} is signed up</b> with a ${h.trial_days}-day free trial. Now: send the owner the message below, then help them set up their phone or till.
      <div class="row" style="margin-top:8px"><a class="btn go" style="text-decoration:none" target="_blank" rel="noopener" href="https://wa.me/${wa(V.last.phone)}?text=${encodeURIComponent(welcome(V.last))}" data-act="nop">WhatsApp the owner</a></div></div>` : ''}
    <div class="card" style="margin-bottom:14px"><h2 style="margin-top:0">Show the app</h2><p class="mut small" style="margin-top:0">Open a demo with sample data on your phone and let the owner try it. Nothing is saved.</p>
      <div class="chips" style="flex-wrap:wrap">${DEMO_TYPES.map(k => `<a class="chip" style="text-decoration:none;color:inherit" href="${esc(appUrl())}?demo=${k}" target="_blank" rel="noopener">${esc(TYPES[k].label)}</a>`).join('')}</div>
      ${prices ? `<p class="small" style="margin:10px 0 0">Prices: ${esc(prices)}. Yearly = 10 months. First ${h.trial_days} days free.</p>` : ''}</div>
    <h2>Your clients</h2><div class="card" style="padding:6px 10px;overflow-x:auto"><table id="r-clients"><thead><tr><th>Business</th><th>Plan</th><th>Licence</th><th>Owner</th><th>You earned</th></tr></thead><tbody>
      ${h.clients.map(c => `<tr><td><b>${esc(c.name)}</b><br><span class="mut small">${esc((TYPES[c.type] || {}).label || c.type)} · since ${fmtD(c.created_at)}</span></td><td>${esc(c.plan || '—')}${c.plan && c.plan !== 'Trial' ? '<br><span class="mut small">' + (c.billing === 'annual' ? 'yearly' : 'monthly') + '</span>' : ''}</td>
        <td>${stateTag(c)}${c.phone && (c.state === 'grace' || c.state === 'readonly' || c.state === 'trial') ? `<br><a class="small" target="_blank" rel="noopener" href="https://wa.me/${wa(c.phone)}?text=${encodeURIComponent(nudge(c))}" data-act="nop">WhatsApp a reminder</a>` : ''}</td>
        <td>${esc(c.owner_email || '')}<br>${c.owner_joined ? '<span class="tag green">Using the app</span>' : '<span class="tag gold">Not signed up yet</span>'}</td><td>${usd(c.earned)}</td></tr>`).join('') || '<tr><td colspan="5" class="mut" style="padding:16px">No clients yet. Tap “Sign up a client”.</td></tr>'}</tbody></table></div>
    <h2 style="margin-top:16px">Your money</h2><div class="card" style="padding:6px 10px;overflow-x:auto"><table id="r-money"><thead><tr><th>When</th><th>Client</th><th>They paid</th><th>Your part</th><th></th></tr></thead><tbody>
      ${h.earnings.map(e => `<tr><td>${fmtD(e.created_at)}</td><td>${esc(e.business)}</td><td>${usd(e.paid_usd)}</td><td><b>${usd(e.amount_usd)}</b> <span class="mut small">(${e.pct}%)</span></td><td>${e.status === 'paid' ? `<span class="tag green">Paid ${fmtD(e.paid_at)}</span><br><span class="mut small">ID ${esc(e.paid_ref || '')}</span>` : '<span class="tag gold">Coming</span>'}</td></tr>`).join('') || '<tr><td colspan="5" class="mut" style="padding:16px">When your clients pay, your part shows here.</td></tr>'}</tbody></table></div>
    <p class="mut small" style="margin-top:14px">You see your clients' plan and licence only. Their sales, stock and money stay private to them.${h.support_phone ? ` Questions? WhatsApp ${esc(h.support_phone)}.` : ''}</p>
    ${V.adding ? addHtml() : ''}</div>`;
}
const welcome = c => `Welcome to ${APP.name}! 🎉 ${c.name} is ready, free for the first ${V.home.trial_days} days.\n\n1. Open ${appUrl()} on your phone or computer\n2. Tap "Create your login" and use this email: ${c.owner_email}\n3. Name the device, then choose your owner PIN.\n\nI will help you add your products. ${V.home.me.name}`;
const nudge = c => c.state === 'trial' ? `Hello! How is ${APP.name} working for ${c.name}? Your free trial ends on ${fmtD(c.licence_until)}. To keep going, open Licence in the app and pay with Orange Money or MTN MoMo. I can help. ${V.home.me.name}`
  : `Hello! The ${APP.name} licence for ${c.name} has ended. Open Licence in the app and renew with Orange Money or MTN MoMo to keep selling. I can help. ${V.home.me.name}`;
function addHtml() {
  return `<div class="ov"><div class="box" role="dialog" aria-modal="true"><div class="mh"><h2>Sign up a client</h2><button class="btn sm ghost" data-act="close">Close</button></div>
    <p class="mut small" style="margin-top:0">They start with a free trial of ${V.home.trial_days} days. When they pay, you earn your part.</p>
    <label class="f">Business name<input id="n-name" autofocus></label>
    <label class="f">Type of business<select id="n-type">${Object.entries(TYPES).map(([k, t]) => `<option value="${k}">${esc(t.label)}</option>`).join('')}</select></label>
    <label class="f">Owner's email (they sign up with it)<input id="n-email" type="email"></label>
    <label class="f">Owner's phone / WhatsApp<input id="n-phone" type="tel" placeholder="0777 123 456"></label>
    <button class="btn pri block lg" data-act="addgo">Sign them up</button></div></div>`;
}

const acts = {
  nop: () => {},
  mode: (el, ev) => { ev.preventDefault(); V.email = $('#r-email').value.trim(); V.step = el.dataset.v; V.err = ''; V.note = ''; draw(); },
  async signin() {
    V.email = $('#r-email').value.trim(); const pw = $('#r-pw').value;
    if (!V.email || !pw) { V.err = 'Enter the email and password.'; return draw(); }
    V.err = ''; V.busy = 'Signing in…'; draw();
    const { error } = await sb.auth.signInWithPassword({ email: V.email, password: pw });
    V.busy = '';
    if (error) { V.err = error.message === 'Invalid login credentials' ? 'Wrong email or password' : error.message; return draw(); }
    await enter();
  },
  async signup() {
    V.email = $('#r-email').value.trim(); const pw = $('#r-pw').value;
    if (!V.email || pw.length < 8) { V.err = 'Enter your email and a password of at least 8 characters.'; return draw(); }
    V.err = ''; V.busy = 'Creating your login…'; draw();
    const { data, error } = await sb.auth.signUp({ email: V.email, password: pw });
    V.busy = '';
    if (error) { V.err = error.message; return draw(); }
    if (!data.session) { V.step = 'signin'; V.note = 'We sent an email to ' + V.email + '. Confirm it, then sign in.'; return draw(); }
    await enter();
  },
  async out() { try { await sb.auth.signOut(); } catch (e) {} V.step = 'signin'; V.home = null; draw(); },
  add: () => { V.adding = true; V.last = null; draw(); },
  close: () => { V.adding = false; draw(); },
  async addgo() {
    const p = { name: $('#n-name').value.trim(), type: $('#n-type').value, owner_email: $('#n-email').value.trim(), contact_phone: $('#n-phone').value.trim() };
    try { await rpc('reseller_add_client', { p }); V.adding = false; V.last = { name: p.name, owner_email: p.owner_email, phone: p.contact_phone }; await load(); toast(p.name + ' is signed up'); }
    catch (e) { toast(e.message); }
  },
};
async function enter() {
  V.busy = 'Opening…'; draw();
  try { const ok = await rpc('reseller_claim'); V.busy = ''; if (!ok) { V.step = 'denied'; return draw(); } V.step = 'home'; await load(); }
  catch (e) { V.busy = ''; V.step = 'signin'; V.err = e.message; draw(); }
}
async function load() { try { V.home = await rpc('reseller_home'); } catch (e) { toast(e.message); } draw(); }

document.addEventListener('click', ev => { const el = ev.target.closest('[data-act]'); if (el && acts[el.dataset.act]) acts[el.dataset.act](el, ev); });
document.addEventListener('keydown', ev => { if (ev.key !== 'Enter') return; const el = ev.target.closest('[data-enter]'); if (el && acts[el.dataset.enter]) { ev.preventDefault(); acts[el.dataset.enter](el, ev); } });
(async () => {
  if (sb) { try { const { data } = await sb.auth.getSession(); if (data.session) { V.email = data.session.user.email || ''; return enter(); } } catch (e) {} }
  draw();
})();
