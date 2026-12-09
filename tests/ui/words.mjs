// Lists the English words on the main screens that have no translation yet, for a language.
// Use it when adding or checking a language: it prints the missing words as lines to add to js/lang-<xx>.js.
// Usage: PGHOST=/tmp/pg PGPORT=5433 node tests/ui/words.mjs fr > /tmp/missing-fr.txt
import { execSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { startServer } from './server.mjs';

const LANG = process.argv[2] || 'fr';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const DB = 'bizdesk_words', PORT = 8098, BASE = `http://localhost:${PORT}`;
const MOCK = fs.readFileSync(path.join(ROOT, 'tests/ui/mock-supabase.js'), 'utf8');
const psql = `psql -U ${process.env.PGUSER || 'postgres'} -v ON_ERROR_STOP=1 -q`;
execSync(`${psql} -d postgres -c "drop database if exists ${DB}" -c "create database ${DB}"`, { stdio: 'ignore' });
execSync(`${psql} -d ${DB} -f ${ROOT}/tests/db/supabase-stub.sql`, { stdio: 'ignore' });
execSync(`${psql} -d ${DB} -f ${ROOT}/database/setup.sql`, { stdio: 'ignore' });
const srv = await startServer({ port: PORT, database: DB });
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const seen = new Set();
// Every text and placeholder on the page, as the app made it (English: the word list is off while collecting).
const grab = async page => {
  const t = await page.evaluate(() => {
    const out = [], w = document.createTreeWalker(document.body, 5);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (n.nodeType === 3) { const p = n.parentNode; if (p && !/SCRIPT|STYLE/.test(p.nodeName) && !(p.closest && p.closest('[data-notr]'))) out.push(n.data.trim()); }
      else for (const a of ['placeholder', 'title', 'aria-label']) if (n.getAttribute(a)) out.push(n.getAttribute(a).trim());
    }
    return out;
  });
  t.filter(x => x && /[a-z]{2}/i.test(x) && !/^[\d\s$.,:%·-]+$/.test(x)).forEach(x => seen.add(x));
};
try {
  const adm = await (await browser.newContext()).newPage(); await adm.context().addInitScript(MOCK);
  await adm.goto(BASE + '/admin.html'); await adm.click('text=First time? Create your login');
  await adm.fill('#a-email', 'abel@product.test'); await adm.fill('#a-pw', 'secret-pass-1'); await adm.click('[data-act=signup]'); await adm.waitForSelector('text=No clients yet');
  const types = [['Word Shop', 'shop'], ['Word Food', 'restaurant'], ['Word Pharm', 'pharmacy'], ['Word Bar', 'bar'], ['Word Lodge', 'lodge']];
  for (const [name, type] of types) {
    await adm.click('[data-act=new]'); await adm.fill('#c-name', name); await adm.selectOption('#c-type', type); await adm.fill('#c-email', type + '@w.test'); await adm.click('[data-act=save]'); await adm.waitForSelector(`td:has-text("${name}")`);
  }
  for (const [name, type] of types) for (const vp of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    if (vp.width < 500 && type !== 'shop') continue;
    const ctx = await browser.newContext({ viewport: vp }); await ctx.addInitScript(MOCK); const page = await ctx.newPage(); page.on('pageerror', e => console.error(type, e.message)); page.on('console', m => m.type() === 'error' && console.error(type, m.text()));
    await page.goto(BASE + '/');
    await grab(page);
    if (vp.width < 500) { // same login again on a phone: sign in
      await page.fill('#su-email', type + '@w.test'); await page.fill('#su-pw', 'owner-pass-1'); await page.click('[data-act=su_signin]');
      await page.waitForSelector('#su-dev', { timeout: 20000 }); await grab(page);
      await page.fill('#su-dev', 'Phone'); await page.click('[data-act=su_device]');
      await page.waitForSelector('.lg-person'); await grab(page);
      await page.click('.lg-person'); await page.waitForSelector('.keypad'); await grab(page);
      for (const k of '1234') await page.click(`[data-act=lg_key][data-k="${k}"]`);
      if (await page.locator('.keypad').count()) await page.click('[data-act=lg_go]').catch(() => {});
    } else {
      await page.click('text=Create your login');
      await page.fill('#su-email', type + '@w.test'); await page.fill('#su-pw', 'owner-pass-1'); await page.fill('#su-pw2', 'owner-pass-1'); await grab(page);
      await page.check('#su-terms'); await page.click('[data-act=su_signup]');
      await page.waitForSelector('#su-dev', { timeout: 20000 }); await grab(page);
      await page.fill('#su-dev', 'Front'); await page.click('[data-act=su_device]'); await page.waitForSelector('#su-name'); await grab(page);
      await page.fill('#su-name', 'Owner'); await page.fill('#su-pin', '1234'); await page.fill('#su-pin2', '1234'); await page.click('[data-act=su_owner]');
      await page.evaluate(async () => { const S = await import('/js/store.js'); const c = S.all('categories')[0]; S.save('menu_items', { name: 'Rice', category_id: c.id, area: c.area, station: 'none', price: 3, currency: 'USD', active: true, options: [], sort: 0 }); });
    }
    await page.waitForSelector('main.main', { timeout: 20000 }).catch(async e => { await page.screenshot({ path: '/tmp/words-fail.png' }); console.error(type, vp.width, await page.evaluate(() => document.body.innerText.slice(0, 500))); throw e; }); await page.waitForTimeout(400);
    const views = await page.evaluate(() => [...document.querySelectorAll('nav.nav a[data-v], nav.tabs button[data-v]')].map(a => a.dataset.v));
    for (const v of [...new Set([...views, 'more'])]) {
      const sel = `nav.nav a[data-v="${v}"]:not(.locked), nav.tabs button[data-v="${v}"]`;
      if (!(await page.locator(sel).first().isVisible().catch(() => false))) continue;
      await page.locator(sel).first().click().catch(() => {}); await page.waitForTimeout(250); await grab(page);
      // the tabs inside a screen (chips)
      const chips = await page.locator('main .chips:first-of-type [data-act$="_tab"]').count().catch(() => 0);
      for (let i = 0; i < Math.min(chips, 12); i++) { await page.locator('main .chips:first-of-type [data-act$="_tab"]').nth(i).click().catch(() => {}); await page.waitForTimeout(150); await grab(page); }
      if (v === 'sell') {
        await page.click('.it').catch(() => {}); await page.waitForTimeout(200);
        if (vp.width < 500) { await page.click('.mbar').catch(() => {}); await page.waitForTimeout(200); }
        await grab(page);
        await page.click('[data-act=od_pay]').catch(() => {}); await page.waitForTimeout(300); await grab(page);
        await page.click('[data-act=py_m][data-v=om]').catch(() => {}); await page.waitForTimeout(150); await grab(page);
        await page.click('[data-act=mclose]').catch(() => {});
      }
    }
    await ctx.close();
  }
  const { [LANG.toUpperCase()]: D } = await import(path.join(ROOT, 'js/lang-' + LANG + '.js'));
  const miss = [...seen].filter(x => !(x in D)).sort();
  console.log(miss.map(x => JSON.stringify(x) + ': ' + JSON.stringify('') + ',').join('\n'));
  console.error(`${miss.length} of ${seen.size} words have no ${LANG} yet`);
} finally { await browser.close(); await srv.close(); }
