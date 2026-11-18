# Project SELF - iteration 4 follow-up verification: vegetarian protein boost (Profile A x3), admin PUT without category,
# measurement PUT future date, meal-plan regenerate variety
import os
import uuid
from datetime import date, timedelta
import pytest
import requests
from bson import ObjectId
from dotenv import dotenv_values
from pymongo import MongoClient

FE = dotenv_values("/app/frontend/.env")
BASE_URL = (os.environ.get("EXPO_BACKEND_URL") or FE.get("EXPO_BACKEND_URL") or FE.get("EXPO_PUBLIC_BACKEND_URL")).rstrip("/")
API = f"{BASE_URL}/api"
TODAY = date.today().isoformat()
NON_VEG = {"meat", "fish", "egg"}
BE = dotenv_values("/app/backend/.env")
DB = MongoClient(BE["MONGO_URL"])[BE["DB_NAME"]]
CREATED = []  # user ids created by this module


def H(t):
    return {"Authorization": f"Bearer {t}"}


@pytest.fixture(scope="module", autouse=True)
def cleanup_users():
    yield
    for col in ["fitness_profiles", "nutrition_profiles", "nutrition_calcs", "food_entries", "water_logs", "meal_plans",
                "measurements", "plans", "workouts"]:
        DB[col].delete_many({"user_id": {"$in": CREATED}})
    DB.foods.delete_many({"owner_id": {"$in": CREATED}})
    n = DB.users.delete_many({"_id": {"$in": [ObjectId(i) for i in CREATED]}}).deleted_count
    print(f"cleanup: deleted {n} users of {len(CREATED)}")


def mk_profile_a():
    email = f"test_it4_{uuid.uuid4().hex[:8]}@example.com"
    r = requests.post(f"{API}/auth/register", json={"name": "TEST_IT4", "email": email, "password": "Passw0rd!"})
    assert r.status_code == 200, r.text
    t = r.json()["token"]
    CREATED.append(r.json()["user"]["id"])
    r = requests.put(f"{API}/fitness-profile", json={"age": 30, "height_cm": 160, "weight_kg": 65, "primary_goal": "fat_loss",
                     "experience": "new", "environment": "home", "equipment": [], "days_per_week": 3, "session_minutes": 45}, headers=H(t))
    assert r.status_code == 200, r.text
    r = requests.put(f"{API}/nutrition/profile", json={"metabolic_setting": "female", "activity_level": "moderate", "goal": "fat_loss",
                     "diet_types": ["vegetarian"], "meals_per_day": 4, "workout_frequency": 3, "workout_minutes": 45}, headers=H(t))
    assert r.status_code == 200, r.text
    return t


def check_plan(t, plan, prot_t, cal_t, label):
    tot = plan["totals"]
    items = [i for m in plan["meals"] for i in m["items"]]
    print(f"{label}: protein {tot['protein']}/{prot_t} ({tot['protein'] / prot_t:.0%}) kcal {tot['kcal']}/{cal_t} | "
          + " ; ".join(f"{m['slot']}={m['name']}[" + ",".join(f"{i['name']} {i['grams']}g" for i in m['items']) + "]" for m in plan["meals"]))
    for fid in {i["food_id"] for i in items}:
        f = requests.get(f"{API}/nutrition/foods/{fid}", headers=H(t)).json()
        assert f["diet"] not in NON_VEG, f"{f['name']} ({f['diet']}) not vegetarian"
    assert tot["protein"] >= 0.85 * prot_t, f"{label}: protein {tot['protein']} < 85% of {prot_t}"
    return tot


# Protein boost: Profile A, 3 fresh users, GET meal-plan
class TestProteinBoostProfileA:
    @pytest.mark.parametrize("n", [1, 2, 3])
    def test_profile_a_get_plan(self, n):
        t = mk_profile_a()
        tg = requests.get(f"{API}/nutrition/targets", headers=H(t)).json()
        prot_t, cal_t = tg["macros"]["protein_g"], tg["calorie_target"]
        assert prot_t == 130, f"protein target {prot_t}"
        r = requests.get(f"{API}/nutrition/meal-plan", params={"date": TODAY}, headers=H(t))
        assert r.status_code == 200, r.text
        tot = check_plan(t, r.json(), prot_t, cal_t, f"user{n}")
        assert len(r.json()["meals"]) == 4
        print(f"user{n} kcal deviation {(tot['kcal'] - cal_t) / cal_t:+.1%}")


# Regenerate variety: 2 calls in a row differ most of the time
class TestRegenerateVariety:
    def test_back_to_back_differs(self):
        t = mk_profile_a()
        tg = requests.get(f"{API}/nutrition/targets", headers=H(t)).json()
        sig = lambda p: tuple((m["name"], tuple((i["name"], i["grams"]) for i in m["items"])) for m in p["meals"])
        diff, low = 0, []
        pairs = 6
        for k in range(pairs):
            a = requests.post(f"{API}/nutrition/meal-plan/generate", json={"date": TODAY}, headers=H(t)).json()
            b = requests.post(f"{API}/nutrition/meal-plan/generate", json={"date": TODAY}, headers=H(t)).json()
            diff += sig(a) != sig(b)
            for p in (a, b):
                if p["totals"]["protein"] < 0.85 * tg["macros"]["protein_g"]:
                    low.append(p["totals"]["protein"])
        print(f"different pairs {diff}/{pairs}; regen plans below 85% protein: {low}")
        assert diff >= pairs * 0.6


# Admin PUT without category keeps curated category (Toned milk), restored afterwards
class TestAdminNoCategory:
    def test_toned_milk_without_category(self):
        r = requests.post(f"{API}/auth/login", json={"email": "admin@projectself.app", "password": "Admin@12345"})
        if r.status_code != 200:
            pytest.skip("admin login failed")
        a = r.json()["token"]
        lst = requests.get(f"{API}/admin/foods", params={"q": "Toned milk"}, headers=H(a)).json()
        f = next((x for x in lst if x["name"].lower().startswith("toned milk")), None)
        assert f, "Toned milk not found"
        raw = DB.foods.find_one({"_id": ObjectId(f["id"])})
        full = requests.get(f"{API}/nutrition/foods/{f['id']}", headers=H(a)).json()
        body = {"name": full["name"], "brand": full.get("brand"), "serving_label": "100 g", "serving_g": 100,
                "kcal": full["kcal"] + 1, "protein": full["protein"], "carbs": full["carbs"], "fat": full["fat"],
                "fibre": full.get("fibre") or 0, "diet": full["diet"], "allergens": []}  # no category
        try:
            r = requests.put(f"{API}/admin/foods/{f['id']}", json=body, headers=H(a))
            assert r.status_code == 200, r.text
            after = requests.get(f"{API}/nutrition/foods/{f['id']}", headers=H(a)).json()
            print("category before/after:", full["category"], "->", after["category"])
            assert after["kcal"] == full["kcal"] + 1
            assert after["category"] == full["category"] != "My foods"
            for k in ("allergens", "servings", "density", "cuisine", "state", "source", "diet"):
                assert after.get(k) == full.get(k), f"{k} changed"
        finally:
            DB.foods.replace_one({"_id": raw["_id"]}, raw)  # exact restore of original document
            restored = DB.foods.find_one({"_id": raw["_id"]})
            assert restored == raw


# Measurement PUT with a future date -> 422
class TestMeasurementPutFuture:
    def test_put_future_date(self):
        t = mk_profile_a()
        m = requests.post(f"{API}/measurements", json={"date": TODAY, "weight_kg": 65}, headers=H(t))
        assert m.status_code == 200, m.text
        mid = m.json()["id"]
        fut = (date.today() + timedelta(days=5)).isoformat()
        r = requests.put(f"{API}/measurements/{mid}", json={"date": fut, "weight_kg": 64}, headers=H(t))
        print(r.status_code, r.text)
        assert r.status_code == 422 and "future" in r.text.lower()
        lst = requests.get(f"{API}/measurements", headers=H(t)).json()
        cur = next(x for x in lst if x["id"] == mid)
        assert cur["date"] == TODAY and cur["weight_kg"] == 65
        ok = requests.put(f"{API}/measurements/{mid}", json={"date": TODAY, "weight_kg": 64}, headers=H(t))
        assert ok.status_code == 200 and ok.json()["weight_kg"] == 64
