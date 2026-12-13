// One "Send" window for every document: WhatsApp message, PDF to WhatsApp (or any app), save PDF, print.
import * as M from './model.js';
import { $, esc, toast } from './util.js';
import { acts, openModal, mhead } from './ui.js';
import { capturePdf, downloadBlob } from './print.js';
import { waDigits } from './country.js';

// Phone numbers for WhatsApp need the country code, no + or spaces (Liberia: 0777 123 456 → 231777123456).
export const waNumber = phone => waDigits(phone);

let job = null;
/**
 * opts: { title, message (text for WhatsApp), makePdf: async () => (calls a PDF maker), print: () => void (optional),
 *         phone, phoneLabel }
 */
export function sendMenu(opts) {
  job = opts; job.size = job.size || 'a4';
  const canShareFiles = !!(navigator.canShare && window.File && navigator.canShare({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] }));
  openModal(`${mhead(esc(opts.title))}
    <label class="f">${esc(opts.phoneLabel || "Customer's WhatsApp number")}<input id="sd-ph" type="tel" inputmode="tel" value="${esc(opts.phone || '')}" placeholder="0777 123 456 (leave empty to choose in WhatsApp)"></label>
    <div class="grid2" style="gap:10px">
      ${opts.makeImage ? '<button class="btn go lg" data-act="sd_img">🖼 Send card picture</button>' : ''}
      <button class="btn go lg" data-act="sd_wa">💬 WhatsApp message</button>
      ${opts.sms ? '<button class="btn lg" data-act="sd_sms">✉ Send by SMS</button>' : ''}
      ${opts.makePdfSlip ? `<div class="chips" style="grid-column:1/-1"><span class="mut small" style="align-self:center">PDF style:</span><button class="chip${job.size !== 'slip' ? ' on' : ''}" data-act="sd_size" data-v="a4">A4 page with letterhead</button><button class="chip${job.size === 'slip' ? ' on' : ''}" data-act="sd_size" data-v="slip">Small till slip</button></div>` : ''}
      ${opts.makePdf ? `<button class="btn go lg" data-act="sd_wapdf">📄 Send PDF${canShareFiles ? ' (WhatsApp…)' : ''}</button>` : '<span></span>'}
      ${opts.makePdf ? '<button class="btn" data-act="sd_save">⬇ Save as PDF</button>' : '<span></span>'}
      <button class="btn" data-act="sd_print">🖨 Print</button></div>
    <p class="mut small" style="margin-top:12px">${canShareFiles ? '“Send PDF” opens your phone’s share list: choose WhatsApp, then the customer.' : 'On this device the PDF is saved first; in WhatsApp tap 📎 to attach it.'} “WhatsApp message” sends the details as text.</p>`);
}
const phone = () => waNumber(($('#sd-ph') || {}).value);
const waUrl = text => `https://wa.me/${phone()}?text=${encodeURIComponent(text)}`;
async function makeFile() {
  const r = await capturePdf(job.size === 'slip' && job.makePdfSlip ? job.makePdfSlip : job.makePdf);
  if (!r) throw new Error('Could not make the PDF');
  return new File([r.blob], r.filename, { type: 'application/pdf' });
}
acts.sd_size = el => { const ph = ($('#sd-ph') || {}).value; job.size = el.dataset.v; job.phone = ph; sendMenu(job); };
// SMS has no bold text: drop WhatsApp's * marks.
acts.sd_sms = () => { const n = (($('#sd-ph') || {}).value || '').replace(/[^\d+]/g, ''); location.href = `sms:${n}?body=${encodeURIComponent(job.message.replace(/\*/g, ''))}`; M.log('Sent by SMS', job.title); if (job.onSend) job.onSend('sms'); };
acts.sd_wa = () => { window.open(waUrl(job.message), '_blank'); M.log('Sent by WhatsApp', job.title); if (job.onSend) job.onSend('wa'); };
acts.sd_wapdf = async () => {
  try {
    const f = await makeFile();
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      try { await navigator.share({ files: [f], title: job.title, text: job.title }); M.log('Sent PDF', job.title); if (job.onSend) job.onSend('pdf'); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    downloadBlob(f, f.name);
    window.open(waUrl(job.title + ' is attached as a PDF.'), '_blank');
    toast('PDF saved. In WhatsApp, tap 📎 and attach "' + f.name + '"');
    M.log('Sent PDF', job.title); if (job.onSend) job.onSend('pdf');
  } catch (e) { toast(e.message); }
};
// A picture (PNG) instead of a PDF, e.g. the front of a gift card: shared straight to WhatsApp where the phone allows it.
acts.sd_img = async () => {
  try {
    const f = await job.makeImage();
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      try { await navigator.share({ files: [f], title: job.title }); M.log('Sent picture', job.title); if (job.onSend) job.onSend('image'); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    downloadBlob(f, f.name);
    window.open(waUrl(job.title + ': the picture is attached.'), '_blank');
    toast('Picture saved. In WhatsApp, tap 📎 and attach "' + f.name + '"');
    M.log('Sent picture', job.title); if (job.onSend) job.onSend('image');
  } catch (e) { toast(e.message); }
};
acts.sd_save = async () => { try { const f = await makeFile(); downloadBlob(f, f.name); toast('Saved ' + f.name); } catch (e) { toast(e.message); } };
acts.sd_print = async () => {
  if (job.print) return job.print();
  const w = window.open('', '_blank');        // opened now, so the browser does not block it
  try { const f = await makeFile(); const u = URL.createObjectURL(f); if (w) w.location = u; else downloadBlob(f, f.name); }
  catch (e) { if (w) w.close(); toast(e.message); }
};
