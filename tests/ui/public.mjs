// Browser tests for the customer pages a business shares (order, book a table, rooms, rewards club,
// feedback): each must show only the business's own name, logo and colour, never another brand,
// and still work. Same set-up as run.mjs (real PostgreSQL, real rules).
// Usage: PGHOST=/tmp/pg PGPORT=5433 node tests/ui/public.mjs
import { execSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { startServer } from './server.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const DB = 'laala_public_test', PORT = 8097, BASE = `http://localhost:${PORT}`;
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
const db = async (sql, args) => (await srv.pool.query(sql, args)).rows;
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];
async function phone(name) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(MOCK);
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(name + ': ' + (e.stack || e.message)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(name + ': ' + m.text()); });
  return page;
}
// words from the restaurant this product grew out of, which must never show to anyone's customers
const OLD = /capital\s*grill|bailey|ria highway|appetizer|great food/i;
const pageText = p => p.evaluate(() => document.title + ' ' + document.documentElement.outerHTML);
const cssVar = (p, n) => p.evaluate(n => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), n);
const shot = (p, n) => p.screenshot({ path: path.join(SHOTS, n + '.png'), fullPage: false });

// a tiny real PNG logo (2 × 1 px), as the app stores it
const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR42mNk+M9QzwAEjDAGACCDAv8cI7IoAAAAAElFTkSuQmCC';

try {
  const [kitchen] = await db(`insert into businesses (name, type, settings) values ('Mama Musu Kitchen', 'restaurant', $1) returning id`, [JSON.stringify({
    color: '#7a1f5c', address: 'Broad Street', phone: '0777 000 111',
    online: { enabled: true, bookings: true, rooms: true, delivery: true }, club: { enabled: true, welcome_title: 'Free juice' } })]);
  const [lodge] = await db(`insert into businesses (name, type, settings) values ('Palm Grove Lodge', 'lodge', $1) returning id`, [JSON.stringify({
    color: '#f4d35e', logo: LOGO, online: { rooms: true, bookings: true } })]);
  const K = kitchen.id, Lg = lodge.id;
  const [cat] = await db(`insert into categories (business_id, name, area) values ($1, 'Plates', 'Food') returning id`, [K]);
  await db(`insert into menu_items (business_id, name, category_id, area, price) values ($1, 'Jollof rice', $2, 'Food', 5)`, [K, cat.id]);
  await db(`insert into rooms (id, business_id, name, type, description) values (gen_random_uuid(), $1, '101', 'Standard room', 'Fan, own bathroom')`, [Lg]);

  // ---------- the files themselves ----------
  for (const f of ['order.html', 'book.html', 'rooms.html', 'join.html', 'feedback.html', 'balance.html']) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    ok(!OLD.test(s) && !/img\/logo-hd/.test(s) && !/Playfair|Manrope/.test(s), f + ' has no other brand\'s name, picture or fonts in it, even before it loads');
  }

  // ---------- order page ----------
  let p = await phone('order');
  await p.goto(`${BASE}/order.html?b=${K}`);
  await p.waitForFunction(() => document.querySelector('#bn').textContent === 'Mama Musu Kitchen');
  await p.waitForSelector('text=Jollof rice');
  ok(await cssVar(p, '--c') === '#7a1f5c', 'order page: the business colour is used');
  ok(await p.textContent('#blogo') === 'MM' && await p.isVisible('#blogo'), 'order page: no logo saved, so the business initials show');
  ok(!OLD.test(await pageText(p)) && (await p.title()) === 'Order · Mama Musu Kitchen', 'order page: only the business name, never another brand');
  ok(await p.evaluate(() => document.querySelector('meta[name="theme-color"]').content) === '#7a1f5c', 'order page: the phone top bar takes the business colour');
  await shot(p, 'public-1-order');

  // ---------- book a table ----------
  p = await phone('book');
  await p.goto(`${BASE}/book.html?b=${K}`);
  await p.waitForSelector('#b-name');
  ok(!OLD.test(await pageText(p)) && (await p.title()) === 'Book a table · Mama Musu Kitchen', 'booking page: the business name in the title');
  await shot(p, 'public-2-book');
  await p.fill('#b-name', 'Comfort Doe'); await p.fill('#b-phone', '0777 123 456');
  const tm = new Date(Date.now() + 86400000), pad = n => String(n).padStart(2, '0');
  await p.fill('#b-date', `${tm.getFullYear()}-${pad(tm.getMonth() + 1)}-${pad(tm.getDate())}`); await p.fill('#b-time', '19:30');
  await p.click('#b-go'); await p.waitForSelector('text=Request sent!');
  ok((await db(`select count(*)::int n from reservations where business_id = $1`, [K]))[0].n === 1, 'booking page: the table request reaches the business');
  const bad = await phone('book-bad');
  await bad.goto(`${BASE}/book.html?b=00000000-0000-0000-0000-000000000000`);
  await bad.waitForSelector('text=This link is not working');
  ok(!OLD.test(await pageText(bad)), 'booking page: a wrong link says so and shows no other business name');

  // ---------- rewards club ----------
  p = await phone('join');
  await p.goto(`${BASE}/join.html?b=${K}`);
  await p.waitForSelector('#f-name');
  ok(await p.textContent('#h1') === 'Join the Mama Musu Kitchen Rewards Club' && /Free juice/.test(await p.textContent('#giftline')), 'club page: the business name and its own welcome gift');
  ok(!OLD.test(await pageText(p)), 'club page: no other brand');
  await shot(p, 'public-3-join');
  await p.fill('#f-name', 'Comfort Doe'); await p.fill('#f-phone', '777123456');
  if (await p.$('#f-ok')) await p.check('#f-ok');
  await p.click('#go'); await p.waitForSelector('text=Welcome, Comfort');
  ok((await db(`select count(*)::int n from customers where business_id = $1`, [K]))[0].n === 1, 'club page: joining works');
  await shot(p, 'public-4-joined');

  // ---------- feedback ----------
  p = await phone('feedback');
  await p.goto(`${BASE}/feedback.html?b=${K}`);
  await p.waitForFunction(() => /Mama Musu Kitchen/.test(document.querySelector('#sub').textContent));
  ok(await cssVar(p, '--c') === '#7a1f5c' && !OLD.test(await pageText(p)), 'feedback page: business name and colour, no other brand');
  await shot(p, 'public-5-feedback');

  // ---------- rooms, a business with its own logo and a light colour ----------
  p = await phone('rooms');
  await p.goto(`${BASE}/rooms.html?b=${Lg}`);
  await p.waitForSelector('text=Standard room');
  ok(await p.$eval('#blogo img', i => i.src.startsWith('data:image/png')), 'rooms page: the business\'s own logo shows');
  ok(await cssVar(p, '--on') === '#14201B', 'rooms page: on a light business colour the words turn dark so they can be read');
  ok(!OLD.test(await pageText(p)) && (await p.title()) === 'Our rooms · Palm Grove Lodge', 'rooms page: no other brand');
  await shot(p, 'public-6-rooms');

  ok(errors.length === 0, 'no errors in the browser' + (errors.length ? ': ' + errors.join(' | ') : ''));
  console.log(`\nALL ${passed} CUSTOMER PAGE TESTS PASSED`);
} catch (e) {
  console.error(e.message); if (errors.length) console.error('Browser errors:\n' + errors.join('\n'));
  process.exitCode = 1;
} finally { await browser.close(); await srv.close?.(); process.exit(process.exitCode || 0); }
