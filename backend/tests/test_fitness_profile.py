# Project SELF - Fitness profile, body illustration, measurements & data isolation tests (iteration 2)
import os
import uuid
from datetime import date, timedelta
import pytest
import requests
from pymongo import MongoClient
from dotenv import dotenv_values

FE = dotenv_values("/app/frontend/.env")
BE = dotenv_values("/app/backend/.env")
BASE_URL = (os.environ.get("EXPO_BACKEND_URL") or FE.get("EXPO_PUBLIC_BACKEND_URL")).rstrip("/")
API = f"{BASE_URL}/api"


def H(t):
    return {"Authorization": f"Bearer {t}"}


@pytest.fixture(scope="module")
def mdb():
    c = MongoClient(BE["MONGO_URL"])
    yield c[BE["DB_NAME"]]
    c.close()


def _mk_user(mdb, created):
    email = f"test_fp_{uuid.uuid4().hex[:8]}@example.com"
    r = requests.post(f"{API}/auth/register", json={"name": "TEST_FP", "email": email, "password": "Passw0rd!"})
    assert r.status_code == 200, r.text
    d = r.json()
    created.append(d["user"]["id"])
    return {"email": email, "token": d["token"], "id": d["user"]["id"]}


@pytest.fixture(scope="module")
def users(mdb):
    created = []
    a = _mk_user(mdb, created)
    b = _mk_user(mdb, created)
    yield a, b
    from bson import ObjectId
    for uid in created:
        mdb.users.delete_one({"_id": ObjectId(uid)})
        for col in ("plans", "workouts", "reviews", "feedback", "fitness_profiles", "measurements"):
            mdb[col].delete_many({"user_id": uid})


BASE = {"age": 30, "gender": "female", "height_cm": 170, "height_unit": "cm", "weight_kg": 70,
        "weight_unit": "kg", "goal_weight_kg": 65, "primary_goal": "fat_loss", "secondary_goal": "strength",
        "experience": "new", "environment": "home", "equipment": ["dumbbells"], "days_per_week": 3,
        "session_minutes": 30, "illustration": "female"}


def put(tok, **over):
    body = {**BASE, **over}
    return requests.put(f"{API}/fitness-profile", json=body, headers=H(tok))


# --- GET empty profile ---
class TestEmptyProfile:
    def test_get_no_profile(self, users):
        r = requests.get(f"{API}/fitness-profile", headers=H(users[0]["token"]))
        assert r.status_code == 200
        d = r.json()
        assert d["exists"] is False
        for k in ("age", "dob", "height_cm", "weight_kg", "goal_weight_kg", "gender"):
            assert d[k] is None, k
        assert "_id" not in d

    def test_illustration_404_without_profile(self, users):
        r = requests.put(f"{API}/fitness-profile/illustration", json={"illustration": "male"}, headers=H(users[0]["token"]))
        assert r.status_code == 404

    def test_unauth(self):
        assert requests.get(f"{API}/fitness-profile").status_code in (401, 403)
        assert requests.get(f"{API}/measurements").status_code in (401, 403)


# --- PUT validation ---
class TestValidation:
    @pytest.mark.parametrize("over", [
        {"age": 12}, {"age": 101}, {"age": None, "dob": None}, {"age": None, "dob": "2020-01-01"},
        {"age": None, "dob": "not-a-date"}, {"height_cm": 89}, {"height_cm": 251}, {"weight_kg": 24},
        {"weight_kg": 401}, {"primary_goal": "flying"}, {"secondary_goal": "fat_loss"},
        {"experience": "pro"}, {"environment": "park"}, {"days_per_week": 1}, {"days_per_week": 6},
        {"session_minutes": 25}, {"height_unit": "m"}, {"weight_unit": "st"}, {"illustration": "robot"},
        {"equipment": ["laser"]}, {"gender": "alien"},
    ])
    def test_invalid(self, users, over):
        r = put(users[1]["token"], **over)
        assert r.status_code == 422, f"{over} -> {r.status_code} {r.text}"


# --- PUT create/update + plan regeneration ---
class TestProfileCRUD:
    def test_create_profile_and_plan(self, users):
        r = put(users[0]["token"])
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["profile"]["exists"] is True and d["profile"]["weight_kg"] == 70
        assert d["plan_regenerated"] is True  # no plan existed
        g = requests.get(f"{API}/fitness-profile", headers=H(users[0]["token"])).json()
        assert g["exists"] is True and g["primary_goal"] == "fat_loss" and g["equipment"] == ["dumbbells"]
        p = requests.get(f"{API}/plan/current", headers=H(users[0]["token"])).json()
        assert p["goal"] == "fat_loss" and p["days_per_week"] == 3

    def test_update_without_regen_keeps_plan(self, users):
        r = put(users[0]["token"], primary_goal="muscle", secondary_goal=None)
        assert r.status_code == 200 and r.json()["plan_regenerated"] is False
        p = requests.get(f"{API}/plan/current", headers=H(users[0]["token"])).json()
        assert p["goal"] == "fat_loss"

    @pytest.mark.parametrize("goal", ["endurance", "athletic", "strength"])
    def test_regen_changes_plan_goal(self, users, goal):
        r = put(users[0]["token"], primary_goal=goal, secondary_goal=None, days_per_week=4, regenerate_plan=True)
        assert r.status_code == 200 and r.json()["plan_regenerated"] is True
        p = requests.get(f"{API}/plan/current", headers=H(users[0]["token"])).json()
        assert p["goal"] == goal and p["days_per_week"] == 4 and len(p["days"]) == 4

    def test_dob_clears_age_and_gym_clears_equipment(self, users):
        dob = (date.today().replace(year=date.today().year - 25) - timedelta(days=2)).isoformat()
        r = put(users[0]["token"], age=40, dob=dob, environment="gym", equipment=["dumbbells", "bench"],
                height_unit="ft", weight_unit="lbs")
        assert r.status_code == 200, r.text
        pr = r.json()["profile"]
        assert pr["age"] is None and pr["dob"] == dob and pr["age_display"] == 25
        assert pr["equipment"] == [] and pr["height_unit"] == "ft" and pr["weight_unit"] == "lbs"

    def test_illustration_update(self, users):
        r = requests.put(f"{API}/fitness-profile/illustration", json={"illustration": "male"}, headers=H(users[0]["token"]))
        assert r.status_code == 200
        assert requests.get(f"{API}/fitness-profile", headers=H(users[0]["token"])).json()["illustration"] == "male"
        bad = requests.put(f"{API}/fitness-profile/illustration", json={"illustration": "x"}, headers=H(users[0]["token"]))
        assert bad.status_code == 422


# --- Measurements + isolation ---
class TestMeasurements:
    def test_validation(self, users):
        t = users[0]["token"]
        today = date.today().isoformat()
        assert requests.post(f"{API}/measurements", json={"date": today}, headers=H(t)).status_code == 422
        fut = (date.today() + timedelta(days=5)).isoformat()
        assert requests.post(f"{API}/measurements", json={"date": fut, "weight_kg": 70}, headers=H(t)).status_code == 422
        assert requests.post(f"{API}/measurements", json={"date": "2025-13-40", "weight_kg": 70}, headers=H(t)).status_code == 422
        assert requests.post(f"{API}/measurements", json={"date": today, "weight_kg": 500}, headers=H(t)).status_code == 422
        assert requests.post(f"{API}/measurements", json={"date": today, "arm_cm": 2}, headers=H(t)).status_code == 422

    def test_create_sorted_and_profile_weight_sync(self, users):
        t = users[0]["token"]
        today = date.today()
        r1 = requests.post(f"{API}/measurements", json={"date": today.isoformat(), "weight_kg": 69.5, "waist_cm": 80}, headers=H(t))
        assert r1.status_code == 200, r1.text
        assert r1.json()["weight_kg"] == 69.5 and "_id" not in r1.json()
        assert requests.get(f"{API}/fitness-profile", headers=H(t)).json()["weight_kg"] == 69.5
        # older entry should NOT overwrite profile weight
        old = (today - timedelta(days=10)).isoformat()
        r2 = requests.post(f"{API}/measurements", json={"date": old, "weight_kg": 72}, headers=H(t))
        assert r2.status_code == 200
        assert requests.get(f"{API}/fitness-profile", headers=H(t)).json()["weight_kg"] == 69.5
        lst = requests.get(f"{API}/measurements", headers=H(t)).json()
        dates = [m["date"] for m in lst]
        assert dates == sorted(dates) and len(lst) == 2
        pytest.mids = [r1.json()["id"], r2.json()["id"]]

    def test_isolation(self, users):
        a, b = users
        assert requests.get(f"{API}/measurements", headers=H(b["token"])).json() == []
        gb = requests.get(f"{API}/fitness-profile", headers=H(b["token"])).json()
        assert gb["exists"] is False
        r = requests.delete(f"{API}/measurements/{pytest.mids[0]}", headers=H(b["token"]))
        assert r.status_code == 404
        assert len(requests.get(f"{API}/measurements", headers=H(a["token"])).json()) == 2

    def test_delete_own(self, users):
        t = users[0]["token"]
        r = requests.delete(f"{API}/measurements/{pytest.mids[1]}", headers=H(t))
        assert r.status_code == 200
        assert requests.delete(f"{API}/measurements/{pytest.mids[1]}", headers=H(t)).status_code == 404
        assert requests.delete(f"{API}/measurements/badid", headers=H(t)).status_code == 404
        assert len(requests.get(f"{API}/measurements", headers=H(t)).json()) == 1
