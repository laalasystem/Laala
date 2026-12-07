# Putting BizDesk on the Google Play Store

The Android app is the same BizDesk web app, wrapped so it installs from the Play Store (a "Trusted Web Activity"). There is nothing to rebuild: every update to the web app reaches the Android app straight away, without a new Play Store release.

## What is already prepared
- `manifest.json`: name, description, icons and colours the Play Store wrapper needs.
- `privacy.html`, `terms.html`, `delete-account.html`: Google requires a privacy policy link and an account deletion link.
- `.well-known/assetlinks.json`: proves the app and the website belong together (you paste one code in it, see step 5).
- `android/twa-manifest.json`: the settings for the Android wrapper, opening the app at `/?src=play`.
- **Play Store mode:** when BizDesk is opened from the Play Store app, the Licence screen shows only the status. It has no prices and no Orange or MTN payment steps. Google does not allow apps to take payment for app features any way other than Google's own billing. Clients still renew the usual way, from the web app in a browser, and the licence works in both.

## What you need first (you do these)
1. **The app online** on GitHub (see `GO-LIVE.md`).
2. **Your own web address (domain)**, for example `bizdesk.com.lr` or `getbizdesk.com`, about US$10–20 a year. The Play Store app needs the website at the top of a domain, which a `github.io/...` address can't do. GitHub Pages lets you use your own domain for free: repository → **Settings → Pages → Custom domain**.
3. **A Google Play developer account**: play.google.com/console, a one-time fee of US$25, and an ID check.
   - With a **personal** account, Google requires a **closed test with at least 12 testers for 14 days in a row** before the app can go public. Your pilot clients and their staff can be the testers.
   - An **organization** account (for your company) needs a D-U-N-S number for the company.

## Steps
1. Put the final domain into `android/twa-manifest.json` (Claude can do this): replace `YOUR-DOMAIN.com`.
2. Go to **pwabuilder.com**, type your app address and tap **Package for stores → Android**. Use package ID `com.bizdesk.app` (or the real name later; it can't change once published). PWABuilder makes the Android package **and a signing key**.
3. **Keep the signing key file and its passwords safe**, on paper and in two places. Never send them to anyone. You need them for every future update.
4. In Play Console: **Create app** → upload the `.aab` file to **Testing → Closed testing**, add your testers' Gmail addresses, and send them the opt-in link.
5. In Play Console → **Test and release → App integrity → App signing**, copy the **SHA-256 certificate fingerprint**. Paste it into `.well-known/assetlinks.json` in place of `PASTE:...` (or send the fingerprint to Claude: it is not a secret). Without this, the app opens with a browser bar at the top.
6. Google's reviewers need to get in: in your console add a **demo business** (for example "Demo Shop" on a long free trial), create its login yourself, and type that email and password into Play Console → **App content → App access**.
7. Fill in the store listing (texts below), the **Data safety** form (answers below), the content rating questionnaire, and the target audience (adults, business).
8. After 14 days with 12 or more testers, tap **Apply for production** on the Dashboard.

## Store listing text (edit freely)
**Short description (80 characters max):**
Sell, track stock and money for your Liberian business, in US$ and L$, offline.

**Full description:**
BizDesk helps shops, pharmacies, boutiques, restaurants, bars, lodges, salons, phone shops, mobile money agents, hardware stores, bakeries, water factories, halls and churches run their business from a phone, tablet or computer.

• Sell fast, with cash, Orange Money or MTN MoMo, in US$ or L$ at today's rate
• Keep working without internet: everything is saved and uploads when the internet comes back
• Know your stock, what's running low and what's expiring
• See money in, money out and what you made each day
• Staff log in with their own PIN, and the owner controls what each person can do
• Receipts, invoices and price tags with your logo and TIN
• Books and tax figures for GST, PAYE and advance tax, ready for the LRA
• Your records are yours: download them as Excel at any time

A business account is needed. Contact us to get started with a free trial.

## Data safety answers (from the Privacy note)
- **Data collected:** email address (account), name and phone number (staff and customers the business enters), financial info (sales and payment records of the business), health info (prescriptions, only if a pharmacy enters them), photos (logos, item and receipt photos), app activity (actions in the app, for the owner's activity log).
- **Is data shared with third parties?** No. Hosting providers working for us don't count as sharing.
- **Is data encrypted in transit?** Yes.
- **Can users ask for their data to be deleted?** Yes: `https://YOUR-DOMAIN.com/delete-account.html`.
- **Purpose:** app functionality and account management. No ads, no marketing to third parties.
- **Privacy policy:** `https://YOUR-DOMAIN.com/privacy.html`.

## Updating the app later
Web changes reach the Android app automatically. A new Play Store upload is only needed if the name, icon, colours or package settings change. Raise `appVersionCode` by 1 each time.
