// Browser tests for the LaaLa Console (December 2026): the new pages, the team and its roles,
// and who did what. Same set-up as run.mjs (real PostgreSQL, real rules, real Chrome).
// Usage: PGHOST=/tmp/pg PGPORT=5433 node tests/ui/console.mjs
import { execSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { startServer } from './server.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const DB = 'laala_console_test', PORT = 8097, BASE = `http://localhost:${PORT}`;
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
async function newPage(name, viewport = { width: 1366, height: 900 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2 });
  await ctx.addInitScript(MOCK);
  const page = await ctx.newPage(); pages.push([name, page]);
  page.on('pageerror', e => errors.push(name + ': ' + (e.stack || e.message)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|fonts\.g/.test(m.text())) errors.push(name + ': ' + m.text()); });
  return { ctx, page };
}
const quietToast = page => page.evaluate(() => document.getElementById('toast')?.classList.remove('show'));
const shot = async (page, n, full = false) => { await quietToast(page); await page.waitForTimeout(250); await page.screenshot({ path: path.join(SHOTS, n + '.png'), fullPage: full }); };
const db = async sql => (await srv.pool.query(sql)).rows;
const nav = page => page.locator('.side nav a').allTextContents().then(L => L.map(t => t.replace(/\d+$/, '').trim()));
const go = (page, p) => page.click(`.side [data-act=go][data-v=${p}]`);
async function consoleLogin(name, email, viewport) {
  const { page } = await newPage(name, viewport);
  await page.goto(BASE + '/admin.html');
  await page.click('text=First time? Create your login');
  await page.fill('#a-email', email); await page.fill('#a-pw', 'secret-pass-1'); await page.click('[data-act=signup]');
  return page;
}

try {
  // ---------- the owner ----------
  const adm = await consoleLogin('abel', 'abel@product.test');
  await adm.waitForSelector('text=No clients yet');
  ok((await adm.textContent('h1')).startsWith('Good'), 'the console opens on Home with a greeting');
  ok((await nav(adm)).join(',') === 'Home,Clients,Payments,Renewals,Resellers,Plans and prices,Support,Team,Who did what,Settings', 'the owner sees every page: ' + (await nav(adm)).join(', '));
  ok((await adm.textContent('.todo, .done')).includes('All done'), 'with nothing waiting, Home says all done');
  async function addClient(name, type, email, phone) {
    await adm.click('[data-act=new]'); await adm.fill('#c-name', name); await adm.selectOption('#c-type', type); await adm.fill('#c-email', email);
    if (phone) await adm.fill('#c-phone', phone);
    await adm.click('[data-act=save]'); await adm.waitForSelector(`td:has-text("${name}")`);
  }
  await addClient('Mama Kiadii Pharmacy', 'pharmacy', 'kiadii@pharm.test', '0777123456');
  await addClient('Sinkor Corner Bar', 'bar', 'sinkor@bar.test', '0886555444');
  await addClient('Gbarnga Lodge', 'lodge', 'gbarnga@lodge.test', '0770999888');
  // tapping Add three times quickly makes only one client
  await adm.click('[data-act=new]'); await adm.fill('#c-name', 'Tap Tap Shop'); await adm.selectOption('#c-type', 'shop'); await adm.fill('#c-email', 'taptap@shop.test');
  await adm.evaluate(() => { const b = document.querySelector('[data-act=save]'); b.click(); b.click(); b.click(); });
  await adm.waitForSelector('td:has-text("Tap Tap Shop")'); await adm.waitForTimeout(800);
  ok((await db(`select count(*)::int n from businesses where name = 'Tap Tap Shop'`))[0].n === 1, 'tapping "Add client" three times quickly adds the client only once');
  await adm.click('[data-act=new]'); await adm.fill('#c-name', 'Tap Tap Shop'); await adm.selectOption('#c-type', 'shop'); await adm.fill('#c-email', 'TapTap@shop.test');
  await adm.click('[data-act=save]'); await adm.waitForSelector('#toast:has-text("already in your list")');
  ok((await db(`select count(*)::int n from businesses where name = 'Tap Tap Shop'`))[0].n === 1, 'the same client cannot be added a second time');
  await adm.click('[data-act=close]').catch(() => {});
  await adm.click('tr.click:has-text("Tap Tap Shop")'); await adm.waitForSelector('#c-del');
  adm.once('dialog', d => d.accept('Tap Tap Shop')); await adm.click('#c-del [data-act=delbiz]');
  await adm.waitForSelector('#a-q'); await adm.waitForTimeout(500);
  ok((await db(`select count(*)::int n from businesses where name = 'Tap Tap Shop'`))[0].n === 0 && !(await adm.textContent('#main')).includes('Tap Tap Shop'), 'the owner deletes a client from its own page, and is back on the client list');
  await adm.click('.side [data-act=go][data-v=home]'); await adm.waitForSelector('h1:has-text("Good")');
  // make the numbers on Home real: one paid client, one ending soon, one pending payment, money collected
  await db(`update businesses set plan = 'Business', billing = 'monthly', licence_until = current_date + 4 where name = 'Mama Kiadii Pharmacy'`);
  await db(`update businesses set plan = 'Pro', billing = 'annual', licence_until = current_date + 200 where name = 'Gbarnga Lodge'`);
  await db(`insert into licence_payments (business_id, plan, billing, months, amount_usd, method, ref, payer_phone, status, decided_at)
    select id, 'Pro', 'annual', 12, 315, 'Orange Money', 'PP-OLD-001', '0770999888', 'confirmed', now() - interval '35 days' from businesses where name = 'Gbarnga Lodge'`);
  await db(`insert into licence_payments (business_id, plan, billing, months, amount_usd, method, ref, payer_phone, status, decided_at)
    select id, 'Business', 'monthly', 1, 17.5, 'MTN MoMo', 'MP-OLD-002', '0777123456', 'confirmed', now() from businesses where name = 'Mama Kiadii Pharmacy'`);
  await db(`insert into licence_payments (business_id, plan, billing, months, amount_usd, method, ref, payer_phone)
    select id, 'Business', 'monthly', 1, 17.5, 'Orange Money', 'PP-NEW-003', '0777123456' from businesses where name = 'Mama Kiadii Pharmacy'`);
  await adm.click('[data-act=reload]'); await adm.waitForSelector('.card.warm [data-act=confirm]');
  ok((await adm.textContent('#a-wait')).trim() === '1', 'the side menu shows 1 payment to check');
  ok((await adm.textContent('.kpis')).includes('US$ 18'), 'Home shows money collected this month');
  ok((await adm.textContent('.todo')).includes('Licences end soon'), 'Home lists the licence that ends soon');
  ok(await adm.locator('.chart .b').count() === 6, 'Home shows a 6-month chart of money collected');
  await shot(adm, 'console-1-home', true);

  // ---------- one client ----------
  await adm.click('tr.click:has-text("Mama Kiadii Pharmacy")');
  await adm.waitForSelector('h1:has-text("Mama Kiadii Pharmacy")');
  await adm.waitForSelector('text=PP-NEW-003');
  ok((await adm.textContent('#main')).includes('Send a renewal reminder'), 'the client page offers a WhatsApp renewal reminder');
  ok(/^LL-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test((await adm.textContent('#c-code')).trim()), 'the client page shows the licence code');
  { const [dl] = await Promise.all([adm.waitForEvent('download'), adm.click('[data-act=cert]')]); const f = dl.suggestedFilename(); ok(f.startsWith('Licence Mama Kiadii Pharmacy LL-') && f.endsWith('.pdf'), 'the console makes the licence certificate PDF: ' + f);
    await dl.saveAs('/tmp/cert.pdf'); }
  await adm.fill('#n-body', 'Wants training for 2 new staff in January'); await adm.click('[data-act=addnote]');
  await adm.waitForSelector('.note:has-text("Wants training")');
  ok((await adm.textContent('.note:has-text("Wants training")')).includes('abel'), 'a note shows who wrote it');
  await shot(adm, 'console-2-client', true);

  // ---------- clients list, renewals, payments ----------
  await go(adm, 'clients'); await adm.waitForSelector('[data-act=filt][data-v=soon]');
  ok((await adm.textContent('[data-act=filt][data-v=soon]')).includes('(1)'), 'the Clients page filters licences ending soon');
  await adm.fill('#a-q', 'lodge'); ok(await adm.locator('tbody tr').count() === 1, 'search finds the lodge by its type');
  await adm.fill('#a-q', '');
  await shot(adm, 'console-3-clients');
  await go(adm, 'renewals'); await adm.waitForSelector('h2:has-text("Ending soon")');
  ok(await adm.locator('[data-act=sent]').count() >= 1, 'Renewals has a Remind button for the client ending soon');
  await go(adm, 'payments'); await adm.waitForSelector('[data-act=pf][data-v=confirmed]');
  ok((await adm.textContent('[data-act=pf][data-v=confirmed]')).includes('(2)'), 'Payments lists the 2 confirmed payments');
  await shot(adm, 'console-4-payments', true);

  // ---------- the team ----------
  await go(adm, 'team'); await adm.waitForSelector('table.roles');
  async function invite(name, email, role) {
    await adm.click('[data-act=tnew]'); await adm.fill('#t-name', name); await adm.fill('#t-email', email); await adm.selectOption('#t-role', role);
    await adm.click('[data-act=tsave]'); await adm.waitForSelector(`td:has-text("${email}")`);
  }
  await invite('Mary Doe', 'mary@team.test', 'payments');
  await invite('James Kollie', 'james@team.test', 'support');
  ok(await adm.locator('.tag:has-text("Invited")').count() === 2, 'the team page shows 2 invites waiting');
  await shot(adm, 'console-5-team', true);

  // James (support) joins
  const jm = await consoleLogin('james', 'james@team.test');
  await jm.waitForSelector('.side nav');
  ok(!(await nav(jm)).includes('Payments') && !(await nav(jm)).includes('Team') && !(await nav(jm)).includes('Resellers'), 'support does not see Payments, Resellers or Team: ' + (await nav(jm)).join(', '));
  ok(!(await jm.textContent('.kpis')).includes('Money each month'), 'support does not see money on Home');
  await jm.click('[data-act=new]');
  ok(await jm.locator('#c-plan').count() === 0 && await jm.locator('#c-mods').count() === 0, 'support adds clients without plan, parts or paid-until fields');
  await jm.fill('#c-name', 'Red Light Supermarket'); await jm.selectOption('#c-type', 'supermarket'); await jm.fill('#c-email', 'red@light.test');
  await jm.click('[data-act=save]'); await jm.waitForSelector('td:has-text("Red Light Supermarket")');
  ok((await db(`select plan from businesses where name = 'Red Light Supermarket'`))[0].plan === 'Trial', 'the client support added is on the free trial');
  await go(jm, 'plans'); await jm.waitForSelector('#r-pStarter');
  ok(await jm.isDisabled('#r-pStarter') && await jm.locator('[data-act=rsave]').count() === 0, 'support can read the prices but not change them');

  // Mary (payments) joins and confirms
  const my = await consoleLogin('mary', 'mary@team.test');
  await my.waitForSelector('.side nav');
  ok((await nav(my)).includes('Payments') && !(await nav(my)).includes('Team'), 'payments sees Payments but not Team');
  await my.waitForSelector('.card.warm [data-act=confirm]');
  my.once('dialog', d => d.accept()); await my.click('.card.warm [data-act=confirm]'); await my.waitForSelector('text=is paid until');
  ok((await db(`select status from licence_payments where ref = 'PP-NEW-003'`))[0].status === 'confirmed', 'Mary confirms the payment');

  // Abel sees who did what
  await go(adm, 'log'); await adm.waitForSelector('.feed:has-text("PP-NEW-003")');
  const lg = await adm.textContent('.feed');
  ok(lg.includes('Mary Doe') && lg.includes('confirmed a payment') && lg.includes('PP-NEW-003'), 'Who did what shows Mary confirmed the payment');
  ok(lg.includes('James Kollie') && lg.includes('added a client: Red Light Supermarket'), 'Who did what shows James added a client');
  await shot(adm, 'console-6-log');

  // Abel changes James to a viewer with one extra box, then removes Mary
  await go(adm, 'team'); await adm.waitForSelector('tr:has-text("james@team.test") [data-act=tedit]');
  await adm.click('tr:has-text("james@team.test") [data-act=tedit]'); await adm.selectOption('#t-role', 'viewer');
  await adm.click('summary'); await adm.check('[data-perm=clients]'); await adm.click('[data-act=tsave]'); await adm.waitForSelector('text=Saved');
  const jp = (await db(`select role, perms from platform_admins where email = 'james@team.test'`))[0];
  ok(jp.role === 'viewer' && jp.perms.clients === true, 'Abel makes James a viewer who can still add clients');
  await adm.click('tr:has-text("mary@team.test") [data-act=tedit]');
  adm.once('dialog', d => d.accept()); await adm.click('[data-act=tremove]'); await adm.waitForSelector('text=Removed');
  await my.click('[data-act=reload]'); await my.waitForSelector('text=Not allowed');
  ok(true, 'once removed, Mary is shut out of the console at once');

  // ---------- a stranger ----------
  const st = await consoleLogin('stranger', 'nobody@random.test');
  await st.waitForSelector('text=Not allowed');
  ok(true, 'a login that is not on the team is not allowed in');

  // ---------- phone ----------
  const { page: ph } = await newPage('phone', { width: 390, height: 844 });
  await ph.goto(BASE + '/admin.html'); await ph.fill('#a-email', 'abel@product.test'); await ph.fill('#a-pw', 'secret-pass-1'); await ph.click('[data-act=signin]');
  await ph.waitForSelector('nav.bottom');
  ok(await ph.isVisible('nav.bottom') && !(await ph.isVisible('.side')), 'on a phone the menu moves to the bottom');
  await shot(ph, 'console-7-phone');
  await ph.click('nav.bottom [data-act=more]'); await ph.waitForSelector('.sheet.open');
  ok(await ph.locator('.sheet.open nav a').count() >= 8, 'More opens every other page');
  await ph.click('.sheet.open [data-v=team]'); await ph.waitForSelector('table.roles');
  await shot(ph, 'console-8-phone-team');
  const { page: sg } = await newPage('signin');
  await sg.goto(BASE + '/admin.html'); await sg.waitForSelector('#a-email'); await shot(sg, 'console-0-sign-in');

  const real = errors.filter(e => !/Failed to fetch|ERR_INTERNET_DISCONNECTED/.test(e));
  ok(real.length === 0, 'no errors in the browser' + (real.length ? ': ' + real.join(' | ') : ''));
  console.log(`\nALL ${passed} CONSOLE TESTS PASSED`);
} catch (e) {
  console.error(e.message || e);
  if (errors.length) console.error('Browser errors:\n' + errors.join('\n'));
  for (const [n, p] of pages) await p.screenshot({ path: path.join(SHOTS, 'fail-' + n + '.png') }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close(); await srv.close();
}
