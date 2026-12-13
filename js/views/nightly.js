// The day's summary for the owner, every night: at the time set in Settings (Receipts and reports),
// every till shows a reminder until someone sends it. One tap opens WhatsApp with the summary
// written out and the owner's number filled in. Free: it uses the staff's own WhatsApp.
import * as S from '../store.js';
import * as M from '../model.js';
import { dayKey } from '../util.js';
import { A, acts } from '../ui.js';
import { sendReport, summarySent } from './dash.js';

const mins = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
// The business day the reminder is about, or null when nothing is due on this device now.
export function summaryDue(now = new Date()) {
  const u = A.user, st = M.settings(), at = mins(st.nightAt);
  if (!u || at == null || !['owner', 'manager', 'cashier'].includes(u.role)) return null;
  const day = M.today(), cal = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  // after midnight but before the business day ends, it is still the same business day
  if (cal === day && nowMin < at) return null;
  if (summarySent(day)) return null;
  // a day with no sales and no money in has nothing to report
  const de = st.dayEnd; if (!S.all('payments', p => !p.void && p.received_at && dayKey(p.received_at, de) === day).length) return null;
  return day;
}
export function nightBar() {
  // shown on Today and Money only, so it does not take space on every screen
  if (!['today', 'money', 'dash'].includes(A.view)) return '';
  const day = summaryDue(); if (!day) return '';
  const to = M.settings().owner_wa;
  return `<div class="offbar nightbar" role="status"><span aria-hidden="true" style="font-size:18px">🌙</span><span class="grow"><b>Send today's summary</b> to ${A.user.role === 'owner' ? 'yourself' : 'the owner'}${to ? '' : '<br><span class="small">Add the owner\'s WhatsApp in Settings.</span>'}</span><button class="btn sm go" data-act="nt_send">Send summary</button></div>`;
}
acts.nt_send = () => { const d = summaryDue() || M.today(); sendReport([d]); };
