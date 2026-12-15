// Browser tests for the launch tools (December 2026): mobile money check, missing stock, expiry discounts,
// NASSCORP on payroll, demo mode and resellers. Same set-up as run.mjs (real PostgreSQL, real rules).
// Usage: PGHOST=/tmp/pg PGPORT=5433 node tests/ui/launch.mjs
import { execSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { startServer } from './server.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const DB = 'laala_launch_test', PORT = 8098, BASE = `http://localhost:${PORT}`;
const SHOTS = path.join(ROOT, 'tests/ui/shots'); fs.mkdirSync(SHOTS, { recursive: true });
const MOCK = fs.readFileSync(path.join(ROOT, 'tests/ui/mock-supabase.js'), 'utf8');
let passed = 0;
const ok = (cond, msg) => { if (!cond) throw new Error('FAILED: ' + msg); passed++; console.log('PASS: ' + msg); };

const psql = `psql -U ${process.env.PGUSER || 'postgres'} -v ON_ERROR_STOP=1 -q`;
execSync(`${ROOT}/database/build.sh`, { stdio: 'ignore' });
execSync(`${psql} -d postgres -c "drop database if exists ${DB}" -c "create database ${DB}"`, { stdio: 'ignore' });
execSync(`${psql} -d ${DB} -f ${ROOT}/tests/db/supabase-stub.sql`, { stdio: 'ignore' });
execSync(`${psql} -d ${DB} -f ${ROOT}/database/setup.sql`, { stdio: 'ignore' });

const srv = await startServer({ port: PORT, database: DB });
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [], pages = [];
async function newPage(name, viewport = { width: 1280, height: 800 }) {
  const ctx = await browser.newContext({ viewport });
  await ctx.addInitScript(MOCK);
  const page = await ctx.newPage(); pages.push([name, page]);
  page.on('pageerror', e => errors.push(name + ': ' + (e.stack || e.message)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|fonts\.g/.test(m.text())) errors.push(name + ': ' + m.text()); });
  return { ctx, page };
}
const shot = (page, n) => page.screenshot({ path: path.join(SHOTS, n + '.png') });
const phoneShot = async (page, name) => { await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(500); await page.evaluate(() => document.getElementById('toast')?.classList.remove('show')); await page.waitForTimeout(300); await shot(page, name); await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(200); };
const db = async sql => (await srv.pool.query(sql)).rows;
const local = (page, fn, arg) => page.evaluate(fn, arg);
async function synced(page, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await page.evaluate(async () => (await import('/js/store.js')).pendingCount()) === 0) return true; await page.waitForTimeout(300); }
  throw new Error('FAILED: device did not finish uploading');
}
const pinIn = async (page, pin) => { for (const k of pin) await page.click(`.keypad [data-k="${k}"]`); };

try {
  // ---------- console and two clients ----------
  const { page: adm } = await newPage('console');
  await adm.goto(BASE + '/admin.html');
  await adm.click('text=First time? Create your login');
  await adm.fill('#a-email', 'abel@product.test'); await adm.fill('#a-pw', 'secret-pass-1'); await adm.click('[data-act=signup]');
  await adm.waitForSelector('text=No clients yet');
  async function addClient(name, type, email) {
    await adm.click('[data-act=new]'); await adm.fill('#c-name', name); await adm.selectOption('#c-type', type); await adm.fill('#c-email', email);
    await adm.click('[data-act=save]'); await adm.waitForSelector(`td:has-text("${name}")`);
  }
  await addClient('Lucky Shop', 'shop', 'owner@lucky.test');
  await addClient('Care Pharmacy', 'pharmacy', 'owner@care.test');
  async function setupOwner(name, email, pin) {
    const { ctx, page } = await newPage(name);
    await page.goto(BASE + '/'); await page.click('text=Create your login');
    await page.fill('#su-email', email); await page.fill('#su-pw', 'owner-pass-1'); await page.fill('#su-pw2', 'owner-pass-1');
    await page.check('#su-terms'); await page.click('[data-act=su_signup]');
    await page.waitForSelector('#su-dev', { timeout: 20000 });
    await page.fill('#su-dev', 'Front counter'); await page.click('[data-act=su_device]');
    await page.fill('#su-name', name); await page.fill('#su-pin', pin); await page.fill('#su-pin2', pin);
    await page.click('[data-act=su_owner]'); await page.waitForSelector('nav.nav');
    return { ctx, page };
  }
  const lk = await setupOwner('Lucky Kollie', 'owner@lucky.test', '1234'), L = lk.page;
  const luckyId = (await db(`select id from businesses where name = 'Lucky Shop'`))[0].id;
  ok((await L.locator('nav.nav a[data-v=checks]').count()) === 1, 'the owner has a Checks page');

  // ---------- 1. mobile money check ----------
  await local(L, async () => {
    const S = await import('/js/store.js'), now = Date.now(), at = m => new Date(now - m * 60000).toISOString();
    const P = (no, method, currency, amount, ref, by, mins) => { const o = S.save('orders', { number: no, status: 'paid', place: 'Shop', table_label: 'Counter', rate: 185, total_usd: 0, total_lrd: 0, opened_at: at(mins), closed_at: at(mins) });
      S.save('payments', { order_id: o.id, method, currency, amount, ref, rate: 185, received_by: by, received_at: at(mins), receipt_no: no }); };
    P('A-2001', 'Orange Money', 'LRD', 1500, 'PP231209.1012.A12345', 'James', 50);
    P('A-2002', 'MTN MoMo', 'USD', 12, 'MP231209.1100.B55555', 'James', 40);
    P('A-2003', 'Orange Money', 'LRD', 2500, 'PP231209.1130.C77777', 'Hawa', 30);
    P('A-2004', 'MTN MoMo', 'LRD', 800, 'XYZ123', 'Hawa', 20);           // typed a wrong ID, but the money came
    P('A-2005', 'Orange Money', 'LRD', 2500, 'PP231209.1130.C77777', 'Hawa', 10);   // the same ID as A-2003: an old message shown again
  });
  await L.click('nav.nav a[data-v=today]'); await L.waitForSelector('text=Same transaction ID on two sales');
  ok(true, 'Today warns at once when the same transaction ID is used on two sales');
  await L.click('nav.nav a[data-v=checks]'); await L.waitForSelector('#mc-dup');
  ok((await L.textContent('#mc-dup')).includes('A-2003') && (await L.textContent('#mc-dup')).includes('A-2005'), 'Checks names both sales that used the same transaction ID');
  await L.fill('#mc-text', `You have received L$1,500.00 from 0777123456. Orange Money Trans ID: PP231209.1012.A12345. New balance L$45,000.

Y'ello! You have received USD 12.00 from 0886111222. Financial Transaction Id: MP231209.1100.B55555.

You have received LRD 800.00 from 0886333444 on MTN MoMo. Transaction ID: MP231209.1145.D99999

You have received L$2,500.00 from 0777999888. Trans ID: PP231209.1130.C77777

You have received L$3,000.00 from 0777444555. Trans ID: PP231209.1150.E12121

You have sent L$500.00 to 0777000999. Trans ID: PP231209.1200.F00000`);
  await L.click('[data-act=mc_run]'); await L.waitForSelector('#mc-miss');
  const miss = await L.textContent('#mc-miss'), extra = await L.textContent('#mc-extra'), all = await L.textContent('#mc-all');
  ok(miss.includes('A-2005') && !miss.includes('A-2003') && (await L.locator('#mc-miss .li').count()) === 1, 'the second sale with the same ID is the one whose money is not in the messages');
  ok(all.includes('found by amount') && (await L.locator('#mc-all .tag.green').count()) === 4, 'four sales are found (one by amount, when the cashier typed a wrong ID)');
  ok(extra.includes('3,000') && !extra.includes('500.00 to'), 'money in the phone with no sale is listed; money sent out is left out');
  await shot(L, 'lt-1-momo-check'); await phoneShot(L, 'lt-1b-momo-check-phone');
  await L.click('[data-act=mc_save]'); await synced(L);
  const mc = (await db(`select seen, missing, missing_usd, lines from momo_checks where business_id = '${luckyId}'`))[0];
  ok(mc && mc.seen === 4 && mc.missing === 1 && Math.abs(Number(mc.missing_usd) - 2500 / 185) < 0.01 && mc.lines.length === 5, 'the check is saved in the database: 4 found, 1 missing (L$2,500)');
  await L.click('nav.nav a[data-v=today]'); await L.waitForSelector('text=Mobile money missing: 1 sale');
  ok(true, 'Today shows the missing mobile money until it is sorted out');

  // ---------- 2. missing stock ----------
  await local(L, async () => {
    const S = await import('/js/store.js'), at = new Date(Date.now() - 5 * 86400000).toISOString();
    const add = (name, qty, cost, sold) => { const s = S.save('stock_items', { name, unit: 'piece', reorder_level: 5, cost, cost_currency: 'USD', active: true });
      S.save('stock_moves', { stock_item_id: s.id, kind: 'purchase', qty, cost, ref: 'Delivery', by_name: 'Lucky', at });
      if (sold) S.save('stock_moves', { stock_item_id: s.id, kind: 'sale', qty: sold, ref: 'A-1', by_name: 'James', at }); };
    add('Milo tin', 40, 4, 20); add('Peak milk', 100, 1, 50); add('Bathing soap', 60, 0.5, 0);
  });
  await L.click('nav.nav a[data-v=checks]'); await L.click('[data-act=ck_tab][data-v=stock]'); await L.click('[data-act=sc_start]');
  await L.waitForSelector('#sc-list');
  ok(!(await L.textContent('#sc-list')).includes('20') , 'the count sheet does not show what the app expects (an honest count)');
  await L.fill('#sc-list [aria-label="Milo tin counted"]', '15'); await L.fill('#sc-list [aria-label="Peak milk counted"]', '50'); await L.fill('#sc-list [aria-label="Bathing soap counted"]', '62');
  await phoneShot(L, 'lt-2-count-sheet');
  await L.click('[data-act=sc_save]'); await L.waitForSelector('#sc-result');
  const res = await L.textContent('#sc-result');
  ok(res.includes('$20.00 missing') && res.includes('Milo tin') && res.includes('-5') && res.includes('+2'), 'after saving: 5 Milo tins missing ($20 at cost), 2 soaps more than expected');
  ok((await L.textContent('#sc-items')).includes('25%'), 'the report shows the missing tins against what was sold (5 of 20 = 25%)');
  await shot(L, 'lt-3-missing-stock');
  await synced(L);
  const sc = (await db(`select missing_usd, lines from stock_checks where business_id = '${luckyId}'`))[0];
  ok(sc && Number(sc.missing_usd) === 20 && sc.lines.length === 3, 'the stock check is saved in the database');
  ok(await local(L, async () => { const S = await import('/js/store.js'), K = await import('/js/views/stock.js'); return K.onHand(S.all('stock_items', s => s.name === 'Milo tin')[0].id); }) === 15, 'stock now shows the counted number');
  await L.click('nav.nav a[data-v=today]'); await L.waitForSelector('text=Stock check: $20.00 of goods missing');
  ok(true, 'Today shows the goods missing at the last count');

  // ---------- 3. expiry: discount before it spoils ----------
  const cp = await setupOwner('Dr. Kpadeh', 'owner@care.test', '4321'), C = cp.page;
  await local(C, async () => {
    const S = await import('/js/store.js'), day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10), ago = new Date(Date.now() - 20 * 86400000).toISOString();
    const add = (name, price, cur, cost, qty, sold, exp, batch) => { const s = S.save('stock_items', { name, unit: 'pack', reorder_level: 2, cost, cost_currency: 'USD', active: true });
      S.save('menu_items', { name, price, currency: cur, area: 'Products', station: 'none', active: true, options: [], stock_item_id: s.id, stock_per_sale: 1, recipe: [] });
      S.save('stock_moves', { stock_item_id: s.id, kind: 'purchase', qty, cost, batch, expiry: day(exp), by_name: 'Dr', at: ago });
      if (sold) S.save('stock_moves', { stock_item_id: s.id, kind: 'sale', qty: sold, batch, expiry: day(exp), by_name: 'Dr', at: ago }); };
    add('Coartem', 4, 'USD', 2.2, 30, 3, 10, 'C1');           // 27 left, sells ~0.1 a day, 10 days: discount
    add('Paracetamol strip', 50, 'LRD', 0.1, 100, 90, 40, 'P1');   // 10 left, sells 3 a day: will sell in time
    add('Cough syrup', 3, 'USD', 2.9, 10, 0, 5, 'S1');          // close to cost: never below what was paid
    add('Ibuprofen strip', 100, 'LRD', 0.3, 20, 5, -2, 'I1');   // expired
  });
  await C.click('nav.nav a[data-v=today]'); await C.waitForSelector('text=before they expire');
  ok(true, 'Today tells the pharmacy to discount products before they expire');
  await C.click('text=before they expire'); await C.waitForSelector('#xd-disc');
  const disc = await C.textContent('#xd-disc');
  ok(disc.includes('Coartem') && disc.includes('20% off') && disc.includes('$3.20'), 'Coartem (10 days left, selling slowly) gets 20% off: $3.20 instead of $4');
  ok(disc.includes('Cough syrup') && disc.includes('at cost, no lower'), 'Cough syrup is not discounted below what was paid');
  ok(!disc.includes('Paracetamol') && (await C.textContent('#app')).includes('will sell in time'), 'Paracetamol sells fast enough: no discount');
  ok((await C.textContent('#xd-gone')).includes('Ibuprofen'), 'the expired batch is listed to take off the shelf');
  await shot(C, 'lt-4-expiry'); await phoneShot(C, 'lt-4b-expiry-phone');
  await C.click('#xd-disc .li:has-text("Coartem") [data-act=xd_open]'); await C.waitForSelector('#xd-price');
  ok(await C.inputValue('#xd-price') === '3.2', 'the discount window starts at the suggested price');
  await C.click('[data-act=xd_save]');
  const mi = await local(C, async () => { const S = await import('/js/store.js'); const m = S.all('menu_items', x => x.name === 'Coartem')[0]; return [m.price, m.was_price]; });
  ok(mi[0] === 3.2 && mi[1] === 4, 'Coartem is on sale at $3.20 (was $4.00), shown crossed out on the till');
  await C.click('#xd-gone [data-act=xd_off]'); await C.click('#modal [data-act=_askyes]');
  await C.waitForTimeout(300);
  ok(await local(C, async () => { const S = await import('/js/store.js'), K = await import('/js/views/stock.js'); return K.onHand(S.all('stock_items', s => s.name === 'Ibuprofen strip')[0].id); }) === 0, 'the expired strips are written off');
  await C.evaluate(() => { window.open = u => { window.__wa = u; return null; }; });
  await C.click('[data-act=xd_tell]'); await C.click('[data-act=sd_wa]');
  ok(decodeURIComponent(await C.evaluate(() => window.__wa)).includes('Coartem: $3.20 (was $4.00)'), '"Tell customers" writes a WhatsApp message with the sale prices');
  await C.click('#modal [data-act=mclose]').catch(() => {});

  // ---------- 4. payroll with NASSCORP, payslips on WhatsApp ----------
  await local(L, async () => { const S = await import('/js/store.js'); S.save('staff', { name: 'James Toe', role: 'cashier', active: true, pay_rate: 200, pay_unit: 'month', phone: '0886 444 555', staff_no: 'ST-0002' }); });
  await L.click('nav.nav a[data-v=team]'); await L.waitForSelector('#tm-gov');
  await L.check('#tm-nass'); await L.check('#tm-paye'); await L.click('[data-act=tm_gov]'); await L.waitForTimeout(400);
  await L.click('tr:has-text("James Toe") [data-act=tm_pay]'); await L.waitForSelector('#tp-nass');
  ok((await L.textContent('#tp-nass')).includes('$8.00'), 'NASSCORP 4% of $200 ($8) comes out of James\'s pay');
  ok((await L.textContent('#modal')).includes('also pays NASSCORP $12.00'), 'the business part (4% pension + 2% work injury = $12) is shown too');
  await L.evaluate(() => { window.open = u => { window.__wa = u; return null; }; });
  await L.click('[data-act=tm_paygo]'); await L.waitForSelector('[data-act=sd_wa]'); await L.click('[data-act=sd_wa]');
  const slipTxt = decodeURIComponent(await L.evaluate(() => window.__wa));
  ok(slipTxt.startsWith('https://wa.me/231886444555') && slipTxt.includes('NASSCORP: −$8.00') && slipTxt.includes('PAYE'), 'the payslip goes to James on WhatsApp with NASSCORP and PAYE');
  await L.click('#modal [data-act=mclose]').catch(() => {});
  await synced(L);
  const pr = (await db(`select nass, nass_er, paye, net from payroll where business_id = '${luckyId}'`))[0];
  ok(Number(pr.nass) === 8 && Number(pr.nass_er) === 12 && Math.abs(Number(pr.net) - (200 - 8 - Number(pr.paye))) < 0.01, `the payslip is saved with NASSCORP $8 + $12 and net $${pr.net}`);
  ok((await L.textContent('#tm-gov')).includes('$20.00'), 'Staff shows NASSCORP to pay for the month: $20');
  await L.click('[data-act=tm_sendall]'); await L.waitForSelector('#tm-sl');
  ok((await L.locator('#tm-sl .li').count()) === 1, '"Send payslips" lists everyone paid this month, one tap each');
  await L.waitForTimeout(600); await shot(L, 'lt-5-send-payslips'); await L.click('#modal [data-act=mclose]');
  const nass = await local(L, async () => (await import('/js/views/taxes.js')).taxItems().find(x => x.kind === 'nass'));
  ok(nass && Math.abs(nass.amountUsd - 20) < 0.01 && nass.title.startsWith('NASSCORP'), 'Taxes lists NASSCORP for the month ($20) with the date to pay by');
  await L.evaluate(() => document.querySelector('#tm-gov').scrollIntoView()); await shot(L, 'lt-6-payroll-nasscorp');

  // ---------- 5. demo mode ----------
  const { ctx: dctx, page: D } = await newPage('demo');
  let calls = 0; D.on('request', r => { if (r.url().includes('/__db/')) calls++; });
  await D.goto(BASE + '/?demo=restaurant'); await D.waitForSelector('#lg-demo', { timeout: 30000 });
  ok((await D.textContent('#lg-demo')).includes('1234') && (await D.textContent('.lg-brand')).includes('Mama Musu Kitchen'), 'the demo opens a sample restaurant with the PINs shown on the lock screen');
  ok(await D.locator('#lg-demo + .lg-demo-acts [data-act=dm_exit]').count() === 1, 'the demo lock screen has "Start my own business", so people can leave before signing in');
  await D.click('.lg-person:has-text("Grace Owner")'); await pinIn(D, '1234'); if (await D.locator('.keypad').count()) await D.click('[data-act=lg_go]'); await D.waitForSelector('nav.nav');
  await D.click('nav.nav a[data-v=today]'); await D.waitForSelector('.demobar');
  ok(await D.locator('.td-quick .td-q').count() >= 5 && (await D.textContent('.td-quick')).includes('Quote or invoice'), 'Today starts with quick buttons: New sale, Quote or invoice, Stock, Money…');
  const rcp = await local(D, async () => {
    const S = await import('/js/store.js'), P = await import('/js/views/pay.js'), K = await import('/js/pdfkit.js'), Pr = await import('/js/print.js');
    const o = S.all('orders', x => x.status === 'paid')[0]; P.showReceipt(o.id);
    const names = []; for (const opts of [{}, { invoice: true }, { quote: true }]) names.push((await Pr.capturePdf(() => K.receiptA4(o, opts))).filename);
    return { names, total: document.querySelector('#modal .rp-total').textContent, btns: ['rc_print', 'rc_a4', 'rc_inv', 'rc_send'].every(a => document.querySelector(`#modal [data-act=${a}]`)), font: getComputedStyle(document.querySelector('#modal .rp')).fontWeight };
  });
  ok(rcp.btns && /TOTAL\s*\$/.test(rcp.total) && Number(rcp.font) >= 700, 'the receipt is bold with a big TOTAL, and has Print, A4 receipt, Invoice and WhatsApp buttons');
  ok(rcp.names[0].startsWith('Receipt ') && rcp.names[1].startsWith('Invoice ') && rcp.names[2].startsWith('Quotation Q-'), `a sale makes an A4 receipt, an invoice and a quotation (${rcp.names.join(', ')})`);
  await D.click('#modal [data-act=mclose]').catch(() => {});
  ok(await D.locator('.today .td-sales').count() === 1 && (await D.textContent('.demobar')).includes('made-up data'), 'the owner is in, with a band saying it is a demo');
  const ds = await local(D, async () => { const S = await import('/js/store.js'); return [S.all('orders').length, S.all('menu_items').length, document.querySelector('#syncpill').textContent.trim()]; });
  ok(ds[0] > 80 && ds[1] >= 8 && ds[2] === 'Demo', `two weeks of sample sales (${ds[0]}) and ${ds[1]} products; the sync button says Demo`);
  const dn = await local(D, async () => { const S = await import('/js/store.js'), M = await import('/js/model.js'); const next = M.nextNumber(); const used = new Set(S.all('orders').map(o => o.number)); return [next, used.has(next)]; });
  ok(!dn[1], `the first sale in the demo gets a new receipt number (${dn[0]}), not one of the sample receipts`);
  await shot(D, 'lt-7-demo-today'); await phoneShot(D, 'lt-7b-demo-phone');
  await D.click('nav.nav a[data-v=checks]'); await D.waitForSelector('#mc-tiles');
  await D.click('nav.nav a[data-v=sell]').catch(() => D.click('nav.nav a[data-v=tables]'));
  ok(calls === 0 && (await db(`select count(*)::int as n from businesses where name = 'Mama Musu Kitchen'`))[0].n === 0, 'the demo never calls the online database');
  await D.click('[data-act=dm_type]'); await D.click('#dm-types [data-v=pharmacy]'); await D.waitForSelector('#lg-demo', { timeout: 30000 });
  ok((await D.textContent('.lg-brand')).includes('Good Health Pharmacy'), 'another business type can be shown: the demo starts again as a pharmacy');
  await D.click('.lg-person:has-text("Grace Owner")'); await pinIn(D, '1234'); if (await D.locator('.keypad').count()) await D.click('[data-act=lg_go]'); await D.waitForSelector('nav.nav');
  await D.click('nav.nav a[data-v=checks]'); await D.click('[data-act=ck_tab][data-v=expiry]'); await D.waitForSelector('#xd-gone');
  ok(true, 'the demo pharmacy shows expiring medicine with discounts');
  await D.click('[data-act=dm_exit]'); await D.waitForSelector('.su-card', { timeout: 20000 });
  ok(await D.evaluate(() => !localStorage.getItem('bd-demo')) && await D.locator('#su-pw2').count() === 1, '"Start my own business" leaves the demo and opens "Create your login"');
  await D.click('[data-act=su_mode][data-v=signin]'); await D.click('#su-demo summary'); await D.click('[data-act=su_demo][data-v=shop]'); await D.waitForSelector('#lg-demo', { timeout: 30000 });
  ok((await D.textContent('.lg-brand')).includes('Kollie General Store'), 'the first screen has "See a demo" for people who are just looking');
  await dctx.close();
  // a real business on the same device is not touched by a demo
  await L.goto(BASE + '/?demo=bar'); await L.waitForSelector('#lg-demo', { timeout: 30000 });
  await L.click('[data-act=dm_exit]').catch(() => {}); await L.waitForSelector('.su-card', { timeout: 20000 }).catch(() => {});
  await L.evaluate(() => { localStorage.removeItem('bd-demo'); }); await L.goto(BASE + '/'); await L.waitForSelector('.lg-person, nav.nav');
  ok((await L.textContent('body')).includes('Lucky'), 'after a demo, the real business on the device is still there');

  // ---------- 6. resellers ----------
  await adm.click('[data-act=reload]'); await adm.click('.side [data-act=go][data-v=resellers]'); await adm.waitForSelector('#rs-name');
  await adm.fill('#rs-name', 'Moses Agent'); await adm.fill('#rs-email', 'moses@agent.test'); await adm.fill('#rs-phone', '0777 101 202'); await adm.fill('#rs-code', 'ag-moses');
  await adm.fill('#rs-pct', '20'); await adm.fill('#rs-payto', '0777 101 202'); await adm.click('[data-act=rssave]'); await adm.waitForSelector('#rs-list td:has-text("AG-MOSES")');
  ok(true, 'Abel adds a reseller with a code and a 20% cut');
  await adm.fill('#rs-name', 'Bad'); await adm.fill('#rs-email', 'owner@lucky.test'); await adm.fill('#rs-code', 'BAD'); await adm.click('[data-act=rssave]'); await adm.waitForTimeout(500);
  ok((await db(`select count(*)::int as n from resellers`))[0].n === 1, 'a client owner\'s email cannot be a reseller');
  await adm.click('.side [data-act=go][data-v=clients]');
  const { page: R } = await newPage('reseller');
  await R.goto(BASE + '/reseller.html'); await R.click('text=First time? Create your login');
  await R.fill('#r-email', 'moses@agent.test'); await R.fill('#r-pw', 'agent-pass-1'); await R.click('[data-act=signup]');
  await R.waitForSelector('#r-stats');
  ok((await R.textContent('.adm-top')).includes('AG-MOSES') && (await R.textContent('.adm-top')).includes('20%'), 'the reseller signs in and sees their code and cut');
  await R.click('[data-act=add]'); await R.fill('#n-name', 'Blessed Bar'); await R.selectOption('#n-type', 'bar'); await R.fill('#n-email', 'owner@blessed.test'); await R.fill('#n-phone', '0886 777 888');
  await R.click('[data-act=addgo]'); await R.waitForSelector('#r-done');
  ok((await R.textContent('#r-clients')).includes('Blessed Bar') && (await R.getAttribute('#r-done a', 'href')).includes('wa.me/231886777888'), 'the reseller signs up a client and gets a WhatsApp welcome message for the owner');
  await shot(R, 'lt-8-reseller-page'); await phoneShot(R, 'lt-8b-reseller-phone');
  const bb = (await db(`select b.id, b.plan, r.code from businesses b join resellers r on r.id = b.reseller_id where b.name = 'Blessed Bar'`))[0];
  ok(bb && bb.plan === 'Trial' && bb.code === 'AG-MOSES', 'the new client starts on the free trial, linked to the reseller');
  ok((await db(`select count(*)::int as n from invites where business_id = '${bb.id}' and email = 'owner@blessed.test'`))[0].n === 1, 'the owner can create their login with their email');
  // the client pays; Abel confirms; the reseller earns 20%
  await db(`insert into licence_payments (business_id, kind, plan, billing, months, amount_usd, method, ref, payer_phone) values ('${bb.id}', 'renewal', 'Business', 'monthly', 1, 25, 'Orange Money', 'PPRES.0001', '0886777888')`);
  await adm.click('[data-act=reload]'); await adm.click('.side [data-act=go][data-v=payments]'); await adm.waitForSelector('[data-act=confirm]');
  adm.once('dialog', d => d.accept()); await adm.click('.side [data-act=go][data-v=payments]'); await adm.click('[data-act=confirm]'); await adm.waitForTimeout(800);
  const er = (await db(`select amount_usd, status from reseller_earnings`))[0];
  ok(er && Number(er.amount_usd) === 5 && er.status === 'owed', 'when Abel confirms the client\'s $25 payment, the reseller earns $5');
  await R.reload(); await R.waitForSelector('#r-owed');
  ok((await R.textContent('#r-owed')).includes('$5.00') && (await R.textContent('#r-money')).includes('Coming'), 'the reseller sees $5 coming to them');
  await adm.click('.side [data-act=go][data-v=resellers]'); await adm.waitForSelector('[data-act=rspay]');
  ok((await adm.textContent('#rs-list')).includes('US$ 5.00'), 'the console shows $5 to pay the reseller');
  await adm.waitForTimeout(700); await shot(adm, 'lt-9-console-resellers');
  adm.once('dialog', d => d.accept('PP-PAYOUT-1')); await adm.click('[data-act=rspay]'); await adm.waitForTimeout(800);
  ok((await db(`select status, paid_ref from reseller_earnings`))[0].paid_ref === 'PP-PAYOUT-1', 'Abel marks it paid with the transaction ID of the money he sent');
  await adm.click('.side [data-act=go][data-v=clients]');
  ok((await adm.textContent('tr:has-text("Blessed Bar")')).includes('via AG-MOSES'), 'the console client list shows which reseller brought each client');
  const { page: X } = await newPage('stranger-reseller');
  await X.goto(BASE + '/reseller.html'); await X.click('text=First time? Create your login');
  await X.fill('#r-email', 'someone@else.test'); await X.fill('#r-pw', 'random-pass-1'); await X.click('[data-act=signup]');
  await X.waitForSelector('text=Not a reseller yet');
  ok(true, 'someone not on the reseller list cannot open the reseller page');
  // a client owner cannot set their own reseller
  const agId = (await db(`select id from resellers where code = 'AG-MOSES'`))[0].id;
  const lkErr = await local(L, async id => { const Y = await import('/js/sync.js'); const r = await Y.client().from('businesses').update({ reseller_id: id }).eq('name', 'Lucky Shop').select(); return r.error ? r.error.message : 'changed'; }, agId);
  ok(/Only the product owner/.test(lkErr) && (await db(`select reseller_id from businesses where name = 'Lucky Shop'`))[0].reseller_id === null, 'a client cannot set a reseller on their own business');
  const real = errors.filter(e => !/Failed to fetch|ERR_INTERNET_DISCONNECTED/.test(e));
  ok(real.length === 0, 'no errors in the browser' + (real.length ? ': ' + real.join(' | ') : ''));
  console.log(`\nALL ${passed} LAUNCH TOOL TESTS PASSED`);
} catch (e) {
  console.error(e.message || e);
  if (errors.length) console.error('Browser errors:\n' + errors.join('\n'));
  for (const [n, p] of pages) await p.screenshot({ path: path.join(SHOTS, 'fail-' + n + '.png') }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close(); await srv.close();
}
