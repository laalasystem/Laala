// Keeps this device and the online database in step.
// Upload: local changes waiting in the outbox. Download: anything changed since the last check.
// Live: other devices' changes arrive within seconds while online.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

// False until the database address is filled in js/config.js.
export const configured = () => !!(window.__MOCK_SB__ || (SUPABASE_URL && SUPABASE_KEY));
import * as S from './store.js';
import * as MOD from './modules.js';
import { debounce } from './util.js';
import * as Lite from './lite.js';

export const TABLES = ['staff', 'devices', 'customers', 'suppliers', 'categories', 'menu_items', 'floor_tables',
  'orders', 'order_items', 'payments', 'kitchen_tickets', 'reservations', 'rooms', 'stays', 'documents',
  'expenses', 'cash_counts', 'rates', 'stock_items', 'stock_moves', 'attendance', 'activity_log', 'events', 'rewards', 'club_messages', 'feedback', 'promos',
  'shifts', 'purchases', 'payroll', 'staff_money', 'rota', 'tailoring_jobs', 'claims', 'empties', 'night_counts', 'appointments', 'serials', 'repairs', 'momo_tx', 'deliveries', 'production_runs', 'rental_items', 'rentals', 'church_members', 'pledges', 'services', 'expense_requests', 'bills', 'tax_payments', 'gift_cards', 'gift_card_uses', 'points_moves', 'momo_checks', 'stock_checks'];

export const status = { syncing: false, last: 0, error: '', online: navigator.onLine };
// Demo mode (sample data): nothing goes online.
const demo = () => { try { return !!localStorage.getItem('bd-demo'); } catch (e) { return false; } };
const DEMO_ERR = { message: 'Not in the demo' };
const demoQuery = () => { const q = new Proxy(function () {}, { get: (o, k) => k === 'then' ? (ok => ok({ data: null, error: DEMO_ERR })) : () => q, apply: () => q }); return q; };
const DEMO_SB = { rpc: async () => ({ data: null, error: DEMO_ERR }), from: () => demoQuery(), auth: { getSession: async () => ({ data: { session: null } }), signOut: async () => ({}), signInWithPassword: async () => ({ error: DEMO_ERR }), signUp: async () => ({ error: DEMO_ERR }) } };
let sb = null, live = null, timer = null;

export function client() {
  if (demo()) return DEMO_SB;
  if (window.__MOCK_SB__) return window.__MOCK_SB__;            // used by automated tests only
  if (!sb && window.supabase) sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: 'bd-auth' },
  });
  return sb;
}

// First time: make a login with the email the business was registered with.
export async function signUp(email, password) {
  const { data, error } = await client().auth.signUp({ email, password });
  if (error) throw new Error(/registered/i.test(error.message) ? 'This email already has a login. Sign in instead.' : error.message);
  return { needsConfirm: !data.session };
}
export async function signIn(email, password) {
  const { data, error } = await client().auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Wrong email or password' : /confirm/i.test(error.message) ? 'Open the email we sent you and confirm your address first.' : error.message);
  return data;
}
// Check the owner's email and password without changing who this device is signed in as.
// Used to reset a forgotten PIN. Needs internet.
export async function verifyOwner(email, password) {
  if (window.__MOCK_SB__) { const m = window.__MOCK_SB__; const r = await m.auth.signInWithPassword({ email, password }); if (r.error) throw new Error('Wrong email or password'); return 'owner'; }
  if (!window.supabase) throw new Error('Not ready. Check the internet and try again.');
  const tmp = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'bd-verify' } });
  const { error } = await tmp.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Wrong email or password' : error.message);
  const { data: role } = await tmp.rpc('my_role');
  try { await tmp.auth.signOut({ scope: 'local' }); } catch (e) {}
  if (role !== 'owner') throw new Error('That is not the owner login.');
  return role;
}
export async function signOut() { try { await client().auth.signOut(); } catch (e) { /* offline */ } }
export async function rpc(fn, args) {
  const { data, error } = await client().rpc(fn, args || {});
  if (error) throw new Error(error.message);
  return data;
}
async function hasSession() {
  try { const { data } = await client().auth.getSession(); return !!data.session; } catch (e) { return false; }
}

const SCHEMA = /could not find the .*(column|table)|does not exist|schema cache|violates check constraint/i;
let keepErr = '';
// Asks the database whether this business may add records now (licence and suspension), once per upload.
let writable = null;
async function serverWritable() {
  if (writable == null) { try { const r = await client().rpc('biz_writable'); writable = r.error ? false : r.data !== false; } catch (e) { writable = false; } }
  return writable;
}
async function push() {
  keepErr = ''; writable = null;
  const items = S.outboxItems(); if (!items.length) return;
  const byTable = {};
  for (const [key, o] of items) (byTable[o.t] = byTable[o.t] || []).push([key, o]);
  // in a fixed order, so a record arrives after the one it belongs to (a gift card before its uses)
  const order = t => { const i = TABLES.indexOf(t); return i < 0 ? 999 : i; };
  for (const t of Object.keys(byTable).sort((a, b) => order(a) - order(b))) {
    const list = byTable[t];
    for (let i = 0; i < list.length; i += 200) {
      const chunk = list.slice(i, i + 200);
      Lite.count(JSON.stringify(chunk.map(([, o]) => o.row)).length * 2 + 800);
      const { data, error } = await client().from(t).upsert(chunk.map(([, o]) => o.row), { onConflict: 'id' }).select();
      if (!error) {
        for (const [key, o] of chunk) await S.markPushed(key, o.rev);
        if (data) await S.applyRemote(t, data);
        continue;
      }
      // One bad record must not block everything: try them one by one.
      for (const [key, o] of chunk) {
        const r = await client().from(t).upsert([o.row], { onConflict: 'id' }).select();
        if (!r.error) { await S.markPushed(key, o.rev); if (r.data) await S.applyRemote(t, r.data); }
        else if (/network|fetch|Failed/i.test(r.error.message || '')) throw r.error;
        else if (SCHEMA.test(r.error.message || '') || /^(PGRST20[45]|42P01|42703)$/.test(r.error.code || '')) {
          // The database has not been updated for this version yet: keep the record and try again later.
          await S.setMeta('dbUpdate', { at: Date.now(), table: t, msg: r.error.message }); keepErr = 'Database update needed (see Settings → Device & sync)';
        } else if (/row-level security/i.test(r.error.message || '') && (MOD.licence().readOnly || !(await serverWritable()))) {
          // licence ended or business paused (this device may not know yet): keep what was recorded; it uploads after the renewal
          keepErr = 'Licence ended: renew to upload';
        } else {
          const errs = S.meta.syncErrors || [];
          errs.push({ at: Date.now(), table: t, id: o.row.id, msg: r.error.message });
          await S.setMeta('syncErrors', errs.slice(-50));
          await S.dropOutbox(key);
        }
      }
    }
  }
}

let pullSchemaErr = false;
// Look back a little each time: a record saved by another device just before our last check can carry
// an earlier time than records we already have (its upload finished a moment later), and must not be missed.
const OVERLAP_MS = 2 * 60 * 1000;
const back = cur => { const d = Date.parse(cur); return isNaN(d) || d < OVERLAP_MS ? cur : new Date(d - OVERLAP_MS).toISOString(); };
// Which tables changed since the last check: one small question instead of one per table (DB part 29).
// A table is downloaded when its newest change is new to us, and again for 2 minutes after a change
// (a record saved just before can arrive a moment later). Every 10 minutes (30 in tiny data mode)
// everything is checked the old way, to be safe. Without part 29 in the database: always the old way.
let lastFull = 0;
async function changedTables() {
  if (Date.now() - lastFull > (Lite.isOn() ? 1800000 : 600000)) return null;
  try {
    const r = await client().rpc('sync_changes', { p_tables: TABLES });
    if (r.error || !r.data || typeof r.data !== 'object') return null;
    Lite.count(JSON.stringify(r.data).length + 400);
    const seen = S.meta.changes || {}, now = Date.now(), next = {}, out = [];
    for (const t of TABLES) {
      const v = r.data[t] === undefined ? '?' : String(r.data[t]), was = seen[t];
      next[t] = was && was.v === v ? was : { v, at: now };
      if (!was || was.v !== v || now - was.at < OVERLAP_MS) out.push(t);
    }
    await S.setMeta('changes', next);
    return out;
  } catch (e) { return null; }
}
let lastInfo = 0;
async function pull() {
  pullSchemaErr = false;
  const want = await changedTables();
  if (!want) lastFull = Date.now();
  for (const t of want || TABLES) {
    let cur = S.meta['cur_' + t] || '1970-01-01T00:00:00Z';
    for (let guard = 0; guard < 200; guard++) {
      const { data, error } = await client().from(t).select('*').gt('updated_at', guard === 0 ? back(cur) : cur).order('updated_at', { ascending: true }).limit(1000);
      if (error && (SCHEMA.test(error.message || '') || /^(PGRST205|42P01)$/.test(error.code || ''))) { await S.setMeta('dbUpdate', { at: Date.now(), table: t, msg: error.message }); pullSchemaErr = true; break; }
      if (error) throw error;
      Lite.count(data ? JSON.stringify(data).length + 400 : 400);
      if (!data || !data.length) break;
      await S.applyRemote(t, data);
      cur = data[data.length - 1].updated_at;
      if (!S.meta['cur_' + t] || Date.parse(cur) > Date.parse(S.meta['cur_' + t])) await S.setMeta('cur_' + t, cur);
      if (data.length < 1000) break;
    }
  }
  const { data, error } = await client().from('businesses').select('*').limit(1);
  if (!error && data && data[0]) await S.setMeta('business', data[0]);
  // the licence check: every time, or every 10 minutes in tiny data mode
  if (!Lite.isOn() || Date.now() - lastInfo > 600000) { lastInfo = Date.now(); await licenceInfo(); }
}
export async function licenceInfo() {
  if (demo()) return;
  try { const r = await client().rpc('licence_info'); if (!r.error && r.data) await S.setMeta('licenceInfo', r.data); } catch (e) {}
  await myRequests();
}
// An open request to delete the business (owner asked in Settings → Your records).
export async function myRequests() {
  try { const r = await client().from('data_requests').select('*').eq('status', 'open'); if (!r.error) await S.setMeta('delRequest', (r.data || [])[0] || null); } catch (e) {}
}

function startLive() {
  if (live || !client().channel) return;
  live = client().channel('bd-live')
    .on('postgres_changes', { event: '*', schema: 'public' }, p => { if (p.new && p.new.id && TABLES.includes(p.table)) S.applyRemote(p.table, [p.new]); })
    .subscribe();
}

// force: always download too (the sync button). In tiny data mode an upload after a sale does not
// also download, unless the last download was 2 minutes ago or more.
let lastPull = 0;
export async function run(force) {
  if (demo()) { status.error = ''; S.emit('sync'); return; }
  status.online = navigator.onLine;
  if (status.syncing || !status.online) { S.emit('sync'); return; }
  status.syncing = true; S.emit('sync');
  try {
    if (!(await hasSession())) throw new Error('This device is signed out. Sign in again in Settings → Device.');
    await push();
    if (force === true || !Lite.isOn() || Date.now() - lastPull >= Lite.pullEvery() - 5000) { lastPull = Date.now(); await pull(); }
    startLive();
    status.last = Date.now(); status.error = keepErr || (pullSchemaErr ? 'Database update needed (see Settings → Device & sync)' : '');
    if (!keepErr && !pullSchemaErr && S.meta.dbUpdate) await S.setMeta('dbUpdate', null);
  } catch (e) {
    status.error = (e && e.message) || String(e);
  } finally {
    status.syncing = false; S.emit('sync');
  }
}

export function start() {
  if (demo()) return;
  S.ctx.kick = debounce(run, 700);
  addEventListener('online', () => { status.online = true; run(); });
  addEventListener('offline', () => { status.online = false; S.emit('sync'); });
  clearInterval(timer); timer = setInterval(() => { if (!Lite.isOn() || S.pendingCount() || Date.now() - lastPull >= Lite.pullEvery() - 5000) run(); }, 20000);
  run();
}

// First download right after a device signs in (shows progress).
export async function firstPull(onStep) {
  for (const t of TABLES) {
    onStep && onStep(t);
    let cur = '1970-01-01T00:00:00Z';
    for (let guard = 0; guard < 200; guard++) {
      const { data, error } = await client().from(t).select('*').gt('updated_at', cur).order('updated_at', { ascending: true }).limit(1000);
      if (error && (SCHEMA.test(error.message || '') || /^(PGRST205|42P01)$/.test(error.code || ''))) { await S.setMeta('dbUpdate', { at: Date.now(), table: t, msg: error.message }); pullSchemaErr = true; break; }
      if (error) throw error;
      if (!data || !data.length) break;
      await S.applyRemote(t, data);
      cur = data[data.length - 1].updated_at;
      await S.setMeta('cur_' + t, cur);
      if (data.length < 1000) break;
    }
  }
  const { data } = await client().from('businesses').select('*').limit(1);
  if (data && data[0]) await S.setMeta('business', data[0]);
}

export async function saveBusinessSettings(settings) {
  const b = S.meta.business; if (!b) throw new Error('Not set up');
  if (demo()) { await S.setMeta('business', { ...b, settings }); return; }
  const { data, error } = await client().from('businesses').update({ settings }).eq('id', b.id).select();
  if (error) throw new Error(error.message);
  if (!data || !data.length) throw new Error('Only the owner login can change these settings');
  await S.setMeta('business', data[0]);
}
