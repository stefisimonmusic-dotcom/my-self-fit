# SELF Starter / SELF Pro membership gating, billing plans, admin billing tools, webhook signature checks
import os
import uuid
from datetime import datetime, timezone

import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", os.environ.get("EXPO_BACKEND_URL", "")).rstrip("/")
ADMIN = ("admin@projectself.app", "Admin@12345")
DEMO = ("demo@projectself.app", "Demo@12345")
LOCKED = {"understanding-rpe", "be-your-own-coach", "bmr-tdee", "macros-101", "food-labels", "tracking-consistency"}
CREATED_USERS = []


def login(email, pw):
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": pw}, timeout=30)
    if r.status_code != 200:
        pytest.skip(f"login failed for {email}: {r.status_code}")
    return {"Authorization": f"Bearer {r.json()['token']}"}


@pytest.fixture(scope="module")
def admin_h():
    return login(*ADMIN)


@pytest.fixture(scope="module")
def demo_h():
    return login(*DEMO)


@pytest.fixture(scope="module")
def starter(admin_h):
    email = f"test_member_{uuid.uuid4().hex[:8]}@example.com"
    # Private beta (iteration 8): approve the email first (no complimentary Pro)
    requests.post(f"{BASE_URL}/api/admin/beta/invites", json={"email": email, "grant_days": 0, "note": "TEST_gating"},
                  headers=admin_h, timeout=30)
    r = requests.post(f"{BASE_URL}/api/auth/register",
                      json={"email": email, "name": "TEST_Starter", "password": "Test@12345"}, timeout=30)
    assert r.status_code == 200, r.text
    d = r.json()
    CREATED_USERS.append(email)
    with open("/tmp/membership_test_users.txt", "a") as f:
        f.write(email + "\n")
    return {"h": {"Authorization": f"Bearer {d['token']}"}, "id": d["user"]["id"], "email": email}


# --- Starter tier gating ---
class TestStarterGating:
    def test_billing_me_starter(self, starter):
        r = requests.get(f"{BASE_URL}/api/billing/me", headers=starter["h"])
        assert r.status_code == 200
        d = r.json()
        assert d["tier"] == "starter" and d["is_pro"] is False and d["source"] is None

    @pytest.mark.parametrize("path", ["/api/nutrition/profile", "/api/nutrition/targets", "/api/nutrition/diary",
                                      "/api/nutrition/foods?q=egg", "/api/nutrition/analytics", "/api/reviews"])
    def test_pro_endpoints_402(self, starter, path):
        r = requests.get(f"{BASE_URL}{path}", headers=starter["h"])
        assert r.status_code == 402, f"{path} -> {r.status_code} {r.text[:120]}"

    def test_post_review_402(self, starter):
        r = requests.post(f"{BASE_URL}/api/reviews", headers=starter["h"], json={})
        assert r.status_code in (402, 422)

    def test_lessons_locked(self, starter):
        r = requests.get(f"{BASE_URL}/api/lessons", headers=starter["h"])
        assert r.status_code == 200
        locked = {l["id"] for l in r.json() if l["locked"]}
        assert locked == LOCKED, locked

    def test_lesson_access(self, starter):
        assert requests.get(f"{BASE_URL}/api/lessons/bmr-tdee", headers=starter["h"]).status_code == 402
        r = requests.get(f"{BASE_URL}/api/lessons/how-to-start", headers=starter["h"])
        assert r.status_code == 200 and r.json()["id"] == "how-to-start"

    def test_onboarding_starter_plan(self, starter):
        body = {"goal": "muscle", "experience": "beginner", "environment": "gym", "equipment": ["dumbbells"],
                "days_per_week": 5, "session_minutes": 60, "limitations": [], "readiness": {}}
        r = requests.post(f"{BASE_URL}/api/onboarding", headers=starter["h"], json=body)
        assert r.status_code == 200, r.text
        p = r.json()
        assert p["tier"] == "starter" and p["days_per_week"] == 3 and p["name"] == "SELF Starter 3-Day Plan"
        cur = requests.get(f"{BASE_URL}/api/plan/current", headers=starter["h"]).json()
        assert cur["tier"] == "starter" and len(cur["days"]) == 3

    def test_workout_and_progress_locked(self, starter):
        ex = requests.get(f"{BASE_URL}/api/exercises", headers=starter["h"]).json()
        ex_id = ex[0]["id"]
        w = {"plan_day_index": 0, "title": "TEST_Workout", "duration_sec": 600,
             "exercises": [{"exercise_id": ex_id, "name": ex[0].get("name", "TEST"), "sets": [{"reps": 8, "weight": 20, "completed": True}]}]}
        r = requests.post(f"{BASE_URL}/api/workouts", headers=starter["h"], json=w)
        assert r.status_code == 200, r.text
        pr = requests.get(f"{BASE_URL}/api/progress", headers=starter["h"])
        assert pr.status_code == 200
        d = pr.json()
        assert d["locked"] is True and d["weeks"] == [] and d["heatmap"] == [] and d["best_lifts"] == []
        print("progress keys:", list(d.keys()))
        assert d["total_workouts"] == 1 and len(d["recent"]) == 1


# --- Complimentary Pro for pre-existing accounts ---
class TestComplimentaryPro:
    @pytest.mark.parametrize("who", ["demo", "admin"])
    def test_complimentary(self, who, demo_h, admin_h):
        h = demo_h if who == "demo" else admin_h
        d = requests.get(f"{BASE_URL}/api/billing/me", headers=h).json()
        assert d["tier"] == "pro" and d["source"] == "complimentary", d
        days = (datetime.fromisoformat(d["ends_at"]) - datetime.now(timezone.utc)).days
        assert 0 <= days <= 30, days  # launch grant ages over time

    def test_demo_nutrition_200(self, demo_h):
        for p in ["/api/nutrition/profile", "/api/nutrition/targets", "/api/nutrition/diary", "/api/reviews"]:
            r = requests.get(f"{BASE_URL}{p}", headers=demo_h)
            assert r.status_code in (200, 404), f"{p} {r.status_code}"
            assert r.status_code != 402


# --- Plans & checkout when Razorpay keys are missing ---
class TestPlans:
    def test_plans_unconfigured(self):
        r = requests.get(f"{BASE_URL}/api/billing/plans")
        assert r.status_code == 200
        d = r.json()
        assert d["mode"] == "unconfigured" and d["checkout_available"] is False and d["key_id"] is None
        labels = {p["id"]: p["price_label"] for p in d["plans"]}
        assert labels == {"monthly": "₹399", "annual": "₹2,999"}
        assert "secret" not in r.text.lower()

    def test_subscribe_503(self, starter):
        r = requests.post(f"{BASE_URL}/api/billing/subscribe", headers=starter["h"], json={"plan": "annual"})
        assert r.status_code == 503 and "not set up" in r.json()["detail"]

    def test_subscribe_bad_plan(self, starter):
        r = requests.post(f"{BASE_URL}/api/billing/subscribe", headers=starter["h"], json={"plan": "weekly"})
        assert r.status_code in (422, 503)

    def test_webhook_signature(self):
        assert requests.post(f"{BASE_URL}/api/razorpay/webhook", data=b'{"event":"x"}').status_code == 400
        r = requests.post(f"{BASE_URL}/api/razorpay/webhook", data=b'{"event":"x"}',
                          headers={"X-Razorpay-Signature": "deadbeef"})
        assert r.status_code == 400


# --- Admin billing ---
class TestAdminBilling:
    @pytest.mark.parametrize("path", ["/api/admin/billing/summary", "/api/admin/billing/users", "/api/admin/billing/audit"])
    def test_admin_access(self, path, admin_h, demo_h):
        assert requests.get(f"{BASE_URL}{path}", headers=admin_h).status_code == 200
        assert requests.get(f"{BASE_URL}{path}", headers=demo_h).status_code == 403

    def test_summary_values(self, admin_h):
        d = requests.get(f"{BASE_URL}/api/admin/billing/summary", headers=admin_h).json()
        print("summary:", d)
        assert d["mode"] == "unconfigured" and d["complimentary"] >= 2

    def test_grant_and_revoke(self, admin_h, starter):
        r = requests.post(f"{BASE_URL}/api/admin/billing/grant", headers=admin_h,
                          json={"user_id": starter["id"], "days": 7, "reason": "TEST_grant"})
        assert r.status_code == 200, r.text
        me = requests.get(f"{BASE_URL}/api/billing/me", headers=starter["h"]).json()
        assert me["tier"] == "pro" and me["source"] == "complimentary"
        assert requests.get(f"{BASE_URL}/api/nutrition/targets", headers=starter["h"]).status_code != 402
        assert requests.get(f"{BASE_URL}/api/lessons/bmr-tdee", headers=starter["h"]).status_code == 200
        # plan auto-switches to pro
        cur = requests.get(f"{BASE_URL}/api/plan/current", headers=starter["h"]).json()
        print("plan after grant:", cur.get("tier"), cur.get("days_per_week"), cur.get("name"))
        assert cur["tier"] == "pro"
        audit = requests.get(f"{BASE_URL}/api/admin/billing/audit", headers=admin_h).json()
        assert any(a["action"] == "grant_pro" and a["target_user_id"] == starter["id"] for a in audit)
        users = requests.get(f"{BASE_URL}/api/admin/billing/users", headers=admin_h).json()
        row = next(u for u in users if u["id"] == starter["id"])
        assert row["tier"] == "pro"
        rv = requests.post(f"{BASE_URL}/api/admin/billing/revoke-grants/{starter['id']}", headers=admin_h)
        assert rv.status_code == 200 and rv.json()["revoked"] == 1
        me = requests.get(f"{BASE_URL}/api/billing/me", headers=starter["h"]).json()
        assert me["tier"] == "starter"
        assert requests.get(f"{BASE_URL}/api/nutrition/targets", headers=starter["h"]).status_code == 402
        cur = requests.get(f"{BASE_URL}/api/plan/current", headers=starter["h"]).json()
        assert cur["tier"] == "starter" and cur["days_per_week"] == 3

    def test_grant_validation(self, admin_h, demo_h, starter):
        assert requests.post(f"{BASE_URL}/api/admin/billing/grant", headers=admin_h,
                             json={"user_id": "000000000000000000000000", "days": 7, "reason": "TEST_x"}).status_code == 404
        assert requests.post(f"{BASE_URL}/api/admin/billing/grant", headers=admin_h,
                             json={"user_id": starter["id"], "days": 0, "reason": "TEST_x"}).status_code == 422
        assert requests.post(f"{BASE_URL}/api/admin/billing/grant", headers=demo_h,
                             json={"user_id": starter["id"], "days": 7, "reason": "TEST_x"}).status_code == 403

    def test_revoke_unknown_user(self, admin_h):
        r = requests.post(f"{BASE_URL}/api/admin/billing/revoke-grants/not-a-user", headers=admin_h)
        print("revoke unknown:", r.status_code, r.text)
