// Printing, PDF and sharing for receipts, bills and kitchen slips.
import { $, esc, toast } from './util.js';
import * as M from './model.js';
import { imgFormat } from './theme.js';

export function printText(text, withLogo = true, big = false) {
  const p = $('#printarea');
  p.className = big ? 'big' : '';
  // the business's own logo on top, or nothing (never the product's logo: the receipt is the business's)
  p.innerHTML = (withLogo && M.settings().logo ? `<img src="${esc(M.settings().logo)}" alt="">` : '') + esc(text);
  setTimeout(() => window.print(), 60);
}

// ---------- the receipt: big, bold and black ----------
// Paper width for this device's printer: 80 mm (most) or 58 mm (small Bluetooth printers).
export const paper = () => { try { return localStorage.getItem('bd-paper') === '58' ? '58' : '80'; } catch (e) { return '80'; } };
export const setPaper = v => { try { localStorage.setItem('bd-paper', v === '58' ? '58' : '80'); } catch (e) {} };
// d comes from M.receiptData.
export function receiptHtml(d) {
  const row = (k, v, cls = '') => `<div class="rp-row${cls}"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;
  return `<div class="rp">
    ${d.logo ? `<img class="rp-logo" src="${esc(d.logo)}" alt="">` : ''}
    <div class="rp-name">${esc(d.name.toUpperCase())}</div>
    ${d.tagline ? `<div class="rp-c">${esc(d.tagline)}</div>` : ''}${d.address ? `<div class="rp-c">${esc(d.address)}</div>` : ''}
    ${d.contact ? `<div class="rp-c">${esc(d.contact)}</div>` : ''}${d.tin ? `<div class="rp-c">${esc(d.tin)}</div>` : ''}
    <div class="rp-title">${esc(d.title)}${d.title === 'RECEIPT' ? ' ' + esc(d.number) : ''}</div>
    ${d.title !== 'RECEIPT' ? `<div class="rp-c">No. ${esc(d.number)}</div>` : ''}<div class="rp-c">${esc(d.date)}</div>
    ${d.meta.length ? `<div class="rp-sec">${d.meta.map(([k, v]) => row(k, v)).join('')}</div>` : ''}
    <div class="rp-sec rp-items">${d.items.map(i => `<div class="rp-item"><div class="rp-row"><span><b>${i.qty} x</b> ${esc(i.name)}</span><b>${esc(i.amount)}</b></div>${i.qty !== 1 || i.note ? `<div class="rp-sub">${i.qty !== 1 ? esc(i.each) + ' each' : ''}${i.note ? (i.qty !== 1 ? ' · ' : '') + esc(i.note) : ''}</div>` : ''}</div>`).join('')}</div>
    <div class="rp-sec">${d.sums.map(([k, v]) => row(k, v)).join('')}
      <div class="rp-row rp-total"><span>TOTAL</span><b>${esc(d.total)}</b></div>
      <div class="rp-row"><span>In ${esc(d.totalLocal.replace(/[\d,.-]/g, '').trim() || 'local money')}</span><b>${esc(d.totalLocal)}</b></div>
      <div class="rp-row rp-small"><span>Rate</span><b>${esc(d.rate)}</b></div></div>
    ${d.pays.length ? `<div class="rp-sec">${d.pays.map(([k, v, ref]) => row(k, v) + (ref ? `<div class="rp-sub">${esc(ref)}</div>` : '')).join('')}</div>` : ''}
    ${d.how.length ? `<div class="rp-sec">${d.how.map(x => `<div class="rp-l">${esc(x)}</div>`).join('')}</div>` : ''}
    ${d.extra.length ? `<div class="rp-sec">${d.extra.map(([k, v]) => row(k, v)).join('')}</div>` : ''}
    ${d.footer || d.social ? `<div class="rp-sec rp-foot">${d.footer ? `<div>${esc(d.footer)}</div>` : ''}${d.social ? `<div>${esc(d.social)}</div>` : ''}</div>` : ''}
  </div>`;
}
export function printReceipt(d) {
  const p = $('#printarea');
  p.className = 'rcp p' + paper();
  p.innerHTML = receiptHtml(d);
  setTimeout(() => window.print(), 60);
}
// Receipt-sized PDF of the same receipt (bold, black, 80 or 58 mm wide).
export async function receiptSlipPdf(d, filename) {
  await loadPdf();
  const Wd = paper() === '58' ? 58 : 80, x0 = 4, x1 = Wd - 4, cw = x1 - x0;
  const make = (H, draw) => { const P = plainPdf(new window.jspdf.jsPDF({ unit: 'mm', format: [Wd, H] })); P.setTextColor(0); P.setDrawColor(0); return P; };
  const logo = d.logo ? await logoData(d.logo) : null, ratio = logo ? await imageRatio(logo) : 1;
  const big = Wd === 58 ? 0.85 : 1;
  const run = P => {
    let y = 5;
    const fs = (n, bold = true) => { P.setFont('helvetica', bold ? 'bold' : 'normal'); P.setFontSize(n * big); };
    const center = (t, n, bold = true) => { fs(n, bold); for (const l of P.splitTextToSize(t, cw)) { P.text(l, Wd / 2, y + n * 0.3, { align: 'center' }); y += n * 0.42; } };
    const row = (k, v, n = 10) => { fs(n); const vw = P.getTextWidth(v) + 2, ks = P.splitTextToSize(k, cw - vw); ks.forEach((l, i) => P.text(l, x0, y + n * 0.3 + i * n * 0.42)); P.text(v, x1, y + n * 0.3, { align: 'right' }); y += ks.length * n * 0.42 + 0.6; };
    const sub = t => { fs(8.5, false); for (const l of P.splitTextToSize(t, cw - 4)) { P.text(l, x0 + 3, y + 2.6); y += 3.6; } };
    const rule = () => { y += 1.2; P.setLineWidth(0.4); P.setLineDashPattern([1.2, 0.8], 0); P.line(x0, y, x1, y); P.setLineDashPattern([], 0); y += 2.4; };
    if (logo) { try { const h = Math.min(20, (cw * 0.6) / ratio), w = h * ratio; P.addImage(logo, imgFormat(logo), Wd / 2 - w / 2, y, w, h); y += h + 2; } catch (e) {} }
    center(d.name.toUpperCase(), 14); [d.tagline, d.address, d.contact, d.tin].filter(Boolean).forEach(t => center(t, 9));
    rule(); center(d.title + (d.title === 'RECEIPT' ? ' ' + d.number : ''), 12); if (d.title !== 'RECEIPT') center('No. ' + d.number, 9); center(d.date, 9);
    if (d.meta.length) { rule(); d.meta.forEach(([k, v]) => row(k, v, 9.5)); }
    rule(); d.items.forEach(i => { row(i.qty + ' x ' + i.name, i.amount); if (i.qty !== 1 || i.note) sub([i.qty !== 1 ? i.each + ' each' : '', i.note].filter(Boolean).join(' · ')); });
    rule(); d.sums.forEach(([k, v]) => row(k, v)); row('TOTAL', d.total, 15); row('', d.totalLocal, 11); row('Rate', d.rate, 9);
    if (d.pays.length) { rule(); d.pays.forEach(([k, v, ref]) => { row(k, v); if (ref) sub(ref); }); }
    if (d.how.length) { rule(); d.how.forEach(t => center(t, 9)); }
    if (d.extra.length) { rule(); d.extra.forEach(([k, v]) => row(k, v, 9.5)); }
    if (d.footer || d.social) { rule(); [d.footer, d.social].filter(Boolean).forEach(t => center(t, 10)); }
    return y + 6;
  };
  const H = run(make(1000)), P = make(H); run(P);
  await saveBlob(P.output('blob'), filename, 'application/pdf');
}

let jspdfP = null;
export const loadPdf = () => window.jspdf ? Promise.resolve() : (jspdfP || (jspdfP = new Promise((res, rej) => {
  const s = document.createElement('script'); s.src = 'vendor/jspdf.umd.min.js'; s.onload = res; s.onerror = () => { jspdfP = null; rej(new Error('PDF maker did not load')); };
  document.head.append(s);
})));
export async function logoData(src) {
  if (!src) return null;
  try { const b = await (await fetch(src)).blob(); return await new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); } catch (e) { return null; }
}

// Width ÷ height of a picture (1 if it cannot be read), so logos are never stretched.
export const imageRatio = src => new Promise(res => { if (!src) return res(1); const i = new Image(); i.onload = () => res(i.naturalWidth && i.naturalHeight ? i.naturalWidth / i.naturalHeight : 1); i.onerror = () => res(1); i.src = src; });

// Receipt-sized PDF (80 mm wide), saved or shared.
export async function receiptPdf(text, filename, withLogo = true) {
  await loadPdf();
  const lines = text.replace(/[   ]/g, ' ').split('\n'), lh = 4.2, top = withLogo ? 38 : 10;
  const d = plainPdf(new window.jspdf.jsPDF({ unit: 'mm', format: [80, top + lines.length * lh + 10] }));
  const logo = withLogo ? await logoData(M.settings().logo) : null;
  if (logo) try { const r = await imageRatio(logo), h = Math.min(26.8, 33 / r), w = h * r; d.addImage(logo, imgFormat(logo), 40 - w / 2, 4 + (26.8 - h) / 2, w, h); } catch (e) {}
  d.setFont('courier', 'normal'); d.setFontSize(9);
  lines.forEach((l, i) => d.text(l, 6, top + i * lh));
  await saveBlob(d.output('blob'), filename, 'application/pdf');
}

// While capturing, PDF makers hand their file back instead of saving it (used by the Send window).
let capturing = null;
export async function capturePdf(make) {
  capturing = {}; try { await make(); return capturing.blob ? capturing : null; } finally { capturing = null; }
}
export function downloadBlob(blob, filename) {
  const u = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = u; a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
}
export async function saveBlob(blob, filename, type) {
  if (capturing) { capturing.blob = blob; capturing.filename = filename; return; }
  const file = new File([blob], filename, { type });
  if (/Android|iPhone|iPad/i.test(navigator.userAgent) && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: filename }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const u = URL.createObjectURL(file), a = document.createElement('a');
  a.href = u; a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 30000);
  toast('Saved ' + filename);
}

export async function shareText(text, title) {
  if (navigator.share) { try { await navigator.share({ title, text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(text); toast('Copied. Paste it in WhatsApp or SMS.'); } catch (e) { toast('Could not copy'); }
}

// The built-in PDF fonts only know basic Latin letters: swap fancy characters for plain ones.
export function plainPdf(P) {
  const map = { '•': '\xb7', '→': '->', '—': '-', '–': '-', '‘': "'", '’': "'", '“': '"', '”': '"', '×': 'x', '…': '...', '✓': 'OK', '−': '-' };
  const fix = s => String(s).replace(/[•→—–‘’“”×…✓−]/g, c => map[c]).replace(/[^\x00-\xff]/g, '');
  const t0 = P.text.bind(P), sp = P.splitTextToSize.bind(P);
  P.text = (s, ...a) => t0(Array.isArray(s) ? s.map(fix) : fix(s), ...a);
  P.splitTextToSize = (s, ...a) => sp(fix(s), ...a);
  return P;
}
