// Languages. Each person picks their own (More → Language, or the globe on the lock screen).
// The screens are written in English; when another language is on, words on screen are swapped
// as they appear, using the word lists in js/lang-fr.js. Words that are not in a list stay in English.
// The same pass changes the money sign and mobile money names for businesses outside Liberia (js/country.js).
// Nothing is swapped for an English-speaking business in Liberia, so it costs nothing there.
import { FR, FR_PATTERNS } from './lang-fr.js';
import { swaps, country, localFirst } from './country.js';
import * as S from './store.js';

export const LANGS = { en: 'English', fr: 'Français' };
const LISTS = { fr: [FR, FR_PATTERNS] };

let on = 'en', sw = [], key = '', obs = null, dict = null, pats = [], lf = false;

// Which language: the person's own, else this device's, else the business's, else its country's.
export function wanted(user) {
  const s = (S.meta.business || {}).settings || {};
  let d = ''; try { d = localStorage.getItem('bd-lang') || ''; } catch (e) {}
  const l = (user && user.lang) || d || s.lang || country().lang || 'en';
  return LANGS[l] ? l : 'en';
}
export const current = () => on;
export function setDeviceLang(l) { try { localStorage.setItem('bd-lang', LANGS[l] ? l : 'en'); } catch (e) {} }

// Translate one piece of text (for messages made in code, like toasts and WhatsApp texts).
export function t(text) {
  if (on === 'en' || text == null) return text;
  return trOne(String(text));
}
function trOne(s) {
  const k = s.trim(); if (!k) return s;
  let v = dict.get(k);
  if (v == null) for (const [re, f] of pats) { const m = k.match(re); if (m) { v = typeof f === 'function' ? f(...m.slice(1)) : k.replace(re, f); break; } }
  return v == null ? s : s.replace(k, v);
}
function fix(s) {
  let o = dict ? trOne(s) : s;
  for (const [a, b] of sw) if (o.includes(a)) o = a === 'L$' ? o.replace(/L\$(?=(\d?))/g, (m, d) => d ? b : b.trim()) : o.split(a).join(b);   // "F CFA 500", but "in F CFA" 
  return o;
}

const SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, CODE: 1 };
const ATTRS = ['placeholder', 'title', 'aria-label'];
function doText(n) {
  const p = n.parentNode; if (!p || SKIP[p.nodeName] || (p.closest && p.closest('[data-notr]'))) return;
  const v = n.data, o = fix(v);
  if (o === v) return;
  // an <option> without a value sends its words: keep the English words as the value
  if (p.nodeName === 'OPTION' && !p.hasAttribute('value')) p.setAttribute('value', p.textContent);
  n.data = o;
}
function doEl(el) {
  if (el.nodeType !== 1 || SKIP[el.nodeName]) return;
  // a US$ / local money choice with nothing chosen yet: local money first outside Liberia
  if (el.nodeName === 'SELECT' && lf && el.options.length === 2 && !el.dataset.lf) {
    el.dataset.lf = '1';
    const o = [...el.options], L = o.find(x => x.value === 'LRD');
    if (L && o.some(x => x.value === 'USD') && !o.some(x => x.hasAttribute('selected'))) el.value = 'LRD';
  }
  for (const a of ATTRS) { const v = el.getAttribute(a); if (v) { const o = fix(v); if (o !== v) el.setAttribute(a, o); } }
}
function walk(root) {
  if (!root) return;
  if (root.nodeType === 3) return doText(root);
  if (root.nodeType !== 1 || SKIP[root.nodeName]) return;
  doEl(root);
  const it = document.createTreeWalker(root, 5 /* elements + text */);
  for (let n = it.nextNode(); n; n = it.nextNode()) n.nodeType === 3 ? doText(n) : doEl(n);
}

// Switch on the right language and money words. Cheap to call on every draw.
export function apply(user) {
  const l = wanted(user), s = swaps(), k = l + '|' + JSON.stringify(s) + localFirst();
  if (k === key) return false;
  const was = key; key = k; on = l; sw = s; lf = localFirst();
  const L = LISTS[l]; dict = L ? new Map(Object.entries(L[0])) : null; pats = L ? L[1] : [];
  document.documentElement.lang = l;
  if (obs) { obs.disconnect(); obs = null; }
  if (dict || sw.length) {
    obs = new MutationObserver(recs => {
      for (const r of recs) {
        if (r.type === 'characterData') doText(r.target);
        else if (r.type === 'attributes') doEl(r.target);
        else for (const n of r.addedNodes) walk(n);
      }
      obs.takeRecords();   // our own changes
    });
    obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    walk(document.body);
    obs.takeRecords();
  }
  return !!was;   // true: the language changed while the app was open (redraw in English first)
}
