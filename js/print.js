// Printing, PDF and sharing for receipts, bills and kitchen slips.
import { $, esc, toast } from './util.js';
import * as M from './model.js';

export function printText(text, withLogo = true, big = false) {
  const p = $('#printarea');
  p.className = big ? 'big' : '';
  // the business's own logo on top, or nothing (never the product's logo: the receipt is the business's)
  p.innerHTML = (withLogo && M.settings().logo ? `<img src="${esc(M.settings().logo)}" alt="">` : '') + esc(text);
  setTimeout(() => window.print(), 60);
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
  if (logo) try { const r = await imageRatio(logo), h = Math.min(26.8, 33 / r), w = h * r; d.addImage(logo, 'JPEG', 40 - w / 2, 4 + (26.8 - h) / 2, w, h); } catch (e) {}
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
  const map = { '→': '->', '—': '-', '–': '-', '‘': "'", '’': "'", '“': '"', '”': '"', '×': 'x', '…': '...', '✓': 'OK', '−': '-' };
  const fix = s => String(s).replace(/[→—–‘’“”×…✓−]/g, c => map[c]).replace(/[^\x00-\xff]/g, '');
  const t0 = P.text.bind(P), sp = P.splitTextToSize.bind(P);
  P.text = (s, ...a) => t0(Array.isArray(s) ? s.map(fix) : fix(s), ...a);
  P.splitTextToSize = (s, ...a) => sp(fix(s), ...a);
  return P;
}
