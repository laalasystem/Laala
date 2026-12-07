# Backups

There are three layers. Together they mean no client loses their records.

## 1. On every device (already built in)
Each owner or manager device keeps its own copies of the business: one a day plus one when the day is closed (the last 3). The app also reminds the owner to save a copy away from the device every week (**Settings → Business → Backup**).

## 2. The client's own download (already built in)
In **Settings → Business → Your records**, the owner can download:
- **Everything as Excel**: one sheet per list (items, sales, payments, customers, staff…). It opens in Excel, Google Sheets or WPS on a phone.
- **Full backup file**: a file that can be put back with **Settings → Restore backup**.

Both work even when the licence has ended and the app is read-only.

## 3. Your daily backup of everything (you set it up once)
Every night at 2:30 AM a GitHub robot copies the whole online database: every client, plus the logins. It locks the copy with a password only you know and keeps 30 days of copies.

Set it up once, after the GitHub and Supabase accounts exist. You type the secrets yourself and never send them to anyone.

1. In Supabase, open your project, tap **Connect**, and copy the **Session pooler** connection string. Replace `[YOUR-PASSWORD]` in it with your database password.
2. Choose a long backup password (for example 5 random words). **Write it down on paper and keep it safe.** Without it, nobody can open the backups, not even you.
3. In GitHub, open the repository → **Settings → Secrets and variables → Actions → New repository secret**, and add:
   - `SUPABASE_DB_URL`: the connection string from step 1.
   - `BACKUP_PASSPHRASE`: the password from step 2.
4. Open **Actions → Daily backup → Run workflow** to make the first backup now. After a few minutes it shows a green tick, with the backup file at the bottom of the page.

If it ever shows a red cross, GitHub emails you. Usually it means the database password was changed, so update `SUPABASE_DB_URL`.

### Also switch on Supabase's own backups
On Supabase's paid plan (Pro), Supabase also keeps daily backups by itself, and the project never pauses. The free plan pauses a project that isn't used for a week and has no backups, so use Pro once real clients are on it.

### Putting a backup back (with help)
Restoring is rare and is best done together with Claude or a developer:
`DB_URL=... BACKUP_PASSPHRASE=... sh scripts/restore.sh bizdesk-YYYY-MM-DD.tar.gz.gpg`
Restore into a **new, empty** Supabase project first and check it, before switching the app to it.

## When a client asks to be deleted
The owner taps **Settings → Your records → Ask to delete**. The request shows up in your console under **Asked to delete their business**. Call the owner to be sure, then tap **Delete for good** and type the business name. Then remove their logins in Supabase → **Authentication**. The deleted records disappear from the nightly backups within 30 days.
