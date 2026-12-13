// LaaLa licence certificate: an A4 PDF with the client's licence code, plan and dates.
// Used by the console (any client) and by the client's own Licence page. Needs no other app file,
// so the console can load it without the till's storage.

let jspdfP = null;
const loadPdf = () => window.jspdf ? Promise.resolve() : (jspdfP || (jspdfP = new Promise((res, rej) => {
  const s = document.createElement('script'); s.src = 'vendor/jspdf.umd.min.js'; s.onload = res; s.onerror = () => { jspdfP = null; rej(new Error('PDF maker did not load')); };
  document.head.append(s);
})));
const imgData = async src => { try { const b = await (await fetch(src)).blob(); return await new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); } catch (e) { return null; } };
const fmt = d => d ? new Date(String(d).length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '—';
const plain = s => String(s == null ? '' : s).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[^\x00-\xff]/g, '');

// c: { name, type (label), owner_email, plan, billing, licence_until, created_at, licence_code, status }
// app: { name, slogan, email, url }.  Returns { blob, filename }.
export async function licenceCertificate(c, app) {
  await loadPdf();
  const P = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const W = 297, H = 210, G = [11, 110, 79], GD = [7, 59, 44], GOLD = [242, 169, 0], INK = [20, 32, 27], MUT = [86, 101, 93], SAND = [247, 241, 227];
  const t = (s, x, y, o) => P.text(plain(s), x, y, o);
  // paper, frames and corner bands
  P.setFillColor(...SAND); P.rect(0, 0, W, H, 'F');
  P.setDrawColor(...GD); P.setLineWidth(1.6); P.rect(8, 8, W - 16, H - 16);
  P.setDrawColor(...GOLD); P.setLineWidth(0.5); P.rect(11, 11, W - 22, H - 22);
  P.setFillColor(...GD); P.rect(11, 11, W - 22, 30, 'F');
  P.setFillColor(...GOLD); P.rect(11, 41, W - 22, 1.4, 'F');
  // header: logo and product name
  const logo = await imgData('img/icon-512.png');
  if (logo) try { P.addImage(logo, 'PNG', 20, 15, 22, 22); } catch (e) {}
  P.setTextColor(255); P.setFont('helvetica', 'bold'); P.setFontSize(24); t(app.name || 'LaaLa', 47, 27);
  P.setFont('helvetica', 'normal'); P.setFontSize(10); P.setTextColor(...GOLD); t(app.slogan || '', 47, 34);
  P.setTextColor(255); P.setFont('helvetica', 'bold'); P.setFontSize(13); t('SOFTWARE LICENCE CERTIFICATE', W - 20, 27, { align: 'right' });
  P.setFont('helvetica', 'normal'); P.setFontSize(9); P.setTextColor(207, 227, 218); t('Issued ' + fmt(new Date().toISOString()), W - 20, 34, { align: 'right' });
  // body
  P.setTextColor(...MUT); P.setFont('helvetica', 'normal'); P.setFontSize(12); t('This certifies that', W / 2, 60, { align: 'center' });
  P.setTextColor(...INK); P.setFont('helvetica', 'bold'); P.setFontSize(30);
  const nm = P.splitTextToSize(plain(c.name), W - 70); P.text(nm.slice(0, 2), W / 2, 75, { align: 'center' });
  const yb = 75 + (Math.min(nm.length, 2) - 1) * 12;
  P.setFont('helvetica', 'normal'); P.setFontSize(12); P.setTextColor(...MUT);
  t(`${c.type || ''}${c.owner_email ? '  ·  owner ' + c.owner_email : ''}`, W / 2, yb + 10, { align: 'center' });
  P.setTextColor(...INK); t(`is licensed to use ${app.name || 'LaaLa'} to run its business, under the plan and dates below.`, W / 2, yb + 19, { align: 'center' });
  // licence code box
  const by = yb + 27;
  P.setFillColor(255, 255, 255); P.setDrawColor(...G); P.setLineWidth(0.8); P.roundedRect(W / 2 - 70, by, 140, 24, 3, 3, 'FD');
  P.setFont('helvetica', 'bold'); P.setFontSize(8.5); P.setTextColor(...MUT); t('LICENCE CODE', W / 2, by + 7, { align: 'center' });
  P.setFont('courier', 'bold'); P.setFontSize(22); P.setTextColor(...GD); t(c.licence_code || '—', W / 2, by + 18, { align: 'center' });
  // facts row
  const trial = !c.plan || c.plan === 'Trial';
  const facts = [['Plan', trial ? 'Free trial' : c.plan + (c.billing === 'annual' ? ', yearly' : ', monthly')], ['Client since', fmt(c.created_at)], ['Valid until', fmt(c.licence_until)],
    ['Status', c.status === 'suspended' ? 'Suspended' : c.licence_until && c.licence_until < new Date().toISOString().slice(0, 10) ? 'Ended' : 'Active']];
  const fy = by + 36, fw = (W - 60) / 4;
  facts.forEach(([k, v], i) => {
    const x = 30 + i * fw + fw / 2;
    P.setFont('helvetica', 'normal'); P.setFontSize(9); P.setTextColor(...MUT); t(k.toUpperCase(), x, fy, { align: 'center' });
    P.setFont('helvetica', 'bold'); P.setFontSize(13); P.setTextColor(...INK); t(v, x, fy + 7, { align: 'center' });
    if (i) { P.setDrawColor(211, 202, 181); P.setLineWidth(0.3); P.line(30 + i * fw, fy - 5, 30 + i * fw, fy + 10); }
  });
  // footer: signature line and small print
  const sy = H - 30;
  P.setDrawColor(...INK); P.setLineWidth(0.4); P.line(30, sy, 100, sy);
  P.setFont('helvetica', 'bold'); P.setFontSize(10); P.setTextColor(...INK); t((app.name || 'LaaLa') + ' team', 30, sy + 5);
  P.setFont('helvetica', 'normal'); P.setFontSize(8.5); P.setTextColor(...MUT); t(app.email || '', 30, sy + 10);
  P.setFontSize(8); const small = P.splitTextToSize(plain(`The licence renews when it is paid. Quote the licence code when you contact ${app.name || 'LaaLa'}. ${trial ? 'A free trial ends on the date above unless a plan is paid.' : ''} Your records always belong to you.`), 120);
  P.text(small, W - 30, sy - 2, { align: 'right' });
  // gold seal
  P.setFillColor(...GOLD); P.circle(W - 40, sy - 22, 11, 'F'); P.setFillColor(...SAND); P.circle(W - 40, sy - 22, 8.6, 'F'); P.setFillColor(...G); P.circle(W - 40, sy - 22, 7.8, 'F');
  P.setFont('helvetica', 'bold'); P.setFontSize(7); P.setTextColor(255); t('LICENSED', W - 40, sy - 21, { align: 'center' });
  return { blob: P.output('blob'), filename: `Licence ${plain(c.name)} ${c.licence_code || ''}.pdf`.replace(/\s+/g, ' ').trim() };
}

// Save, or share on a phone.
export async function saveCertificate(c, app) {
  const { blob, filename } = await licenceCertificate(c, app);
  const file = new File([blob], filename, { type: 'application/pdf' });
  if (/Android|iPhone|iPad/i.test(navigator.userAgent) && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: filename }); return filename; } catch (e) { if (e.name === 'AbortError') return null; }
  }
  const u = URL.createObjectURL(file), a = document.createElement('a');
  a.href = u; a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 30000);
  return filename;
}
