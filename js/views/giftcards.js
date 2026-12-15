// Gift cards: sell a card in US$ or L$ (cash, Orange Money or MTN MoMo), give it as a printed or
// WhatsApp card with a code and QR, and spend it at the till, all at once or a bit at a time.
// The money on cards not spent yet is money the business owes (Books → Own and owe).
//
// No card can be spent twice, also with the internet off:
//  * One till (default): only the gift card till takes cards, so it can work offline.
//  * Any till: every till takes cards, but only with the internet (the database locks the card).
// The database checks the same rules (database/parts/25-gift-cards.sql).
import * as S from '../store.js';
import * as M from '../model.js';
import * as Y from '../sync.js';
import * as MOD from '../modules.js';
import { $, esc, usd, lrd, money, nowIso, toast, dayKey, uuid } from '../util.js';
import { A, acts, inputs, render, openModal, closeModal, mhead, approve, ask } from '../ui.js';
import { sendMenu } from '../send.js';
import { printText, loadPdf, logoData, plainPdf, saveBlob, downloadBlob } from '../print.js';
import { qrSvg, drawQr } from './club.js';
import { readable, themeOf, themeShown, logoStyle, logoHtml } from '../theme.js';
import { shiftId } from './shifts.js';

const r2 = v => Math.round(v * 100) / 100;
export const giftOn = () => MOD.has('giftcards');
export const gset = () => ({ mode: 'one', till: '', tillName: '', months: 12, ...(M.settings().gift || {}) });
const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // no I, O, 0 or 1: easy to read out
export const normCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const fmtCode = c => (normCode(c).match(/.{1,4}/g) || []).join('-');
export const masked = c => '••••-' + normCode(c).slice(-4);
export const maskedPlain = c => '****-' + normCode(c).slice(-4);
export function newCode() {
  for (;;) {
    const b = crypto.getRandomValues(new Uint8Array(12)), c = [...b].map(x => ALPH[x % ALPH.length]).join('');
    if (!S.all('gift_cards', g => g.code === c).length) return c;
  }
}
const isMgr = () => M.isMgr(A.user);
// end date as YYYY-MM-DD (or null)
export const expOf = g => g && g.expires ? String(g.expires).slice(0, 10) : null;

// ---------- what is left on a card ----------
export const usesOf = id => S.all('gift_card_uses', u => u.card_id === id && !u.void);
export const leftOn = g => r2(Number(g.value) - usesOf(g.id).reduce((a, u) => a + Number(u.amount), 0));
const addMonths = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setMonth(x.getMonth() + n); return x.toISOString().slice(0, 10); };
// active / used (nothing left) / expired / blocked / cancelled
export function stateOf(g) {
  if (g.status === 'cancelled') return 'cancelled';
  if (g.status === 'blocked') return 'blocked';
  if (leftOn(g) < 0.005) return 'used';
  if (expOf(g) && expOf(g) < M.today()) return 'expired';
  return 'active';
}
const TAG = { active: ['green', 'Active'], used: ['', 'Used up'], expired: ['gold', 'Expired'], blocked: ['red', 'Stopped'], cancelled: ['', 'Cancelled'] };
const toUsd = (a, c, r = M.rate()) => c === 'LRD' ? Number(a) / r : Number(a);
// Money owed on cards that can still be spent (active or stopped while lost), in US$.
export function owedOnCards() { return S.all('gift_cards', g => ['active', 'blocked'].includes(stateOf(g))).reduce((a, g) => a + toUsd(leftOn(g), g.currency), 0); }
// Cards that expired in these days with money still on them: that money becomes the business's income.
export function expiredLeft(days) {
  const set = new Set(days);
  return S.all('gift_cards', g => g.status !== 'cancelled' && expOf(g) && set.has(expOf(g)) && expOf(g) < M.today()).reduce((a, g) => a + toUsd(Math.max(0, leftOn(g)), g.currency, M.rateOn(expOf(g))), 0);
}

// ---------- which device may take cards ----------
export function tillId() {
  const s = gset(); if (s.till) return s.till;
  const d = S.all('devices'); return d.length === 1 ? d[0].id : '';
}
// Can this device take a gift card now? { ok, why }
export function canTake() {
  const s = gset(), me = (S.meta.device || {}).id;
  if (s.mode === 'any') return navigator.onLine && Y.configured() ? { ok: true, online: true } : { ok: false, why: 'Gift cards need the internet on this till. Connect, or take another payment.' };
  const t = tillId();
  if (!t) return { ok: false, why: 'The owner must choose the gift card till first (Settings → Gift cards).' };
  if (t !== me) return { ok: false, why: `Gift cards are taken only at ${s.tillName || 'the gift card till'}. This keeps a card from being spent twice when the internet is off.` };
  return { ok: true };
}
// Find a card by its code. Looks online once if this device does not have it yet.
export async function findCard(code) {
  const c = normCode(code); if (c.length < 12) return { err: 'Type the whole code (12 letters and numbers).' };
  let g = S.all('gift_cards', x => x.code === c)[0];
  if (!g && navigator.onLine && Y.configured()) { await Y.run(); g = S.all('gift_cards', x => x.code === c)[0]; }
  if (!g) return { err: navigator.onLine ? 'No gift card with this code. Check the letters.' : 'Gift card not found on this device. If it was sold on another device, connect to the internet so it can arrive.' };
  return { g };
}
// Spend from cards. One till: saved here (works offline). Any till: saved online with the card locked.
// list: [{ card_id, amount, kind }]. Returns the saved uses. Throws with a plain message.
export async function spendCards(list, orderId) {
  const k = canTake(); if (!k.ok) throw new Error(k.why);
  const me = S.meta.device || {}, done = [];
  for (const x of list) {
    const g = S.get('gift_cards', x.card_id), st = g ? stateOf(g) : 'missing';
    if (st !== 'active' && !(x.kind === 'moved' && st === 'blocked')) throw new Error('This gift card is ' + (TAG[st] ? TAG[st][1].toLowerCase() : 'not found') + '.');
    const row = { id: uuid(), card_id: x.card_id, order_id: orderId || null, amount: r2(x.amount), currency: g.currency, kind: x.kind || 'spend', till: me.id || null, by_name: A.user.name, at: nowIso(), void: false };
    if (gset().mode !== 'any') {
      if (row.amount > leftOn(g) + 0.005) throw new Error('Not enough on this gift card: ' + money(leftOn(g), g.currency) + ' left.');
      done.push(S.save('gift_card_uses', row)); continue;
    }
    try {
      const saved = await Y.rpc('gift_spend', { p: { ...row, device: me.code || null } });
      await S.applyRemote('gift_card_uses', [saved]); done.push(saved);
    } catch (e) {
      for (const u of done) { const l = S.get('gift_card_uses', u.id); if (l) { l.void = true; l.void_reason = 'Payment not finished'; S.save('gift_card_uses', l); } }
      const m = String(e.message || '');
      throw new Error(/fetch|network/i.test(m) ? 'No internet. Gift cards need the internet on this till.' : /Not enough|expired|is (blocked|cancelled)|not found/i.test(m) ? m.replace(/blocked/, 'stopped') : 'The gift card could not be used: ' + m);
    }
  }
  return done;
}
// A sale was voided: the money goes back on the cards.
export function giveBackUses(orderId, reason) {
  for (const u of S.all('gift_card_uses', u => u.order_id === orderId && !u.void)) { u.void = true; u.void_reason = reason || 'Sale voided'; S.save('gift_card_uses', u); }
}

// ===================== screen =====================
let filt = 'active', q = '';
export function vGiftCards() {
  const all = S.all('gift_cards').sort((a, b) => String(b.sold_at).localeCompare(String(a.sold_at)));
  const st = M.settings(), mo = M.today().slice(0, 7), inMo = t => t && dayKey(t, st.dayEnd).slice(0, 7) === mo;
  const soldMo = S.all('payments', p => p.gift_card_id && !p.void && inMo(p.received_at)).reduce((a, p) => a + M.payUsd(p), 0);
  const usedMo = S.all('gift_card_uses', u => !u.void && u.kind === 'spend' && inMo(u.at)).reduce((a, u) => a + toUsd(u.amount, u.currency), 0);
  const counts = {}; for (const g of all) { const s = stateOf(g); counts[s] = (counts[s] || 0) + 1; }
  const qq = normCode(q), ql = q.trim().toLowerCase();
  const list = all.filter(g => (filt === 'all' || stateOf(g) === filt) && (!ql || [g.to_name, g.buyer, g.to_phone, g.buyer_phone].some(x => String(x || '').toLowerCase().includes(ql)) || (qq.length >= 4 && g.code.endsWith(qq))));
  const k = canTake(), s = gset();
  return `<div class="page-h"><div><h1>Gift cards</h1><span class="mut small">${s.mode === 'any' ? 'Taken at any till, with the internet' : k.ok ? 'This device is the gift card till: cards work here even with no internet' : 'Taken at ' + esc(s.tillName || 'the gift card till')}</span></div>
    <div class="row" style="flex:none"><button class="btn" data-act="gc_page">Balance page</button><button class="btn" data-act="gc_check">Check a card</button><button class="btn go" data-act="gc_sell">+ Sell a gift card</button></div></div>
    <div class="td-tiles" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr));margin-bottom:14px">
      <div class="card tile" id="gc-owed"><span class="td-lab">Not spent yet (you owe)</span><b class="num">${M.showMain(owedOnCards())}</b><span class="mut small">${M.showOther(owedOnCards())}</span></div>
      <div class="card tile"><span class="td-lab">Sold this month</span><b class="num">${M.showMain(soldMo)}</b><span class="mut small">money received</span></div>
      <div class="card tile"><span class="td-lab">Spent this month</span><b class="num">${M.showMain(usedMo)}</b><span class="mut small">goods given for cards</span></div>
      <div class="card tile"><span class="td-lab">Active cards</span><b class="num">${counts.active || 0}</b><span class="mut small">${counts.expired ? counts.expired + ' expired' : 'none expired'}</span></div></div>
    <div class="row" style="margin-bottom:10px;flex-wrap:wrap;gap:8px"><div class="chips" style="margin:0">${[['active', 'Active'], ['used', 'Used up'], ['expired', 'Expired'], ['blocked', 'Stopped'], ['all', 'All']].map(([v, l]) => `<button class="chip${filt === v ? ' on' : ''}" data-act="gc_f" data-v="${v}">${l}${counts[v] && v !== 'all' ? ' ' + counts[v] : ''}</button>`).join('')}</div>
      <input class="search" style="max-width:260px" type="search" placeholder="Name, phone or last 4 of code" value="${esc(q)}" data-in="gc_q" id="gc-q" autocomplete="off"></div>
    <div class="list" id="gc-list">${list.map(g => { const s2 = stateOf(g), t = TAG[s2]; return `<button class="li" style="width:100%;text-align:left" data-act="gc_open" data-id="${g.id}"><div class="grow"><b>${esc(g.to_name || g.buyer || 'Gift card')}</b> <span class="mut">${esc(masked(g.code))}</span><br><span class="mut small">Sold ${esc(String(g.sold_at).slice(0, 10))}${g.buyer && g.to_name ? ' by ' + esc(g.buyer) : ''}${expOf(g) ? ' · ends ' + esc(expOf(g)) : ''}</span></div>
      <div style="text-align:right"><b class="num">${money(leftOn(g), g.currency)}</b><br><span class="mut small">of ${money(g.value, g.currency)}</span></div><span class="tag ${t[0]}" style="margin-left:10px">${t[1]}</span></button>`; }).join('') || '<p class="empty">No gift cards here yet.</p>'}</div>`;
}
acts.gc_f = el => { filt = el.dataset.v; render(); };
// The link customers use to check their own card: put the QR at the counter or send the link.
acts.gc_page = () => {
  const u = balanceUrl();
  openModal(`${mhead('Balance page for customers')}<p class="mut" style="margin-top:0">Customers open this page and type their card code to see what is left. It never shows names or phone numbers, and it blocks anyone who tries many wrong codes. The link is also in every gift card message.</p>
    <div style="text-align:center;margin:8px 0 12px"><div style="display:inline-block;background:#fff;padding:10px;border-radius:12px;border:1px solid var(--line)">${qrSvg(u, 170)}</div></div>
    <input id="gc-url" readonly value="${esc(u)}" style="margin-bottom:10px">
    <div class="row" style="flex-wrap:wrap"><button class="btn go" data-act="gc_pagewa">Send the link by WhatsApp</button><a class="btn" href="${esc(u)}" target="_blank" rel="noopener">Open the page</a></div>`);
};
acts.gc_pagewa = () => sendMenu({ title: 'Gift card balance page', phone: '', message: `Check what is left on your ${M.bizName()} gift card here:\n${balanceUrl()}` });
inputs.gc_q = el => { q = el.value; render(); };

// ---------- sell a card ----------
const AMTS = { USD: [10, 25, 50, 100], LRD: [1000, 2500, 5000, 10000] };
const PAYS = [['cash_usd', 'Cash US$', 'Cash', 'USD'], ['cash_lrd', 'Cash L$', 'Cash', 'LRD'], ['om', 'Orange Money', 'Orange Money'], ['momo', 'MTN MoMo', 'MTN MoMo']];
let SL = null;
acts.gc_sell = () => { SL = { cur: M.cur(), amt: '', pay: M.cur() === 'LRD' ? 'cash_lrd' : 'cash_usd', payCur: M.cur() }; drawSell(); };
function keepSell() { if (!SL || !$('#gs-amt')) return; for (const k of ['amt', 'buyer', 'bph', 'to', 'tph', 'msg', 'ref']) { const e = $('#gs-' + k); if (e) SL[k] = e.value; } }
function drawSell() {
  const s = SL, cur = s.cur, p = PAYS.find(x => x[0] === s.pay), payCur = p[3] || s.payCur, ex = gset().months;
  const v = parseFloat(s.amt) || 0, due = payCur === cur ? v : cur === 'USD' ? Math.round(v * M.rate()) : r2(v / M.rate());
  openModal(`${mhead('Sell a gift card')}
    <div class="chips" style="margin-bottom:8px"><button class="chip${cur === 'USD' ? ' on' : ''}" data-act="gs_cur" data-v="USD">Card in US$</button><button class="chip${cur === 'LRD' ? ' on' : ''}" data-act="gs_cur" data-v="LRD">Card in L$</button></div>
    <div class="chips" style="margin-bottom:8px">${AMTS[cur].map(a => `<button class="chip${Number(s.amt) === a ? ' on' : ''}" data-act="gs_amt" data-v="${a}">${money(a, cur)}</button>`).join('')}</div>
    <div class="grid2"><label class="f">Card value (${cur === 'LRD' ? 'L$' : 'US$'})<input id="gs-amt" type="number" inputmode="decimal" min="1" value="${esc(s.amt)}" data-in="gs_amtin"></label>
    <label class="f">Bought by (name)<input id="gs-buyer" value="${esc(s.buyer || '')}"></label><label class="f">Buyer's phone<input id="gs-bph" type="tel" value="${esc(s.bph || '')}"></label>
    <label class="f">For (who gets it)<input id="gs-to" value="${esc(s.to || '')}"></label><label class="f">Their WhatsApp (to send the card)<input id="gs-tph" type="tel" value="${esc(s.tph || '')}"></label>
    <label class="f">Message on the card (optional)<input id="gs-msg" maxlength="90" value="${esc(s.msg || '')}" placeholder="Happy birthday!"></label></div>
    <p class="mut small" style="margin:0 0 10px">${Number(ex) > 0 ? `The card can be used for ${ex} months.` : 'The card has no end date.'} It can be spent a bit at a time.</p>
    <p style="font-weight:800;margin:4px 0 8px">How is the buyer paying?</p>
    <div class="methods">${PAYS.map(x => `<button class="${s.pay === x[0] ? 'on' : ''}" data-act="gs_pay" data-v="${x[0]}">${x[1]}</button>`).join('')}</div>
    ${p[3] ? '' : `<div class="chips" style="margin-bottom:10px"><button class="chip${payCur === 'LRD' ? ' on' : ''}" data-act="gs_pcur" data-v="LRD">Paid in L$</button><button class="chip${payCur === 'USD' ? ' on' : ''}" data-act="gs_pcur" data-v="USD">Paid in US$</button></div>
      <label class="f">Transaction ID (from the payment SMS)<input id="gs-ref" autocomplete="off" value="${esc(s.ref || '')}"></label>`}
    <p id="gs-msg2" style="color:var(--warn);font-weight:700;min-height:20px;margin:0 0 6px"></p>
    <button class="btn go block lg" data-act="gs_go" id="gs-go">${v > 0 ? `Take ${money(due, payCur)} and make the card` : 'Make the card'}</button>`);
}
acts.gs_cur = el => { keepSell(); SL.cur = el.dataset.v; SL.amt = ''; drawSell(); };
acts.gs_amt = el => { keepSell(); SL.amt = el.dataset.v; drawSell(); };
inputs.gs_amtin = el => { SL.amt = el.value; const b = $('#gs-go'), v = parseFloat(el.value) || 0; if (b) { const p = PAYS.find(x => x[0] === SL.pay), pc = p[3] || SL.payCur; const due = pc === SL.cur ? v : SL.cur === 'USD' ? Math.round(v * M.rate()) : r2(v / M.rate()); b.textContent = v > 0 ? `Take ${money(due, pc)} and make the card` : 'Make the card'; } };
acts.gs_pay = el => { keepSell(); SL.pay = el.dataset.v; drawSell(); };
acts.gs_pcur = el => { keepSell(); SL.payCur = el.dataset.v; drawSell(); };
acts.gs_go = () => {
  keepSell();
  const s = SL, v = r2(parseFloat(s.amt)), msg = t => { $('#gs-msg2').textContent = t; };
  if (!(v > 0)) return msg('Choose or type the card value');
  if (!String(s.to || s.buyer || '').trim()) return msg('Write who bought it or who it is for');
  const p = PAYS.find(x => x[0] === s.pay), payCur = p[3] || s.payCur, ref = String(s.ref || '').trim();
  if (!p[3] && ref.length < 3) return msg('Write the transaction ID from the SMS');
  const r = M.rate(), amount = payCur === s.cur ? v : s.cur === 'USD' ? Math.round(v * r) : r2(v / r);
  const months = Number(gset().months) || 0, today = M.today();
  const g = S.save('gift_cards', { code: newCode(), value: v, currency: s.cur, buyer: String(s.buyer || '').trim() || null, buyer_phone: String(s.bph || '').trim() || null,
    to_name: String(s.to || '').trim() || null, to_phone: String(s.tph || '').trim() || null, message: String(s.msg || '').trim() || null,
    expires: months > 0 ? addMonths(today, months) : null, status: 'active', sold_by: A.user.name, sold_at: nowIso() });
  S.save('payments', { order_id: null, gift_card_id: g.id, method: p[2], currency: payCur, amount, ref: ref || null, rate: r, received_by: A.user.name, received_at: nowIso(), receipt_no: M.nextNumber('GC'), shift_id: shiftId() });
  M.log('Sold a gift card', `${masked(g.code)} · ${money(v, s.cur)} · ${p[1]}${g.to_name ? ' · for ' + g.to_name : ''}`);
  SL = null; render(); showCard(g.id, true);
};

// ---------- one card ----------
// ---------- the card's look: the business's own colour, logo and details ----------
const hexRgb = h => { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); const n = m ? parseInt(m[1], 16) : 0x0b6e4f; return [n >> 16, (n >> 8) & 255, n & 255]; };
const rgbHex = c => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const mix = (c, t, k) => c.map((v, i) => v + (t[i] - v) * k);
// c1 = the business colour, c2 = a deeper shade for the gradient, ink = text that reads well on it
export function cardLook() {
  const st = M.settings(), c = hexRgb(st.color || '#0b6e4f'), second = hexRgb(st.color2 || '');
  const lum = (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255, light = lum > 0.62;
  // the deep end of the card: the business's menu colour when it picked one
  const th = themeOf(st), c2 = th.menu ? hexRgb(themeShown(th).menu) : mix(c, [0, 0, 0], light ? 0.18 : 0.45), c3 = mix(c, [255, 255, 255], 0.16);
  return { c, c2, c3, light, ink: light ? [20, 24, 32] : [255, 255, 255], sub: light ? [70, 76, 88] : [225, 232, 242], accent: second ? readable(second, mix(c, [0, 0, 0], light ? 0.18 : 0.45), 3.5) : light ? mix(c, [0, 0, 0], 0.55) : [255, 214, 120],
    hex: rgbHex(c), hex2: rgbHex(c2), hex3: rgbHex(c3), logo: st.logo || '', logoStyle: logoStyle(st), name: M.bizName(),
    contact: [st.phone && 'Tel ' + st.phone, st.whatsapp && 'WhatsApp ' + st.whatsapp].filter(Boolean).join(' · '), address: st.address || '', hours: st.hours || '', social: st.social || '' };
}
const initialsOf = t => String(t || '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || 'GC';
const validThru = g => { const e = expOf(g); return e ? e.slice(5, 7) + '/' + e.slice(2, 4) : '--/--'; };
// The safety and use notes printed on the back of every card.
export const SAFETY = name => [
  'Treat this code like money. Anyone who has it can spend the card.',
  'Do not post a photo of the code on Facebook, WhatsApp status or anywhere public.',
  `${name} staff will never ask for your code by phone, SMS or WhatsApp.`,
  `Lost it? Tell ${name} quickly. With the receipt or the buyer's phone number, what is left can be moved to a new card.`,
  'Spend it a bit at a time. What is left is printed on every receipt.',
];
// The public page where a customer checks what is left on a card (balance.html). The code is never put in the link.
export const balanceUrl = () => location.origin + location.pathname.replace(/[^/]*$/, '') + 'balance.html?b=' + ((S.meta.business || {}).id || '');
const cardText = g => [`🎁 *Gift card · ${M.bizName()}*`, g.to_name ? `For: ${g.to_name}` : '', g.buyer && g.to_name ? `From: ${g.buyer}` : '', g.message ? `"${g.message}"` : '',
  `Value: *${money(g.value, g.currency)}*`, `Code: *${fmtCode(g.code)}*`, expOf(g) ? `Use it before ${expOf(g)}.` : '', '',
  `See what is left any time: ${balanceUrl()}`, '',
  '*Keep your card safe*', ...SAFETY(M.bizName()).map(x => '• ' + x), 'Not exchanged for cash.', '',
  [M.settings().address, cardLook().contact].filter(Boolean).join(' · ')].filter((x, i, a) => x !== '' || (a[i - 1] && a[i - 1] !== '')).join('\n').trim();
function cardHtml(g, showCode) {
  const L = cardLook(), ink = `rgb(${L.ink.join(',')})`;
  return `<div class="gcard${L.light ? ' light' : ''}" id="gc-card" style="--gc1:${L.hex};--gc2:${L.hex2};--gc3:${L.hex3};--gcink:${ink};--gcacc:rgb(${L.accent.map(Math.round).join(',')})">
    <div class="gc-top">${logoHtml(L.logo, L.logoStyle, L.name, 'gc-logo')}<b>${esc(L.name)}</b><span class="gc-lab">GIFT CARD</span></div>
    <div class="gc-mid"><div class="grow"><div class="gc-val num">${money(g.value, g.currency)}</div>${g.to_name ? `<div class="gc-to">For <b>${esc(g.to_name)}</b></div>` : ''}${g.buyer && g.to_name ? `<div class="small">From ${esc(g.buyer)}</div>` : ''}${g.message ? `<div class="gc-msg">“${esc(g.message)}”</div>` : ''}</div>
      ${showCode ? `<div class="gc-qr">${qrSvg(fmtCode(g.code), 96)}</div>` : '<span class="gc-chip" aria-hidden="true"></span>'}</div>
    <div class="gc-bot"><div><span class="gc-small">CARD CODE</span><div class="gc-code num" id="gc-code">${showCode ? esc(fmtCode(g.code)) : esc(masked(g.code))}</div></div>
      <div style="text-align:right"><span class="gc-small">VALID THRU</span><div class="gc-thru num">${validThru(g)}</div></div></div></div>`;
}
function backHtml(g) {
  const L = cardLook();
  return `<div class="gcard gback" id="gc-back" style="--gc1:${L.hex};--gc2:${L.hex2}"><div class="gc-strip"></div>
    <div class="gc-bbody"><b>Keep your card safe</b><ul>${SAFETY(L.name).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    <p class="gc-terms">Use only at ${esc(L.name)}. Not exchanged for cash. ${expOf(g) ? 'Valid until ' + esc(expOf(g)) + '.' : 'No end date.'} Card ${esc(masked(g.code))}.</p>
    <p class="gc-terms">${[L.address, L.contact, L.hours, L.social].filter(Boolean).map(esc).join(' · ')}</p></div></div>`;
}
let revealed = null;
export function showCard(id, fresh = false) {
  const g = S.get('gift_cards', id); if (!g) return;
  const st = stateOf(g), t = TAG[st], show = fresh || revealed === id, mgr = isMgr(), uses = S.all('gift_card_uses', u => u.card_id === id).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const pay = S.all('payments', p => p.gift_card_id === id && !p.void)[0];
  openModal(`${mhead(fresh ? 'Gift card ready' : 'Gift card ' + esc(masked(g.code)))}
    ${fresh ? `<div class="info">Give the code to the buyer: print it or send it by WhatsApp. ${navigator.onLine ? '' : 'Saved on this device; it uploads when the internet is back.'}</div>` : ''}
    ${cardHtml(g, show)}
    <details class="gc-flip"><summary class="mut small" style="font-weight:700;text-align:center;margin-top:8px">See the back of the card (safety tips)</summary>${backHtml(g)}</details>
    <div class="gc-meta"><div class="gc-meta-l"><span class="tag ${t[0]}">${t[1]}</span><b class="num">Left: ${money(leftOn(g), g.currency)}</b></div>${pay ? `<div class="mut small">Paid ${money(pay.amount, pay.currency)} · ${esc(pay.method)}${pay.ref ? ' · ' + esc(pay.ref) : ''}${g.sold_by ? ' · sold by ' + esc(g.sold_by) : ''}</div>` : ''}</div>
    ${show ? `<div class="gc-acts"><button class="btn go" data-act="gc_pic">🖼 Card picture</button><button class="btn" data-act="gc_send">Send or print</button></div><p class="mut small" style="margin:6px 0 0;text-align:center">“Card picture” saves just the front of the card, ready to send by WhatsApp.</p>` : st === 'active' && mgr ? `<div class="gc-acts"><button class="btn" data-act="gc_reveal" data-id="${id}">Show the code</button></div>` : ''}
    ${uses.length ? `<h3 style="margin:16px 0 8px">Used</h3><div class="list">${uses.map(u => { const o = u.order_id && S.get('orders', u.order_id); return `<div class="li"><div class="grow">${u.kind === 'moved' ? 'Moved to a new card' : 'Sale ' + esc((o && o.number) || '')}<br><span class="mut small">${esc(String(u.at).slice(0, 16).replace('T', ' '))} · ${esc(u.by_name || '')}${u.void ? ' · given back: ' + esc(u.void_reason || '') : ''}</span></div><b class="num"${u.void ? ' style="text-decoration:line-through"' : ''}>${money(u.amount, u.currency)}</b></div>`; }).join('')}</div>` : ''}
    ${mgr && !fresh ? `<div class="gc-acts gc-mgr">
      ${st === 'active' ? `<button class="btn" data-act="gc_block" data-id="${id}">Stop (lost or stolen)</button>` : ''}
      ${st === 'blocked' ? `<button class="btn" data-act="gc_unblock" data-id="${id}">Start again</button><button class="btn go" data-act="gc_move" data-id="${id}">Move the money to a new card</button>` : ''}
      ${['active', 'expired'].includes(st) || (st === 'used' && expOf(g)) ? `<button class="btn" data-act="gc_extend" data-id="${id}">Give more time</button>` : ''}
      ${st === 'active' && !usesOf(id).length ? `<button class="btn danger" data-act="gc_cancel" data-id="${id}">Cancel and give the money back</button>` : ''}</div>` : ''}
    <button class="btn dark block lg" style="margin-top:12px" data-act="mclose">Done</button>`);
  acts.gc_pic = async () => {
    try {
      const f = await cardPicture(g);
      if (/Android|iPhone|iPad/i.test(navigator.userAgent) && navigator.canShare && navigator.canShare({ files: [f] })) {
        try { await navigator.share({ files: [f], title: 'Gift card' }); M.log('Sent a gift card picture', masked(g.code)); return; } catch (e) { if (e.name === 'AbortError') return; }
      }
      downloadBlob(f, f.name); toast('Saved ' + f.name); M.log('Saved a gift card picture', masked(g.code));
    } catch (e) { toast(e.message || 'Could not make the picture'); }
  };
  acts.gc_send = () => sendMenu({ title: 'Gift card ' + masked(g.code), phone: g.to_phone || g.buyer_phone || '', phoneLabel: 'WhatsApp number of the person getting the card',
    message: cardText(g), makeImage: () => cardPicture(g), print: () => printText(cardText(g).replace(/\*/g, '').replace('🎁 ', '')), makePdf: () => cardPdf(g) });
}
acts.gc_open = el => { revealed = null; showCard(el.dataset.id); };
acts.gc_reveal = el => { revealed = el.dataset.id; const g = S.get('gift_cards', revealed); M.log('Looked at a gift card code', masked(g.code)); showCard(revealed); };
acts.gc_block = async el => {
  const g = S.get('gift_cards', el.dataset.id), ok = await approve(`Stop gift card ${masked(g.code)}. Nobody can spend it until it is started again.`, true); if (!ok) return;
  g.status = 'blocked'; g.note = 'Stopped: ' + ok.reason; S.save('gift_cards', g); M.log('Stopped a gift card', `${masked(g.code)} · ${ok.reason}`); showCard(g.id);
};
acts.gc_unblock = el => { const g = S.get('gift_cards', el.dataset.id); g.status = 'active'; S.save('gift_cards', g); M.log('Started a gift card again', masked(g.code)); showCard(g.id); };
acts.gc_extend = el => {
  const g = S.get('gift_cards', el.dataset.id), d = addMonths(expOf(g) && expOf(g) > M.today() ? expOf(g) : M.today(), 3);
  openModal(`${mhead('Give more time')}<label class="f">New end date<input id="gx-d" type="date" value="${d}" min="${M.today()}"></label><button class="btn pri block" data-act="gc_extgo" data-id="${g.id}">Save</button>`);
};
acts.gc_extgo = el => { const g = S.get('gift_cards', el.dataset.id), d = $('#gx-d').value; if (!d) return; g.expires = d; S.save('gift_cards', g); M.log('Gave a gift card more time', `${masked(g.code)} · to ${d}`); showCard(g.id); };
acts.gc_cancel = async el => {
  const g = S.get('gift_cards', el.dataset.id);
  const ok = await approve(`Cancel gift card ${masked(g.code)} and give back ${money(g.value, g.currency)}`, true); if (!ok) return;
  g.status = 'cancelled'; g.note = 'Cancelled: ' + ok.reason; S.save('gift_cards', g);
  for (const p of S.all('payments', p => p.gift_card_id === g.id && !p.void)) { p.void = true; p.void_reason = 'Gift card cancelled: ' + ok.reason; S.save('payments', p); }
  M.log('Cancelled a gift card', `${masked(g.code)} · ${money(g.value, g.currency)} given back · ${ok.reason} · approved by ${ok.by}`);
  toast('Card cancelled. Give back ' + money(g.value, g.currency)); showCard(g.id);
};
// A lost card: what is left goes on a new card with a new code; the old code stops for ever.
acts.gc_move = async el => {
  const g = S.get('gift_cards', el.dataset.id), left = leftOn(g);
  if (!(await ask('Move the money to a new card?', `${money(left, g.currency)} goes on a new card with a new code. The old code will never work again.`, 'Move'))) return;
  try { await spendCards([{ card_id: g.id, amount: left, kind: 'moved' }], null); }
  catch (e) { return toast(e.message); }
  g.note = 'Money moved to a new card'; S.save('gift_cards', g);
  const n = S.save('gift_cards', { code: newCode(), value: left, currency: g.currency, buyer: g.buyer, buyer_phone: g.buyer_phone, to_name: g.to_name, to_phone: g.to_phone, message: g.message, expires: expOf(g), status: 'active', sold_by: A.user.name, sold_at: nowIso(), replaces: g.id });
  M.log('Moved a gift card to a new card', `${masked(g.code)} → ${masked(n.code)} · ${money(left, g.currency)}`);
  showCard(n.id, true);
};

// ---------- check a card (balance) ----------
acts.gc_check = () => {
  openModal(`${mhead('Check a gift card')}<div class="row"><input id="gk-code" placeholder="Code on the card" style="text-transform:uppercase" data-enter="gc_checkgo" autocomplete="off" autofocus>${camBtn('gk-code', 'gc_checkgo')}<button class="btn pri" style="flex:none" data-act="gc_checkgo">Check</button></div><div id="gk-out" style="margin-top:12px"></div>`);
};
acts.gc_checkgo = async () => {
  const out = $('#gk-out'), r = await findCard($('#gk-code').value); if (!out) return;
  if (r.err) { out.innerHTML = `<div class="warnbox">${esc(r.err)}</div>`; return; }
  const g = r.g, s = stateOf(g), t = TAG[s];
  out.innerHTML = `<div class="due"><div><small>Left on ${esc(masked(g.code))}</small><strong class="num">${money(leftOn(g), g.currency)}</strong></div><div style="text-align:right"><span class="tag ${t[0]}">${t[1]}</span><br><span class="small">${expOf(g) ? 'Use before ' + esc(expOf(g)) : 'No end date'}</span></div></div>`;
};

// ---------- scan the QR with the camera ----------
let stream = null, timer = null;
const stopCam = () => { clearInterval(timer); timer = null; if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; };
export const camBtn = (target, act) => 'BarcodeDetector' in window ? `<button class="btn" style="flex:none" data-act="gc_cam" data-t="${target}" data-a="${act}" title="Scan the QR with the camera" aria-label="Scan the QR code with the camera">📷</button>` : '';
acts.gc_cam = async el => {
  const target = el.dataset.t, act = el.dataset.a, box = document.createElement('div');
  box.className = 'gc-cam'; box.innerHTML = '<video playsinline muted style="width:100%;border-radius:12px;background:#000;max-height:45vh"></video><button class="btn sm" data-act="gc_camstop">Stop camera</button>';
  el.closest('.row').after(box);
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const v = box.querySelector('video'); v.srcObject = stream; await v.play();
    const det = new window.BarcodeDetector({ formats: ['qr_code'] });
    timer = setInterval(async () => {
      try { const r = await det.detect(v); const hit = r.find(x => normCode(x.rawValue).length === 12); if (hit) { stopCam(); box.remove(); const i = document.getElementById(target); if (i) { i.value = fmtCode(hit.rawValue); acts[act] && acts[act](i); } } } catch (e) {}
    }, 250);
  } catch (e) { stopCam(); box.remove(); toast('Camera not available. Type the code instead.'); }
};
acts.gc_camstop = el => { stopCam(); el.closest('.gc-cam').remove(); };

// ---------- the card front as a picture (PNG), drawn on a canvas so it looks the same everywhere ----------
// Also used inside the PDF: one smooth picture instead of many thin strips (those showed white lines on iPhone).
const loadImg = src => new Promise(res => { if (!src) return res(null); const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
function rrect(x, X, Y, W, H, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + W, Y, X + W, Y + H, r); x.arcTo(X + W, Y + H, X, Y + H, r); x.arcTo(X, Y + H, X, Y, r); x.arcTo(X, Y, X + W, Y, r); x.closePath(); }
const fitText = (x, t, max) => { if (x.measureText(t).width <= max) return t; while (t.length > 1 && x.measureText(t + '…').width > max) t = t.slice(0, -1); return t.trimEnd() + '…'; };
export async function cardCanvas(g, { showCode = true, width = 1600, white = true } = {}) {
  const L = cardLook(), Wd = width, Ht = Math.round(width / 1.6), u = Wd / 160;        // drawn in "mm" of a 160 × 100 card
  const cv = document.createElement('canvas'); cv.width = Wd; cv.height = Ht; const x = cv.getContext('2d');
  const rgb = (c, a = 1) => `rgba(${c.map(Math.round).join(',')},${a})`;
  try { await Promise.all(['800 40px "Plus Jakarta Sans"', '700 40px "Plus Jakarta Sans"', 'italic 400 40px "Plus Jakarta Sans"', '700 40px "Bricolage Grotesque"'].map(f => document.fonts.load(f))); } catch (e) {}
  const F = (w, s, fam = '"Plus Jakarta Sans","Segoe UI",Roboto,Arial,sans-serif', st = '') => `${st}${w} ${Math.round(s * u)}px ${fam}`;
  const HEAD = '"Bricolage Grotesque","Plus Jakarta Sans",Arial,sans-serif', MONO = 'ui-monospace,Menlo,Consolas,"Courier New",monospace';
  if (white) { x.fillStyle = '#fff'; x.fillRect(0, 0, Wd, Ht); }      // white corners (a JPEG has no see-through)
  x.save(); rrect(x, 0, 0, Wd, Ht, 7 * u); x.clip();
  // background: the business colour to its deeper shade, with a soft light sweep
  const bg = x.createLinearGradient(0, 0, Wd, Ht); bg.addColorStop(0, rgb(L.c)); bg.addColorStop(1, rgb(L.c2)); x.fillStyle = bg; x.fillRect(0, 0, Wd, Ht);
  const sh = x.createLinearGradient(0, 0, Wd * 0.7, Ht * 0.3); sh.addColorStop(0, 'rgba(255,255,255,0)'); sh.addColorStop(0.5, 'rgba(255,255,255,.08)'); sh.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = sh; x.fillRect(0, 0, Wd, Ht);
  // fine rings, like the security pattern on bank cards
  x.strokeStyle = L.light ? 'rgba(0,0,0,.09)' : 'rgba(255,255,255,.10)'; x.lineWidth = 0.28 * u;
  for (let r = 14; r < 150; r += 5.5) { x.beginPath(); x.arc(Wd * 1.02, Ht * 1.12, r * u, 0, Math.PI * 2); x.stroke(); }
  for (let r = 10; r < 70; r += 6.5) { x.beginPath(); x.arc(-4 * u, -14 * u, r * u, 0, Math.PI * 2); x.stroke(); }
  const ink = rgb(L.ink), sub = rgb(L.sub), acc = rgb(L.accent);
  // logo tile
  const bs = 18 * u, lx = 9 * u, ly = 8 * u, logo = L.logo ? await loadImg(await logoData(L.logo)) : null;
  // the logo in the business's style: white tile, white circle, or just the logo
  const shape = () => L.logoStyle === 'round' ? (x.beginPath(), x.arc(lx + bs / 2, ly + bs / 2, bs / 2, 0, Math.PI * 2)) : rrect(x, lx, ly, bs, bs, 3.2 * u);
  if (L.logoStyle !== 'plain' || !logo) { x.fillStyle = L.logoStyle === 'plain' ? 'rgba(255,255,255,0)' : '#fff'; shape(); x.fill(); }
  if (logo) { const pad = L.logoStyle === 'round' ? bs * 0.16 : L.logoStyle === 'plain' ? 0 : bs * 0.08, ib = bs - pad * 2, r = logo.naturalWidth / logo.naturalHeight || 1, s = r > 1 ? [ib, ib / r] : [ib * r, ib]; x.save(); shape(); x.clip(); x.drawImage(logo, lx + (bs - s[0]) / 2, ly + (bs - s[1]) / 2, s[0], s[1]); x.restore(); }
  else { x.fillStyle = L.logoStyle === 'plain' ? ink : rgb(L.c2); x.font = F(800, 8); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(initialsOf(L.name), lx + bs / 2, ly + bs / 2 + 0.3 * u); }
  x.textAlign = 'left'; x.textBaseline = 'alphabetic';
  x.fillStyle = acc; x.font = F(800, 4.2); x.letterSpacing = (0.9 * u) + 'px'; const lab = 'GIFT CARD', labW = x.measureText(lab).width;
  x.textAlign = 'right'; x.fillText(lab, Wd - 9 * u, ly + bs / 2 + 1.5 * u); x.letterSpacing = '0px'; x.textAlign = 'left';
  x.fillStyle = ink; x.font = F(700, 7.4, HEAD); x.fillText(fitText(x, L.name, Wd - 9 * u - labW - 6 * u - (lx + bs + 5 * u)), lx + bs + 5 * u, ly + bs / 2 + 2.6 * u);
  // value, names and message
  const qs = showCode ? 38 * u : 0, textW = Wd - 18 * u - (showCode ? qs + 12 * u : 30 * u);
  x.fillStyle = ink; x.font = F(800, 17); x.fillText(fitText(x, money(g.value, g.currency), textW), 9 * u, 52 * u);
  let ty = 61 * u;
  if (g.to_name) { x.font = F(500, 5.4); const a = 'For ', aw = x.measureText(a).width; x.fillText(a, 9 * u, ty); x.font = F(800, 5.4); x.fillText(fitText(x, g.to_name, textW - aw), 9 * u + aw, ty); ty += 7 * u; }
  x.fillStyle = sub; if (g.buyer && g.to_name) { x.font = F(500, 4.6); x.fillText(fitText(x, 'From ' + g.buyer, textW), 9 * u, ty); ty += 6.5 * u; }
  if (g.message) { x.font = F(400, 4.4, undefined, 'italic '); x.fillText(fitText(x, '“' + g.message + '”', textW), 9 * u, ty); }
  // QR on a white tile, or a gold chip when the code is hidden
  if (showCode && window.qrcode) {
    const tx = Wd - 9 * u - qs, tyq = 27 * u; x.fillStyle = '#fff'; x.shadowColor = 'rgba(0,0,0,.22)'; x.shadowBlur = 2 * u; x.shadowOffsetY = 0.6 * u; rrect(x, tx, tyq, qs, qs, 3 * u); x.fill(); x.shadowColor = 'transparent';
    const qr = window.qrcode(0, 'M'); qr.addData(fmtCode(g.code)); qr.make(); const n = qr.getModuleCount(), pad = 3 * u, m = (qs - 2 * pad) / n;
    x.fillStyle = '#000'; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) x.fillRect(Math.floor(tx + pad + c * m), Math.floor(tyq + pad + r * m), Math.ceil(m), Math.ceil(m));
  } else if (!showCode) {
    const cx = Wd - 9 * u - 17 * u, cy = 38 * u, cg = x.createLinearGradient(cx, cy, cx + 17 * u, cy + 13 * u); cg.addColorStop(0, '#f6dc8a'); cg.addColorStop(0.55, '#c99a2e'); cg.addColorStop(1, '#f3d57d');
    x.fillStyle = cg; rrect(x, cx, cy, 17 * u, 13 * u, 2.6 * u); x.fill(); x.strokeStyle = 'rgba(0,0,0,.25)'; x.lineWidth = 0.3 * u; x.stroke();
  }
  // card code and end date
  x.fillStyle = sub; x.font = F(700, 3.2); x.letterSpacing = (0.5 * u) + 'px'; x.fillText('CARD CODE', 9 * u, Ht - 17 * u); x.textAlign = 'right'; x.fillText('VALID THRU', Wd - 9 * u, Ht - 17 * u); x.letterSpacing = '0px';
  x.fillStyle = ink; x.font = F(800, 6); x.fillText(validThru(g), Wd - 9 * u, Ht - 8.5 * u); x.textAlign = 'left';
  x.font = F(800, 7.6, MONO); x.letterSpacing = (0.2 * u) + 'px'; x.fillText(showCode ? fmtCode(g.code) : masked(g.code), 9 * u, Ht - 8.5 * u); x.letterSpacing = '0px';
  x.restore();
  return cv;
}
const canvasBlob = (cv, type = 'image/png', q) => new Promise((res, rej) => cv.toBlob(b => b ? res(b) : rej(new Error('Could not make the picture')), type, q));
// Save or share just the front of the card as a picture (for WhatsApp, Facebook Messenger …)
export async function cardPicture(g) {
  const cv = await cardCanvas(g, { showCode: true, width: 1600, white: false }), blob = await canvasBlob(cv);
  return new File([blob], `Gift card ${normCode(g.code).slice(-4)}.png`, { type: 'image/png' });
}

// ---------- the card as a PDF: a gift certificate and a wallet card (front and back) to cut out ----------
// The face is the same picture as "Card picture": one smooth image, so no white lines between colour strips.
function pdfFace(P, img, x, y, w, h) { P.addImage(img, 'JPEG', x, y, w, h, 'gcface', 'SLOW'); }
function pdfBack(P, g, L, x, y, w, h) {
  const big = w > 120, f = big ? 1 : 0.8, lh = big ? 4.2 : 2.9;    // the wallet card gets small but readable print
  P.setFillColor(250, 250, 248); P.roundedRect(x, y, w, h, 4, 4, 'F');
  P.setFillColor(...L.c2.map(Math.round)); P.rect(x, y + 5, w, 7, 'F');
  P.setTextColor(30); P.setFont('helvetica', 'bold'); P.setFontSize(8.5 * f + 1); P.text('Keep your card safe', x + 5, y + 18);
  P.setFont('helvetica', 'normal'); P.setFontSize(7 * f); P.setTextColor(55);
  let ty = y + 22.5;
  const foot = `Use only at ${L.name}. Not for cash. ${expOf(g) ? 'Valid until ' + expOf(g) + '.' : ''} ${L.contact || L.address || ''}`.trim();
  for (const t of SAFETY(L.name).slice(0, 4)) { const lines = P.splitTextToSize(t, w - 12); if (ty + lines.length * lh > y + h - 6) break; P.setFillColor(...L.c.map(Math.round)); P.circle(x + 5.8, ty - 0.9, 0.7, 'F'); P.text(lines, x + 8, ty); ty += lines.length * lh + 0.6; }
  P.setFontSize(5.8 * f); P.setTextColor(110); P.text(P.splitTextToSize(foot, w - 10).slice(0, 2), x + 5, y + h - 5);
}
const cutMarks = (P, x, y, w, h) => { P.setDrawColor(160); P.setLineWidth(0.2); P.setLineDashPattern([1.5, 1.5], 0); P.roundedRect(x - 2.5, y - 2.5, w + 5, h + 5, 4, 4, 'S'); P.setLineDashPattern([], 0); };
export async function cardPdf(g) {
  await loadPdf();
  const P = plainPdf(new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' })), L = cardLook();
  const face = (await cardCanvas(g, { showCode: true, width: 1800 })).toDataURL('image/jpeg', 0.93);
  // 1. the big gift certificate
  P.setFont('helvetica', 'bold'); P.setFontSize(9); P.setTextColor(140); P.text('GIFT CARD  ·  ' + L.name.toUpperCase(), 105, 14, { align: 'center' });
  pdfFace(P, face, 25, 20, 160, 100);
  // 2. a wallet card: front and back side by side. Cut around both, fold in the middle, glue.
  P.setFont('helvetica', 'normal'); P.setFontSize(9); P.setTextColor(110);
  P.text('Wallet card: cut around the dotted line, fold on the middle line and glue the two sides together.', 105, 136, { align: 'center' });
  const cw = 88, ch = 55, cx = 105 - cw, cy = 142;
  pdfFace(P, face, cx, cy, cw, ch);
  pdfBack(P, g, L, 105, cy, cw, ch);
  P.setDrawColor(160); P.setLineWidth(0.2); P.setLineDashPattern([1.5, 1.5], 0); P.rect(cx - 2.5, cy - 2.5, cw * 2 + 5, ch + 5, 'S'); P.setLineDashPattern([4, 1, 1, 1], 0); P.line(105, cy - 2.5, 105, cy + ch + 5); P.setLineDashPattern([], 0);
  P.setFontSize(7); P.text('fold', 105, cy + ch + 9, { align: 'center' });
  // 3. how to use, for the person giving it
  let y = cy + ch + 20;
  P.setFont('helvetica', 'bold'); P.setFontSize(11); P.setTextColor(30); P.text('How to use your gift card', 25, y); y += 6;
  P.setFont('helvetica', 'normal'); P.setFontSize(9.5); P.setTextColor(70);
  for (const t of [`Show this card, the QR code or the code at ${L.name}.`, 'Spend it all at once or a bit at a time. What is left stays on the card and is printed on your receipt.', ...SAFETY(L.name).slice(0, 3)]) { const ln = P.splitTextToSize(t, 124); P.setFillColor(...L.c.map(Math.round)); P.circle(26.2, y - 1.2, 0.8, 'F'); P.text(ln, 29, y); y += ln.length * 4.6 + 1; }
  { const qy = cy + ch + 15; drawQr(P, balanceUrl(), 161, qy, 24); P.setFontSize(7.5); P.setTextColor(90); P.text(['Scan to see', 'what is left'], 173, qy + 28, { align: 'center' }); P.setFontSize(9.5); P.setTextColor(70); }
  if (L.address || L.contact) { y += 3; P.setTextColor(110); P.text([L.address, L.contact].filter(Boolean).join(' · '), 25, y); }
  cutMarks(P, 25, 20, 160, 100);
  await saveBlob(P.output('blob'), `Gift card ${normCode(g.code).slice(-4)}.pdf`, 'application/pdf');
}

// ---------- Settings → Gift cards (owner) ----------
export function giftSettings() {
  const s = { ...gset(), ...(modePick ? { mode: modePick } : {}) }, owner = (S.meta.account || {}).role === 'owner', dis = owner ? '' : 'disabled', devs = S.all('devices'), me = (S.meta.device || {}).id, t = tillId();
  return `<div class="card" style="max-width:760px">${owner ? '' : '<div class="info">Only the owner login can change these.</div>'}<h2>Gift cards</h2>
    <p class="mut small" style="margin-top:4px">So that no card is ever spent twice, choose how your tills take gift cards.</p>
    <div class="methods" style="grid-template-columns:1fr 1fr"><button class="${s.mode !== 'any' ? 'on' : ''}" data-act="gt_mode" data-v="one" ${dis}><b>One till</b><br><span class="small">Works with no internet. Only the till you choose takes cards.</span></button>
      <button class="${s.mode === 'any' ? 'on' : ''}" data-act="gt_mode" data-v="any" ${dis}><b>Any till</b><br><span class="small">Every till takes cards, but only when it has internet.</span></button></div>
    ${s.mode !== 'any' ? `<label class="f">Gift card till<select id="gt-till" ${dis}><option value="">${devs.length === 1 ? 'This business has one device: ' + esc(devs[0].name) : 'Choose a device'}</option>${devs.map(d => `<option value="${d.id}" ${s.till === d.id ? 'selected' : ''}>${esc(d.name)}${d.id === me ? ' (this device)' : ''}</option>`).join('')}</select></label>
      <p class="mut small" style="margin-top:-6px">${t ? 'Now: ' + esc((devs.find(d => d.id === t) || {}).name || s.tillName || '') + '.' : '<b>No till chosen yet: cards cannot be spent until you choose one.</b>'} Before you change the till, let the old one upload everything (it shows “All saved”).</p>` : ''}
    <label class="f">Cards can be used for (months, 0 = no end date)<input id="gt-months" type="number" min="0" max="60" value="${Number(s.months) || 0}" ${dis}></label>
    ${owner ? '<button class="btn pri" data-act="gt_save">Save</button>' : ''}</div>`;
}
let modePick = null;
acts.gt_mode = el => { modePick = el.dataset.v; render(); };
acts.gt_save = async () => {
  const s = { ...gset(), ...(modePick ? { mode: modePick } : {}) }, till = ($('#gt-till') || {}).value ?? s.till, d = S.get('devices', till);
  const ns = { mode: s.mode === 'any' ? 'any' : 'one', till: s.mode === 'any' ? '' : till || '', tillName: d ? d.name : '', months: Math.max(0, Math.min(60, Math.round(Number($('#gt-months').value) || 0))) };
  try { await Y.saveBusinessSettings({ ...M.settings(), gift: ns }); M.log('Changed the gift card settings', `${ns.mode === 'any' ? 'Any till (internet)' : 'One till: ' + (ns.tillName || 'the only device')} · ${ns.months || 'no'} months`); modePick = null; toast('Saved'); render(); }
  catch (e) { toast(navigator.onLine ? e.message : 'Connect to the internet to save'); }
};
