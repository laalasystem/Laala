// Staff choose their name and type their PIN. Logging in also clocks them in.
import { isDemo, DEMO_PINS } from '../demo.js';
import * as S from '../store.js';
import { langButton } from './language.js';
import * as M from '../model.js';
import * as Y from '../sync.js';
import { $, esc, toast, tm, icon } from '../util.js';
import { A, acts, render, openModal, closeModal, mhead } from '../ui.js';
import * as MOD from '../modules.js';

export const picked = () => pick ? S.get('staff', pick) : null;
let pick = null, pin = '', msg = '', bad = false, outMode = false, tries = 0, lockUntil = 0;
// A wrong-PIN wait survives a page reload on this device.
try { const l = JSON.parse(localStorage.getItem('bd-pinlock') || '{}'); tries = l.tries || 0; lockUntil = l.until || 0; } catch (e) {}
const keepLock = () => { try { localStorage.setItem('bd-pinlock', JSON.stringify({ tries, until: lockUntil })); } catch (e) {} };

// A person's name for screens: never show an email address as a name.
export const shownName = s => !s ? '' : /@/.test(s.name || '') ? (M.ROLES[s.role] || 'Staff') : s.name;
const initials = s => shownName(s).split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';
const HUES = [12, 28, 160, 200, 260, 330, 45, 100];
const hue = id => HUES[[...String(id)].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length];
const avatar = (s, big) => s.photo ? `<img class="av-img${big ? ' big' : ''}" src="${s.photo}" alt="">` : `<span class="av-ini${big ? ' big' : ''}" style="--h:${hue(s.id)}" aria-hidden="true">${esc(initials(s))}</span>`;
const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const clock = () => { const d = new Date(); return { t: d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), d: d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) }; };
setInterval(() => { const el = document.getElementById('lg-clock'); if (el) { const c = clock(); el.querySelector('b').textContent = c.t; el.querySelector('small').textContent = c.d; } }, 15000);

// The PIN length each person used last time on this device, so the PIN opens by itself
// on the last number (no Enter needed). Tied to the PIN's salt: a changed PIN forgets it.
const lens = () => { try { return JSON.parse(localStorage.getItem('bd-pinlen') || '{}'); } catch (e) { return {}; } };
const lenOf = s => { const l = lens()[s.id]; return l && l.salt === s.pin_salt ? l.n : 0; };
const keepLen = (s, n) => { try { const l = lens(); l[s.id] = { n, salt: s.pin_salt }; localStorage.setItem('bd-pinlen', JSON.stringify(l)); } catch (e) {} };

// The business's own colour, with text that stays readable on it.
function brandVars() {
  const m = /^#?([0-9a-f]{6})$/i.exec(M.settings().color || ''), n = m ? parseInt(m[1], 16) : 0x0b6e4f;
  const r = n >> 16, g = (n >> 8) & 255, b = n & 255, lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return `--lb:#${n.toString(16).padStart(6, '0')};--lbink:${lum > 0.6 ? '#14201B' : '#fff'};--lbsub:${lum > 0.6 ? 'rgba(20,32,27,.72)' : 'rgba(255,255,255,.78)'}`;
}
// Internet and saving, in plain words, so staff know they can keep working.
function netChip() {
  if (isDemo()) return '<span class="lg-net on" id="lg-net" role="status"><i aria-hidden="true"></i>Demo · nothing goes online</span>';
  const on = Y.status.online, n = S.pendingCount();
  const txt = on ? (n ? `Online · sending ${n} record${n > 1 ? 's' : ''}` : 'Online · all saved') : `No internet · you can still sign in and sell${n ? ` · ${n} waiting to send` : ''}`;
  return `<span class="lg-net ${on ? 'on' : 'off'}" id="lg-net" role="status"><i aria-hidden="true"></i>${txt}</span>`;
}
S.on(t => { if (t === 'sync' || t === 'meta') { const el = document.getElementById('lg-net'); if (el) el.outerHTML = netChip(); } });

const bizMark = () => M.settings().logo ? `<img class="lg-logo" src="${M.settings().logo}" alt="${esc(M.bizName())} logo">` : `<span class="lg-logo lg-mark" aria-hidden="true">${esc(M.bizName().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join(''))}</span>`;
function brandPanel() {
  const c = clock(), dev = (S.meta.device || {}).name || '';
  return `<aside class="lg-brand" aria-label="${esc(M.bizName())}">
    ${bizMark()}
    <div class="lg-id"><div class="lg-name">${esc(M.bizName())}</div>
    <div class="lg-tag">${esc(M.settings().tagline || MOD.type().label)}</div></div>
    <div class="lg-clock" id="lg-clock"><b>${c.t}</b><small>${c.d}</small></div>
    ${netChip()}
    <div class="lg-foot">${dev ? `<span class="lg-dev">${icon('settings')} This device: ${esc(dev)}</span>` : ''}</div>
  </aside>`;
}

const personBtn = s => { const on = !!M.openShift(s.id), role = M.ROLES[s.role] || s.role;
  return `<button class="lg-person${on ? ' at' : ''}" data-act="lg_pick" data-id="${s.id}" aria-label="${esc(shownName(s))}, ${esc(role)}${on ? ', at work' : ''}">${avatar(s)}
    <span class="lg-pn">${esc(shownName(s))}</span><span class="lg-role">${esc(role)}</span>${on ? '<span class="lg-on"><i aria-hidden="true"></i>at work</span>' : ''}</button>`; };

const dots = () => { const n = Math.max(pick ? lenOf(S.get('staff', pick) || {}) || 4 : 4, pin.length);
  return `<div class="pinbox${bad ? ' bad' : ''}" role="img" aria-label="${pin.length} number${pin.length === 1 ? '' : 's'} typed">${Array.from({ length: n }, (_, i) => `<i class="${i < pin.length ? 'f' : ''}"></i>`).join('')}</div>`; };
const waitLeft = () => Math.max(0, Math.ceil((lockUntil - Date.now()) / 1000));
const msgText = () => waitLeft() ? `Too many wrong PINs. Try again in ${waitLeft()} seconds.` : msg || (pick && lenOf(S.get('staff', pick) || {}) ? 'Enter your PIN. It opens by itself.' : 'Enter your PIN');

export function vLogin() {
  const all = M.loginStaff(), byName = (a, b) => shownName(a).localeCompare(shownName(b));
  const at = all.filter(s => M.openShift(s.id)).sort(byName), rest = all.filter(s => !M.openShift(s.id)).sort(byName);
  if (!pick) return `<div class="lg" style="${brandVars()}">${brandPanel()}<main class="lg-main"><div class="lg-card" style="position:relative"><span class="lg-lang">${langButton()}</span>
    <p class="lg-hi">${greet()} 👋</p><h1>Who is working?</h1><p class="lg-sub">Tap your name, then type your PIN.</p>${isDemo() ? `<div class="info" id="lg-demo">Demo: the owner's PIN is <b>${DEMO_PINS.owner}</b>, Musu (manager) <b>${DEMO_PINS.manager}</b>, James (cashier) <b>${DEMO_PINS.cashier}</b>.</div><div class="lg-demo-acts"><button class="btn pri" data-act="dm_exit">Start my own business</button><button class="btn" data-act="dm_type">Other business type</button></div>` : ''}
    <div class="lg-grid">${at.length && rest.length ? `<h2 class="lg-sec">At work now</h2>` : ''}${at.map(personBtn).join('')}${at.length && rest.length ? `<h2 class="lg-sec">Starting a shift</h2>` : ''}${rest.map(personBtn).join('') || (at.length ? '' : '<p class="lg-sub">No staff yet.</p>')}</div>
    <details class="lg-scanbox"${all.length > 12 ? ' open' : ''}><summary>${icon('id')} Use a staff ID card instead</summary>
    <div class="lg-scan"><label class="sr" for="lg-id">Staff ID number</label><input id="lg-id" placeholder="Scan or type ID number, e.g. ST-0002" autocomplete="off" data-enter="lg_idgo">
      ${'BarcodeDetector' in window ? '<button class="lg-camb" data-act="lg_cam" title="Scan with camera" aria-label="Scan ID card with camera">📷</button>' : ''}<button class="lg-go" data-act="lg_idgo">Go</button></div></details>
  </div></main></div>`;
  const s = S.get('staff', pick), wait = waitLeft();
  return `<div class="lg" style="${brandVars()}">${brandPanel()}<main class="lg-main"><div class="lg-card lg-pin">
    <button class="lg-back" data-act="lg_back" aria-label="Back to the staff list">‹ Not you?</button>
    ${avatar(s, true)}<h1>Hello, ${esc(shownName(s))}</h1><p class="lg-sub">${esc(M.ROLES[s.role] || '')}${s.staff_no ? ' · ' + esc(s.staff_no) : ''}${M.openShift(s.id) ? ' · <span class="lg-on"><i aria-hidden="true"></i>at work</span>' : ''}</p>
    ${dots()}
    <p class="lg-msg${bad || wait ? ' err' : ''}" id="lg-msg" aria-live="assertive">${esc(msgText())}</p>
    <div class="keypad${wait ? ' wait' : ''}" role="group" aria-label="PIN keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-act="lg_key" data-k="${n}" ${wait ? 'disabled' : ''}>${n}</button>`).join('')}
      <button data-act="lg_key" data-k="del" aria-label="Delete last number" class="k-del" ${wait ? 'disabled' : ''}>⌫</button><button data-act="lg_key" data-k="0" ${wait ? 'disabled' : ''}>0</button><button data-act="lg_go" class="k-go" aria-label="Open" ${wait ? 'disabled' : ''}>➜</button></div>
    <p class="lg-kb">You can also type your PIN on the keyboard.</p>
    <div class="lg-links"><button data-act="lg_forgot">Forgot PIN?</button>${M.openShift(pick) ? '<button data-act="lg_out">Clock out & leave</button>' : ''}</div>
  </div></main></div>`;
}
// Repaint only the dots and the message on each key press: instant, even on cheap phones.
function paintPin() {
  const box = document.querySelector('.lg .pinbox'), m = document.getElementById('lg-msg');
  if (!box || !m) return render();
  box.outerHTML = dots(); m.textContent = msgText(); m.classList.toggle('err', bad || !!waitLeft());
}
let waitTimer = null;
function startWait() {
  clearInterval(waitTimer);
  waitTimer = setInterval(() => { if (!waitLeft()) { clearInterval(waitTimer); msg = ''; bad = false; } if (document.querySelector('.lg .keypad')) render(); }, 1000);
}
if (waitLeft()) startWait();

acts.lg_pick = el => { pick = el.dataset.id; pin = ''; msg = ''; bad = false; outMode = false; render(); };
// ---------- forgotten PIN: confirm with the owner's email and password, then set a new PIN ----------
acts.lg_forgot = () => {
  const s = S.get('staff', pick); if (!s) return;
  openModal(`${mhead('New PIN for ' + esc(s.name))}
    <p class="mut" style="margin-top:0">To protect the business, a forgotten PIN can only be reset with the <b>owner login</b> (the email and password used to set up the app). Needs internet.${s.role !== 'owner' ? ' A manager can also change PINs in Settings → Staff.' : ''}</p>
    <label class="f">Owner email<input id="fp-e" type="email" autocomplete="username" value="${esc((S.meta.account || {}).role === 'owner' ? S.meta.account.email || '' : '')}"></label>
    <label class="f">Owner password<input id="fp-p" type="password" autocomplete="current-password"></label>
    <div class="grid2"><label class="f">New PIN (4 to 6 numbers)<input id="fp-n" type="password" inputmode="numeric" maxlength="6"></label>
    <label class="f">New PIN again<input id="fp-n2" type="password" inputmode="numeric" maxlength="6" data-enter="lg_forgotgo"></label></div>
    <p id="fp-msg" class="small" style="color:var(--flame-d);min-height:1.2em"></p>
    <button class="btn pri block lg" data-act="lg_forgotgo">Set new PIN</button>`);
};
acts.lg_forgotgo = async () => {
  const s = S.get('staff', pick), say = t => { const m = $('#fp-msg'); if (m) m.textContent = t; };
  const e = $('#fp-e').value.trim(), p = $('#fp-p').value, n = $('#fp-n').value.trim(), n2 = $('#fp-n2').value.trim();
  if (!e || !p) return say('Enter the owner email and password');
  if (!/^\d{4,6}$/.test(n)) return say('The new PIN must be 4 to 6 numbers');
  if (n !== n2) return say('The two PINs are not the same');
  for (const x of S.all('staff')) if (x.id !== s.id && await M.checkPin(x, n)) return say('Choose a different PIN');
  if (!navigator.onLine) return say('No internet. Connect and try again.');
  say('Checking…');
  try { await Y.verifyOwner(e, p); } catch (err) { return say(err.message); }
  Object.assign(s, await M.makePin(n)); S.ctx.actor = s.name; S.save('staff', s);
  M.log('Reset a forgotten PIN', s.name + ' · confirmed with the owner login');
  tries = 0; lockUntil = 0; keepLock(); closeModal(); toast('New PIN set for ' + s.name + '. Enter it now.'); pin = ''; msg = ''; bad = false; render();
};
acts.lg_back = () => { pick = null; pin = ''; msg = ''; bad = false; outMode = false; render(); };
let busy = false;
acts.lg_key = el => {
  if (busy || waitLeft()) return;
  const k = el.dataset.k;
  if (k === 'del') pin = pin.slice(0, -1); else if (pin.length < 6) pin += k;
  msg = outMode ? 'Type your PIN to clock out' : ''; bad = false;
  try { navigator.vibrate && navigator.vibrate(8); } catch (e) {}
  paintPin();
  const s = pick && S.get('staff', pick), n = s && lenOf(s);
  if (n && pin.length === n && k !== 'del') (outMode ? acts.lg_out : acts.lg_go)();
};
async function verify() {
  if (waitLeft()) { paintPin(); return null; }
  if (!pin) { msg = 'Type your PIN first'; bad = true; paintPin(); return null; }
  const s = S.get('staff', pick);
  busy = true; const good = s && (await M.checkPin(s, pin)); busy = false;
  if (!good) {
    tries++; if (tries >= 5) { lockUntil = Date.now() + 60000; tries = 0; startWait(); }
    keepLock();
    msg = 'Wrong PIN'; bad = true; pin = ''; paintPin();
    try { navigator.vibrate && navigator.vibrate([60, 40, 60]); } catch (e) {}
    const box = document.querySelector('.lg .pinbox'); if (box) { box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake'); }
    if (waitLeft()) render();
    return null;
  }
  tries = 0; lockUntil = 0; keepLock(); keepLen(s, pin.length); return s;
}
acts.lg_go = async () => {
  const s = await verify(); if (!s) return;
  pick = null; pin = ''; msg = ''; bad = false; outMode = false; A.user = s; S.ctx.actor = s.name;
  if (/@/.test(s.name || '')) setTimeout(() => askName(s), 300);
  const isNew = !M.openShift(s.id);
  M.clockIn(s); M.log('Logged in');
  try { localStorage.setItem('bd-user', JSON.stringify({ id: s.id, at: Date.now() })); } catch (e) {}
  A.view = s.role === 'kitchen' ? 'kitchen' : s.role === 'bar' ? 'bar' : M.isMgr(s) ? 'today' : s.role === 'event_lead' ? 'docs' : M.home();
  toast('Welcome, ' + shownName(s) + (isNew ? ' · clocked in at ' + tm(Date.now()) : ''));
  render();
};
// Clock out: tap the button, then the PIN (or the PIN, then the button).
acts.lg_out = async () => {
  if (!pin) { outMode = true; msg = 'Type your PIN to clock out'; bad = false; return paintPin(); }
  const s = await verify(); if (!s) return;
  M.clockOut(s); toast(shownName(s) + ' clocked out. Goodbye!'); pick = null; pin = ''; outMode = false; render();
};
// ---------- ID card: barcode scanner, phone camera, or typing the number ----------
function byCard(code) {
  const m = /ST-?\d{1,6}/i.exec(String(code || '').replace(/\s/g, '')); if (!m) return null;
  const no = m[0].toUpperCase().replace(/^ST-?/, 'ST-');
  return S.all('staff', x => x.active !== false && (x.staff_no || '').toUpperCase() === no)[0] || null;
}
function cardLogin(code) {
  const s = byCard(code);
  if (!s) { toast('No staff with that ID card'); return; }
  pick = s.id; pin = ''; msg = ''; bad = false; render();
}
acts.lg_idgo = () => cardLogin(($('#lg-id') || {}).value);
let stream = null, timer = null;
const stopCam = () => { clearInterval(timer); timer = null; if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; };
acts.lg_cam = async () => {
  openModal(`${mhead('Scan your ID card')}<video id="lg-v" playsinline muted style="width:100%;border-radius:12px;background:#000;max-height:60vh"></video><p class="mut small">Hold the barcode on the front of the card in front of the camera.</p>`, { onClose: stopCam });
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const v = $('#lg-v'); v.srcObject = stream; await v.play();
    const det = new window.BarcodeDetector({ formats: ['code_39'] });
    timer = setInterval(async () => {
      try { const r = await det.detect(v); const hit = r.find(x => byCard(x.rawValue)); if (hit) { const code = hit.rawValue; closeModal(); cardLogin(code); } } catch (e) {}
    }, 250);
  } catch (e) { closeModal(); toast('Camera not available. Type the ID number instead.'); }
};

// Physical keyboard and USB/Bluetooth barcode scanners (they type the code fast, then Enter).
let buf = '', lastKey = 0;
addEventListener('keydown', e => {
  if (A.user || document.querySelector('#modal .ov') || !document.querySelector('.lg .lg-grid, .lg .keypad')) return;
  if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName) && e.target.id !== 'lg-id') return;
  const now = Date.now();
  if (e.key.length === 1) { if (now - lastKey > 120) buf = ''; buf += e.key; lastKey = now; }
  if (e.key === 'Enter' && /ST-?\d+$/i.test(buf)) { e.preventDefault(); const code = buf; buf = ''; if (e.target && e.target.id === 'lg-id') e.target.value = ''; cardLogin(code); return; }
  if (e.target && e.target.id === 'lg-id') return;
  if (!pick) return;
  if (/^[a-z-]$/i.test(e.key) || (/^[a-z]/i.test(buf) && now - lastKey < 120 && e.key !== 'Enter')) return;   // a card being scanned
  if (/^\d$/.test(e.key)) acts.lg_key({ dataset: { k: e.key } });
  else if (e.key === 'Backspace') acts.lg_key({ dataset: { k: 'del' } });
  else if (e.key === 'Enter') acts.lg_go();
});

// The profile name is an email (set up that way by mistake): ask for the real name once.
function askName(s) {
  openModal(`${mhead('What is your name?')}<p class="mut" style="margin-top:0">Your profile shows an email address instead of your name. Your name appears on receipts, reports and the activity record.</p>
    <label class="f">Full name<input id="an-n" autofocus placeholder="e.g. Hawa Kamara" data-enter="lg_namego"></label><button class="btn pri block lg" data-act="lg_namego" data-id="${s.id}">Save my name</button>`);
}
acts.lg_namego = () => {
  const n = ($('#an-n') || {}).value?.trim(); if (!n || /@/.test(n)) return toast('Type your name (not an email)');
  const s = S.get('staff', A.user.id); s.name = n; S.save('staff', s); A.user = s; S.ctx.actor = n; M.log('Changed own name', n); closeModal(); toast('Thank you, ' + n); render();
};
