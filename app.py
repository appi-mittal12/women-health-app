"""Thali backend: phone OTP login, per-user records in SQLite, SMS reminders.

Run locally:   SMS_PROVIDER=console DEV_SHOW_OTP=1 python app.py
Production:    gunicorn app:app   (see README.md)
"""
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import time
from functools import wraps

import requests
from flask import Flask, g, jsonify, request, send_from_directory, session

APP_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.environ.get("DB_PATH", os.path.join(APP_DIR, "thali.db"))
OTP_TTL = 300            # seconds a code stays valid
OTP_MAX_TRIES = 5        # wrong guesses before the code is burnt
OTP_PER_PHONE = 3        # codes per phone per 10 minutes
OTP_PER_IP = 10          # codes per IP per 10 minutes
MAX_DOC_BYTES = 20_000
MAX_DOCS_PER_USER = 2_000

app = Flask(__name__, static_folder="static", static_url_path="/static")
app.secret_key = os.environ.get("SECRET_KEY") or secrets.token_hex(32)
app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=os.environ.get("COOKIE_SECURE", "1") == "1",
    PERMANENT_SESSION_LIFETIME=60 * 60 * 24 * 30,
    MAX_CONTENT_LENGTH=64 * 1024,
)

SCHEMA = """
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT UNIQUE NOT NULL,
  created_at INTEGER NOT NULL,
  reminders INTEGER NOT NULL DEFAULT 0,
  reminder_hour INTEGER NOT NULL DEFAULT 20,
  last_reminder TEXT
);
CREATE TABLE IF NOT EXISTS otps(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL,
  ip TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  used INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS docs(
  user_id INTEGER NOT NULL,
  id TEXT NOT NULL,
  body TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(user_id, id),
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);
"""


def db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys=ON")
    return g.db


@app.teardown_appcontext
def close_db(_exc):
    d = g.pop("db", None)
    if d is not None:
        d.close()


def init_db():
    con = sqlite3.connect(DB_PATH)
    con.executescript(SCHEMA)
    con.commit()
    con.close()


# ---------- helpers ----------
def normalize_phone(raw):
    """Return +91XXXXXXXXXX for a valid Indian mobile number, else None."""
    s = re.sub(r"[\s-]", "", str(raw or ""))
    s = re.sub(r"^(\+91|91|0)(?=\d{10}$)", "", s)
    return "+91" + s if re.fullmatch(r"[6-9]\d{9}", s) else None


def hash_code(phone, code):
    key = app.secret_key.encode() if isinstance(app.secret_key, str) else app.secret_key
    return hmac.new(key, f"{phone}:{code}".encode(), hashlib.sha256).hexdigest()


def client_ip():
    return (request.headers.get("X-Forwarded-For", request.remote_addr) or "?").split(",")[-1].strip()


def need_login(fn):
    @wraps(fn)
    def wrapper(*a, **kw):
        if not session.get("uid"):
            return jsonify(error="login_required"), 401
        if request.method != "GET" and request.headers.get("X-Requested-With") != "thali":
            return jsonify(error="bad_request"), 400
        return fn(*a, **kw)
    return wrapper


# ---------- SMS ----------
def send_sms(phone, text, otp=False):
    """Send via the provider named in SMS_PROVIDER: msg91, twilio or console."""
    provider = os.environ.get("SMS_PROVIDER", "console")
    if provider == "console":
        print(f"[SMS to {phone}] {text}", flush=True)
        return True
    try:
        if provider == "msg91":
            # MSG91 Flow API. Needs a DLT-approved template with one variable named VAR1.
            r = requests.post(
                "https://control.msg91.com/api/v5/flow/",
                headers={"authkey": os.environ["MSG91_AUTHKEY"], "content-type": "application/json"},
                json={
                    "template_id": os.environ["MSG91_OTP_TEMPLATE" if otp else "MSG91_REMINDER_TEMPLATE"],
                    "short_url": "0",
                    "recipients": [{"mobiles": phone.lstrip("+"), "VAR1": text}],
                },
                timeout=10,
            )
            return r.ok
        if provider == "twilio":
            sid, tok = os.environ["TWILIO_SID"], os.environ["TWILIO_TOKEN"]
            r = requests.post(
                f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json",
                auth=(sid, tok),
                data={"To": phone, "From": os.environ["TWILIO_FROM"], "Body": text},
                timeout=10,
            )
            return r.ok
    except (requests.RequestException, KeyError) as exc:
        print("SMS error:", exc, flush=True)
    return False


# ---------- auth ----------
@app.post("/api/otp/request")
def otp_request():
    if request.headers.get("X-Requested-With") != "thali":
        return jsonify(error="bad_request"), 400
    phone = normalize_phone((request.get_json(silent=True) or {}).get("phone"))
    if not phone:
        return jsonify(error="bad_phone", message="Enter a 10-digit Indian mobile number."), 400
    now, ip, con = int(time.time()), client_ip(), db()
    n_phone = con.execute("SELECT COUNT(*) FROM otps WHERE phone=? AND created_at>?", (phone, now - 600)).fetchone()[0]
    n_ip = con.execute("SELECT COUNT(*) FROM otps WHERE ip=? AND created_at>?", (ip, now - 600)).fetchone()[0]
    if n_phone >= OTP_PER_PHONE or n_ip >= OTP_PER_IP:
        return jsonify(error="rate_limited", message="Too many codes requested. Try again in a few minutes."), 429
    code = f"{secrets.randbelow(1_000_000):06d}"
    con.execute(
        "INSERT INTO otps(phone,ip,code_hash,expires_at,created_at) VALUES(?,?,?,?,?)",
        (phone, ip, hash_code(phone, code), now + OTP_TTL, now),
    )
    con.commit()
    sent = send_sms(phone, f"{code} is your Thali login code. It is valid for 5 minutes. Do not share it.", otp=True)
    if not sent:
        return jsonify(error="sms_failed", message="We could not send the SMS. Please try again."), 502
    out = {"ok": True, "ttl": OTP_TTL}
    if os.environ.get("DEV_SHOW_OTP") == "1":
        out["dev_otp"] = code  # test mode only, never set DEV_SHOW_OTP in production
    return jsonify(out)


@app.post("/api/otp/verify")
def otp_verify():
    if request.headers.get("X-Requested-With") != "thali":
        return jsonify(error="bad_request"), 400
    body = request.get_json(silent=True) or {}
    phone = normalize_phone(body.get("phone"))
    code = re.sub(r"\D", "", str(body.get("code") or ""))
    if not phone or len(code) != 6:
        return jsonify(error="bad_code", message="Enter the 6-digit code."), 400
    con, now = db(), int(time.time())
    row = con.execute(
        "SELECT * FROM otps WHERE phone=? AND used=0 AND expires_at>? ORDER BY id DESC LIMIT 1", (phone, now)
    ).fetchone()
    if not row or row["tries"] >= OTP_MAX_TRIES:
        return jsonify(error="expired", message="That code has expired. Request a new one."), 400
    if not hmac.compare_digest(row["code_hash"], hash_code(phone, code)):
        con.execute("UPDATE otps SET tries=tries+1 WHERE id=?", (row["id"],))
        con.commit()
        return jsonify(error="wrong_code", message="That code is not right."), 400
    con.execute("UPDATE otps SET used=1 WHERE id=?", (row["id"],))
    u = con.execute("SELECT id FROM users WHERE phone=?", (phone,)).fetchone()
    if u:
        uid, new = u["id"], False
    else:
        uid = con.execute("INSERT INTO users(phone,created_at) VALUES(?,?)", (phone, now)).lastrowid
        new = True
    con.commit()
    session.clear()
    session.permanent = True
    session["uid"] = uid
    return jsonify(ok=True, new=new)


@app.get("/api/me")
@need_login
def me():
    u = db().execute("SELECT phone,reminders,reminder_hour FROM users WHERE id=?", (session["uid"],)).fetchone()
    if not u:
        session.clear()
        return jsonify(error="login_required"), 401
    return jsonify(phone=u["phone"], reminders=bool(u["reminders"]), reminder_hour=u["reminder_hour"])


@app.post("/api/logout")
@need_login
def logout():
    session.clear()
    return jsonify(ok=True)


@app.post("/api/reminders")
@need_login
def set_reminders():
    b = request.get_json(silent=True) or {}
    on = 1 if b.get("on") else 0
    hour = b.get("hour", 20)
    if not isinstance(hour, int) or not 6 <= hour <= 22:
        return jsonify(error="bad_hour", message="Choose a time between 6 am and 10 pm."), 400
    db().execute("UPDATE users SET reminders=?, reminder_hour=? WHERE id=?", (on, hour, session["uid"]))
    db().commit()
    return jsonify(ok=True)


@app.delete("/api/account")
@need_login
def delete_account():
    db().execute("DELETE FROM users WHERE id=?", (session["uid"],))
    db().commit()
    session.clear()
    return jsonify(ok=True)


# ---------- per-user records ----------
DOC_ID = re.compile(r"^(profile|m_[A-Za-z0-9]{4,24}|c_\d{4}-\d{2}-\d{2})$")
KINDS = {"profile", "meal", "checkin"}


@app.get("/api/docs")
@need_login
def docs_list():
    rows = db().execute("SELECT id,body,updated_at FROM docs WHERE user_id=? ORDER BY id", (session["uid"],)).fetchall()
    return jsonify(docs=[{"id": r["id"], "data": json.loads(r["body"]), "updated_at": r["updated_at"]} for r in rows])


@app.put("/api/docs/<doc_id>")
@need_login
def docs_put(doc_id):
    if not DOC_ID.match(doc_id):
        return jsonify(error="bad_id"), 400
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or data.get("kind") not in KINDS:
        return jsonify(error="bad_doc"), 400
    if (doc_id == "profile") != (data["kind"] == "profile"):
        return jsonify(error="bad_doc"), 400
    raw = json.dumps(data, separators=(",", ":"))
    if len(raw) > MAX_DOC_BYTES:
        return jsonify(error="too_large"), 413
    con, uid = db(), session["uid"]
    n = con.execute("SELECT COUNT(*) FROM docs WHERE user_id=?", (uid,)).fetchone()[0]
    exists = con.execute("SELECT 1 FROM docs WHERE user_id=? AND id=?", (uid, doc_id)).fetchone()
    if not exists and n >= MAX_DOCS_PER_USER:
        return jsonify(error="quota"), 413
    con.execute(
        "INSERT INTO docs(user_id,id,body,updated_at) VALUES(?,?,?,?) "
        "ON CONFLICT(user_id,id) DO UPDATE SET body=excluded.body, updated_at=excluded.updated_at",
        (uid, doc_id, raw, int(time.time())),
    )
    con.commit()
    return jsonify(ok=True)


@app.delete("/api/docs/<doc_id>")
@need_login
def docs_delete(doc_id):
    if not DOC_ID.match(doc_id):
        return jsonify(error="bad_id"), 400
    db().execute("DELETE FROM docs WHERE user_id=? AND id=?", (session["uid"], doc_id))
    db().commit()
    return jsonify(ok=True)


# ---------- pages ----------
@app.get("/")
def index():
    return send_from_directory(os.path.join(APP_DIR, "static"), "index.html")


@app.get("/healthz")
def healthz():
    return "ok"


init_db()

if __name__ == "__main__":
    app.run(debug=os.environ.get("FLASK_DEBUG") == "1", port=int(os.environ.get("PORT", 5000)))
