// Owner watch: the risky things staff did, so the owner can spot theft early. Cancelled sales, items taken
// off bills, discounts, money given back, stock written off, short tills, expenses removed or paid with no
// receipt photo. "Look at these" lists what to check first; "By staff" shows who did what.
// Owner only (a manager could be the one taking). Built from the activity log, shifts and cash counts
// already on every device, so it works offline too.
import * as S from '../store.js';
import * as M from '../model.js';
import * as MOD from '../modules.js';
import { esc, usd, lrd, money, dtm, dayKey } from '../util.js';
import { A, acts, render, openModal, mhead } from '../ui.js';
import { sendMenu } from '../send.js';
import { dayMoney } from './money.js';

// Log actions that matter, with a plain name and how serious they are (3 = look at each one).
const KIND = {
  'Voided a sale': { k: 'void', label: 'Cancelled a paid sale', w: 3 },
  'Cancelled a bill': { k: 'cancel', label: 'Cancelled an open bill', w: 1 },
  'Voided an item': { k: 'item', label: 'Took an item off a bill', w: 1 },
  'Gave a discount': { k: 'disc', label: 'Gave a discount', w: 1 },
  'Gave money back': { k: 'back', label: 'Gave money back', w: 3 },
  'Gave money back on an exchange': { k: 'back', label: 'Gave money back on an exchange', w: 3 },
  'Removed an expense': { k: 'exp', label: 'Removed an expense', w: 2 },
  'Reopened a closed day': { k: 'reopen', label: 'Reopened a closed day', w: 2 },
  'Wrote off stock': { k: 'stock', label: 'Wrote off stock', w: 1 },
  'Spoiled goods': { k: 'stock', label: 'Wrote off spoiled goods', w: 1 },
};
const COLS = [['void', 'Cancelled sales'], ['cancel', 'Cancelled bills'], ['item', 'Items taken off'], ['disc', 'Discounts'], ['back', 'Money back'], ['short', 'Till short']];
export const BIG_EXPENSE = 20;   // US$: money out of the drawer above this should have a receipt photo
const addD = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
export const lastDays = n => [...Array(n)].map((_, i) => addD(M.today(), i - n + 1));
const fmtD = d => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

// Money in a log line ("$12.50" or "L$1,500"), in US$.
function amountOf(text) {
  const m = String(text || '').match(/(L?)\$\s?([\d,]+(?:\.\d+)?)/);
  if (!m) return 0;
  const v = Number(m[2].replace(/,/g, ''));
  return m[1] ? v / M.rate() : v;
}
const approvedBy = d => (String(d || '').match(/(?:approved )?by ([^·]+)$/) || [])[1]?.trim() || '';
const usdOf = (a, c) => c === 'LRD' ? Number(a) / M.rate() : Number(a);

// Everything risky in these days: [{at, day, who, kind, label, w, usd, detail, by}]
export function watchEvents(D) {
  const st = M.settings(), set = new Set(D), out = [];
  for (const l of S.all('activity_log', l => KIND[l.action] && l.at && set.has(dayKey(l.at, st.dayEnd)))) {
    const K = KIND[l.action];
    out.push({ at: l.at, day: dayKey(l.at, st.dayEnd), who: l.staff_name || '—', kind: K.k, label: K.label, w: K.w, usd: K.k === 'disc' || K.k === 'stock' || K.k === 'item' ? 0 : amountOf(l.detail), detail: l.detail || '', by: approvedBy(l.detail) });
  }
  // short tills: each closed shift, or the day's count when the day had no shifts
  for (const d of D) {
    const sh = S.all('shifts', s => s.closed_at && dayKey(s.closed_at, st.dayEnd) === d);
    if (sh.length) for (const s of sh) {
      const diff = (Number(s.counted_usd) - Number(s.expected_usd)) + (Number(s.counted_lrd) - Number(s.expected_lrd)) / M.rate();
      if (diff < -0.5) out.push({ at: s.closed_at, day: d, who: s.staff_name || '—', kind: 'short', label: 'Till short at the end of the shift', w: 3, usd: -diff, detail: `counted ${usd(s.counted_usd)} + ${lrd(s.counted_lrd)}, should be ${usd(s.expected_usd)} + ${lrd(s.expected_lrd)}`, by: '' });
    } else {
      const m = dayMoney(d), c = m.count;
      if (c && c.counted_usd != null) {
        const diff = (Number(c.counted_usd) - m.expectU) + (Number(c.counted_lrd || 0) - m.expectL) / M.rate();
        if (diff < -0.5) out.push({ at: c.closed_at || c.updated_at || d + 'T23:00:00', day: d, who: c.counted_by || '—', kind: 'short', label: 'Drawer short at the day count', w: 3, usd: -diff, detail: `counted ${usd(c.counted_usd)} + ${lrd(c.counted_lrd || 0)}, should be ${usd(m.expectU)} + ${lrd(m.expectL)}`, by: '' });
      }
    }
  }
  // money out of the drawer above the limit with no receipt photo
  const dOf = e => String(e.day || '').slice(0, 10);
  for (const e of S.all('expenses', e => set.has(dOf(e)) && (!e.paid_from || e.paid_from === 'drawer') && !e.photo && usdOf(e.amount, e.currency) >= BIG_EXPENSE))
    out.push({ at: e.created_at || dOf(e) + 'T12:00:00', day: dOf(e), who: e.given_by || '—', kind: 'nophoto', label: 'Big expense with no receipt photo', w: 1, usd: usdOf(e.amount, e.currency), detail: `${e.description} · ${money(e.amount, e.currency)} · taken by ${e.taken_by || '—'}`, by: '' });
  return out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

// What to look at first: each serious action, and anyone who did the same small thing 3+ times in a day.
export function watchFlags(D, ev = watchEvents(D)) {
  const flags = [];
  for (const e of ev.filter(e => e.w >= 2 || e.kind === 'nophoto'))
    flags.push({ bad: e.w >= 3, who: e.who, day: e.day, text: `${e.who}: ${e.label.toLowerCase()}${e.usd > 0.004 ? ' ' + usd(e.usd) : ''}`, sub: `${fmtD(e.day)} · ${e.detail}` });
  const many = {};
  for (const e of ev.filter(e => e.kind === 'item' || e.kind === 'disc' || e.kind === 'cancel')) { const k = e.who + '|' + e.day + '|' + e.kind; many[k] = (many[k] || 0) + 1; }
  for (const [k, n] of Object.entries(many)) if (n >= 3) {
    const [who, day, kind] = k.split('|');
    flags.push({ bad: false, who, day, text: `${who}: ${kind === 'item' ? 'took ' + n + ' items off bills' : kind === 'cancel' ? 'cancelled ' + n + ' open bills' : 'gave ' + n + ' discounts'} in one day`, sub: fmtD(day) + ' · more than usual: ask why' });
  }
  return flags.sort((a, b) => (b.bad - a.bad) || b.day.localeCompare(a.day));
}

// Per person: how many of each, and the money.
export function byStaff(ev) {
  const P = {};
  for (const e of ev) {
    const p = P[e.who] = P[e.who] || { who: e.who, score: 0, usd: 0 };
    p[e.kind] = p[e.kind] || { n: 0, usd: 0 }; p[e.kind].n++; p[e.kind].usd += e.usd;
    p.score += e.w; if (e.kind !== 'nophoto') p.usd += e.usd;
  }
  return Object.values(P).sort((a, b) => b.score - a.score || b.usd - a.usd);
}
// Sales each person made in the period, to compare.
function salesBy(D) {
  const st = M.settings(), set = new Set(D), out = {};
  for (const o of S.all('orders', o => o.status === 'paid' && o.closed_at && set.has(dayKey(o.closed_at, st.dayEnd)))) { const k = o.server_name || '—'; out[k] = (out[k] || 0) + Number(o.total_usd || 0); }
  return out;
}

let per = 7, who = '';
const PERS = [[1, 'Today'], [7, 'Last 7 days'], [30, 'Last 30 days']];
export function vWatch() {
  const D = lastDays(per), ev = watchEvents(D), fl = watchFlags(D, ev), ppl = byStaff(ev), sales = salesBy(D);
  const tot = k => ev.filter(e => e.kind === k), sum = L => L.reduce((a, e) => a + e.usd, 0);
  const tile = (k, l, showUsd) => { const L = tot(k); return `<div class="card"><small class="mut">${l}</small><div class="big num"${L.length ? ' style="color:var(--flame-d)"' : ''}>${L.length}</div><span class="mut small">${showUsd && L.length ? usd(sum(L)) : L.length ? 'times' : 'none'}</span></div>`; };
  const list = who ? ev.filter(e => e.who === who) : ev;
  return `<div class="page-h"><div><h1>Owner watch</h1><span class="mut small">Only you, the owner, can see this page.</span></div>
      <button class="btn go" style="flex:none" data-act="wt_send">💬 Send to my WhatsApp</button></div>
    <div class="chips" style="margin-bottom:12px">${PERS.map(([n, l]) => `<button class="chip${per === n ? ' on' : ''}" data-act="wt_per" data-v="${n}">${l}</button>`).join('')}</div>
    <div class="cards3" id="wt-tiles" style="margin-bottom:14px;display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px">${tile('void', 'Paid sales cancelled', 1)}${tile('item', 'Items taken off bills')}${tile('disc', 'Discounts given')}${tile('back', 'Money given back', 1)}${tile('short', 'Till short', 1)}${tile('stock', 'Stock written off')}</div>
    <div class="grid2" style="gap:14px;align-items:start">
      <div class="card"><h2>Look at these</h2>
        <div class="list" id="wt-flags">${fl.slice(0, 15).map(f => `<div class="li alert ${f.bad ? 'bad' : 'warn'}"><span class="ai">!</span><div class="grow"><b>${esc(f.text)}</b><br><span class="mut small">${esc(f.sub)}</span></div></div>`).join('') || '<div class="li"><span class="ai ok">✓</span><div class="grow"><b>Nothing to worry about</b><br><span class="mut small">No cancelled sales, short tills or money given back.</span></div></div>'}</div>
        ${fl.length > 15 ? `<p class="mut small">and ${fl.length - 15} more below.</p>` : ''}</div>
      <div class="card"><h2>By staff</h2><p class="mut small" style="margin-top:-6px">Tap a name to see only what they did. Compare with what they sold.</p>
        <div style="overflow-x:auto"><table id="wt-staff"><thead><tr><th>Name</th><th class="n">Sold</th>${COLS.map(([, l]) => `<th class="n">${l}</th>`).join('')}</tr></thead><tbody>${ppl.map(p => `<tr class="${who === p.who ? 'on' : ''}" data-act="wt_who" data-v="${esc(p.who)}" style="cursor:pointer"><td><b>${esc(p.who)}</b></td><td class="n">${usd(sales[p.who] || 0)}</td>${COLS.map(([k]) => `<td class="n">${p[k] ? (k === 'back' || k === 'short' || k === 'void' ? `<span class="tag red">${p[k].n} · ${usd(p[k].usd)}</span>` : p[k].n) : '<span class="mut">–</span>'}</td>`).join('')}</tr>`).join('') || `<tr><td class="mut" colspan="${COLS.length + 2}">Nobody did anything risky.</td></tr>`}</tbody></table></div></div>
    </div>
    <div class="card" style="margin-top:14px"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Everything${who ? ' by ' + esc(who) : ''}</h2>${who ? '<button class="btn sm" data-act="wt_who" data-v="">Show everyone</button>' : ''}</div>
      <table style="margin-top:8px"><tbody>${list.slice(0, 200).map(e => `<tr><td class="mut small" style="white-space:nowrap">${dtm(e.at)}</td><td><b>${esc(e.who)}</b> · ${esc(e.label)}<br><span class="mut small">${esc(e.detail)}</span></td><td class="n">${e.usd > 0.004 ? usd(e.usd) : ''}</td></tr>`).join('') || '<tr><td class="mut">Nothing in these days.</td></tr>'}</tbody></table></div>
    <p class="mut small">Cancelling a paid sale, giving money back and removing an expense always need a manager or owner PIN and a reason. A till is short when the count is less than it should be by more than US$0.50. Expenses over ${usd(BIG_EXPENSE)} should have a photo of the receipt.</p>`;
}
acts.wt_per = el => { per = Number(el.dataset.v); render(); };
acts.wt_who = el => { who = el.dataset.v === who ? '' : el.dataset.v; render(); };

export function watchText(D) {
  const ev = watchEvents(D), fl = watchFlags(D, ev);
  const n = k => ev.filter(e => e.kind === k), s = L => usd(L.reduce((a, e) => a + e.usd, 0));
  const when = D.length === 1 ? fmtD(D[0]) : fmtD(D[0]) + ' – ' + fmtD(D[D.length - 1]);
  return `*${M.bizName()}* · Owner watch · ${when}\n\n` +
    `Paid sales cancelled: ${n('void').length}${n('void').length ? ' (' + s(n('void')) + ')' : ''}\nItems taken off bills: ${n('item').length}\nDiscounts: ${n('disc').length}\n` +
    `Money given back: ${n('back').length}${n('back').length ? ' (' + s(n('back')) + ')' : ''}\nTill short: ${n('short').length}${n('short').length ? ' (' + s(n('short')) + ')' : ''}\n` +
    (fl.length ? `\n⚠️ *Look at these:*\n${fl.slice(0, 10).map(f => '• ' + f.text).join('\n')}` : '\n✓ Nothing to worry about.');
}
acts.wt_send = () => sendMenu({ title: 'Owner watch', phone: M.settings().owner_wa, phoneLabel: "Owner's WhatsApp number", message: watchText(lastDays(per)) });

// For Today and the day summary: what to check, only if this business has Owner watch.
export const watchOn = () => MOD.has('watch');
export const watchSummary = D => watchOn() ? watchFlags(D) : [];
