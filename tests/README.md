# Tests

Both test sets run on a computer with PostgreSQL 16 and Google Chrome. No internet or Supabase account needed.

1. Start a throw-away PostgreSQL (example: `initdb -D /tmp/pg/data -A trust -U postgres && pg_ctl -D /tmp/pg/data -o "-k /tmp/pg -p 5433" start`).
2. Database security tests (154): `PGHOST=/tmp/pg PGPORT=5433 tests/db/run.sh`
3. Browser tests: `cd tests/ui && npm install && cd ../.. && PGHOST=/tmp/pg PGPORT=5433 node tests/ui/run.mjs`

The browser tests run the real app in Chrome against the real database rules
(`tests/ui/server.mjs` imitates only Supabase's network layer). Screenshots go to `tests/ui/shots/`.
4. Launch tools (mobile money check, missing stock, expiry discounts, NASSCORP, demo, resellers): `PGHOST=/tmp/pg PGPORT=5433 node tests/ui/launch.mjs`
5. Customer pages (order, book a table, rooms, rewards club, feedback) show only the business's own name, logo and colour: `PGHOST=/tmp/pg PGPORT=5433 node tests/ui/public.mjs`
6. The console (pages, team roles, who did what, phone layout): `PGHOST=/tmp/pg PGPORT=5433 node tests/ui/console.mjs`
