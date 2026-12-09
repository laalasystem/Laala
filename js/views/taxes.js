// Taxes: the app works out GST (VAT later), PAYE, the quarterly advance (presumptive) tax and the
// yearly income tax from the sales, costs and payslips it already has. It shows the workings, the
// due date and the steps; the owner pays at the bank and marks it paid with the bank slip.
// The rates are settings (Taxes → Tax rates), never fixed here. Always check with the LRA.
import * as S from '../store.js';
import * as M from '../model.js';
import * as Y from '../sync.js';
import { $, esc, usd, lrd, money, nowIso, toast } from '../util.js';
import { A, acts, inputs, render, openModal, closeModal, mhead } from '../ui.js';
import { TAX_DEFAULTS, taxSet, payeUsd, salesTax, taxPart, presPct, monthDays, monthName, addMonths, quarterOf, quarterMonths, dueOf, periodName } from '../tax.js';
import { profitLoss, yearDays } from './books.js';
import { calcPay } from './team.js';
// A photo of the bank slip, made small but not cut: the whole slip stays readable.
function readSlip(file, max = 1000) {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.7)); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Could not read that picture')); };
    img.src = url;
  });
}

const KIND = { gst: 'GST', paye: 'PAYE (tax on staff pay)', nass: 'NASSCORP (social security)', pres: 'Advance tax (presumptive)', cit: 'Yearly income tax' };
const thisMonth = () => M.today().slice(0, 7);
const r0 = v => Math.round(v);
const paidRow = (kind, period) => S.all('tax_payments', x => x.kind === kind && x.period === period && !x.void)[0] || null;
const daysTo = d => Math.round((new Date(d + 'T12:00:00') - new Date(M.today() + 'T12:00:00')) / 86400000);

function gstItem(ym, t, r) {
  const D = monthDays(ym).filter(d => d <= M.today()), p = profitLoss(D), st = salesTax(ym + '-01', t);
  const base = p.sales;
  const amt = taxPart(base, st.pct, t.included);
  return { kind: 'gst', period: ym, months: [ym], name: st.name, title: `${st.name} · ${monthName(ym)}`, amountUsd: amt,
    workings: [['Sales in ' + monthName(ym), usd(base) + ' = ' + lrd(base * r)], [st.name + ' rate', st.pct + '%'],
      [t.included ? 'Your prices include it, so the tax is' : 'Added on top of prices', t.included ? `${lrd(base * r)} × ${st.pct} ÷ ${100 + st.pct}` : `${lrd(base * r)} × ${st.pct}%`]],
    steps: [`Fill the ${st.name} return on the LRA form (or LITAS online) for ${monthName(ym)}: sales ${lrd(base * r)}, tax ${lrd(amt * r)}.`, 'Pay the tax at an LRA-approved bank with your TIN.', 'Keep the bank slip and mark it paid here with a photo.'] };
}
// NASSCORP: the workers' part taken out of pay plus the employer's part, from the paid payslips of the month.
function nassItem(ym, r) {
  const t = taxSet(), rows = S.all('payroll', x => x.period === ym && x.status === 'paid' && (Number(x.nass) || Number(x.nass_er)));
  const emp = rows.reduce((a, x) => a + Number(x.nass || 0), 0), er = rows.reduce((a, x) => a + Number(x.nass_er || 0), 0);
  return { kind: 'nass', period: ym, months: [ym], title: `NASSCORP · ${monthName(ym)}`, amountUsd: emp + er, staff: rows.length,
    workings: rows.length ? [...rows.map(x => [esc(x.staff_name) + ': pay ' + lrd((Number(x.base || 0) + Number(x.commission || 0) + Number(x.bonus || 0)) * r), 'worker ' + lrd(Number(x.nass || 0) * r) + ' + business ' + lrd(Number(x.nass_er || 0) * r)]),
      ['Workers\' part (' + t.nassEmp + '%)', lrd(emp * r)], ['Business part (' + t.nassPen + '% pension + ' + t.nassInj + '% work injury)', lrd(er * r)]] : [['No NASSCORP on payslips this month', '—']],
    steps: [`Fill the NASSCORP monthly contribution form for ${monthName(ym)} with each worker's pay and contribution.`, 'Pay at the NASSCORP office or an approved bank, with your employer number.', 'Keep the receipt and mark it paid here with a photo.'] };
}
function payeItem(ym, r) {
  const people = new Map();
  for (const x of S.all('payroll', x => x.period === ym && x.status === 'paid')) people.set(x.staff_id, { name: x.staff_name, gross: Number(x.base || 0) + Number(x.commission || 0) + Number(x.bonus || 0) });
  for (const s of M.activeStaff()) if (!people.has(s.id) && Number(s.pay_rate) > 0) { const c = calcPay(s, ym), g = c.base + (c.comm || 0) + c.bonus; if (g > 0) people.set(s.id, { name: s.name, gross: g }); }
  const rows = [...people.values()].map(x => ({ ...x, paye: payeUsd(x.gross, r) }));
  const amt = rows.reduce((a, x) => a + x.paye, 0);
  return { kind: 'paye', period: ym, months: [ym], title: `PAYE · ${monthName(ym)}`, amountUsd: amt, staff: rows.length,
    workings: rows.length ? rows.map(x => [esc(x.name) + ': pay ' + lrd(x.gross * r), 'PAYE ' + lrd(x.paye * r)]) : [['No staff pay this month', '—']],
    steps: ['Take the PAYE out of each person\'s pay (switch on “Take PAYE out of pay” in Tax rates and payslips do it for you).', `Fill the PAYE return for ${monthName(ym)} with each person's pay and tax.`, 'Pay at the bank with your TIN and mark it paid here.'] };
}
function presItem(q, t, r) {
  const ms = quarterMonths(q), D = ms.flatMap(m => monthDays(m)).filter(d => d <= M.today()), p = profitLoss(D), pct = presPct(t);
  const turnover = p.net + p.otherTot, amt = turnover * pct / 100;
  return { kind: 'pres', period: q, months: ms, title: `Advance tax · ${periodName('pres', q)}`, amountUsd: amt,
    workings: [['Sales and other income (without GST)', usd(turnover) + ' = ' + lrd(turnover * r)], ['Rate for a ' + (t.size === 'small' ? 'small business (under L$3 million a year)' : 'medium or large business'), pct + '%']],
    steps: ['Fill the presumptive / advance tax return for the quarter.', 'Pay at the bank with your TIN within ' + t.presDays + ' days after the quarter ends.', 'Mark it paid here. It is taken off your yearly income tax.'] };
}
function citItem(y, t, r) {
  const p = profitLoss(yearDays(y)), adv = S.all('tax_payments', x => x.kind === 'pres' && x.period.startsWith(y + '-') && !x.void).reduce((a, x) => a + Number(x.amount) / (x.currency === 'LRD' ? Number(x.rate || r) : 1), 0);
  const tax = Math.max(0, p.profit) * Number(t.cit) / 100, amt = Math.max(0, tax - adv);
  return { kind: 'cit', period: y, months: [], title: `Yearly income tax · ${y}`, amountUsd: amt,
    workings: [['Profit for ' + y + ' (from Books)', usd(p.profit) + ' = ' + lrd(p.profit * r)], ['Income tax ' + t.cit + '%', lrd(tax * r)], ['− Advance tax already paid', lrd(adv * r)]],
    steps: ['File the yearly income tax return with your profit and loss for ' + y + ' (Books → Monthly report helps).', t.size === 'small' ? 'Small businesses on presumptive tax: ask the LRA if your quarterly tax already covers this.' : 'Pay what is left after the advance tax.', 'Mark it paid here with the bank slip.'] };
}

// Every tax the business should pay, newest first.
export function taxItems() {
  if (!S.meta.business && !S.all('orders').length) return [];
  const t = taxSet(), r = M.rate(), tm = thisMonth(), out = [];
  for (let i = 0; i < 6; i++) {
    const ym = addMonths(tm, -i);
    if (t.gstOn) out.push(gstItem(ym, t, r));
    out.push(payeItem(ym, r));
    out.push(nassItem(ym, r));
  }
  let q = quarterOf(tm);
  for (let i = 0; i < 3; i++) { out.push(presItem(q, t, r)); q = quarterOf(addMonths(quarterMonths(q)[0], -1)); }
  const y = Number(tm.slice(0, 4)); out.push(citItem(String(y - 1), t, r));
  for (const x of out) {
    x.due = dueOf(x.kind, x.period, t); x.paid = paidRow(x.kind, x.period); x.amountLrd = r0(x.amountUsd * r);
    x.open = x.kind === 'cit' ? x.period >= tm.slice(0, 4) : x.kind === 'pres' ? quarterMonths(x.period).includes(tm) : x.period === tm;
  }
  return out.filter(x => x.paid || x.amountUsd > 0.004).sort((a, b) => b.due.localeCompare(a.due));
}
// For Today: taxes due within 7 days or late, not paid yet.
export const taxesDue = () => M.isMgr(A.user) ? taxItems().filter(x => !x.paid && !x.open && x.amountUsd > 0.004 && daysTo(x.due) <= 7) : [];

const statusTag = x => x.paid ? `<span class="tag green">Paid ${esc(x.paid.paid_on)}</span>` : x.open ? '<span class="tag">Still adding up</span>'
  : daysTo(x.due) < 0 ? `<span class="tag red">Late ${-daysTo(x.due)} day${daysTo(x.due) === -1 ? '' : 's'}</span>` : daysTo(x.due) <= 14 ? `<span class="tag gold">Due in ${daysTo(x.due)} day${daysTo(x.due) === 1 ? '' : 's'}</span>` : `<span class="tag">Due ${esc(x.due)}</span>`;

let tab = 'due';
export function vTaxes() {
  const st = M.settings(), t = taxSet(), all = taxItems();
  const tabs = `<div class="chips" style="margin-bottom:14px">${[['due', 'To pay'], ['paid', 'Paid'], ['rates', 'Tax rates']].map(([k, l]) => `<button class="chip${tab === k ? ' on' : ''}" data-act="tx_tab" data-v="${k}">${l}</button>`).join('')}</div>`;
  const head = `<div class="page-h"><div><h1>Taxes</h1><span class="mut small">Worked out from your sales and payslips. You pay at the bank.</span></div></div>${tabs}
    ${!st.tin ? '<div class="info" style="margin-bottom:12px">Add your TIN (tax number) in Settings → Business. It prints on receipts, invoices and reports.</div>' : ''}`;
  if (tab === 'rates') return head + vRates(t);
  const list = tab === 'paid' ? all.filter(x => x.paid) : all.filter(x => !x.paid);
  const late = list.filter(x => !x.paid && !x.open && daysTo(x.due) < 0), soon = list.filter(x => !x.paid && !x.open);
  return head + (tab === 'due' ? `<div class="grid2" style="gap:12px;margin-bottom:14px"><div class="card"><span class="td-lab">To pay now</span><div class="num" style="font-size:24px;font-weight:800" id="tx-total">${lrd(soon.reduce((a, x) => a + x.amountLrd, 0))}</div><span class="mut small">${usd(soon.reduce((a, x) => a + x.amountUsd, 0))} · ${soon.length} return${soon.length === 1 ? '' : 's'}</span></div>
      <div class="card"><span class="td-lab">Late</span><div class="num ${late.length ? 'out' : ''}" style="font-size:24px;font-weight:800">${late.length}</div><span class="mut small">Pay late taxes first: the LRA adds penalties.</span></div></div>` : '')
    + `<div class="list">${list.map(x => `<button class="li" data-act="tx_open" data-k="${x.kind}" data-p="${x.period}"><div class="grow"><b>${esc(x.title)}</b> ${statusTag(x)}<br><span class="mut small">${x.open ? 'Period not finished yet · ' : ''}due ${esc(x.due)}</span></div><span style="text-align:right"><b class="num">${lrd(x.paid ? (x.paid.currency === 'LRD' ? x.paid.amount : x.paid.amount * M.rate()) : x.amountLrd)}</b><br><span class="mut small">${usd(x.paid ? (x.paid.currency === 'USD' ? x.paid.amount : x.paid.amount / M.rate()) : x.amountUsd)}</span></span></button>`).join('') || `<p class="empty">${tab === 'paid' ? 'No tax marked paid yet.' : 'Nothing to pay. Taxes show here as you sell.'}</p>`}</div>
    <p class="mut small" style="margin-top:14px">Rates used: ${t.gstOn ? `${salesTax(M.today(), t).name} ${salesTax(M.today(), t).pct}%${t.included ? ' (inside prices)' : ' (on top)'}` : 'no GST'} · advance tax ${presPct(t)}% · income tax ${t.cit}%. ${t.checked ? 'Checked with the LRA on ' + esc(t.checked) + '.' : 'Please check these with the LRA.'}</p>`;
}
acts.tx_tab = el => { tab = el.dataset.v; render(); };
const findItem = (k, p) => taxItems().find(x => x.kind === k && x.period === p);
acts.tx_open = el => {
  const x = findItem(el.dataset.k, el.dataset.p); if (!x) return;
  openModal(`${mhead(esc(x.title))}<p style="margin-top:0">${statusTag(x)} <span class="mut small">due ${esc(x.due)}</span></p>
    <h3>How it is worked out</h3><div class="card tbl-scroll"><table><tbody>${x.workings.map(([a, b]) => `<tr><td>${a}</td><td class="n">${b}</td></tr>`).join('')}
    <tr><td><b>Tax to pay</b></td><td class="n" id="tx-amt"><b>${lrd(x.amountLrd)}</b><br><span class="mut small">${usd(x.amountUsd)}</span></td></tr></tbody></table></div>
    <h3>What to do</h3><ol>${x.steps.map(s => `<li>${s}</li>`).join('')}</ol>
    ${x.paid ? `<div class="info">Paid ${money(x.paid.amount, x.paid.currency)} on ${esc(x.paid.paid_on)}${x.paid.receipt_no ? ' · receipt ' + esc(x.paid.receipt_no) : ''} · by ${esc(x.paid.paid_by || '')}</div>${x.paid.slip ? `<img src="${x.paid.slip}" alt="Bank slip" style="max-width:100%;border-radius:8px;margin-top:8px">` : ''}`
      : x.open ? '<p class="mut small">This period is not finished yet. The figure grows as you sell.</p>' : `<button class="btn go block lg" data-act="tx_pay" data-k="${x.kind}" data-p="${x.period}">Mark paid</button>`}
    <p class="mut small">Figures come from your sales and payslips in this app. Rates are in Taxes → Tax rates. Always check with the LRA.</p>`, { wide: true });
};
let slip = null;
acts.tx_pay = el => {
  const x = findItem(el.dataset.k, el.dataset.p); slip = null;
  openModal(`${mhead('Mark paid · ' + esc(x.title))}<div class="grid2">
    <label class="f">Amount paid<input id="tp-amt" type="number" inputmode="decimal" value="${x.amountLrd}" autofocus></label>
    <label class="f">Currency<select id="tp-cur"><option value="LRD">L$</option><option value="USD">US$</option></select></label>
    <label class="f">Paid on<input id="tp-day" type="date" value="${M.today()}"></label>
    <label class="f">Bank receipt / LRA number<input id="tp-no"></label>
    <label class="f">Paid from<select id="tp-from"><option>Bank</option><option>Cash from the office / safe</option><option>Orange Money</option><option>MTN MoMo</option></select></label>
    <label class="f">Photo of the bank slip<input type="file" accept="image/*" capture="environment" data-in="tx_slip"></label></div>
    <div id="tp-prev"></div><button class="btn go block lg" data-act="tx_paygo" data-k="${x.kind}" data-p="${x.period}">Save</button>`);
};
inputs.tx_slip = async el => {
  const f = el.files && el.files[0]; if (!f) return;
  try { slip = await readSlip(f); $('#tp-prev').innerHTML = `<img src="${slip}" alt="" style="max-width:160px;border-radius:8px;margin-bottom:10px">`; } catch (e) { toast(e.message); }
};
acts.tx_paygo = el => {
  const x = findItem(el.dataset.k, el.dataset.p), a = parseFloat($('#tp-amt').value), no = $('#tp-no').value.trim();
  if (!(a > 0)) return toast('Enter the amount paid');
  if (!no && !slip) return toast('Add the bank receipt number or a photo of the slip');
  S.save('tax_payments', { kind: x.kind, period: x.period, name: x.title, due: x.due, amount: a, currency: $('#tp-cur').value, rate: M.rate(), worked_out_usd: Math.round(x.amountUsd * 100) / 100, paid_on: $('#tp-day').value || M.today(), receipt_no: no || null, method: $('#tp-from').value, slip, paid_by: A.user.name });
  M.log('Marked a tax paid', `${x.title} · ${money(a, $('#tp-cur').value)}${no ? ' · ' + no : ''}`);
  slip = null; closeModal(); render(); toast('Saved');
};

// ---------- Tax rates (settings) ----------
function vRates(t) {
  const owner = (S.meta.account || {}).role === 'owner' || M.isMgr(A.user), dis = owner ? '' : 'disabled';
  const num = (k, l, step = '0.1') => `<label class="f">${l}<input id="tr-${k}" type="number" step="${step}" min="0" value="${esc(t[k])}" ${dis}></label>`;
  const chk = (k, l) => `<label class="f" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="tr-${k}" ${t[k] ? 'checked' : ''} ${dis} style="width:auto"> ${l}</label>`;
  return `<div class="info" style="margin-bottom:12px">These are the LRA rates: GST is 13% since 1 May 2026 (the LRA notice raised it from the old rate), and VAT (reported 18%) replaces GST from 1 January 2027. Check with the LRA and change them here.</div>
    <div class="card"><h2 style="margin-top:0">GST and VAT</h2>
      ${chk('gstOn', 'This business charges GST (or VAT)')}${chk('included', 'My prices already include the tax')}
      <div class="grid2">${num('gst', 'GST %')}${num('vat', 'VAT %')}<label class="f">VAT starts on<input id="tr-vatFrom" type="date" value="${esc(t.vatFrom)}" ${dis}></label></div>
      ${chk('vatOn', 'We are registered for VAT (use VAT from the start date)')}
      <h2>Advance (presumptive) and income tax</h2><div class="grid2">
      <label class="f">Business size<select id="tr-size" ${dis}><option value="small">Small (sales under L$3 million a year)</option><option value="medium" ${t.size !== 'small' ? 'selected' : ''}>Medium or large</option></select></label>
      ${num('presSmall', 'Advance tax, small %')}${num('presMedium', 'Advance tax, medium/large %')}${num('cit', 'Income tax on profit %')}</div>
      <h2>NASSCORP (social security)</h2>${chk('nassOn', 'Take NASSCORP out of staff pay on payslips')}
      <div class="grid2">${num('nassEmp', 'Worker pays % of pay')}${num('nassPen', 'Business adds, pension %')}${num('nassInj', 'Business adds, work injury %')}</div>
      <h2>PAYE (tax on staff pay)</h2>${chk('payeOn', 'Take PAYE out of staff pay on payslips')}
      <label class="f">Yearly pay bands (L$ up to, %) one per line, last line “over” <textarea id="tr-bands" rows="4" ${dis}>${t.bands.map(([a, p]) => (a == null ? 'over' : a) + ', ' + p).join('\n')}</textarea></label>
      <h2>Due dates</h2><div class="grid2">${num('dueDay', 'GST, PAYE and NASSCORP: day of the next month', '1')}${num('presDays', 'Advance tax: days after the quarter', '1')}${num('yearMonths', 'Yearly return: months after the year', '1')}
      <label class="f">Rates checked with the LRA on<input id="tr-checked" type="date" value="${esc(t.checked || '')}" ${dis}></label></div>
      ${owner ? '<div class="row" style="margin-top:12px"><button class="btn" data-act="tr_reset">Back to LRA rates</button><button class="btn pri" data-act="tr_save">Save</button></div>' : '<p class="mut small">Only the owner can change tax rates.</p>'}</div>`;
}
async function saveTax(tax) {
  try { await Y.saveBusinessSettings({ ...M.settings(), tax }); M.log('Changed the tax rates'); toast('Saved'); render(); }
  catch (e) { toast(navigator.onLine ? e.message : 'Connect to the internet to save'); }
}
acts.tr_save = () => {
  const v = id => $('#tr-' + id).value, n = id => Math.max(0, parseFloat(v(id)) || 0), c = id => $('#tr-' + id).checked;
  const bands = v('bands').split('\n').map(l => l.split(',').map(x => x.trim())).filter(x => x[0] && x[1] != null).map(([a, p]) => [/over|^$/i.test(a) ? null : parseFloat(a.replace(/[^\d.]/g, '')), parseFloat(p) || 0]);
  if (!bands.length || bands[bands.length - 1][0] != null) return toast('The last PAYE line must start with “over”');
  saveTax({ gstOn: c('gstOn'), included: c('included'), vatOn: c('vatOn'), gst: n('gst'), vat: n('vat'), vatFrom: v('vatFrom') || TAX_DEFAULTS.vatFrom, size: v('size'),
    presSmall: n('presSmall'), presMedium: n('presMedium'), cit: n('cit'), payeOn: c('payeOn'), bands, nassOn: c('nassOn'), nassEmp: n('nassEmp'), nassPen: n('nassPen'), nassInj: n('nassInj'), dueDay: n('dueDay') || 10, presDays: n('presDays') || 15, yearMonths: n('yearMonths') || 3, checked: v('checked') || '' });
};
acts.tr_reset = () => saveTax({});
