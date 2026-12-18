# PeriodEase: deploying on Vercel + Supabase

**Vercel** runs the Flask app and serves the phone app. **Supabase** provides the Postgres database and email and password sign-in.

```
phone ──(email + password)─────────► Supabase Auth   (checks the password, issues tokens)
phone ──(API + access token)──► Vercel (Flask) ──► Supabase Postgres
```

## 1. Create the Supabase project
1. Create a project at supabase.com. Save the database password.
2. **Create the tables.** Either open *SQL Editor* and run `supabase/migrations/20261218000000_periodease_init.sql`, or with the Supabase CLI: `supabase link --project-ref YOUR-REF && supabase db push`.
3. **Add places.** Run `supabase/seed.sql` for the 5 invented demo places, or insert your own verified pharmacies and washrooms into `public.facilities`. Do not launch with the demo places.
4. **Email + password sign-in (no email sending).** In *Authentication → Sign In / Providers → Email*: keep **Email** enabled and **turn OFF "Confirm email"**. With it off, creating an account signs the person in immediately and Supabase sends no email at all, so you need no SMTP provider and the built-in sender's limits don't apply. (If "Confirm email" stays on, sign-up emails a confirmation link and the app tells the person it needs confirming.)
5. *(Optional)* In the same screen, raise the minimum password length. The app already requires 8+ characters when creating an account.
7. Collect these from *Project Settings → API* and *Connect*:

| Name | Where |
|---|---|
| `SUPABASE_URL` | Project URL |
| `SUPABASE_ANON_KEY` | `anon` / publishable key (safe to be public) |
| `SUPABASE_SERVICE_ROLE_KEY` | `service_role` / secret key. **Secret.** Used only when someone deletes their account |
| `DATABASE_URL` | *Connect → Transaction pooler* (port 6543). Use the pooler: Vercel is IPv4-only and the direct connection is IPv6-only |
| `SUPABASE_JWT_SECRET` | Only if your project still uses the legacy JWT secret. New projects use signing keys and need nothing here |

## 2. Deploy on Vercel
1. Push this folder to a Git repository and import it in Vercel (framework: *Other*).
2. Add the variables above under *Settings → Environment Variables*, plus `PERIODEASE_ENV=production`.
3. Deploy. Vercel detects Flask from `requirements.txt` and runs `app.py` (which exposes `app`) as one function. Flask handles all routing itself, so there are **no rewrites** in `vercel.json`; it only bundles `static/` with the function. Python is pinned to 3.12 in `.python-version`.
4. Open `https://YOUR-APP.vercel.app/healthz`. It should return `{"ok":true}`.
In production the app refuses to start unless `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are set.

## 3. Make an admin
Admin access is a flag on the Supabase account, not a shared token.
1. Create the admin's account once in the app itself (*Create account*). The admin page only signs in.
2. In the SQL editor run:
   ```sql
   update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'
   where email = 'you@example.com';
   ```
3. Open `/admin`, sign in with that email and password, and review place reports. (The flag appears in the token at the next sign-in.)

## What is stored where
| Data | Where | Notes |
|---|---|---|
| Plans, notes, cycle logs, pregnancy details, contacts, PIN | Phone only | The default |
| Encrypted backup (optional) | `user_data` | Encrypted on the phone with a passphrase. Supabase and this server see only ciphertext. A forgotten passphrase cannot be recovered |
| Email address and password hash | Supabase Auth | Only for people who create an account. Emails are not verified, so anyone can register any address |
| Places, place reports | `facilities`, `reports` | Reports are anonymous (no user id is stored) |
| Partner links | `shares` | Expire after 30 days. Linked to the account only if signed in, so they are deleted with it |

All four tables have row level security on with no policies, so the public anon key cannot read them through Supabase's own API. Only the Flask server, using the database connection string, can.

"Delete all my data" removes the phone's data and, if signed in, deletes the backup, partner links and the Supabase account.

## Before you go live (checklist)
1. HTTPS (Vercel provides it).
2. Decide about password resets. There is no "forgot password" email. Someone who forgets their password can reset it from the Supabase dashboard (*Authentication → Users*), or you can add custom SMTP later and a reset screen.
3. Demo places replaced with verified data.
4. Check the privacy laws for your users (for India, the DPDP Act) and publish a privacy policy. Email addresses and the encrypted backup are now personal data you hold.
5. Have a doctor review the medical wording.
6. Consider limits on `POST /api/reports` and `POST /api/share`, which accept anonymous requests. Supabase rate-limits sign-in attempts itself.

## Run on your own computer
```
cp .env.example .env     # fill it in; leave PERIODEASE_ENV unset locally
pip install -r requirements.txt
python app.py            # http://localhost:5000
```
Use a separate Supabase project (or the Supabase CLI's local stack) for development. Docker also works: `docker compose up -d --build`.

## Tests
```
pip install pgserver
python3 test_app.py
```
The tests start a throw-away Postgres on your computer and need no Supabase account.

## Updating the app
When you change `static/index.html`, also change the cache name `periodease-vNN` in `static/sw.js` so phones fetch the new version.
