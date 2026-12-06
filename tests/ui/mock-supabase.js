// Loaded into the browser by the UI tests before the app starts. It stands in for the
// Supabase client and sends every call to tests/ui/server.mjs, which runs it on a real
// local PostgreSQL with the real security rules.
(() => {
  const KEY = 'mock-session';
  const sess = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } };
  async function call(op, body) {
    try {
      const r = await fetch('/__db/' + op, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      return await r.json();
    } catch (e) { return { data: null, error: { message: 'Failed to fetch' } }; }
  }
  const uid = () => (sess() || {}).user?.id || null;

  function query(table) {
    const q = { table, mode: 'select' };
    const run = () => {
      if (q.mode === 'select') return call('select', { uid: uid(), table, gt: q.gt, eq: q.eq, order: q.order, limit: q.limit });
      if (q.mode === 'upsert') return call('upsert', { uid: uid(), table, rows: q.rows });
      if (q.mode === 'update') return call('update', { uid: uid(), table, values: q.values, eq: q.eq });
    };
    const b = {
      select() { return b; },
      gt(c, v) { q.gt = [c, v]; return b; },
      eq(c, v) { q.eq = [c, v]; return b; },
      order(c, o) { q.order = [c, !o || o.ascending !== false]; return b; },
      limit(n) { q.limit = n; return b; },
      upsert(rows) { q.mode = 'upsert'; q.rows = rows; return b; },
      update(values) { q.mode = 'update'; q.values = values; return b; },
      then(ok, bad) { return run().then(ok, bad); },
    };
    return b;
  }

  window.__MOCK_SB__ = {
    auth: {
      async signUp({ email, password }) {
        const r = await call('signup', { email, password });
        if (r.error) return { data: {}, error: r.error };
        const session = { user: r.data.user }; localStorage.setItem(KEY, JSON.stringify(session));
        return { data: { session, user: r.data.user }, error: null };
      },
      async signInWithPassword({ email, password }) {
        const r = await call('signin', { email, password });
        if (r.error) return { data: {}, error: r.error };
        const session = { user: r.data.user }; localStorage.setItem(KEY, JSON.stringify(session));
        return { data: { session, user: r.data.user }, error: null };
      },
      async getSession() { return { data: { session: sess() } }; },
      async signOut() { localStorage.removeItem(KEY); return { error: null }; },
    },
    async rpc(fn, args) { return call('rpc', { uid: uid(), fn, args: args || {} }); },
    from: query,
  };
})();
