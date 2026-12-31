// End-to-end test of Phases 1 and 2 in a real browser:
//  1. The product owner signs up to the console and adds three clients of different types.
//  2. Each client owner creates their login, sets up a device and sees only their own parts.
//  3. The shop sells with the internet OFF, and the sale uploads when it comes back.
//  4. No client can see another client's products or sales.
// Usage: PGHOST=/tmp/pg PGPORT=5433 node tests/ui/run.mjs   (needs Chrome and a local PostgreSQL)
import { execSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { startServer } from './server.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const DB = 'laala_ui_test', PORT = 8099, BASE = `http://localhost:${PORT}`;
const SHOTS = path.join(ROOT, 'tests/ui/shots'); fs.mkdirSync(SHOTS, { recursive: true });
const MOCK = fs.readFileSync(path.join(ROOT, 'tests/ui/mock-supabase.js'), 'utf8');
let passed = 0;
const ok = (cond, msg) => { if (!cond) throw new Error('FAILED: ' + msg); passed++; console.log('PASS: ' + msg); };

// fresh database with the real setup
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
const db = async sql => (await srv.pool.query(sql)).rows;
// Wait until this device has uploaded everything.
async function synced(page, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await page.evaluate(async () => (await import('/js/store.js')).pendingCount()) === 0) return true;
    await page.waitForTimeout(300);
  }
  throw new Error('FAILED: device did not finish uploading');
}

try {
  { // every app file is saved for offline use
    const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const files = [...fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js')).map(f => 'js/' + f), ...fs.readdirSync(path.join(ROOT, 'js/views')).map(f => 'js/views/' + f)];
    const miss = files.filter(f => !sw.includes("'" + f + "'"));
    ok(!miss.length, 'every app file works offline (in sw.js)' + (miss.length ? ': missing ' + miss.join(', ') : ''));
  }
  { // each business's look: every theme and background keeps words readable
    const T = await import(path.join(ROOT, 'js/theme.js'));
    const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
    const bad = [];
    for (const th of [...T.THEMES, { name: 'very light', main: '#f6f0a8', accent: '#ffffff', menu: '#fafafa' }, { name: 'very dark', main: '#050505', accent: '#101010', menu: '#000000' }, { name: 'bright background', main: '#ff00aa', accent: '#00ffaa', menu: '' }]) for (const bg of [th.bg || '#ffff00', ...T.BGS.map(x => x[0]), '#808080', '#ff0000']) {
      const g = bg, v = T.themeVars({ main: th.main, accent: th.accent, menu: th.menu, bg });
      const pairs = [['white on buttons', v['--flame'], '#ffffff', 4.5], ['white on side menu', v['--brand'], '#ffffff', 7], ['text on cards', v['--surface'], v['--ink'], 7], ['hints on cards', v['--surface'], v['--mut'], 4.5], ['words on the second colour', v['--gold'], v['--on-gold'], 4.5], ['second-colour words on cards', v['--surface'], v['--gold-ink'], 4.5]];
      for (const [what, a, b, need] of pairs) if (T.contrast(rgb(a), rgb(b)) < need) bad.push(`${th.name}/${g}: ${what} ${T.contrast(rgb(a), rgb(b)).toFixed(1)}`);
    }
    ok(!bad.length, 'every full colour theme (12 ready ones, very light, very dark and very bright own colours) on every background keeps words readable' + (bad.length ? ': ' + bad.join('; ') : ''));
  }
  // ---------- 1. product owner console ----------
  const { page: adm } = await newPage('console');
  await adm.goto(BASE + '/admin.html');
  await adm.click('text=First time? Create your login');
  await adm.fill('#a-email', 'abel@product.test'); await adm.fill('#a-pw', 'secret-pass-1');
  await adm.click('[data-act=signup]');
  await adm.waitForSelector('text=No clients yet');
  ok(true, 'product owner creates the console login and becomes the product owner');

  async function addClient(name, type, email, extra = {}) {
    if (!(await adm.locator('[data-act=new]').count())) await adm.click('.side [data-act=go][data-v=clients]');
    await adm.click('[data-act=new]');
    await adm.fill('#c-name', name); await adm.selectOption('#c-type', type); await adm.fill('#c-email', email);
    if (extra.billing) await adm.selectOption('#c-billing', extra.billing);
    if (extra.months) await adm.click(`[data-act=add][data-m="${extra.months}"]`);
    if (extra.tick) await adm.check(`[data-mod=${extra.tick}]`);
    await adm.click('[data-act=save]');
    await adm.waitForSelector(`td:has-text("${name}")`);
  }
  await addClient('Mama Shop', 'shop', 'owner1@shop.test', {});
  await addClient('Sunrise Pharmacy', 'pharmacy', 'owner2@pharmacy.test', { billing: 'annual', months: 12 });
  await addClient('Riverside Restaurant', 'restaurant', 'owner3@food.test', { tick: 'rooms' });
  await shot(adm, '1-console');
  ok((await adm.locator('tbody tr').count()) === 3, 'console lists the 3 clients');
  const biz = await db(`select name, type, billing, licence_until, modules from businesses order by name`);
  ok(biz.find(b => b.name === 'Sunrise Pharmacy').billing === 'annual', 'pharmacy is on annual billing');
  ok(biz.find(b => b.name === 'Riverside Restaurant').modules.rooms === true, 'restaurant got Rooms switched on as an extra');
  ok(biz.every(b => b.licence_until), 'every client has a paid-until date');

  // ---------- 2. a client owner sets up ----------
  let termsChecked = false;
  async function setupOwner(name, email, pin) {
    const { ctx, page } = await newPage(name);
    await page.goto(BASE + '/');
    await page.click('text=Create your login');
    await page.fill('#su-email', email); await page.fill('#su-pw', 'owner-pass-1'); await page.fill('#su-pw2', 'owner-pass-1');
    if (!termsChecked) { await page.click('[data-act=su_signup]'); await page.waitForSelector('.warnbox'); ok((await page.textContent('.warnbox')).includes('accept the Terms of use'), 'a login cannot be created without accepting the Terms of use'); termsChecked = true;
      await page.fill('#su-pw', 'owner-pass-1'); await page.fill('#su-pw2', 'owner-pass-1');
      ok(await page.locator('.su-steps [aria-current=step]').count() === 1 && await page.getAttribute('.warnbox', 'role') === 'alert', 'device sign-in shows the step you are on, and problems are read out by screen readers');
      await page.click('[data-act=su_eye]'); ok(await page.getAttribute('#su-pw', 'type') === 'text', 'the password can be shown to check it');
      await page.click('[data-act=su_eye]'); ok(await page.getAttribute('#su-pw', 'type') === 'password', 'and hidden again'); }
    await page.check('#su-terms'); await page.click('[data-act=su_signup]');
    await page.waitForSelector('#su-dev', { timeout: 20000 });
    await page.fill('#su-dev', 'Front counter'); await page.click('[data-act=su_device]');
    await page.fill('#su-name', name); await page.fill('#su-pin', pin); await page.fill('#su-pin2', pin);
    await page.click('[data-act=su_owner]');
    await page.waitForSelector('nav.nav');
    return { ctx, page };
  }
  const navOf = async page => (await page.locator('nav.nav a').allTextContents()).map(t => t.replace(/\d+$/, '').trim());

  const shop = await setupOwner('Mama Kebeh', 'owner1@shop.test', '1234');
  let nav = await navOf(shop.page);
  ok(nav.includes('Sell') && !nav.includes('Tables') && !nav.includes('Kitchen') && !nav.includes('Rooms'), 'shop sees Sell and no Tables, Kitchen or Rooms: ' + nav.join(', '));
  ok(await shop.page.locator('.today .td-sales').count() === 1, 'the owner opens on the Today screen');
  ok((await shop.page.textContent('.today')).includes('Close the day and send report'), 'Today has the close-the-day button');
  await shop.page.click('nav.nav a[data-v=sell]');
  ok(await shop.page.locator('input.search').count() === 1, 'Sell opens the till');
  ok((await shop.page.getAttribute('input.search', 'placeholder')).includes('barcode'), 'shop till has a barcode box');
  const cats = await shop.page.evaluate(async () => (await import('/js/store.js')).all('categories').map(c => c.name));
  ok(cats.includes('Household'), 'shop starts with shop groups (' + cats.length + ')');

  // add two products (as the owner would in Settings)
  await shop.page.evaluate(async () => {
    const S = await import('/js/store.js');
    const cat = S.all('categories')[0].id;
    S.save('menu_items', { name: 'Rice 25kg bag', category_id: cat, area: 'Products', station: 'none', price: 30, currency: 'USD', active: true, options: [], barcode: '6001234567890', sort: 0 });
    S.save('menu_items', { name: 'Bar soap', category_id: cat, area: 'Products', station: 'none', price: 150, currency: 'LRD', active: true, options: [], sort: 1 });
  });
  await synced(shop.page);
  const se = await shop.page.evaluate(async () => (await import('/js/store.js')).meta.syncErrors || []);
  ok((await db(`select count(*)::int n from menu_items`))[0].n === 2, 'shop products upload to the online database' + (se.length ? ' ' + JSON.stringify(se) : ''));

  // ---------- 3. sell with the internet OFF ----------
  await shop.ctx.setOffline(true);
  await shop.page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await shop.page.waitForSelector('.sync.off');
  await shop.page.fill('input.search', '6001234567890'); await shop.page.press('input.search', 'Enter');
  await shop.page.click('.it:has-text("Bar soap")');
  await shop.page.waitForSelector('.ln:has-text("Rice 25kg bag")');
  await shot(shop.page, '2-shop-till-offline');
  await shop.page.click('[data-act=od_pay]');
  if (await shop.page.locator('#sh-fu').count()) { await shop.page.fill('#sh-fu', '20'); await shop.page.fill('#sh-fl', '1000'); await shop.page.click('[data-act=sh_opengo]'); }
  await shop.page.waitForSelector('#py-amt');
  await shop.page.click('[data-act=py_m][data-v=om]');
  ok(await shop.page.locator('[data-act=py_m][data-v=account]').count() === 1, 'shop can sell on credit (pay later)');
  ok(await shop.page.locator('#py-code').count() === 0, 'shop has no rewards code box (rewards not switched on)');
  await shop.page.click('.chip:has-text("Exact")');
  await shop.page.fill('#py-ref', 'MP2612.1234.A');
  await shop.page.click('[data-act=py_add]');
  await shop.page.waitForSelector('#modal :text("Paid")');
  await shot(shop.page, '3-shop-receipt-offline');
  const rcpt = await shop.page.textContent('#modal');
  ok(rcpt.includes('MAMA SHOP') && rcpt.includes('Orange Money') && !rcpt.includes('Table:'), 'receipt shows the shop name and Orange Money, and no table');
  ok((await shop.page.textContent('#modal .paid')).includes('Orange Money'), 'the paid screen shows the amount and Orange Money');
  await shop.page.click('#modal button:has-text("New sale")');
  const waiting = await shop.page.evaluate(async () => (await import('/js/store.js')).pendingCount());
  ok(waiting > 0, 'sale saved on the device while offline (' + waiting + ' changes waiting)');
  ok((await db(`select count(*)::int n from payments`))[0].n === 0, 'nothing reached the online database while offline');
  ok(await shop.page.locator('input.search').count() === 1, 'after the sale the till is ready for the next customer');

  await shop.ctx.setOffline(false);
  await shop.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await synced(shop.page);
  const pays = await db(`select p.method, p.currency, p.amount, p.ref, b.name from payments p join businesses b on b.id = p.business_id`);
  ok(pays.length === 1 && pays[0].method === 'Orange Money' && pays[0].name === 'Mama Shop', 'when the internet is back, the Orange Money payment uploads to Mama Shop');
  const ord = await db(`select o.status, o.total_usd, o.total_lrd, o.rate from orders o`);
  ok(ord.length === 1 && ord[0].status === 'paid', 'the sale is recorded as paid (US$' + ord[0].total_usd + ' / L$' + ord[0].total_lrd + ' at L$' + ord[0].rate + ')');

  // ---------- 4. other clients ----------
  const ph = await setupOwner('Dr. Sirleaf', 'owner2@pharmacy.test', '4321');
  nav = await navOf(ph.page);
  ok(nav.includes('Sell') && !nav.includes('Tables'), 'pharmacy sees Sell and no Tables');
  const phView = await ph.page.evaluate(async () => { const S = await import('/js/store.js'); return { items: S.all('menu_items').length, orders: S.all('orders').length, pays: S.all('payments').length, staff: S.all('staff').map(s => s.name) }; });
  ok(phView.items === 0 && phView.orders === 0 && phView.pays === 0, 'pharmacy cannot see the shop\'s products, sales or payments');
  ok(phView.staff.length === 1 && phView.staff[0] === 'Dr. Sirleaf', 'pharmacy sees only its own staff');
  const phCats = await ph.page.evaluate(async () => (await import('/js/store.js')).all('categories').map(c => c.name));
  ok(phCats.includes('Malaria'), 'pharmacy starts with pharmacy groups');
  await shot(ph.page, '4-pharmacy-till');

  const rs = await setupOwner('Chef Musu', 'owner3@food.test', '1111');
  nav = await navOf(rs.page);
  ok(nav.includes('Tables') && nav.includes('Kitchen') && nav.includes('Rooms'), 'restaurant sees Tables, Kitchen and the extra Rooms part: ' + nav.join(', '));
  ok((await rs.page.evaluate(async () => (await import('/js/store.js')).all('floor_tables').length)) === 8, 'restaurant starts with 8 tables');
  await shot(rs.page, '5-restaurant');

  // settings shows the plan
  await shop.page.click('nav.nav a[data-v=settings]');
  await shop.page.click('.sg-row[data-to=pl-card]');
  await shop.page.waitForSelector('text=Your plan');
  ok((await shop.page.textContent('body')).includes('Shop or store'), 'shop owner sees their business type in Settings');
  await shot(shop.page, '6-shop-settings');

  // the new design: Today on a laptop and on a phone
  await shop.page.click('nav.nav a[data-v=today]'); await shop.page.waitForSelector('.today');
  ok((await shop.page.textContent('#td-sales')).includes('$'), 'Today shows sales in US$');
  await shot(shop.page, '7-today-laptop');
  await shop.page.click('[data-act=sh_cur][data-v=LRD]');
  ok((await shop.page.textContent('#td-sales')).includes('L$'), 'the US$/L$ switch shows Today in Liberian dollars');
  await shop.page.click('[data-act=sh_cur][data-v=USD]');
  await shop.page.setViewportSize({ width: 390, height: 844 });
  await shop.page.waitForTimeout(200);
  ok(await shop.page.isVisible('nav.tabs') && !(await shop.page.isVisible('nav.nav')), 'on a phone the menu moves to five tabs at the bottom');
  const tabs = (await shop.page.locator('nav.tabs button').allTextContents()).map(t => t.replace(/\d+$/, '').trim());
  ok(tabs.join(',') === 'Today,Sell,Stock,Money,More', 'phone tabs are Today, Sell, Stock, Money, More: ' + tabs.join(', '));
  await shot(shop.page, '8-today-phone');
  await shop.page.click('nav.tabs button[data-v=sell]'); await shop.page.waitForSelector('input.search');
  await shot(shop.page, '9-sell-phone');
  await shop.page.click('nav.tabs button[data-v=money]'); await shop.page.waitForSelector('.made');
  ok((await shop.page.textContent('.made')).includes('What you made'), 'Money shows money in, money out and what you made');
  await shot(shop.page, '10-money-phone');
  await shop.page.click('nav.tabs button[data-v=more]'); await shop.page.waitForSelector('.mgrid');
  ok((await shop.page.textContent('#main')).includes('Settings'), 'More lists the other screens, including Settings');
  await shot(shop.page, '11-more-phone');
  await shop.page.setViewportSize({ width: 1280, height: 800 });

  // every screen opens without errors, for each type
  async function visitAll(page, who) {
    for (const v of await page.locator('nav.nav a').evaluateAll(as => as.map(a => a.dataset.v))) {
      await page.click(`nav.nav a[data-v=${v}]`); await page.waitForTimeout(250);
      if (await page.locator('#modal .ov').count()) await page.click('#modal [data-act=mclose]').catch(() => {});
      ok(!(await page.textContent('#app')).includes('Something went wrong'), `${who}: the ${v} screen opens`);
    }
    await page.click('nav.nav a[data-v=settings]');
    for (const t of await page.locator('[data-act=st_tab]').evaluateAll(as => as.map(a => a.dataset.v))) {
      await page.click(`[data-act=st_tab][data-v=${t}]`); await page.waitForTimeout(150);
      ok(!(await page.textContent('#app')).includes('Something went wrong'), `${who}: settings tab ${t} opens`);
    }
  }
  await visitAll(shop.page, 'shop'); await visitAll(ph.page, 'pharmacy'); await visitAll(rs.page, 'restaurant');

  // the shop adds a product with a barcode in Settings
  await shop.page.click('nav.nav a[data-v=settings]'); await shop.page.click('[data-act=st_tab][data-v=menu]');
  await shop.page.click('[data-act=mn_edit][data-id=""]');
  await shop.page.waitForFunction(() => document.activeElement && document.activeElement.id === 'mi-name');
  ok(await shop.page.locator('#mi-bc').count() === 1, 'shop product form has a barcode box');
  ok(!(await shop.page.isVisible('#mi-on')), 'shop product form hides the online menu option');
  await shop.page.fill('#mi-name', 'Sugar 1kg'); await shop.page.fill('#mi-price', '1.25'); await shop.page.fill('#mi-bc', '600111');
  await shop.page.click('[data-act=pd_save]');
  await synced(shop.page);
  const sug = await db(`select barcode, station, area from menu_items where name = 'Sugar 1kg'`);
  ok(sug.length === 1 && sug[0].barcode === '600111' && sug[0].station === 'none' && sug[0].area === 'Products', 'a product added in Settings keeps its barcode and goes to no kitchen');
  const sugSt = await db(`select s.name, s.unit from menu_items m join stock_items s on s.id = m.stock_item_id where m.name = 'Sugar 1kg'`);
  ok(sugSt.length === 1, 'a shop product gets its own stock count automatically');

  // business types are the same in the app and the database
  const sqlTypes = (await db(`select pg_get_constraintdef(oid) d from pg_constraint where conname = 'businesses_type_check'`))[0].d;
  const appTypes = await adm.evaluate(async () => Object.keys((await import('/js/modules.js')).TYPES));
  ok(appTypes.every(t => sqlTypes.includes(`'${t}'`)), 'every business type in the app is allowed by the database');

  // ================= Phase 2: shop, pharmacy and boutique =================
  const isoIn = d => { const x = new Date(); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); };
  async function payOrange(page) {
    await page.click('[data-act=od_pay]');
    if (await page.locator('#sh-fu').count()) { await page.fill('#sh-fu', '0'); await page.fill('#sh-fl', '0'); await page.click('[data-act=sh_opengo]'); }
    await page.waitForSelector('#py-amt');
    await page.click('[data-act=py_m][data-v=om]');
    await page.click('.chip:has-text("Exact")');
    await page.fill('#py-ref', 'MP' + Date.now());
    await page.click('[data-act=py_add]');
    await page.waitForSelector('#modal .paid');
    await page.click('#modal button:has-text("New sale")');
  }
  async function newProduct(page, f) {
    await page.click('nav.nav a[data-v=settings]'); await page.click('[data-act=st_tab][data-v=menu]');
    await page.click('[data-act=mn_edit][data-id=""]');
    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'mi-name');   // the form puts the cursor in Name first
    await page.fill('#mi-name', f.name); await page.fill('#mi-price', String(f.price)); await page.fill('#pr-cost', String(f.cost));
    if (f.qty != null) await page.fill('#pr-qty', String(f.qty));
    if (f.batch) { await page.fill('#pr-batch', f.batch); await page.fill('#pr-exp', f.exp); }
    if (f.rx) await page.check('#pr-rx');
    if (f.imeis) { await page.check('#pr-serial'); await page.fill('#pr-imeis', f.imeis.join('\n')); await page.fill('#pr-warr', String(f.warr || 0)); }
    if (f.sizes) { await page.click(`[data-act=pd_sizeset]:has-text("${f.sizes}")`); await page.fill('#pr-cols', f.cols); await page.dispatchEvent('#pr-cols', 'input');
      for (const [id, n] of Object.entries(f.grid)) await page.fill('#' + id, String(n)); }
    await page.click('[data-act=pd_save]');
    await page.waitForSelector('#modal .ov', { state: 'detached' }).catch(() => {});
  }
  const local = (page, fn, arg) => page.evaluate(fn, arg);

  // ---- pharmacy: batches, expiry, prescriptions ----
  const P = ph.page;
  await newProduct(P, { name: 'Amoxicillin 500mg', price: 3, cost: 1.5, qty: 10, batch: 'B1', exp: isoIn(30), rx: true });
  ok((await P.locator('#modal .ov').count()) === 0, 'pharmacy adds a medicine with its batch, expiry date and "needs a prescription"');
  await newProduct(P, { name: 'Cough syrup', price: 2, cost: 1, qty: 5, batch: 'OLD1', exp: isoIn(-3) });
  await P.click('nav.nav a[data-v=stock]');
  await P.click('[data-act=pd_recv][data-id=""]');
  await P.selectOption('#rv-item', { label: 'Amoxicillin 500mg' });
  await P.waitForSelector('#rv-qty');
  await P.fill('#rv-qty', '20'); await P.fill('#rv-cost', '1.4'); await P.fill('#rv-batch', 'B2'); await P.fill('#rv-exp', isoIn(400));
  await P.click('[data-act=prv_save]');
  await P.waitForSelector('text=Received 20');
  ok((await P.textContent('.list')).includes('30'), 'receiving a second batch brings Amoxicillin to 30 in stock');
  await shot(P, '12-pharmacy-stock');
  ok((await P.textContent('#main')).includes('Expiring soon'), 'pharmacy stock shows the "Expiring soon" box');
  await P.click('nav.nav a[data-v=today]');
  const phToday = await P.textContent('.today');
  ok(phToday.includes('expired') && /expire within/.test(phToday), 'Today warns about the expired syrup and the batch expiring soon');
  await shot(P, '13-pharmacy-today');

  await P.click('nav.nav a[data-v=sell]');
  await P.click('.it:has-text("Cough syrup")');
  await P.waitForTimeout(300);
  ok((await P.locator('.ln').count()) === 0, 'the till refuses to sell medicine that has expired');
  await P.click('.it:has-text("Amoxicillin")');
  await P.waitForSelector('#rx-doc');
  ok(true, 'selling Amoxicillin asks for the prescription');
  await P.fill('#rx-doc', 'JFK Hospital'); await P.fill('#rx-pat', 'Musu Kollie');
  await P.click('[data-act=_rx_ok]');
  await P.waitForSelector('.ln:has-text("Amoxicillin")');
  for (let i = 0; i < 11; i++) await P.click('.ln [data-act=ln_inc]');
  await P.waitForSelector('.ln .ctl span:text-is("12")');
  await payOrange(P);
  const left = await local(P, async () => { const K = await import('/js/views/stock.js'); const S = await import('/js/store.js'); const m = S.all('menu_items', x => x.name === 'Amoxicillin 500mg')[0]; return K.batchesOf(m.stock_item_id).map(b => b.batch + ':' + b.qty).join(','); });
  ok(left === 'B1:0,B2:18', 'selling 12 takes all 10 from the batch that expires first, then 2 from the next (' + left + ')');
  await synced(P);
  const rxo = await db(`select rx from orders where rx is not null`);
  ok(rxo.length === 1 && rxo[0].rx[0].patient === 'Musu Kollie', 'the prescription is saved with the sale online');
  const bm = await db(`select count(*)::int n from stock_moves where batch is not null and kind = 'sale'`);
  ok(bm[0].n === 2, 'the two batch sales upload to the online database');
  // voiding the sale puts the medicine back in the same batches
  const back = await local(P, async () => { const K = await import('/js/views/stock.js'); const S = await import('/js/store.js'); const o = S.all('orders', x => x.status === 'paid')[0]; K.stockForOrder(o, 1); const m = S.all('menu_items', x => x.name === 'Amoxicillin 500mg')[0]; return K.batchesOf(m.stock_item_id).map(b => b.batch + ':' + b.qty).join(','); });
  ok(back === 'B1:10,B2:20', 'a voided sale goes back into the same batches (' + back + ')');

  // ---- pharmacy: insurance claims ----
  await P.click('nav.nav a[data-v=sell]');
  await P.click('.it:has-text("Amoxicillin")');
  await P.waitForSelector('#rx-doc');
  await P.fill('#rx-doc', 'ELWA Hospital'); await P.fill('#rx-pat', 'Joseph Togba');
  await P.click('[data-act=_rx_ok]');
  await P.waitForSelector('.ln:has-text("Amoxicillin")');
  for (let i = 0; i < 3; i++) await P.click('.ln [data-act=ln_inc]');
  await P.waitForSelector('.ln .ctl span:text-is("4")');
  await P.click('[data-act=od_pay]');
  await P.waitForSelector('#py-amt');
  await P.click('[data-act=py_m][data-v=ins]');
  await P.waitForSelector('#py-ins');
  ok((await P.inputValue('#py-pat')) === 'Joseph Togba', 'paying by insurance card fills in the patient from the prescription');
  await P.fill('#py-ins', 'Liberty Health'); await P.fill('#py-card', 'LH-7781');
  await P.fill('#py-amt', '10');
  await shot(P, '17-pharmacy-insurance-pay');
  await P.click('[data-act=py_add]');
  await P.waitForSelector('[data-act=py_m][data-v=om]');
  await P.click('[data-act=py_m][data-v=om]');
  await P.fill('#py-amt', '2'); await P.fill('#py-ref', 'MP' + Date.now());
  await P.click('[data-act=py_add]');
  await P.waitForSelector('#modal .paid');
  await P.click('#modal button:has-text("New sale")');
  ok(await local(P, async () => { const M = await import('/js/model.js'); return !M.isMoney({ method: 'Insurance' }); }), 'insurance is not counted as money in the drawer');
  await P.click('nav.nav a[data-v=today]');
  ok((await P.textContent('.today')).includes('Insurance owes you'), 'Today shows what insurance owes');
  await P.click('nav.nav a[data-v=claims]');
  ok((await P.textContent('#main')).includes('Liberty Health') && (await P.textContent('.td-big')).includes('10'), 'Insurance claims shows US$10 owed by Liberty Health');
  const [sheetPg] = await Promise.all([P.waitForEvent('popup'), P.click('[data-act=cl_make]')]);
  await sheetPg.waitForLoadState();
  const sheetTxt = await sheetPg.textContent('body');
  ok(sheetTxt.includes('Joseph Togba') && sheetTxt.includes('LH-7781') && sheetTxt.includes('Amoxicillin') && sheetTxt.includes('ELWA Hospital'), 'the claim sheet lists the patient, card number, medicine and doctor');
  await sheetPg.close();
  await shot(P, '18-insurance-claims');
  await P.click('[data-act=cl_paid]');
  await P.waitForSelector('#cl-amt');
  await P.fill('#cl-ref', 'TRF-5521');
  await P.click('[data-act=cl_paygo]');
  await P.waitForSelector('text=Paid ✓');
  ok((await P.textContent('.td-big')).includes('0.00'), 'after the claim is paid nothing is owed');
  await synced(P);
  const cl = await db(`select status, paid_usd from claims`);
  const ip = await db(`select count(*)::int n from payments where method = 'Insurance' and claim_id is not null and insurer = 'Liberty Health'`);
  ok(cl.length === 1 && cl[0].status === 'paid' && Number(cl[0].paid_usd) === 10 && ip[0].n === 1, 'the claim and its payment upload to the online database');

  // ---- bar: tabs, happy hour, gate, crates and empties, night count ----
  await addClient('Mama Liberia Bar', 'bar', 'owner6@bar.test', {});
  const br = await setupOwner('Ma Musu', 'owner6@bar.test', '6666');
  const Br = br.page;
  const bnav = await navOf(Br);
  ok(['Tables', 'Gate', 'Crates and empties', 'Night count'].every(x => bnav.includes(x)), 'a bar gets Tables, Gate, Crates and empties and Night count: ' + bnav.join(', '));
  await local(Br, async () => {
    const S = await import('/js/store.js');
    const cat = S.all('categories', c => c.name === 'Beer')[0];
    for (const [name, price, n] of [['Club Beer', 1.5, 48], ['Guinness', 2, 24]]) {
      const si = S.save('stock_items', { name, unit: 'bottle', reorder_level: 6, cost: 0.8, cost_currency: 'USD', active: true });
      S.save('menu_items', { name, category_id: cat.id, area: 'Drinks', station: 'bar', price, currency: 'USD', options: [], active: true, sort: 0, stock_item_id: si.id, stock_per_sale: 1 });
      S.save('stock_moves', { stock_item_id: si.id, kind: 'purchase', qty: n, cost: 0.8, ref: 'Opening', by_name: 'test', at: new Date().toISOString() });
    }
  });
  await Br.click('nav.nav a[data-v=settings]'); await Br.click('[data-act=st_tab][data-v=bar]');
  await Br.check('#bb-hon'); await Br.fill('#bb-hfrom', '00:00'); await Br.fill('#bb-hto', '23:59'); await Br.fill('#bb-hpct', '20');
  await Br.fill('#bb-tab', '5'); await Br.fill('#bb-crate', '500'); await Br.fill('#bb-bottle', '25');
  await Br.fill('#bb-gate', 'Regular, 500, L$\nVIP, 5, US$\nLadies, 0');
  await Br.click('[data-act=bb_save]'); await Br.waitForSelector('text=Saved');
  await shot(Br, '19-bar-settings');
  // a tab with a limit, at happy hour prices
  await Br.click('nav.nav a[data-v=tables]');
  await Br.click('[data-act=tab_new]');
  await Br.fill('#tab-name', 'Big Joe'); await Br.fill('#tab-phone', '0777 123 456');
  ok((await Br.inputValue('#tab-limit')) === '5', 'a new tab starts with the usual limit from Settings');
  await Br.click('[data-act=tab_go]');
  await Br.waitForSelector('#hh-on');
  ok((await Br.textContent('#hh-on')).includes('20% off'), 'the till shows happy hour is on');
  ok((await Br.textContent('.it:has-text("Club Beer")')).includes('$1.20'), 'Club Beer is $1.20 at happy hour instead of $1.50');
  for (let i = 0; i < 5; i++) await Br.click('.it:has-text("Club Beer")');
  await Br.waitForSelector('.ln .ctl span:text-is("5")');
  const tabO = await local(Br, async () => (await import('/js/store.js')).all('orders', o => o.tab)[0]);
  ok(tabO.table_label === 'Big Joe' && tabO.tab.limit === 5 && tabO.tab.ok === 'Ma Musu' && Math.abs(tabO.total_usd - 6) < 0.01, 'going over the $5 tab limit needs a manager, and who allowed it is saved ($' + tabO.total_usd + ')');
  await shot(Br, '20-bar-tab');
  await Br.click('[data-act=od_back]');
  ok((await Br.textContent('#main')).includes('Big Joe') && (await Br.textContent('#main')).includes('over'), 'the tab shows on Tables, marked over its limit');
  // gate
  await Br.click('nav.nav a[data-v=gate]');
  await Br.click('[data-act=gt_n][data-v="1"]'); await Br.click('[data-act=gt_n][data-v="1"]');
  await Br.click('[data-act=gt_in][data-i="0"]');
  await Br.waitForFunction(() => document.querySelector('#gt-people')?.textContent === '3');
  await Br.click('[data-act=gt_in][data-i="2"]');
  await Br.waitForFunction(() => document.querySelector('#gt-people')?.textContent === '4');
  ok((await Br.textContent('#main')).includes('Regular 3') && (await Br.textContent('#main')).includes('Ladies 1') && (await Br.textContent('#gt-money')).includes('L$1,500'), 'the gate counts 3 Regular and 1 Ladies tonight, L$1,500');
  await shot(Br, '21-bar-gate');
  // crates and empties
  await Br.click('nav.nav a[data-v=empties]');
  await Br.click('[data-act=em_count]'); await Br.fill('#em-c', '10'); await Br.click('[data-act=em_countgo]');
  await Br.click('[data-act=em_out]');
  await Br.fill('#em-name', 'Kollie'); await Br.fill('#em-phone', '0886 222 333'); await Br.fill('#em-c', '2'); await Br.fill('#em-b', '4');
  ok((await Br.inputValue('#em-amt')) === '1100', 'the deposit fills in by itself: 2 crates and 4 bottles = L$1,100');
  await Br.click('[data-act=em_outgo]');
  await Br.waitForSelector('[data-act=em_back]');
  ok((await Br.textContent('#em-out')).includes('2 crates'), 'Kollie has 2 crates out');
  await shot(Br, '22-bar-empties');
  await Br.click('[data-act=em_back]');
  await Br.fill('#em-b', '3'); await Br.fill('#em-amt', '1075');
  await Br.click('[data-act=em_backgo]');
  await Br.waitForSelector('text=No crates out with customers');
  ok((await Br.textContent('#em-here')).includes('12 crates') && (await Br.textContent('#em-here')).includes('3 bottles'), 'after he brings them back there are 12 crates and 3 bottles here');
  // night count
  await Br.click('nav.nav a[data-v=nightcount]');
  const should = await Br.textContent('tbody tr:first-child td:nth-child(2)');
  await Br.fill('#nc-0', String(Number(should) - 2));
  await Br.click('[data-act=nc_save]');
  await Br.waitForSelector('#modal .warnbox');
  ok((await Br.textContent('#modal .warnbox')).includes('$3.00'), '2 bottles of Club Beer missing = $3.00 missing');
  await shot(Br, '23-bar-night-count');
  await Br.click('#modal [data-act=mclose]');
  await Br.click('nav.nav a[data-v=today]');
  ok((await Br.textContent('.today')).includes('Night count: $3.00'), 'Today warns the owner about the missing drinks');
  await synced(Br);
  const bdb = await db(`select (select count(*)::int from empties) e, (select count(*)::int from night_counts) n, (select count(*)::int from orders where tab is not null) t,
    (select coalesce(sum(amount),0)::numeric from payments where empties_id is not null) dep, (select coalesce(sum(amount),0)::numeric from payments p join orders o on o.id = p.order_id where o.place = 'Gate') gate`);
  ok(bdb[0].e === 3 && bdb[0].n === 1 && bdb[0].t === 1 && Number(bdb[0].dep) === 25 && Number(bdb[0].gate) === 1500, 'tabs, empties, night count and gate money upload (deposit kept L$' + bdb[0].dep + ', gate L$' + bdb[0].gate + ')');

  // ---- salon: bookings, who did the service, commission ----
  await addClient('Glow Beauty Salon', 'salon', 'owner7@salon.test', {});
  const sl = await setupOwner('Esther Doe', 'owner7@salon.test', '7777');
  const Sl = sl.page;
  ok((await navOf(Sl)).includes('Bookings'), 'a salon gets Bookings');
  await local(Sl, async () => {
    const S = await import('/js/store.js');
    S.save('staff', { name: 'Mary Kpan', role: 'cashier', commission_pct: 40, active: true, pay_unit: 'month' });
    S.save('staff', { name: 'Grace Tarr', role: 'cashier', commission_pct: 30, active: true, pay_unit: 'month' });
    const cat = n => S.all('categories', c => c.name === n)[0].id;
    S.save('menu_items', { name: 'Braids', category_id: cat('Braids'), area: 'Services', station: 'none', price: 30, currency: 'USD', options: [], active: true, sort: 0 });
    S.save('menu_items', { name: 'Haircut', category_id: cat('Barbing'), area: 'Services', station: 'none', price: 5, currency: 'USD', options: [], active: true, sort: 1 });
  });
  await Sl.click('nav.nav a[data-v=settings]'); await Sl.click('[data-act=st_tab][data-v=staff]');
  await Sl.click('[data-act=sf_edit]:has-text("Mary Kpan")');
  ok((await Sl.inputValue('#sf-comm')) === '40', 'each stylist has their own commission % in Settings → Staff');
  await Sl.click('#modal [data-act=mclose]');
  await Sl.click('nav.nav a[data-v=bookings]');
  const book = async (name, staff, time) => {
    await Sl.click('[data-act=bk_new]');
    await Sl.fill('#bk-name', name); await Sl.fill('#bk-phone', '0770 111 222');
    await Sl.selectOption('#bk-svc', { label: 'Braids' }); await Sl.selectOption('#bk-staff', { label: staff });
    await Sl.fill('#bk-time', time); await Sl.fill('#bk-mins', '120');
    await Sl.click('[data-act=bk_save]');
  };
  await book('Joyce Weah', 'Mary Kpan', '10:00');
  await Sl.waitForSelector('[data-act=bk_start]');
  await book('Ruth Cole', 'Mary Kpan', '11:00');
  await Sl.waitForSelector('#bk-msg:has-text("already has Joyce")');
  ok(true, 'booking Mary at 11:00 is refused because she has Joyce until 12:00');
  await Sl.selectOption('#bk-staff', { label: 'Grace Tarr' }); await Sl.click('[data-act=bk_save]');
  await Sl.waitForSelector('#modal .ov', { state: 'detached' }).catch(() => {});
  ok((await Sl.locator('[data-act=bk_start]').count()) === 2, 'Ruth is booked with Grace instead');
  await shot(Sl, '24-salon-bookings');
  await Sl.click('.bk:has-text("Joyce") [data-act=bk_start]');
  await Sl.waitForSelector('.ln:has-text("Braids · Mary Kpan")');
  ok(true, 'starting Joyce\'s booking opens her bill with Braids done by Mary');
  await Sl.click('.it:has-text("Haircut")');
  await Sl.waitForSelector('[data-act=_pkst]');
  await Sl.click('[data-act=_pkst]:has-text("Grace Tarr")');
  await Sl.waitForSelector('.ln:has-text("Haircut · Grace Tarr")');
  ok(true, 'adding a service asks who did it');
  await shot(Sl, '25-salon-bill');
  await payOrange(Sl);
  await Sl.click('nav.nav a[data-v=bookings]');
  ok((await Sl.textContent('#main')).includes('Done ✓') && (await Sl.textContent('#main')).includes('earns $12.00'), 'after paying, Joyce\'s booking is done and Mary earned $12 (40% of $30) today');
  await Sl.click('nav.nav a[data-v=team]');
  const pr = await Sl.textContent('#main');
  ok(pr.includes('Mary Kpan') && pr.includes('+$12.00 commission') && pr.includes('+$1.50 commission'), 'payroll adds commission: Mary $12.00, Grace $1.50');
  await Sl.click('tr:has-text("Mary Kpan") [data-act=tm_pay]');
  ok((await Sl.textContent('#modal')).includes('40% of $30.00 (1 services)'), 'the pay screen shows how the commission was worked out');
  await shot(Sl, '26-salon-commission');
  await Sl.click('#modal [data-act=mclose]');
  await synced(Sl);
  const sdb = await db(`select (select count(*)::int from appointments) a, (select count(*)::int from order_items where staff_name is not null) l, (select commission_pct from staff where name = 'Mary Kpan') c`);
  ok(sdb[0].a === 2 && sdb[0].l === 2 && Number(sdb[0].c) === 40, 'bookings, who did each service and commission % upload');

  // ---- phone shop: IMEI, warranty, repairs ----
  await addClient('Smart Phones LR', 'phoneshop', 'owner8@phone.test', {});
  const ps = await setupOwner('Varney Kamara', 'owner8@phone.test', '8888');
  const Ph = ps.page;
  ok((await navOf(Ph)).includes('Repairs'), 'a phone shop gets Repairs');
  await newProduct(Ph, { name: 'Tecno Spark 20', price: 120, cost: 90, imeis: ['356000000000011', '356000000000029'], warr: 90 });
  ok((await local(Ph, async () => (await import('/js/store.js')).all('serials', x => x.status === 'in_stock').length)) === 2, 'a phone is added with the IMEI of each one (2 in stock)');
  await Ph.click('nav.nav a[data-v=stock]');
  await Ph.click('[data-act=pd_recv][data-id=""]');
  await Ph.selectOption('#rv-item', { label: 'Tecno Spark 20' });
  await Ph.waitForSelector('#rv-imeis');
  await Ph.fill('#rv-imeis', '356000000000011');
  await Ph.click('[data-act=prv_save]');
  await Ph.waitForSelector('text=already in stock');
  ok(true, 'receiving an IMEI that is already in stock is refused');
  await Ph.fill('#rv-imeis', '356000000000037\n356000000000045'); await Ph.fill('#rv-cost', '88');
  await Ph.click('[data-act=prv_save]');
  await Ph.waitForSelector('text=Received 2');
  ok((await Ph.textContent('.list')).includes('4'), 'receiving 2 more phones by IMEI makes 4 in stock');
  await Ph.click('nav.nav a[data-v=sell]');
  await Ph.click('.it:has-text("Tecno Spark 20")');
  await Ph.waitForSelector('#ps-scan');
  ok((await Ph.locator('[data-act=_psel]').count()) === 4, 'selling a phone asks which one, showing the 4 IMEIs in stock');
  await Ph.fill('#ps-scan', '356000000000029'); await Ph.press('#ps-scan', 'Enter');
  await Ph.waitForSelector('.ln:has-text("IMEI 356000000000029")');
  ok((await Ph.textContent('.ln')).includes('90 days warranty'), 'the bill shows the IMEI and the 90-day warranty');
  await Ph.click('.ln [data-act=ln_inc]');
  await Ph.waitForSelector('text=its own IMEI');
  ok((await Ph.locator('.ln').count()) === 1, 'the + button cannot add a second phone with the same IMEI');
  await shot(Ph, '27-phone-imei-sale');
  await payOrange(Ph);
  const sold = await local(Ph, async () => { const S = await import('/js/store.js'); const x = S.all('serials', x => x.imei === '356000000000029')[0]; const K = await import('/js/views/stock.js'); const m = S.all('menu_items', m => m.name === 'Tecno Spark 20')[0]; return { st: x.status, w: x.warranty_until, left: K.onHand(m.stock_item_id) }; });
  ok(sold.st === 'sold' && sold.w && sold.left === 3, 'after payment that IMEI is sold with a warranty date and 3 phones are left');
  // warranty check and a repair under warranty
  await Ph.click('nav.nav a[data-v=repairs]');
  await Ph.fill('#wq', '356000000000029'); await Ph.click('[data-act=wq_go]');
  await Ph.waitForSelector('#wq-res');
  ok((await Ph.textContent('#wq-res')).includes('Under warranty until'), 'checking the IMEI shows it is under warranty');
  await Ph.click('[data-act=rp_new]');
  await Ph.waitForFunction(() => document.activeElement && document.activeElement.id === 'rp-name');
  await Ph.fill('#rp-name', 'Joseph Doe'); await Ph.fill('#rp-phone', '0777 555 444');
  await Ph.fill('#rp-imei', '356000000000029'); await Ph.dispatchEvent('#rp-imei', 'input');
  await Ph.waitForSelector('#rp-warr');
  ok((await Ph.inputValue('#rp-dev')) === 'Tecno Spark 20' && await Ph.isChecked('#rp-warr'), 'a repair ticket for that IMEI fills the model and offers a free warranty repair');
  await Ph.fill('#rp-prob', 'Not charging');
  await Ph.click('[data-act=rp_save]');
  await Ph.waitForSelector('#modal .due');
  ok((await Ph.textContent('#modal .due')).includes('Free'), 'the warranty repair is free');
  await Ph.click('#modal [data-act=mclose]');
  // a paid repair
  await Ph.click('[data-act=rp_new]');
  await Ph.waitForFunction(() => document.activeElement && document.activeElement.id === 'rp-name');
  await Ph.fill('#rp-name', 'Mercy Kollie'); await Ph.fill('#rp-phone', '0886 777 888'); await Ph.fill('#rp-dev', 'Samsung A10'); await Ph.fill('#rp-prob', 'Broken screen');
  await Ph.fill('#rp-price', '40'); await Ph.fill('#xp-amt', '10');
  await Ph.click('[data-act=rp_save]');
  await Ph.waitForSelector('#modal .due');
  ok((await Ph.textContent('#modal .due')).includes('$30.00'), 'a $40 screen repair with a $10 deposit leaves $30 to pay');
  await Ph.click('#modal [data-act=rp_stage][data-v=ready]');
  await Ph.waitForSelector('#modal a:has-text("ready")');
  ok(true, 'when it is ready there is a WhatsApp "ready" message');
  await Ph.click('#modal [data-act=rp_stage][data-v=collected]');
  await Ph.waitForSelector('text=Take the payment first');
  ok(true, 'it cannot be collected before it is paid');
  await Ph.fill('#xp-amt', '30'); await Ph.click('#modal [data-act=rp_pay]');
  await Ph.waitForSelector('#modal .due:has-text("Fully paid")');
  await Ph.click('#modal [data-act=rp_stage][data-v=collected]');
  await Ph.waitForSelector('#modal [data-act=rp_stage][data-v=collected].on');
  await shot(Ph, '28-phone-repair');
  await Ph.click('#modal [data-act=mclose]');
  await synced(Ph);
  const pdb = await db(`select (select count(*)::int from serials) s, (select count(*)::int from serials where status = 'sold') sold, (select count(*)::int from repairs) r,
    (select coalesce(sum(amount),0)::numeric from payments where repair_id is not null) rp`);
  ok(pdb[0].s === 4 && pdb[0].sold === 1 && pdb[0].r === 2 && Number(pdb[0].rp) === 40, 'IMEIs, sales, repairs and repair payments upload');

  // ---- mobile money agent: float, cash in / out, commission ----
  await addClient('Quick Cash Agent', 'momo', 'owner9@momo.test', {});
  const mo = await setupOwner('Peter Flomo', 'owner9@momo.test', '9999');
  const Mo = mo.page;
  ok((await navOf(Mo)).includes('Mobile money'), 'a mobile money agent gets the Mobile money screen');
  ok((await Mo.textContent('.today')).includes('Count your mobile money balances'), 'Today asks the agent to count their balances first');
  await Mo.click('nav.nav a[data-v=settings]'); await Mo.click('[data-act=st_tab][data-v=agent]');
  await Mo.fill('#ag-in', '0.5'); await Mo.fill('#ag-out', '1'); await Mo.fill('#ag-lowl', '20000');
  await Mo.click('[data-act=ag_save]'); await Mo.waitForSelector('text=Saved');
  await Mo.click('nav.nav a[data-v=agent]');
  await Mo.click('[data-act=mm_count]');
  await Mo.fill('#mc-Orange-LRD', '50000'); await Mo.fill('#mc-MTN-LRD', '20000'); await Mo.fill('#mc-Cash-LRD', '100000'); await Mo.fill('#mc-Cash-USD', '200');
  await Mo.click('[data-act=mm_countgo]');
  const mmTx = async (kind, n, amt, phone = '0777 000 111') => {
    await Mo.click(`[data-act=mm_new][data-v=${kind}]`);
    await Mo.click(`[data-act=mm_net][data-v=${n}]`);
    await Mo.waitForFunction(() => document.activeElement && document.activeElement.id === 'mm-amt');
    await Mo.fill('#mm-amt', String(amt)); await Mo.dispatchEvent('#mm-amt', 'input');
    if (await Mo.locator('#mm-phone').count()) await Mo.fill('#mm-phone', phone);
    await Mo.fill('#mm-ref', 'TX' + Date.now());
    await Mo.click('[data-act=mm_save]');
  };
  await mmTx('cash_in', 'Orange', 10000);
  await Mo.waitForSelector('#modal .ov', { state: 'detached' });
  await mmTx('cash_in', 'MTN', 30000);
  await Mo.waitForSelector('#mm-msg:has-text("Not enough MTN float")');
  ok(true, 'a L$30,000 cash in on MTN is refused when the MTN float is only L$20,000');
  await Mo.click('#modal [data-act=mclose]');
  await mmTx('float_buy', 'MTN', 50000);
  await Mo.waitForSelector('#modal .ov', { state: 'detached' });
  await mmTx('cash_out', 'Orange', 15000);
  await Mo.waitForSelector('#modal .ov', { state: 'detached' });
  const bal = async k => (await Mo.textContent('#bal-' + k)).replace(/\s+/g, ' ');
  ok((await bal('Orange-LRD')).includes('L$55,000') && (await bal('MTN-LRD')).includes('L$70,000') && (await bal('Cash-LRD')).includes('L$45,000'), 'balances move: Orange L$55,000, MTN L$70,000, cash L$45,000');
  ok((await Mo.textContent('#mm-comm')).includes('L$200'), 'commission today: 0.5% of L$10,000 + 1% of L$15,000 = L$200');
  await mmTx('cash_out', 'Orange', 30000);
  await Mo.waitForSelector('#modal .ov', { state: 'detached' });
  ok((await Mo.textContent('.warnbox')).includes('Cash L$'), 'cash down to L$15,000 shows a "running low" warning');
  await shot(Mo, '29-momo-agent');
  await Mo.click('nav.nav a[data-v=today]');
  ok((await Mo.textContent('.today')).includes('Mobile money running low'), 'Today warns that cash is running low');
  await synced(Mo);
  const mdb = await db(`select count(*)::int n, coalesce(sum(commission),0)::numeric c from momo_tx`);
  ok(mdb[0].n === 5 && Number(mdb[0].c) === 500, 'the agent transactions upload (5 rows, L$500 commission)');

  // ---- hardware: by length, named packs, deliveries ----
  await addClient('BuildRight Hardware', 'hardware', 'owner10@hw.test', {});
  const hw = await setupOwner('Moses Gbor', 'owner10@hw.test', '1010');
  const Hw = hw.page;
  ok((await navOf(Hw)).includes('Deliveries') && (await navOf(Hw)).includes('Invoices'), 'a hardware store gets Deliveries and Quotes/Invoices');
  await local(Hw, async () => {
    const S = await import('/js/store.js');
    const cat = n => S.all('categories', c => c.name === n)[0].id;
    for (const [name, unit, price, n, cname, extra] of [['Electric wire 2.5mm', 'metre', 0.8, 100, 'Electrical', {}], ['Zinc sheet', 'piece', 9, 50, 'Zinc and roofing', { pack_size: 10, pack_name: 'bundle', pack_price: 85 }]]) {
      const si = S.save('stock_items', { name, unit, reorder_level: 0, cost: price / 2, cost_currency: 'USD', active: true });
      S.save('menu_items', { name, category_id: cat(cname), area: 'Products', station: 'none', price, currency: 'USD', options: [], active: true, sort: 0, stock_item_id: si.id, stock_per_sale: 1, ...extra });
      S.save('stock_moves', { stock_item_id: si.id, kind: 'count', qty: n, ref: 'Opening', by_name: 'test', at: new Date().toISOString() });
    }
  });
  await Hw.click('nav.nav a[data-v=sell]');
  await Hw.click('.it:has-text("Electric wire")');
  await Hw.waitForSelector('#mq-q');
  ok((await Hw.textContent('#modal')).includes('How many metre'), 'wire sold by the metre asks how many metres');
  await Hw.fill('#mq-q', '12.5'); await Hw.click('[data-act=_mq]');
  await Hw.waitForSelector('.ln .ctl span:text-is("12.5")');
  await Hw.click('.it:has-text("Zinc sheet")');
  await Hw.waitForSelector('[data-act=_pu][data-v=carton]');
  ok((await Hw.textContent('[data-act=_pu][data-v=carton]')).includes('Bundle of 10'), 'zinc offers one sheet or a bundle of 10');
  await Hw.click('[data-act=_pu][data-v=carton]');
  await Hw.waitForSelector('.ln:has-text("Zinc sheet (bundle of 10)")');
  await Hw.click('[data-act=od_deliver]');
  await Hw.waitForFunction(() => document.activeElement && document.activeElement.id === 'dl-name');
  await Hw.fill('#dl-name', 'Kollie Construction'); await Hw.fill('#dl-phone', '0777 888 999'); await Hw.fill('#dl-addr', 'Paynesville, Red Light');
  await Hw.fill('#dl-driver', 'Sam'); await Hw.fill('#dl-fee', '500');
  await Hw.click('[data-act=dl_save]');
  await Hw.waitForSelector('.ln:has-text("Delivery · Paynesville")');
  ok(true, 'the delivery fee is added to the bill');
  await shot(Hw, '30-hardware-bill');
  await payOrange(Hw);
  const hs = await local(Hw, async () => { const S = await import('/js/store.js'); const K = await import('/js/views/stock.js'); const q = n => K.onHand(S.all('menu_items', m => m.name === n)[0].stock_item_id); return [q('Electric wire 2.5mm'), q('Zinc sheet')]; });
  ok(hs[0] === 87.5 && hs[1] === 40, 'stock goes down by 12.5 metres of wire and 10 zinc sheets (' + hs.join(', ') + ')');
  await Hw.click('nav.nav a[data-v=deliveries]');
  await Hw.click('[data-act=dl_open]');
  await Hw.click('#modal [data-act=dl_stage][data-v=on_the_way]');
  await Hw.waitForSelector('#modal [data-act=dl_stage][data-v=on_the_way].on');
  await Hw.click('#modal [data-act=dl_stage][data-v=delivered]');
  await Hw.waitForSelector('text=Write who received it');
  ok(true, 'a delivery cannot be marked delivered without who received it');
  await Hw.fill('#dl-rcv', 'Site foreman Varney'); await Hw.click('#modal [data-act=dl_stage][data-v=delivered]');
  await Hw.waitForSelector('#modal .info:has-text("received by Site foreman Varney")');
  await shot(Hw, '31-hardware-delivery');
  await Hw.click('#modal [data-act=mclose]');
  await synced(Hw);
  const hdb = await db(`select status, received_by, fee from deliveries`);
  ok(hdb.length === 1 && hdb[0].status === 'delivered' && Number(hdb[0].fee) === 500, 'the delivery uploads as delivered');

  // ---- bakery: materials, recipes, production, distributors ----
  await addClient('Golden Loaf Bakery', 'bakery', 'owner11@bake.test', {});
  const bk = await setupOwner('Hawa Kamara', 'owner11@bake.test', '1111');
  const Bk = bk.page;
  ok((await navOf(Bk)).includes('Production') && (await navOf(Bk)).includes('Distributors'), 'a bakery gets Production and Distributors');
  await local(Bk, async () => {
    const S = await import('/js/store.js');
    const si = S.save('stock_items', { name: 'Sliced bread', unit: 'loaf', reorder_level: 0, active: true });
    S.save('menu_items', { name: 'Sliced bread', category_id: S.all('categories', c => c.name === 'Bread')[0].id, area: 'Products', station: 'none', price: 1, wholesale_price: 0.8, currency: 'USD', options: [], active: true, sort: 0, stock_item_id: si.id, stock_per_sale: 1 });
  });
  await Bk.click('nav.nav a[data-v=production]');
  await Bk.click('[data-act=pn_tab][data-v=materials]');
  for (const [n, u, c, q] of [['Flour', 'kg', 0.5, 50], ['Sugar', 'kg', 1, 10]]) {
    await Bk.click('[data-act=pn_mat]');
    await Bk.waitForFunction(() => document.activeElement && document.activeElement.id === 'mt-name');
    await Bk.fill('#mt-name', n); await Bk.fill('#mt-unit', u); await Bk.fill('#mt-cost', String(c)); await Bk.fill('#mt-qty', String(q));
    await Bk.click('[data-act=pn_matsave]');
    await Bk.waitForSelector(`.li:has-text("${n}")`);
  }
  await Bk.click('[data-act=pn_tab][data-v=recipes]');
  await Bk.click('[data-act=pn_recipe]');
  await Bk.waitForFunction(() => document.activeElement && document.activeElement.id === 'rc-yield');
  await Bk.fill('#rc-yield', '40');
  await Bk.selectOption('#rc-m0', { label: 'Flour (kg)' }); await Bk.fill('#rc-q0', '10');
  await Bk.selectOption('#rc-m1', { label: 'Sugar (kg)' }); await Bk.fill('#rc-q1', '1');
  await Bk.click('[data-act=pn_recsave]');
  await Bk.waitForSelector('text=One batch makes 40');
  ok((await Bk.textContent('#main')).includes('costs $0.15'), 'the recipe shows each loaf costs $0.15 in materials (10 kg flour + 1 kg sugar for 40)');
  await Bk.click('[data-act=pn_make] >> nth=0');
  await Bk.waitForSelector('#pm-b');
  await Bk.fill('#pm-b', '6'); await Bk.click('#modal [data-act=pn_make]');
  await Bk.waitForSelector('#pm-good[value="240"]');
  await Bk.click('[data-act=pn_makego]');
  await Bk.waitForSelector('text=Not enough Flour');
  ok(true, '6 batches are refused: they need 60 kg of flour and there are only 50');
  await Bk.fill('#pm-b', '2'); await Bk.click('#modal [data-act=pn_make]');
  await Bk.waitForSelector('#pm-good[value="80"]');
  await Bk.fill('#pm-good', '78');
  await Bk.click('[data-act=pn_makego]');
  await Bk.waitForSelector('text=2 lost');
  const bst = async () => local(Bk, async () => { const S = await import('/js/store.js'); const K = await import('/js/views/stock.js'); const q = n => K.onHand(S.all('stock_items', s => s.name === n)[0].id); return [q('Sliced bread'), q('Flour'), q('Sugar'), S.all('stock_items', s => s.name === 'Sliced bread')[0].cost]; });
  let b1 = await bst();
  ok(b1[0] === 78 && b1[1] === 30 && b1[2] === 8 && b1[3] === 0.15, '2 batches: 78 good loaves in stock, flour 50 → 30 kg, sugar 10 → 8 kg, real cost $0.15 a loaf (' + b1.join(', ') + ')');
  await shot(Bk, '32-bakery-production');
  // distributors
  await Bk.click('nav.nav a[data-v=distributors]');
  await Bk.click('[data-act=ds_new]');
  await Bk.waitForFunction(() => document.activeElement && document.activeElement.id === 'ds-name');
  await Bk.fill('#ds-name', 'Mama Musu'); await Bk.fill('#ds-phone', '0777 321 654'); await Bk.fill('#ds-route', 'Red Light'); await Bk.fill('#ds-lim', '50');
  await Bk.click('[data-act=ds_save]');
  await Bk.click('[data-act=ds_load][data-v=out]');
  await Bk.fill('#dl-0', '50'); await Bk.click('[data-act=ds_loadgo]');
  await Bk.waitForSelector('#modal .ov', { state: 'detached' });
  ok((await Bk.textContent('.li:has-text("Mama Musu") .num')).includes('$40.00'), 'Mama Musu takes 50 loaves on credit at the $0.80 distributor price: owes $40');
  await Bk.click('[data-act=ds_load][data-v=back]');
  await Bk.fill('#dl-0', '5'); await Bk.click('[data-act=ds_loadgo]');
  await Bk.waitForSelector('#modal .ov', { state: 'detached' });
  ok((await Bk.textContent('.li:has-text("Mama Musu") .num')).includes('$36.00'), 'she brings back 5 unsold: owes $36');
  await Bk.click('.li:has-text("Mama Musu") [data-act=ac_pay]');
  if (await Bk.locator('#sh-fu').count()) { await Bk.fill('#sh-fu', '0'); await Bk.fill('#sh-fl', '0'); await Bk.click('[data-act=sh_opengo]'); }
  await Bk.waitForSelector('#ap-a');
  await Bk.fill('#ap-a', '20'); await Bk.click('[data-act=ac_paygo]');
  await Bk.waitForSelector('#modal .ov', { state: 'detached' });
  ok((await Bk.textContent('.li:has-text("Mama Musu") .num')).includes('$16.00'), 'she pays $20: owes $16');
  await shot(Bk, '33-bakery-distributors');
  await Bk.click('nav.nav a[data-v=production]');
  await Bk.click('[data-act=pn_spoil]');
  await Bk.fill('#sp-q', '3'); await Bk.fill('#sp-why', 'Old'); await Bk.click('[data-act=pn_spoilgo]');
  b1 = await bst();
  ok(b1[0] === 30, 'stock of bread: 78 made − 50 taken + 5 back − 3 spoiled = 30 (' + b1[0] + ')');
  await synced(Bk);
  const bkdb = await db(`select (select count(*)::int from production_runs) r, (select count(*)::int from stock_moves where kind in ('make','made')) m, (select count(*)::int from customers where distributor) d`);
  ok(bkdb[0].r === 1 && bkdb[0].m === 3 && bkdb[0].d === 1, 'production, materials used and the distributor upload');

  // ---- hall, chair and tent rental ----
  await addClient('Royal Events Hall', 'hall', 'owner12@hall.test', {});
  const hl = await setupOwner('Grace Johnson', 'owner12@hall.test', '1212');
  const Hl = hl.page;
  ok((await navOf(Hl)).includes('Rentals'), 'a rental business gets Rentals');
  await Hl.click('nav.nav a[data-v=rentals]');
  const addThing = async (name, kind, qty, price, cur, per, rep) => {
    await Hl.click('[data-act=rn_items]');
    await Hl.waitForFunction(() => document.activeElement && document.activeElement.id === 'ri-name');
    await Hl.fill('#ri-name', name); await Hl.selectOption('#ri-kind', kind); await Hl.fill('#ri-qty', String(qty)); await Hl.fill('#ri-price', String(price));
    await Hl.selectOption('#ri-cur', cur); await Hl.selectOption('#ri-per', per); if (rep) await Hl.fill('#ri-rep', String(rep));
    await Hl.click('[data-act=rn_itemsave]');
    await Hl.waitForSelector(`#modal .li:has-text("${name}")`);
    await Hl.click('#modal [data-act=mclose]');
  };
  await addThing('Plastic chair', 'item', 100, 25, 'LRD', 'day', 1500);
  await addThing('Main hall', 'hall', 1, 300, 'USD', 'event');
  const tomorrowISO = await local(Hl, async () => { const M = await import('/js/model.js'); const d = new Date(M.today() + 'T12:00:00'); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); });
  const newBooking = async (name, chairs, hall) => {
    await Hl.click('[data-act=rn_new]');
    await Hl.waitForFunction(() => document.activeElement && document.activeElement.id === 'rn-name');
    await Hl.fill('#rn-name', name); await Hl.fill('#rn-phone', '0777 246 810'); await Hl.fill('#rn-event', 'Wedding');
    await Hl.fill('#rn-end', tomorrowISO); await Hl.dispatchEvent('#rn-end', 'input');
    await Hl.waitForFunction(() => document.activeElement && document.activeElement.id === 'rn-name');
    const ids = await local(Hl, async () => (await import('/js/store.js')).all('rental_items').sort((a, b) => a.name.localeCompare(b.name)).map(x => x.id));
    if (chairs) await Hl.fill('#rq-' + ids[1], String(chairs));
    if (hall) await Hl.fill('#rq-' + ids[0], String(hall));
    return ids;
  };
  await newBooking('Weah Family', 80, 1);
  await Hl.fill('#xp-amt', '100');
  await Hl.click('[data-act=rn_save]');
  await Hl.waitForSelector('#modal .due');
  ok((await Hl.textContent('#modal .due')).includes('$225.00'), '80 chairs for 2 days (L$4,000 = $25) + the hall ($300) − $100 deposit = $225 to pay');
  await Hl.click('#modal [data-act=mclose]');
  const ids = await newBooking('Doe Family', 30, 0);
  ok(await Hl.isDisabled('#rq-' + ids[0]), 'the hall cannot be booked twice for the same days');
  await Hl.click('[data-act=rn_save]');
  await Hl.waitForSelector('text=Only 20 Plastic chair free');
  ok(true, 'only 20 chairs are free on those days, so 30 is refused');
  await Hl.click('#modal [data-act=mclose]');
  ok((await Hl.textContent('#free-' + ids[1])).includes('20 of 100') && (await Hl.textContent('#free-' + ids[0])).includes('0 of 1'), 'the "free today" boxes show 20 of 100 chairs and the hall taken');
  await shot(Hl, '34-rentals');
  await Hl.click('[data-act=rn_open]');
  await Hl.click('#modal [data-act=rn_stage][data-v=out]');
  await Hl.waitForSelector('text=Not fully paid yet');
  await Hl.click('#modal [data-act=rn_stage][data-v=out]');
  await Hl.waitForSelector('#modal [data-act=rn_stage][data-v=out].on');
  await Hl.click('#modal [data-act=rn_stage][data-v=returned]');
  await Hl.waitForSelector('#ci-1');
  await Hl.fill('#ci-1', '77'); await Hl.click('[data-act=rn_checkin]');
  await Hl.waitForSelector('#modal .due');
  ok((await Hl.textContent('#modal .due')).includes('$253.13'), '3 chairs did not come back: 3 × L$1,500 = $28.13 is added ($253.13 to pay)');
  await Hl.fill('#xp-amt', '253.13'); await Hl.click('#modal [data-act=rn_pay]');
  await Hl.waitForSelector('#modal .due:has-text("Fully paid")');
  await shot(Hl, '35-rental-returned');
  await Hl.click('#modal [data-act=mclose]');
  await synced(Hl);
  const rdb = await db(`select status, charges_usd, finish from rentals`);
  const rp = await db(`select coalesce(sum(amount),0)::numeric a from payments where rental_id is not null`);
  ok(rdb.length === 1 && rdb[0].status === 'returned' && Number(rdb[0].charges_usd) === 28.13 && Number(rp[0].a) === 353.13, 'the rental, the missing-chair charge and the payments upload');

  // ---- church: giving, offering count, pledges, spending approval, attendance ----
  await addClient('Grace Chapel', 'church', 'owner13@church.test', {});
  const chp = await setupOwner('Pastor John Doe', 'owner13@church.test', '1313');
  const Ch = chp.page;
  const chNav = await navOf(Ch);
  ok(['Giving', 'Members', 'Attendance'].every(x => chNav.includes(x)), 'a church gets Giving, Members and Attendance');
  await Ch.click('nav.nav a[data-v=members]');
  await Ch.click('[data-act=mb_edit][data-id=""]');
  await Ch.waitForFunction(() => document.activeElement && document.activeElement.id === 'mb-name');
  await Ch.fill('#mb-name', 'Martha Kollie'); await Ch.fill('#mb-phone', '0886 135 790'); await Ch.fill('#mb-grp', 'Choir');
  await Ch.click('[data-act=mb_save]');
  await Ch.waitForSelector('.li:has-text("Martha Kollie")');
  await Ch.click('nav.nav a[data-v=giving]');
  await Ch.click('[data-act=ch_give]');
  await Ch.waitForFunction(() => document.activeElement && document.activeElement.id === 'gv-who');
  await Ch.fill('#gv-who', 'Martha Kollie'); await Ch.fill('#gv-amt', '5000');
  await Ch.click('[data-act=ch_givego]');
  await Ch.waitForSelector('#modal a:has-text("Thank-you SMS")');
  ok((await Ch.getAttribute('#modal a:has-text("Thank-you SMS")', 'href')).includes('0886'), 'after her tithe there is a thank-you SMS ready for Martha');
  await Ch.click('#modal [data-act=mclose]');
  await Ch.click('[data-act=ch_count]');
  await Ch.fill('#oc-l', '12500'); await Ch.fill('#oc-u', '20'); await Ch.fill('#oc-a', 'Deacon Paul'); await Ch.fill('#oc-b', 'Deacon Paul');
  await Ch.click('[data-act=ch_countgo]');
  await Ch.waitForSelector('text=names of the two counters');
  ok(true, 'the offering needs two different counters');
  await Ch.fill('#oc-b', 'Sister Ruth'); await Ch.click('[data-act=ch_countgo]');
  await Ch.waitForSelector('#modal .ov', { state: 'detached' });
  ok((await Ch.textContent('#ch-today')).includes('L$17,500') && (await Ch.textContent('#ch-today')).includes('$20.00'), 'given today: L$17,500 + $20 (tithe and offering)');
  await shot(Ch, '36-church-giving');
  // pledge
  await Ch.click('[data-act=ch_tab][data-v=pledges]');
  await Ch.click('[data-act=pl_new]');
  await Ch.fill('#pl-who', 'Martha Kollie'); await Ch.fill('#pl-amt', '100'); await Ch.click('[data-act=pl_save]');
  await Ch.click('[data-act=ch_give][data-pledge]');
  await Ch.waitForSelector('#gv-pledge', { state: 'attached' });
  await Ch.fill('#gv-amt', '25'); await Ch.click('[data-act=ch_givego]');
  await Ch.click('#modal [data-act=mclose]');
  ok((await Ch.textContent('.li:has-text("Building fund")')).includes('25%'), 'a $25 payment on her $100 building fund pledge shows 25%');
  // spending approval
  await Ch.click('[data-act=ch_tab][data-v=spending]');
  await Ch.click('[data-act=sp_new]');
  await Ch.fill('#sp-d', 'Generator fuel'); await Ch.fill('#sp-a', '3000'); await Ch.click('[data-act=sp_save]');
  await Ch.click('[data-act=sp_ok]');
  await Ch.waitForSelector('.tag:text-is("approved")');
  const ex = await local(Ch, async () => (await import('/js/store.js')).all('expenses', e => e.description.startsWith('Generator fuel')).length);
  ok(ex === 1, 'approved spending is written as money out');
  // attendance
  await Ch.click('nav.nav a[data-v=services]');
  await Ch.click('[data-act=sv_new]');
  await Ch.fill('#sv-men', '40'); await Ch.fill('#sv-women', '60'); await Ch.fill('#sv-children', '30'); await Ch.fill('#sv-visitors', '5');
  await Ch.click('[data-act=sv_save]');
  await Ch.waitForSelector('.li:has-text("Sunday service")');
  ok((await Ch.textContent('.li:has-text("Sunday service") .num')).includes('135'), 'attendance: 135 at the Sunday service');
  await Ch.click('nav.nav a[data-v=members]');
  await Ch.click('[data-act=mb_open]');
  const mt = await Ch.textContent('#modal');
  ok(mt.includes('Tithe') && mt.includes('Pledge payment'), "Martha's giving this year lists her tithe and pledge payment");
  await shot(Ch, '37-church-member');
  await Ch.click('#modal [data-act=mclose]');
  await synced(Ch);
  const cdb = await db(`select (select count(*)::int from payments where gift_type is not null) g, (select count(*)::int from church_members) m, (select count(*)::int from pledges) p, (select total from services limit 1) t, (select status from expense_requests limit 1) s`);
  ok(cdb[0].g === 4 && cdb[0].m === 1 && cdb[0].p === 1 && cdb[0].t === 135 && cdb[0].s === 'approved', 'giving, members, pledges, attendance and approvals upload');

  // ---- boutique: sizes and colours ----
  await addClient('Kiki Fashion', 'boutique', 'owner4@fashion.test', {});
  const bq = await setupOwner('Kiki Doe', 'owner4@fashion.test', '2222');
  const B = bq.page;
  const bCats = await local(B, async () => (await import('/js/store.js')).all('categories').map(c => c.name));
  ok(bCats.includes('Dresses') && bCats.includes('Shoes'), 'a boutique starts with clothing groups');
  await newProduct(B, { name: 'Ankara dress', price: 25, cost: 12, sizes: 'Clothes', cols: 'Red, Blue', grid: { 'pv-0-1': 1, 'pv-1-2': 3, 'pv-1-1': 2 } });
  await B.click('nav.nav a[data-v=stock]');
  const dl = await B.textContent('.list'); ok(/6\s*piece/.test(dl), 'the dress has 6 pieces across its sizes and colours: ' + dl.replace(/\s+/g, ' '));
  await B.click('[data-act=pd_open]');
  await B.waitForSelector('.vgrid');
  await B.waitForTimeout(300); await shot(B, '14-boutique-sizes');
  await B.click('#modal [data-act=mclose]');
  await B.click('nav.nav a[data-v=sell]');
  await B.click('.it:has-text("Ankara dress")');
  await B.waitForSelector('.sizes');
  ok(await B.isDisabled('.sz[data-v="S"]'), 'red size S is sold out and cannot be picked');
  await B.waitForTimeout(300); await shot(B, '15-boutique-pick');
  await B.click('.sz[data-v="M"]');
  await B.waitForSelector('.ln:has-text("Ankara dress (Red / M)")');
  ok(true, 'the bill shows the dress with its colour and size');
  await payOrange(B);
  await B.click('.it:has-text("Ankara dress")');
  await B.waitForSelector('.sizes');
  ok(await B.isDisabled('.sz[data-v="M"]'), 'after selling the last red M, it shows as sold out');
  await B.click('#modal [data-act=mclose]');
  await B.click('nav.nav a[data-v=today]');
  ok((await B.textContent('.today')).includes('almost sold out'), 'Today warns that sizes are almost sold out');
  await synced(B);
  const vl = await db(`select variant from order_items where variant is not null`);
  ok(vl.length === 1 && vl[0].variant === 'Red / M', 'the size and colour sold upload to the online database');
  const iso = await db(`select count(*)::int n from menu_items m join businesses b on b.id = m.business_id where b.name = 'Kiki Fashion'`);
  ok(iso[0].n === 1, 'the boutique sees only its own products');

  // ================= Extras: boutique and supermarket =================
  const stockOfV = (page, name, v) => local(page, async ([name, v]) => { const K = await import('/js/views/stock.js'); const S = await import('/js/store.js'); const m = S.all('menu_items', x => x.name === name)[0]; return v ? (K.variantStock(m.stock_item_id)[v] || 0) : K.onHand(m.stock_item_id); }, [name, v]);
  async function pickDress(colour, size) {
    await B.click('.it:has-text("Ankara dress")'); await B.waitForSelector('.sizes');
    await B.click(`[data-act=_vp_col][data-v="${colour}"]`); await B.waitForTimeout(100);
    await B.click(`.sz[data-v="${size}"]`);
    await B.waitForSelector(`.ln:has-text("${colour} / ${size}")`);
  }
  // ---- keep it for me (layaway) ----
  await B.click('nav.nav a[data-v=sell]');
  await pickDress('Blue', 'L');
  await B.click('[data-act=od_keep]');
  await B.fill('#ly-name', 'Fatu Kamara'); await B.fill('#ly-phone', '0777 222 333'); await B.fill('#xp-amt', '10');
  await B.click('[data-act=ly_save]');
  await B.waitForSelector('text=Deposit $10.00 saved');
  ok(await stockOfV(B, 'Ankara dress', 'Blue / L') === 2, '"Keep it for me" takes the blue L dress off the shelf (3 → 2)');
  await B.click('nav.nav a[data-v=layaway]');
  ok((await B.textContent('.list')).includes('Fatu Kamara') && (await B.textContent('.list')).includes('$15.00'), 'the kept list shows Fatu with $15 still to pay');
  await shot(B, '17-boutique-kept');
  await B.click('[data-act=ly_open]'); await B.fill('#xp-amt', '15'); await B.click('[data-act=ly_pay]');
  await B.waitForSelector('#modal .paid');
  ok((await B.textContent('#modal .paid')).includes('Paid'), 'paying the rest completes the sale and shows the receipt');
  await B.click('#modal button:has-text("New sale")');
  ok(await stockOfV(B, 'Ankara dress', 'Blue / L') === 2, 'stock is not taken twice when the kept items are collected');

  // ---- tailoring ----
  await B.click('nav.nav a[data-v=tailoring]');
  await B.click('[data-act=tj_new]');
  await B.waitForFunction(() => document.activeElement && document.activeElement.id === 'tj-name');
  await B.fill('#tj-name', 'Comfort Weah'); await B.fill('#tj-phone', '0886 444 555'); await B.fill('#tj-garment', 'Kaftan');
  await B.fill('#tj-m0', '38'); await B.fill('#tj-m1', '32'); await B.fill('#tj-price', '40'); await B.fill('#xp-amt', '15');
  await B.click('[data-act=tj_save]');
  await B.waitForSelector('.li:has-text("Comfort Weah")');
  await B.click('.li:has-text("Comfort Weah")');
  await B.click('[data-act=tj_stage][data-v=ready]');
  await B.waitForSelector('[data-act=tj_stage][data-v=ready].on');
  const wa = await B.getAttribute('a[data-act=tj_wa]', 'href');
  ok(wa.includes('231886444555') && decodeURIComponent(wa).includes('Kaftan is ready') && decodeURIComponent(wa).includes('$25.00'), 'a ready tailoring order has a WhatsApp message with the balance');
  await B.click('[data-act=tj_stage][data-v=collected]');
  ok((await B.textContent('#toast')).includes('balance first'), 'it cannot be collected before the balance is paid');
  await B.fill('#xp-amt', '25'); await B.click('[data-act=tj_pay]');
  await B.waitForSelector('text=Fully paid');
  await B.click('[data-act=tj_stage][data-v=collected]');
  await B.waitForSelector('[data-act=tj_stage][data-v=collected].on');
  ok(true, 'after paying the balance the kaftan is collected');
  await shot(B, '18-tailoring');
  await B.click('#modal [data-act=mclose]');

  // ---- exchange ----
  await B.click('nav.nav a[data-v=sell]');
  await pickDress('Blue', 'M');
  await payOrange(B);
  ok(await stockOfV(B, 'Ankara dress', 'Blue / M') === 1, 'selling a blue M leaves 1');
  await B.click('[data-act=ex_start]');
  await B.click('#modal [data-act=ex_open] >> nth=0');
  await B.selectOption('.ex-q', '1');
  await B.click('[data-act=ex_swap]');
  await B.waitForSelector('.ln:has-text("Returned: Ankara dress (Blue / M)")');
  ok(await stockOfV(B, 'Ankara dress', 'Blue / M') === 2, 'the returned blue M goes back on the shelf');
  await pickDress('Blue', 'L');
  ok((await B.textContent('.ticket .tot.big')).includes('$0.00'), 'swapping for a dress of the same price costs nothing');
  await B.click('[data-act=od_pay]'); await B.click('[data-act=py_finish]');
  await B.waitForSelector('#modal .paid'); await B.click('#modal button:has-text("New sale")');
  ok(await stockOfV(B, 'Ankara dress', 'Blue / L') === 1, 'the blue L taken instead leaves the shelf');

  // ---- money back (needs a reason from the owner or manager) ----
  await pickDress('Blue', 'M'); await payOrange(B);
  await B.click('[data-act=ex_start]'); await B.click('#modal [data-act=ex_open] >> nth=0');
  await B.selectOption('.ex-q', '1'); await B.click('[data-act=ex_refund]');
  await B.fill('#ap-why', 'Wrong size, no other size left'); await B.click('[data-act=_apok]');
  await B.waitForSelector('#modal .paid');
  await B.click('#modal button:has-text("New sale")');
  await synced(B);
  const ret = await db(`select o.total_usd, p.amount from orders o join payments p on p.order_id = o.id where o.place = 'Return'`);
  ok(ret.length === 1 && Number(ret[0].total_usd) === -25 && Number(ret[0].amount) === -25, 'money back is a $25 return sale with $25 given back, so sales and cash stay right');

  // ---- markdown, slow sellers, price tags ----
  await B.click('nav.nav a[data-v=stock]'); await B.click('[data-act=pd_open]');
  await B.click('[data-act=md_open]'); await B.click('[data-act=md_pct][data-v="20"]'); await B.click('[data-act=md_save]');
  const md = await local(B, async () => { const S = await import('/js/store.js'); const m = S.all('menu_items', x => x.name === 'Ankara dress')[0]; return [m.price, m.was_price]; });
  ok(md[0] === 20 && md[1] === 25, 'a 20% markdown makes the dress $20 and remembers the $25 price');
  await B.click('nav.nav a[data-v=sell]');
  ok((await B.textContent('.it:has-text("Ankara dress")')).includes('$25.00'), 'the till shows the old price crossed out');
  await B.click('nav.nav a[data-v=stock]');
  ok((await B.textContent('#main')).includes('Not selling'), 'stock has a "Not selling" filter for slow sellers');
  await B.click('[data-act=pd_open]'); await B.click('[data-act=tg_open]');
  const [pop] = await Promise.all([B.waitForEvent('popup'), B.click('[data-act=tg_print]')]);
  await pop.waitForLoadState();
  const tagHtml = await pop.content();
  ok((tagHtml.match(/class="t"/g) || []).length === 3 && tagHtml.includes('<rect'), 'price tags print with a barcode for every piece in stock');
  await pop.close();

  // ---- new arrivals message ----
  await B.click('nav.nav a[data-v=customers]');
  await B.click('.li:has-text("Fatu Kamara")').catch(() => {});
  await B.click('#modal [data-act=mclose]').catch(() => {});
  await local(B, async () => { const S = await import('/js/store.js'); const c = S.all('customers', x => x.name === 'Fatu Kamara')[0]; c.sizes = 'M, 38'; S.save('customers', c); });
  await B.click('[data-act=na_open]'); await B.fill('#na-size', 'M'); await B.press('#na-size', 'Enter');
  await B.waitForTimeout(200);
  ok((await B.locator('[data-act=na_send]').count()) === 1, 'the new-arrivals message can go only to customers who wear size M');
  await B.click('#modal [data-act=mclose]');

  // ---- supermarket: cartons, wholesale, delivery costs ----
  await addClient('Big Save Supermarket', 'supermarket', 'owner5@super.test', {});
  const sm = await setupOwner('Joseph Tarr', 'owner5@super.test', '5555');
  const SM = sm.page;
  await SM.click('nav.nav a[data-v=settings]'); await SM.click('[data-act=st_tab][data-v=menu]');
  await SM.click('[data-act=mn_edit][data-id=""]');
  await SM.waitForFunction(() => document.activeElement && document.activeElement.id === 'mi-name');
  await SM.fill('#mi-name', 'Malta can'); await SM.fill('#mi-price', '1'); await SM.fill('#pr-cost', '0.5');
  await SM.fill('#pr-pack', '24'); await SM.fill('#pr-packp', '20'); await SM.fill('#pr-whole', '0.8'); await SM.fill('#pr-qty', '240');
  await SM.click('[data-act=pd_save]');
  await SM.click('nav.nav a[data-v=sell]');
  await SM.click('.it:has-text("Malta can")'); await SM.click('[data-act=_pu][data-v=carton]');
  await SM.waitForSelector('.ln:has-text("Malta can (carton of 24)")');
  ok((await SM.textContent('.ln:has-text("carton")')).includes('$20.00'), 'a carton of 24 sells at the carton price ($20)');
  await SM.click('[data-act=od_whole]');
  await SM.click('.it:has-text("Malta can")'); await SM.click('[data-act=_pu][data-v=piece]');
  await SM.waitForSelector('.ln:has-text("$0.80")');
  ok(true, 'with wholesale on, one piece sells at the wholesale price ($0.80)');
  await shot(SM, '19-supermarket-carton');
  await payOrange(SM);
  ok(await stockOfV(SM, 'Malta can') === 215, 'a carton takes 24 pieces and the single piece 1 (240 → 215)');
  await SM.click('nav.nav a[data-v=stock]');
  await SM.click('[data-act=pd_recv][data-id=""]'); await SM.selectOption('#rv-item', { label: 'Malta can' });
  await SM.waitForSelector('#rv-qty'); await SM.fill('#rv-qty', '48'); await SM.fill('#rv-cost', '0.5'); await SM.fill('#rv-extra', '4.8');
  await SM.click('[data-act=prv_save]'); await SM.waitForSelector('text=Received 48');
  const rc = await local(SM, async () => { const S = await import('/js/store.js'); const m = S.all('menu_items', x => x.name === 'Malta can')[0]; return S.get('stock_items', m.stock_item_id).cost; });
  ok(rc === 0.6, 'transport and customs are shared over the delivery: real cost $0.60 a can (' + rc + ')');
  await SM.click('nav.nav a[data-v=money]'); await SM.waitForSelector('.made');
  ok(true, 'supermarket money screen opens');

  // ---- business profile: TIN on receipts ----
  const Sh = shop.page;
  await Sh.click('nav.nav a[data-v=settings]'); await Sh.click('[data-act=st_tab][data-v=business]');
  await Sh.fill('#bs-tin', '500123456'); await Sh.fill('#bs-whatsapp', '0886 555 111');
  await Sh.click('[data-act=st_biz]');
  await Sh.waitForSelector('text=Saved');
  const rtxt = await local(Sh, async () => { const S = await import('/js/store.js'); const M = await import('/js/model.js'); const o = S.all('orders', x => x.status === 'paid')[0]; return M.receiptText(o, M.orderLines(o.id), []); });
  ok(rtxt.includes('TIN 500123456') && rtxt.includes('WhatsApp 0886 555 111'), 'the business TIN and WhatsApp print on receipts');
  await shot(Sh, '16-business-profile');

  // ================= Phase 3: books and taxes =================
  const shNav = await Sh.$$eval('nav.nav a', a => a.map(x => x.textContent.trim()));
  ok(shNav.includes('Books') && shNav.includes('Taxes'), 'the owner gets Books and Taxes');
  const chNav2 = await Ch.$$eval('nav.nav a', a => a.map(x => x.textContent.trim()));
  ok(chNav2.includes('Books') && !chNav2.includes('Taxes'), 'a church gets Books but no Taxes screen');
  // PAYE bands from the LRA booklet: L$25,000 a month = L$300,000 a year → 6,500 + 15% of 100,000 = 21,500 a year
  const paye = await local(Sh, async () => { const T = await import('/js/tax.js'); return [T.payeLrd(5000), T.payeLrd(10000), T.payeLrd(25000), T.payeLrd(100000)]; });
  ok(paye[0] === 0 && paye[1] === 208 && paye[2] === 1792 && paye[3] === 16375, 'PAYE follows the LRA bands (0, 208, 1,792, 16,375 a month): ' + paye.join(', '));
  const rOn = await local(Sh, async () => { const S = await import('/js/store.js'); const M = await import('/js/model.js'); const U = await import('/js/util.js');
    S.save('rates', { id: U.stableId('rate-test-a'), day: '2020-01-01', rate: 100 }); S.save('rates', { id: U.stableId('rate-test-b'), day: '2021-01-01', rate: 120 });
    const out = [M.rateOn('2020-06-01'), M.rateOn('2021-02-01'), M.rateOn('2019-01-01') === M.rate()];
    S.remove('rates', S.get('rates', U.stableId('rate-test-a'))); S.remove('rates', S.get('rates', U.stableId('rate-test-b'))); return out; });
  ok(rOn[0] === 100 && rOn[1] === 120 && rOn[2], 'old L$ costs use the exchange rate of their own day ' + JSON.stringify(rOn));
  // a sale last month so last month's GST is due
  await local(Sh, async () => { const S = await import('/js/store.js'); const M = await import('/js/model.js'); const T = await import('/js/tax.js');
    const ym = T.addMonths(M.today().slice(0, 7), -1); S.save('orders', { number: 'OLD-1', status: 'paid', place: 'Shop', total_usd: 113, total_lrd: 113 * M.rate(), rate: M.rate(), opened_at: ym + '-15T12:00:00', closed_at: ym + '-15T12:00:00' }); });
  await newProduct(Sh, { name: 'Mosquito net', price: 11, cost: 6, qty: 10 });
  await Sh.click('nav.nav a[data-v=sell]'); await Sh.click('.it:has-text("Mosquito net")'); await payOrange(Sh);
  await Sh.click('nav.nav a[data-v=books]'); await Sh.waitForSelector('#pl-profit');
  const pl = await local(Sh, async () => { const B = await import('/js/views/books.js'); const T = await import('/js/tax.js'); const M = await import('/js/model.js'); const p = B.profitLoss(T.monthDays(M.today().slice(0, 7)).filter(d => d <= M.today())); return { sales: p.sales, tax: p.tax, net: p.net, cogs: p.cogs, other: p.otherTot, cost: p.costTot, profit: p.profit }; });
  ok(pl.sales > 0 && Math.abs(pl.tax - pl.sales * 13 / 113) < 0.01, 'GST inside prices is 13/113 of sales (' + pl.tax.toFixed(2) + ' of ' + pl.sales.toFixed(2) + ')');
  ok(pl.cogs > 0 && Math.abs(pl.profit - (pl.net - pl.cogs + pl.other - pl.cost)) < 0.01, 'profit = sales without tax − cost of goods + other income − costs ' + JSON.stringify(pl));
  await shot(Sh, '38-books-profit');
  // a cost paid from the bank: in the books, not in the till drawer
  const drawerBefore = await local(Sh, async () => { const Mo = await import('/js/views/money.js'); const M = await import('/js/model.js'); return Mo.dayMoney(M.today()).exp.length; });
  await Sh.click('[data-act=bk_cost]'); await Sh.waitForFunction(() => document.activeElement && document.activeElement.id === 'bc-d');
  await Sh.fill('#bc-d', 'Generator fuel'); await Sh.fill('#bc-a', '20'); await Sh.selectOption('#bc-c', 'USD'); await Sh.selectOption('#bc-f', 'bank');
  await Sh.click('[data-act=bk_costgo]'); await Sh.waitForSelector('#pl-profit');
  const pl2 = await local(Sh, async () => { const B = await import('/js/views/books.js'); const T = await import('/js/tax.js'); const M = await import('/js/model.js'); const Mo = await import('/js/views/money.js'); return { profit: B.profitLoss(T.monthDays(M.today().slice(0, 7)).filter(d => d <= M.today())).profit, drawer: Mo.dayMoney(M.today()).exp.length }; });
  ok(Math.abs(pl.profit - 20 - pl2.profit) < 0.01, 'a $20 cost paid from the bank lowers the profit by $20');
  ok(pl2.drawer === drawerBefore, 'a cost paid from the bank does not change the till cash count');
  // bills to pay: rent every month
  await Sh.click('[data-act=bk_tab][data-v=bills]'); await Sh.click('[data-act=bl_new]');
  await Sh.waitForFunction(() => document.activeElement && document.activeElement.id === 'bl-n');
  await Sh.fill('#bl-n', 'Shop rent'); await Sh.fill('#bl-p', 'Mr. Cooper'); await Sh.fill('#bl-a', '150'); await Sh.selectOption('#bl-r', 'month');
  await Sh.click('[data-act=bl_save]'); await Sh.waitForSelector('.li:has-text("Shop rent")');
  await Sh.click('nav.nav a[data-v=today]');
  ok((await Sh.textContent('.today')).includes('1 bill to pay'), 'Today reminds the owner of a bill due');
  await Sh.click('nav.nav a[data-v=books]'); await Sh.click('[data-act=bk_tab][data-v=bills]');
  await Sh.click('.li:has-text("Shop rent") [data-act=bl_pay]'); await Sh.waitForSelector('#bp-a');
  await Sh.click('[data-act=bl_paygo]'); await Sh.waitForSelector('.li:has-text("Shop rent") >> text=every month');
  const bills = await local(Sh, async () => { const S = await import('/js/store.js'); return S.all('bills').map(b => b.status + ' ' + b.due).sort(); });
  ok(bills.length === 2 && bills[0].startsWith('open') && bills[1].startsWith('paid') && bills[0].slice(5) > bills[1].slice(5), 'paying a monthly bill makes next month\'s bill (' + bills.join(' / ') + ')');
  // cash book and own & owe
  await Sh.click('[data-act=bk_tab][data-v=cash]'); await Sh.waitForSelector('#cb-out');
  ok((await Sh.textContent('table')).includes('Generator fuel') && (await Sh.textContent('table')).includes('Shop rent'), 'the cash book lists money out from the bank too');
  await Sh.click('[data-act=bk_tab][data-v=own]'); await Sh.waitForSelector('#oo-worth');
  ok((await Sh.textContent('.main')).includes('Stock on the shelf'), 'own and owe shows stock, customers, suppliers and taxes');
  await shot(Sh, '39-books-own-owe');
  // monthly report PDF with the TIN
  const pdf = await local(Sh, async () => { const P = await import('/js/print.js'); const B = await import('/js/views/books.js'); const M = await import('/js/model.js'); const c = await P.capturePdf(() => B.monthlyPdf(M.today().slice(0, 7))); return c ? { n: c.filename, t: await c.blob.text() } : null; });
  ok(pdf && /monthly report/.test(pdf.n) && pdf.t.includes('TIN 500123456') && pdf.t.includes('Profit and loss'), 'the monthly report PDF has the profit and loss and the business TIN');
  // taxes
  await Sh.click('nav.nav a[data-v=taxes]'); await Sh.waitForSelector('#tx-total');
  await shot(Sh, '40-taxes');
  const gstRow = Sh.locator('[data-act=tx_open][data-k=gst]').nth(1);
  ok((await gstRow.textContent()).includes('L$') && !(await gstRow.textContent()).includes('Paid'), 'last month\'s GST is waiting to be paid');
  await gstRow.click(); await Sh.waitForSelector('#tx-amt');
  const lastGst = await local(Sh, async () => { const X = await import('/js/views/taxes.js'); const M = await import('/js/model.js'); const T = await import('/js/tax.js'); return X.taxItems().find(x => x.kind === 'gst' && x.period === T.addMonths(M.today().slice(0, 7), -1)).amountUsd; });
  ok(Math.abs(lastGst - 13) < 0.01, 'GST on $113 of sales (prices include GST at 13%) is $13');
  await Sh.waitForTimeout(400); await shot(Sh, '41-tax-workings');
  await Sh.click('[data-act=tx_pay]'); await Sh.waitForSelector('#tp-no');
  await Sh.click('[data-act=tx_paygo]'); await Sh.waitForSelector('text=Add the bank receipt number');
  await Sh.fill('#tp-no', 'LBDI-778899'); await Sh.click('[data-act=tx_paygo]'); await Sh.waitForSelector('text=Saved');
  await Sh.click('[data-act=tx_tab][data-v=paid]'); await Sh.waitForSelector('[data-act=tx_open]:has-text("Paid")');
  ok(true, 'a tax marked paid with the bank receipt number moves to Paid');
  // tax rates are settings
  await Sh.click('[data-act=tx_tab][data-v=rates]'); await Sh.fill('#tr-gst', '15'); await Sh.click('[data-act=tr_save]'); await Sh.waitForSelector('text=Saved');
  const g13 = await local(Sh, async () => { const T = await import('/js/tax.js'); const M = await import('/js/model.js'); return [T.taxSet().gst, T.salesTax(M.today()).pct]; });
  ok(g13[0] === 15 && g13[1] === 15, 'the owner can change the GST rate (now 15%) and the figures use it');
  await Sh.check('#tr-payeOn'); await Sh.click('[data-act=tr_save]'); await Sh.waitForSelector('text=Saved');
  await Sh.click('[data-act=tr_reset]'); await Sh.waitForSelector('text=Saved');
  ok(await local(Sh, async () => { const T = await import('/js/tax.js'); return T.taxSet().gst === 13 && !T.taxSet().payeOn; }), '"Back to LRA rates" puts the rates back');
  // customer TIN on an invoice
  const inv = await local(Sh, async () => { const P = await import('/js/print.js'); const D = await import('/js/views/docs.js');
    const d = { type: 'invoice', number: 'INV-T1', doc_date: '2026-12-01', currency: 'USD', customer: { name: 'Ministry of Health', tin: '7788990' }, event: {}, lines: [{ name: 'Gloves', qty: 2, price: 5 }] };
    const c = await P.capturePdf(() => D.docPdf(d)); return c ? await c.blob.text() : ''; });
  ok(inv.includes('TIN 7788990') && inv.includes('TIN 500123456'), 'an invoice shows the customer TIN and the business TIN');
  await synced(Sh);
  const tdb = await db(`select (select count(*)::int from tax_payments where receipt_no = 'LBDI-778899') t, (select count(*)::int from bills) b, (select paid_from from expenses where description = 'Generator fuel') f`);
  ok(tdb[0].t === 1 && tdb[0].b === 2 && tdb[0].f === 'bank', 'tax payments, bills and bank costs are saved online');

  // ================= Phase 4: restaurant and lodge =================
  const R = rs.page;
  // choices and extras on a menu item
  await R.click('nav.nav a[data-v=settings]'); await R.click('[data-act=st_tab][data-v=menu]');
  await R.click('[data-act=mn_edit][data-id=""]');
  await R.waitForFunction(() => document.activeElement && document.activeElement.id === 'mi-name');
  await R.fill('#mi-name', 'Rice plate'); await R.fill('#mi-price', '5'); await R.selectOption('#mi-cat', { label: 'Food · Main meals' });
  await R.click('summary:has-text("Choices and extras")');
  await R.fill('#mi-opts', 'Choose: Chicken, Fish +1, Beef\nExtras: Extra pepper +0.5, No onion');
  await R.click('[data-act=mn_save]');
  const opts = await local(R, async () => { const S = await import('/js/store.js'); return S.all('menu_items', m => m.name === 'Rice plate')[0].options; });
  ok(opts.length === 2 && !opts[0].many && opts[1].many && opts[0].list[1].p === 1, 'a menu item keeps its choices (one) and extras (any)');
  await R.click('nav.nav a[data-v=tables]'); await R.click('[data-act=tb_open] >> nth=0');
  await R.click('.it:has-text("Rice plate")'); await R.waitForSelector('[data-act=op_go]');
  await R.click('[data-act=op_pick][data-g="0"][data-x="1"]'); await R.click('[data-act=op_pick][data-g="1"][data-x="0"]');
  ok((await R.textContent('[data-act=op_go]')).includes('$6.50'), 'fish (+$1) and extra pepper (+$0.50) make the plate $6.50');
  await shot(R, '42-restaurant-choices');
  await R.click('[data-act=op_go]'); await R.waitForSelector('.ln:has-text("Rice plate (Fish, Extra pepper)")');
  await R.click('.it:has-text("Rice plate")'); await R.click('[data-act=op_go]');
  await R.waitForSelector('.ln:has-text("Rice plate (Chicken)")');
  ok((await R.locator('.ln:has-text("Rice plate")').count()) === 2, 'different choices go on separate lines');
  await R.click('[data-act=od_send]');
  const tk = await local(R, async () => { const S = await import('/js/store.js'); return S.all('kitchen_tickets').flatMap(k => k.items.map(i => i.name || i.n || JSON.stringify(i))).join(' | '); });
  ok(tk.includes('Rice plate (Fish, Extra pepper)'), 'the kitchen sees the choices and extras');
  // split the bill
  const firstBill = await local(R, async () => (await import('/js/ui.js')).A.orderId);
  await R.click('[data-act=od_more]'); await R.click('[data-act=om_split]'); await R.waitForSelector('#sp-new');
  await R.click('.li:has-text("Rice plate (Chicken)") [data-act=sp_q][data-v="1"]');
  ok((await R.textContent('#sp-new')).includes('$5.00'), 'the separate bill shows $5.00');
  await shot(R, '43-restaurant-split');
  await R.click('[data-act=sp_go]'); await R.waitForSelector('text=Separate bill');
  const sp = await local(R, async (id) => { const S = await import('/js/store.js'); const o = S.get('orders', id); return S.all('orders', x => x.status === 'open' && x.table_id === o.table_id).map(x => x.total_usd).sort(); }, firstBill);
  ok(sp.length === 2 && sp[0] === 5 && sp[1] === 6.5, 'split makes two bills on the same table: ' + sp.join(' and '));
  await R.click('nav.nav a[data-v=tables]');
  ok((await R.textContent('.main')).includes('bill 2'), 'the second bill shows on the Tables screen');
  // join it back
  await R.click('.tbl:has-text("bill 2")'); await R.click('[data-act=od_more]'); await R.click('[data-act=om_join]');
  await R.click(`[data-act=om_joingo][data-id="${firstBill}"]`); await R.click('[data-act=_askyes]'); await R.waitForSelector('text=Bills joined');
  const jn = await local(R, async (id) => { const S = await import('/js/store.js'); const o = S.get('orders', id); return [o.total_usd, S.all('orders', x => x.status === 'merged').length]; }, firstBill);
  ok(jn[0] === 11.5 && jn[1] === 1, 'joining puts everything back on one bill ($11.50)');

  // lodge: own room types with their price
  await R.click('nav.nav a[data-v=rooms]'); await R.click('[data-act=rm_edit][data-id=""]');
  await R.fill('#rm-name', 'Room 1'); await R.fill('#rm-type', 'Deluxe'); await R.dispatchEvent('#rm-type', 'change');
  await R.fill('#rm-pday', '3500'); await R.selectOption('#rm-pcur', 'LRD'); await R.click('[data-act=rm_save]');
  await R.click('[data-act=rm_edit][data-id=""]'); await R.fill('#rm-name', 'Room 2'); await R.fill('#rm-type', 'Deluxe'); await R.dispatchEvent('#rm-type', 'change');
  ok(await R.inputValue('#rm-pday') === '3500', 'a second Deluxe room gets the Deluxe price');
  await R.click('[data-act=rm_save]'); await R.waitForSelector('.tbl:has-text("Room 2")');
  ok((await R.textContent('.main')).includes('Deluxe'), 'rooms show under the business\'s own room type');
  // a booking with a deposit
  const day2 = await local(R, async () => { const M = await import('/js/model.js'); const d = new Date(M.today() + 'T12:00:00'); d.setDate(d.getDate() + 2); return d.toISOString().slice(0, 10); });
  await R.click('[data-act=lg_book]'); await R.fill('#bk-day', day2); await R.dispatchEvent('#bk-day', 'change');
  await R.fill('#bk-n', '2'); await R.dispatchEvent('#bk-n', 'change');
  await R.fill('#bk-name', 'Mr. Kollie'); await R.fill('#bk-phone', '0886111222'); await R.selectOption('#bk-room', { label: 'Room 1 · Deluxe' });
  await R.fill('#bk-dep', '1000'); await R.click('[data-act=lb_save]'); await R.waitForSelector('text=Room 1 booked');
  await R.click('[data-act=lg_tab][data-v=cal]'); await R.waitForSelector('.caltbl');
  ok((await R.locator('td.cal.bk').count()) === 2, 'the calendar shows the booking on 2 nights');
  await shot(R, '44-lodge-calendar');
  // no double booking
  await R.click('[data-act=lg_book]'); await R.fill('#bk-day', day2); await R.dispatchEvent('#bk-day', 'change');
  ok(!(await R.locator('#bk-room option').allTextContents()).some(x => x.includes('Room 1')), 'a booked room cannot be booked again for the same nights');
  await R.click('#modal [data-act=mclose]');
  // check in with the guest register
  await R.click('[data-act=lg_tab][data-v=rooms]'); await R.click('[data-act=rm_in]:has-text("Room 2")');
  await R.waitForSelector('#ci-name'); await R.fill('#ci-name', 'Ms. Hawa Sirleaf'); await R.fill('#ci-phone', '0777 999 000');
  await R.click('summary:has-text("Guest register")'); await R.fill('#gr-idn', 'LR-A12345'); await R.fill('#gr-from', 'Gbarnga'); await R.fill('#gr-to', 'Buchanan');
  await shot(R, '45-lodge-checkin');
  await R.click('[data-act=ci_go]'); await R.waitForSelector('text=checked in to Room 2');
  await R.click('#modal [data-act=mclose]').catch(() => {});
  // Room 1 for 3 nights clashes with the booking
  await R.click('[data-act=rm_in]:has-text("Room 1")'); await R.waitForSelector('#ci-name'); await R.fill('#ci-name', 'Walk-in guest');
  await R.fill('#ci-qty', '3'); await R.dispatchEvent('#ci-qty', 'change'); await R.waitForTimeout(100); await R.fill('#ci-name', 'Walk-in guest');
  await R.click('[data-act=ci_go]'); await R.waitForSelector('text=booked for Mr. Kollie');
  ok(true, 'checking in over a booked night is stopped');
  await R.click('#modal [data-act=mclose]');
  // pay and check out: the room needs cleaning
  await local(R, async () => { const S = await import('/js/store.js'); const s = S.all('stays', x => x.guest_name === 'Ms. Hawa Sirleaf')[0]; const o = S.get('orders', s.order_id); S.save('payments', { order_id: o.id, method: 'Cash', currency: 'LRD', amount: o.total_lrd, rate: o.rate, received_by: 'test', received_at: new Date().toISOString() }); o.status = 'paid'; o.closed_at = new Date().toISOString(); S.save('orders', o); });
  await R.click('[data-act=rm_stay]:has-text("Room 2")'); await R.click('[data-act=st_out]'); await R.waitForSelector('text=needs cleaning');
  await R.waitForSelector('.tbl.hk-dirty:has-text("Room 2")');
  ok(true, 'after check-out the room shows "Needs cleaning"');
  await R.click('.tbl.hk-dirty:has-text("Room 2")'); await R.click('[data-act=hk_clean]'); await R.waitForSelector('[data-act=rm_in]:has-text("Room 2")');
  ok(true, 'housekeeping marks the room clean and it is free again');
  // a returning guest
  await R.click('[data-act=rm_in]:has-text("Room 2")'); await R.waitForSelector('#ci-phone'); await R.fill('#ci-phone', '0777999000'); await R.dispatchEvent('#ci-phone', 'change');
  await R.waitForSelector('#ci-past >> text=Welcome back');
  await R.click('[data-act=ci_past]');
  ok(await R.inputValue('#ci-name') === 'Ms. Hawa Sirleaf' && await R.inputValue('#gr-idn') === 'LR-A12345', 'a returning guest is found by phone and their details filled in');
  await R.click('#modal [data-act=mclose]');
  // cancel the booking and give back the deposit
  await R.click('[data-act=lg_tab][data-v=cal]'); await R.click('td.cal.bk button >> nth=0'); await R.click('[data-act=lb_cancel]'); await R.click('[data-act=_askyes]');
  await R.waitForFunction(() => !document.querySelector('td.cal.bk'));
  const dep = await local(R, async () => { const S = await import('/js/store.js'); return S.all('payments', p => p.reservation_id).map(p => Number(p.amount)).sort((a, b) => a - b); });
  ok(dep.length === 2 && dep[0] === -1000 && dep[1] === 1000, 'cancelling gives the L$1,000 deposit back');
  // guest register and occupancy
  await R.click('[data-act=lg_tab][data-v=guests]');
  ok((await R.textContent('table')).includes('LR-A12345'), 'the guest register lists the guest with their ID');
  const gpdf = await local(R, async () => { const P = await import('/js/print.js'); const L = await import('/js/views/lodge.js'); const M = await import('/js/model.js'); const c = await P.capturePdf(() => L.registerPdf(M.today().slice(0, 7))); return c ? await c.blob.text() : ''; });
  ok(gpdf.includes('LR-A12345') && gpdf.includes('Gbarnga'), 'the guest register PDF has the ID and where the guest came from');
  await R.click('[data-act=lg_tab][data-v=report]'); await R.waitForSelector('#oc-pct');
  ok(/\d+%/.test(await R.textContent('#oc-pct')), 'the occupancy report shows rooms filled %');
  await shot(R, '46-lodge-occupancy');
  await synced(R);
  const ldb = await db(`select (select count(*)::int from stays where id_no = 'LR-A12345') s, (select housekeeping from rooms where name = 'Room 2') h, (select count(*)::int from reservations where room_id is not null) r, (select count(*)::int from orders where status = 'merged') m`);
  ok(ldb[0].s === 1 && ldb[0].h === 'clean' && ldb[0].r === 1 && ldb[0].m === 1, 'guest register, housekeeping, bookings and joined bills are saved online');

  // ================= Phase 5: licences =================
  await adm.click('[data-act=reload]'); await adm.click('.side [data-act=go][data-v=plans]');
  ok(await adm.inputValue('#r-pStarter') === '10' && await adm.inputValue('#r-pPro') === '45' && await adm.inputValue('#r-grace') === '7', 'the console starts with Starter $10, Pro $45 and 7 grace days');
  await adm.fill('#r-om', '0770 000 111'); await adm.fill('#r-mtn', '0880 000 222'); await adm.fill('#r-name', 'LaaLa Liberia');
  await adm.click('[data-act=rsave]'); await adm.waitForSelector('text=Saved');
  await adm.click('.side [data-act=go][data-v=clients]');
  ok((await adm.textContent('tbody')).includes('Free trial') && (await adm.textContent('tbody')).includes('Founding'), 'new clients start on a free trial as founding clients');
  await shot(adm, '47-console-licences');
  const SL = shop.page;
  await local(SL, async () => { const Y = await import('/js/sync.js'); await Y.run(); });
  await SL.click('nav.nav a[data-v=licence]'); await SL.waitForSelector('#lc-state');
  ok((await SL.textContent('#lc-state')).includes('Free trial'), 'the shop sees its free trial');
  ok(/LL-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}/.test(await SL.textContent('#lc-code')), 'the Licence page shows the licence code');
  { const [dl] = await Promise.all([SL.waitForEvent('download'), SL.click('[data-act=lc_cert]')]); ok(/^Licence .*LL-.*\.pdf$/.test(dl.suggestedFilename()), 'the owner downloads the licence certificate: ' + dl.suggestedFilename()); }
  ok((await SL.textContent('.plans')).includes('$7.00') && (await SL.textContent('.plans')).includes('30% off'), 'founding client: Starter is $7.00 a month (30% off $10)');
  await shot(SL, '48-licence-plans');
  await SL.click('[data-act=lc_pay][data-v=Starter]'); await SL.click('[data-act=lc_bill][data-v=annual]');
  ok((await SL.textContent('#lc-amt')).includes('$70.00') && (await SL.textContent('#modal')).includes('0770 000 111'), 'a year of Starter is $70 and shows where to send the Orange Money');
  await SL.fill('#lc-ref-in', 'MP241207.1530.B777'); await SL.fill('#lc-phone', '0777123456');
  await shot(SL, '49-licence-pay');
  await SL.click('[data-act=lc_send]'); await SL.waitForSelector('text=Payment waiting to be confirmed');
  ok(true, 'the owner sends the payment for checking');
  await adm.click('[data-act=reload]');
  await adm.waitForFunction(() => document.querySelector('#a-wait')?.textContent.trim() === '1', null, { timeout: 8000 }).catch(() => {});
  ok((await adm.textContent('#a-wait')).trim() === '1', 'the console shows 1 payment to check');
  adm.once('dialog', d => d.accept());
  await adm.click('.side [data-act=go][data-v=payments]'); await adm.click('[data-act=confirm]'); await adm.waitForSelector('text=is paid until');
  const lic = await db(`select plan, billing, licence_until::text u, (current_date + 30 + interval '12 months')::date::text want from businesses where name = 'Mama Shop'`);
  ok(lic[0].plan === 'Starter' && lic[0].billing === 'annual' && lic[0].u === lic[0].want, 'confirming adds 12 months after the trial ends: ' + lic[0].u);
  await local(SL, async () => { const Y = await import('/js/sync.js'); await Y.run(); });
  await SL.click('nav.nav a[data-v=today]'); await SL.click('nav.nav a[data-v=licence]');
  ok((await SL.textContent('#lc-state')).includes('Paid'), 'the shop sees it is paid');
  // ten days after the end: read-only
  await db(`update businesses set licence_until = current_date - 10 where name = 'Mama Shop'`);
  await local(SL, async () => { const Y = await import('/js/sync.js'); await Y.run(); });
  await SL.click('nav.nav a[data-v=sell]'); await SL.waitForSelector('.lcbar.bad');
  ok((await SL.textContent('.lcbar')).includes('Read-only'), 'every screen shows the read-only bar');
  const before = await local(SL, async () => (await import('/js/store.js')).all('order_items').length);
  await SL.click('.it >> nth=0'); await SL.waitForSelector('text=The licence has ended');
  ok(await local(SL, async () => (await import('/js/store.js')).all('order_items').length) === before, 'a read-only shop cannot sell');
  await shot(SL, '50-licence-readonly');
  await SL.click('nav.nav a[data-v=dash]'); await SL.waitForTimeout(300);
  ok(!(await SL.textContent('#app')).includes('Something went wrong'), 'a read-only shop can still look at its reports');
  await adm.click('[data-act=reload]'); await adm.click('.side [data-act=go][data-v=clients]');
  await adm.waitForFunction(() => document.querySelector('[data-act=filt][data-v=readonly]')?.textContent.includes('(1)'), null, { timeout: 8000 }).catch(() => {});
  ok((await adm.textContent('[data-act=filt][data-v=readonly]')).includes('(1)'), 'the console filter shows 1 read-only client');
  // three days after the end: grace
  await db(`update businesses set licence_until = current_date - 3 where name = 'Mama Shop'`);
  await local(SL, async () => { const Y = await import('/js/sync.js'); await Y.run(); });
  await SL.click('nav.nav a[data-v=today]'); await SL.waitForSelector('.lcbar');
  ok((await SL.textContent('.lcbar')).includes('4 days left before the app becomes read-only'), 'in the grace days the bar counts down to read-only');
  await db(`update businesses set licence_until = current_date + 365 where name = 'Mama Shop'`);
  // a sale made while this device did not yet know the client was suspended must not be lost
  await local(SL, async () => { const Y = await import('/js/sync.js'); await Y.run(); });
  await db(`update businesses set status = 'suspended' where name = 'Mama Shop'`);
  const keptId = await local(SL, async () => { const S = await import('/js/store.js'); return S.save('expenses', { day: '2026-12-01', description: 'Offline sale test cost', amount: 1, currency: 'USD' }).id; });
  await local(SL, async () => { const Y = await import('/js/sync.js'); await Y.run(); });
  const kept = await local(SL, async id => { const S = await import('/js/store.js'); return S.outboxItems().some(([k]) => k === 'expenses:' + id) && !(S.meta.syncErrors || []).some(e => e.id === id); }, keptId);
  ok(kept, 'a record made before the device knew the client was suspended is kept, not thrown away');
  await db(`update businesses set status = 'active' where name = 'Mama Shop'`);
  await local(SL, async () => { const Y = await import('/js/sync.js'); await Y.run(); });
  ok((await db(`select count(*)::int n from expenses where id = '${keptId}'`))[0].n === 1, 'once the client is active again, the kept record uploads');

  // ---------- terms of use, your records, delete request ----------
  await local(SL, async () => { const Y = await import('/js/sync.js'); await Y.run(); });
  const tb = (await db(`select terms_version, terms_by from businesses where name = 'Mama Shop'`))[0];
  ok(tb.terms_version === '2026-12' && tb.terms_by === 'owner1@shop.test', 'the owner\'s acceptance of the Terms is saved with the version and email');
  for (const pg of ['terms.html', 'privacy.html']) {
    const { page: lp } = await newPage('legal-' + pg); await lp.goto(BASE + '/' + pg); await lp.waitForSelector('[data-k=name]');
    ok((await lp.textContent('h1')).length > 5 && (await lp.textContent('main')).includes('LaaLa') && (await lp.locator('.ph').count()) > 0, pg + ' opens, shows the product name and marks the details still to fill in');
    if (pg === 'privacy.html') await shot(lp, '52-privacy');
  }
  await SL.click('nav.nav a[data-v=settings]'); await SL.click('[data-act=st_tab][data-v=business]'); await SL.waitForSelector('#rec-card');
  ok((await SL.textContent('#rec-terms')).includes('You accepted'), 'Settings shows when the Terms were accepted');
  const xl = await local(SL, async () => { const P = await import('/js/print.js'); const R = await import('/js/views/records.js');
    const c = await P.capturePdf(() => R.recordsXlsx()); if (!c) return null; const b = new Uint8Array(await c.blob.arrayBuffer()); let s = ''; for (const x of b) s += String.fromCharCode(x); return { n: c.filename, b64: btoa(s) }; });
  ok(xl && /records .*\.xlsx$/.test(xl.n), 'the owner downloads all records as an Excel file');
  const xb = Buffer.from(xl.b64, 'base64'), xs = xb.toString('latin1');
  fs.writeFileSync(path.join(SHOTS, 'records.xlsx'), xb);
  ok(xs.startsWith('PK') && xs.includes('Items and prices') && xs.includes('Sales') && xs.includes('Mosquito net') && !xs.includes('pin_hash'), 'the Excel file has a sheet per list (items, sales…) and no PIN secrets');
  const allow = await local(SL, async () => { const L = await import('/js/views/licence.js'); return ['rec_xlsx', 'bk_dl', 'rec_del'].every(a => L.allowTap(a)); });
  ok(allow, 'records can be downloaded and deletion asked even when the app is read-only');
  await SL.click('[data-act=rec_del]'); await SL.fill('#rec-why', 'Testing'); await SL.click('[data-act=rec_send]');
  ok((await SL.textContent('#toast')).includes('Type DELETE'), 'asking to delete needs DELETE typed');
  await SL.fill('#rec-confirm', 'delete'); await SL.click('[data-act=rec_send]'); await SL.waitForSelector('#rec-req');
  await shot(SL, '51-your-records');
  ok((await db(`select count(*)::int n from data_requests where status = 'open'`))[0].n === 1, 'the delete request is saved');
  await adm.click('[data-act=reload]'); await adm.click('.side [data-act=go][data-v=support]'); await adm.waitForSelector('#a-reqs');
  ok((await adm.textContent('#a-reqs')).includes('Mama Shop') && (await adm.textContent('#a-reqs')).includes('Testing'), 'the console lists the delete request with the reason');
  await SL.click('[data-act=rec_keep]'); await SL.waitForSelector('[data-act=rec_del]');
  ok((await db(`select count(*)::int n from data_requests where status = 'open'`))[0].n === 0, 'the owner can cancel the request and keep the records');
  await adm.click('[data-act=reload]'); await adm.waitForFunction(() => !document.querySelector('#a-reqs'), null, { timeout: 8000 }).catch(() => {});
  ok((await adm.locator('#a-reqs').count()) === 0, 'the console no longer lists it');
  // the terms change: the owner is asked again
  await db(`update businesses set terms_version = '2026-01' where name = 'Mama Shop'`);
  await local(SL, async () => { const Y = await import('/js/sync.js'); await Y.run(); });
  await SL.click('nav.nav a[data-v=today]'); await SL.waitForSelector('.today');
  ok((await SL.textContent('.today')).includes('Please accept the Terms of use'), 'when the Terms change, Today asks the owner to accept them');
  await SL.click('.alert:has-text("Please accept the Terms")'); await SL.click('[data-act=rec_accept]'); await SL.waitForSelector('#rec-terms:has-text("You accepted")');
  ok((await db(`select terms_version from businesses where name = 'Mama Shop'`))[0].terms_version === '2026-12', 'the owner accepts the new Terms in Settings');
  // the Play Store version: licence status only, no prices or payment steps (Google Play payments policy)
  await SL.evaluate(() => localStorage.setItem('bd-store', 'play'));
  await SL.click('nav.nav a[data-v=licence]'); await SL.waitForSelector('#lc-state');
  ok((await SL.locator('#lc-store').count()) === 1 && (await SL.locator('.plans, [data-act=lc_pay]').count()) === 0 && !(await SL.textContent('#app')).includes('Orange Money to'),
    'in the Play Store app the Licence screen shows the status but no prices or payment steps');
  await shot(SL, '53-licence-play-store');
  await SL.evaluate(() => localStorage.removeItem('bd-store'));
  await SL.click('nav.nav a[data-v=today]'); await SL.click('nav.nav a[data-v=licence]'); await SL.waitForSelector('.plans');
  ok(true, 'the web app still shows the plans and how to pay');
  { const { page: lp } = await newPage('play-files');
    const r1 = await lp.goto(BASE + '/.well-known/assetlinks.json'); const j = JSON.parse(await r1.text());
    const r2 = await lp.goto(BASE + '/delete-account.html');
    ok(j[0].target.package_name === 'com.laala.app' && r2.ok() && (await lp.textContent('main')).includes('Ask to delete'), 'the Play Store link file and the delete-your-account page are served'); }

  // ---------- gift cards ----------
  await addClient('Kula Fashion', 'boutique', 'owner9@gift.test', {});
  const gf = await setupOwner('Kula', 'owner9@gift.test', '4321'), G = gf.page;
  ok((await navOf(G)).includes('Gift cards'), 'a boutique gets Gift cards switched on by its business type');
  await local(G, async () => {
    const S = await import('/js/store.js'), cat = S.all('categories')[0].id;
    S.save('menu_items', { name: 'Lappa skirt', category_id: cat, area: 'Products', station: 'none', price: 40, currency: 'USD', active: true, options: [], sort: 0 });
    S.save('menu_items', { name: 'Head tie', category_id: cat, area: 'Products', station: 'none', price: 1500, currency: 'LRD', active: true, options: [], sort: 1 });
  });
  await synced(G);
  // the owner picks the business colour: the gift cards use it
  await G.click('nav.nav a[data-v=settings]'); await G.click('[data-act=st_tab][data-v=business]');
  await G.click('[data-act=lk_pick]:has-text("Liberia")');
  const tryLook = await G.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--flame').trim());
  await G.click('[data-act=lk_bg][data-v="#ffffff"]'); await G.click('[data-act=lk_ls][data-v=round]'); await G.click('[data-act=lk_save]'); await G.waitForSelector('text=Your new look is saved');
  const look = await local(G, async () => { const s = (await import('/js/model.js')).settings(); return [s.color, s.color2, s.color3, s.bg, s.ground, s.logoStyle, getComputedStyle(document.documentElement).getPropertyValue('--flame').trim(), getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()].join(' '); });
  ok(look === '#bf0a30 #5b8ee6 #002868 #ffffff light round #bf0a30 #ffffff' && tryLook === '#bf0a30', 'the owner picks a full theme in Settings (Liberia, white background, logo in a circle): the app changes colour at once and it is saved: ' + look);
  ok(await G.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--brand').trim()) === '#002868' && await G.$('nav.nav .brand .blogo.s-round'), 'the side menu wears the chosen menu colour and the logo sits in a white circle');
  const lookPaper = await local(G, async () => { const K = await import('/js/pdfkit.js'); const l = K.look('main'); return [l.band.join(','), l.second.join(',')].join(' | '); });
  ok(lookPaper.startsWith('0,40,104 | 91,142,230'), 'A4 receipts and invoices use the business colours (menu colour band and second-colour stripe): ' + lookPaper);
  // sell a US$25 card, paid by Orange Money
  await G.click('nav.nav a[data-v=giftcards]'); await G.waitForSelector('[data-act=gc_sell]');
  await G.click('[data-act=gc_sell]');
  await G.click('[data-act=gs_cur][data-v=USD]'); await G.click('[data-act=gs_amt][data-v="25"]');
  await G.fill('#gs-buyer', 'Mamie Doe'); await G.fill('#gs-to', 'Comfort'); await G.fill('#gs-tph', '0777 555 444'); await G.fill('#gs-msg', 'Happy birthday, my sister!');
  await G.click('[data-act=gs_pay][data-v=om]');
  await G.click('[data-act=gs_go]');
  ok((await G.textContent('#gs-msg2')).includes('transaction ID'), 'selling a card by Orange Money needs the transaction ID');
  await G.fill('#gs-ref', 'MP2612.0815.GC1'); await G.click('[data-act=gs_go]');
  await G.waitForSelector('#modal .gcard');
  const code1 = (await G.textContent('#gc-code')).trim();
  ok((await G.getAttribute('#gc-card', 'style')).includes('--gc1:#bf0a30;--gc2:#002868'), 'the gift card is in the business colours (main colour to menu colour)');
  ok(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code1) && await G.locator('#modal .gc-qr svg').count() === 1, 'the card has a 12-character code and a QR code: ' + code1);
  await G.setViewportSize({ width: 390, height: 844 }); await G.waitForTimeout(500); await G.evaluate(() => document.getElementById('toast')?.classList.remove('show')); await G.waitForTimeout(300); await shot(G, 'gc-1-card-ready'); await G.click('#modal .gc-flip summary'); await G.locator('#gc-back').scrollIntoViewIfNeeded(); await G.waitForTimeout(300); await shot(G, 'gc-1b-card-back'); ok((await G.textContent('#gc-back')).includes('will never ask for your code'), 'the back of the card tells the customer how to keep it safe'); await G.setViewportSize({ width: 1280, height: 800 }); await G.waitForTimeout(200);
  await G.click('[data-act=gc_send]'); await G.waitForSelector('#sd-ph');
  ok((await G.inputValue('#sd-ph')).includes('0777 555 444'), 'Send fills in the WhatsApp number of the person getting the card');
  await G.click('#modal [data-act=mclose]');
  const gcPdf = await local(G, async () => { const C = await import('/js/views/giftcards.js'), P = await import('/js/print.js'), S = await import('/js/store.js');
    const r = await P.capturePdf(() => C.cardPdf(S.all('gift_cards')[0])); const b = new Uint8Array(await r.blob.arrayBuffer()); let t = ''; for (const x of b) t += String.fromCharCode(x); return { name: r.filename, b64: btoa(t) }; });
  fs.writeFileSync(path.join(SHOTS, 'gc-card.pdf'), Buffer.from(gcPdf.b64, 'base64'));
  ok(/^Gift card [A-Z2-9]{4}\.pdf$/.test(gcPdf.name) && gcPdf.b64.length > 4000, 'the card makes a PDF to print or send: ' + gcPdf.name);
  const gcPic = await local(G, async () => { const C = await import('/js/views/giftcards.js'), S = await import('/js/store.js'); const f = await C.cardPicture(S.all('gift_cards')[0]); const b = new Uint8Array(await f.slice(0, 8).arrayBuffer()); const i = await createImageBitmap(f); return { name: f.name, type: f.type, sig: [...b.slice(1, 4)].map(c => String.fromCharCode(c)).join(''), w: i.width, h: i.height }; });
  ok(/^Gift card [A-Z2-9]{4}\.png$/.test(gcPic.name) && gcPic.sig === 'PNG' && gcPic.w === 1600 && gcPic.h === 1000, 'the front of the card saves as a picture (PNG) to send by WhatsApp: ' + gcPic.name);
  await synced(G);
  const gcDb = await db(`select g.value, g.currency, g.to_name, p.method, p.amount, p.ref from gift_cards g join payments p on p.gift_card_id = g.id join businesses b on b.id = g.business_id where b.name = 'Kula Fashion'`);
  ok(gcDb.length === 1 && Number(gcDb[0].value) === 25 && gcDb[0].method === 'Orange Money' && Number(gcDb[0].amount) === 25, 'the card and its Orange Money payment are saved online');
  // the books: no sale yet, but the business owes US$25 on the card
  const gbk = await local(G, async () => { const B = await import('/js/views/books.js'), M = await import('/js/model.js'); const pl = B.profitLoss([M.today()]), oo = B.ownOwe(); return { sales: pl.sales, other: pl.otherTot, owe: (oo.owe.find(x => x[0] === 'Gift cards not spent yet') || [])[1] }; });
  ok(gbk.sales === 0 && gbk.other === 0 && Math.abs(gbk.owe - 25) < 0.001, 'selling a card is not a sale: Books shows US$25 owed on gift cards');
  const gcb = await local(G, async () => { const B = await import('/js/views/books.js'), M = await import('/js/model.js'); return B.cashBook(M.today().slice(0, 7)).rows.map(r => r.what).join('|'); });
  ok(gcb.includes('Gift card sold'), 'the cash book shows the money from the card sale');

  // spend it with the internet OFF: the only device is the gift card till
  await gf.ctx.setOffline(true); await G.evaluate(() => window.dispatchEvent(new Event('offline'))); await G.waitForSelector('.sync.off');
  await G.click('nav.nav a[data-v=sell]'); await G.click('.it:has-text("Lappa skirt")'); await G.waitForSelector('.ln:has-text("Lappa skirt")');
  await G.click('[data-act=od_pay]');
  if (await G.locator('#sh-fu').count()) { await G.fill('#sh-fu', '20'); await G.fill('#sh-fl', '1000'); await G.click('[data-act=sh_opengo]'); }
  await G.waitForSelector('#py-amt');
  await G.click('[data-act=py_m][data-v=gift]');
  await G.fill('#py-gc', 'XXXX-XXXX-XXXX'); await G.click('[data-act=py_gc]');
  await G.waitForFunction(() => /not found|No gift card/.test(document.querySelector('#py-msg')?.textContent || ''));
  ok(true, 'a wrong code is refused');
  await G.fill('#py-gc', code1.toLowerCase().replace(/-/g, ' ')); await G.click('[data-act=py_gc]');
  await G.waitForSelector('#py-gamt');
  ok((await G.textContent('#py-gcleft')).includes('$25.00') && await G.inputValue('#py-gamt') === '25', 'the till finds the card (typed in small letters with spaces) and offers its US$25');
  await G.setViewportSize({ width: 390, height: 844 }); await G.waitForTimeout(500); await G.evaluate(() => document.getElementById('toast')?.classList.remove('show')); await G.waitForTimeout(300); await shot(G, 'gc-2-till-gift-card'); await G.setViewportSize({ width: 1280, height: 800 }); await G.waitForTimeout(200);
  await G.click('[data-act=py_gcuse]');
  await G.waitForSelector('[data-act=py_m][data-v=cash_usd].on');
  ok((await G.textContent('#modal .due')).includes('$15.00'), 'the card pays US$25 of the US$40 skirt: US$15 still to pay');
  await G.click('.chip:has-text("Exact")');
  await G.waitForSelector('#modal .paid');
  await G.click('#modal summary');
  const grc = await G.textContent('#modal .rp');
  ok(grc.includes('Gift card') && grc.includes('left $0.00') && !grc.includes(code1), 'the receipt shows the gift card (last 4 only) and what is left on it');
  ok((await G.textContent('#modal .paid')).includes('Gift card'), 'the paid screen says Gift card, not Pay later');
  await G.setViewportSize({ width: 390, height: 844 }); await G.waitForTimeout(500); await G.evaluate(() => document.getElementById('toast')?.classList.remove('show')); await G.waitForTimeout(300); await shot(G, 'gc-3-paid-with-card'); await G.setViewportSize({ width: 1280, height: 800 }); await G.waitForTimeout(200);
  await G.click('#modal button:has-text("New sale")');
  // the same card again, still offline: refused
  await G.click('.it:has-text("Head tie")'); await G.click('[data-act=od_pay]'); await G.waitForSelector('#py-amt');
  await G.click('[data-act=py_m][data-v=gift]'); await G.fill('#py-gc', code1); await G.click('[data-act=py_gc]');
  await G.waitForFunction(() => /Nothing is left/.test(document.querySelector('#py-msg')?.textContent || ''));
  ok(true, 'offline, the same card cannot be spent a second time');
  await G.click('[data-act=py_m][data-v=cash_lrd]'); await G.click('.chip:has-text("Exact")'); await G.waitForSelector('#modal .paid'); await G.click('#modal button:has-text("New sale")');
  await gf.ctx.setOffline(false); await G.evaluate(() => window.dispatchEvent(new Event('online')));
  await synced(G);
  const useDb = await db(`select u.amount, u.currency, o.status from gift_card_uses u join orders o on o.id = u.order_id join businesses b on b.id = u.business_id where b.name = 'Kula Fashion'`);
  ok(useDb.length === 1 && Number(useDb[0].amount) === 25 && useDb[0].status === 'paid', 'back online, the US$25 spent offline uploads and the database accepts it');
  const bk2 = await local(G, async () => { const B = await import('/js/views/books.js'), M = await import('/js/model.js'); const pl = B.profitLoss([M.today()]), oo = B.ownOwe(); return { sales: pl.sales, r: M.rate(), owe: (oo.owe.find(x => x[0] === 'Gift cards not spent yet') || [])[1]}; });
  ok(Math.abs(bk2.sales - 40 - Math.round(1500 / bk2.r * 100) / 100) < 0.011 && Math.abs(bk2.owe) < 0.001, 'after the card is spent, the US$40 skirt counts as a sale (with the L$1,500 head tie paid in cash) and nothing is owed on cards');

  // void the sale: the US$25 goes back on the card
  const oid = (await db(`select o.id from orders o join businesses b on b.id = o.business_id where b.name = 'Kula Fashion' and o.status = 'paid'`))[0].id;
  await local(G, async id => (await import('/js/views/pay.js')).showReceipt(id), oid);
  await G.click('[data-act=rc_void]'); await G.fill('#ap-why', 'Customer changed her mind'); await G.click('[data-act=_apok]');
  await G.waitForFunction(() => !document.querySelector('#modal .ov'));
  const left1 = await local(G, async () => { const C = await import('/js/views/giftcards.js'), S = await import('/js/store.js'); return C.leftOn(S.all('gift_cards')[0]); });
  ok(left1 === 25, 'voiding the sale puts the US$25 back on the card');

  // a L$ card, spent a bit at a time
  await G.click('nav.nav a[data-v=giftcards]'); await G.click('[data-act=gc_sell]');
  await G.click('[data-act=gs_cur][data-v=LRD]'); await G.click('[data-act=gs_amt][data-v="5000"]');
  await G.fill('#gs-buyer', 'Church choir'); await G.click('[data-act=gs_pay][data-v=cash_lrd]');
  ok((await G.textContent('#gs-go')).includes('L$5,000'), 'a L$5,000 card paid in cash L$');
  await G.click('[data-act=gs_go]'); await G.waitForSelector('#modal .gcard');
  const code2 = (await G.textContent('#gc-code')).trim(); await G.click('#modal [data-act=mclose]');
  await G.click('nav.nav a[data-v=sell]'); await G.click('.it:has-text("Head tie")'); await G.click('[data-act=od_pay]'); await G.waitForSelector('#py-amt');
  await G.click('[data-act=py_m][data-v=gift]'); await G.fill('#py-gc', code2); await G.press('#py-gc', 'Enter');
  await G.waitForSelector('#py-gamt');
  ok(await G.inputValue('#py-gamt') === '1500', 'a L$ card pays the L$1,500 head tie in full');
  await G.click('[data-act=py_gcuse]'); await G.waitForSelector('#modal .paid'); await G.click('#modal button:has-text("New sale")');
  await synced(G);
  // the owner's list of cards
  await G.click('nav.nav a[data-v=giftcards]'); await G.waitForSelector('#gc-list');
  const lst = await G.textContent('#gc-list');
  ok(lst.includes('L$3,500') && lst.includes('of L$5,000') && lst.includes('Comfort') && lst.includes('$25.00') && !lst.includes(code1), 'the list shows each card with what is left (L$3,500 of L$5,000; US$25), without the full codes');
  await G.waitForTimeout(500); await G.evaluate(() => document.getElementById('toast')?.classList.remove('show')); await G.waitForTimeout(300); await shot(G, 'gc-4-owner-list');

  // Any till: the database locks the card, so two tills spending at the same moment cannot both win
  await G.click('nav.nav a[data-v=settings]'); await G.click('[data-act=st_tab][data-v=gift]');
  await G.click('[data-act=gt_mode][data-v=any]'); await G.click('[data-act=gt_save]'); await G.waitForSelector('text=Saved');
  await G.waitForTimeout(500); await shot(G, 'gc-5-settings');
  const race = await local(G, async () => {
    const Y = await import('/js/sync.js'), S = await import('/js/store.js'), g = S.all('gift_cards', x => x.currency === 'USD')[0];
    const r = await Promise.allSettled([1, 2].map(() => Y.rpc('gift_spend', { p: { card_id: g.id, amount: 20 } })));
    return r.map(x => x.status + ':' + (x.reason ? x.reason.message : ''));
  });
  ok(race.filter(x => x.startsWith('fulfilled')).length === 1 && race.some(x => /Not enough/.test(x)), 'two tills spend US$20 from the US$25 card at the same moment: only one wins (' + race.join(' / ') + ')');
  await gf.ctx.setOffline(true); await G.evaluate(() => window.dispatchEvent(new Event('offline')));
  await G.click('nav.nav a[data-v=sell]'); await G.click('.it:has-text("Head tie")'); await G.click('[data-act=od_pay]'); await G.waitForSelector('#py-amt');
  await G.click('[data-act=py_m][data-v=gift]');
  ok((await G.textContent('#py-gcno')).includes('need the internet'), 'in Any till mode a till with no internet is told to take another payment');
  await G.click('#modal [data-act=mclose]');
  await gf.ctx.setOffline(false); await G.evaluate(() => window.dispatchEvent(new Event('online')));
  await synced(G); await G.waitForFunction(() => import('/js/sync.js').then(Y => (window.__sy = !Y.status.syncing)) && window.__sy);   // the download after going online must not undo the next step
  // One till chosen as another device: this device cannot take cards
  await local(G, async () => { const S = await import('/js/store.js'); const b = S.meta.business; await S.setMeta('business', { ...b, settings: { ...b.settings, gift: { mode: 'one', till: '00000000-0000-0000-0000-0000000000ff', tillName: 'Front till' } } }); });
  await G.click('nav.nav a[data-v=giftcards]'); await G.click('nav.nav a[data-v=sell]'); await G.click('.it:has-text("Head tie")'); await G.click('[data-act=od_pay]'); await G.waitForSelector('#py-amt');
  await G.click('[data-act=py_m][data-v=gift]');
  ok((await G.textContent('#py-gcno')).includes('only at Front till'), 'with One till, another device is told cards are taken only at the gift card till');
  await G.click('#modal [data-act=mclose]');

  // ================= Dec 9: staff PIN, nightly summary, loyalty points, balance page =================
  const phoneShot = async (page, name) => { await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(500); await page.evaluate(() => document.getElementById('toast')?.classList.remove('show')); await page.waitForTimeout(300); await shot(page, name); await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(200); };
  const kulaId = (await db(`select id from businesses where name = 'Kula Fashion'`))[0].id;
  const pinIn = async (page, pin) => { for (const k of pin) await page.click(`.keypad [data-k="${k}"]`); };

  // ---------- quick staff sign-in: tap your name, 4-digit PIN, no internet needed ----------
  await local(G, async () => { const S = await import('/js/store.js'), M = await import('/js/model.js'); S.save('staff', { name: 'Hawa Kamara', role: 'cashier', active: true, ...(await M.makePin('2580')) }); });
  await synced(G);
  await G.click('[data-act=sh_lock]'); await G.waitForSelector('.lg .lg-grid');
  await gf.ctx.setOffline(true); await G.evaluate(() => window.dispatchEvent(new Event('offline')));
  ok((await G.locator('.lg-person').allTextContents()).some(t => t.includes('Hawa Kamara')) && (await G.textContent('.lg-brand')).includes('Kula Fashion'), 'the locked screen lists the staff by name, under the business name');
  await phoneShot(G, 'nw-1-who-is-working');
  await G.click('.lg-person:has-text("Hawa Kamara")'); await G.waitForSelector('.keypad');
  await pinIn(G, '1111'); await G.click('[data-act=lg_go]'); await G.waitForSelector('text=Wrong PIN');
  ok(true, 'a wrong PIN is refused');
  await pinIn(G, '25'); await phoneShot(G, 'nw-2-pin-pad'); await pinIn(G, '80');
  await G.click('[data-act=lg_go]'); await G.waitForSelector('nav.nav');
  ok((await G.textContent('.who')).includes('Hawa Kamara'), 'with no internet, Hawa taps her name, types her 4-digit PIN and is in');
  ok(!(await navOf(G)).includes('Settings'), 'a cashier does not see Settings');
  // sign-in v2: the PIN opens by itself the second time, offline status, wrong-PIN wait survives a reload
  await G.click('[data-act=sh_lock]'); await G.waitForSelector('#lg-net.off');
  ok((await G.textContent('#lg-net')).includes('No internet') && (await G.getAttribute('.lg', 'style')).includes('--lb:'), 'the locked screen says plainly there is no internet (sign-in still works) and uses the business colour');
  await G.click('.lg-person:has-text("Hawa Kamara")'); await G.waitForSelector('.keypad');
  ok((await G.textContent('#lg-msg')).includes('opens by itself'), 'the second time, the PIN pad says the PIN opens by itself');
  await pinIn(G, '2580'); await G.waitForSelector('nav.nav');
  ok((await G.textContent('.who')).includes('Hawa Kamara'), 'Hawa is in after her 4th number, without pressing Enter');
  await gf.ctx.setOffline(false); await G.evaluate(() => window.dispatchEvent(new Event('online')));
  await G.click('[data-act=sh_lock]'); await G.click('.lg-person:has-text("Hawa Kamara")');
  for (let i = 0; i < 5; i++) { await pinIn(G, '9999'); await G.waitForSelector('#lg-msg.err'); }
  await G.waitForSelector('.keypad.wait');
  ok((await G.textContent('#lg-msg')).includes('Try again in') && await G.locator('.keypad [data-k="1"]').isDisabled(), '5 wrong PINs: the keypad stops for a minute and shows the seconds left');
  await G.reload(); await G.waitForSelector('.lg .lg-grid'); await G.click('.lg-person:has-text("Hawa Kamara")');
  ok(await G.locator('.keypad [data-k="1"]').isDisabled(), 'reloading the page does not skip the wait');
  await G.evaluate(() => localStorage.removeItem('bd-pinlock')); await G.reload(); await G.waitForSelector('.lg .lg-grid');
  await G.click('.lg-person:has-text("Kula")'); await pinIn(G, '4321'); if (await G.locator('.keypad').count()) await G.click('[data-act=lg_go]'); await G.waitForSelector('nav.nav');

  // ---------- loyalty points ----------
  await G.click('nav.nav a[data-v=settings]'); await G.click('[data-act=st_tab][data-v=points]');
  ok((await G.locator('[data-act=lo_on][data-v="0"].on').count()) === 1, 'loyalty points start switched off: the owner decides');
  ok(await local(G, async () => (await import('/js/model.js')).loyal().on) === false, 'with points off, the till does not ask for a customer for points');
  await G.click('[data-act=lo_on][data-v="1"]'); await G.click('[data-act=lo_cur][data-v=LRD]');
  await G.fill('#lo-earn', '1'); await G.fill('#lo-min', '20'); await G.fill('#lo-val', '200');
  ok((await G.textContent('#lo-ex')).includes('L$200'), 'the example shows what 100 points pay in L$');
  await G.click('[data-act=lo_save]'); await G.waitForSelector('text=Saved');
  await shot(G, 'nw-3-points-settings');
  const L1 = await local(G, async () => (await import('/js/model.js')).loyal());
  ok(L1.on && L1.cur === 'LRD' && L1.value === 200 && L1.min === 20, 'the owner switches points on: 1 point per US$1, 100 points pay L$200, usable from 20 points');
  // sale 1: a US$40 skirt earns 40 points
  await G.click('nav.nav a[data-v=sell]'); await G.click('.it:has-text("Lappa skirt")'); await G.click('[data-act=od_pay]'); await G.waitForSelector('#py-amt');
  await G.fill('#py-cust', 'Musu Kollie · 0777 555 111'); await G.click('[data-act=py_link]'); await G.waitForSelector('#py-pts');
  ok((await G.textContent('#py-pts')).includes('0 points'), 'a new customer is linked at the till by name and phone');
  await G.click('.chip:has-text("Exact")'); await G.waitForSelector('#modal .paid'); await G.click('#modal summary');
  const r1 = await G.textContent('#modal .rp');
  ok(/Points earned\s*40/.test(r1) && /Points now\s*40/.test(r1), 'the receipt shows 40 points earned and 40 points now');
  await G.click('#modal button:has-text("New sale")');
  // sale 2: the L$1,500 head tie, part paid with points
  await G.click('.it:has-text("Head tie")'); await G.click('[data-act=od_pay]'); await G.waitForSelector('#py-amt');
  await G.fill('#py-cust', 'Musu Kollie · 0777 555 111'); await G.click('[data-act=py_link]'); await G.waitForSelector('[data-act=py_pts]');
  ok((await G.textContent('#py-pts')).includes('L$80'), 'at the till Musu\'s 40 points show as worth L$80 (and in US$)');
  await G.click('[data-act=py_pts]'); await G.waitForSelector('#modal td:has-text("Loyalty points")');
  ok((await G.textContent('#modal .due')).includes('1,420'), 'the points pay L$80: L$1,420 still to pay');
  await phoneShot(G, 'nw-4-till-points');
  await G.click('.chip:has-text("Exact")'); await G.waitForSelector('#modal .paid'); await G.click('#modal summary');
  const r2 = await G.textContent('#modal .rp'), rate2 = await local(G, async () => (await import('/js/model.js')).rate());
  const earn2 = Math.floor(1420 / rate2 + 1e-9);
  ok(/Points used\s*40/.test(r2) && new RegExp('Points earned\\s*' + earn2).test(r2) && new RegExp('Points now\\s*' + earn2 + '\\b').test(r2), `the receipt shows 40 points used, ${earn2} earned on the L$1,420 paid in money, ${earn2} now`);
  await phoneShot(G, 'nw-5-receipt-points');
  await G.click('#modal button:has-text("New sale")');
  await synced(G);
  const pm = await db(`select kind, points from points_moves where business_id = '${kulaId}' and not void order by created_at`);
  ok(pm.map(x => x.kind + Number(x.points)).join(',') === `earn40,use-40,earn${earn2}`, 'the database has one line per earn and use: ' + pm.map(x => x.kind + Number(x.points)).join(','));
  // void sale 2: the 40 points come back and the earned ones go
  const o2 = (await db(`select o.id from orders o join points_moves m on m.order_id = o.id where m.kind = 'use' and o.business_id = '${kulaId}'`))[0].id;
  await local(G, async id => (await import('/js/views/pay.js')).showReceipt(id), o2);
  await G.click('[data-act=rc_void]'); await G.fill('#ap-why', 'Wrong colour'); await G.click('[data-act=_apok]');
  await G.waitForFunction(() => !document.querySelector('#modal .ov'));
  ok(await local(G, async () => { const S = await import('/js/store.js'), M = await import('/js/model.js'); return M.pointsOf(S.all('customers', c => c.name === 'Musu Kollie')[0]); }) === 40, 'voiding the sale gives the 40 points back');
  // the customer page: points, worth, history, by hand with a reason
  await G.click('nav.nav a[data-v=customers]'); await G.click('button.li:has-text("Musu Kollie")'); await G.waitForSelector('[data-act=cu_ptfix]');
  ok((await G.textContent('#modal')).includes('40 points') && (await G.textContent('#modal')).includes('Earned'), 'the customer page shows 40 points, what they are worth and the history');
  await G.click('[data-act=cu_ptfix]'); await G.fill('#pf-n', '25'); await G.fill('#pf-why', 'Points from her old paper card'); await G.click('[data-act=cu_ptfixgo]');
  await G.waitForSelector('text=now has 65 points');
  ok(true, 'the owner adds 25 points by hand with a reason (65 now)');
  await G.click('button.li:has-text("Musu Kollie")'); await G.waitForSelector('[data-act=cu_ptsend]');
  await phoneShot(G, 'nw-6-customer-points');
  await G.evaluate(() => { window.open = u => { window.__wa = u; return null; }; });
  await G.click('[data-act=cu_ptsend]'); await G.click('[data-act=sd_wa]');
  const waP = decodeURIComponent(await G.evaluate(() => window.__wa));
  ok(waP.includes('231777555111') && waP.includes('65 points') && waP.includes('L$130'), 'the points message goes to Musu\'s WhatsApp: 65 points worth L$130');
  await G.click('#modal [data-act=mclose]').catch(() => {});
  await synced(G);

  // ---------- nightly summary for the owner ----------
  await G.click('nav.nav a[data-v=settings]'); await G.click('[data-act=st_tab][data-v=business]');
  await G.fill('#bs-owner_wa', '0886 222 333'); await G.fill('#bs-nightAt', '9 pm'); await G.click('[data-act=st_biz]'); await G.waitForSelector('text=Saved');
  ok(await local(G, async () => (await import('/js/model.js')).settings().nightAt) === '21:00', 'the owner sets the summary time: "9 pm" is saved as 21:00');
  const due = await local(G, async () => { const N = await import('/js/views/nightly.js'), M = await import('/js/model.js'); const d = new Date(); const at = t => { const x = new Date(d); x.setHours(...t); return x; };
    return { before: N.summaryDue(at([20, 59])), after: N.summaryDue(at([21, 1])), day: M.today(), cal: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10) }; });
  if (due.cal === due.day) ok(due.before === null && due.after === due.day, 'the reminder comes at 21:00, not before');
  else ok(due.after === due.day, 'after midnight the reminder is still about the same business day');
  await G.fill('#bs-nightAt', '00:00'); await G.click('[data-act=st_biz]'); await G.waitForSelector('text=Saved');
  ok(await G.locator('.nightbar').count() === 0, 'the summary reminder does not take space on other screens (Settings)');
  await G.click('nav.nav a[data-v=today]'); await G.waitForSelector('.nightbar');
  ok((await G.textContent('.nightbar')).includes("Send today's summary"), 'at summary time every till shows a reminder to send today\'s summary on Today');
  await phoneShot(G, 'nw-7-summary-reminder');
  await G.evaluate(() => { window.open = u => { window.__wa = u; return null; }; });
  await G.click('[data-act=nt_send]'); await G.waitForSelector('[data-act=sd_wa]');
  ok(await G.inputValue('#sd-ph') === '0886 222 333', 'the owner\'s WhatsApp number is filled in');
  await phoneShot(G, 'nw-8-summary-send');
  await G.click('[data-act=sd_wa]');
  const waS = decodeURIComponent(await G.evaluate(() => window.__wa));
  ok(waS.startsWith('https://wa.me/231886222333') && waS.includes('Kula Fashion') && waS.includes('Best sellers: Lappa skirt') && waS.includes('Paid with loyalty points') === false && waS.includes('Staff at work'), 'one tap opens WhatsApp to the owner with sales, best sellers and staff');
  await G.click('#modal [data-act=mclose]').catch(() => {});
  await G.waitForFunction(() => !document.querySelector('.nightbar'));
  ok(true, 'once sent, the reminder goes away');
  await synced(G);
  ok((await db(`select count(*)::int n from activity_log where business_id = '${kulaId}' and action = 'Sent the day''s summary to the owner'`))[0].n === 1, 'the send is recorded, so other tills stop reminding too');

  // ---------- gift card balance page ----------
  await G.click('nav.nav a[data-v=giftcards]'); await G.click('[data-act=gc_page]');
  const balUrl = await G.inputValue('#gc-url');
  ok(balUrl.endsWith('/balance.html?b=' + kulaId), 'Gift cards → Balance page gives the link and QR for the counter');
  await G.click('#modal [data-act=mclose]');
  const { page: BP } = await newPage('balance', { width: 390, height: 844 });
  await BP.goto(balUrl); await BP.waitForFunction(() => document.querySelector('#name').textContent === 'Kula Fashion');
  await BP.fill('#code', code2.toLowerCase()); await BP.click('#go'); await BP.waitForSelector('#res');
  ok((await BP.textContent('#left')).trim() === 'L$3,500' && (await BP.textContent('#res')).includes('of L$5,000') && (await BP.textContent('#state')).includes('Ready'), 'a customer types the code on the balance page and sees L$3,500 left of L$5,000');
  ok(!(await BP.textContent('body')).includes('Church choir') && await BP.inputValue('#code') === '', 'the page shows no names and clears the code from the screen');
  await shot(BP, 'nw-9-balance-page');
  await BP.fill('#code', 'ABCD-EFGH-JKLM'); await BP.click('#go'); await BP.waitForFunction(() => /No gift card/.test(document.querySelector('#err').textContent));
  ok(true, 'a wrong code gets "No gift card with this code"');

  {
  // ---------- mixed payments: US$ + L$, change in a mix, cash + Orange + MTN + gift card, change by mobile money ----------
  await G.click('nav.nav a[data-v=sell]');
  const R = await local(G, async () => (await import('/js/model.js')).rate());
  const payRows = async n => db(`select p.method, p.currency, p.amount::float a, p.rate::float r from payments p join orders o on o.id = p.order_id where o.number = '${n}' and not p.void order by p.received_at, p.amount desc`);
  const usdSum = L => L.reduce((a, p) => a + (p.currency === 'LRD' ? p.a / p.r : p.a), 0);
  const lastNo = async () => local(G, async () => { const S = await import('/js/store.js'); return S.all('orders', o => o.status === 'paid').sort((a, b) => b.closed_at.localeCompare(a.closed_at))[0].number; });
  // A. US$40 skirt: L$2,000 cash, then a US$50 note; change in US$ notes and the cents in L$
  await G.click('.it:has-text("Lappa skirt")'); await G.click('[data-act=od_pay]'); await G.waitForSelector('#py-amt');
  await G.click('[data-act=py_m][data-v=cash_lrd]'); await G.fill('#py-amt', '2000'); await G.click('[data-act=py_add]');
  await G.waitForSelector('#py-other');
  const remA = 40 - 2000 / R;
  ok(/or \$[0-9]/.test(await G.textContent('#py-other')), 'after L$2,000 the till shows what is still to pay in both US$ and L$: ' + (await G.textContent('#modal .due')));
  await G.click('[data-act=py_m][data-v=cash_usd]'); await G.fill('#py-amt', '50'); await G.click('[data-act=py_add]');
  await G.waitForSelector('#py-give');
  const chA = 50 - remA, wantA = Math.abs(chA - Math.round(chA)) < 0.005 ? '$' + chA.toFixed(2) : '$' + Math.floor(chA) + '.00 + L$' + Math.round((chA - Math.floor(chA)) * R).toLocaleString('en-US');
  ok((await G.textContent('#py-give')).replace(/US/g, '').replace(/\s/g, '') === wantA.replace(/\s/g, ''), 'change is given in US$ notes with the cents in L$ (no US$ coins): ' + (await G.textContent('#py-give')));
  await G.click('[data-act=py_chm][data-v=BOTH]'); await G.fill('#py-cu', '20');
  const lA = Math.round((chA - 20) * R);
  ok((await G.textContent('#py-give')).includes('L$' + lA.toLocaleString('en-US')), 'the cashier can choose US$20 and the rest in L$: L$' + lA);
  await phoneShot(G, 'mx-1-change-mix');
  await G.click('[data-act=py_chok]'); await G.waitForSelector('#modal .paid');
  ok((await G.textContent('#modal .due')).includes('L$' + lA.toLocaleString('en-US')), 'the paid screen tells the cashier the change to give in both monies');
  await phoneShot(G, 'mx-2-paid-change');
  const noA = await lastNo(); await G.click('#modal button:has-text("New sale")');
  await synced(G);
  const pA = await payRows(noA);
  ok(pA.length === 4 && Math.abs(usdSum(pA) - 40) < 0.01, `bill ${noA}: L$2,000 + US$50 − US$20 − L$${lA} change adds up to exactly US$40 online`);

  // B. skirt + head tie: gift card L$500 + Orange Money L$1,000 + MTN MoMo US$10 + cash for the rest
  await G.click('.it:has-text("Lappa skirt")'); await G.click('.it:has-text("Head tie")'); await G.click('[data-act=od_pay]'); await G.waitForSelector('#py-amt');
  await G.click('[data-act=py_m][data-v=gift]'); await G.fill('#py-gc', code2); await G.click('[data-act=py_gc]'); await G.waitForSelector('#py-gamt');
  await G.fill('#py-gamt', '500'); await G.click('[data-act=py_gcuse]'); await G.waitForSelector('#modal td:has-text("Gift card")');
  await G.click('[data-act=py_m][data-v=om]'); await G.click('[data-act=py_cur][data-v=LRD]'); await G.fill('#py-amt', '1000'); await G.fill('#py-ref', 'MP2612.0900.OM1'); await G.click('[data-act=py_add]');
  await G.click('[data-act=py_m][data-v=momo]'); await G.click('[data-act=py_cur][data-v=USD]'); await G.fill('#py-amt', '10'); await G.fill('#py-ref', '1234567890'); await G.click('[data-act=py_add]');
  await G.click('[data-act=py_m][data-v=cash_usd]'); await G.waitForSelector('#modal td:has-text("MTN MoMo")');
  await phoneShot(G, 'mx-3-split-four-ways');
  await G.click('.chip:has-text("Exact")'); await G.waitForSelector('#modal .paid');
  ok((await G.textContent('#modal .paid')).includes('Gift card') && (await G.textContent('#modal .paid')).includes('Orange Money') && (await G.textContent('#modal .paid')).includes('MTN MoMo') && (await G.textContent('#modal .paid')).includes('Cash'), 'one bill paid four ways: gift card, Orange Money, MTN MoMo and cash');
  const noB = await lastNo(); await G.click('#modal button:has-text("New sale")'); await synced(G);
  const pB = await payRows(noB), billB = 40 + 1500 / R;
  ok(pB.length === 4 && Math.abs(usdSum(pB) - billB) < 0.01, `bill ${noB}: the four parts add up to the bill (US$${billB.toFixed(2)})`);
  { const left = await local(G, async c => { const C = await import('/js/views/giftcards.js'), S = await import('/js/store.js'); return C.leftOn(S.all('gift_cards', g => g.code.replace(/-/g, '') === c.replace(/-/g, ''))[0]); }, code2);
    ok(left === 3000, 'the gift card went from L$3,500 to L$3,000 left (L$500 on this bill): ' + left); }

  // C. offline: L$1,500 head tie, the customer sends L$2,000 by MTN MoMo; L$500 change sent back by Orange Money
  await G.context().setOffline(true); await G.evaluate(() => window.dispatchEvent(new Event('offline')));
  await G.click('.it:has-text("Head tie")'); await G.click('[data-act=od_pay]'); await G.waitForSelector('#py-amt');
  await G.click('[data-act=py_m][data-v=momo]'); await G.click('[data-act=py_cur][data-v=LRD]'); await G.fill('#py-amt', '2000'); await G.fill('#py-ref', '9988776655'); await G.click('[data-act=py_add]');
  await G.waitForSelector('#py-give');
  ok((await G.textContent('#modal .info')).includes('sent by MTN MoMo'), 'a customer who sends too much by MoMo is not refused: the till offers change');
  await G.click('[data-act=py_chm][data-v=OM]'); await G.fill('#py-chref', 'CI2612.1.OM');
  ok((await G.textContent('#py-give')).includes('L$500') && (await G.locator('#modal .due').last().textContent()).includes('by Orange Money'), 'no small notes in the drawer: the L$500 change is sent by Orange Money');
  await phoneShot(G, 'mx-4-change-by-orange');
  await G.click('[data-act=py_chok]'); await G.waitForSelector('#modal .paid'); await G.click('#modal summary');
  ok(/Change by Orange Money\s*L\$500/.test(await G.textContent('#modal .rp')), 'the receipt says "Change by Orange Money L$500"');
  const noC = await lastNo(); await G.click('#modal button:has-text("New sale")');
  await G.context().setOffline(false); await G.evaluate(() => window.dispatchEvent(new Event('online'))); await synced(G);
  const pC = await payRows(noC);
  ok(pC.length === 2 && pC.some(p => p.method === 'MTN MoMo' && p.a === 2000) && pC.some(p => p.method === 'Orange Money' && p.a === -500) && Math.abs(usdSum(pC) - 1500 / R) < 0.01, `made offline, uploaded later: MTN MoMo +L$2,000 and Orange Money −L$500 = the L$1,500 bill`);

  // D. change under US$1 is all in L$
  await G.click('.it:has-text("Head tie")'); await G.click('[data-act=od_pay]'); await G.waitForSelector('#py-amt');
  await G.click('[data-act=py_m][data-v=cash_usd]'); const nD = Math.ceil(1500 / R); await G.fill('#py-amt', String(nD)); await G.click('[data-act=py_add]');
  await G.waitForSelector('#py-give');
  const chD = nD - 1500 / R;
  if (chD < 1) ok(await G.locator('[data-act=py_chm][data-v=USD]').count() === 0 && (await G.textContent('#py-give')).trim() === 'L$' + Math.round(chD * R).toLocaleString('en-US'), `change of ${chD.toFixed(2)} US$ is given as L$${Math.round(chD * R)} (no US$ coins)`);
  await G.click('[data-act=py_chok]'); await G.waitForSelector('#modal .paid'); await G.click('#modal button:has-text("New sale")'); await synced(G);

  // the books: sales, money by method and the cash book all agree
  const bk = await local(G, async () => { const B = await import('/js/views/books.js'), M = await import('/js/model.js'), Mo = await import('/js/views/money.js'), S = await import('/js/store.js');
    const d = M.today(), pl = B.profitLoss([d]), dm = Mo.dayMoney(d), ids = new Set(pl.paid.map(o => o.id));
    const by = {}; for (const p of S.all('payments', p => !p.void && ids.has(p.order_id))) by[p.method] = (by[p.method] || 0) + M.payUsd(p);
    return { sales: pl.sales, by, cb: B.cashBook(d.slice(0, 7)).rows.map(r => r.what).join('|'), om: dm.by['Orange Money'] }; });
  const taken = Object.values(bk.by).reduce((a, v) => a + v, 0);
  ok(Math.abs(bk.sales - taken) < 0.05, `Books: sales today US$${bk.sales.toFixed(2)} = everything taken on those bills US$${taken.toFixed(2)} (${Object.entries(bk.by).map(([k, v]) => k + ' ' + v.toFixed(2)).join(', ')})`);
  ok(bk.cb.includes('Change · sale ' + noC) && bk.om.LRD === 500, 'the cash book shows the change sent, and Orange Money today is L$1,000 in − L$500 change = L$500');

  // ---------- happy moments: best day, milestones, tell a friend, help on WhatsApp ----------
  await local(G, async () => { const S = await import('/js/store.js'); const d0 = new Date();
    for (let i = 1; i <= 8; i++) { const d = new Date(d0); d.setDate(d.getDate() - i); d.setHours(12, 0, 0, 0);
      S.save('orders', { number: 'PAST-' + i, place: 'Counter', status: 'paid', opened_at: d.toISOString(), closed_at: d.toISOString(), total_usd: 5 + i, total_lrd: 0, rate: 160 }); } });
  await synced(G);
  ok(await local(G, async () => !!(await import('/js/views/delight.js')).refCode()), 'the business has its referral code on the device (works offline)');
  await G.click('nav.nav a[data-v=today]'); await G.waitForSelector('#cheer');
  ok((await G.textContent('#cheer')).includes('Best day in 30 days'), 'Today cheers the owner on the best day in 30 days');
  ok((await G.textContent('#cheer')).includes(await local(G, async () => (await import('/js/views/delight.js')).refCode())), 'the cheer offers the referral code for a free month');
  await phoneShot(G, 'mx-5-best-day');
  await G.evaluate(() => { window.open = u => { window.__wa = u; return null; }; });
  await G.click('[data-act=dl_share]');
  const waR = decodeURIComponent(await G.evaluate(() => window.__wa));
  ok(waR.startsWith('https://wa.me/?text=') && waR.includes('internet is off') && waR.includes(await local(G, async () => (await import('/js/views/delight.js')).refCode())), 'Tell a friend opens WhatsApp with a short message and the code');
  await G.click('[data-act=dl_ok]');
  const next = await G.locator('#cheer').count() ? await G.textContent('#cheer') : '';
  ok(!next.includes('Best day'), 'Thanks hides the cheer' + (next ? ' (next: ' + next.trim().split('\n')[0] + ')' : ''));
  if (next.includes('sale with')) { await phoneShot(G, 'mx-6-milestone'); await G.click('[data-act=dl_ok]'); }
  ok(await local(G, async () => { const D = await import('/js/views/delight.js'); return D.cheers().filter(c => c.happy).length; }) === 0, 'each cheer shows once');
  // help on WhatsApp (when the support number is set in config.js)
  ok(await G.locator('[data-act=dl_help]').count() === 0, 'no Help button until the support number is set');
  await local(G, async () => { (await import('/js/config.js')).APP.support = '0770 123 456'; (await import('/js/ui.js')).render(); });
  await G.click('[data-act=dl_help]');
  const waH = decodeURIComponent(await G.evaluate(() => window.__wa));
  ok(waH.startsWith('https://wa.me/231770123456') && waH.includes('Kula Fashion') && waH.includes('waiting to upload'), 'Help on WhatsApp writes to support with the business name and the sync state');
  await G.click('nav.nav a[data-v=licence]'); await G.waitForSelector('#lc-ref');
  ok(await G.locator('#main [data-act=dl_share], .main [data-act=dl_share], [data-act=dl_share]').count() >= 1, 'the Licence page has "Send my code on WhatsApp"');
  await local(G, async () => { (await import('/js/config.js')).APP.support = ''; });

  }

  // ---------- owner tools: Owner watch, receipt photos, reminders for who owes, order what is running low ----------
  {
  const today = await local(G, async () => (await import('/js/model.js')).today());
  // a receipt photo for money out of the drawer
  await G.click('nav.nav a[data-v=money]'); await G.click('[data-act=mo_tab][data-v=day]');
  await G.click('[data-act=ex_new]'); await G.fill('#ex-d', 'Transport for new stock'); await G.fill('#ex-a', '1500'); await G.selectOption('#ex-c', 'LRD'); await G.fill('#ex-t', 'Hawa Kamara');
  await G.setInputFiles('input[data-in=ex_photo]', path.join(ROOT, 'tests/ui/fixtures/receipt.jpg'));
  await G.waitForFunction(() => /data:image\/jpeg/.test(document.querySelector('#ex-ph').style.backgroundImage));
  await phoneShot(G, 'ot-3-expense-photo');
  await G.click('[data-act=ex_save]'); await G.waitForSelector('[data-act=ex_view]');
  await G.click('[data-act=ex_view]'); await G.waitForSelector('#modal img[alt=Receipt]');
  await phoneShot(G, 'ot-3b-receipt-view');
  ok(true, 'money out of the drawer can carry a photo of the receipt, and anyone can open it');
  await G.click('#modal [data-act=mclose]');
  // a big one with no photo
  await G.click('[data-act=ex_new]'); await G.fill('#ex-d', 'Generator repair'); await G.fill('#ex-a', '35'); await G.selectOption('#ex-c', 'USD'); await G.fill('#ex-t', 'Hawa Kamara'); await G.click('[data-act=ex_save]');
  await synced(G);
  const exDb = await db(`select description, photo from expenses where business_id = '${kulaId}' and description in ('Transport for new stock', 'Generator repair') order by description`);
  ok(exDb.length === 2 && exDb[0].photo === null && /^data:image\/jpeg;base64,/.test(exDb[1].photo) && exDb[1].photo.length < 200000, 'the receipt photo is saved small (JPEG) with the expense in the database');

  // Owner watch: risky things by staff
  await local(G, async () => { const S = await import('/js/store.js'), now = new Date().toISOString();
    const L = (action, detail) => S.save('activity_log', { at: now, staff_name: 'Hawa Kamara', action, detail });
    L('Voided a sale', 'K-901 · $25.00 · customer changed mind · approved by Kula');
    for (const n of ['Lappa skirt', 'Head tie', 'Lappa skirt']) L('Voided an item', n + ' on K-902 · wrong item · approved by Kula');
    L('Gave money back', 'K-880 · $10.00 · dress too small · approved by Kula');
    S.save('shifts', { staff_name: 'Hawa Kamara', opened_at: now, closed_at: now, float_usd: 0, float_lrd: 0, counted_usd: 40, expected_usd: 52, counted_lrd: 0, expected_lrd: 0 }); });
  await G.click('nav.nav a[data-v=watch]'); await G.waitForSelector('#wt-flags');
  const fl = await G.textContent('#wt-flags'), tl = await G.textContent('#wt-tiles');
  ok(fl.includes('Hawa Kamara: cancelled a paid sale $25.00') && fl.includes('Hawa Kamara: gave money back $10.00') && fl.includes('till short at the end of the shift $12.00'), 'Owner watch lists each cancelled paid sale, money given back and a short till, with the name and the money');
  ok(fl.includes('took 3 items off bills in one day') && fl.includes('big expense with no receipt photo $35.00'), 'it also flags 3+ items taken off bills in one day, and a big expense with no receipt photo' + (fl.includes('no receipt photo') ? '' : ': ' + fl));
  ok(!fl.includes('Transport for new stock'), 'an expense with a receipt photo is not flagged');
  ok(/Paid sales cancelled\s*3\s*\$74\.38/.test(tl) && /Items taken off bills\s*3/.test(tl), 'the tiles count cancelled sales and items taken off bills');
  ok((await G.textContent('#wt-staff')).includes('Hawa Kamara'), 'By staff shows who did what');
  await shot(G, 'ot-1-owner-watch'); await phoneShot(G, 'ot-2-owner-watch-phone');
  await G.evaluate(() => { window.open = u => { window.__wa = u; return null; }; });
  await G.click('[data-act=wt_send]'); await G.click('[data-act=sd_wa]');
  const waW = decodeURIComponent(await G.evaluate(() => window.__wa));
  ok(waW.startsWith('https://wa.me/231886222333') && waW.includes('Look at these') && waW.includes('cancelled a paid sale'), 'Send to my WhatsApp writes the watch summary to the owner');
  await G.click('#modal [data-act=mclose]').catch(() => {});
  await G.click('nav.nav a[data-v=today]'); await G.waitForSelector('text=Owner watch:');
  ok((await G.textContent('.list')).includes('things to check today'), 'Today tells the owner how many things to check in Owner watch');
  const night = await local(G, async () => { const D = await import('/js/views/dash.js'); let msg = ''; const s = await import('/js/send.js'); D.sendReport([(await import('/js/model.js')).today()]); msg = document.querySelector('#modal').textContent; window.__wa = ''; (await import('/js/ui.js')).acts.sd_wa(); return window.__wa; });
  ok(decodeURIComponent(night).includes('To check (Owner watch)'), "the day summary to the owner's WhatsApp also says what to check");
  await G.click('#modal [data-act=mclose]').catch(() => {});
  // only the owner sees it; it is in Business and Pro, and an add-on for Starter
  const seen = await local(G, async () => { const U = await import('/js/ui.js'), me = U.A.user; U.A.user = { ...me, role: 'manager' }; U.render(); const n = document.querySelectorAll('nav.nav a[data-v=watch]').length; U.A.user = me; U.render(); return [n, document.querySelectorAll('nav.nav a[data-v=watch]').length]; });
  ok(seen[0] === 0 && seen[1] === 1, 'a manager does not see Owner watch; the owner does');
  const pl = await local(G, async () => { const MOD = await import('/js/modules.js'); return [MOD.planAllows('watch', { plan: 'Starter' }), MOD.planAllows('watch', { plan: 'Starter', addons: { watch: 1 } }), MOD.planAllows('watch', { plan: 'Business' }), MOD.planAllows('watch', { plan: 'Trial' })]; });
  ok(pl.join() === 'false,true,true,true', 'Owner watch: not in Starter, yes with the add-on, in Business, and in the free trial');
  const ps = (await db(`select plans, addons from platform_settings where id = 1`))[0];
  ok(ps.plans.Business.features.includes('watch') && ps.plans.Pro.features.includes('watch') && !ps.plans.Starter.features.includes('watch') && ps.addons.some(a => a.key === 'watch' && a.price === 3), 'the database has Owner watch in Business and Pro and a US$3 add-on');

  // customers who owe: how long, a reminder on WhatsApp, remind them all
  await local(G, async () => { const S = await import('/js/store.js'), d = new Date(Date.now() - 40 * 86400000).toISOString();
    const c1 = S.save('customers', { name: 'Comfort Doe', phone: '0886 444 555', credit_limit: 100, points: 0 }), c2 = S.save('customers', { name: 'Peter Toe', phone: '0777 888 999', credit_limit: 50, points: 0 });
    S.save('payments', { order_id: null, customer_id: c1.id, method: 'Account', currency: 'USD', amount: 45, rate: 160, received_by: 'Kula', received_at: d, receipt_no: 'OLD-1' });
    S.save('payments', { order_id: null, customer_id: c2.id, method: 'Account', currency: 'USD', amount: 12, rate: 160, received_by: 'Kula', received_at: new Date().toISOString(), receipt_no: 'OLD-2' }); });
  await G.click('nav.nav a[data-v=today]'); await G.waitForSelector('text=owed you for more than 30 days');
  await G.evaluate(() => document.querySelector('.alert.bad, .alert.warn')?.closest('.list')?.scrollIntoView()); await shot(G, 'ot-0-today-alerts');
  await G.click('text=owed you for more than 30 days'); await G.waitForSelector('[data-act=ac_remindall]');
  ok((await G.textContent('#app')).includes('owes for 40 days'), 'the alert opens Customer accounts, which shows how long each customer has owed');
  await shot(G, 'ot-4-who-owes');
  await G.click('[data-act=ac_remindall]'); await G.waitForSelector('#rm-list');
  ok((await G.locator('#rm-list .li').count()) === 2 && (await G.textContent('#rm-list .li >> nth=0')).includes('Comfort Doe'), 'Remind them all lists everyone who owes, longest first');
  await phoneShot(G, 'ot-5-remind-all');
  await G.click('#rm-list [data-act=ac_remindone] >> nth=0');
  const waO = decodeURIComponent(await G.evaluate(() => window.__wa));
  ok(waO.startsWith('https://wa.me/231886444555') && waO.includes('Hello Comfort') && waO.includes('$45.00') && waO.includes('L$7,200') && waO.includes('transaction ID'), 'one tap opens WhatsApp to the customer with a polite reminder in US$ and L$');
  ok((await G.textContent('#rm-list .li >> nth=0')).includes('✓ Sent'), 'the button shows it was sent');
  await G.click('#modal [data-act=mclose]');
  await synced(G);
  ok((await db(`select reminded_at from customers where business_id = '${kulaId}' and name = 'Comfort Doe'`))[0].reminded_at !== null, 'the reminder is recorded, so she is not reminded again for 7 days');
  ok(await local(G, async () => (await import('/js/views/shifts.js')).toRemind().map(x => x.c.name).join()) === 'Peter Toe', 'only Peter is still to remind');

  // order what is running low, one order per supplier, sent on WhatsApp
  await local(G, async () => { const S = await import('/js/store.js'); S.save('suppliers', { name: 'Waterside Textiles', phone: '0777 555 111' });
    S.save('stock_items', { name: 'Lappa cloth (6 yards)', unit: 'piece', reorder_level: 10, cost: 5, cost_currency: 'USD', active: true }); });
  await G.click('nav.nav a[data-v=stock]'); await G.click('[data-act=lo_open]'); await G.waitForSelector('#ro-t');
  ok((await G.textContent('#ro-t')).includes('Lappa cloth'), 'Stock → "Order what is running low" lists the items at their warning level');
  await G.selectOption('#ro-t .ro:has-text("Lappa cloth") .ro-s', { label: 'Waterside Textiles' });
  await G.fill('#ro-t .ro:has-text("Lappa cloth") .ro-c', '6');
  await phoneShot(G, 'ot-6-order-low');
  await G.click('[data-act=lo_make]'); await G.waitForSelector('#ro-made');
  await phoneShot(G, 'ot-7-orders-made');
  await G.click('#ro-made [data-act=lo_wa]');
  const waP = decodeURIComponent(await G.evaluate(() => window.__wa));
  ok(waP.startsWith('https://wa.me/231777555111') && waP.includes('20 piece Lappa cloth') && waP.includes('Kula Fashion'), 'one tap sends the order to the supplier on WhatsApp');
  await G.click('#modal [data-act=mclose]');
  await synced(G);
  const po = await db(`select p.status, p.supplier_name, p.lines, s.supplier_id is not null as kept from purchases p join stock_items s on s.business_id = p.business_id and s.name = 'Lappa cloth (6 yards)' where p.business_id = '${kulaId}' and p.notes = 'Made from the running-low list'`);
  ok(po.length >= 1 && po[0].status === 'ordered' && po[0].supplier_name === 'Waterside Textiles' && po[0].lines[0].cost === 6 && po[0].kept, 'the purchase order is saved, waiting for delivery, and the supplier is remembered for next time');
  await local(G, async () => { const S = await import('/js/store.js'); const s = S.all('stock_items', x => x.name === 'Lappa cloth (6 yards)')[0]; s.active = false; S.save('stock_items', s); });
  await synced(G);
  }

  // ---------- all my businesses: one owner, two businesses ----------
  {
  await addClient('Kula Kids', 'boutique', 'owner9@gift.test', {});
  ok(!(await adm.textContent('tr:has-text("Kula Kids")')).includes('Not signed up yet'), 'Abel adds a second business for Kula with the same email: she is in at once (no new login)');
  const kidsId = (await db(`select id from businesses where name = 'Kula Kids'`))[0].id;
  await db(`insert into orders (id, business_id, number, status, rate, total_usd, opened_at, closed_at) values
    (gen_random_uuid(), '${kidsId}', 'B-1', 'paid', 160, 18.5, now(), now()), (gen_random_uuid(), '${kidsId}', 'B-2', 'paid', 160, 6, now() - interval '1 day', now() - interval '1 day')`);
  await db(`insert into payments (id, business_id, method, currency, amount, rate, received_at) values (gen_random_uuid(), '${kidsId}', 'Orange Money', 'LRD', 2960, 160, now())`);
  await G.click('nav.nav a[data-v=today]');
  await local(G, async () => { await (await import('/js/views/mine.js')).refreshMine(true); });
  await G.waitForSelector('#mine-card');
  const card = await G.textContent('#mine-card');
  ok(card.includes('All my businesses · 2') && card.includes('Kula Kids $18.50'), 'Today shows a card with all her businesses together and each one\'s sales');
  await shot(G, 'mb-1-today-card');
  ok((await navOf(G)).includes('All my businesses'), 'the menu gets "All my businesses" once she has two');
  await G.click('nav.nav a[data-v=mine]'); await G.waitForSelector('#mn-list');
  ok((await G.locator('#mn-list .mn-biz').count()) === 2 && (await G.textContent('#mn-list .mn-biz >> nth=0')).includes('this device'), 'the page shows both businesses, this device\'s one first');
  const kids = await G.textContent('#mn-list .mn-biz:has-text("Kula Kids")');
  ok(kids.includes('$18.50') && kids.includes('L$2,960') && kids.includes('▲'), 'each business shows sales today, money in by method (Orange L$2,960) and the change since yesterday');
  const tot = await local(G, async () => (await import('/js/views/mine.js')).totals());
  const own = await local(G, async () => (await import('/js/views/dash.js')).summary([(await import('/js/model.js')).today()]).sales);
  ok(Math.abs(tot.sales - (own + 18.5)) < 0.01, `the total adds both businesses (${tot.sales.toFixed(2)} = ${own.toFixed(2)} + 18.50)`);
  await shot(G, 'mb-2-all-my-businesses'); await phoneShot(G, 'mb-3-all-my-businesses-phone');
  await G.evaluate(() => document.querySelector('#mn-list').scrollIntoView()); await G.waitForTimeout(300); await shot(G, 'mb-4-each-business');
  await G.evaluate(() => { window.open = u => { window.__wa = u; return null; }; });
  await G.click('[data-act=mn_send]'); await G.click('[data-act=sd_wa]');
  const waM = decodeURIComponent(await G.evaluate(() => window.__wa));
  ok(waM.includes('All my businesses') && waM.includes('Kula Kids: $18.50') && waM.includes('Kula Fashion'), 'Send to my WhatsApp gives the owner all businesses in one message');
  await G.click('#modal [data-act=mclose]').catch(() => {});
  ok(await local(G, async () => (await import('/js/store.js')).all('orders', o => o.number === 'B-1').length) === 0, 'this device still holds only Kula Fashion\'s records');
  const seen2 = await local(G, async () => { const U = await import('/js/ui.js'), me = U.A.user; U.A.user = { ...me, role: 'manager' }; U.render(); const k = document.querySelectorAll('nav.nav a[data-v=mine]').length + document.querySelectorAll('#mine-card').length; U.A.user = me; U.render(); return k; });
  ok(seen2 === 0, 'a manager on the same device sees neither the card nor the page');
  await G.click('nav.nav a[data-v=today]');
  }

  // ---------- plans and add-ons ----------
  await adm.click('[data-act=reload]'); await adm.click('.side [data-act=go][data-v=plans]');
  ok(await adm.inputValue('[data-pdev=Starter]') === '1' && await adm.inputValue('[data-pdev=Business]') === '3' && await adm.isChecked('[data-pf=Business][data-f=giftcards]') && !(await adm.isChecked('[data-pf=Starter][data-f=giftcards]')),
    'the console shows what each plan includes: Starter 1 device without gift cards, Business 3 devices with them');
  ok((await adm.locator('[data-ak]').count()) >= 10 && (await adm.inputValue('[data-ak=device] [data-ap]')) === '3', 'the console lists the add-ons with their prices (extra till $3)');
  await adm.waitForTimeout(600); await adm.locator('#r-plans').scrollIntoViewIfNeeded(); await adm.waitForTimeout(300); await shot(adm, 'pl-1-console-plans');
  await adm.click('.side [data-act=go][data-v=clients]');
  await G.click('nav.nav a[data-v=licence]'); await G.waitForSelector('#lc-mine');
  ok((await G.textContent('#lc-mine')).includes('Free trial: everything in Pro') && (await G.textContent('.plan[data-plan=Business]')).includes('Gift cards'), 'on the free trial the owner has everything, and each plan lists what it includes');
  ok((await G.textContent('.plan[data-plan=Starter]')).includes('Sizes and colours') && !(await G.textContent('.plan[data-plan=Starter]')).includes('Gift cards'), 'Starter includes the boutique\'s sizes and colours, not gift cards');
  await shot(G, 'pl-2-plans');
  // the boutique pays for Starter: parts not in Starter get a lock
  await db(`update businesses set plan = 'Starter', billing = 'monthly', licence_until = current_date + 30 where name = 'Kula Fashion'`);
  await local(G, async () => { const Y = await import('/js/sync.js'); await Y.run(); });
  await G.click('nav.nav a[data-v=today]'); await G.waitForSelector('nav.nav a.locked[data-v=giftcards]');
  ok(await G.locator('nav.nav a[data-v=books].locked, nav.nav a.locked[data-v=books]').count() >= 1 && await G.locator('nav.nav a.locked[data-v=layaway]').count() === 1, 'on Starter, Gift cards, Books and Keep-it-for-me show with a lock');
  ok(await local(G, async () => { const M = await import('/js/modules.js'); return !M.has('giftcards') && M.has('variants'); }), 'gift cards are off on Starter; sizes and colours stay on');
  await G.waitForTimeout(300); await shot(G, 'pl-3-locked-nav');
  // customers keep what they hold: the gift card already sold can still be spent
  await G.click('nav.nav a[data-v=sell]'); await G.click('.it:has-text("Lappa skirt")'); await G.click('[data-act=od_pay]');
  if (await G.locator('#sh-fu').count()) { await G.fill('#sh-fu', '0'); await G.fill('#sh-fl', '0'); await G.click('[data-act=sh_opengo]'); }
  await G.waitForSelector('#py-amt');
  ok(await G.locator('[data-act=py_m][data-v=gift]').count() === 1, 'a gift card a customer already holds can still pay on Starter');
  await G.click('#modal [data-act=mclose]');
  // tap the locked part: the Licence page offers the add-on
  await G.click('nav.nav a.locked[data-v=giftcards]'); await G.waitForSelector('.addon.want[data-addon=giftpoints]');
  ok(true, 'tapping a locked part opens Licence with its add-on picked out');
  await G.waitForTimeout(600); await shot(G, 'pl-4-addon-offer');
  await G.click('[data-act=lc_addon][data-v=giftpoints]');
  const addAmt = Number((await G.textContent('#lc-amt')).replace(/[^0-9.]/g, ''));
  ok(addAmt > 0 && addAmt <= 5 && (await G.textContent('#modal')).includes('days left'), 'the add-on costs only the days left on the licence: $' + addAmt);
  await G.fill('#lc-ref-in', 'MP2612.0901.ADD1'); await G.fill('#lc-phone', '0777 333 222');
  await G.waitForTimeout(500); await shot(G, 'pl-5-addon-pay');
  await G.click('[data-act=lc_send]'); await G.waitForSelector('text=Payment waiting to be confirmed');
  const addRow = await db(`select amount_usd::float a, kind from licence_payments where ref = 'MP2612.0901.ADD1'`);
  ok(addRow[0].kind === 'addon' && Math.abs(addRow[0].a - addAmt) < 0.011, 'the database charges the same amount the owner saw');
  await adm.click('[data-act=reload]'); await adm.click('.side [data-act=go][data-v=payments]'); await adm.waitForSelector('text=Add-on: Gift cards and loyalty points');
  adm.once('dialog', d => d.accept());
  await adm.click('.side [data-act=go][data-v=payments]'); await adm.click('[data-act=confirm]'); await adm.waitForSelector('text=is paid until');
  await local(G, async () => { const Y = await import('/js/sync.js'); await Y.run(); });
  await G.click('nav.nav a[data-v=today]'); await G.waitForSelector('nav.nav a[data-v=giftcards]:not(.locked)');
  ok(await G.locator('nav.nav a.locked[data-v=books]').count() >= 1, 'after Abel confirms, Gift cards opens again; Books is still locked');
  // a second phone: Starter allows 1 device
  const { page: G2 } = await newPage('kula-2');
  await G2.goto(BASE + '/'); await G2.fill('#su-email', 'owner9@gift.test'); await G2.fill('#su-pw', 'owner-pass-1'); await G2.click('[data-act=su_signin]');
  await G2.waitForSelector('#su-dev', { timeout: 20000 }); await G2.fill('#su-dev', 'Back phone'); await G2.click('[data-act=su_device]');
  await G2.waitForSelector('#su-full');
  ok((await G2.textContent('#su-full')).includes('allows 1 till') && await G2.locator('[data-act=su_replace]').count() === 1, 'a second phone on Starter is told the plan allows 1 till, and may replace the old one');
  await shot(G2, 'pl-6-device-full');
  // renew on Business with one extra device
  await G.click('nav.nav a[data-v=licence]'); await G.click('[data-act=lc_pay][data-v=Business]');
  ok(await G.locator('#lc-ads [data-q=device]').count() === 1, 'renewing shows the add-ons that are not in Business (gift cards are in it already)');
  await G.click('[data-act=lc_q][data-v=device][data-d="1"]');
  const pct = Number((await db(`select case when founding then 30 else 0 end p from businesses where name = 'Kula Fashion'`))[0].p);
  const want = Math.round((25 + 3) * (100 - pct)) / 100;
  ok(Number((await G.textContent('#lc-amt')).replace(/[^0-9.]/g, '')) === want, `Business + 1 extra device = $${want.toFixed(2)} a month`);
  await G.fill('#lc-ref-in', 'MP2612.0902.BIZ1');
  await G.waitForTimeout(500); await G.evaluate(() => document.getElementById('toast')?.classList.remove('show')); await shot(G, 'pl-7-renew-addons');
  await G.click('[data-act=lc_send]'); await G.waitForSelector('text=Payment waiting to be confirmed');
  await adm.click('[data-act=reload]'); adm.once('dialog', d => d.accept());
  await adm.click('.side [data-act=go][data-v=payments]'); await adm.click('[data-act=confirm]'); await adm.waitForSelector('text=is paid until');
  const kb = (await db(`select plan, addons from businesses where name = 'Kula Fashion'`))[0];
  ok(kb.plan === 'Business' && kb.addons.device === 1 && !kb.addons.giftpoints, 'confirmed: Business with 1 extra device (the gift card add-on is now part of the plan)');
  await G2.click('[data-act=su_device]'); await G2.waitForSelector('#su-full', { state: 'detached' }).catch(() => {});
  await G2.waitForFunction(() => !document.querySelector('#su-full') && !document.querySelector('#su-dev'), null, { timeout: 15000 });
  await local(G2, async () => { const Y = await import('/js/sync.js'); await Y.run(); });
  ok((await db(`select count(*)::int n from devices d join businesses b on b.id = d.business_id where b.name = 'Kula Fashion' and not d.deleted`))[0].n === 2, 'now the second phone is set up');
  // back on Starter with no extra device: the newest phone is extra and cannot sell; the first one still can
  await db(`update businesses set plan = 'Starter', addons = '{}' where name = 'Kula Fashion'`);
  for (const pg of [G, G2]) await local(pg, async () => { const Y = await import('/js/sync.js'); await Y.run(); });
  ok(await local(G, async () => !(await import('/js/modules.js')).deviceOver()) && await local(G2, async () => (await import('/js/modules.js')).deviceOver()),
    'if the plan allows fewer devices than are set up, only the newest is stopped (the first till keeps selling)');
  ok(await local(G2, async () => { const L = await import('/js/views/licence.js'), U = await import('/js/ui.js'); U.A.user = { name: 'Kula', role: 'owner' }; const r = [L.allowTap('od_pay'), L.allowTap('dv_remove'), L.allowTap('sh_nav')]; U.A.user = null; return r.join(); }) === 'false,true,true',
    'on the extra device, selling is refused but removing an old device and moving around still work');
  await db(`update businesses set plan = 'Business', addons = '{"device":1}' where name = 'Kula Fashion'`);
  for (const pg of [G, G2]) await local(pg, async () => { const Y = await import('/js/sync.js'); await Y.run(); });
  // the console shows the plan, add-ons and devices; Abel can give an add-on by hand
  await adm.click('[data-act=reload]'); await adm.waitForTimeout(500);
  await adm.click(".side [data-act=go][data-v=clients]"); await adm.click(`tr:has-text("Kula Fashion")`); await adm.click('[data-act=edit]'); await adm.waitForSelector('#c-adds');
  ok((await adm.textContent('#c-adds')).includes('Extra till') && (await adm.textContent('.box')).includes('2</b> in use of <b>4'.replace(/<\/?b>/g, '')) , 'the console shows Kula uses 2 of 4 devices');
  const priceBefore = (await db(`select licence_quote(id, plan, 'monthly', addons)::float p from businesses where name = 'Kula Fashion'`))[0].p;
  await adm.check('[data-gift=online]'); await adm.click('[data-act=save]'); await adm.waitForSelector('text=Saved');
  const kg = (await db(`select addons, gift_addons, licence_quote(id, plan, 'monthly', addons)::float p from businesses where name = 'Kula Fashion'`))[0];
  ok(kg.addons.online === 1 && kg.gift_addons.online === 1 && kg.p === priceBefore, 'Abel gives Kula online orders free, as a gift: it is on and the monthly price does not change ($' + kg.p + ')');
  await local(G, async () => { const Y = await import('/js/sync.js'); await Y.run(); });
  await G.click('nav.nav a[data-v=today]'); await G.click('nav.nav a[data-v=licence]'); await G.waitForSelector('#lc-mine');
  ok((await G.textContent('.addon[data-addon=online]')).includes('Free gift') && await G.locator('nav.nav a[data-v=online]:not(.locked)').count() === 1, 'the owner sees Online orders as a free gift, and it opens');
  await shot(adm, 'pl-8-console-client');

  // ---------- languages, countries, voice search and tiny data mode ----------
  {
    // pure checks: voice matching, phone numbers
    const { page: U } = await newPage('voice-unit');
    await U.goto(BASE + '/');
    const vm = await U.evaluate(async () => {
      const V = await import('/js/voice.js');
      const items = [{ id: 1, name: 'Club beer' }, { id: 2, name: 'Club Shandy' }, { id: 3, name: 'Rice 25kg bag' }, { id: 4, name: 'Bar soap' }, { id: 5, name: 'Fanta orange' }];
      const r = g => { const x = V.match(g, items); return [x.sure ? x.best[0].item.id : 0, x.qty, x.best.map(b => b.item.id).join('')]; };
      return { two: r(['two club beer', 'to club beer']), club: r(['club']), rice: r(['rice']), soap: r(['3 bar soap']), slip: r(['fanta orang']), fr: r(['deux riz', 'deux rice']), none: r(['motorbike']) };
    });
    ok(vm.two[0] === 1 && vm.two[1] === 2, 'voice: "two club beer" adds 2 Club beer');
    ok(vm.club[0] === 0 && vm.club[2].includes('1') && vm.club[2].includes('2'), 'voice: just "club" fits two items, so it shows both to tap instead of guessing');
    ok(vm.rice[0] === 3 && vm.soap[0] === 4 && vm.soap[1] === 3, 'voice: "rice" finds the rice bag, "3 bar soap" adds 3 soap');
    ok(vm.slip[0] === 5, 'voice: a small hearing slip ("fanta orang") still finds Fanta orange');
    ok(vm.fr[1] === 2 && vm.fr[0] === 3, 'voice: French numbers work ("deux rice" → 2 rice)');
    ok(vm.none[0] === 0 && vm.none[2] === '', 'voice: a word that fits nothing adds nothing');
  }
  {
    // a new client in Côte d'Ivoire who reads French
    await adm.click('.side [data-act=go][data-v=clients]'); await adm.click('[data-act=new]');
    await adm.fill('#c-name', 'Boutique Awa'); await adm.selectOption('#c-type', 'shop'); await adm.fill('#c-email', 'awa@abidjan.test');
    await adm.click('[data-act=save]'); await adm.waitForSelector('td:has-text("Boutique Awa")');
    const { ctx: actx, page: W } = await newPage('awa', { width: 390, height: 844 });
    await W.goto(BASE + '/');
    await W.click('text=Create your login');
    await W.fill('#su-email', 'awa@abidjan.test'); await W.fill('#su-pw', 'owner-pass-1'); await W.fill('#su-pw2', 'owner-pass-1');
    await W.check('#su-terms'); await W.click('[data-act=su_signup]');
    await W.waitForSelector('#su-dev', { timeout: 20000 });
    await W.fill('#su-dev', 'Caisse'); await W.click('[data-act=su_device]');
    await W.waitForSelector('#su-country');
    ok(await W.locator('#su-country option').count() >= 10, 'setup asks for the country (' + await W.locator('#su-country option').count() + ' countries)');
    await W.selectOption('#su-country', 'CI');
    await W.waitForFunction(() => document.documentElement.lang === 'fr');
    ok((await W.textContent('.su-card')).includes('Votre PIN de patron') && await W.inputValue('#su-lang') === 'fr', 'choosing Côte d\'Ivoire switches the setup to French at once');
    await shot(W, 'lc-1-setup-country');
    await W.fill('#su-name', 'Awa'); await W.fill('#su-pin', '2468'); await W.fill('#su-pin2', '2468');
    await W.click('[data-act=su_owner]');
    await W.waitForSelector('nav.tabs');
    await synced(W);
    await W.waitForTimeout(800);
    const bz = (await db(`select settings from businesses where name = 'Boutique Awa'`))[0].settings;
    ok(bz.country === 'CI' && bz.lang === 'fr' && bz.rate === 600 && bz.wallets[1] === 'Wave', 'the business is saved as Côte d\'Ivoire, French, with a starting rate and Orange Money + Wave');
    ok((await db(`select lang from staff s join businesses b on b.id = s.business_id where b.name = 'Boutique Awa'`))[0].lang === 'fr', 'Awa\'s own language (French) is saved with her staff record');
    const tabs = await W.locator('nav.tabs button span').allTextContents();
    ok(tabs.includes('Aujourd’hui') && tabs.includes('Vendre') && tabs.includes('Argent'), 'the tabs are in French: ' + tabs.join(', '));
    ok((await W.textContent('.seg.cur')).includes('F CFA') && await W.locator('.seg.cur button.on').textContent() !== 'US$', 'the money switch shows F CFA, and local money is chosen first');
    await local(W, async () => { const S = await import('/js/store.js'); const c = S.all('categories')[0].id;
      S.save('menu_items', { name: 'Attiéké poisson', category_id: c, area: 'Products', station: 'none', price: 1500, currency: 'LRD', active: true, options: [], sort: 0 });
      S.save('menu_items', { name: 'Sac de riz 25kg', category_id: c, area: 'Products', station: 'none', price: 18000, currency: 'LRD', active: true, options: [], sort: 1 }); });
    await W.click('nav.tabs button[data-v=sell]');
    await W.waitForSelector('.it');
    ok((await W.textContent('.it:has-text("Attiéké")')).includes('F CFA 1,500'), 'prices show in F CFA');
    ok(await W.getAttribute('input.search', 'placeholder') === 'Scannez un code-barres ou cherchez', 'the search box is in French too');
    // voice search: what the phone heard goes into the bill
    const vr = await local(W, async () => { const O = await import('/js/views/order.js'); const r = O.heardSaid(['deux sac de riz']); return { sure: r.sure, qty: r.qty }; });
    await W.waitForTimeout(300);
    ok(vr.sure && vr.qty === 2, 'voice: "deux sac de riz" is clear');
    const lines = await local(W, async () => (await import('/js/store.js')).all('order_items').map(l => l.name + ' x' + l.qty));
    ok(lines.includes('Sac de riz 25kg x2'), 'voice: the bill gets 2 bags of rice: ' + lines.join(', '));
    await local(W, async () => { const O = await import('/js/views/order.js'); O.heardSaid(['ati']); });
    await W.waitForSelector('#od-voice .voice-hint');
    ok((await W.textContent('#od-voice')).includes('Entendu'), 'voice: when it is not sure, it says what it heard (in French) and shows the closest items');
    await W.waitForTimeout(2800); await shot(W, 'lc-2-sell-french-voice');
    await W.click('[data-act=od_voice_clear]');
    await W.click('.mbar'); await W.click('[data-act=od_pay]');
    if (await W.locator('[data-act=sh_skip]').count()) await W.click('[data-act=sh_skip]');
    await W.waitForSelector('.methods');
    const meth = await W.locator('.methods button').allTextContents();
    ok(meth.includes('Espèces F CFA') && meth.includes('Wave') && !meth.includes('MTN MoMo'), 'payment buttons in French with Wave instead of MTN MoMo: ' + meth.join(', '));
    ok((await W.textContent('.methods button.on')).includes('F CFA'), 'cash in F CFA is chosen first');
    ok((await W.textContent('.due strong')).includes('F CFA 36,000'), 'amount due: F CFA 36,000');
    await W.waitForTimeout(500); await shot(W, 'lc-3-pay-french');
    await W.click('[data-act=mclose]');
    // a choice list keeps the English value behind the French words (so records stay the same)
    const opt = await local(W, async () => { const d = document.createElement('div'); d.innerHTML = '<select id="t-sel"><option>MTN MoMo</option><option>Cash</option></select>'; document.querySelector('#app').appendChild(d); await new Promise(r => setTimeout(r, 50)); const s = document.querySelector('#t-sel'); const r = [s.options[0].text, s.options[0].value]; d.remove(); return r; });
    ok(opt[0] === 'Wave' && opt[1] === 'MTN MoMo', 'a list shows "Wave" but still saves the same payment kind as before');
    ok(await local(W, async () => (await import('/js/send.js')).waNumber('07 07 12 34 56')) === '2250707123456', 'WhatsApp numbers get the Côte d\'Ivoire code (and keep the 0)');
    // each person has their own language: Awa switches to English
    await W.click('nav.tabs button[data-v=more]');
    await W.click('[data-act=lg_lang]'); await W.click('[data-act=lg_lang_set][data-v=en]');
    await W.waitForFunction(() => document.documentElement.lang === 'en');
    ok((await W.locator('nav.tabs button span').allTextContents()).includes('Sell'), 'Awa switches herself to English: the tabs say Sell');
    await synced(W);
    ok((await db(`select lang from staff s join businesses b on b.id = s.business_id where b.name = 'Boutique Awa'`))[0].lang === 'en', 'her choice is saved for every device');
    ok((await W.textContent('.seg.cur')).includes('F CFA'), 'in English the money is still F CFA (it follows the country, not the language)');
    await W.click('[data-act=lg_lang]'); await W.click('[data-act=lg_lang_set][data-v=fr]');
    await W.waitForFunction(() => document.documentElement.lang === 'fr');
    // Settings: country card (owner)
    await W.click('nav.tabs button[data-v=more]'); await W.click('.mtile[data-v=settings]');
    await W.click('.sg-row[data-to=cn-card]'); await W.waitForSelector('#cn-card');
    ok(await W.inputValue('#cn-country') === 'CI' && (await W.textContent('#cn-card')).includes('Pays et langue'), 'Settings shows the country card in French');
    await W.waitForTimeout(2800); await shot(W, 'lc-4-settings-country');
    // tiny data mode
    await W.click('[data-act=st_tab][data-v=device]'); await W.waitForSelector('#lt-card');
    await W.click('[data-act=lt_set][data-v="1"]');
    ok(await W.evaluate(() => document.documentElement.classList.contains('lite')), 'tiny data mode switches on (lighter screens)');
    ok((await W.textContent('#lt-card')).includes('Données utilisées'), 'it shows how much data this device used for syncing this month');
    await shot(W, 'lc-5-tiny-data');
    await W.click('nav.tabs button[data-v=sell]'); await W.waitForSelector('.it');
    await local(W, async () => { const S = await import('/js/store.js'); const m = S.all('menu_items')[0]; m.image = 'data:image/gif;base64,R0lGODlhAQABAAAAACw='; S.save('menu_items', m); });
    await W.waitForTimeout(500);
    ok(await W.locator('.it .ph').count() === 0, 'in tiny data mode the till shows no product photos');
    const ch = await local(W, async () => { const Y = await import('/js/sync.js'); return (await Y.client().rpc('sync_changes', { p_tables: ['menu_items', 'orders', 'not_a_table'] })).data; });
    ok(ch && ch.menu_items && !('not_a_table' in ch), 'one small sync question tells which tables changed (and ignores names that are not tables)');
    await local(W, async () => (await import('/js/lite.js')).set(null));
    await actx.close();
  }
  {
    // the Liberian shop is unchanged: English, L$, Orange Money and MTN MoMo, no word swapping at all
    await shop.page.click('nav.nav a[data-v=sell]');
    await shop.page.waitForSelector('.it');
    ok(await shop.page.evaluate(() => document.documentElement.lang) === 'en' && (await shop.page.textContent('.seg.cur')).includes('L$'), 'a Liberian business stays in English with US$ and L$');
    ok(await local(shop.page, async () => (await import('/js/send.js')).waNumber('0777 123 456')) === '231777123456', 'Liberian WhatsApp numbers still get 231');
  }

  // ---------- 5. a stranger ----------
  const { page: st } = await newPage('stranger');
  await st.goto(BASE + '/');
  await st.click('text=Create your login');
  await st.fill('#su-email', 'someone@random.test'); await st.fill('#su-pw', 'random-pass-1'); await st.fill('#su-pw2', 'random-pass-1');
  await st.check('#su-terms'); await st.click('[data-act=su_signup]');
  await st.waitForSelector('#su-bname');
  ok((await st.textContent('.su-card')).includes('free trial'), 'a new person who signs up is asked to start their own business on the free trial');
  await st.click('[data-act=su_newbiz]'); await st.waitForSelector('.warnbox');
  ok((await st.textContent('.warnbox')).includes('business name'), 'the business name is needed');
  await st.fill('#su-bname', 'Stranger Shop'); await st.selectOption('#su-btype', 'pharmacy'); await st.fill('#su-bphone', '0777 555 123'); await st.click('[data-act=su_newbiz]');
  await st.waitForSelector('#su-dev, #su-terms', { timeout: 20000 });
  const sb = await db(`select plan, type, source, status, licence_until - current_date as days, (select count(*)::int from members m where m.business_id = b.id and m.role = 'owner') as owners from businesses b where name = 'Stranger Shop'`);
  ok(sb.length === 1 && sb[0].plan === 'Trial' && sb[0].type === 'pharmacy' && sb[0].source === 'self' && sb[0].status === 'active' && sb[0].days > 0 && sb[0].owners === 1, `self sign-up makes a pharmacy on the free trial (${sb[0] && sb[0].days} days), with them as owner`);

  // a stranger cannot open the console
  const { page: st2 } = await newPage('stranger-console');
  await st2.goto(BASE + '/admin.html');
  await st2.fill('#a-email', 'someone@random.test'); await st2.fill('#a-pw', 'random-pass-1'); await st2.click('[data-act=signin]');
  await st2.waitForSelector('text=Not allowed');
  ok(true, 'a stranger cannot open the product owner console');

  // the console now shows the owners have joined
  await adm.click('[data-act=reload]'); await adm.waitForTimeout(500);
  ok((await adm.locator('text=Not signed up yet').count()) === 0, 'console shows every owner has signed up');

  const real = errors.filter(e => !/Failed to fetch|ERR_INTERNET_DISCONNECTED/.test(e));
  ok(real.length === 0, 'no errors in the browser' + (real.length ? ': ' + real.join(' | ') : ''));
  console.log(`\nALL ${passed} BROWSER TESTS PASSED`);
} catch (e) {
  console.error(e.message || e);
  if (errors.length) console.error('Browser errors:\n' + errors.join('\n'));
  for (const [n, p] of pages) await p.screenshot({ path: path.join(SHOTS, 'fail-' + n + '.png') }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close(); await srv.close();
}
