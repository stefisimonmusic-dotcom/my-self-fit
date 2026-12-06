# Trial (Link A) + entitlement gating (no free tier) regression tests
import hashlib
import os
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import requests
from bson import ObjectId
from dotenv import dotenv_values
from pymongo import MongoClient

BASE_URL = (os.environ.get("EXPO_PUBLIC_BACKEND_URL") or dotenv_values("/app/frontend/.env")["EXPO_PUBLIC_BACKEND_URL"]).rstrip("/")
API = f"{BASE_URL}/api"
_c = dotenv_values("/app/backend/.env")
db = MongoClient(_c["MONGO_URL"])[_c["DB_NAME"]]

CREATED_EMAILS, CREATED_APP_IDS = [], []
FITNESS = ["/plan/current", "/workouts", "/progress", "/lessons", "/fitness-profile", "/measurements",
           "/progress-photos", "/nutrition/diary"]


def sha(t):
    return hashlib.sha256(t.encode()).hexdigest()


def login(email, pw):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pw}, timeout=30)
    if r.status_code != 200:
        pytest.skip(f"login failed for {email}: {r.status_code}")
    return {"Authorization": f"Bearer {r.json()['token']}"}


def register(prefix="trial"):
    email = f"test_{prefix}_{uuid.uuid4().hex[:8]}@example.com"
    CREATED_EMAILS.append(email)
    r = requests.post(f"{API}/auth/register", json={"email": email, "password": "Test@12345", "name": "TEST_User"}, timeout=30)
    assert r.status_code == 200, r.text
    return email, {"Authorization": f"Bearer {r.json()['token']}"}


def verify(email):
    db.users.update_one({"email": email}, {"$set": {"verified": True}})


def insert_app(email, status="approved", token=None):
    doc = {"name": "TEST_Applicant", "email": email, "status": status, "applied_at": datetime.now(timezone.utc).isoformat()}
    if token:
        doc["token_hash"] = sha(token)
    res = db.trial_applications.insert_one(doc)
    CREATED_APP_IDS.append(res.inserted_id)
    return str(res.inserted_id)


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    users = list(db.users.find({"email": {"$in": CREATED_EMAILS}}, {"_id": 1}))
    ids = [str(u["_id"]) for u in users]
    for col in ["fitness_profiles", "nutrition_profiles", "plans", "workouts", "measurements", "reviews", "pro_grants",
                "subscriptions", "payments", "beta_invites"]:
        db[col].delete_many({"user_id": {"$in": ids}})
    db.trial_applications.delete_many({"_id": {"$in": CREATED_APP_IDS}})
    db.trial_applications.delete_many({"email": {"$in": CREATED_EMAILS}})
    db.users.delete_many({"_id": {"$in": [u["_id"] for u in users]}})


@pytest.fixture(scope="module")
def admin():
    return login("admin@projectself.app", "Admin@12345")


@pytest.fixture(scope="module")
def demo():
    return login("demo@projectself.app", "Demo@12345")


# --- Public apply / invite ---
class TestApply:
    def test_apply_and_duplicate_same_message(self):
        email = f"test_apply_{uuid.uuid4().hex[:8]}@example.com"
        CREATED_EMAILS.append(email)
        r1 = requests.post(f"{API}/trial/apply", json={"name": "TEST_A", "email": email})
        r2 = requests.post(f"{API}/trial/apply", json={"name": "TEST_B", "email": email.upper()})
        assert r1.status_code == 200 and r2.status_code == 200
        assert r1.json()["message"] == r2.json()["message"]
        assert db.trial_applications.count_documents({"email": email}) == 1
        assert db.trial_applications.find_one({"email": email})["status"] == "pending"

    def test_apply_validation(self):
        assert requests.post(f"{API}/trial/apply", json={"name": "", "email": "x@example.com"}).status_code == 422
        assert requests.post(f"{API}/trial/apply", json={"name": "X", "email": "bad"}).status_code == 422

    def test_invite_bad_token_404(self):
        assert requests.get(f"{API}/trial/invite/notarealtoken123").status_code == 404

    def test_admin_trials_demo_403(self, demo):
        assert requests.get(f"{API}/admin/trials", headers=demo).status_code == 403

    def test_admin_list_has_pending(self, admin):
        r = requests.get(f"{API}/admin/trials", headers=admin)
        assert r.status_code == 200
        d = r.json()
        assert "max_places" in d and "used" in d and "counts" in d and isinstance(d["applications"], list)


# --- Gating: 402 for non-entitled, 200 for demo/admin ---
class TestGating:
    @pytest.mark.parametrize("path", FITNESS)
    def test_non_entitled_402(self, path):
        if not hasattr(TestGating, "_h"):
            e, h = register("gate")
            verify(e)
            TestGating._h = h
        r = requests.get(f"{API}{path}", headers=TestGating._h)
        assert r.status_code == 402, f"{path} -> {r.status_code}"

    def test_non_entitled_onboarding_402(self):
        e, h = register("gate2")
        verify(e)
        r = requests.post(f"{API}/onboarding", headers=h, json={})
        assert r.status_code == 402, r.status_code

    @pytest.mark.parametrize("path", FITNESS)
    def test_demo_200(self, demo, path):
        r = requests.get(f"{API}{path}", headers=demo)
        assert r.status_code == 200, f"{path} -> {r.status_code} {r.text[:200]}"

    @pytest.mark.parametrize("path", [p for p in FITNESS if p != "/plan/current"])
    def test_admin_200(self, admin, path):
        r = requests.get(f"{API}{path}", headers=admin)
        assert r.status_code == 200, f"{path} -> {r.status_code} {r.text[:200]}"


# --- Activation flow ---
class TestActivate:
    def test_full_activation_flow(self, admin):
        token = "tok_" + uuid.uuid4().hex
        email = f"test_act_{uuid.uuid4().hex[:8]}@example.com"
        CREATED_EMAILS.append(email)
        aid = insert_app(email, "approved", token)
        inv = requests.get(f"{API}/trial/invite/{token}").json()
        assert inv["state"] == "invited" and inv["email"] == email and inv["account_exists"] is False
        r = requests.post(f"{API}/auth/register", json={"email": email, "password": "Test@12345", "name": "TEST_Act"})
        assert r.status_code == 200
        h = {"Authorization": f"Bearer {r.json()['token']}"}
        # unverified -> 403
        assert requests.post(f"{API}/trial/activate", headers=h, json={"token": token}).status_code == 403
        # different (verified) user -> 403
        other, oh = register("other")
        verify(other)
        r = requests.post(f"{API}/trial/activate", headers=oh, json={"token": token})
        assert r.status_code == 403 and email in r.json()["detail"]
        verify(email)
        r = requests.post(f"{API}/trial/activate", headers=h, json={"token": token})
        assert r.status_code == 200, r.text
        ends = datetime.fromisoformat(r.json()["ends_at"])
        hrs = (ends - datetime.now(timezone.utc)).total_seconds() / 3600
        assert 167.9 < hrs <= 168.01
        assert requests.post(f"{API}/trial/activate", headers=h, json={"token": token}).status_code == 409
        me = requests.get(f"{API}/billing/me", headers=h).json()
        assert me.get("is_pro") is True or me.get("tier") == "pro", me
        assert requests.get(f"{API}/lessons", headers=h).status_code == 200
        # extend 24h
        r = requests.post(f"{API}/admin/trials/{aid}/extend", headers=admin, json={"hours": 24})
        assert r.status_code == 200 and r.json()["state"] == "active" and 191 < r.json()["remaining_hours"] <= 192.1
        # expiry -> 402
        past = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
        a = db.trial_applications.find_one({"_id": ObjectId(aid)})
        db.trial_applications.update_one({"_id": a["_id"]}, {"$set": {"ends_at": past}})
        db.pro_grants.update_one({"_id": ObjectId(a["grant_id"])}, {"$set": {"ends_at": past}})
        assert requests.get(f"{API}/plan/current", headers=h).status_code == 402
        me = requests.get(f"{API}/billing/me", headers=h).json()
        assert me.get("tier") == "starter", me
        lst = requests.get(f"{API}/admin/trials", headers=admin).json()["applications"]
        assert next(x for x in lst if x["id"] == aid)["state"] == "expired"
        # revoke
        r = requests.post(f"{API}/admin/trials/{aid}/revoke", headers=admin)
        assert r.status_code == 200 and r.json()["state"] == "revoked"
        assert requests.get(f"{API}/trial/invite/{token}").status_code == 404

    def test_place_cap_409(self, admin):
        prev = db.app_settings.find_one({"_id": "trial"}) or {}
        try:
            used = requests.get(f"{API}/admin/trials", headers=admin).json()["used"]
            r = requests.post(f"{API}/admin/trials/settings", headers=admin, json={"max_places": used})
            assert r.status_code == 200 and r.json()["max_places"] == used
            email = f"test_cap_{uuid.uuid4().hex[:8]}@example.com"
            CREATED_EMAILS.append(email)
            aid = insert_app(email, "pending")
            r = requests.post(f"{API}/admin/trials/{aid}/approve", headers=admin)
            assert r.status_code == 409, r.text
            r = requests.post(f"{API}/admin/trials/{aid}/reject", headers=admin)
            assert r.status_code == 200 and r.json()["state"] == "rejected"
        finally:
            requests.post(f"{API}/admin/trials/settings", headers=admin, json={"max_places": prev.get("max_places")})

    def test_approve_example_email_502_reverts(self, admin):
        email = f"test_apr_{uuid.uuid4().hex[:8]}@example.com"
        CREATED_EMAILS.append(email)
        aid = insert_app(email, "pending")
        r = requests.post(f"{API}/admin/trials/{aid}/approve", headers=admin, timeout=60)
        status = db.trial_applications.find_one({"_id": ObjectId(aid)})["status"]
        if r.status_code == 502:
            assert status == "pending"
        else:
            assert r.status_code == 200 and status == "approved"

    def test_bad_app_id_404(self, admin):
        assert requests.post(f"{API}/admin/trials/notanid/approve", headers=admin).status_code == 404


# --- Iteration 12: invite email via PUBLIC_APP_URL (no Origin header) ---
class TestInviteEmail:
    def test_approve_and_resend_delivered_no_origin(self, admin):
        email = f"delivered+test{uuid.uuid4().hex[:6]}@resend.dev"
        CREATED_EMAILS.append(email)
        r = requests.post(f"{API}/trial/apply", json={"name": "TEST_Invite", "email": email})
        assert r.status_code == 200
        a = db.trial_applications.find_one({"email": email})
        CREATED_APP_IDS.append(a["_id"])
        aid = str(a["_id"])
        time.sleep(5)  # apply sends no email, but earlier tests may have used the burst quota
        r = requests.post(f"{API}/admin/trials/{aid}/approve", headers=admin, timeout=60)
        assert r.status_code == 200, r.text[:200]
        d = r.json()
        assert d["state"] == "invited" and d["invites_sent"] == 1 and d["invite_sent_at"]
        doc = db.trial_applications.find_one({"_id": a["_id"]})
        assert doc["status"] == "approved" and doc.get("token_hash")
        first_hash = doc["token_hash"]
        time.sleep(65)  # email provider rate-limits repeat sends to the same recipient (429 -> 502)
        r = requests.post(f"{API}/admin/trials/{aid}/resend", headers=admin, timeout=60)
        assert r.status_code == 200, r.text[:200]
        assert r.json()["invites_sent"] == 2
        doc = db.trial_applications.find_one({"_id": a["_id"]})
        assert doc["token_hash"] != first_hash  # new token, old link invalid
        r = requests.post(f"{API}/admin/trials/{aid}/revoke", headers=admin)
        assert r.status_code == 200 and r.json()["state"] == "revoked"
