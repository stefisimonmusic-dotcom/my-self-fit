# Project SELF backend regression tests (auth, onboarding/plan, exercises, workouts, progress, reviews, lessons, feedback, prefs, admin)
import os
import hashlib
import uuid
import pytest
import requests
from pymongo import MongoClient
from dotenv import dotenv_values

FE = dotenv_values("/app/frontend/.env")
BE = dotenv_values("/app/backend/.env")
BASE_URL = (os.environ.get("EXPO_BACKEND_URL") or FE.get("EXPO_PUBLIC_BACKEND_URL")).rstrip("/")
API = f"{BASE_URL}/api"
ADMIN = ("admin@projectself.app", "Admin@12345")
DEMO = ("demo@projectself.app", "Demo@12345")


@pytest.fixture(scope="module")
def mdb():
    c = MongoClient(BE["MONGO_URL"])
    yield c[BE["DB_NAME"]]
    c.close()


def login(email, pw):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    return r.json()["token"]


def H(t):
    return {"Authorization": f"Bearer {t}"}


@pytest.fixture(scope="module")
def demo_token():
    return login(*DEMO)


@pytest.fixture(scope="module")
def admin_token():
    return login(*ADMIN)


@pytest.fixture(scope="module")
def new_user(mdb):
    email = f"test_{uuid.uuid4().hex[:8]}@example.com"
    r = requests.post(f"{API}/auth/register", json={"name": "TEST_User", "email": email, "password": "Passw0rd!"})
    assert r.status_code == 200, r.text
    d = r.json()
    yield {"email": email, "token": d["token"], "user": d["user"]}
    uid = d["user"]["id"]
    mdb.users.delete_many({"email": email})
    for col in ("plans", "workouts", "reviews", "feedback"):
        mdb[col].delete_many({"user_id": uid})


# --- Auth ---
class TestAuth:
    def test_register_unverified(self, new_user):
        u = new_user["user"]
        assert u["email"] == new_user["email"] and u["verified"] is False
        assert "password_hash" not in u and "_id" not in u and "verify_hash" not in u

    def test_register_duplicate(self, new_user):
        r = requests.post(f"{API}/auth/register", json={"name": "x", "email": new_user["email"], "password": "Passw0rd!"})
        assert r.status_code == 409

    def test_login_bad_pw(self):
        assert requests.post(f"{API}/auth/login", json={"email": DEMO[0], "password": "wrong"}).status_code == 401

    def test_me(self, demo_token):
        r = requests.get(f"{API}/auth/me", headers=H(demo_token))
        assert r.status_code == 200 and r.json()["email"] == DEMO[0] and r.json()["onboarded"] is True
        assert requests.get(f"{API}/auth/me").status_code == 401

    def test_verify_email(self, new_user, mdb):
        t = new_user["token"]
        assert requests.post(f"{API}/auth/resend-verification", headers=H(t)).status_code == 200
        assert requests.post(f"{API}/auth/verify-email", json={"code": "000000"}, headers=H(t)).status_code == 400
        mdb.users.update_one({"email": new_user["email"]}, {"$set": {"verify_hash": hashlib.sha256(b"123456").hexdigest()}})
        r = requests.post(f"{API}/auth/verify-email", json={"code": "123456"}, headers=H(t))
        assert r.status_code == 200 and r.json()["verified"] is True
        assert requests.get(f"{API}/auth/me", headers=H(t)).json()["verified"] is True

    def test_forgot_reset(self, new_user, mdb):
        assert requests.post(f"{API}/auth/forgot-password", json={"email": "nobody_x@example.com"}).status_code == 200
        assert requests.post(f"{API}/auth/forgot-password", json={"email": new_user["email"]}).status_code == 200
        bad = requests.post(f"{API}/auth/reset-password", json={"email": new_user["email"], "code": "999999", "password": "NewPassw0rd"})
        assert bad.status_code == 400
        mdb.users.update_one({"email": new_user["email"]}, {"$set": {"reset_hash": hashlib.sha256(b"654321").hexdigest()}})
        r = requests.post(f"{API}/auth/reset-password", json={"email": new_user["email"], "code": "654321", "password": "NewPassw0rd"})
        assert r.status_code == 200
        new_user["token"] = login(new_user["email"], "NewPassw0rd")


# --- Onboarding & plan ---
BASE_A = {"goal": "strength", "experience": "new", "environment": "home", "equipment": ["dumbbells"],
          "days_per_week": 3, "session_minutes": 45, "limitations": [], "readiness": {}, "safety_acknowledged": False}


class TestPlan:
    def test_plan_404_before_onboarding(self, new_user):
        assert requests.get(f"{API}/plan/current", headers=H(new_user["token"])).status_code == 404

    def test_readiness_requires_ack(self, new_user):
        a = dict(BASE_A, readiness={"heart": True})
        assert requests.post(f"{API}/onboarding", json=a, headers=H(new_user["token"])).status_code == 400
        a["safety_acknowledged"] = True
        r = requests.post(f"{API}/onboarding", json=a, headers=H(new_user["token"]))
        assert r.status_code == 200 and r.json()["safety_flag"] is True

    @pytest.mark.parametrize("days", [2, 3, 4, 5])
    def test_days(self, new_user, days):
        r = requests.post(f"{API}/onboarding", json=dict(BASE_A, days_per_week=days, environment="gym"), headers=H(new_user["token"]))
        assert r.status_code == 200
        p = r.json()
        assert p["days_per_week"] == days and len(p["days"]) == days
        assert all(len(d["exercises"]) > 0 for d in p["days"]) and p["why"]

    def test_days_out_of_range(self, new_user):
        assert requests.post(f"{API}/onboarding", json=dict(BASE_A, days_per_week=6), headers=H(new_user["token"])).status_code == 422

    def test_limitations_and_equipment(self, new_user):
        exs = {e["id"]: e for e in requests.get(f"{API}/exercises").json()}
        a = dict(BASE_A, limitations=["knee", "back", "shoulder"], equipment=[], environment="home")
        r = requests.post(f"{API}/onboarding", json=a, headers=H(new_user["token"]))
        assert r.status_code == 200
        for d in r.json()["days"]:
            for e in d["exercises"]:
                ex = exs[e["exercise_id"]]
                assert not set(ex["flags"]) & {"knee", "back", "shoulder"}, ex["id"]
                assert set(ex["equipment"]) <= {"bodyweight"}, ex["id"]

    def test_plan_current(self, new_user):
        r = requests.get(f"{API}/plan/current", headers=H(new_user["token"]))
        assert r.status_code == 200
        p = r.json()
        assert "today_weekday" in p and "sessions_done" in p and all("completed_this_week" in d for d in p["days"])


# --- Exercises ---
def test_exercises():
    lst = requests.get(f"{API}/exercises").json()
    assert len(lst) > 10
    r = requests.get(f"{API}/exercises/{lst[0]['id']}")
    assert r.status_code == 200 and r.json()["id"] == lst[0]["id"]
    assert requests.get(f"{API}/exercises/nope").status_code == 404


# --- Workouts / progress ---
class TestWorkouts:
    def test_no_completed_sets(self, new_user):
        b = {"title": "TEST", "exercises": [{"exercise_id": "plank", "name": "Plank", "sets": [{"reps": 5, "completed": False}]}]}
        assert requests.post(f"{API}/workouts", json=b, headers=H(new_user["token"])).status_code == 400

    def test_log_and_progress(self, new_user):
        t = new_user["token"]
        b = {"plan_day_index": 0, "title": "TEST Day", "duration_sec": 600, "exercises": [
            {"exercise_id": "goblet-squat", "name": "Goblet Squat", "sets": [
                {"reps": 10, "weight": 12, "rpe": 7, "completed": True}, {"reps": 8, "weight": 12, "rpe": 8, "completed": True},
                {"reps": 8, "weight": 12, "completed": False}]}]}
        r = requests.post(f"{API}/workouts", json=b, headers=H(t))
        assert r.status_code == 200
        w = r.json()
        assert w["total_sets"] == 2 and w["total_reps"] == 18 and w["volume"] == 216 and w["avg_rpe"] == 7.5
        assert requests.get(f"{API}/workouts/{w['id']}", headers=H(t)).status_code == 200
        assert any(x["id"] == w["id"] for x in requests.get(f"{API}/workouts", headers=H(t)).json())
        p = requests.get(f"{API}/progress", headers=H(t)).json()
        assert p["total_workouts"] == 1 and p["this_week"] == 1 and len(p["weeks"]) == 8 and len(p["heatmap"]) == 28
        assert p["best_lifts"][0]["weight"] == 12
        plan = requests.get(f"{API}/plan/current", headers=H(t)).json()
        assert plan["days"][0]["completed_this_week"] is True and plan["sessions_done"] == 1

    def test_demo_progress(self, demo_token):
        p = requests.get(f"{API}/progress", headers=H(demo_token)).json()
        assert p["total_workouts"] >= 8


# --- Reviews ---
def test_reviews(new_user):
    t = new_user["token"]
    b = {"energy": 4, "sleep": 2, "stress": 4, "confidence": 3, "wins": "TEST", "challenges": "", "next_focus": "x"}
    r = requests.post(f"{API}/reviews", json=b, headers=H(t))
    assert r.status_code == 200 and r.json()["insight"] and "sleep" in r.json()["insight"].lower()
    r2 = requests.post(f"{API}/reviews", json=dict(b, sleep=5), headers=H(t))
    lst = requests.get(f"{API}/reviews", headers=H(t)).json()
    assert len(lst) == 1 and lst[0]["sleep"] == 5  # upsert per week
    assert requests.post(f"{API}/reviews", json=dict(b, energy=9), headers=H(t)).status_code == 422


# --- Lessons ---
def test_lessons(new_user):
    t = new_user["token"]
    lst = requests.get(f"{API}/lessons", headers=H(t)).json()
    assert len(lst) > 0 and "body" not in lst[0]
    lid = lst[0]["id"]
    assert requests.get(f"{API}/lessons/{lid}", headers=H(t)).json()["body"]
    assert requests.post(f"{API}/lessons/{lid}/complete", headers=H(t)).status_code == 200
    assert requests.get(f"{API}/lessons/{lid}", headers=H(t)).json()["completed"] is True
    assert requests.get(f"{API}/lessons/nope", headers=H(t)).status_code == 404


# --- Feedback / prefs / profile / reminder ---
def test_feedback_prefs_profile(new_user, admin_token):
    t = new_user["token"]
    assert requests.post(f"{API}/feedback", json={"rating": 5, "category": "general", "message": "TEST great"}, headers=H(t)).status_code == 200
    assert requests.post(f"{API}/feedback", json={"rating": 5, "category": "general", "message": "a"}, headers=H(t)).status_code == 422
    me = requests.get(f"{API}/auth/me", headers=H(t)).json()
    prefs = dict(me["preferences"])
    k = next(k for k, v in prefs.items() if isinstance(v, bool))
    prefs[k] = not prefs[k]
    assert requests.put(f"{API}/me/preferences", json=prefs, headers=H(t)).status_code == 200
    assert requests.get(f"{API}/auth/me", headers=H(t)).json()["preferences"][k] == prefs[k]
    assert requests.put(f"{API}/me/profile", json={"name": "TEST Renamed"}, headers=H(t)).status_code == 200
    assert requests.get(f"{API}/auth/me", headers=H(t)).json()["name"] == "TEST Renamed"
    fb = requests.get(f"{API}/admin/feedback", headers=H(admin_token)).json()
    assert any(f["message"] == "TEST great" for f in fb)


def test_send_reminder(new_user):
    r = requests.post(f"{API}/me/send-reminder", headers=H(new_user["token"]))
    assert r.status_code in (200, 503), r.text
    print("reminder:", r.status_code, r.text)


# --- Admin ---
def test_admin(admin_token, demo_token):
    s = requests.get(f"{API}/admin/stats", headers=H(admin_token))
    assert s.status_code == 200 and s.json()["users"] >= 2
    u = requests.get(f"{API}/admin/users", headers=H(admin_token)).json()
    assert any(x["email"] == DEMO[0] for x in u) and all("password_hash" not in x for x in u)
    for p in ("stats", "users", "feedback"):
        assert requests.get(f"{API}/admin/{p}", headers=H(demo_token)).status_code == 403
