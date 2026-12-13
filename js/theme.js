// Each business's own look: a main colour, a second colour and a background (Light, Warm or Dark).
// Settings → Business → Your look. The app (all of css/app.css's colours), gift cards, staff ID cards,
// A4 receipts, invoices and quotations all use it. LaaLa green and gold on warm sand is the starting look.
// Text colours are worked out here, so words stay easy to read whatever colours the owner picks.
export const THEMES = [
  { name: 'LaaLa green', main: '#0b6e4f', accent: '#e0a526' },
  { name: 'Royal blue', main: '#14315f', accent: '#d4a017' },
  { name: 'Rose boutique', main: '#b4436c', accent: '#f2b8cb' },
  { name: 'Ocean', main: '#1f6fb2', accent: '#f5a623' },
  { name: 'Earth', main: '#8a4b2a', accent: '#e7b75f' },
  { name: 'Purple', main: '#6d4fc2', accent: '#f2b84b' },
  { name: 'Classic black', main: '#1f1f1f', accent: '#c9a227' },
  { name: 'Liberia red', main: '#b3261e', accent: '#1f3f8f' },
];
export const GROUNDS = [['light', 'Light'], ['cream', 'Warm'], ['dark', 'Dark']];
export const DEFAULT = { main: '#0b6e4f', accent: '#e0a526', ground: 'cream' };

const hexRgb = h => { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); if (!m) return null; const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const hex = c => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const W = [255, 255, 255], K = [0, 0, 0];
export const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
// Darken (or lighten) a colour step by step until text of colour `t` on it reads well (4.5 : 1).
export function readable(c, t = W, need = 4.5) {
  let x = c; const to = lum(t) > 0.5 ? K : W;
  for (let i = 0; i < 20 && contrast(x, t) < need; i++) x = mix(x, to, 0.1);
  return x;
}
export const onColour = c => contrast(c, W) >= contrast(c, [20, 32, 27]) ? '#ffffff' : '#14201b';

// The look saved for the business (settings.color, color2, ground), with the starting look filling gaps.
export function themeOf(s = {}) {
  return { main: hexRgb(s.color) ? s.color.toLowerCase() : DEFAULT.main, accent: hexRgb(s.color2) ? s.color2.toLowerCase() : DEFAULT.accent,
    ground: GROUNDS.some(g => g[0] === s.ground) ? s.ground : DEFAULT.ground };
}

// All the CSS colours of the app for one look.
export function themeVars(t) {
  const m0 = hexRgb(t.main), a0 = hexRgb(t.accent), dark = t.ground === 'dark';
  const G = dark ? { bg: [17, 23, 20], surface: [26, 33, 29], raise: [33, 41, 36], line: [46, 56, 50], line2: [61, 72, 66], ink: [238, 241, 238], mut: [167, 178, 171], soft: [135, 146, 139] }
    : t.ground === 'light' ? { bg: [244, 245, 243], surface: W, raise: [250, 250, 249], line: [228, 229, 225], line2: [212, 213, 207], ink: [20, 32, 27], mut: [86, 101, 93], soft: [124, 137, 129] }
    : { bg: [247, 241, 227], surface: W, raise: [251, 248, 240], line: [227, 220, 203], line2: [211, 202, 181], ink: [20, 32, 27], mut: [86, 101, 93], soft: [124, 137, 129] };
  const main = readable(m0);                                  // buttons with white words
  // on a dark background, very dark colours are lifted a little so buttons still stand out (white words stay readable)
  let mainD = main; if (dark) for (let i = 0; i < 12 && contrast(mainD, G.bg) < 2.4 && contrast(mix(mainD, W, 0.08), W) >= 4.5; i++) mainD = mix(mainD, W, 0.08);
  const deep = readable(mix(main, K, 0.42), W, 7);            // side menu, top bands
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
  out['--on-gold'] = onColour(gold); out['--gold-on-brand'] = hex(readable(a0, deep, 4.5)); out['--main-ink'] = hex(mainInk);
  out['--sh'] = `0 1px 2px rgba(${mix(deep, K, 0.3).map(Math.round).join(',')},.06)`;
  if (dark) Object.assign(out, { '--red-l': '#3a1e1c', '--red-d': '#ff8a80', '--warn': '#ff8a80', '--info-l': '#1c2838', '--info': '#9cc3ff', '--gold-l': hex(mix(G.surface, a0, 0.2)) });
  return out;
}

let last = '', draft = null;
// While the owner tries looks in Settings, the app shows the one being tried (not saved yet).
export const setDraft = d => { draft = d; };
export const getDraft = () => draft;
// Put the business's look on the app (cheap to call on every redraw: nothing changes if the look is the same).
export function applyTheme(s, force = false) {
  const t = draft ? themeOf({ color: draft.main, color2: draft.accent, ground: draft.ground }) : themeOf(s), key = JSON.stringify(t);
  if (key === last && !force) return;
  last = key;
  const r = document.documentElement, v = themeVars(t);
  for (const [k, c] of Object.entries(v)) r.style.setProperty(k, c);
  r.style.colorScheme = t.ground === 'dark' ? 'dark' : 'light';
  r.classList.toggle('theme-dark', t.ground === 'dark');
  const meta = document.querySelector('meta[name=theme-color]'); if (meta) meta.setAttribute('content', v['--brand']);
}
// For paper (PDFs): the main colour as RGB, the second colour, and a deep shade for bands.
export function paperColours(s) {
  const t = themeOf(s), m = hexRgb(t.main), a = hexRgb(t.accent);
  return { main: m, accent: a, deep: readable(mix(m, K, 0.42), W, 7).map(Math.round) };
}
