import os, sys, tempfile, pytest
os.environ.update(SMS_PROVIDER="console", DEV_SHOW_OTP="1", COOKIE_SECURE="0", SECRET_KEY="t", DB_PATH=tempfile.mktemp(suffix=".db"))
sys.path.insert(0, os.path.dirname(__file__))
import app as A
H={"X-Requested-With":"thali"}
@pytest.fixture
def c():
    A.init_db(); return A.app.test_client()
def login(c,phone="9876543210"):
    r=c.post("/api/otp/request",json={"phone":phone},headers={**H,"X-Forwarded-For":"10.0.0."+phone[-3:]}); code=r.get_json()["dev_otp"]
    return c.post("/api/otp/verify",json={"phone":phone,"code":code},headers=H)
def test_bad_phone(c): assert c.post("/api/otp/request",json={"phone":"12345"},headers=H).status_code==400
def test_csrf_header(c): assert c.post("/api/otp/request",json={"phone":"9876543210"}).status_code==400
def test_login_flow(c):
    assert c.get("/api/me").status_code==401
    r=login(c); assert r.status_code==200 and r.get_json()["new"]
    assert c.get("/api/me").get_json()["phone"]=="+919876543210"
def test_wrong_code_and_burn(c):
    c.post("/api/otp/request",json={"phone":"9111111111"},headers=H)
    for _ in range(5): assert c.post("/api/otp/verify",json={"phone":"9111111111","code":"000000"},headers=H).status_code==400
    r=c.post("/api/otp/verify",json={"phone":"9111111111","code":"000000"},headers=H); assert r.get_json()["error"]=="expired"
def test_code_single_use(c):
    r=c.post("/api/otp/request",json={"phone":"9222222222"},headers=H); code=r.get_json()["dev_otp"]
    assert c.post("/api/otp/verify",json={"phone":"9222222222","code":code},headers=H).status_code==200
    assert c.post("/api/otp/verify",json={"phone":"9222222222","code":code},headers=H).status_code==400
def test_rate_limit(c):
    codes=[c.post("/api/otp/request",json={"phone":"9333333333"},headers=H).status_code for _ in range(4)]
    assert codes==[200,200,200,429]
def test_docs_private_per_user(c):
    login(c,"9444444444")
    assert c.put("/api/docs/profile",json={"kind":"profile","name":"A"},headers=H).status_code==200
    c.put("/api/docs/m_abcd1234",json={"kind":"meal","date":"2026-12-15"},headers=H)
    assert len(c.get("/api/docs").get_json()["docs"])==2
    c2=A.app.test_client(); login(c2,"9555555555")
    assert c2.get("/api/docs").get_json()["docs"]==[]
    assert c2.delete("/api/docs/profile",headers=H).status_code==200
    assert len(c.get("/api/docs").get_json()["docs"])==2
def test_doc_validation(c):
    login(c,"9666666666")
    assert c.put("/api/docs/evil",json={"kind":"meal"},headers=H).status_code==400
    assert c.put("/api/docs/m_abcd1234",json={"kind":"x"},headers=H).status_code==400
    assert c.put("/api/docs/profile",json={"kind":"meal"},headers=H).status_code==400
    assert c.put("/api/docs/m_abcd1234",json={"kind":"meal","x":"a"*30000},headers=H).status_code==413
    assert c.put("/api/docs/m_abcd1234",json={"kind":"meal"}).status_code==400
def test_logout_and_delete(c):
    login(c,"9777777777"); c.put("/api/docs/profile",json={"kind":"profile"},headers=H)
    assert c.post("/api/logout",headers=H).status_code==200 and c.get("/api/me").status_code==401
    login(c,"9777777777"); assert c.delete("/api/account",headers=H).status_code==200
    r=login(c,"9777777777"); assert r.get_json()["new"]
    assert c.get("/api/docs").get_json()["docs"]==[]
def test_reminders(c, capsys):
    import reminders, datetime as dt
    login(c,"9888888888"); c.post("/api/reminders",json={"on":True,"hour":20},headers=H)
    assert c.post("/api/reminders",json={"on":True,"hour":3},headers=H).status_code==400
    now=dt.datetime(2026,12,15,20,5,tzinfo=reminders.IST)
    assert reminders.run(now)==1 and reminders.run(now)==0
    capsys.readouterr()
    c.put("/api/docs/m_abcd1234",json={"kind":"meal","date":"2026-12-16"},headers=H)
    assert reminders.run(dt.datetime(2026,12,16,20,5,tzinfo=reminders.IST))==0
