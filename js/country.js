// The business's country: its local money, phone code, mobile money names and tax help.
// Stored amounts keep the codes 'USD' and 'LRD': 'LRD' means "the local money" in every country,
// so the books, sync and database stay the same everywhere. Only what people see changes.
// Rates are only a first guess: the owner sets today's rate on the first day.
import { LOCAL } from './util.js';
import * as S from './store.js';

// sym: sign before amounts. step: the smallest amount used when rounding local prices.
// dial: phone country code (keep0: local numbers keep their first 0 after the code). w: the two mobile money services (in the places that say Orange Money and MTN MoMo).
// usdFirst: people mostly price in US$ (Liberia). lang: the language most people read.
export const COUNTRIES = {
  LR: { name: 'Liberia', flag: '🇱🇷', sym: 'L$', cur: 'Liberian dollar', step: 5, rate: 160, dial: '231', w: ['Orange Money', 'MTN MoMo'], usdFirst: true, lang: 'en', tax: true },
  SL: { name: 'Sierra Leone', flag: '🇸🇱', sym: 'Le', cur: 'Leone', step: 1, rate: 23, dial: '232', w: ['Orange Money', 'Afrimoney'], lang: 'en' },
  GN: { name: 'Guinea', flag: '🇬🇳', sym: 'FG ', cur: 'Guinean franc', step: 100, rate: 8600, dial: '224', w: ['Orange Money', 'MTN MoMo'], lang: 'fr' },
  CI: { name: "Côte d'Ivoire", flag: '🇨🇮', sym: 'F CFA ', cur: 'CFA franc', step: 5, rate: 600, dial: '225', keep0: true, w: ['Orange Money', 'Wave'], lang: 'fr' },
  NG: { name: 'Nigeria', flag: '🇳🇬', sym: 'NGN ', cur: 'Naira', step: 10, rate: 1500, dial: '234', w: ['OPay', 'Moniepoint'], lang: 'en' },
  GM: { name: 'The Gambia', flag: '🇬🇲', sym: 'D', cur: 'Dalasi', step: 1, rate: 72, dial: '220', w: ['Wave', 'Afrimoney'], lang: 'en' },
  SN: { name: 'Senegal', flag: '🇸🇳', sym: 'F CFA ', cur: 'CFA franc', step: 5, rate: 600, dial: '221', w: ['Orange Money', 'Wave'], lang: 'fr' },
  ML: { name: 'Mali', flag: '🇲🇱', sym: 'F CFA ', cur: 'CFA franc', step: 5, rate: 600, dial: '223', w: ['Orange Money', 'Moov Money'], lang: 'fr' },
  BF: { name: 'Burkina Faso', flag: '🇧🇫', sym: 'F CFA ', cur: 'CFA franc', step: 5, rate: 600, dial: '226', w: ['Orange Money', 'Moov Money'], lang: 'fr' },
  TG: { name: 'Togo', flag: '🇹🇬', sym: 'F CFA ', cur: 'CFA franc', step: 5, rate: 600, dial: '228', w: ['Flooz', 'T-Money'], lang: 'fr' },
  BJ: { name: 'Benin', flag: '🇧🇯', sym: 'F CFA ', cur: 'CFA franc', step: 5, rate: 600, dial: '229', keep0: true, w: ['MTN MoMo', 'Moov Money'], lang: 'fr' },
  CM: { name: 'Cameroon', flag: '🇨🇲', sym: 'F CFA ', cur: 'CFA franc (Central)', step: 5, rate: 600, dial: '237', w: ['Orange Money', 'MTN MoMo'], lang: 'fr' },
};
export const DEFAULT_COUNTRY = 'LR';

const biz = () => ((S.meta.business || {}).settings || {});
export const countryKey = () => COUNTRIES[biz().country] ? biz().country : DEFAULT_COUNTRY;
// The country with the owner's own changes (money sign, mobile money names).
export function country() {
  const s = biz(), c = { key: countryKey(), ...COUNTRIES[countryKey()] };
  if (Array.isArray(s.wallets) && s.wallets.length === 2) c.w = [s.wallets[0] || c.w[0], s.wallets[1] || c.w[1]];
  return c;
}
export const isLiberia = () => countryKey() === 'LR';
// Outside Liberia people price in their own money first, and US$ second.
export const localFirst = () => !COUNTRIES[countryKey()].usdFirst;

// What changes on screen for a country that is not Liberia: the money sign and the mobile money names.
// Liberia (and every business that never chose a country) changes nothing.
export function swaps() {
  const c = country(), out = [];
  if (c.sym !== 'L$') out.push(['L$', c.sym]);
  if (c.w[0] !== 'Orange Money') out.push(['Orange Money', c.w[0]]);
  if (c.w[1] !== 'MTN MoMo') out.push(['MTN MoMo', c.w[1]]);
  return out;
}

// Called whenever the business settings arrive or change.
export function applyCountry() {
  const c = country();
  LOCAL.sym = c.sym; LOCAL.step = c.step;
}

// The settings a country starts with (the owner picks the country at setup, or later in Settings).
export function countrySettings(key) {
  const c = COUNTRIES[key] || COUNTRIES[DEFAULT_COUNTRY];
  return { country: COUNTRIES[key] ? key : DEFAULT_COUNTRY, rate: c.rate, wallets: [...c.w] };
}

// A phone number for WhatsApp links: the country code, no + or spaces.
export function waDigits(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) return d.slice(2);
  const c = country();
  if (c.key === 'LR') {   // 0777 123 456 → 231777123456
    if (d.startsWith('0') && d.length === 10) return '231' + d.slice(1);
    if (d.length === 9 && /^[78]/.test(d)) return '231' + d;
    return d;
  }
  if (d.startsWith(c.dial) && d.length > c.dial.length + 7) return d;
  if (c.keep0) return c.dial + d;   // numbers keep their first 0 (Côte d'Ivoire 07 07 12 34 56)
  if (d.startsWith('0')) return c.dial + d.slice(1);
  return d.length <= 9 ? c.dial + d : d;
}
