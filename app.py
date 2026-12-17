"""PeriodEase prototype backend (Flask + SQLite).

The server holds only shared data: facility listings and reports about them.
Plans, notes, cycle choice, contacts and PIN stay on the phone (story R1.1).
"""
import os, re, sqlite3, hmac, datetime, hashlib, secrets, smtplib, time
from email.message import EmailMessage
from flask import Flask, g, jsonify, request, send_from_directory, abort

BASE = os.path.dirname(os.path.abspath(__file__))
REASONS = {"Closed", "Unavailable", "Unclean", "Other"}

# Invented places for the demo. Replace with verified data before any real use.
SEED = [
    ("Sample Pharmacy A", "Pharmacy", "Central", "Sells pads and tampons. Hours: 8am to 11pm"),
    ("Sample Pharmacy B", "Pharmacy", "North", "Sells pads. Hours: 24 hours"),
    ("Sample Mall Washroom", "Washroom", "Central", "Women's washroom, pad vending machine"),
    ("Sample Station Washroom", "Washroom", "South", "Paid washroom, disposal bin"),
    ("Sample Cafe Washroom", "Washroom", "North", "Customers only"),
]

def send_code(email, code):
    """Email the sign-in code. Without SMTP settings, print it for local testing."""
    host = os.environ.get("SMTP_HOST")
    if not host:
        print(f"[local test] sign-in code for {email}: {code}", flush=True)
        return
    m = EmailMessage()
    m["Subject"], m["From"], m["To"] = "Your sign-in code", os.environ["SMTP_FROM"], email
    m.set_content(f"Your code is {code}. It works for 10 minutes.")
    with smtplib.SMTP_SSL(host, int(os.environ.get("SMTP_PORT", 465)), timeout=15) as s:
        s.login(os.environ["SMTP_USER"], os.environ["SMTP_PASSWORD"])
        s.send_message(m)

def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()

def create_app(db_path=None):
    app = Flask(__name__, static_folder="static", static_url_path="")
    app.config["DB"] = db_path or os.path.join(BASE, "periodease.db")
    app.config["MAX_CONTENT_LENGTH"] = 4096

    def db():
        if "db" not in g:
            g.db = sqlite3.connect(app.config["DB"])
            g.db.row_factory = sqlite3.Row
        return g.db

    @app.teardown_appcontext
    def close(_):
        con = g.pop("db", None)
        if con: con.close()

    with sqlite3.connect(app.config["DB"]) as con:
        con.executescript("""
        CREATE TABLE IF NOT EXISTS facilities(
          id INTEGER PRIMARY KEY, name TEXT, type TEXT, area TEXT, details TEXT);
        CREATE TABLE IF NOT EXISTS reports(
          id INTEGER PRIMARY KEY, facility_id INTEGER REFERENCES facilities(id),
          reason TEXT, note TEXT, status TEXT DEFAULT 'pending', created TEXT);
        -- short-lived: only hashes, removed after sign-in or expiry
        CREATE TABLE IF NOT EXISTS codes(
          email_hash TEXT PRIMARY KEY, code_hash TEXT, expires REAL, sent REAL, tries INTEGER);
        """)
        if not con.execute("SELECT 1 FROM facilities").fetchone():
            con.executemany("INSERT INTO facilities(name,type,area,details) VALUES(?,?,?,?)", SEED)

    @app.get("/")
    def home():
        return send_from_directory(app.static_folder, "index.html")

    @app.get("/admin")
    def admin_page():
        return send_from_directory(app.static_folder, "admin.html")

    app.config["SEND"] = send_code

    def read_email():
        d = request.get_json(silent=True)
        e = d.get("email") if isinstance(d, dict) else None
        if not isinstance(e, str) or len(e) > 120 or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", e):
            abort(400)
        return e.lower(), d

    @app.post("/api/auth/request")
    def auth_request():
        email, _ = read_email()
        now = time.time()
        db().execute("DELETE FROM codes WHERE expires<?", (now,))
        row = db().execute("SELECT sent FROM codes WHERE email_hash=?", (digest(email),)).fetchone()
        if row and now - row["sent"] < 60:
            abort(429)
        code = f"{secrets.randbelow(10**6):06d}"
        try:
            app.config["SEND"](email, code)
        except Exception:
            app.logger.exception("could not send sign-in code")
            abort(502)
        db().execute("REPLACE INTO codes VALUES(?,?,?,?,0)",
                     (digest(email), digest(email + code), now + 600, now))
        db().commit()
        return jsonify(sent=True)

    @app.post("/api/auth/verify")
    def auth_verify():
        email, d = read_email()
        key = digest(email)
        cur = db().execute("UPDATE codes SET tries=tries+1 WHERE email_hash=? AND expires>? AND tries<5",
                           (key, time.time()))
        db().commit()
        row = db().execute("SELECT code_hash FROM codes WHERE email_hash=?", (key,)).fetchone()
        code = d.get("code")
        if not cur.rowcount or not isinstance(code, str) or not hmac.compare_digest(row["code_hash"], digest(email + code)):
            abort(401)
        db().execute("DELETE FROM codes WHERE email_hash=?", (key,))
        db().commit()
        return jsonify(email=email)

    @app.get("/api/facilities")
    def facilities():
        rows = db().execute("""
          SELECT f.*, (SELECT reason FROM reports r WHERE r.facility_id=f.id
                       AND r.status='confirmed' ORDER BY r.id DESC LIMIT 1) AS warning
          FROM facilities f ORDER BY f.area, f.name""").fetchall()
        return jsonify([dict(r) for r in rows])

    @app.post("/api/reports")
    def report():
        d = request.get_json(silent=True)
        if not isinstance(d, dict): abort(400)
        fid, reason, note = d.get("facility_id"), d.get("reason"), d.get("note", "")
        if type(fid) is not int or not isinstance(reason, str) or reason not in REASONS or not isinstance(note, str):
            abort(400)
        if not db().execute("SELECT 1 FROM facilities WHERE id=?", (fid,)).fetchone():
            abort(404)
        db().execute("INSERT INTO reports(facility_id,reason,note,created) VALUES(?,?,?,?)",
                     (fid, reason, note[:200], datetime.datetime.now().isoformat(timespec="seconds")))
        db().commit()
        return jsonify(status="pending"), 201

    def require_admin():
        token = os.environ.get("ADMIN_TOKEN", "")
        given = request.headers.get("X-Admin-Token", "")
        if not token or not hmac.compare_digest(token.encode(), given.encode()):
            abort(401)

    @app.get("/api/admin/reports")
    def list_reports():
        require_admin()
        rows = db().execute("""SELECT r.*, f.name FROM reports r JOIN facilities f
                               ON f.id=r.facility_id ORDER BY r.id DESC""").fetchall()
        return jsonify([dict(r) for r in rows])

    @app.patch("/api/admin/reports/<int:rid>")
    def review(rid):
        require_admin()
        d = request.get_json(silent=True)
        status = d.get("status") if isinstance(d, dict) else None
        if status not in ("confirmed", "dismissed"): abort(400)
        cur = db().execute("UPDATE reports SET status=? WHERE id=?", (status, rid))
        db().commit()
        if not cur.rowcount: abort(404)
        return jsonify(status=status)

    return app

if __name__ == "__main__":
    create_app().run(port=int(os.environ.get("PORT", 5000)))
