import os, tempfile, unittest
from app import create_app

class ApiTest(unittest.TestCase):
    def setUp(self):
        os.environ["ADMIN_TOKEN"] = "test-token"
        self.dir = tempfile.TemporaryDirectory()
        self.c = create_app(os.path.join(self.dir.name, "t.db")).test_client()

    def tearDown(self):
        self.dir.cleanup()

    def test_pages_and_listing(self):
        for p in ("/", "/admin", "/sw.js"):
            self.assertEqual(self.c.get(p).status_code, 200, p)
        self.assertEqual(len(self.c.get("/api/facilities").get_json()), 5)

    def test_report_is_reviewed_before_it_shows(self):
        r = self.c.post("/api/reports", json={"facility_id": 1, "reason": "Closed"})
        self.assertEqual(r.status_code, 201)
        warn = lambda: [f["warning"] for f in self.c.get("/api/facilities").get_json() if f["id"] == 1][0]
        self.assertIsNone(warn())
        h = {"X-Admin-Token": "test-token"}
        rid = self.c.get("/api/admin/reports", headers=h).get_json()[0]["id"]
        self.c.patch(f"/api/admin/reports/{rid}", json={"status": "confirmed"}, headers=h)
        self.assertEqual(warn(), "Closed")

    def test_email_sign_in(self):
        sent = {}
        self.c.application.config["SEND"] = lambda e, code: sent.update({e: code})
        post = lambda path, **body: self.c.post(path, json=body).status_code
        self.assertEqual(post("/api/auth/request", email="nope"), 400)
        self.assertEqual(post("/api/auth/request", email="a@example.com"), 200)
        self.assertEqual(post("/api/auth/request", email="a@example.com"), 429)
        code = sent["a@example.com"]
        wrong = "000000" if code != "000000" else "111111"
        self.assertEqual(post("/api/auth/verify", email="a@example.com", code=wrong), 401)
        self.assertEqual(post("/api/auth/verify", email="a@example.com", code=code), 200)
        self.assertEqual(post("/api/auth/verify", email="a@example.com", code=code), 401)

    def test_bad_input_and_access(self):
        for body in ([], {"facility_id": "1", "reason": "Closed"}, {"facility_id": 1, "reason": ["x"]}):
            self.assertEqual(self.c.post("/api/reports", json=body).status_code, 400)
        self.assertEqual(self.c.post("/api/reports", json={"facility_id": 99, "reason": "Closed"}).status_code, 404)
        self.assertEqual(self.c.get("/api/admin/reports").status_code, 401)

if __name__ == "__main__":
    unittest.main()
