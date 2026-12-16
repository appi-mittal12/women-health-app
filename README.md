# Thali: real login with SMS OTP and reminders

Flask + SQLite backend, single-page frontend in `static/index.html`.

## What is real
- Phone OTP login: 6-digit code, stored only as a keyed hash, valid 5 minutes, 5 wrong tries, 3 codes per number and 10 per IP per 10 minutes, single use.
- Sessions: signed HttpOnly cookie, 30 days, log out and delete-account endpoints.
- Per-user records in SQLite; every query is filtered by the logged-in user.
- Daily SMS reminder (opt-in) via `reminders.py`; the text never mentions health details.
- Tests: `pip install -r requirements.txt pytest && pytest` (10 tests).

## Run locally (no SMS cost)
    pip install -r requirements.txt
    SMS_PROVIDER=console DEV_SHOW_OTP=1 COOKIE_SECURE=0 python app.py
Open http://127.0.0.1:5000. The OTP shows on screen and in the terminal.

## Go live (Render example)
1. Push this folder to a GitHub repo.
2. Render: New Web Service from the repo. Build `pip install -r requirements.txt`, start `gunicorn app:app`.
3. Add a persistent disk mounted at `/var/data` and set `DB_PATH=/var/data/thali.db`. Without a disk the database resets on every deploy.
4. Set the environment variables from `.env.example` (leave `DEV_SHOW_OTP` unset).
5. SMS in India needs DLT registration. MSG91 walks you through registering your entity and two templates:
   - OTP: `##VAR1##`  (the app sends the full sentence as VAR1) or your own wording
   - Reminder: same
   Put the template ids in `MSG91_OTP_TEMPLATE` and `MSG91_REMINDER_TEMPLATE`.
6. Reminders: add a Render Cron Job running `python reminders.py` every hour (`0 * * * *`).

## Before real users
- This stores phone numbers and health-adjacent data. Add a privacy policy and consent text (India's DPDP Act applies), keep the data in one region, and back up the database.
- Keep the clinical guard rails from the case study: no diagnosis, no prescribing, doctor referral on warnings.
- SMS cannot show app-style push notifications. For true push notifications, wrap this in a PWA or a mobile app with Firebase Cloud Messaging as a next step.
