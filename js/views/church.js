// Church or ministry: giving (tithe, offering, thanksgiving, building fund, pledges) with thank-you
// messages, members, attendance at each service, and spending that the pastor approves.
// Giving is saved as payments (with gift_type), so it shows in Money and the cash count.
import * as S from '../store.js';
import * as M from '../model.js';
import { $, esc, usd, lrd, money, nowIso, toast, dayKey } from '../util.js';
import { A, acts, inputs, render, openModal, closeModal, mhead } from '../ui.js';
import { waNumber } from '../send.js';
import { shiftId } from './shifts.js';

export const GIFTS = ['Tithe', 'Offering', 'Thanksgiving', 'Building fund', 'Pledge payment', 'Seed / special', 'Other'];
const METH = ['Cash', 'Orange Money', 'MTN MoMo', 'Bank transfer'];
const cm = (a, c) => c === 'LRD' ? lrd(a) : usd(a);
const fmtD = d => d ? new Date(String(d).length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const r2 = v => Math.round(v * 100) / 100;
const gifts = f => S.all('payments', p => p.gift_type && !p.void && (!f || f(p)));
const sumBy = L => L.reduce((a, p) => { a[p.currency] = (a[p.currency] || 0) + Number(p.amount); return a; }, {});
const both = o => [o.LRD ? lrd(o.LRD) : '', o.USD ? usd(o.USD) : ''].filter(Boolean).join(' + ') || '0';
export const members = () => S.all('church_members', m => m.active !== false).sort((a, b) => a.name.localeCompare(b.name));
const memberByName = n => S.all('church_members', m => m.name.toLowerCase() === String(n || '').trim().toLowerCase())[0] || null;
export const givingToday = () => sumBy(gifts(p => dayKey(p.received_at, M.settings().dayEnd) === M.today()));
const thanks = (who, type, a, c) => `Dear ${who}, thank you for your ${type.toLowerCase()} of ${cm(a, c)} to ${M.bizName()}. God bless you!`;
const msgLinks = (phone, text) => phone ? `<div class="row" style="gap:8px;flex-wrap:wrap"><a class="btn" href="sms:${esc(phone)}?body=${encodeURIComponent(text)}">Thank-you SMS</a><a class="btn" target="_blank" rel="noopener" href="https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}">WhatsApp</a></div>` : '';

// ===================== Giving =====================
let gtab = 'giving', gtype = 'Tithe', gcur = 'LRD';
export function vGiving() {
  const tabs = `<div class="chips" style="margin-bottom:14px">${[['giving', 'Giving'], ['pledges', 'Pledges'], ['spending', 'Spending requests']].map(([k, l]) => `<button class="chip${gtab === k ? ' on' : ''}" data-act="ch_tab" data-v="${k}">${l}${k === 'spending' && pending().length ? ' (' + pending().length + ')' : ''}</button>`).join('')}</div>`;
  const head = `<div class="page-h"><div><h1>Giving</h1><span class="mut small">Tithe, offering, thanksgiving, building fund and pledges</span></div>
    <div class="row" style="flex:none"><button class="btn" data-act="ch_count">Count the offering</button><button class="btn pri" data-act="ch_give">+ Record giving</button></div></div>${tabs}`;
  if (gtab === 'pledges') return head + vPledges();
  if (gtab === 'spending') return head + vSpending();
  const de = M.settings().dayEnd, today = M.today(), month = today.slice(0, 8) + '01';
  const T = gifts(p => dayKey(p.received_at, de) === today).sort((a, b) => b.received_at.localeCompare(a.received_at));
  const Mo = gifts(p => dayKey(p.received_at, de) >= month);
  const byType = {}; for (const p of T) (byType[p.gift_type] = byType[p.gift_type] || []).push(p);
  return head + `<div class="grid2" style="gap:12px;margin-bottom:14px"><div class="card td-sales"><span class="td-lab">Given today</span><div class="td-big num" id="ch-today" style="font-size:30px">${both(sumBy(T))}</div><span class="mut small">${T.length} gift${T.length === 1 ? '' : 's'}</span></div>
      <div class="card"><span class="td-lab">This month</span><div class="num" style="font-size:24px;font-weight:800;margin:6px 0">${both(sumBy(Mo))}</div><span class="mut small">${GIFTS.filter(g => Mo.some(p => p.gift_type === g)).map(g => g + ' ' + both(sumBy(Mo.filter(p => p.gift_type === g)))).join(' · ')}</span></div></div>
    <div class="td-tiles" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));margin-bottom:14px">${Object.entries(byType).map(([k, L]) => `<div class="card tile"><span class="td-lab">${esc(k)}</span><b class="num">${both(sumBy(L))}</b></div>`).join('')}</div>
    <h2 style="margin:0 2px 10px">Today</h2>
    <div class="list">${T.map(p => `<div class="li"><div class="grow"><b>${esc(p.giver || 'Anonymous')}</b> · ${esc(p.gift_type)}<br><span class="mut small">${new Date(p.received_at).toTimeString().slice(0, 5)} · ${esc(p.method)}${p.ref ? ' · ' + esc(p.ref) : ''} · ${esc(p.received_by || '')}</span></div><b class="num">${cm(p.amount, p.currency)}</b></div>`).join('') || '<p class="empty">No giving recorded today.</p>'}</div>`;
}
acts.ch_tab = el => { gtab = el.dataset.v; render(); };
acts.ch_give = el => {
  const pl = el && el.dataset && el.dataset.pledge ? S.get('pledges', el.dataset.pledge) : null;
  if (pl) { gtype = 'Pledge payment'; gcur = pl.currency; }
  openModal(`${mhead('Record giving')}
    <div class="chips" style="margin-bottom:10px;flex-wrap:wrap">${GIFTS.map(g => `<button class="chip${gtype === g ? ' on' : ''}" data-act="ch_type" data-v="${g}">${g}</button>`).join('')}</div>
    <div class="grid2"><label class="f">Member (or leave empty for anonymous)<input id="gv-who" list="gv-ml" autocomplete="off" value="${esc(pl ? pl.name : '')}" autofocus><datalist id="gv-ml">${members().map(m => `<option value="${esc(m.name)}">`).join('')}</datalist></label>
    <label class="f">Phone (for the thank-you)<input id="gv-phone" type="tel"></label>
    <label class="f">Amount<input id="gv-amt" type="number" inputmode="decimal" min="0"></label>
    <label class="f">Currency<select id="gv-cur"><option value="LRD" ${gcur === 'LRD' ? 'selected' : ''}>L$</option><option value="USD" ${gcur === 'USD' ? 'selected' : ''}>US$</option></select></label>
    <label class="f">Given by<select id="gv-m">${METH.map(m => `<option>${m}</option>`).join('')}</select></label><label class="f">Transaction ID (mobile money / bank)<input id="gv-ref"></label></div>
    ${pl ? `<input type="hidden" id="gv-pledge" value="${pl.id}"><div class="info">Payment on the pledge for ${esc(pl.purpose)}: ${cm(pledgePaid(pl), pl.currency)} of ${cm(pl.amount, pl.currency)} paid.</div>` : ''}
    <button class="btn go block lg" data-act="ch_givego">Save</button>`);
};
acts.ch_type = el => { gtype = el.dataset.v; document.querySelectorAll('[data-act=ch_type]').forEach(b => b.classList.toggle('on', b.dataset.v === gtype)); };
acts.ch_givego = () => {
  const who = $('#gv-who').value.trim(), a = parseFloat($('#gv-amt').value), cur = $('#gv-cur').value, m = $('#gv-m').value, ref = $('#gv-ref').value.trim();
  if (!(a > 0)) return toast('Enter the amount');
  if (m !== 'Cash' && ref.length < 3) return toast('Enter the transaction ID');
  const mem = memberByName(who), phone = $('#gv-phone').value.trim() || (mem && mem.phone) || '';
  const pledge = ($('#gv-pledge') || {}).value || (gtype === 'Pledge payment' && mem ? (S.all('pledges', p => p.member_id === mem.id && pledgePaid(p) < Number(p.amount))[0] || {}).id : null) || null;
  gcur = cur;
  S.save('payments', { order_id: null, method: m, currency: cur, amount: a, ref: ref || null, rate: M.rate(), received_by: A.user.name, received_at: nowIso(), receipt_no: M.nextNumber('G'), shift_id: shiftId(), gift_type: gtype, giver: who || null, member_id: mem ? mem.id : null, pledge_id: pledge });
  M.log('Giving recorded', `${gtype} · ${who || 'Anonymous'} · ${cm(a, cur)}`);
  const text = thanks(who || 'friend', gtype, a, cur);
  openModal(`${mhead('Saved · thank you!')}<p>${esc(gtype)} of <b>${cm(a, cur)}</b>${who ? ' from ' + esc(who) : ''} is recorded.</p>${phone ? msgLinks(phone, text) : '<p class="mut small">Add a phone number to the member to send a thank-you message.</p>'}`);
  render();
};
// Counting the loose offering after the service: two counters, both currencies.
acts.ch_count = () => openModal(`${mhead('Count the offering')}<p class="mut" style="margin-top:0">Two people count the loose offering together and write their names.</p>
  <div class="grid2"><label class="f">L$ counted<input id="oc-l" type="number" inputmode="decimal" min="0" autofocus></label><label class="f">US$ counted<input id="oc-u" type="number" inputmode="decimal" min="0"></label>
  <label class="f">Counted by<input id="oc-a" placeholder="First counter"></label><label class="f">and<input id="oc-b" placeholder="Second counter"></label>
  <label class="f">Service<input id="oc-s" value="Sunday service"></label></div><button class="btn go block lg" data-act="ch_countgo">Save offering</button>`);
acts.ch_countgo = () => {
  const l = parseFloat($('#oc-l').value) || 0, u = parseFloat($('#oc-u').value) || 0, a = $('#oc-a').value.trim(), b = $('#oc-b').value.trim();
  if (!l && !u) return toast('Enter what was counted');
  if (!a || !b || a.toLowerCase() === b.toLowerCase()) return toast('Write the names of the two counters');
  const base = { order_id: null, method: 'Cash', rate: M.rate(), received_by: A.user.name, received_at: nowIso(), shift_id: shiftId(), gift_type: 'Offering', giver: null, ref: `${$('#oc-s').value.trim() || 'Service'} · counted by ${a} & ${b}` };
  if (l) S.save('payments', { ...base, currency: 'LRD', amount: l, receipt_no: M.nextNumber('G') });
  if (u) S.save('payments', { ...base, currency: 'USD', amount: u, receipt_no: M.nextNumber('G') });
  M.log('Offering counted', `${both({ LRD: l, USD: u })} · ${a} & ${b}`); closeModal(); render(); toast('Offering saved');
};

// ---------- pledges ----------
const pledgePaid = p => r2(gifts(g => g.pledge_id === p.id).reduce((a, g) => a + (g.currency === p.currency ? Number(g.amount) : (p.currency === 'USD' ? Number(g.amount) / Number(g.rate || M.rate()) : Number(g.amount) * Number(g.rate || M.rate()))), 0));
function vPledges() {
  const P = S.all('pledges').sort((a, b) => (a.due || '').localeCompare(b.due || ''));
  return `<div class="row" style="justify-content:flex-end;margin-bottom:10px"><button class="btn" style="flex:none" data-act="pl_new">+ Pledge</button></div>
    <div class="list">${P.map(p => { const paid = pledgePaid(p), pct = Math.min(100, Math.round(paid / Number(p.amount) * 100)), mem = S.get('church_members', p.member_id) || {}, left = Number(p.amount) - paid;
      const rem = `Dear ${p.name}, thank you for your pledge of ${cm(p.amount, p.currency)} for ${p.purpose} at ${M.bizName()}. Paid so far: ${cm(paid, p.currency)}. Balance: ${cm(Math.max(0, left), p.currency)}. God bless you!`;
      return `<div class="li" style="flex-wrap:wrap"><div class="grow"><b>${esc(p.name)}</b> · ${esc(p.purpose)}<br><span class="mut small">${cm(paid, p.currency)} of ${cm(p.amount, p.currency)} paid${p.due ? ' · by ' + fmtD(p.due) : ''}</span>
        <div class="mbar2" style="margin-top:6px"><i style="width:${pct}%"></i></div></div><b class="num" id="pl-${p.id}">${pct}%</b>
        <div class="row" style="flex:none;gap:6px">${left > 0.005 ? `<button class="btn sm go" data-act="ch_give" data-pledge="${p.id}">Payment</button>` : '<span class="tag green">Fulfilled ✓</span>'}${mem.phone ? `<a class="btn sm" href="sms:${esc(mem.phone)}?body=${encodeURIComponent(rem)}">Reminder SMS</a>` : ''}</div></div>`; }).join('') || '<p class="empty">No pledges yet.</p>'}</div>`;
}
acts.pl_new = () => openModal(`${mhead('New pledge')}
  <div class="grid2"><label class="f">Member<input id="pl-who" list="pl-ml" autocomplete="off" autofocus><datalist id="pl-ml">${members().map(m => `<option value="${esc(m.name)}">`).join('')}</datalist></label><label class="f">For<input id="pl-for" value="Building fund"></label>
  <label class="f">Amount<input id="pl-amt" type="number" inputmode="decimal" min="0"></label><label class="f">Currency<select id="pl-cur"><option value="USD">US$</option><option value="LRD">L$</option></select></label>
  <label class="f">Pay by<input id="pl-due" type="date"></label></div><button class="btn pri block lg" data-act="pl_save">Save pledge</button>`);
acts.pl_save = () => {
  const who = $('#pl-who').value.trim(), a = parseFloat($('#pl-amt').value); if (!who) return toast('Write the member'); if (!(a > 0)) return toast('Enter the amount');
  const mem = memberByName(who);
  S.save('pledges', { member_id: mem ? mem.id : null, name: who, purpose: $('#pl-for').value.trim() || 'Pledge', amount: a, currency: $('#pl-cur').value, due: $('#pl-due').value || null });
  M.log('New pledge', `${who} · ${cm(a, $('#pl-cur').value)}`); closeModal(); gtab = 'pledges'; render();
};

// ---------- spending that the pastor approves ----------
const pending = () => S.all('expense_requests', r => r.status === 'pending');
function vSpending() {
  const R = S.all('expense_requests').sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 40), boss = M.isMgr(A.user);
  return `<div class="row" style="justify-content:space-between;margin-bottom:10px;align-items:center"><span class="mut small">Money leaves the church only after the pastor (owner or manager login) approves it.</span><button class="btn" style="flex:none" data-act="sp_new">+ Ask to spend</button></div>
    <div class="list">${R.map(r => `<div class="li"><div class="grow"><b>${esc(r.description)}</b><br><span class="mut small">asked by ${esc(r.requested_by)} · ${fmtD(r.created_at)}${r.decided_by ? ' · ' + (r.status === 'approved' ? 'approved' : 'refused') + ' by ' + esc(r.decided_by) : ''}</span></div><b class="num">${cm(r.amount, r.currency)}</b>
      ${r.status === 'pending' ? (boss ? `<button class="btn sm go" data-act="sp_ok" data-id="${r.id}">Approve</button><button class="btn sm ghost" data-act="sp_no" data-id="${r.id}">Refuse</button>` : '<span class="tag gold">waiting</span>') : `<span class="tag ${r.status === 'approved' ? 'green' : 'red'}">${r.status}</span>`}</div>`).join('') || '<p class="empty">No requests.</p>'}</div>`;
}
acts.sp_new = () => openModal(`${mhead('Ask to spend money')}
  <div class="grid2"><label class="f">What for<input id="sp-d" placeholder="Generator fuel, choir uniforms…" autofocus></label><label class="f">Amount<input id="sp-a" type="number" inputmode="decimal" min="0"></label>
  <label class="f">Currency<select id="sp-c"><option value="LRD">L$</option><option value="USD">US$</option></select></label></div><button class="btn pri block lg" data-act="sp_save">Send to the pastor</button>`);
acts.sp_save = () => {
  const d = $('#sp-d').value.trim(), a = parseFloat($('#sp-a').value); if (!d) return toast('Write what it is for'); if (!(a > 0)) return toast('Enter the amount');
  S.save('expense_requests', { description: d, amount: a, currency: $('#sp-c').value, requested_by: A.user.name, status: 'pending' });
  M.log('Asked to spend', `${d} · ${cm(a, $('#sp-c').value)}`); closeModal(); gtab = 'spending'; render(); toast('Sent for approval');
};
acts.sp_ok = el => {
  if (!M.isMgr(A.user)) return;
  const r = S.get('expense_requests', el.dataset.id);
  Object.assign(r, { status: 'approved', decided_by: A.user.name, decided_at: nowIso() }); S.save('expense_requests', r);
  S.save('expenses', { day: M.today(), description: r.description + ' (approved by ' + A.user.name + ')', amount: r.amount, currency: r.currency, taken_by: r.requested_by, given_by: A.user.name, shift_id: shiftId() });
  M.log('Approved spending', `${r.description} · ${cm(r.amount, r.currency)}`); render(); toast('Approved and written as money out');
};
acts.sp_no = el => {
  if (!M.isMgr(A.user)) return;
  const r = S.get('expense_requests', el.dataset.id);
  Object.assign(r, { status: 'refused', decided_by: A.user.name, decided_at: nowIso() }); S.save('expense_requests', r);
  M.log('Refused spending', `${r.description} · ${cm(r.amount, r.currency)}`); render();
};

// ===================== Members =====================
let mq = '';
export function vMembers() {
  const ql = mq.toLowerCase(), L = members().filter(m => !ql || m.name.toLowerCase().includes(ql) || String(m.phone || '').includes(mq) || String(m.grp || '').toLowerCase().includes(ql));
  const year = new Date().getFullYear() + '';
  return `<div class="page-h"><div><h1>Members</h1><span class="mut small">${members().length} members</span></div><button class="btn pri" data-act="mb_edit" data-id="">+ Member</button></div>
    <input type="search" placeholder="Search name, phone or group" value="${esc(mq)}" data-in="mb_q" style="margin-bottom:10px">
    <div class="list">${L.map(m => `<button class="li" data-act="mb_open" data-id="${m.id}"><div class="grow"><b>${esc(m.name)}</b>${m.grp ? ' · ' + esc(m.grp) : ''}<br><span class="mut small">${esc(m.phone || 'no phone')}${m.birthday ? ' · birthday ' + esc(m.birthday.slice(5)) : ''}</span></div><span class="mut small">${both(sumBy(gifts(p => p.member_id === m.id && p.received_at.slice(0, 4) === year)))} this year</span></button>`).join('') || '<p class="empty">No members yet.</p>'}</div>`;
}
inputs.mb_q = el => { mq = el.value; render(); const i = document.querySelector('[data-in=mb_q]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } };
acts.mb_edit = el => {
  const m = el.dataset.id ? S.get('church_members', el.dataset.id) : null;
  openModal(`${mhead(m ? 'Edit ' + esc(m.name) : 'New member')}
    <div class="grid2"><label class="f">Full name<input id="mb-name" value="${esc(m ? m.name : '')}" autofocus></label><label class="f">Phone<input id="mb-phone" type="tel" value="${esc(m ? m.phone || '' : '')}"></label>
    <label class="f">Group or ministry<input id="mb-grp" value="${esc(m ? m.grp || '' : '')}" placeholder="Choir, Youth, Women's fellowship…"></label><label class="f">Birthday<input id="mb-bday" type="date" value="${esc(m ? m.birthday || '' : '')}"></label>
    <label class="f">Address<input id="mb-addr" value="${esc(m ? m.address || '' : '')}"></label></div>
    <button class="btn pri block lg" data-act="mb_save" data-id="${m ? m.id : ''}">Save</button>`);
};
acts.mb_save = el => {
  const m = el.dataset.id ? S.get('church_members', el.dataset.id) : null, name = $('#mb-name').value.trim(); if (!name) return toast('Write the name');
  if (!m && memberByName(name)) return toast(name + ' is already a member');
  S.save('church_members', Object.assign(m || { active: true, joined: M.today() }, { name, phone: $('#mb-phone').value.trim() || null, grp: $('#mb-grp').value.trim() || null, birthday: $('#mb-bday').value || null, address: $('#mb-addr').value.trim() || null }));
  M.log(m ? 'Changed a member' : 'New member', name); closeModal(); render();
};
// A member's giving for the year: for their records (tithe card).
acts.mb_open = el => {
  const m = S.get('church_members', el.dataset.id), year = new Date().getFullYear() + '', G = gifts(p => p.member_id === m.id && p.received_at.slice(0, 4) === year).sort((a, b) => a.received_at.localeCompare(b.received_at));
  const by = {}; for (const p of G) (by[p.gift_type] = by[p.gift_type] || []).push(p);
  const text = `Dear ${m.name}, your giving to ${M.bizName()} in ${year}: ` + Object.entries(by).map(([k, L]) => `${k} ${both(sumBy(L))}`).join(', ') + '. Thank you and God bless you!';
  openModal(`${mhead(esc(m.name))}<p class="mut" style="margin-top:0">${esc(m.grp || '')}${m.phone ? ' · ' + esc(m.phone) : ''}${m.joined ? ' · member since ' + fmtD(m.joined) : ''}</p>
    <h3>Giving in ${year}</h3><table class="small" style="margin-bottom:10px"><tbody>${Object.entries(by).map(([k, L]) => `<tr><td>${esc(k)}</td><td class="n">${L.length}×</td><td class="n"><b>${both(sumBy(L))}</b></td></tr>`).join('') || '<tr><td class="mut">Nothing yet this year.</td></tr>'}</tbody></table>
    ${G.length ? msgLinks(m.phone, text) : ''}<button class="btn" style="margin-top:10px" data-act="mb_edit" data-id="${m.id}">Edit details</button>`);
};

// ===================== Attendance =====================
export function vServices() {
  const L = S.all('services').sort((a, b) => b.day.localeCompare(a.day) || b.created_at.localeCompare(a.created_at)).slice(0, 20), max = Math.max(1, ...L.map(s => Number(s.total)));
  return `<div class="page-h"><div><h1>Attendance</h1><span class="mut small">How many came to each service</span></div><button class="btn pri" data-act="sv_new">+ Record a service</button></div>
    <div class="list">${L.map(s => `<div class="li"><div class="grow"><b>${esc(s.name)}</b> · ${fmtD(s.day)}<br><span class="mut small">Men ${s.men} · Women ${s.women} · Children ${s.children} · Visitors ${s.visitors}</span><div class="mbar2" style="margin-top:6px"><i style="width:${Math.round(Number(s.total) / max * 100)}%"></i></div></div><b class="num" style="font-size:20px">${s.total}</b></div>`).join('') || '<p class="empty">No services recorded yet.</p>'}</div>`;
}
acts.sv_new = () => openModal(`${mhead('Record a service')}
  <div class="grid2"><label class="f">Service<input id="sv-n" value="Sunday service"></label><label class="f">Day<input id="sv-d" type="date" value="${M.today()}"></label>
  ${['men', 'women', 'children', 'visitors'].map((k, i) => `<label class="f">${k[0].toUpperCase() + k.slice(1)}<input id="sv-${k}" type="number" inputmode="numeric" min="0" ${i ? '' : 'autofocus'}></label>`).join('')}</div>
  <button class="btn pri block lg" data-act="sv_save">Save</button>`);
acts.sv_save = () => {
  const n = k => Math.max(0, parseInt($('#sv-' + k).value) || 0), row = { name: $('#sv-n').value.trim() || 'Service', day: $('#sv-d').value || M.today(), men: n('men'), women: n('women'), children: n('children'), visitors: n('visitors') };
  row.total = row.men + row.women + row.children + row.visitors; if (!row.total) return toast('Enter how many came');
  S.save('services', row); M.log('Attendance', `${row.name} · ${row.total}`); closeModal(); render();
};
