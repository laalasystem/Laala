# LaaLa

*LaaLa* means **trust** in the Kpelle language of Liberia. Slogan: **Run your business on trust.**

A business management system for businesses in Liberia: restaurants, bars, lodges, hotels,
shops, supermarkets and pharmacies. One system serves every client; each client sees only
its own data. The parts a client gets switch on by business type.

- Works offline: every device keeps its own copy and uploads when the internet is back.
- US$ and L$, with the day's exchange rate. Cash, Orange Money, MTN MoMo, card, bank, pay later.
- Gift cards in US$ or L$ (Settings → Gift cards chooses how tills take them, so no card is spent twice offline).
- LaaLa Console (`admin.html`): Home (to do today, money each month), clients and each client's page, payments, renewals,
  resellers, plans and prices, support, team, who did what, settings. The owner can invite a team (Manager, Payments,
  Support, Resellers, Viewer); the database checks each person's role (`database/parts/33-console-team.sql`).
- Plans and add-ons: each plan (Starter, Business, Pro) includes a set of parts and a number of tills/phones;
  clients can buy add-ons on top (Licence page, paid by Orange Money / MTN MoMo, confirmed in the console).
  The product owner changes all of it in the console under Prices and rules. A free trial gets everything in Pro.

## Folders
- `index.html`, `js/`, `css/`, `img/` – the app clients use.
- `admin.html`, `js/admin.js` – the product owner's console.
- `js/modules.js` – business types and the parts each one gets.
- `database/setup.sql` – the whole database setup (built from `database/parts/` by `database/build.sh`).
- `tests/` – database security tests and browser tests. See `tests/README.md`.
- `docs/GO-LIVE.md` – steps to put it online once the GitHub and Supabase accounts exist.

This product grew out of an earlier system built for a single restaurant. That system's own code and
database are separate and are never changed by this project.
