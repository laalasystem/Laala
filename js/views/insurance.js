// Pharmacy insurance claims: at the till a sale (or part of it) is charged to an insurance company
// with the patient's card number. Here the pharmacy sees what each company owes, prints the claim
// sheet (patients, card numbers, medicines, prescriptions) and marks the claim paid when money arrives.
import * as S from '../store.js';
import * as M from '../model.js';
import { $, esc, usd, money, nowIso, toast, dtm } from '../util.js';
import { A, acts, render, openModal, closeModal, mhead } from '../ui.js';

const fmtD = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
// Insurance payments not yet put on a claim sheet, by company.
const unclaimed = () => S.all('payments', p => p.method === 'Insurance' && !p.void && !p.claim_id);
export const insurers = () => [...new Set(S.all('payments', p => p.method === 'Insurance' && p.insurer).map(p => p.insurer))].sort();
export function insuranceOwed() {
  const a = unclaimed().reduce((s, p) => s + M.payUsd(p), 0);
  const b = S.all('claims', c => c.status === 'sent').reduce((s, c) => s + Number(c.amount_usd), 0);
  return a + b;
}

export function vClaims() {
  const by = {};
  for (const p of unclaimed()) { const k = p.insurer || 'Unknown'; (by[k] = by[k] || []).push(p); }
  const sent = S.all('claims', c => c.status === 'sent').sort((a, b) => a.sent_at.localeCompare(b.sent_at));
  const paid = S.all('claims', c => c.status === 'paid').sort((a, b) => b.paid_at.localeCompare(a.paid_at)).slice(0, 20);
  return `<div class="page-h"><div><h1>Insurance claims</h1></div></div>
    <div class="card td-sales" style="margin-bottom:16px"><span class="td-lab">Insurance money owed to you</span><div class="td-big num">${M.showMain(insuranceOwed())}</div><span class="mut small">${Object.keys(by).length + new Set(sent.map(c => c.insurer)).size} compan${Object.keys(by).length + sent.length === 1 ? 'y' : 'ies'}</span></div>
    <h2 style="margin:0 2px 10px">Not claimed yet</h2>
    <div class="list">${Object.entries(by).map(([k, L]) => `<div class="li"><div class="grow"><b>${esc(k)}</b><br><span class="mut small">${new Set(L.map(p => p.patient || p.ref)).size} patients · ${L.length} sales · since ${fmtD(L.map(p => p.received_at).sort()[0])}</span></div>
      <b class="num">${usd(L.reduce((a, p) => a + M.payUsd(p), 0))}</b><button class="btn sm pri" data-act="cl_make" data-v="${esc(k)}">Make claim sheet</button></div>`).join('') || '<p class="empty">Nothing waiting. Sales paid by insurance card show here.</p>'}</div>
    <h2 style="margin:20px 2px 10px">Sent, waiting for payment</h2>
    <div class="list">${sent.map(c => `<div class="li"><div class="grow"><b>${esc(c.insurer)}</b> · ${esc(c.number)}<br><span class="mut small">${c.patients} patient${c.patients === 1 ? "" : "s"} · sheet sent ${fmtD(c.sent_at)}</span></div>
      <b class="num">${usd(c.amount_usd)}</b><button class="btn sm" data-act="cl_sheet" data-id="${c.id}">Sheet</button><button class="btn sm go" data-act="cl_paid" data-id="${c.id}">Mark as paid</button></div>`).join('') || '<p class="empty">No claims waiting.</p>'}</div>
    ${paid.length ? `<h2 style="margin:20px 2px 10px">Paid</h2><div class="list">${paid.map(c => `<div class="li"><div class="grow">${esc(c.insurer)} · ${esc(c.number)}<br><span class="mut small">paid ${fmtD(c.paid_at)}${Math.abs(Number(c.paid_usd) - Number(c.amount_usd)) > 0.01 ? ' · received ' + usd(c.paid_usd) + ' of ' + usd(c.amount_usd) : ''}</span></div><span class="tag green">Paid ✓</span></div>`).join('')}</div>` : ''}
    <p class="mut small" style="margin-top:14px">The claim sheet lists each patient, their card number, the medicines and the prescription, ready to print or save as PDF and email.</p>`;
}
acts.cl_make = el => {
  const k = el.dataset.v, L = unclaimed().filter(p => (p.insurer || 'Unknown') === k);
  if (!L.length) return;
  const c = S.save('claims', { number: M.nextNumber('CL'), insurer: k, amount_usd: Math.round(L.reduce((a, p) => a + M.payUsd(p), 0) * 100) / 100, patients: new Set(L.map(p => p.patient || p.ref)).size, status: 'sent', sent_at: nowIso() });
  for (const p of L) { p.claim_id = c.id; S.save('payments', p); }
  M.log('Made an insurance claim', `${c.number} · ${k} · ${usd(c.amount_usd)}`);
  render(); sheet(c);
};
acts.cl_sheet = el => sheet(S.get('claims', el.dataset.id));
// The printable claim sheet.
function sheet(c) {
  const L = S.all('payments', p => p.claim_id === c.id).sort((a, b) => a.received_at.localeCompare(b.received_at)), st = M.settings();
  const rows = L.map(p => {
    const o = S.get('orders', p.order_id) || {}, lines = o.id ? M.orderLines(o.id).filter(l => !l.void) : [];
    const rx = (o.rx || []).map(r => `${r.doctor}${r.ref ? ' (' + r.ref + ')' : ''}`).join(', ');
    return `<tr><td>${fmtD(p.received_at)}<br>${esc(p.receipt_no || '')}</td><td>${esc(p.patient || '')}</td><td>${esc(p.ref || '')}</td><td>${lines.map(l => esc(l.qty + ' × ' + l.name)).join('<br>')}</td><td>${esc(rx)}</td><td style="text-align:right">${money(p.amount, p.currency)}</td></tr>`;
  }).join('');
  const w = window.open('', '_blank'); if (!w) return toast('Allow pop-ups to see the claim sheet');
  w.document.write(`<!doctype html><title>Claim ${esc(c.number)}</title><style>body{font:13px "Plus Jakarta Sans",Arial,sans-serif;margin:14mm;color:#14201B}h1{font-size:20px;margin:0}table{width:100%;border-collapse:collapse;margin-top:14px}th,td{border-bottom:1px solid #ddd;padding:6px;text-align:left;vertical-align:top}th{font-size:11px;color:#555}.tot{font-size:16px;font-weight:800;text-align:right;margin-top:12px}</style>
    <h1>${esc(M.bizName())}</h1><div>${esc(st.address || '')} ${st.phone ? '· Tel ' + esc(st.phone) : ''} ${st.tin ? '· TIN ' + esc(st.tin) : ''}</div>
    <h2 style="margin-top:18px">Insurance claim ${esc(c.number)} · ${esc(c.insurer)}</h2><div>Date ${fmtD(c.sent_at)} · ${c.patients} patients · ${L.length} sales</div>
    <table><thead><tr><th>Date / receipt</th><th>Patient</th><th>Card number</th><th>Medicines</th><th>Prescribed by</th><th style="text-align:right">Amount</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="tot">Total claimed: ${usd(c.amount_usd)}</div>${st.bank ? `<p>Pay to: ${esc(st.bank)}</p>` : ''}<script>setTimeout(()=>print(),300)<\/script>`);
  w.document.close();
}
acts.cl_paid = el => {
  const c = S.get('claims', el.dataset.id);
  openModal(`${mhead('Payment from ' + esc(c.insurer))}
    <div class="grid2"><label class="f">Amount received (US$)<input id="cl-amt" type="number" inputmode="decimal" value="${c.amount_usd}" autofocus></label>
    <label class="f">How it came<select id="cl-m"><option>Bank transfer</option><option>Cheque</option><option>Cash</option><option>Orange Money</option><option>MTN MoMo</option></select></label>
    <label class="f">Reference (cheque or transfer number)<input id="cl-ref"></label></div>
    <button class="btn go block lg" data-act="cl_paygo" data-id="${c.id}">Save payment</button>`);
};
acts.cl_paygo = el => {
  const c = S.get('claims', el.dataset.id), a = parseFloat($('#cl-amt').value);
  if (!(a > 0)) return toast('Enter the amount received');
  S.save('payments', { method: $('#cl-m').value, currency: 'USD', amount: a, ref: ($('#cl-ref').value.trim() || 'Claim') + ' · ' + c.number, rate: M.rate(), received_by: A.user.name, received_at: nowIso(), receipt_no: c.number, insurer: c.insurer, claim_id: c.id });
  Object.assign(c, { status: 'paid', paid_at: nowIso(), paid_usd: a }); S.save('claims', c);
  M.log('Insurance claim paid', `${c.number} · ${c.insurer} · ${usd(a)}`);
  closeModal(); render(); toast('Claim marked as paid');
};
