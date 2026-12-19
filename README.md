# PeriodEase prototype

## Run it
First create `.env` (copy `.env.example`). Then double-click `start-windows.bat` (Windows) or `start-mac.command` (Mac), or type:
    pip install -r requirements.txt
    python app.py
Open http://localhost:5000

To review reports, make your account an admin (see `DEPLOYMENT.md`) and open http://localhost:5000/admin

### Sign-in and database (Supabase)
Email + password sign-in and the database come from Supabase, and the app runs on Vercel. Setup is in `DEPLOYMENT.md`. For local runs, copy `.env.example` to `.env` and fill in your Supabase details.
Signing in is optional. Signed-in people can turn on an encrypted backup (Me tab) and restore it on another phone. Without signing in, everything stays on the phone.

Tests: `pip install pgserver`, then `python test_app.py`

## Parts
- Frontend: `static/index.html` (HTML, CSS, JavaScript), `static/sw.js` for offline use, `static/admin.html`
- Backend: `app.py` (Flask REST API; also the Vercel entry point, see `vercel.json`)
- Database and sign-in: Supabase. Schema in `supabase/migrations/`, demo places in `supabase/seed.sql`
- Personal data stays in the browser. The server holds places, anonymous reports, partner links and, only if the person turns it on, an encrypted backup it cannot read.

## API
| Method | Path | Who | Use |
| --- | --- | --- | --- |
| GET | /api/config | anyone | Supabase URL and anon key for sign-in |
| GET | /api/facilities | anyone | List places |
| POST | /api/reports | anyone | Report a problem (anonymous) |
| GET | /api/admin/reports | admin | See reports |
| PATCH | /api/admin/reports/<id> | admin | Confirm or dismiss |
| GET, PUT | /api/me/data | signed in | Read or save the encrypted backup |
| DELETE | /api/me | signed in | Delete backup, partner links and account |
| POST, DELETE | /api/share | anyone | Create or revoke a partner link |

Sign-in itself (sign up, password sign-in, token refresh) talks to Supabase Auth directly. The API checks the access token it is sent.

## Limits of this prototype
- Places are invented samples. There is no real facility data or map search of its own.
- Reminders appear only while the app is open. Real push notifications are not built.
- The PIN locks the screen but does not encrypt data.
- Medical text is general NHS-based information and needs review before real use.
- Not tested with users.
- "Add to Home Screen" works only once the app is hosted over HTTPS (or on localhost).

## Flo-style features (v19)
- **Explore tab**: Health Library (11 articles, search + categories), Calculators (period, ovulation, due date, pregnancy weeks), Pregnancy mode (weeks, trimester, checklist), Partner sharing, Plans, Places.
- **Backend** (`app.py`): `/api/articles`, `/api/calc/*`, `/api/share` (create, view at `/p/<token>`, revoke with the revoke key; links expire after 30 days). Articles live in `articles.py`, date maths in `calc.py`.
- **Privacy**: anonymous mode (no email kept), optional encrypted backup, and "Delete all my data" under Me (also removes the account and backup).
- Run the tests with `python3 test_app.py`.

## Local Debug Run

Run the following command in terminal:

```flask --app app run --debug --port 500```

## Production
See `DEPLOYMENT.md`: Supabase project, then deploy on Vercel.
