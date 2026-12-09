// Settings → Loyalty points: the owner switches points on and chooses what they are worth, in US$ or L$.
import * as S from '../store.js';
import * as M from '../model.js';
import * as Y from '../sync.js';
import { $, esc, usd, lrd, toast } from '../util.js';
import { acts, inputs, render } from '../ui.js';

let draft = null;
const cur = () => draft || M.loyal();
export function loyaltySettings() {
  const L = cur(), owner = (S.meta.account || {}).role === 'owner', dis = owner ? '' : 'disabled', r = M.rate();
  const ex = 50, got = Math.floor(ex * Number(L.earn || 0) + 1e-9), w = M.pointsWorth(100, { ...L });
  return `<div class="card" style="max-width:760px">${owner ? '' : '<div class="info">Only the owner login can change these.</div>'}<h2>Loyalty points</h2>
    <p class="mut small" style="margin-top:4px">Regular customers earn points each time they buy, and pay with them later. Link the customer at the till (name or phone).</p>
    <div class="methods" style="grid-template-columns:1fr 1fr"><button class="${L.on ? 'on' : ''}" data-act="lo_on" data-v="1" ${dis}><b>Points on</b><br><span class="small">Customers earn and use points.</span></button>
      <button class="${!L.on ? 'on' : ''}" data-act="lo_on" data-v="0" ${dis}><b>Points off</b><br><span class="small">Points already earned are kept.</span></button></div>
    <div class="grid2"><label class="f">Points for every US$1 spent<input id="lo-earn" type="number" min="0" step="0.1" value="${esc(L.earn)}" ${dis} data-in="lo_in"></label>
      <label class="f">Points can be used from<input id="lo-min" type="number" min="1" step="1" value="${esc(L.min)}" ${dis} data-in="lo_in"></label></div>
    <div class="chips" style="margin:0 0 8px"><span class="mut small" style="align-self:center">Points are worth money in:</span><button class="chip${L.cur !== 'LRD' ? ' on' : ''}" data-act="lo_cur" data-v="USD" ${dis}>US$</button><button class="chip${L.cur === 'LRD' ? ' on' : ''}" data-act="lo_cur" data-v="LRD" ${dis}>L$</button></div>
    <label class="f">100 points pay (${L.cur === 'LRD' ? 'L$' : 'US$'})<input id="lo-val" type="number" min="0" step="${L.cur === 'LRD' ? 1 : 0.01}" value="${esc(L.value)}" ${dis} data-in="lo_in"></label>
    <div class="info" id="lo-ex">Example: a customer who spends ${usd(ex)} (${lrd(ex * r)}) gets <b>${got} points</b>. 100 points pay <b>${L.cur === 'LRD' ? lrd(w) + ' (' + usd(w / r) + ')' : usd(w) + ' (' + lrd(w * r) + ')'}</b> of a bill.
      That gives back about <b>${(Number(L.earn || 0) * (L.cur === 'LRD' ? Number(L.value) / r : Number(L.value))).toFixed(1)}%</b> of what customers spend. L$ sales count at the day's rate.</div>
    <p class="mut small">Points are a discount, not money: they are not counted as money in the drawer. Taking points away by hand needs a manager.</p>
    ${owner ? '<button class="btn pri" data-act="lo_save">Save</button>' : ''}</div>`;
}
const read = () => ({ ...cur(), earn: Math.max(0, Number(($('#lo-earn') || {}).value) || 0), min: Math.max(1, Math.round(Number(($('#lo-min') || {}).value) || 1)), value: Math.max(0, Number(($('#lo-val') || {}).value) || 0) });
acts.lo_on = el => { draft = { ...read(), on: el.dataset.v === '1' }; render(); };
acts.lo_cur = el => {
  const d = read(), r = M.rate();
  if (el.dataset.v !== d.cur) d.value = el.dataset.v === 'LRD' ? Math.round(d.value * r) : Math.round(d.value / r * 100) / 100;
  draft = { ...d, cur: el.dataset.v }; render();
};
inputs.lo_in = () => {
  const d = read(), r = M.rate(), w = M.pointsWorth(100, d), box = $('#lo-ex'); if (!box) return;
  const b = box.querySelectorAll('b'); if (b.length < 3) return;
  b[0].textContent = Math.floor(50 * d.earn + 1e-9) + ' points';
  b[1].textContent = d.cur === 'LRD' ? lrd(w) + ' (' + usd(w / r) + ')' : usd(w) + ' (' + lrd(w * r) + ')';
  b[2].textContent = (d.earn * (d.cur === 'LRD' ? d.value / r : d.value)).toFixed(1) + '%';
};
acts.lo_save = async () => {
  const d = read(), on = !!d.on;
  if (on && !(d.value > 0)) return toast('Write what 100 points pay');
  if (on && !(d.earn > 0)) return toast('Write how many points each US$1 earns');
  const ns = { on, earn: d.earn, cur: d.cur === 'LRD' ? 'LRD' : 'USD', value: d.value, min: d.min };
  try { await Y.saveBusinessSettings({ ...M.settings(), loyal: ns, pts: 0 }); M.log('Changed the loyalty points', `${on ? 'on' : 'off'} · ${ns.earn} per US$1 · 100 points = ${ns.cur === 'LRD' ? lrd(ns.value) : usd(ns.value)} · from ${ns.min}`); draft = null; toast('Saved'); render(); }
  catch (e) { toast(navigator.onLine ? e.message : 'Connect to the internet to save'); }
};
