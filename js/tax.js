// Liberia tax rules. Every number here is only a starting value: the owner (or the product
// owner, for all clients) changes them in Taxes → Tax rates when the LRA changes a rate.
// Starting values from the LRA "Taxes and Fees" booklet (Sept 2026), with GST at 13% from 1 May 2026
// (LRA revenue notice PSA/LRA-01/FY 2026). Always check with the LRA.
import * as M from './model.js';

export const TAX_DEFAULTS = {
  gstOn: true,          // the business charges GST (and later VAT)
  gst: 13,              // % on goods, hotels, restaurants and most services (13% since 1 May 2026)
  included: true,       // prices on the menu / shelf already include GST
  vatOn: false,         // switch on once the business is registered for VAT
  vat: 18, vatFrom: '2027-01-01',
  size: 'small',        // small (turnover under L$3 million a year) or medium (medium and large)
  presSmall: 4, presMedium: 2,   // quarterly advance / presumptive tax, % of turnover
  cit: 25,              // income tax on yearly profit, %
  payeOn: false,        // take PAYE out of staff pay on the payslip
  bands: [[70000, 0], [200000, 5], [800000, 15], [null, 25]],   // yearly L$ bands for PAYE
  nassOn: false,        // NASSCORP social security on payslips
  nassEmp: 4,           // % taken out of the worker's pay (pension)
  nassPen: 4,           // % the employer pays on top for the pension
  nassInj: 2,           // % the employer pays on top for work injury
  dueDay: 10,           // GST and PAYE: pay by this day of the next month
  presDays: 15,         // presumptive tax: days after the quarter ends
  yearMonths: 3,        // yearly return: months after the year ends
};
export const taxSet = () => ({ ...TAX_DEFAULTS, ...(M.settings().tax || {}) });

// PAYE on one month's pay (L$): work out the yearly tax on 12 × the month, then ÷ 12.
export function payeLrd(monthLrd, t = taxSet()) {
  const year = Math.max(0, Number(monthLrd) || 0) * 12;
  let tax = 0, low = 0;
  for (const [top, pct] of t.bands) {
    const hi = top == null ? Infinity : Number(top);
    if (year > low) tax += (Math.min(year, hi) - low) * Number(pct) / 100;
    low = hi; if (year <= hi) break;
  }
  return Math.round(tax / 12);
}
export const payeUsd = (grossUsd, r = M.rate()) => payeLrd(grossUsd * r) / r;
// NASSCORP on one month's pay (US$): what comes out of the worker's pay, and what the employer adds.
export function nassUsd(grossUsd, t = taxSet()) {
  if (!t.nassOn) return { emp: 0, er: 0 };
  const g = Math.max(0, Number(grossUsd) || 0), c = v => Math.round(g * (Number(v) || 0)) / 100;
  return { emp: c(t.nassEmp), er: Math.round((c(t.nassPen) + c(t.nassInj)) * 100) / 100 };
}

// GST or VAT in force on a day.
export function salesTax(day, t = taxSet()) {
  if (t.vatOn && day >= t.vatFrom) return { name: 'VAT', pct: Number(t.vat) };
  return { name: 'GST', pct: Number(t.gst) };
}
// The tax part of a sale: inside the price, or on top of it.
export const taxPart = (amount, pct, included) => included ? amount * pct / (100 + pct) : amount * pct / 100;

export const presPct = (t = taxSet()) => Number(t.size === 'small' ? t.presSmall : t.presMedium);

// Periods and due dates
const iso = d => d.toISOString().slice(0, 10);
const addMonths = (ym, n) => { const [y, m] = ym.split('-').map(Number), d = new Date(Date.UTC(y, m - 1 + n, 1)); return iso(d).slice(0, 7); };
export { addMonths };
export const monthDays = ym => { const out = [], d = new Date(ym + '-01T12:00:00Z'); while (iso(d).slice(0, 7) === ym) { out.push(iso(d)); d.setUTCDate(d.getUTCDate() + 1); } return out; };
export const quarterOf = ym => { const [y, m] = ym.split('-').map(Number); return `${y}-Q${Math.ceil(m / 3)}`; };
export const quarterMonths = q => { const [y, n] = q.split('-Q').map(Number); return [1, 2, 3].map(i => `${y}-${String((n - 1) * 3 + i).padStart(2, '0')}`); };
export function dueOf(kind, period, t = taxSet()) {
  const pad = n => String(n).padStart(2, '0');
  if (kind === 'gst' || kind === 'paye' || kind === 'nass') return addMonths(period, 1) + '-' + pad(Math.min(28, Number(t.dueDay) || 10));
  if (kind === 'pres') { const last = quarterMonths(period)[2], d = new Date(addMonths(last, 1) + '-01T12:00:00Z'); d.setUTCDate(d.getUTCDate() + (Number(t.presDays) || 15) - 1); return iso(d); }
  if (kind === 'cit') { const d = new Date(Date.UTC(Number(period) + 1, Number(t.yearMonths) || 3, 0)); return iso(d); }
  return '';
}
export const monthName = ym => new Date(ym + '-01T12:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
export const periodName = (kind, p) => kind === 'pres' ? p.replace('-Q', ' quarter ').replace(/^(\d+) quarter (\d)$/, (x, y, q) => ['First', 'Second', 'Third', 'Fourth'][q - 1] + ' quarter ' + y) : kind === 'cit' ? 'Year ' + p : monthName(p);
