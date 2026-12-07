# Going live (once the new accounts exist)

You do the account steps yourself. Never send passwords or secret keys to anyone.

## 1. Supabase (the online database)
1. Sign in to your new Supabase account → **New project**. Pick a region near Liberia (e.g. Europe West). Keep the database password you choose to yourself.
2. Open **SQL Editor → New query**. Paste everything from `database/setup.sql` and press **Run**. At the end it shows "Part 8 done".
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
