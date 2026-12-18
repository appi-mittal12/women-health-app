"""Backend tests. They run against a real throw-away Postgres (via the `pgserver` package),
so the same SQL that runs on Supabase is exercised. Install once: pip install pgserver

    python3 test_app.py
"""
import os, time, uuid, tempfile, unittest
import jwt, psycopg

HERE = os.path.dirname(os.path.abspath(__file__))
URL, SECRET = "https://test.supabase.co", "test-secret-test-secret-test-secret-0123456789"
os.environ.update(SUPABASE_URL=URL, SUPABASE_ANON_KEY="anon-key", SUPABASE_JWT_SECRET=SECRET,
                  SUPABASE_SERVICE_ROLE_KEY="service-key")
os.environ.pop("PERIODEASE_ENV", None)
from app import create_app

def token(uid, email="a@example.com", admin=False, secret=SECRET, exp=3600, **extra):
    claims = {"sub": uid, "email": email, "role": "authenticated", "aud": "authenticated", "iss": URL + "/auth/v1",
              "exp": int(time.time()) + exp, "app_metadata": {"role": "admin"} if admin else {}}
    claims.update(extra)
    return jwt.encode(claims, secret, algorithm="HS256")

def bearer(t): return {"Authorization": "Bearer " + t}

class ApiTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import pgserver
        cls.tmp = tempfile.TemporaryDirectory()
        cls.pg = pgserver.get_server(os.path.join(cls.tmp.name, "pg"))
        cls.uri = cls.pg.get_uri()
        with psycopg.connect(cls.uri, autocommit=True) as con:
            # Stand-in for Supabase's own auth schema, which plain Postgres does not have.
            con.execute("CREATE SCHEMA IF NOT EXISTS auth; CREATE TABLE IF NOT EXISTS auth.users(id uuid PRIMARY KEY, email text)")
            for f in ("supabase/migrations/20261218000000_periodease_init.sql", "supabase/seed.sql"):
                con.execute(open(os.path.join(HERE, f)).read())

    @classmethod
    def tearDownClass(cls):
        cls.pg.cleanup()
        cls.tmp.cleanup()

    def setUp(self):
        with psycopg.connect(self.uri, autocommit=True) as con:
            con.execute("TRUNCATE reports, shares, user_data, auth.users RESTART IDENTITY CASCADE")
        self.app = create_app(self.uri)
        self.c = self.app.test_client()
        self.calls = []
        class R:  # fake reply from Supabase
            status_code = 200
        self.app.config["HTTP"] = lambda *a, **k: (self.calls.append((a, k)), R())[1]

    def user(self, **kw):
        uid = str(uuid.uuid4())
        with psycopg.connect(self.uri, autocommit=True) as con:
            con.execute("INSERT INTO auth.users(id,email) VALUES(%s,%s)", (uid, "a@example.com"))
        return uid, bearer(token(uid, **kw))

    def sql(self, q, *p):
        with psycopg.connect(self.uri, autocommit=True) as con:
            cur = con.execute(q, p)
            return cur.fetchall() if cur.description else []

    # ---- pages, places, reports ----
    def test_pages_and_listing(self):
        for p in ("/", "/admin", "/sw.js"):
            self.assertEqual(self.c.get(p).status_code, 200, p)
        self.assertEqual(len(self.c.get("/api/facilities").get_json()), 5)

    def test_config_is_public_and_has_no_secrets(self):
        d = self.c.get("/api/config").get_json()
        self.assertEqual(d, {"auth": True, "url": URL, "anon_key": "anon-key"})
        self.assertNotIn("service-key", self.c.get("/api/config").get_data(as_text=True))

    def test_report_is_reviewed_before_it_shows(self):
        self.assertEqual(self.c.post("/api/reports", json={"facility_id": 1, "reason": "Closed"}).status_code, 201)
        warn = lambda: [f["warning"] for f in self.c.get("/api/facilities").get_json() if f["id"] == 1][0]
        self.assertIsNone(warn())
        _, h = self.user(admin=True)
        rows = self.c.get("/api/admin/reports", headers=h).get_json()
        self.assertEqual(rows[0]["status"], "pending")
        self.assertTrue(rows[0]["created"].endswith("Z"))
        self.assertEqual(self.c.patch(f"/api/admin/reports/{rows[0]['id']}", json={"status": "confirmed"}, headers=h).status_code, 200)
        self.assertEqual(warn(), "Closed")
        self.assertEqual(self.c.patch("/api/admin/reports/999", json={"status": "confirmed"}, headers=h).status_code, 404)

    def test_bad_input(self):
        for body in ([], {"facility_id": "1", "reason": "Closed"}, {"facility_id": 1, "reason": ["x"]}):
            self.assertEqual(self.c.post("/api/reports", json=body).status_code, 400)
        self.assertEqual(self.c.post("/api/reports", json={"facility_id": 99, "reason": "Closed"}).status_code, 404)

    # ---- who may do what ----
    def test_admin_needs_an_admin_account(self):
        self.assertEqual(self.c.get("/api/admin/reports").status_code, 401)
        _, plain = self.user()
        self.assertEqual(self.c.get("/api/admin/reports", headers=plain).status_code, 403)
        _, admin = self.user(admin=True)
        self.assertEqual(self.c.get("/api/admin/reports", headers=admin).status_code, 200)

    def test_bad_tokens_are_refused(self):
        uid = str(uuid.uuid4())
        bad = {
            "wrong secret": token(uid, secret="another-secret-another-secret-another-secret-0"),
            "expired": token(uid, exp=-10),
            "wrong audience": token(uid, aud="other"),
            "wrong issuer": token(uid, iss="https://evil.example/auth/v1"),
            "anon role": token(uid, role="anon"),
            "not a uuid": token("not-a-uuid"),
            "garbage": "abc.def.ghi",
            "alg none": jwt.encode({"sub": uid, "role": "authenticated", "aud": "authenticated", "iss": URL + "/auth/v1",
                                    "exp": int(time.time()) + 99}, None, algorithm="none"),
        }
        for why, t in bad.items():
            self.assertEqual(self.c.get("/api/me/data", headers=bearer(t)).status_code, 401, why)
        self.assertEqual(self.c.get("/api/me/data", headers={"Authorization": token(uid)}).status_code, 401)

    # ---- encrypted backup ----
    def test_backup_roundtrip_and_conflicts(self):
        uid, h = self.user()
        self.assertEqual(self.c.get("/api/me/data").status_code, 401)
        self.assertEqual(self.c.get("/api/me/data", headers=h).status_code, 404)
        r = self.c.put("/api/me/data", json={"blob": "cipher-1", "version": 0}, headers=h)
        self.assertEqual((r.status_code, r.get_json()["version"]), (200, 1))
        got = self.c.get("/api/me/data", headers=h).get_json()
        self.assertEqual((got["blob"], got["version"]), ("cipher-1", 1))
        self.assertEqual(self.c.put("/api/me/data", json={"blob": "cipher-2", "version": 1}, headers=h).get_json()["version"], 2)
        # a device that missed the last save is told, and shown the current version
        r = self.c.put("/api/me/data", json={"blob": "stale", "version": 1}, headers=h)
        self.assertEqual((r.status_code, r.get_json()["version"]), (409, 2))
        r = self.c.put("/api/me/data", json={"blob": "again", "version": 0}, headers=h)
        self.assertEqual((r.status_code, r.get_json()["version"]), (409, 2))
        self.assertEqual(self.c.get("/api/me/data", headers=h).get_json()["blob"], "cipher-2")

    def test_backup_validation_and_size_limit(self):
        _, h = self.user()
        for body in ({}, {"blob": "x"}, {"blob": "", "version": 0}, {"blob": 5, "version": 0},
                     {"blob": "x", "version": "0"}, {"blob": "x", "version": -1}, {"blob": "x", "version": True}):
            self.assertEqual(self.c.put("/api/me/data", json=body, headers=h).status_code, 400, body)
        self.assertEqual(self.c.put("/api/me/data", json={"blob": "x" * 100_000, "version": 0}, headers=h).status_code, 200)
        self.assertEqual(self.c.put("/api/me/data", json={"blob": "x" * 500_000, "version": 1}, headers=h).status_code, 413)
        # other routes keep the small limit
        self.assertEqual(self.c.post("/api/reports", json={"facility_id": 1, "reason": "Closed", "note": "x" * 5000}).status_code, 413)

    def test_people_cannot_see_each_others_backup(self):
        _, a = self.user(); _, b = self.user()
        self.c.put("/api/me/data", json={"blob": "mine", "version": 0}, headers=a)
        self.assertEqual(self.c.get("/api/me/data", headers=b).status_code, 404)
        self.assertEqual(self.c.put("/api/me/data", json={"blob": "theirs", "version": 0}, headers=b).status_code, 200)
        self.assertEqual(self.c.get("/api/me/data", headers=a).get_json()["blob"], "mine")

    def test_delete_account_removes_everything_and_asks_supabase(self):
        uid, h = self.user()
        self.c.put("/api/me/data", json={"blob": "b", "version": 0}, headers=h)
        mine = self.c.post("/api/share", json={"next": "2026-02-01"}, headers=h).get_json()
        anon = self.c.post("/api/share", json={"next": "2026-02-02"}).get_json()
        self.assertEqual(self.c.delete("/api/me").status_code, 401)
        self.assertEqual(self.c.delete("/api/me", headers=h).get_json(), {"deleted": True, "account": True})
        self.assertEqual(self.sql("SELECT count(*) FROM user_data WHERE user_id=%s", uid)[0][0], 0)
        self.assertEqual(self.c.get(mine["url"]).status_code, 404)
        self.assertEqual(self.c.get(anon["url"]).status_code, 200)       # someone else's link is untouched
        (method, url), kw = self.calls[0][0][:2], self.calls[0][1]
        self.assertEqual((method, url), ("DELETE", f"{URL}/auth/v1/admin/users/{uid}"))
        self.assertEqual(kw["headers"]["Authorization"], "Bearer service-key")

    def test_delete_account_reports_supabase_failure(self):
        _, h = self.user()
        class R: status_code = 500
        self.app.config["HTTP"] = lambda *a, **k: R()
        self.assertEqual(self.c.delete("/api/me", headers=h).status_code, 502)

    # ---- library, calculators, sharing ----
    def test_library_and_search(self):
        d = self.c.get("/api/articles").get_json()
        self.assertGreaterEqual(len(d["articles"]), 10)
        self.assertEqual(self.c.get("/api/articles/why-is-my-period-late").status_code, 200)
        self.assertEqual(self.c.get("/api/articles/nope").status_code, 404)
        self.assertTrue(self.c.get("/api/articles?q=cramps&cat=Wellbeing").get_json()["articles"])

    def test_calculators(self):
        self.assertEqual(self.c.get("/api/calc/due?lmp=2026-01-01").get_json()["due"], "2026-10-08")
        self.assertEqual(self.c.get("/api/calc/ovulation?last=2026-01-01").get_json()["ovulation"], "2026-01-15")
        p = self.c.get("/api/calc/period?last=2026-01-01&cycle=30&length=4").get_json()["periods"]
        self.assertEqual((p[0]["start"], p[0]["end"]), ("2026-01-31", "2026-02-03"))
        self.assertEqual(self.c.get("/api/calc/due?lmp=nonsense").status_code, 400)
        self.assertEqual(self.c.get("/api/calc/period?last=2026-01-01&cycle=5").status_code, 400)

    def test_partner_share_can_be_revoked_and_escapes_html(self):
        r = self.c.post("/api/share", json={"name": "<script>x</script>", "next": "2026-02-01"}).get_json()
        page = self.c.get(r["url"])
        self.assertEqual(page.status_code, 200)
        self.assertNotIn(b"<script>x", page.data)
        self.assertEqual(self.c.get("/api/share/" + r["token"]).get_json()["next"], "2026-02-01")
        self.assertEqual(self.c.delete("/api/share/" + r["token"], headers={"X-Revoke-Key": "wrong"}).status_code, 403)
        self.assertEqual(self.c.delete("/api/share/" + r["token"], headers={"X-Revoke-Key": r["revoke_key"]}).status_code, 200)
        self.assertEqual(self.c.get(r["url"]).status_code, 404)
        self.assertEqual(self.c.post("/api/share", json={"name": "A"}).status_code, 400)
        self.assertEqual(self.c.post("/api/share", json={"next": "not-a-date"}).status_code, 400)

    def test_share_links_expire_after_30_days(self):
        r = self.c.post("/api/share", json={"next": "2026-02-01"}).get_json()
        self.sql("UPDATE shares SET created = now() - interval '31 days' WHERE token=%s", r["token"])
        self.assertEqual(self.c.get(r["url"]).status_code, 404)

    def test_asymmetric_signing_keys_work(self):
        """Newer Supabase projects sign tokens with ES256 and publish the public key as a JWKS."""
        from cryptography.hazmat.primitives.asymmetric import ec
        from unittest import mock
        key = ec.generate_private_key(ec.SECP256R1())
        uid, _ = self.user()
        claims = {"sub": uid, "role": "authenticated", "aud": "authenticated", "iss": URL + "/auth/v1", "exp": int(time.time()) + 99}
        good = jwt.encode(claims, key, algorithm="ES256", headers={"kid": "k1"})
        other = jwt.encode(claims, ec.generate_private_key(ec.SECP256R1()), algorithm="ES256", headers={"kid": "k1"})
        fake = mock.Mock(key=key.public_key())
        with mock.patch.object(jwt.PyJWKClient, "get_signing_key_from_jwt", return_value=fake):
            self.assertEqual(self.c.get("/api/me/data", headers=bearer(good)).status_code, 404)    # signed in, no backup yet
            self.assertEqual(self.c.get("/api/me/data", headers=bearer(other)).status_code, 401)   # wrong key

    def test_security_headers_and_health(self):
        self.assertEqual(self.c.get("/healthz").get_json(), {"ok": True})
        h = self.c.get("/").headers
        self.assertEqual(h["X-Content-Type-Options"], "nosniff")
        self.assertEqual(h["X-Frame-Options"], "SAMEORIGIN")

    def test_production_refuses_to_start_without_supabase_settings(self):
        keys = ("PERIODEASE_ENV", "DATABASE_URL", "SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY")
        old = {k: os.environ.get(k) for k in keys}
        try:
            os.environ["PERIODEASE_ENV"] = "production"
            for k in keys[1:]: os.environ.pop(k, None)
            with self.assertRaises(RuntimeError): create_app()
            os.environ.update(DATABASE_URL=self.uri, SUPABASE_URL=URL, SUPABASE_ANON_KEY="a")
            with self.assertRaises(RuntimeError): create_app()       # service role key still missing
            os.environ["SUPABASE_SERVICE_ROLE_KEY"] = "s"
            create_app()
        finally:
            for k, v in old.items():
                os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v)

if __name__ == "__main__":
    unittest.main()
