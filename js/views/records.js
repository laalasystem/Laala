// Settings → Your records (owner only): download everything as Excel or as a full backup,
// see which Terms of use were accepted, and ask for the business and its records to be deleted.
import * as S from '../store.js';
import * as M from '../model.js';
import * as Y from '../sync.js';
import { APP, TERMS_VERSION } from '../config.js';
import { esc, dtm, toast, $ } from '../util.js';
import { A, acts, render, openModal, closeModal, mhead } from '../ui.js';

const NAMES = { staff: 'Staff', devices: 'Devices', customers: 'Customers', suppliers: 'Suppliers', categories: 'Groups', menu_items: 'Items and prices',
  floor_tables: 'Tables', orders: 'Sales', order_items: 'Sale lines', payments: 'Payments', kitchen_tickets: 'Kitchen tickets', reservations: 'Bookings',
  rooms: 'Rooms', stays: 'Guest stays', documents: 'Invoices and quotes', expenses: 'Money out', cash_counts: 'Cash counts', rates: 'Exchange rates',
  stock_items: 'Stock', stock_moves: 'Stock moves', attendance: 'Clock in and out', activity_log: 'Activity log', events: 'Events', rewards: 'Rewards',
  club_messages: 'Club messages', feedback: 'Feedback', promos: 'Promotions', shifts: 'Shifts', purchases: 'Purchases', payroll: 'Staff pay',
  staff_money: 'Staff advances', rota: 'Rota', tailoring_jobs: 'Tailoring', claims: 'Insurance claims', empties: 'Empties', night_counts: 'Night counts', momo_checks: 'Mobile money checks', stock_checks: 'Stock checks',
  appointments: 'Appointments', serials: 'Serial numbers', repairs: 'Repairs', momo_tx: 'Mobile money', deliveries: 'Deliveries',
  production_runs: 'Production', rental_items: 'Rental items', rentals: 'Rentals', church_members: 'Members', pledges: 'Pledges', services: 'Services',
  expense_requests: 'Spending requests', bills: 'Bills', tax_payments: 'Tax payments' };
const SKIP = new Set(['business_id', 'pin_hash', 'pin_salt', 'deleted']);
const TECH = ['id', 'created_at', 'updated_at', 'created_by', 'device'];
const ORDER = ['menu_items', 'stock_items', 'customers', 'orders', 'order_items', 'payments', 'expenses', 'staff'];
const isOwner = () => (S.meta.account || {}).role === 'owner' && A.user && A.user.role === 'owner';
export const termsOk = () => !S.meta.business || S.meta.business.terms_version === TERMS_VERSION;

// Every list the business has, as rows for a spreadsheet.
export async function recordsSheets() {
  const { TABLES } = await import('../sync.js');
  const b = S.meta.business || {};
  const about = [['About this file', ''], ['Business', M.bizName()], ['Downloaded', new Date().toLocaleString()], ['By', (A.user || {}).name || ''], ['App', APP.name]];
  const sheets = [{ name: 'About', rows: about }];
  const list = [...ORDER, ...TABLES.filter(t => !ORDER.includes(t))].filter(t => TABLES.includes(t));
  for (const t of list) {
    const recs = S.all(t); if (!recs.length) continue;
    let cols = []; recs.forEach(r => Object.keys(r).forEach(k => { if (!SKIP.has(k) && !k.startsWith('_') && !cols.includes(k)) cols.push(k); }));
    cols = [...cols.filter(c => !TECH.includes(c)), ...TECH.filter(c => cols.includes(c))];   // the useful columns first
    const val = v => typeof v === 'string' && v.startsWith('data:') ? '(photo)' : v;
    sheets.push({ name: NAMES[t] || t, rows: [cols, ...recs.map(r => cols.map(c => val(r[c])))] });
  }
  about.push(['Lists', sheets.length - 1]); about.push(['Records', sheets.slice(1).reduce((s, x) => s + x.rows.length - 1, 0)]);
  if (b.terms_at) about.push(['Terms accepted', `version ${b.terms_version}, ${new Date(b.terms_at).toLocaleString()}`]);
  return sheets;
}
export async function recordsXlsx() {
  const { xlsx } = await import('../xlsx.js'); const { saveBlob } = await import('../print.js');
  const sheets = await recordsSheets();
  const data = xlsx(sheets);
  await saveBlob(new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `${M.bizName()} records ${M.today()}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  M.log('Downloaded all records (Excel)', sheets.length - 1 + ' lists');
}

const termsLinks = `<a href="terms.html" target="_blank" rel="noopener">Terms of use</a> and <a href="privacy.html" target="_blank" rel="noopener">Privacy note</a>`;

export function recordsCard() {
  if (!isOwner()) return '';
  const b = S.meta.business || {}, req = S.meta.delRequest;
  return `<div class="card" id="rec-card" style="max-width:720px;margin-top:16px"><h2>Your records</h2>
    <p class="mut small">Your records belong to you. Download them at any time, also when the licence has ended.</p>
    <div class="row" style="flex-wrap:wrap;gap:8px"><button class="btn go" data-act="rec_xlsx">Download everything (Excel)</button><button class="btn" data-act="bk_dl">Full backup file</button></div>
    <h3 style="margin-top:16px">Terms of use</h3>
    ${termsOk() && b.terms_at ? `<p class="small" id="rec-terms">You accepted the ${termsLinks} (version ${esc(b.terms_version)}) on <b>${dtm(b.terms_at)}</b>${b.terms_by ? ' as ' + esc(b.terms_by) : ''}.</p>`
      : `<p class="small" id="rec-terms">Please read the ${termsLinks}${b.terms_version ? ' (they have changed since you accepted them)' : ''}.</p>
         <button class="btn pri" data-act="rec_accept">I have read them and accept</button>`}
    <h3 style="margin-top:16px">Close the business</h3>
    ${req ? `<div class="warnbox" id="rec-req">You asked on ${dtm(req.created_at)} for this business and all its records to be deleted. ${esc(APP.name)} will contact you before deleting anything.</div>
        <button class="btn" data-act="rec_keep">Cancel the request, keep my records</button>`
      : `<p class="mut small">You can ask us to delete this business and all its records. This cannot be undone, so download them first.</p>
        <button class="btn danger" data-act="rec_del">Ask to delete the business and records</button>`}
  </div>`;
}

acts.rec_xlsx = async () => { try { await recordsXlsx(); toast('Records downloaded'); } catch (e) { toast(e.message || String(e)); } };
acts.rec_accept = async () => {
  if (!navigator.onLine) return toast('This needs internet.');
  try {
    const at = await Y.rpc('accept_terms', { p_version: TERMS_VERSION });
    await S.setMeta('business', { ...S.meta.business, terms_version: TERMS_VERSION, terms_at: at, terms_by: (S.meta.account || {}).email || '' });
    M.log('Accepted the Terms of use', TERMS_VERSION); toast('Thank you'); render();
  } catch (e) { toast(e.message || String(e)); }
};
acts.rec_del = () => openModal(`${mhead('Delete the business and records?')}
  <p>We will delete <b>${esc(M.bizName())}</b> and everything in it: sales, stock, customers, staff and reports. Logins stop working. <b>This cannot be undone.</b></p>
  <p class="mut small">Download your records first. ${esc(APP.name)} will contact you to confirm before deleting.</p>
  <label class="f">Why are you leaving? (optional)<textarea id="rec-why" rows="2"></textarea></label>
  <label class="f">Type <b>DELETE</b> to confirm<input id="rec-confirm" autocomplete="off"></label>
  <div class="row"><button class="btn" data-act="mclose">Keep my business</button><button class="btn danger" data-act="rec_send">Ask to delete</button></div>`);
acts.rec_send = async () => {
  if ($('#rec-confirm').value.trim().toUpperCase() !== 'DELETE') return toast('Type DELETE to confirm');
  if (!navigator.onLine) return toast('This needs internet.');
  try {
    await Y.rpc('request_deletion', { p_note: $('#rec-why').value.trim() });
    await Y.myRequests(); M.log('Asked to delete the business');
    closeModal(); toast('Request sent. We will contact you.'); render();
  } catch (e) { toast(e.message || String(e)); }
};
acts.rec_keep = async () => {
  try { await Y.rpc('cancel_deletion'); await S.setMeta('delRequest', null); M.log('Cancelled the delete request'); toast('Your records are kept'); render(); }
  catch (e) { toast(e.message || String(e)); }
};
