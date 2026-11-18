# Project SELF - iteration 3 fix verification: favourites-before-setup, admin curated edit, measurement weight resync,
# recipe diet/allergen inheritance, protein-aware meal plan
import os
import uuid
from datetime import date, timedelta
import pytest
import requests
from dotenv import dotenv_values

FE = dotenv_values("/app/frontend/.env")
BASE_URL = (os.environ.get("EXPO_BACKEND_URL") or FE.get("EXPO_BACKEND_URL") or FE.get("EXPO_PUBLIC_BACKEND_URL")).rstrip("/")
API = f"{BASE_URL}/api"
TODAY = date.today().isoformat()
MEAT_ANIMAL = {"meat", "fish", "egg"}


def H(t):
    return {"Authorization": f"Bearer {t}"}


def mk_user():
    email = f"test_nut_{uuid.uuid4().hex[:8]}@example.com"
    r = requests.post(f"{API}/auth/register", json={"name": "TEST_NUT", "email": email, "password": "Passw0rd!"})
    assert r.status_code == 200, r.text
    return r.json()["token"]


def fp(t, age, h, w, goal="fat_loss"):
    body = {"age": age, "height_cm": h, "weight_kg": w, "primary_goal": goal, "experience": "new",
            "environment": "home", "equipment": [], "days_per_week": 3, "session_minutes": 45}
    r = requests.put(f"{API}/fitness-profile", json=body, headers=H(t))
    assert r.status_code == 200, r.text


def np_(t, **kw):
    body = {"metabolic_setting": "female", "activity_level": "moderate", "goal": "fat_loss", "diet_types": [],
            "workout_frequency": 3, "workout_minutes": 45}
    body.update(kw)
    r = requests.put(f"{API}/nutrition/profile", json=body, headers=H(t))
    assert r.status_code == 200, r.text


def find_food(t, q, key):
    r = requests.get(f"{API}/nutrition/foods", params={"q": q}, headers=H(t))
    assert r.status_code == 200
    f = next((x for x in r.json() if x.get("key") == key), None)
    assert f, f"{key} not found"
    return f


@pytest.fixture(scope="module")
def admin():
    r = requests.post(f"{API}/auth/login", json={"email": "admin@projectself.app", "password": "Admin@12345"})
    if r.status_code != 200:
        pytest.skip("admin login failed")
    return r.json()["token"]


# FIX 1: favourite before setup
class TestFavBeforeSetup:
    def test_fav_then_targets_diary_profile_plan(self):
        t = mk_user()
        foods = requests.get(f"{API}/nutrition/foods", params={"q": "milk"}, headers=H(t)).json()
        fid = foods[0]["id"]
        r = requests.post(f"{API}/nutrition/favourites/{fid}", headers=H(t))
        assert r.status_code == 200 and r.json()["favourite"] is True
        p = requests.get(f"{API}/nutrition/profile", headers=H(t))
        assert p.status_code == 200 and p.json()["exists"] is False
        tg = requests.get(f"{API}/nutrition/targets", headers=H(t))
        assert tg.status_code == 200, tg.text
        dy = requests.get(f"{API}/nutrition/diary", params={"date": TODAY}, headers=H(t))
        assert dy.status_code == 200, dy.text
        d = requests.get(f"{API}/nutrition/foods/{fid}", headers=H(t))
        assert d.status_code == 200 and d.json()["favourite"] is True
        q = requests.get(f"{API}/nutrition/foods/quick", headers=H(t))
        assert q.status_code == 200 and any(x["id"] == fid for x in q.json()["favourites"])
        mp = requests.get(f"{API}/nutrition/meal-plan", headers=H(t))
        assert mp.status_code == 400 and "Complete your nutrition setup first" in mp.text
        # now setup: favourite preserved, exists true
        fp(t, 30, 160, 65); np_(t)
        p = requests.get(f"{API}/nutrition/profile", headers=H(t)).json()
        assert p["exists"] is True and fid in p.get("favourite_foods", [])
        assert requests.get(f"{API}/nutrition/targets", headers=H(t)).json().get("ready") is True


# FIX 2: admin edit of curated food keeps metadata
class TestAdminCuratedEdit:
    def test_edit_toned_milk_keeps_metadata(self, admin):
        lst = requests.get(f"{API}/admin/foods", params={"q": "Toned milk"}, headers=H(admin)).json()
        f = next((x for x in lst if x["name"].lower().startswith("toned milk")), None)
        assert f, "Toned milk not found"
        full = requests.get(f"{API}/nutrition/foods/{f['id']}", headers=H(admin)).json()
        orig = {k: full.get(k) for k in ("name", "brand", "category", "kcal", "protein", "carbs", "fat", "fibre", "diet",
                                         "allergens", "servings", "density", "cuisine", "state", "source")}
        body = {"name": orig["name"], "brand": orig["brand"], "category": orig["category"], "serving_label": "100 g",
                "serving_g": 100, "kcal": orig["kcal"] + 1, "protein": orig["protein"], "carbs": orig["carbs"],
                "fat": orig["fat"], "fibre": orig["fibre"] or 0, "diet": orig["diet"], "allergens": []}
        try:
            r = requests.put(f"{API}/admin/foods/{f['id']}", json=body, headers=H(admin))
            assert r.status_code == 200, r.text
            after = requests.get(f"{API}/nutrition/foods/{f['id']}", headers=H(admin)).json()
            print("ORIG", orig); print("AFTER", {k: after.get(k) for k in orig})
            assert after["kcal"] == orig["kcal"] + 1
            for k in ("allergens", "servings", "density", "cuisine", "state", "source", "diet", "category"):
                assert after.get(k) == orig[k], f"{k} changed: {orig[k]} -> {after.get(k)}"
        finally:
            body["kcal"] = orig["kcal"]
            rr = requests.put(f"{API}/admin/foods/{f['id']}", json=body, headers=H(admin))
            assert rr.status_code == 200
            assert requests.get(f"{API}/nutrition/foods/{f['id']}", headers=H(admin)).json()["kcal"] == orig["kcal"]


# FIX 3: measurement PUT/DELETE re-sync weight
class TestMeasurementResync:
    def test_put_delete_resync(self):
        t = mk_user(); fp(t, 30, 160, 65); np_(t)
        d1 = (date.today() - timedelta(days=5)).isoformat()
        m1 = requests.post(f"{API}/measurements", json={"date": d1, "weight_kg": 70}, headers=H(t)).json()
        m2 = requests.post(f"{API}/measurements", json={"date": TODAY, "weight_kg": 68}, headers=H(t)).json()
        w = lambda: requests.get(f"{API}/nutrition/targets", headers=H(t)).json()["inputs"]["weight_kg"]
        fw = lambda: requests.get(f"{API}/fitness-profile", headers=H(t)).json()
        assert w() == 68
        r = requests.put(f"{API}/measurements/{m2['id']}", json={"date": TODAY, "weight_kg": 66.5}, headers=H(t))
        assert r.status_code == 200
        assert w() == 66.5
        prof = fw(); print("FP", prof)
        assert (prof.get("profile") or prof).get("weight_kg") == 66.5
        r = requests.delete(f"{API}/measurements/{m2['id']}", headers=H(t))
        assert r.status_code == 200
        assert w() == 70
        assert (fw().get("profile") or fw()).get("weight_kg") == 70
        # editing older measurement to a newer date makes it latest
        r = requests.put(f"{API}/measurements/{m1['id']}", json={"date": TODAY, "weight_kg": 71}, headers=H(t))
        assert r.status_code == 200 and w() == 71


# FIX 4: recipe inherits diet and allergens
class TestRecipeInheritance:
    def test_chicken_paneer_recipe(self):
        t = mk_user(); fp(t, 30, 160, 65); np_(t, diet_types=["vegan"])
        ch = find_food(t, "chicken", "chicken_cooked"); pa = find_food(t, "paneer", "paneer")
        r = requests.post(f"{API}/nutrition/recipes", json={"name": "TEST_ChickenPaneer", "servings": 2, "ingredients": [
            {"food_id": ch["id"], "quantity": 100, "unit": "g"}, {"food_id": pa["id"], "quantity": 50, "unit": "g"}]}, headers=H(t))
        assert r.status_code == 200, r.text
        rec = r.json(); print(rec)
        assert rec["diet"] == "meat"
        assert "dairy" in rec["allergens"]
        d = requests.get(f"{API}/nutrition/foods/{rec['id']}", headers=H(t)).json()
        assert d["fits_preferences"] is False
        # update with only paneer -> vegetarian
        r = requests.put(f"{API}/nutrition/recipes/{rec['id']}", json={"name": "TEST_Paneer", "servings": 1, "ingredients": [
            {"food_id": pa["id"], "quantity": 50, "unit": "g"}]}, headers=H(t))
        assert r.status_code == 200 and r.json()["diet"] == "veg" and r.json()["allergens"] == ["dairy"]


# FIX 5: protein-aware meal plan for profile A
class TestProteinBoost:
    def test_profile_a_plan(self):
        t = mk_user(); fp(t, 30, 160, 65); np_(t, diet_types=["vegetarian"])
        tg = requests.get(f"{API}/nutrition/targets", headers=H(t)).json()
        prot_t = tg["macros"]["protein_g"]; cal_t = tg["calorie_target"]
        print("targets", cal_t, prot_t)
        r = requests.post(f"{API}/nutrition/meal-plan/generate", json={"date": TODAY}, headers=H(t))
        assert r.status_code == 200, r.text
        plan = r.json()
        print("plan totals", plan["totals"], [m["name"] + ":" + ",".join(i["name"] for i in m["items"]) for m in plan["meals"]])
        assert plan["totals"]["protein"] >= 0.85 * prot_t
        assert abs(plan["totals"]["kcal"] - cal_t) <= 0.1 * cal_t
        assert any("protein boost" in i["name"] for m in plan["meals"] for i in m["items"])
        ids = {i["food_id"] for m in plan["meals"] for i in m["items"]}
        for fid in ids:
            f = requests.get(f"{API}/nutrition/foods/{fid}", headers=H(t)).json()
            assert f["diet"] not in MEAT_ANIMAL, f"{f['name']} not vegetarian"
        # several regenerations remain compliant & boosted
        for _ in range(3):
            p = requests.post(f"{API}/nutrition/meal-plan/generate", json={"date": TODAY}, headers=H(t)).json()
            print("regen", p["totals"])
            assert p["totals"]["protein"] >= 0.8 * prot_t
