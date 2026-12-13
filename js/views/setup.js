// First-time setup of a device: sign in (or create the login the product owner invited), name the device,
// and (the very first time) create the owner's staff profile.
import * as S from '../store.js';
import * as Y from '../sync.js';
import * as M from '../model.js';
import { STARTER } from '../seed.js';
import * as MOD from '../modules.js';
import { APP, TERMS_VERSION } from '../config.js';
import { $, esc, toast, uuid } from '../util.js';
import { A, acts, inputs, render } from '../ui.js';
import { COUNTRIES, countrySettings, applyCountry } from '../country.js';
import { LANGS, setDeviceLang, current } from '../lang.js';
import { DEMO_TYPES, startDemo } from '../demo.js';

let step = 'signin', busy = '', err = '', note = '', email = '', agreed = false, newBiz = { name: '', type: 'shop', phone: '' };
// Just left the demo: open on "Create your login", ready to start their own business.
try { if (localStorage.getItem('bd-from-demo')) { localStorage.removeItem('bd-from-demo'); step = 'signup'; note = 'Welcome! Create your login to start your own business. Your demo data was not kept.'; } } catch (e) {}
const legal = `<a href="terms.html" target="_blank" rel="noopener">Terms of use</a> and <a href="privacy.html" target="_blank" rel="noopener">Privacy note</a>`;

export function needsSetup() {
  if (!S.meta.device) return true;
  return !S.all('staff').length;
}

export function vSetup() {
  if (S.meta.device && !S.all('staff').length) step = 'owner';
  // Laptop: the product on the left, the form on the right. Phone: logo on top, form below.
  const STEPS = ['Sign in', 'Device', ...((S.meta.account || {}).role && S.meta.account.role !== 'owner' ? [] : ['Owner PIN'])], at = { signin: 0, signup: 0, newbiz: 0, terms: 0, device: 1, owner: 2 }[step] || 0;
  const wrap = inner => `<div class="login su"><aside class="su-side">
      <div class="su-brand"><img src="img/logo.jpg" alt=""><span>${esc(APP.name)}</span></div>
      <h1 class="su-big">${esc(APP.slogan)}</h1>
      <ul class="su-why">
        <li><span aria-hidden="true">📶</span><div><b>Keeps working with no internet</b><br>Sales are saved on the device and send by themselves later.</div></li>
        <li><span aria-hidden="true">💵</span><div><b>US$ and L$, cash and mobile money</b><br>Orange Money and MTN MoMo, on the same bill.</div></li>
        <li><span aria-hidden="true">🔒</span><div><b>Your records are private</b><br>Only your business sees them. Staff open the app with their own PIN.</div></li>
      </ul></aside>
    <main class="su-main"><div class="su-top"><img src="img/logo.jpg" alt=""><span><b>${esc(APP.name)}</b><small>${esc(APP.slogan || '')}</small></span></div>
      <div class="su-card">${Y.configured() && !busy ? `<ol class="su-steps" aria-label="Setting up this device">${STEPS.map((t, i) => `<li class="${i < at ? 'done' : i === at ? 'on' : ''}"${i === at ? ' aria-current="step"' : ''}><i aria-hidden="true">${i < at ? '✓' : i + 1}</i><span>${t}</span></li>`).join('')}</ol>` : ''}${inner}</div>
      <p class="su-help">Need help? ${APP.support ? `WhatsApp <a href="https://wa.me/${esc(APP.support.replace(/\D/g, ''))}">${esc(APP.support)}</a>` : `Contact ${esc(APP.name)}.`} · <a href="privacy.html" target="_blank" rel="noopener">Privacy</a></p></main></div>`;
  const eye = id => `<button type="button" class="su-eye" data-act="su_eye" data-id="${id}" aria-label="Show password" aria-pressed="false">Show</button>`;
  const offNote = !navigator.onLine && (step === 'signin' || step === 'signup') ? `<div class="su-off" role="status"><b>No internet right now.</b> Setting up a device needs internet once. After that, the app works without it.</div>` : '';
  if (!Y.configured()) return wrap(`<h2>Not connected yet</h2><p class="mut">This copy of ${esc(APP.name)} is not connected to its online database yet. Fill in the database address in <b>js/config.js</b>.</p>`);
  if (busy) return wrap(`<div class="su-busy" role="status"><span class="su-spin" aria-hidden="true"></span><p>${esc(busy)}</p></div>`);
  const e = err ? `<div class="warnbox" role="alert">${esc(err)}</div>` : '', n = note ? `<div class="info">${esc(note)}</div>` : '';
  if (step === 'signin' || step === 'signup') {
    const up = step === 'signup';
    return wrap(`<h2>${up ? 'Create your login' : 'Sign in'}</h2>
    <p class="mut su-lead">${up ? 'New here? Create your login, then name your business and start your free trial. Already added by us? Use that email.' : 'Use your business login. You only do this once on each phone, tablet or computer.'}</p>${offNote}${e}${n}
    <label class="f">Email<input id="su-email" type="email" inputmode="email" autocomplete="username" autocapitalize="off" spellcheck="false" value="${esc(email)}" autofocus></label>
    <label class="f">Password${up ? ' (at least 8 characters)' : ''}<span class="su-pw"><input id="su-pw" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" data-enter="${up ? 'su_signup' : 'su_signin'}">${eye('su-pw')}</span></label>
    ${up ? '<label class="f">Type the password again<input id="su-pw2" type="password" autocomplete="new-password" data-enter="su_signup"></label>' : ''}
    ${up ? `<label class="small su-agree"><input id="su-terms" type="checkbox" ${agreed ? 'checked' : ''}> <span>I have read and accept the ${legal}.</span></label>` : ''}
    <button class="btn pri block lg" data-act="${up ? 'su_signup' : 'su_signin'}">${up ? 'Create login' : 'Sign in'}</button>
    <p class="su-switch">${up ? 'Already have a login? <a href="#" data-act="su_mode" data-v="signin">Sign in</a>' : 'First time here? <a href="#" data-act="su_mode" data-v="signup">Create your login</a>'}</p>
    ${up ? '' : `<details class="su-demo" id="su-demo"><summary><span aria-hidden="true">👀</span> Just looking? Try a demo</summary><p class="mut small">Pick a type of business. Nothing is saved online, and you can leave the demo any time.</p>
      <div class="chips su-types">${DEMO_TYPES.map(k => `<button class="chip" data-act="su_demo" data-v="${k}">${esc(MOD.TYPES[k].label)}</button>`).join('')}</div></details>`}`);
  }
  if (step === 'newbiz') return wrap(`<h2>Start your business</h2>
    <p class="mut su-lead">Welcome! Tell us about your business. You get a <b>free trial</b>, with everything switched on. No payment needed now.</p>${e}
    <label class="f">Business name<input id="su-bname" value="${esc(newBiz.name)}" placeholder="Kollie General Store" autofocus maxlength="80"></label>
    <label class="f">Type of business<select id="su-btype">${Object.entries(MOD.TYPES).map(([k, v]) => `<option value="${k}" ${newBiz.type === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select></label>
    <label class="f">Phone or WhatsApp<input id="su-bphone" type="tel" inputmode="tel" value="${esc(newBiz.phone)}" placeholder="0777 123 456" data-enter="su_newbiz" maxlength="30"></label>
    <button class="btn pri block lg" data-act="su_newbiz">Start my free trial</button>
    <p class="small su-switch">Signed in as ${esc(email)}. <a href="#" data-act="su_notme">Not you?</a></p>`);
  if (step === 'terms') return wrap(`<h2>Terms of use</h2>
    <p class="mut small" style="margin-top:0">Before you start, please read the ${legal}. They explain your licence, and that your records belong to you.</p>${e}
    <label class="small su-agree"><input id="su-terms" type="checkbox"> <span>I have read and accept the ${legal}.</span></label>
    <button class="btn pri block lg" data-act="su_terms">Continue</button>`);
  if (step === 'device') return wrap(`<h2>Name this device</h2>
    <p class="mut small" style="margin-top:0">So you know which device took each sale.</p>${e}
    <label class="f">Device name<input id="su-dev" placeholder="Front till, Counter 2, Owner phone…" autofocus data-enter="su_device" value="${esc(devName)}"></label>
    <div class="chips su-names">${['Front till', 'Counter 2', 'Owner phone', 'Bar till', 'Office laptop'].map(x => `<button class="chip" data-act="su_devname" data-v="${x}">${x}</button>`).join('')}</div>
    ${full ? fullBox() : ''}
    <button class="btn pri block lg" data-act="su_device">Continue</button>`);
  if (step === 'owner') return wrap(`<h2>Your owner PIN</h2>
    <p class="mut small" style="margin-top:0">The owner uses this name and PIN to open the app on any device. Staff are added later in Settings.</p>${e}
    <div class="grid2"><label class="f">Country<select id="su-country" data-in="su_country">${Object.entries(COUNTRIES).map(([k, v]) => `<option value="${k}" ${suCountry() === k ? 'selected' : ''}>${v.flag} ${esc(v.name)}</option>`).join('')}</select></label>
    <label class="f">Language<select id="su-lang" data-in="su_lang">${Object.entries(LANGS).map(([k, v]) => `<option value="${k}" ${current() === k ? 'selected' : ''} data-notr>${esc(v)}</option>`).join('')}</select></label></div>
    <p class="mut small" style="margin:-4px 0 12px">The country sets your local money (${esc(COUNTRIES[suCountry()].cur)}), phone numbers and mobile money. You can change it later in Settings.</p>
    <label class="f">Owner name<input id="su-name" autofocus value="${esc(suName)}"></label>
    <label class="f">PIN (4 to 6 numbers)<input id="su-pin" type="password" inputmode="numeric" autocomplete="off" maxlength="6"></label>
    <label class="f">Type the PIN again<input id="su-pin2" type="password" inputmode="numeric" autocomplete="off" maxlength="6" data-enter="su_owner"></label>
    <button class="btn pri block lg" data-act="su_owner">Create owner profile</button>`);
  return wrap('');
}

acts.su_eye = el => { const i = document.getElementById(el.dataset.id); if (!i) return; const show = i.type === 'password'; i.type = show ? 'text' : 'password'; el.textContent = show ? 'Hide' : 'Show'; el.setAttribute('aria-pressed', show); el.setAttribute('aria-label', show ? 'Hide password' : 'Show password'); i.focus(); };
acts.su_demo = el => startDemo(el.dataset.v);
acts.su_devname = el => { const i = $('#su-dev'); if (i) { i.value = el.dataset.v; i.focus(); } };
acts.su_mode = (el, ev) => { ev && ev.preventDefault(); step = el.dataset.v; err = ''; note = ''; email = ($('#su-email') || {}).value || email; render(); };

acts.su_signup = async () => {
  email = $('#su-email').value.trim(); const pw = $('#su-pw').value, pw2 = $('#su-pw2').value;
  if (!email || !pw) { err = 'Enter the email and a password.'; return render(); }
  if (pw.length < 8) { err = 'The password must have at least 8 characters.'; return render(); }
  if (pw !== pw2) { err = 'The two passwords are not the same.'; return render(); }
  agreed = !!($('#su-terms') || {}).checked;
  if (!agreed) { err = 'Please read and accept the Terms of use and Privacy note.'; return render(); }
  if (!navigator.onLine) { err = 'Creating a login needs internet.'; return render(); }
  err = ''; busy = 'Creating your login…'; render();
  try {
    const r = await Y.signUp(email, pw);
    busy = '';
    if (r.needsConfirm) { step = 'signin'; note = 'We sent an email to ' + email + '. Open it and confirm, then sign in here.'; return render(); }
    await afterSignIn();
  } catch (e) { busy = ''; err = e.message || String(e); render(); }
};

acts.su_signin = async () => {
  email = $('#su-email').value.trim(); const pw = $('#su-pw').value;
  if (!email || !pw) { err = 'Enter the email and password.'; return render(); }
  if (!navigator.onLine) { err = 'This first sign-in needs internet.'; return render(); }
  err = ''; note = ''; busy = 'Signing in…'; render();
  try { await Y.signIn(email, pw); await afterSignIn(); }
  catch (e) { busy = ''; err = e.message || String(e); render(); }
};

// Link the login to its business (the product owner invited this email), then download the data.
async function afterSignIn() {
  busy = 'Opening your business…'; render();
  let role = await Y.rpc('my_role');
  if (!role) role = await Y.rpc('join_business');
  if (!role) { busy = ''; step = 'newbiz'; return render(); }   // a new person: they start their own business on the free trial
  await S.setMeta('account', { email, role });
  busy = 'Downloading the business data…'; render();
  await Y.firstPull(t => { busy = 'Downloading ' + t.replace('_', ' ') + '…'; render(); });
  if (role === 'owner' && !S.all('categories').length) seed();
  busy = '';
  if (role === 'owner' && (S.meta.business || {}).terms_version !== TERMS_VERSION) {
    if (agreed) { try { await acceptTerms(); } catch (e) { step = 'terms'; return render(); } }
    else { step = 'terms'; return render(); }
  }
  step = 'device'; render();
}

acts.su_newbiz = async () => {
  const p = { name: $('#su-bname').value.trim(), type: $('#su-btype').value, phone: $('#su-bphone').value.trim() };
  if (p.name.length < 2) { err = 'Enter your business name.'; return render(); }
  if (p.phone.replace(/\D/g, '').length < 7) { err = 'Enter a phone number we can reach you on.'; return render(); }
  if (!navigator.onLine) { err = 'This needs internet.'; return render(); }
  newBiz = p; err = ''; busy = 'Making your business…'; render();
  try { await Y.rpc('start_my_business', { p }); await afterSignIn(); }
  catch (e) { busy = ''; err = e.message || String(e); render(); }
};
acts.su_notme = async () => { try { await Y.signOut(); } catch (e) {} step = 'signin'; err = ''; note = ''; render(); };

async function acceptTerms() {
  const at = await Y.rpc('accept_terms', { p_version: TERMS_VERSION });
  await S.setMeta('business', { ...S.meta.business, terms_version: TERMS_VERSION, terms_at: at, terms_by: email });
}
acts.su_terms = async () => {
  if (!($('#su-terms') || {}).checked) { err = 'Tick the box to accept, or contact us if you have a question.'; return render(); }
  err = ''; busy = 'Saving…'; render();
  try { await acceptTerms(); busy = ''; step = 'device'; render(); }
  catch (e) { busy = ''; err = e.message || String(e); render(); }
}

// A new business starts with groups for its type and today's exchange rate.
function seed() {
  const st = STARTER[MOD.typeKey()] || STARTER.shop;
  st.cats.forEach(([name, area], i) => S.save('categories', { name, area, sort: i }));
  for (let i = 1; i <= (MOD.has('tables') ? st.tables || 6 : 0); i++) S.save('floor_tables', { name: 'Table ' + i, area: M.places()[0], seats: 4, x: i, y: 0, w: 10, h: 10, shape: 'square' });
  M.setRate(M.DEFAULTS.rate);
  Y.saveBusinessSettings({ ...M.DEFAULTS }).catch(() => {});
}

// The plan allows a number of tills/phones. When they are all set up, this device can replace an old one
// (the owner's login only), or the owner adds an extra device on the Licence page.
let full = false, devName = '';
const fullBox = () => {
  const lim = MOD.deviceLimit(), owner = (S.meta.account || {}).role === 'owner';
  return `<div class="warnbox" id="su-full">Your plan allows ${lim} till${lim === 1 ? '' : 's'} or phone${lim === 1 ? '' : 's'}, and ${lim === 1 ? 'it is' : 'they are all'} set up already.
    ${owner ? 'If this device replaces an old one, tap it below. Its sales stay in your records.' : 'Ask the owner to remove an old device, or to add an extra device on the Licence page.'}</div>
    ${owner ? `<div class="list su-rep" style="margin-bottom:12px">${S.all('devices').map(d => `<div class="li"><div class="grow"><b>${esc(d.name)}</b> <span class="tag">${esc(d.code)}</span></div><button class="btn sm" data-act="su_replace" data-id="${d.id}">Replace this one</button></div>`).join('')}</div>
    <p class="mut small">Need more devices? Sign in on a device you already use, open <b>Licence</b> and add an extra till or phone.</p>` : ''}`;
};
acts.su_replace = async el => {
  const d = S.get('devices', el.dataset.id); if (!d) return;
  devName = ($('#su-dev') || {}).value || devName;
  S.remove('devices', d); M.log('Removed a device', d.name + ' (' + d.code + ')');
  full = false; toast(d.name + ' removed'); render();
};
acts.su_device = async () => {
  const name = $('#su-dev').value.trim(); devName = name;
  if (!name) { err = 'Give this device a name.'; return render(); }
  if (MOD.deviceLimit() != null && S.all('devices').length >= MOD.deviceLimit() && navigator.onLine) await Y.licenceInfo();   // maybe an extra device was just added
  const lim = MOD.deviceLimit();
  if (lim != null && S.all('devices').length >= lim) { full = true; err = ''; return render(); }
  full = false;
  const used = new Set(S.rawAll('devices').map(d => d.code));   // never reuse a removed device's letter: receipt numbers stay unique
  let code = 'A'; for (const c of 'ABCDEFGHJKLMNPQRSTUVWXYZ') if (!used.has(c)) { code = c; break; }
  const d = S.save('devices', { id: uuid(), name, code, last_seen: new Date().toISOString() });
  await S.setMeta('device', { id: d.id, name, code });
  err = ''; step = S.all('staff').length ? 'done' : 'owner';
  if (step === 'done') { toast('Device ready'); A.user = null; }
  render();
};

// Country and language at the first setup. A guess from the phone's own settings (fr-CI → Côte d'Ivoire).
let suC = '', suName = '';
const suCountry = () => suC || (k => COUNTRIES[k] ? k : 'LR')(String(navigator.language || '').split('-')[1] || '');
inputs.su_country = el => { suC = el.value; suName = ($('#su-name') || {}).value || suName; const c = COUNTRIES[suC]; if (c && LANGS[c.lang]) setDeviceLang(c.lang); render(); };
inputs.su_lang = el => { suName = ($('#su-name') || {}).value || suName; setDeviceLang(el.value); render(); };
acts.su_owner = async () => {
  const n = $('#su-name').value.trim(), p = $('#su-pin').value.trim(), p2 = $('#su-pin2').value.trim();
  if (!n) { err = 'Enter the owner name.'; return render(); }
  if (!/^\d{4,6}$/.test(p)) { err = 'The PIN must be 4 to 6 numbers.'; return render(); }
  if (p !== p2) { err = 'The two PINs are not the same.'; return render(); }
  const k = suCountry(), lang = ($('#su-lang') || {}).value || current();
  const st = S.save('staff', { name: n, role: 'owner', active: true, staff_no: 'ST-0001', lang, ...(await M.makePin(p)) });
  // the business's country and language (only when they differ from the start: Liberia, English)
  const was = (S.meta.business || {}).settings || {};
  if (k !== (was.country || 'LR') || lang !== (was.lang || 'en')) {
    const next = { ...M.DEFAULTS, ...was, ...(k !== (was.country || 'LR') ? countrySettings(k) : {}), lang };
    if (k !== (was.country || 'LR')) M.setRate(next.rate);
    Y.saveBusinessSettings(next).then(applyCountry).catch(() => {});
  }
  err = ''; step = 'done'; A.user = st; A.view = 'today'; S.ctx.actor = st.name; M.clockIn(st); M.log('Logged in');
  toast('Welcome, ' + n); render();
};
