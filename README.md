# PeriodEase prototype

## Run it
Double-click `start-windows.bat` (Windows) or `start-mac.command` (Mac), or type:
    pip install -r requirements.txt
    python app.py
Open http://localhost:5000

To review reports, start with a token of your own and open http://localhost:5000/admin

    ADMIN_TOKEN=choose-a-secret python app.py          # macOS / Linux
    set ADMIN_TOKEN=choose-a-secret && python app.py   # Windows cmd

### Sign-in emails
On your own computer the 6-digit code is printed in the terminal. To send real emails, set
`SMTP_HOST`, `SMTP_PORT` (default 465), `SMTP_USER`, `SMTP_PASSWORD` and `SMTP_FROM`.
Sign-in only confirms the email. It does not sync data between phones, and the server keeps no user list.
Before public use, add a per-visitor request limit so the form cannot be used to send spam.

Tests: `python test_app.py`

## Parts
- Frontend: `static/index.html` (HTML, CSS, JavaScript), `static/sw.js` for offline use
- Backend: `app.py` (Flask REST API)
- Database: SQLite, created on first run (`facilities`, `reports`)
- Personal data stays in the browser. Only facility reports go to the server.

## API
| Method | Path | Use |
| --- | --- | --- |
| POST | /api/auth/request | Send a sign-in code |
| POST | /api/auth/verify | Check the code |
| GET | /api/facilities | List places |
| POST | /api/reports | Report a problem |
| GET | /api/admin/reports | See reports (token) |
| PATCH | /api/admin/reports/<id> | Confirm or dismiss (token) |

## Limits of this prototype
- Places are invented samples. There is no real facility data or map search of its own.
- Reminders appear only while the app is open. Real push notifications are not built.
- The PIN locks the screen but does not encrypt data.
- Medical text is general NHS-based information and needs review before real use.
- Not hosted online and not tested with users.
- "Add to Home Screen" works only once the app is hosted over HTTPS (or on localhost).
