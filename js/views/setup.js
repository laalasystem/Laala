// First-time setup of a device: sign in (or create the login the product owner invited), name the device,
// and (the very first time) create the owner's staff profile.
import * as S from '../store.js';
import * as Y from '../sync.js';
import * as M from '../model.js';
import { STARTER } from '../seed.js';
import * as MOD from '../modules.js';
import { APP, TERMS_VERSION } from '../config.js';
import { $, esc, toast, uuid } from '../util.js';
import { A, acts, render } from '../ui.js';

let step = 'signin', busy = '', err = '', note = '', email = '', agreed = false;
const legal = `<a href="terms.html" target="_blank" rel="noopener">Terms of use</a> and <a href="privacy.html" target="_blank" rel="noopener">Privacy note</a>`;

export function needsSetup() {
  if (!S.meta.device) return true;
  return !S.all('staff').length;
}

export function vSetup() {
  if (S.meta.device && !S.all('staff').length) step = 'owner';
  const wrap = inner => `<div class="login"><img src="img/logo.jpg" alt="${esc(APP.name)}"><h1>${esc(APP.name)}</h1>${inner}</div>`;
  if (!Y.configured()) return wrap(`<div class="panel"><h2>Not connected yet</h2><p class="mut">This copy of ${esc(APP.name)} is not connected to its online database yet. Fill in the database address in <b>js/config.js</b>.</p></div>`);
  if (busy) return wrap(`<p class="sub">${esc(busy)}</p>`);
  const e = err ? `<div class="warnbox">${esc(err)}</div>` : '', n = note ? `<div class="info">${esc(note)}</div>` : '';
  if (step === 'signin' || step === 'signup') {
    const up = step === 'signup';
    return wrap(`<p class="sub">Set up this device</p><div class="panel">
    <h2 style="margin-bottom:6px">${up ? 'Create your login' : 'Sign in'}</h2>
    <p class="mut small" style="margin-top:0">${up ? 'Use the email your business was registered with. Choose a password only you know.' : 'Use your business owner login, or the staff devices login. This is done once on each phone, tablet or computer.'}</p>${e}${n}
    <label class="f">Email<input id="su-email" type="email" autocomplete="username" value="${esc(email)}" autofocus></label>
    <label class="f">Password${up ? ' (at least 8 characters)' : ''}<input id="su-pw" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" data-enter="${up ? 'su_signup' : 'su_signin'}"></label>
    ${up ? '<label class="f">Type the password again<input id="su-pw2" type="password" autocomplete="new-password" data-enter="su_signup"></label>' : ''}
    ${up ? `<label class="small" style="display:flex;gap:8px;align-items:flex-start;margin:4px 0 14px"><input id="su-terms" type="checkbox" style="width:auto;height:auto;margin:3px 0 0;flex:none;display:inline-block" ${agreed ? 'checked' : ''}> <span>I have read and accept the ${legal}.</span></label>` : ''}
    <button class="btn pri block lg" data-act="${up ? 'su_signup' : 'su_signin'}">${up ? 'Create login' : 'Sign in'}</button>
    <p class="small" style="text-align:center;margin:14px 0 0">${up ? 'Already have a login? <a href="#" data-act="su_mode" data-v="signin">Sign in</a>' : 'First time here? <a href="#" data-act="su_mode" data-v="signup">Create your login</a>'}</p></div>`);
  }
  if (step === 'terms') return wrap(`<p class="sub">One more step</p><div class="panel">
    <h2 style="margin-bottom:6px">Terms of use</h2>
    <p class="mut small" style="margin-top:0">Before you start, please read the ${legal}. They explain your licence, and that your records belong to you.</p>${e}
    <label class="small" style="display:flex;gap:8px;align-items:flex-start;margin:4px 0 14px"><input id="su-terms" type="checkbox" style="width:auto;height:auto;margin:3px 0 0;flex:none;display:inline-block"> <span>I have read and accept the ${legal}.</span></label>
    <button class="btn pri block lg" data-act="su_terms">Continue</button></div>`);
  if (step === 'device') return wrap(`<p class="sub">Almost done</p><div class="panel">
    <h2 style="margin-bottom:6px">Name this device</h2>
    <p class="mut small" style="margin-top:0">So you know which device took each sale.</p>${e}
    <label class="f">Device name<input id="su-dev" placeholder="Front till, Counter 2, Owner phone…" autofocus data-enter="su_device"></label>
    <button class="btn pri block lg" data-act="su_device">Continue</button></div>`);
  if (step === 'owner') return wrap(`<p class="sub">Create the owner profile</p><div class="panel">
    <h2 style="margin-bottom:6px">Owner</h2>
    <p class="mut small" style="margin-top:0">The owner uses this name and PIN to open the app on any device. Staff are added later in Settings.</p>${e}
    <label class="f">Owner name<input id="su-name" autofocus></label>
    <label class="f">PIN (4 to 6 numbers)<input id="su-pin" type="password" inputmode="numeric" maxlength="6"></label>
    <label class="f">Type the PIN again<input id="su-pin2" type="password" inputmode="numeric" maxlength="6" data-enter="su_owner"></label>
    <button class="btn pri block lg" data-act="su_owner">Create owner profile</button></div>`);
  return wrap('');
}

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
  if (!role) { await Y.signOut(); throw new Error('This email is not linked to a business yet. Ask ' + APP.name + ' to add your business with this email.'); }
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

acts.su_device = async () => {
  const name = $('#su-dev').value.trim();
  if (!name) { err = 'Give this device a name.'; return render(); }
  const used = new Set(S.all('devices').map(d => d.code));
  let code = 'A'; for (const c of 'ABCDEFGHJKLMNPQRSTUVWXYZ') if (!used.has(c)) { code = c; break; }
  const d = S.save('devices', { id: uuid(), name, code, last_seen: new Date().toISOString() });
  await S.setMeta('device', { id: d.id, name, code });
  err = ''; step = S.all('staff').length ? 'done' : 'owner';
  if (step === 'done') { toast('Device ready'); A.user = null; }
  render();
};

acts.su_owner = async () => {
  const n = $('#su-name').value.trim(), p = $('#su-pin').value.trim(), p2 = $('#su-pin2').value.trim();
  if (!n) { err = 'Enter the owner name.'; return render(); }
  if (!/^\d{4,6}$/.test(p)) { err = 'The PIN must be 4 to 6 numbers.'; return render(); }
  if (p !== p2) { err = 'The two PINs are not the same.'; return render(); }
  const st = S.save('staff', { name: n, role: 'owner', active: true, staff_no: 'ST-0001', ...(await M.makePin(p)) });
  err = ''; step = 'done'; A.user = st; A.view = 'today'; S.ctx.actor = st.name; M.clockIn(st); M.log('Logged in');
  toast('Welcome, ' + n); render();
};
