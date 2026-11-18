# Project SELF - Nutrition: targets acceptance, safety, meal plan diet rules, diary, recipes, isolation, admin (iteration 2)
import os
import uuid
from datetime import date, timedelta
import pytest
import requests
from dotenv import dotenv_values

FE = dotenv_values("/app/frontend/.env")
BASE_URL = (os.environ.get("EXPO_BACKEND_URL") or FE.get("EXPO_PUBLIC_BACKEND_URL")).rstrip("/")
API = f"{BASE_URL}/api"
TODAY = date.today().isoformat()
YDAY = (date.today() - timedelta(days=1)).isoformat()
MEAT_ANIMAL = {"meat", "fish", "egg"}


def H(t):
    return {"Authorization": f"Bearer {t}"}


def mk_user():
    email = f"test_nut_{uuid.uuid4().hex[:8]}@example.com"
    r = requests.post(f"{API}/auth/register", json={"name": "TEST_NUT", "email": email, "password": "Passw0rd!"})
    assert r.status_code == 200, r.text
    return r.json()["token"]


def fp(t, age, h, w, goal="fat_loss", gw=None):
    body = {"age": age, "height_cm": h, "weight_kg": w, "primary_goal": goal, "experience": "new",
            "environment": "home", "equipment": [], "days_per_week": 3, "session_minutes": 45, "goal_weight_kg": gw}
    r = requests.put(f"{API}/fitness-profile", json=body, headers=H(t))
    assert r.status_code == 200, r.text


def np_(t, **kw):
    body = {"metabolic_setting": "female", "activity_level": "moderate", "goal": "fat_loss", "diet_types": [], "workout_frequency": 3, "workout_minutes": 45}
    body.update(kw)
    r = requests.put(f"{API}/nutrition/profile", json=body, headers=H(t))
    assert r.status_code == 200, r.text
    return r.json()


def targets(t):
    r = requests.get(f"{API}/nutrition/targets", headers=H(t))
    assert r.status_code == 200, r.text
    return r.json()


def macro_ok(tg):
    m = tg["macros"]
    return abs(m["protein_g"] * 4 + m["carbs_g"] * 4 + m["fat_g"] * 9 - tg["calorie_target"]) <= 10


def food_id(t, q, key):
    r = requests.get(f"{API}/nutrition/foods", params={"q": q}, headers=H(t))
    assert r.status_code == 200
    f = next((x for x in r.json() if x.get("key") == key), None)
    assert f, f"{key} not found"
    return f


# --- Acceptance: calculations ---
class TestAcceptance:
    def test_profile_a_female_fat_loss_veg(self):
        t = mk_user(); fp(t, 30, 160, 65); np_(t, diet_types=["vegetarian"])
        tg = targets(t)
        assert tg["bmr"] == 1339 and abs(tg["tdee"] - 2075) <= 1
        assert 1200 <= tg["calorie_target"] < tg["tdee"] and macro_ok(tg)
        plan = requests.get(f"{API}/nutrition/meal-plan", headers=H(t)).json()
        assert plan["meals"]
        for m in plan["meals"]:
            for it in m["items"]:
                assert it["grams"] > 0 and "kcal" in it
                f = requests.get(f"{API}/nutrition/foods/{it['food_id']}", headers=H(t)).json()
                assert f["diet"] not in MEAT_ANIMAL, f"veg plan has {f['name']}"

    def test_profile_b_male_muscle_gain(self):
        t = mk_user(); fp(t, 28, 175, 75, goal="muscle"); np_(t, metabolic_setting="male", activity_level="very", goal="muscle_gain", diet_types=["non_veg"])
        tg = targets(t)
        # Mifflin male: 10*75 + 6.25*175 - 5*28 + 5 = 1708.75 (review expectation of 1694 is arithmetically off)
        assert tg["bmr"] == 1709 and abs(tg["tdee"] - round(1708.75 * 1.725)) <= 1
        assert tg["calorie_target"] - tg["tdee"] in range(240, 261) and macro_ok(tg)

    def test_profile_c_female_maintain_vegan(self):
        t = mk_user(); fp(t, 35, 155, 58, goal="general"); np_(t, activity_level="light", goal="maintain", diet_types=["vegan"])
        tg = targets(t)
        # Mifflin female: 580 + 968.75 - 175 - 161 = 1212.75
        assert tg["bmr"] == 1213 and abs(tg["calorie_target"] - tg["tdee"]) <= 10 and macro_ok(tg)
        plan = requests.get(f"{API}/nutrition/meal-plan", headers=H(t)).json()
        for m in plan["meals"]:
            for it in m["items"]:
                f = requests.get(f"{API}/nutrition/foods/{it['food_id']}", headers=H(t)).json()
                assert f["diet"] == "vegan" and "dairy" not in f.get("allergens", []), f"vegan plan has {f['name']}"
        # replace, generate, scale, log
        slot = plan["meals"][0]["slot"]
        rp = requests.post(f"{API}/nutrition/meal-plan/replace", json={"date": TODAY, "slot": slot}, headers=H(t))
        assert rp.status_code == 200 and len(rp.json()["meals"]) == len(plan["meals"])
        g = requests.post(f"{API}/nutrition/meal-plan/generate", json={"date": TODAY}, headers=H(t))
        assert g.status_code == 200
        p2 = g.json()
        meals = [{"slot": m["slot"], "name": m["name"], "items": [{"food_id": i["food_id"], "grams": round(i["grams"] * 1.1)} for i in m["items"]]} for m in p2["meals"]]
        s = requests.put(f"{API}/nutrition/meal-plan", json={"date": TODAY, "meals": meals}, headers=H(t))
        assert s.status_code == 200 and s.json()["totals"]["kcal"] > p2["totals"]["kcal"]
        lg = requests.post(f"{API}/nutrition/meal-plan/log", json={"date": TODAY, "slot": slot}, headers=H(t))
        assert lg.status_code == 200 and lg.json()["logged"] >= 1
        d = requests.get(f"{API}/nutrition/diary", params={"date": TODAY}, headers=H(t)).json()
        assert len(d["entries"]) == lg.json()["logged"]

    def test_weight_change_recalc_and_history(self):
        t = mk_user(); fp(t, 30, 160, 65); np_(t)
        b1 = targets(t)["bmr"]
        fp(t, 30, 160, 70)
        tg = targets(t)
        assert tg["bmr"] == b1 + 50 and len(tg["history"]) >= 2
        r = requests.post(f"{API}/measurements", json={"date": TODAY, "weight_kg": 60}, headers=H(t))
        assert r.status_code == 200
        tg2 = targets(t)
        assert tg2["inputs"]["weight_kg"] == 60 and len(tg2["history"]) >= 3


# --- Safety ---
class TestSafety:
    def test_under18(self):
        t = mk_user(); fp(t, 16, 165, 55); np_(t)
        tg = targets(t)
        assert tg["restricted"] == "under18" and tg["calorie_target"] is None

    def test_ed_concern(self):
        t = mk_user(); fp(t, 25, 165, 60); np_(t, ed_concern=True)
        tg = targets(t)
        assert tg["hide_numbers"] is True and tg["calorie_target"] is None

    def test_pregnancy_and_diabetes(self):
        t = mk_user(); fp(t, 25, 165, 60); np_(t, pregnancy="pregnant")
        assert targets(t)["calorie_target"] is None
        np_(t, medical_conditions=["diabetes"])
        assert targets(t)["calorie_target"] is None


# --- Diary, units, water, favourites, custom foods, recipes, isolation ---
class TestDiary:
    @pytest.fixture(scope="class")
    def two(self):
        a, b = mk_user(), mk_user()
        fp(a, 30, 160, 65); np_(a)
        return a, b

    def test_units_and_totals(self, two):
        a, _ = two
        rice = food_id(a, "rice", "rice_white_cooked")
        e1 = requests.post(f"{API}/nutrition/entries", json={"date": TODAY, "meal": "lunch", "food_id": rice["id"], "quantity": 200, "unit": "g"}, headers=H(a)).json()
        assert abs(e1["kcal"] - 260) <= 1
        e2 = requests.post(f"{API}/nutrition/entries", json={"date": TODAY, "meal": "dinner", "food_id": rice["id"], "quantity": 1, "unit": "srv0"}, headers=H(a)).json()
        assert abs(e2["kcal"] - 130 * 1.6) <= 1
        milk = food_id(a, "milk", "milk_toned")
        e3 = requests.post(f"{API}/nutrition/entries", json={"date": TODAY, "meal": "breakfast", "food_id": milk["id"], "quantity": 250, "unit": "ml"}, headers=H(a))
        assert e3.status_code == 200 and abs(e3.json()["kcal"] - 58 * 2.575) <= 1.5
        bad = requests.post(f"{API}/nutrition/entries", json={"date": TODAY, "meal": "lunch", "food_id": rice["id"], "quantity": 1, "unit": "ml"}, headers=H(a))
        assert bad.status_code == 422
        d = requests.get(f"{API}/nutrition/diary", params={"date": TODAY}, headers=H(a)).json()
        assert abs(d["totals"]["kcal"] - (e1["kcal"] + e2["kcal"] + e3.json()["kcal"])) <= 1
        u = requests.put(f"{API}/nutrition/entries/{e1['id']}", json={"quantity": 100, "unit": "g"}, headers=H(a))
        assert u.status_code == 200 and abs(u.json()["kcal"] - 130) <= 1
        # isolation
        _, b = two
        assert requests.put(f"{API}/nutrition/entries/{e1['id']}", json={"quantity": 1, "unit": "g"}, headers=H(b)).status_code == 404
        assert requests.delete(f"{API}/nutrition/entries/{e1['id']}", headers=H(b)).status_code == 404
        assert requests.delete(f"{API}/nutrition/entries/{e2['id']}", headers=H(a)).status_code == 200
        d2 = requests.get(f"{API}/nutrition/diary", params={"date": TODAY}, headers=H(a)).json()
        assert len(d2["entries"]) == 2

    def test_copy_water_fav_quick(self, two):
        a, b = two
        cp = requests.post(f"{API}/nutrition/diary/copy", json={"from_date": TODAY, "to_date": YDAY}, headers=H(a))
        assert cp.status_code == 200 and cp.json()["copied"] >= 1
        assert requests.post(f"{API}/nutrition/diary/copy", json={"from_date": "2020-01-01", "to_date": TODAY}, headers=H(a)).status_code == 404
        w = requests.post(f"{API}/nutrition/water", json={"date": TODAY, "ml": 250}, headers=H(a)).json()
        assert requests.get(f"{API}/nutrition/diary", params={"date": TODAY}, headers=H(a)).json()["water_total"] == 250
        assert requests.delete(f"{API}/nutrition/water/{w['id']}", headers=H(b)).status_code == 404
        assert requests.delete(f"{API}/nutrition/water/{w['id']}", headers=H(a)).status_code == 200
        rice = food_id(a, "rice", "rice_white_cooked")
        assert requests.post(f"{API}/nutrition/favourites/{rice['id']}", headers=H(a)).json()["favourite"] is True
        q = requests.get(f"{API}/nutrition/foods/quick", headers=H(a)).json()
        assert any(f["id"] == rice["id"] for f in q["favourites"]) and q["recent"]

    def test_fav_without_nutrition_setup_does_not_break_targets(self, two):
        _, b = two
        fp(b, 30, 160, 65)
        rice = food_id(b, "rice", "rice_white_cooked")
        requests.post(f"{API}/nutrition/favourites/{rice['id']}", headers=H(b))
        r = requests.get(f"{API}/nutrition/targets", headers=H(b))
        assert r.status_code == 200, f"targets after favourite w/o setup: {r.status_code} {r.text[:200]}"
        d = requests.get(f"{API}/nutrition/diary", headers=H(b))
        assert d.status_code == 200, f"diary: {d.status_code}"

    def test_custom_food_and_recipe(self, two):
        a, b = two
        cf = requests.post(f"{API}/nutrition/foods", json={"name": "TEST_bar", "serving_g": 50, "kcal": 200, "protein": 10, "carbs": 20, "fat": 8}, headers=H(a))
        assert cf.status_code == 200 and cf.json()["kcal"] == 400.0
        fid = cf.json()["id"]
        assert requests.get(f"{API}/nutrition/foods/{fid}", headers=H(b)).status_code == 404
        assert requests.put(f"{API}/nutrition/foods/{fid}", json={"name": "x", "serving_g": 50, "kcal": 1, "protein": 0, "carbs": 0, "fat": 0}, headers=H(b)).status_code == 404
        assert requests.delete(f"{API}/nutrition/foods/{fid}", headers=H(b)).status_code == 404
        rice = food_id(a, "rice", "rice_white_cooked")
        assert requests.delete(f"{API}/nutrition/foods/{rice['id']}", headers=H(a)).status_code == 403
        rc = requests.post(f"{API}/nutrition/recipes", json={"name": "TEST_recipe", "servings": 2, "ingredients": [
            {"food_id": rice["id"], "quantity": 200, "unit": "g"}, {"food_id": fid, "quantity": 100, "unit": "g"}]}, headers=H(a))
        assert rc.status_code == 200, rc.text
        r = rc.json()
        assert r["servings"][0]["g"] == 150 and abs(r["kcal"] - (260 + 400) / 300 * 100) <= 0.5
        assert requests.put(f"{API}/nutrition/foods/{fid}", json={"name": "TEST_bar2", "serving_g": 100, "kcal": 300, "protein": 10, "carbs": 20, "fat": 8}, headers=H(a)).json()["kcal"] == 300
        assert requests.delete(f"{API}/nutrition/foods/{fid}", headers=H(a)).status_code == 200

    def test_analytics_assistant(self, two):
        a, _ = two
        for d in (7, 30, 90):
            r = requests.get(f"{API}/nutrition/analytics", params={"days": d}, headers=H(a))
            assert r.status_code == 200 and len(r.json()["series"]) == d
        s = requests.post(f"{API}/nutrition/assistant", json={"question": "What should I eat for dinner?"}, headers=H(a))
        assert s.status_code == 200 and s.text


# --- Admin foods ---
class TestAdmin:
    def test_admin_foods(self):
        u = mk_user()
        assert requests.get(f"{API}/admin/foods", headers=H(u)).status_code == 403
        at = requests.post(f"{API}/auth/login", json={"email": "admin@projectself.app", "password": "Admin@12345"}).json()["token"]
        lst = requests.get(f"{API}/admin/foods", headers=H(at))
        assert lst.status_code == 200
        c = requests.post(f"{API}/admin/foods", json={"name": "TEST_admin_food", "serving_g": 100, "kcal": 100, "protein": 1, "carbs": 1, "fat": 1}, headers=H(at))
        assert c.status_code == 200, c.text
        fid = c.json()["id"]
        assert requests.put(f"{API}/admin/foods/{fid}", json={"name": "TEST_admin_food2", "serving_g": 100, "kcal": 120, "protein": 1, "carbs": 1, "fat": 1}, headers=H(at)).status_code == 200
        assert requests.get(f"{API}/nutrition/foods", params={"q": "TEST_admin_food2"}, headers=H(u)).json()
        assert requests.delete(f"{API}/admin/foods/{fid}", headers=H(at)).status_code == 200
