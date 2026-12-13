# Going live (once the new accounts exist)

You do the account steps yourself. Never send passwords or secret keys to anyone.

## 1. Supabase (the online database)
1. Sign in to your new Supabase account → **New project**. Pick a region near Liberia (e.g. Europe West). Keep the database password you choose to yourself.
2. Open **SQL Editor → New query**. Paste everything from `database/setup.sql` and press **Run**. At the end it shows "Part 31 done".
3. Open **Authentication → Sign In / Providers → Email** and make sure **Confirm email** is **ON**. This is required: clients join their business by their email address, so without it a stranger could sign up with a client's email first and get into that client's records.
4. Open **Project Settings → API**. You will see the **Project URL** and the **publishable key**. These two are public by design (every browser receives them). Put them into `js/config.js` (or tell Claude to, if you prefer). The **secret / service_role key** must never go anywhere.

## 2. GitHub (where the app lives)
1. Create the new GitHub account and a repository for the product.
2. Connect it to Claude (claude.ai/connect-github) so the code can be pushed there.
3. In the repository: **Settings → Pages → Deploy from branch → main / (root)**. The app address will look like `https://<account>.github.io/<repository>/`.

## 3. Become the product owner — do this straight away
Open `https://<your app address>/admin.html`, tap **First time? Create your login**, and sign up with your own email.
The **first** person to do this becomes the product owner, so do it as soon as the site is online.

## 4. Add a client
In the console tap **+ Add a client**: business name, type, the owner's email, plan, monthly or annual, paid-until date.
Then tell the client: open the app address, tap **Create your login**, and use that same email.

## 5. Before the first real clients (December 2026 checklist)
1. **Database**: run the newest `database/setup.sql` once more (it is safe to run again). The last line shows "Part 32 done".
2. **Name and logo**: the name is LaaLa (Kpelle for "trust"). The logo and colours are still placeholders: give Claude the real logo and colours, and fill `APP` in `js/config.js` (company, address, email, support WhatsApp): the Terms and Privacy pages show yellow gaps until then.
3. **Prices and payment numbers**: console → **Prices and rules**. Check the plan prices, the free-trial length, and your Orange Money and MTN numbers (clients pay you there).
4. **Backups**: add the two GitHub secrets in `docs/BACKUPS.md` and choose Supabase Pro (the free plan pauses and has no backups).
5. **Taxes and NASSCORP**: the app starts with GST 13%, the LRA PAYE bands, and NASSCORP 4% (worker) + 4% pension and 2% work injury (business). PAYE and NASSCORP are **off** until each owner ticks them in Staff → Payroll. Ask an accountant to confirm: whether PAYE is worked out before or after the worker's NASSCORP part (the app takes PAYE on the full pay), the NASSCORP payment day, and the VAT rate from 2027.
6. **Demo**: send people `https://<your app address>/?demo=restaurant` (or shop, pharmacy, bar, supermarket, lodge, salon, boutique). It runs on their phone with made-up data, never touches the database, and has a "Leave the demo" button.
7. **Resellers**: console → **Resellers** → add each agent (name, email, code, % cut, how long). They sign in at `https://<your app address>/reseller.html` with that email. Their clients start on the free trial; when you confirm a client's payment, the agent's cut is added automatically. You send them the money and tap **Mark paid** with the transaction ID.
8. **Mobile money check**: tell owners to open **Checks** each morning and paste yesterday's Orange Money and MTN MoMo messages. It is the fastest way to catch a cashier showing an old payment message.
9. **Play Store** (later): see `docs/PLAY-STORE.md`.
