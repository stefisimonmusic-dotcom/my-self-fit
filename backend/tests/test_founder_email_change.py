# Founder account: verified email change (GET /api/admin/founder, POST /api/admin/founder/email/start|confirm)
# Runs sequentially and RESTORES the founder (admin@projectself.app / Admin@12345) at the end.
import hashlib
import os
import subprocess
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import requests
from pymongo import MongoClient


def _env(path, key):
    for line in open(path):
        if line.startswith(key + "="):
            return line.split("=", 1)[1].strip().strip('"')


BASE_URL = (os.environ.get("EXPO_BACKEND_URL") or _env("/app/frontend/.env", "EXPO_PUBLIC_BACKEND_URL")).rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(_env("/app/backend/.env", "MONGO_URL"))[_env("/app/backend/.env", "DB_NAME")]

ADMIN_EMAIL, ADMIN_PW = "admin@projectself.app", "Admin@12345"
DEMO_EMAIL, DEMO_PW = "demo@projectself.app", "Demo@12345"
NEW_EMAIL = f"founder_test_{uuid.uuid4().hex[:8]}@example.com"
NEW_PW = "NewFounder2026"
S = {}


def iso(d):
    return d.astimezone(timezone.utc).isoformat()


def login(email, pw):
    return requests.post(f"{API}/auth/login", json={"email": email, "password": pw}, timeout=30)


def h(tok):
    return {"Authorization": f"Bearer {tok}"}


def admin_doc():
    return mdb.users.find_one({"_id": S["admin_oid"]})


def plant_code(new_email, code="123456"):
    mdb.users.update_one({"_id": S["admin_oid"]}, {"$set": {"email_change": {
        "new_email": new_email, "code_hash": hashlib.sha256(code.encode()).hexdigest(),
        "expires": iso(datetime.now(timezone.utc) + timedelta(minutes=15)), "attempts": 0,
        "sent_at": iso(datetime.now(timezone.utc) - timedelta(minutes=5))}}})


def test_00_setup():
    r = login(ADMIN_EMAIL, ADMIN_PW)
    assert r.status_code == 200, r.text
    S["admin_tok"] = r.json()["token"]
    S["admin_id"] = r.json()["user"]["id"]
    from bson import ObjectId
    S["admin_oid"] = ObjectId(S["admin_id"])
    r = login(DEMO_EMAIL, DEMO_PW)
    assert r.status_code == 200, r.text
    S["demo_tok"] = r.json()["token"]
    mdb.users.update_one({"_id": S["admin_oid"]}, {"$unset": {"email_change": ""}})


# --- Access control
def test_01_no_token_401():
    assert requests.get(f"{API}/admin/founder", timeout=30).status_code == 401
    assert requests.post(f"{API}/admin/founder/email/start", json={"new_email": NEW_EMAIL, "current_password": "x"}, timeout=30).status_code == 401
    assert requests.post(f"{API}/admin/founder/email/confirm", json={"code": "123456", "new_password": NEW_PW}, timeout=30).status_code == 401


def test_02_demo_403():
    t = h(S["demo_tok"])
    assert requests.get(f"{API}/admin/founder", headers=t, timeout=30).status_code == 403
    assert requests.post(f"{API}/admin/founder/email/start", headers=t, json={"new_email": NEW_EMAIL, "current_password": DEMO_PW}, timeout=30).status_code == 403
    assert requests.post(f"{API}/admin/founder/email/confirm", headers=t, json={"code": "123456", "new_password": NEW_PW}, timeout=30).status_code == 403


def test_03_founder_info():
    r = requests.get(f"{API}/admin/founder", headers=h(S["admin_tok"]), timeout=30)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["is_founder"] is True and d["email"] == ADMIN_EMAIL and d["moved"] is False and d["pending_email"] is None


# --- start
def test_04_start_wrong_password():
    r = requests.post(f"{API}/admin/founder/email/start", headers=h(S["admin_tok"]), json={"new_email": NEW_EMAIL, "current_password": "Wrong@999"}, timeout=30)
    assert r.status_code == 401, r.text


def test_05_start_existing_email_409():
    r = requests.post(f"{API}/admin/founder/email/start", headers=h(S["admin_tok"]), json={"new_email": DEMO_EMAIL, "current_password": ADMIN_PW}, timeout=30)
    assert r.status_code == 409, r.text


def test_06_start_same_email_422():
    r = requests.post(f"{API}/admin/founder/email/start", headers=h(S["admin_tok"]), json={"new_email": ADMIN_EMAIL.upper(), "current_password": ADMIN_PW}, timeout=30)
    assert r.status_code == 422, r.text


def test_07_start_valid():
    r = requests.post(f"{API}/admin/founder/email/start", headers=h(S["admin_tok"]), json={"new_email": NEW_EMAIL, "current_password": ADMIN_PW}, timeout=60)
    S["start_status"] = r.status_code
    print("start status", r.status_code, r.text)
    assert r.status_code in (200, 502), r.text
    ch = admin_doc().get("email_change")
    if r.status_code == 200:
        assert r.json()["sent_to"] == NEW_EMAIL
        assert ch and ch["new_email"] == NEW_EMAIL and len(ch["code_hash"]) == 64 and ch["attempts"] == 0
        g = requests.get(f"{API}/admin/founder", headers=h(S["admin_tok"]), timeout=30).json()
        assert g["pending_email"] == NEW_EMAIL
        assert mdb.billing_audit.find_one({"action": "founder_email_change_requested", "details.email": NEW_EMAIL})
    else:
        assert ch is None


def test_08_start_rate_limited_429():
    if S.get("start_status") == 502:
        mdb.users.update_one({"_id": S["admin_oid"]}, {"$set": {"email_change": {"new_email": NEW_EMAIL, "code_hash": "x", "expires": iso(datetime.now(timezone.utc) + timedelta(minutes=15)), "attempts": 0, "sent_at": iso(datetime.now(timezone.utc))}}})
    r = requests.post(f"{API}/admin/founder/email/start", headers=h(S["admin_tok"]), json={"new_email": NEW_EMAIL, "current_password": ADMIN_PW}, timeout=30)
    assert r.status_code == 429, r.text


# --- confirm
def test_09_confirm_wrong_code():
    plant_code(NEW_EMAIL)
    r = requests.post(f"{API}/admin/founder/email/confirm", headers=h(S["admin_tok"]), json={"code": "000000", "new_password": NEW_PW}, timeout=30)
    assert r.status_code == 400, r.text
    assert admin_doc()["email_change"]["attempts"] == 1


def test_10_confirm_weak_passwords_422():
    for pw in ("short1", "abcdefghijk"):
        r = requests.post(f"{API}/admin/founder/email/confirm", headers=h(S["admin_tok"]), json={"code": "123456", "new_password": pw}, timeout=30)
        assert r.status_code == 422, (pw, r.text)
    assert admin_doc()["email"] == ADMIN_EMAIL


def test_11_confirm_success():
    r = requests.post(f"{API}/admin/founder/email/confirm", headers=h(S["admin_tok"]), json={"code": "123456", "new_password": NEW_PW}, timeout=60)
    print("confirm", r.status_code, r.text)
    assert r.status_code == 200, r.text
    u = r.json()["user"]
    assert u["email"] == NEW_EMAIL and u["role"] == "admin" and u["id"] == S["admin_id"]
    d = admin_doc()
    assert "email_change" not in d and d["email"] == NEW_EMAIL
    f = mdb.app_settings.find_one({"_id": "founder"})
    assert f and f["user_id"] == S["admin_id"] and f["previous_email"] == ADMIN_EMAIL
    assert mdb.billing_audit.find_one({"action": "founder_email_changed", "details.email": NEW_EMAIL})


def test_12_login_new_and_old():
    r = login(NEW_EMAIL, NEW_PW)
    assert r.status_code == 200, r.text
    assert r.json()["user"]["role"] == "admin" and r.json()["user"]["id"] == S["admin_id"]
    S["new_tok"] = r.json()["token"]
    assert login(ADMIN_EMAIL, ADMIN_PW).status_code == 401
    assert login(NEW_EMAIL, ADMIN_PW).status_code == 401  # old password no longer works


def test_13_admin_data_kept():
    for tok in (S["admin_tok"], S["new_tok"]):
        r = requests.get(f"{API}/admin/stats", headers=h(tok), timeout=30)
        assert r.status_code == 200, r.text
    g = requests.get(f"{API}/admin/founder", headers=h(S["new_tok"]), timeout=30).json()
    assert g["moved"] is True and g["is_founder"] is True and g["email"] == NEW_EMAIL
    me = requests.get(f"{API}/auth/me", headers=h(S["new_tok"]), timeout=30)
    print("me", me.status_code, me.text[:200])


def test_14_forgot_password_new_email():
    r = requests.post(f"{API}/auth/forgot-password", json={"email": NEW_EMAIL}, timeout=30)
    assert r.status_code == 200
    assert admin_doc().get("reset_hash")


def test_15_restart_no_default_admin_reseeded():
    subprocess.run(["sudo", "supervisorctl", "restart", "backend"], check=True, capture_output=True)
    for _ in range(40):
        time.sleep(2)
        try:
            if login(DEMO_EMAIL, DEMO_PW).status_code == 200:
                break
        except Exception:
            pass
    time.sleep(2)
    assert mdb.users.find_one({"email": ADMIN_EMAIL}) is None
    assert mdb.users.count_documents({"role": "admin"}) == 1
    assert login(NEW_EMAIL, NEW_PW).status_code == 200


# --- Restore (CRITICAL)
def test_99_restore_founder():
    mdb.users.update_one({"_id": S["admin_oid"]}, {"$unset": {"reset_hash": "", "reset_expires": "", "reset_attempts": ""}})
    tok = login(NEW_EMAIL, NEW_PW).json()["token"]
    plant_code(ADMIN_EMAIL, "654321")
    r = requests.post(f"{API}/admin/founder/email/confirm", headers=h(tok), json={"code": "654321", "new_password": ADMIN_PW}, timeout=60)
    print("restore confirm", r.status_code, r.text)
    assert r.status_code == 200, r.text
    mdb.app_settings.delete_one({"_id": "founder"})
    r = login(ADMIN_EMAIL, ADMIN_PW)
    assert r.status_code == 200, r.text
    assert r.json()["user"]["role"] == "admin" and r.json()["user"]["id"] == S["admin_id"]
    assert login(NEW_EMAIL, NEW_PW).status_code == 401
    g = requests.get(f"{API}/admin/founder", headers=h(r.json()["token"]), timeout=30).json()
    assert g["is_founder"] is True and g["moved"] is False
