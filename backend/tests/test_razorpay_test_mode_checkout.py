# Razorpay TEST-mode checkout verification: plans endpoint, subscribe (monthly/annual) -> DB mode/plan_id, admin test-connection.
# Does NOT change app_settings / payment settings. Creates TEST users (invite -> register) and records emails for cleanup.
import os
import time

import pytest
import requests
from dotenv import dotenv_values
from pymongo import MongoClient

FE = dotenv_values("/app/frontend/.env")
BASE_URL = (os.environ.get("EXPO_PUBLIC_BACKEND_URL") or FE["EXPO_PUBLIC_BACKEND_URL"]).rstrip("/")
BE = dotenv_values("/app/backend/.env")
DB = MongoClient(BE["MONGO_URL"])[BE["DB_NAME"]]
MONTHLY_PLAN = "plan_U5vN0SMi6KFo65"
ANNUAL_PLAN = "plan_U5vN2QAbG1JOIU"
EMAILS_FILE = "/tmp/rzp_test_users.txt"


def _login(email, pw):
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": pw}, timeout=30)
    assert r.status_code == 200, r.text
    return r.json()["token"]


@pytest.fixture(scope="module")
def admin_h():
    return {"Authorization": f"Bearer {_login('admin@projectself.app', 'Admin@12345')}"}


def _new_user(admin_h, tag):
    email = f"test_rzp_{tag}_{int(time.time() * 1000)}@example.com"
    r = requests.post(f"{BASE_URL}/api/admin/beta/invites", headers=admin_h,
                      json={"email": email, "grant_days": 0, "note": "TEST_ razorpay test-mode check"}, timeout=30)
    assert r.status_code == 200, r.text
    with open(EMAILS_FILE, "a") as f:
        f.write(email + "\n")
    r = requests.post(f"{BASE_URL}/api/auth/register", json={"name": "TEST_ Rzp", "email": email, "password": "Test@12345"}, timeout=30)
    assert r.status_code in (200, 201), r.text
    return email, {"Authorization": f"Bearer {r.json()['token']}"}


@pytest.fixture(scope="module")
def starter(admin_h):
    return _new_user(admin_h, "api")


# Plans endpoint: test mode, public key only
def test_plans_test_mode():
    r = requests.get(f"{BASE_URL}/api/billing/plans", timeout=30)
    assert r.status_code == 200
    d = r.json()
    assert d["mode"] == "test"
    assert d["checkout_available"] is True
    assert d["key_id"].startswith("rzp_test_") and d["key_id"].endswith("46lc")
    assert "secret" not in str(d).lower() or "key_secret" not in d
    monthly = next(p for p in d["plans"] if p["id"] == "monthly")
    assert monthly["amount"] == 39900 and monthly["billing"] == "Billed ₹399 every month"


# New starter user is not Pro
def test_starter_membership(starter):
    _, h = starter
    r = requests.get(f"{BASE_URL}/api/billing/me", headers=h, timeout=30)
    assert r.status_code == 200
    assert r.json()["tier"] == "starter"


# Subscribe monthly -> Razorpay test subscription + DB doc mode=test, test plan id
def test_subscribe_monthly(starter):
    email, h = starter
    r = requests.post(f"{BASE_URL}/api/billing/subscribe", headers=h, json={"plan": "monthly"}, timeout=60)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["key_id"].startswith("rzp_test_")
    assert d["subscription_id"].startswith("sub_")
    assert d["mode"] == "test"
    assert d["description"] == "Billed ₹399 every month"
    doc = DB.subscriptions.find_one({"rzp_id": d["subscription_id"]})
    assert doc and doc["mode"] == "test" and doc["plan_id"] == MONTHLY_PLAN and doc["email"] == email
    assert doc["status"] == "created" and doc["amount"] == 39900


# Subscribe annual -> annual test plan
def test_subscribe_annual(starter):
    _, h = starter
    r = requests.post(f"{BASE_URL}/api/billing/subscribe", headers=h, json={"plan": "annual"}, timeout=60)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["mode"] == "test" and d["key_id"].startswith("rzp_test_") and d["subscription_id"].startswith("sub_")
    doc = DB.subscriptions.find_one({"rzp_id": d["subscription_id"]})
    assert doc and doc["mode"] == "test" and doc["plan_id"] == ANNUAL_PLAN and doc["amount"] == 299900


# Re-subscribing monthly within an hour reuses the same created subscription
def test_subscribe_monthly_reuse(starter):
    _, h = starter
    a = requests.post(f"{BASE_URL}/api/billing/subscribe", headers=h, json={"plan": "monthly"}, timeout=60).json()
    b = requests.post(f"{BASE_URL}/api/billing/subscribe", headers=h, json={"plan": "monthly"}, timeout=60).json()
    assert a["subscription_id"] == b["subscription_id"]


# Invalid plan -> 422; unauthenticated -> 401/403
def test_subscribe_validation(starter):
    _, h = starter
    assert requests.post(f"{BASE_URL}/api/billing/subscribe", headers=h, json={"plan": "weekly"}, timeout=30).status_code == 422
    assert requests.post(f"{BASE_URL}/api/billing/subscribe", json={"plan": "monthly"}, timeout=30).status_code in (401, 403)


# Admin test-connection (test mode)
def test_connection_test_mode(admin_h):
    r = requests.post(f"{BASE_URL}/api/admin/billing/test-connection", headers=admin_h, json={"mode": "test"}, timeout=90)
    assert r.status_code == 200, r.text
    d = r.json()
    print(d)
    checks = {c["name"]: c for c in d["checks"]}
    assert checks["API keys saved"]["ok"]
    assert checks["Razorpay accepted the keys"]["ok"]
    assert checks["SELF Pro Monthly plan (₹399/month)"]["ok"] and checks["SELF Pro Monthly plan (₹399/month)"]["detail"] == MONTHLY_PLAN
    assert checks["SELF Pro Annual plan (₹2,999/year)"]["ok"] and checks["SELF Pro Annual plan (₹2,999/year)"]["detail"] == ANNUAL_PLAN
    assert checks["Webhook secret saved"]["ok"]
    assert "secret" not in str(d).replace("Webhook secret saved", "")


# Config endpoint: live not enabled, never exposes secrets
def test_config_live_off(admin_h):
    r = requests.get(f"{BASE_URL}/api/admin/billing/config", headers=admin_h, timeout=30)
    assert r.status_code == 200
    d = r.json()
    assert d["mode"] == "test" and d["live"]["enabled"] is False
    assert d["test"]["key_id_hint"].startswith("rzp_test_") and d["test"]["key_id_hint"].endswith("46lc")
