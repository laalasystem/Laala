// Each business's own look: a main colour, a second colour and a background (Light, Warm or Dark).
// Settings → Business → Your look. The app (all of css/app.css's colours), gift cards, staff ID cards,
// A4 receipts, invoices and quotations all use it. LaaLa green and gold on warm sand is the starting look.
// Text colours are worked out here, so words stay easy to read whatever colours the owner picks.
// A full theme is four colours: main (buttons), accent (second colour: highlights and stripes),
// menu (side menu, top bands, lock screen, the band on A4 papers) and bg (the background behind the cards).
export const THEMES = [
  { name: 'LaaLa green', main: '#0b6e4f', accent: '#e0a526', menu: '#073b2c', bg: '#f7f1e3' },
  { name: 'Royal blue', main: '#1f4fa8', accent: '#d4a017', menu: '#0f2547', bg: '#f1f4fa' },
  { name: 'Rose boutique', main: '#b4436c', accent: '#e9a6bd', menu: '#5a1f36', bg: '#fbf2f5' },
  { name: 'Ocean', main: '#1f6fb2', accent: '#f5a623', menu: '#0d3a5e', bg: '#eef5fb' },
  { name: 'Fresh mint', main: '#0e8a7a', accent: '#7cc6fe', menu: '#064a42', bg: '#edf8f5' },
  { name: 'Sunset', main: '#d9480f', accent: '#ffc078', menu: '#5c1d06', bg: '#fff4ec' },
  { name: 'Earth', main: '#8a4b2a', accent: '#e7b75f', menu: '#3d2314', bg: '#f6efe6' },
  { name: 'Purple', main: '#6d4fc2', accent: '#f2b84b', menu: '#2e1f5e', bg: '#f4f1fb' },
  { name: 'Black and gold', main: '#1f1f1f', accent: '#c9a227', menu: '#111111', bg: '#f5f4f0' },
  { name: 'Liberia', main: '#bf0a30', accent: '#5b8ee6', menu: '#002868', bg: '#f5f6f9' },
  { name: 'Night green', main: '#2a9d74', accent: '#f2b84b', menu: '#0a100d', bg: '#141a17' },
  { name: 'Midnight', main: '#4c6fff', accent: '#ffd166', menu: '#090d1c', bg: '#121726' },
];
// Ready backgrounds (the owner can also pick any colour).
export const BGS = [['#f7f1e3', 'Warm sand'], ['#f4f5f3', 'Light grey'], ['#ffffff', 'White'], ['#fbf2f5', 'Soft pink'], ['#eef5fb', 'Soft blue'], ['#edf8f5', 'Soft mint'], ['#f4f1fb', 'Soft lilac'], ['#fff4ec', 'Peach'], ['#141a17', 'Dark'], ['#121726', 'Dark blue']];
// Older settings kept only Light / Warm / Dark.
export const GROUNDS = [['light', 'Light', '#f4f5f3'], ['cream', 'Warm', '#f7f1e3'], ['dark', 'Dark', '#111714']];
export const DEFAULT = { main: '#0b6e4f', accent: '#e0a526', menu: '', bg: '#f7f1e3' };
// How the logo sits on things: on a white tile with round corners, in a white circle, or as it is.
export const LOGO_STYLES = [['tile', 'White tile'], ['round', 'White circle'], ['plain', 'Just the logo']];
export const logoStyle = s => LOGO_STYLES.some(x => x[0] === (s || {}).logoStyle) ? s.logoStyle : 'tile';

const hexRgb = h => { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); if (!m) return null; const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const hex = c => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const W = [255, 255, 255], K = [0, 0, 0];
export const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
// Darken (or lighten) a colour step by step until text of colour `t` on it reads well (4.5 : 1).
export function readable(c, t = W, need = 4.6) {
  let x = c; const to = lum(t) > 0.5 ? K : W;
  for (let i = 0; i < 20 && contrast(x, t) < need; i++) x = mix(x, to, 0.1);
  return x;
}
export const onColour = c => contrast(c, W) >= contrast(c, [20, 32, 27]) ? '#ffffff' : '#14201b';

// The look saved for the business (settings.color, color2, color3 = menu, bg), with the starting look filling gaps.
const okHex = h => hexRgb(h) ? h.toLowerCase() : '';
export function themeOf(s = {}) {
  const g = GROUNDS.find(x => x[0] === s.ground);
  return { main: okHex(s.color) || DEFAULT.main, accent: okHex(s.color2) || DEFAULT.accent, menu: okHex(s.color3),
    bg: okHex(s.bg) || (g ? g[2] : DEFAULT.bg) };
}
export const isDark = t => lum(hexRgb(t.bg) || [247, 241, 227]) < 0.2;
// The colours a theme really uses once words are made readable (for previews: menu, main, accent, bg).
export function themeShown(t) {
  const v = themeVars(t);
  return { menu: v['--brand'], main: v['--flame'], accent: v['--gold'], bg: v['--bg'], surface: v['--surface'], ink: v['--ink'], mut: v['--mut'], line: v['--line'], dark: isDark(t), onAccent: v['--on-gold'], accentOnMenu: v['--gold-on-brand'] };
}

// All the CSS colours of the app for one look.
export function themeVars(t) {
  if (!t.bg && t.ground) t = { ...t, bg: (GROUNDS.find(x => x[0] === t.ground) || GROUNDS[1])[2] };
  const m0 = hexRgb(t.main) || hexRgb(DEFAULT.main), a0 = hexRgb(t.accent) || hexRgb(DEFAULT.accent), dark = isDark(t);
  let b0 = hexRgb(t.bg) || hexRgb(DEFAULT.bg);
  // a light background stays soft so cards and words stand out; a dark one stays deep
  if (dark) for (let i = 0; i < 20 && lum(b0) > 0.02; i++) b0 = mix(b0, K, 0.12);
  else for (let i = 0; i < 20 && lum(b0) < 0.72; i++) b0 = mix(b0, W, 0.15);
  const ink = dark ? [238, 241, 238] : [20, 32, 27];
  const G = dark ? { bg: b0, surface: mix(b0, W, 0.05), raise: mix(b0, W, 0.09), line: mix(b0, W, 0.15), line2: mix(b0, W, 0.22), ink, mut: readable([167, 178, 171], mix(b0, W, 0.09), 4.5), soft: [135, 146, 139] }
    : { bg: b0, surface: W, raise: mix(b0, W, 0.5), line: mix(b0, K, 0.08), line2: mix(b0, K, 0.15), ink, mut: readable([86, 101, 93], b0, 4.8), soft: readable([124, 137, 129], b0, 3) };
  const main = readable(m0);                                  // buttons with white words
  // on a dark background, very dark colours are lifted a little so buttons still stand out (white words stay readable)
  let mainD = main; if (dark) for (let i = 0; i < 12 && contrast(mainD, G.bg) < 2.4 && contrast(mix(mainD, W, 0.08), W) >= 4.5; i++) mainD = mix(mainD, W, 0.08);
  const deep = t.menu && hexRgb(t.menu) ? readable(hexRgb(t.menu), W, 7) : readable(mix(main, K, 0.42), W, 7);   // side menu, top bands
  const tint = dark ? mix(G.surface, m0, 0.22) : mix(m0, W, 0.9);
  const mainInk = dark ? readable(mix(m0, W, 0.35), G.surface) : readable(m0, G.surface);   // green words on cards
  const gold = a0, goldInk = dark ? readable(mix(a0, W, 0.3), G.surface) : readable(a0, G.surface);
  const v = {
    '--bg': G.bg, '--surface': G.surface, '--raise': G.raise, '--line': G.line, '--line2': G.line2, '--ink': G.ink, '--mut': G.mut, '--soft': G.soft,
    '--brand': deep, '--brand2': mix(deep, W, 0.1),
    '--flame': mainD, '--flame-d': dark ? mainInk : mix(main, K, 0.3), '--flame-l': tint,
    '--pay': mainD, '--pay-d': dark ? mainInk : mix(main, K, 0.3), '--pay-l': tint,
    '--gold': gold, '--gold-l': dark ? mix(G.surface, a0, 0.2) : mix(a0, W, 0.85), '--gold-ink': goldInk,
    '--tc0': dark ? mainInk : main,
  };
  const out = Object.fromEntries(Object.entries(v).map(([k, c]) => [k, hex(c)]));
  out['--on-gold'] = onColour(gold); out['--gold-on-brand'] = hex(readable(a0, deep, 4.6)); out['--main-ink'] = hex(mainInk);
  out['--sh'] = `0 1px 2px rgba(${mix(deep, K, 0.3).map(Math.round).join(',')},.06)`;
  if (dark) Object.assign(out, { '--red-l': '#3a1e1c', '--red-d': '#ff8a80', '--warn': '#ff8a80', '--info-l': '#1c2838', '--info': '#9cc3ff', '--gold-l': hex(mix(G.surface, a0, 0.2)) });
  return out;
}

let last = '', draft = null;
// While the owner tries looks in Settings, the app shows the one being tried (not saved yet).
export const setDraft = d => { draft = d; };
export const getDraft = () => draft;
// A look being tried, as the settings it would save.
export const draftSettings = d => ({ color: d.main, color2: d.accent, color3: d.menu || '', bg: d.bg, ground: isDark(d) ? 'dark' : lum(hexRgb(d.bg) || W) > 0.9 && !/^#f7f1e3$/i.test(d.bg) ? 'light' : 'cream' });
// Put the business's look on the app (cheap to call on every redraw: nothing changes if the look is the same).
export function applyTheme(s, force = false) {
  const t = draft ? themeOf(draftSettings(draft)) : themeOf(s), key = JSON.stringify(t);
  if (key === last && !force) return;
  last = key;
  const r = document.documentElement, v = themeVars(t);
  for (const [k, c] of Object.entries(v)) r.style.setProperty(k, c);
  r.style.colorScheme = isDark(t) ? 'dark' : 'light';
  r.classList.toggle('theme-dark', isDark(t));
  const meta = document.querySelector('meta[name=theme-color]'); if (meta) meta.setAttribute('content', v['--brand']);
}
// For paper (PDFs): the main colour as RGB, the second colour, and the menu colour for bands.
export function paperColours(s) {
  const t = themeOf(s), m = hexRgb(t.main), a = hexRgb(t.accent);
  const deep = t.menu ? readable(hexRgb(t.menu), W, 7) : readable(mix(readable(m), K, 0.42), W, 7);
  return { main: m, accent: a, deep: deep.map(Math.round) };
}

// The business logo (or its initials) in the chosen style: 'tile', 'round' or 'plain'. cls sets the size.
const escA = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const initialsOf = name => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '•';
export function logoHtml(logo, style, name, cls = '') {
  const st = LOGO_STYLES.some(x => x[0] === style) ? style : 'tile';
  return `<span class="blogo s-${st} ${cls}">${logo ? `<img src="${escA(logo)}" alt="${escA(name || '')} logo">` : `<em aria-hidden="true">${escA(initialsOf(name))}</em>`}</span>`;
}
// jsPDF needs to know the picture type of a logo.
export const imgFormat = data => /^data:image\/png/i.test(data || '') ? 'PNG' : 'JPEG';
// Draw the logo on a PDF page (jsPDF) inside the box x, y, w, h, in the business's logo style.
// ratio = the logo's width ÷ height, so it is never stretched.
export function pdfLogo(P, data, x, y, w, h, style = 'tile', ratio = 1) {
  if (!data) return;
  let bx = x, by = y, bw = w, bh = h, pad = 0;
  try {
    if (style === 'round') { const d = Math.min(w, h); bx = x + (w - d) / 2; by = y + (h - d) / 2; bw = bh = d; pad = d * 0.17; P.setFillColor(255, 255, 255); P.circle(bx + d / 2, by + d / 2, d / 2, 'F'); }
    else if (style !== 'plain') { pad = Math.min(w, h) * 0.1; P.setFillColor(255, 255, 255); P.roundedRect(bx, by, bw, bh, Math.min(w, h) * 0.2, Math.min(w, h) * 0.2, 'F'); }
    const iw = bw - pad * 2, ih = bh - pad * 2, r = ratio || 1, lw = Math.min(iw, ih * r), lh = lw / r;
    P.addImage(data, imgFormat(data), bx + (bw - lw) / 2, by + (bh - lh) / 2, lw, lh);
  } catch (e) {}
}
