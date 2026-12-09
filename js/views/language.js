// Language for each person, the business's country, and tiny data mode: the screens to choose them.
import * as S from '../store.js';
import * as Y from '../sync.js';
import * as M from '../model.js';
import { $, esc, toast } from '../util.js';
import { A, acts, render, openModal, closeModal, mhead } from '../ui.js';
import { LANGS, current, setDeviceLang } from '../lang.js';
import { COUNTRIES, countryKey, country, countrySettings, applyCountry } from '../country.js';
import * as Lite from '../lite.js';

// ---------- each person's language ----------
// Who: the person signed in (saved with their staff record, so it follows them to every device),
// or, on the lock screen, this device.
export function langButton(cls = 'btn sm ghost') {
  return `<button class="${cls}" data-act="lg_lang" aria-label="Language">🌐 ${esc(LANGS[current()])}</button>`;
}
acts.lg_lang = () => {
  const me = A.user, l = current();
  openModal(`${mhead(me ? 'My language' : 'Language')}
    <p class="mut" style="margin-top:0">${me ? `Only for you, ${esc(me.name)}. Each person can choose their own.` : 'For this device, until someone signs in. Each person can choose their own in More → Language.'}</p>
    <div class="lang-pick">${Object.entries(LANGS).map(([k, v]) => `<button class="${l === k ? 'on' : ''}" data-act="lg_lang_set" data-v="${k}" lang="${k}" data-notr>${esc(v)}</button>`).join('')}</div>
    <p class="mut small" style="margin:12px 0 0">Item names, customer names and receipts stay as they are typed.</p>`);
};
acts.lg_lang_set = el => {
  const v = el.dataset.v, me = A.user;
  if (me) {
    const st = S.get('staff', me.id);
    if (st) { const row = S.save('staff', { ...st, lang: v }); A.user = row || { ...st, lang: v }; }
    else A.user = { ...me, lang: v };
  } else setDeviceLang(v);
  closeModal(); render();
};

// ---------- the business's country (owner) ----------
export function countryCard() {
  const s = M.settings(), c = country(), owner = (S.meta.account || {}).role === 'owner', dis = owner ? '' : 'disabled';
  return `<div class="card" style="max-width:720px;margin-bottom:16px" id="cn-card"><h2>Country and language</h2>
    <p class="mut small" style="margin:4px 0 10px">Your country sets your local money, phone numbers for WhatsApp and the mobile money names. US$ stays as the second money.</p>
    <div class="grid2"><label class="f">Country<select id="cn-country" ${dis}>${Object.entries(COUNTRIES).map(([k, v]) => `<option value="${k}" ${countryKey() === k ? 'selected' : ''}>${v.flag} ${esc(v.name)}</option>`).join('')}</select></label>
    <label class="f">Language for new staff<select id="cn-lang" ${dis}>${Object.entries(LANGS).map(([k, v]) => `<option value="${k}" ${(s.lang || c.lang) === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
    <label class="f">First mobile money<input id="cn-w0" value="${esc(c.w[0])}" ${dis}></label>
    <label class="f">Second mobile money<input id="cn-w1" value="${esc(c.w[1])}" ${dis}></label></div>
    <p class="mut small" style="margin:0 0 10px">Local money: <b>${esc(c.cur)}</b> (${esc(c.sym.trim())}).${c.key === 'LR' ? '' : ' Tax help (Books → Taxes) is made for Liberia: use it as a guide only.'}</p>
    ${owner ? '<button class="btn pri" data-act="cn_save">Save country</button>' : '<div class="info">Only the owner login can change the country.</div>'}</div>`;
}
acts.cn_save = async () => {
  const k = $('#cn-country').value, s = M.settings(), was = countryKey();
  const next = { ...((S.meta.business || {}).settings || {}), lang: $('#cn-lang').value };
  if (k !== was) Object.assign(next, countrySettings(k));
  else next.wallets = [$('#cn-w0').value.trim() || country().w[0], $('#cn-w1').value.trim() || country().w[1]];
  try {
    await Y.saveBusinessSettings(next);
    applyCountry();
    if (k !== was) { M.setRate(next.rate); toast(`Country saved. Check today's rate: ${next.rate} for US$1.`); }
    else toast('Saved');
    M.log('Changed the country', COUNTRIES[k].name);
    render();
  } catch (e) { toast(e.message || 'Could not save. Check the internet.'); }
};

// ---------- tiny data mode (each device) ----------
export function liteCard() {
  const ch = Lite.choice(), on = Lite.isOn(), why = Lite.reason();
  return `<div class="card" style="max-width:720px;margin-bottom:16px" id="lt-card"><h2>Tiny data mode ${on ? '<span class="lite-pill">On</span>' : ''}</h2>
    <p class="mut small" style="margin:4px 0 10px">For cheap phones and slow or costly internet. The app opens from the phone without downloading itself, uses the phone's own letters, shows no product photos on the till and checks for other devices' changes every 2 minutes instead of every 20 seconds. Sales still upload at once.</p>
    <div class="chips"><button class="chip${ch === '' ? ' on' : ''}" data-act="lt_set" data-v="">Automatic</button><button class="chip${ch === '1' ? ' on' : ''}" data-act="lt_set" data-v="1">Always on</button><button class="chip${ch === '0' ? ' on' : ''}" data-act="lt_set" data-v="0">Off</button></div>
    <p class="mut small" style="margin:10px 0 0">${ch === '' ? (why ? 'On by itself: ' + esc(why) : 'Automatic: it switches on by itself on 2G internet, when the phone saves data, or on phones with little memory.') : ''}
      Data used for syncing this month on this device: about <b>${Lite.mb(Lite.used())}</b>.</p></div>`;
}
acts.lt_set = el => {
  const v = el.dataset.v; Lite.set(v === '1' ? true : v === '0' ? false : null);
  toast(Lite.isOn() ? 'Tiny data mode is on' : 'Tiny data mode is off');
  render();
};
