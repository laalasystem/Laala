// Test server: serves the app, and answers database calls from the browser using a REAL
// local PostgreSQL with the real BizDesk setup and security rules (only the network part of
// Supabase is imitated). Used by tests/ui/run.mjs. Never used in production.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import pg from 'pg';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

export function startServer({ port, database }) {
  const pool = new pg.Pool({ host: process.env.PGHOST || '/tmp/pg', port: Number(process.env.PGPORT || 5433), user: process.env.PGUSER || 'postgres', database });
  const passwords = new Map();   // email -> sha256(password)
  const hash = p => crypto.createHash('sha256').update(p).digest('hex');
  const ident = s => { if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error('bad name ' + s); return '"' + s + '"'; };

  // Run one database call as the signed-in person (or as an anonymous visitor).
  async function asUser(uid, fn) {
    const c = await pool.connect();
    try {
      await c.query('begin');
      await c.query(uid ? 'set local role authenticated' : 'set local role anon');
      if (uid) await c.query("select set_config('request.jwt.claim.sub', $1, true)", [uid]);
      const out = await fn(c);
      await c.query('commit');
      return out;
    } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  }

  const ops = {
    async signup({ email, password }) {
      email = String(email).trim().toLowerCase();
      if (passwords.has(email)) throw new Error('User already registered');
      const { rows } = await pool.query('insert into auth.users (email) values ($1) returning id', [email]);
      passwords.set(email, hash(password));
      return { user: { id: rows[0].id, email } };
    },
    async signin({ email, password }) {
      email = String(email).trim().toLowerCase();
      if (passwords.get(email) !== hash(password)) throw new Error('Invalid login credentials');
      const { rows } = await pool.query('select id from auth.users where email = $1', [email]);
      return { user: { id: rows[0].id, email } };
    },
    async rpc({ uid, fn, args }) {
      const keys = Object.keys(args || {});
      const sql = `select ${ident(fn)}(${keys.map((k, i) => `${ident(k)} => $${i + 1}`).join(', ')}) as r`;
      return asUser(uid, async c => (await c.query(sql, keys.map(k => typeof args[k] === 'object' && args[k] !== null ? JSON.stringify(args[k]) : args[k]))).rows[0].r);
    },
    async select({ uid, table, gt, eq, order, limit }) {
      const where = [], vals = [];
      if (gt) { vals.push(gt[1]); where.push(`${ident(gt[0])} > $${vals.length}`); }
      if (eq) { vals.push(eq[1]); where.push(`${ident(eq[0])} = $${vals.length}`); }
      const sql = `select * from ${ident(table)}${where.length ? ' where ' + where.join(' and ') : ''}${order ? ` order by ${ident(order[0])} ${order[1] ? 'asc' : 'desc'}` : ''}${limit ? ' limit ' + Number(limit) : ''}`;
      return asUser(uid, async c => (await c.query(sql, vals)).rows);
    },
    async upsert({ uid, table, rows }) {
      const cols = [...new Set(rows.flatMap(r => Object.keys(r)))].map(ident);
      const t = ident(table);
      const sql = `insert into ${t} (${cols.join(',')}) select ${cols.join(',')} from jsonb_populate_recordset(null::${t}, $1)
        on conflict (id) do update set ${cols.filter(c => c !== '"id"').map(c => `${c} = excluded.${c}`).join(', ')} returning *`;
      return asUser(uid, async c => (await c.query(sql, [JSON.stringify(rows)])).rows);
    },
    async update({ uid, table, values, eq }) {
      const keys = Object.keys(values);
      const sql = `update ${ident(table)} set ${keys.map((k, i) => `${ident(k)} = $${i + 1}`).join(', ')} where ${ident(eq[0])} = $${keys.length + 1} returning *`;
      return asUser(uid, async c => (await c.query(sql, [...keys.map(k => typeof values[k] === 'object' && values[k] !== null ? JSON.stringify(values[k]) : values[k]), eq[1]])).rows);
    },
  };

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      if (req.method === 'POST' && url.pathname.startsWith('/__db/')) {
        let body = ''; for await (const ch of req) body += ch;
        const op = ops[url.pathname.slice(6)];
        let out;
        try { out = { data: await op(JSON.parse(body || '{}')) }; }
        catch (e) { out = { error: { message: e.message, code: e.code || '' } }; }
        res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(out)); return;
      }
      let f = path.join(ROOT, decodeURIComponent(url.pathname));
      if (!f.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
      if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
      if (!fs.existsSync(f)) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
      fs.createReadStream(f).pipe(res);
    } catch (e) { res.writeHead(500); res.end(String(e)); }
  });
  return new Promise(r => server.listen(port, () => r({ server, pool, close: async () => { server.close(); await pool.end(); } })));
}
