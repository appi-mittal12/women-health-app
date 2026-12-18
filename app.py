"""PeriodEase backend (Flask + Supabase).

Supabase provides two things: email-code sign-in (Supabase Auth) and the Postgres database.
The phone talks to Supabase Auth directly to sign in, then sends the access token it gets
to this API, which checks the token and connects to Postgres.

The server holds only shared data (places, reports about them, partner links) and one
ENCRYPTED backup blob per signed-in person. Plans, notes and cycle logs are encrypted on the
phone with a passphrase the server never sees (see user_data below).
"""
import os, re, hmac, uuid, datetime, hashlib, secrets
from html import escape
import jwt, requests
# psycopg is imported lazily (see db() and the share route) so the app still starts on machines
# where Windows Application Control blocks its DLL. Pages that need the database will then fail, the UI will not.
from flask import Flask, g, jsonify, request, send_from_directory, abort, Response
from articles import ARTICLES, CATS
import calc

try:  # optional: read a local .env file when running on your own computer
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

REASONS = {"Closed", "Unavailable", "Unclean", "Other"}
MAX_BLOB = 400_000          # characters of ciphertext per person
ISO_UTC = "YYYY-MM-DD\"T\"HH24:MI:SS\"Z\""

def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()

def create_app(database_url=None):
    app = Flask(__name__, static_folder="static", static_url_path="")
    production = os.environ.get("PERIODEASE_ENV") == "production"
    env = os.environ.get
    app.config.update(
        DB=database_url or env("DATABASE_URL", ""),
        SUPABASE_URL=env("SUPABASE_URL", "").rstrip("/"),
        SUPABASE_ANON_KEY=env("SUPABASE_ANON_KEY", ""),
        SUPABASE_SERVICE_ROLE_KEY=env("SUPABASE_SERVICE_ROLE_KEY", ""),
        SUPABASE_JWT_SECRET=env("SUPABASE_JWT_SECRET", ""),   # only for projects still on the legacy HS256 secret
        MAX_CONTENT_LENGTH=4096,
        HTTP=requests.request,                                  # replaced in tests
    )
    if production:
        need = ["DATABASE_URL", "SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"]
        missing = [k for k in need if not env(k)]
        if missing:
            raise RuntimeError("Set " + ", ".join(missing) + " (see .env.example).")
    sb = app.config["SUPABASE_URL"]
    jwks = jwt.PyJWKClient(sb + "/auth/v1/.well-known/jwks.json", cache_keys=True) if sb else None

    # ---------- database (Supabase Postgres) ----------
    def db():
        if "db" not in g:
            import psycopg
            from psycopg.rows import dict_row
            if not app.config["DB"]:
                raise RuntimeError("DATABASE_URL is not set.")
            # prepare_threshold=None: Supabase's transaction pooler does not support prepared statements.
            g.db = psycopg.connect(app.config["DB"], row_factory=dict_row, prepare_threshold=None, connect_timeout=10)
        return g.db

    @app.teardown_appcontext
    def close(_):
        con = g.pop("db", None)
        if con: con.close()

    @app.after_request
    def headers(resp):
        resp.headers.setdefault("X-Content-Type-Options", "nosniff")
        resp.headers.setdefault("Referrer-Policy", "no-referrer")
        resp.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        resp.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        if production: resp.headers.setdefault("Strict-Transport-Security", "max-age=31536000")
        if request.path in ("/", "/sw.js", "/admin") or request.path.startswith("/api/"):
            resp.headers["Cache-Control"] = "no-cache"
        return resp

    # ---------- sign-in: verify Supabase access tokens ----------
    def claims_for(token):
        """Return the verified claims of a Supabase access token, or None."""
        try:
            alg = jwt.get_unverified_header(token).get("alg")
            if alg == "HS256":                      # legacy projects: shared JWT secret
                key = app.config["SUPABASE_JWT_SECRET"]
                if not key: return None
            elif alg in ("ES256", "RS256") and jwks:  # current projects: public signing keys
                key = jwks.get_signing_key_from_jwt(token).key
            else:
                return None
            return jwt.decode(token, key, algorithms=[alg], audience="authenticated",
                              issuer=sb + "/auth/v1", options={"require": ["exp", "sub"]})
        except Exception:
            return None

    def current_user():
        h = request.headers.get("Authorization", "")
        if not h.startswith("Bearer "): return None
        c = claims_for(h[7:].strip())
        if not c or c.get("role") != "authenticated": return None
        try: uuid.UUID(c["sub"])
        except ValueError: return None
        # app_metadata can only be changed with the service role key, never by the user.
        return {"id": c["sub"], "email": c.get("email"), "admin": (c.get("app_metadata") or {}).get("role") == "admin"}

    def require_user():
        u = current_user()
        if not u: abort(401)
        return u

    def require_admin():
        u = require_user()
        if not u["admin"]: abort(403)
        return u

    # ---------- pages ----------
    @app.get("/healthz")
    def healthz():
        db().execute("SELECT 1")
        return jsonify(ok=True)

    @app.get("/")
    def home():
        return send_from_directory(app.static_folder, "index.html")

    @app.get("/admin")
    def admin_page():
        return send_from_directory(app.static_folder, "admin.html")

    @app.get("/api/config")
    def config():
        """Public values the browser needs to sign in with Supabase (the anon key is meant to be public)."""
        on = bool(sb and app.config["SUPABASE_ANON_KEY"])
        return jsonify(auth=on, url=sb if on else "", anon_key=app.config["SUPABASE_ANON_KEY"] if on else "")

    # ---------- places and reports ----------
    @app.get("/api/facilities")
    def facilities():
        rows = db().execute("""
          SELECT f.*, (SELECT reason FROM reports r WHERE r.facility_id=f.id
                       AND r.status='confirmed' ORDER BY r.id DESC LIMIT 1) AS warning
          FROM facilities f ORDER BY f.area, f.name""").fetchall()
        return jsonify(rows)

    @app.post("/api/reports")
    def report():
        d = request.get_json(silent=True)
        if not isinstance(d, dict): abort(400)
        fid, reason, note = d.get("facility_id"), d.get("reason"), d.get("note", "")
        if type(fid) is not int or not isinstance(reason, str) or reason not in REASONS or not isinstance(note, str):
            abort(400)
        if not db().execute("SELECT 1 FROM facilities WHERE id=%s", (fid,)).fetchone():
            abort(404)
        db().execute("INSERT INTO reports(facility_id,reason,note) VALUES(%s,%s,%s)", (fid, reason, note[:200]))
        db().commit()
        return jsonify(status="pending"), 201

    @app.get("/api/admin/reports")
    def list_reports():
        require_admin()
        rows = db().execute(f"""SELECT r.id, r.facility_id, r.reason, r.note, r.status,
                                 to_char(r.created AT TIME ZONE 'UTC', '{ISO_UTC}') AS created, f.name
                               FROM reports r JOIN facilities f ON f.id=r.facility_id ORDER BY r.id DESC""").fetchall()
        return jsonify(rows)

    @app.patch("/api/admin/reports/<int:rid>")
    def review(rid):
        require_admin()
        d = request.get_json(silent=True)
        status = d.get("status") if isinstance(d, dict) else None
        if status not in ("confirmed", "dismissed"): abort(400)
        cur = db().execute("UPDATE reports SET status=%s WHERE id=%s", (status, rid))
        db().commit()
        if not cur.rowcount: abort(404)
        return jsonify(status=status)

    # ---------- health library ----------
    @app.get("/api/articles")
    def articles():
        q = (request.args.get("q") or "").lower().strip()[:60]
        cat = request.args.get("cat") or "All"
        out = [{k: a[k] for k in ("slug", "title", "cat", "mins", "summary")} for a in ARTICLES
               if (cat == "All" or a["cat"] == cat) and (not q or q in (a["title"] + a["summary"] + " ".join(a["body"])).lower())]
        return jsonify(categories=CATS, articles=out)

    @app.get("/api/articles/<slug>")
    def article(slug):
        for a in ARTICLES:
            if a["slug"] == slug: return jsonify(a)
        abort(404)

    # ---------- calculators ----------
    def need_date(name):
        v = request.args.get(name, "")
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", v): abort(400)
        try: datetime.date.fromisoformat(v)
        except ValueError: abort(400)
        return v

    def need_int(name, lo, hi, default):
        try: v = int(request.args.get(name, default))
        except ValueError: abort(400)
        if not lo <= v <= hi: abort(400)
        return v

    @app.get("/api/calc/period")
    def calc_period():
        return jsonify(periods=calc.period_dates(need_date("last"), need_int("cycle", 15, 60, 28), need_int("length", 1, 15, 5)))

    @app.get("/api/calc/ovulation")
    def calc_ov():
        return jsonify(calc.ovulation(need_date("last"), need_int("cycle", 15, 60, 28)))

    @app.get("/api/calc/due")
    def calc_due():
        return jsonify(due=calc.due_date(need_date("lmp"), need_int("cycle", 15, 60, 28)))

    # ---------- partner sharing: only what the person ticked, revocable ----------
    @app.post("/api/share")
    def share_create():
        d = request.get_json(silent=True)
        if not isinstance(d, dict): abort(400)
        name = str(d.get("name") or "")[:30]
        out = {"name": name}
        for k in ("next_from", "next_to", "next"):
            v = d.get(k)
            if v:
                if not isinstance(v, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", v): abort(400)
                try: datetime.date.fromisoformat(v)
                except ValueError: abort(400)
                out[k] = v
        if d.get("cycle_day") is not None:
            if not isinstance(d["cycle_day"], int) or not 1 <= d["cycle_day"] <= 90: abort(400)
            out["cycle_day"] = d["cycle_day"]
        if len(out) == 1: abort(400)
        u = current_user()
        token, key = secrets.token_urlsafe(9), secrets.token_urlsafe(16)
        db().execute("DELETE FROM shares WHERE created < now() - interval '30 days'")
        db().execute("INSERT INTO shares(token,payload,key_hash,user_id) VALUES(%s,%s,%s,%s)",
                     (token, __import__("psycopg.types.json", fromlist=["Jsonb"]).Jsonb(out), digest(key), u["id"] if u else None))
        db().commit()
        return jsonify(token=token, revoke_key=key, url="/p/" + token), 201

    def live_share(token):
        r = db().execute("""SELECT payload FROM shares WHERE token=%s AND NOT revoked
                            AND created > now() - interval '30 days'""", (token,)).fetchone()
        if not r: abort(404)
        return r["payload"]

    @app.get("/api/share/<token>")
    def share_get(token):
        return jsonify(live_share(token))

    @app.delete("/api/share/<token>")
    def share_revoke(token):
        r = db().execute("SELECT key_hash FROM shares WHERE token=%s", (token,)).fetchone()
        if not r: abort(404)
        if not hmac.compare_digest(r["key_hash"], digest(request.headers.get("X-Revoke-Key", ""))): abort(403)
        db().execute("UPDATE shares SET revoked=true WHERE token=%s", (token,))
        db().commit()
        return jsonify(revoked=True)

    @app.get("/p/<token>")
    def share_page(token):
        d = live_share(token)
        who = escape(d.get("name") or "Your partner")
        rows = ""
        if d.get("next"): rows += "<p>Next period expected around <b>%s</b>%s.</p>" % (escape(d["next"]), (" (between %s and %s)" % (escape(d["next_from"]), escape(d["next_to"]))) if d.get("next_from") else "")
        if d.get("cycle_day"): rows += "<p>Today is cycle day <b>%d</b>.</p>" % d["cycle_day"]
        page = ("<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'><title>Shared from PeriodEase</title>"
                "<body style='font:18px/1.5 system-ui;max-width:420px;margin:40px auto;padding:0 20px;color:#2f2d73;background:#fde5f8'>"
                "<h1>%s shared this with you</h1>%s<p style='color:#6d6a9a;font-size:14px'>Estimates only. %s can stop sharing at any time. Link expires after 30 days.</p>") % (who, rows, who)
        return Response(page, mimetype="text/html")

    # ---------- encrypted backup for signed-in people ----------
    @app.get("/api/me/data")
    def data_get():
        u = require_user()
        r = db().execute(f"""SELECT blob, version, to_char(updated AT TIME ZONE 'UTC', '{ISO_UTC}') AS updated
                            FROM user_data WHERE user_id=%s""", (u["id"],)).fetchone()
        if not r: abort(404)
        return jsonify(r)

    @app.put("/api/me/data")
    def data_put():
        u = require_user()
        request.max_content_length = MAX_BLOB + 2048     # this one route takes a bigger body
        d = request.get_json(silent=True)
        if not isinstance(d, dict): abort(400)
        blob, ver = d.get("blob"), d.get("version")
        if not isinstance(blob, str) or not blob or len(blob) > MAX_BLOB or type(ver) is not int or ver < 0: abort(400)
        if ver == 0:   # first backup: only succeeds if there is none yet
            row = db().execute("INSERT INTO user_data(user_id,blob) VALUES(%s,%s) ON CONFLICT DO NOTHING RETURNING version",
                               (u["id"], blob)).fetchone()
        else:          # later backups: only if nobody else saved since this device last looked
            row = db().execute("""UPDATE user_data SET blob=%s, version=version+1, updated=now()
                                  WHERE user_id=%s AND version=%s RETURNING version""", (blob, u["id"], ver)).fetchone()
        db().commit()
        if row: return jsonify(version=row["version"])
        cur = db().execute("SELECT version FROM user_data WHERE user_id=%s", (u["id"],)).fetchone()
        return jsonify(error="conflict", version=cur["version"] if cur else 0), 409

    @app.delete("/api/me")
    def delete_me():
        """Delete the backup, partner links and the Supabase account itself."""
        u = require_user()
        db().execute("DELETE FROM user_data WHERE user_id=%s", (u["id"],))
        db().execute("DELETE FROM shares WHERE user_id=%s", (u["id"],))
        db().commit()
        key = app.config["SUPABASE_SERVICE_ROLE_KEY"]
        if not key: return jsonify(deleted=True, account=False)
        try:
            r = app.config["HTTP"]("DELETE", f"{sb}/auth/v1/admin/users/{u['id']}",
                                   headers={"apikey": key, "Authorization": "Bearer " + key}, timeout=10)
        except requests.RequestException:
            abort(502)
        if r.status_code not in (200, 204, 404): abort(502)
        return jsonify(deleted=True, account=True)

    return app

# Vercel (and gunicorn, via wsgi.py) look for this top-level name. It connects to the database only when a request arrives.
app = create_app()

if __name__ == "__main__":
    app.run(host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", 5000)))
