# Run serially (-n 0): the QA-trial test changes a global setting. Each run sends ~5 real emails (provider rate limit ~10/5min).
# Iteration 13: email-code sign-in, onboarding draft/assessment/preview, premium lock, intro-trial offer/subscribe, QA trial, retired /trial
import hashlib
import json
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import requests
from bson import ObjectId
from dotenv import dotenv_values
from pymongo import MongoClient

BASE = dotenv_values("/app/frontend/.env")["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
_c = dotenv_values("/app/backend/.env")
db = MongoClient(_c["MONGO_URL"])[_c["DB_NAME"]]
CODE = "123456"
CREATED = []  # user ids created by this run
RZP_SUBS = []
MEAT = ["chicken", "mutton", "fish", "prawn", "beef", "pork", "lamb", "meat", "egg", "tuna", "salmon"]


def H(tok):
    return {"Authorization": f"Bearer {tok}"}


def new_email():
    return f"delivered+test_onb_{uuid.uuid4().hex[:8]}@resend.dev"


def start(email):
    return requests.post(f"{BASE}/api/auth/email/start", json={"email": email}, timeout=60)


def force_code(email):
    db.email_otps.update_one({"email": email}, {"$set": {"code_hash": hashlib.sha256(CODE.encode()).hexdigest()}})


def verify(email, code=CODE):
    return requests.post(f"{BASE}/api/auth/email/verify", json={"email": email, "code": code}, timeout=60)


def signin(email):
    r = start(email)
    assert r.status_code == 200, r.text
    force_code(email)
    r = verify(email)
    assert r.status_code == 200, r.text
    d = r.json()
    if d["is_new"]:
        CREATED.append(d["user"]["id"])
    return d


def login(email, pw):
    r = requests.post(f"{BASE}/api/auth/login", json={"email": email, "password": pw}, timeout=60)
    assert r.status_code == 200, r.text
    return r.json()["token"]


ASSESS = {"goal": "fat_loss", "experience": "beginner", "environment": "home", "equipment": ["dumbbells"],
          "days_per_week": 3, "session_minutes": 30, "limitations": [], "readiness": {}, "safety_acknowledged": False,
          "name": "TEST_Onb", "age": 28, "sex": "female", "height_cm": 165, "weight_kg": 70, "activity_level": "light",
          "diet_type": "vegetarian", "allergies": [], "meals_per_day": 4, "medical_conditions": [], "pregnancy": "not_applicable",
          "ed_concern": False}


@pytest.fixture(scope="module")
def admin_tok():
    return login("admin@projectself.app", "Admin@12345")


@pytest.fixture(scope="module")
def u1():
    email = new_email()
    d = signin(email)
    return {"email": email, **d}


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    try:
        t = login("admin@projectself.app", "Admin@12345")
        requests.post(f"{BASE}/api/admin/billing/qa-trial", json={"minutes": None}, headers=H(t), timeout=30)
    except Exception as e:  # noqa
        print("qa reset failed", e)
    json.dump({"users": CREATED, "subs": RZP_SUBS}, open("/tmp/onb_test_users.json", "w"))
    for uid in CREATED:
        u = db.users.find_one({"_id": ObjectId(uid)})
        if not u:
            continue
        for col in ["fitness_profiles", "nutrition_profiles", "plans", "meal_plans", "subscriptions", "intro_trials",
                    "pro_grants", "nutrition_snapshots", "target_snapshots", "workouts"]:
            db[col].delete_many({"user_id": uid})
        db.email_otps.delete_many({"email": u["email"]})
        db.beta_invites.delete_many({"email": u["email"]})
        db.users.delete_one({"_id": u["_id"]})


# ---- Email code auth ----
class TestEmailAuth:
    def test_invalid_email_422(self):
        assert start("not-an-email").status_code == 422

    def test_new_user_created(self, u1):
        assert u1["is_new"] is True
        assert u1["user"]["role"] == "user"
        assert u1["user"]["verified"] is True
        assert u1["token"]

    def test_cooldown_429(self, u1):
        db.email_otps.update_one({"email": u1["email"]}, {"$set": {"last_sent_at": datetime.now(timezone.utc).isoformat(), "sends": []}})
        r = start(u1["email"])
        assert r.status_code == 429, r.text

    def test_wrong_and_reused_code(self):
        email = new_email()
        assert start(email).status_code == 200
        force_code(email)
        assert verify(email, "000000").status_code == 400
        r = verify(email)
        assert r.status_code == 200
        CREATED.append(r.json()["user"]["id"])
        assert verify(email).status_code == 400  # reuse fails

    def test_existing_user_not_new_no_duplicate(self, u1):
        db.email_otps.update_one({"email": u1["email"]}, {"$set": {"last_sent_at": None, "sends": []}})
        d = signin(u1["email"])
        assert d["is_new"] is False
        assert d["user"]["id"] == u1["user"]["id"]
        assert db.users.count_documents({"email": u1["email"]}) == 1


# ---- Premium lock before membership ----
class TestPremiumLock:
    @pytest.mark.parametrize("path", ["/api/plan/current", "/api/nutrition/targets", "/api/workouts"])
    def test_402(self, u1, path):
        r = requests.get(f"{BASE}{path}", headers=H(u1["token"]), timeout=30)
        assert r.status_code == 402, f"{path} {r.status_code} {r.text[:200]}"


# ---- Onboarding draft / assessment / preview ----
class TestOnboarding:
    def test_draft_roundtrip(self, u1):
        ans = {"name": "TEST_Onb", "goal": "fat_loss", "experience": "beginner"}
        r = requests.put(f"{BASE}/api/onboarding/draft", json={"answers": ans, "step": 3}, headers=H(u1["token"]), timeout=30)
        assert r.status_code == 200
        g = requests.get(f"{BASE}/api/onboarding/draft", headers=H(u1["token"]), timeout=30).json()
        assert g["step"] == 3 and g["answers"]["goal"] == "fat_loss"

    def test_submit_assessment_non_pro(self, u1):
        r = requests.post(f"{BASE}/api/onboarding", json=ASSESS, headers=H(u1["token"]), timeout=90)
        assert r.status_code == 200, r.text
        uid = u1["user"]["id"]
        fp = db.fitness_profiles.find_one({"user_id": uid})
        np = db.nutrition_profiles.find_one({"user_id": uid})
        assert fp and fp["height_cm"] == 165 and fp["weight_kg"] == 70 and fp["age"] == 28
        assert np and np["diet_types"] == ["vegetarian"] and np["activity_level"] == "light" and np["meals_per_day"] == 4
        u = db.users.find_one({"_id": ObjectId(uid)})
        assert u["onboarded"] is True and u["name"] == "TEST_Onb" and "assessment_draft" not in u

    def test_preview(self, u1):
        r = requests.get(f"{BASE}/api/onboarding/preview", headers=H(u1["token"]), timeout=90)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["is_pro"] is False
        w = d["workout"]
        assert len(w["days"]) == 3
        for day in w["days"]:
            assert 0 < len(day["exercises"]) <= 3
            assert day["exercise_count"] >= len(day["exercises"])
        n = d["nutrition"]
        assert n["targets"]["calorie_target"] > 1000
        print("targets keys", list(n["targets"].keys()))
        mp = n["meal_plan"]
        assert mp and mp.get("meals"), mp
        assert len(mp["meals"]) == 4, f"meals {len(mp['meals'])}"
        blob = json.dumps(mp).lower()
        bad = [m for m in MEAT if m in blob and m != "egg"]
        assert not bad, f"vegetarian plan contains {bad}"

    def test_premium_still_402_after_onboarding(self, u1):
        for path in ["/api/plan/current", "/api/nutrition/targets", "/api/workouts"]:
            r = requests.get(f"{BASE}{path}", headers=H(u1["token"]), timeout=30)
            assert r.status_code == 402, f"{path} {r.status_code}"


# ---- Billing offer / trial eligibility / QA trial ----
class TestBilling:
    def test_offer_eligible(self, u1):
        d = requests.get(f"{BASE}/api/billing/offer", headers=H(u1["token"]), timeout=30).json()
        assert d["mode"] == "test"
        assert d["trial_eligible"] is True and d["trial_hours"] == 168
        ids = {p["id"]: p for p in d["plans"]}
        assert ids["monthly"]["amount"] == 39900 and ids["annual"]["amount"] == 299900, ids
        fc = datetime.fromisoformat(ids["monthly"]["first_charge_at"])
        delta = fc - datetime.now(timezone.utc)
        assert timedelta(days=6, hours=23) < delta < timedelta(days=7, minutes=5)

    @pytest.mark.xfail(reason="demo has NO subscription history (only a 'Founding member' complimentary grant) so trial_eligible=True; product decision needed", strict=False)
    def test_demo_not_eligible(self):
        t = login("demo@projectself.app", "Demo@12345")
        d = requests.get(f"{BASE}/api/billing/offer", headers=H(t), timeout=30).json()
        assert d["trial_eligible"] is False and d["trial_hours"] == 0

    def test_intro_trial_record_blocks(self):
        d = signin(new_email())
        uid = d["user"]["id"]
        db.intro_trials.insert_one({"user_id": uid, "email": d["user"]["email"], "rzp_sub_id": f"TEST_{uid}", "at": "x"})
        o = requests.get(f"{BASE}/api/billing/offer", headers=H(d["token"]), timeout=30).json()
        assert o["trial_eligible"] is False

    def test_prev_subscription_blocks(self):
        d = signin(new_email())
        uid = d["user"]["id"]
        db.subscriptions.insert_one({"rzp_id": f"TEST_sub_{uid}", "user_id": uid, "status": "cancelled", "plan": "monthly",
                                     "created_at": "2026-01-01T00:00:00+00:00", "mode": "test"})
        o = requests.get(f"{BASE}/api/billing/offer", headers=H(d["token"]), timeout=30).json()
        assert o["trial_eligible"] is False

    def test_qa_trial_non_admin_403(self, u1):
        r = requests.get(f"{BASE}/api/admin/billing/qa-trial", headers=H(u1["token"]), timeout=30)
        assert r.status_code == 403
        r = requests.post(f"{BASE}/api/admin/billing/qa-trial", json={"minutes": 15}, headers=H(u1["token"]), timeout=30)
        assert r.status_code == 403

    def test_qa_trial_validation_and_offer(self, admin_tok, u1):
        assert requests.post(f"{BASE}/api/admin/billing/qa-trial", json={"minutes": 10}, headers=H(admin_tok), timeout=30).status_code == 422
        assert requests.post(f"{BASE}/api/admin/billing/qa-trial", json={"minutes": 10081}, headers=H(admin_tok), timeout=30).status_code == 422
        r = requests.post(f"{BASE}/api/admin/billing/qa-trial", json={"minutes": 15}, headers=H(admin_tok), timeout=30)
        assert r.status_code == 200 and r.json()["minutes"] == 15
        assert requests.get(f"{BASE}/api/admin/billing/qa-trial", headers=H(admin_tok), timeout=30).json()["minutes"] == 15
        o = requests.get(f"{BASE}/api/billing/offer", headers=H(u1["token"]), timeout=30).json()
        assert o["trial_hours"] == 0.25 and o["trial_shortened_for_qa"] is True
        r = requests.post(f"{BASE}/api/admin/billing/qa-trial", json={"minutes": None}, headers=H(admin_tok), timeout=30)
        assert r.status_code == 200 and r.json()["minutes"] is None
        o = requests.get(f"{BASE}/api/billing/offer", headers=H(u1["token"]), timeout=30).json()
        assert o["trial_hours"] == 168

    def test_subscribe_trial(self, u1):
        r = requests.post(f"{BASE}/api/billing/subscribe", json={"plan": "monthly"}, headers=H(u1["token"]), timeout=90)
        assert r.status_code == 200, r.text
        d = r.json()
        RZP_SUBS.append(d["subscription_id"])
        assert d["subscription_id"].startswith("sub_") and d["key_id"].startswith("rzp_test_")
        assert d["trial_ends_at"] and d["mode"] == "test"
        delta = datetime.fromisoformat(d["trial_ends_at"]) - datetime.now(timezone.utc)
        assert timedelta(days=6, hours=23) < delta <= timedelta(days=7)
        s = db.subscriptions.find_one({"rzp_id": d["subscription_id"]})
        assert s and s["trial"] is True and s["user_id"] == u1["user"]["id"]
        # created-status subscription alone must not burn eligibility
        o = requests.get(f"{BASE}/api/billing/offer", headers=H(u1["token"]), timeout=30).json()
        assert o["trial_eligible"] is True


# ---- Retired trial link & admin unchanged ----
class TestLegacy:
    def test_trial_apply_410(self):
        r = requests.post(f"{BASE}/api/trial/apply", json={"email": new_email(), "name": "TEST_x"}, timeout=30)
        assert r.status_code == 410, r.text

    def test_admin_login_and_stats(self, admin_tok):
        me = requests.get(f"{BASE}/api/auth/me", headers=H(admin_tok), timeout=30).json()
        assert (me.get("user") or me).get("role") == "admin"
        assert requests.get(f"{BASE}/api/admin/stats", headers=H(admin_tok), timeout=30).status_code == 200
