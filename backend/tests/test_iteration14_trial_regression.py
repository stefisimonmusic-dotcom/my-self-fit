# Iteration 14 regression: auth logins, legacy register retired, QA-trial admin endpoint, trial-ending email template.
import os
import sys
from datetime import datetime, timezone

import pytest
import requests
from dotenv import dotenv_values

BASE_URL = (os.environ.get("EXPO_PUBLIC_BACKEND_URL") or dotenv_values("/app/frontend/.env")["EXPO_PUBLIC_BACKEND_URL"]).rstrip("/")
sys.path.insert(0, "/app/backend")


def login(email, pw):
    return requests.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": pw}, timeout=30)


@pytest.fixture(scope="module")
def admin_h():
    r = login("admin@projectself.app", "Admin@12345")
    if r.status_code != 200:
        pytest.skip("admin login failed")
    return {"Authorization": f"Bearer {r.json()['token']}"}


# Auth regression
class TestAuth:
    def test_admin_login(self):
        r = login("admin@projectself.app", "Admin@12345")
        assert r.status_code == 200
        assert r.json()["user"]["role"] == "admin"

    def test_demo_login(self):
        r = login("demo@projectself.app", "Demo@12345")
        assert r.status_code == 200
        assert r.json()["user"]["email"] == "demo@projectself.app"
        assert r.json()["token"]

    def test_register_retired(self):
        r = requests.post(f"{BASE_URL}/api/auth/register", json={"email": "TEST_x@resend.dev", "password": "Abcdef@123", "name": "x"}, timeout=30)
        assert r.status_code == 410

    def test_wrong_password(self):
        assert login("demo@projectself.app", "wrong-pass-1").status_code in (400, 401)


# QA trial admin endpoint (read + validation only; never toggles state here)
class TestQaTrial:
    def test_get(self, admin_h):
        r = requests.get(f"{BASE_URL}/api/admin/billing/qa-trial", headers=admin_h, timeout=30)
        assert r.status_code == 200
        d = r.json()
        assert d["mode"] == "test" and d["production_hours"] == 168

    def test_too_short_rejected(self, admin_h):
        r = requests.post(f"{BASE_URL}/api/admin/billing/qa-trial", headers=admin_h, json={"minutes": 5}, timeout=30)
        assert r.status_code == 422

    def test_requires_admin(self):
        d = login("demo@projectself.app", "Demo@12345").json()["token"]
        r = requests.get(f"{BASE_URL}/api/admin/billing/qa-trial", headers={"Authorization": f"Bearer {d}"}, timeout=30)
        assert r.status_code in (401, 403)


# Trial-ending email shows plan + first charge date
def test_trial_ending_template():
    for k, v in dotenv_values("/app/backend/.env").items():
        os.environ.setdefault(k, v or "")
    import emails
    when = datetime(2026, 12, 8, 13, 51, tzinfo=timezone.utc)
    subj, html = emails.tpl_intro_trial_ending("Asha", "SELF Pro Monthly", "₹399", "month", when, "https://x/membership")
    assert "trial" in subj.lower()
    assert "SELF Pro Monthly" in html and "₹399" in html and "08 Dec 2026, 13:51 UTC" in html
    assert "https://x/membership" in html
