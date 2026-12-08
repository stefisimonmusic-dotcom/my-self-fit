"""Nutrition: profile, BMR/TDEE/macros, food DB, diary, water, recipes, meal plans, analytics, assistant."""
import math
import re
from datetime import datetime, timedelta, date as Date
from typing import List, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from food_data import TEMPLATES, curated_foods

ACTIVITY = {"sedentary": 1.2, "light": 1.375, "moderate": 1.55, "very": 1.725, "extreme": 1.9}
RATE_PCT = {"conservative": 0.0025, "moderate": 0.005, "faster": 0.0075}
SURPLUS = {"conservative": 150, "moderate": 250, "faster": 350}
GAIN_MONTH = {"conservative": (0.25, 0.5), "moderate": (0.5, 0.9), "faster": (0.75, 1.25)}
PROTEIN_PER_KG = {"fat_loss": 2.0, "recomp": 2.0, "muscle_gain": 1.8, "strength": 1.8}
DIET_RANK = {"vegan": 0, "veg": 1, "egg": 2, "fish": 3, "meat": 4}
DIET_MAX = {"vegan": 0, "vegetarian": 1, "jain": 1, "eggetarian": 2, "pescatarian": 3}
MEALS = ["breakfast", "morning_snack", "lunch", "evening_snack", "dinner", "other"]
SLOTS = {3: ["breakfast", "lunch", "dinner"], 4: ["breakfast", "lunch", "evening_snack", "dinner"],
         5: ["breakfast", "morning_snack", "lunch", "evening_snack", "dinner"]}
SHARE = {"breakfast": 25, "morning_snack": 10, "lunch": 30, "evening_snack": 10, "dinner": 25}
RESTRICT_MED = {"diabetes", "kidney"}


def r1(x):
    return round(x, 1)


def today_iso():
    return datetime.utcnow().date().isoformat()


def check_date(s: str) -> str:
    try:
        return Date.fromisoformat(s).isoformat()
    except ValueError:
        raise HTTPException(422, "Date must be YYYY-MM-DD")


# ---------------- calculations ----------------
def compute_targets(fp: Optional[dict], np: Optional[dict], age: Optional[int], weights: list) -> dict:
    missing = []
    if not fp or not fp.get("height_cm"):
        missing.append("height")
    if not fp or not fp.get("weight_kg"):
        missing.append("weight")
    if not age:
        missing.append("age")
    if not np:
        missing.append("nutrition_setup")
    if missing:
        return {"ready": False, "missing": missing}
    w, h = fp["weight_kg"], fp["height_cm"]
    hm = h / 100
    bmi = w / hm ** 2
    male = 10 * w + 6.25 * h - 5 * age + 5
    female = 10 * w + 6.25 * h - 5 * age - 161
    setting = np.get("metabolic_setting", "unsure")
    lo, hi = (male, male) if setting == "male" else (female, female) if setting == "female" else (female, male)
    bmr = (lo + hi) / 2
    factor = ACTIVITY[np["activity_level"]]
    tdee = bmr * factor
    goal, rate = np["goal"], np.get("rate", "moderate")
    notes, safety = [], []
    restricted = None
    if age < 18:
        restricted = "under18"
        safety.append("You're under 18, so we don't set calorie targets or weight-loss plans. Focus on regular meals, variety and activity, and speak with a doctor or registered dietitian for personal advice.")
    if np.get("pregnancy") in ("pregnant", "breastfeeding"):
        restricted = restricted or "pregnancy"
        safety.append("During pregnancy or breastfeeding, energy needs change and calorie restriction isn't appropriate. Please follow guidance from your doctor or midwife.")
    if np.get("ed_concern"):
        restricted = restricted or "ed"
        safety.append("Because you shared a concern about eating, we won't set calorie or weight targets. You can still log meals for awareness. A qualified professional can offer support tailored to you.")
    if set(np.get("medical_conditions", [])) & RESTRICT_MED:
        restricted = restricted or "medical"
        safety.append("Conditions like diabetes or kidney disease need individual nutrition care. We show general estimates only — please work with your doctor or a registered dietitian.")
    elif np.get("medical_conditions"):
        notes.append("You listed a medical condition. These targets are general estimates — check them with your healthcare provider.")
        if rate == "faster":
            rate = "moderate"
            notes.append("We've limited your pace to 'moderate' for safety.")
    floor = 1500 if setting == "male" else 1200
    weekly = None
    target = round(tdee)
    if goal == "fat_loss":
        if bmi < 18.5:
            notes.append("Your BMI estimate is below 18.5, so we've set calories at maintenance instead of a deficit. Consider speaking with a professional.")
        else:
            weekly = w * RATE_PCT[rate]
            deficit = min(weekly * 7700 / 7, 0.25 * tdee)
            target = tdee - deficit
            if target < floor:
                target = floor
                notes.append(f"We don't go below {floor} kcal/day in this app, so your target was raised for safety.")
            weekly = (tdee - target) * 7 / 7700
    elif goal == "muscle_gain":
        target = tdee + SURPLUS[rate]
    elif goal == "recomp":
        notes.append("Body recomposition: eat near maintenance with plenty of protein. Your scale weight may barely change while measurements and strength improve.")
    target = int(round(target / 10) * 10)
    gw = fp.get("goal_weight_kg")
    healthy_min = 18.5 * hm ** 2
    if gw and gw < healthy_min:
        notes.append("Your goal weight is below the healthy BMI range estimate, so we won't plan a timeline towards it.")
    res = {
        "ready": True, "restricted": restricted, "hide_numbers": restricted == "ed", "safety": safety, "notes": notes,
        "inputs": {"weight_kg": w, "height_cm": h, "age": age, "setting": setting, "activity_level": np["activity_level"],
                   "factor": factor, "goal": goal, "rate": rate},
        "bmi": r1(bmi), "bmr_male": round(male), "bmr_female": round(female), "bmr": round(bmr),
        "bmr_range": [round(lo), round(hi)], "tdee": round(tdee), "tdee_range": [round(lo * factor), round(hi * factor)],
        "maintenance": round(tdee), "calorie_target": None, "macros": None, "timeline": None,
    }
    steps = np.get("daily_steps")
    if steps:
        sug = "sedentary" if steps < 5000 else "light" if steps < 7500 else "moderate" if steps < 10000 else "very" if steps < 12500 else "extreme"
        if sug != np["activity_level"]:
            notes.append(f"Your step count ({steps:,}/day) is often associated with a '{sug}' activity level. You can update it in setup if that fits better.")
    freq, mins = np.get("workout_frequency") or 0, np.get("workout_minutes") or 0
    res["exercise_estimate_week"] = round(5 * w * (freq * mins) / 60)  # ~5 MET; already part of your activity factor
    if restricted:
        return res
    ref = w
    if bmi >= 30:
        ref = min(w, max(25 * hm ** 2, gw or 0))
    diets = set(np.get("diet_types", []))
    ppk = PROTEIN_PER_KG.get(goal, 1.6) + (0.2 if "high_protein" in diets else 0)
    if freq == 0:
        ppk = min(ppk, 1.2)
    ppk = min(ppk, 2.2)
    protein = round(ref * ppk)
    fat_pct = 0.35 if "low_carb" in diets else 0.30 if "mediterranean" in diets else 0.25
    fat = max(round(target * fat_pct / 9), round(0.6 * ref))
    carbs = max(0, round((target - protein * 4 - fat * 9) / 4))
    kcal = protein * 4 + carbs * 4 + fat * 9
    res["calorie_target"] = target
    res["macros"] = {
        "protein_g": protein, "carbs_g": carbs, "fat_g": fat, "fibre_g": round(target / 1000 * 14),
        "water_ml": int(np.get("water_goal_ml") or min(4000, round(w * 35 / 100) * 100)),
        "macro_kcal": kcal, "rounding_diff": target - kcal,
        "explain": {
            "protein": f"{ppk:.1f} g per kg × {r1(ref)} kg{' (adjusted reference weight)' if ref != w else ''} = {protein} g ({protein * 4} kcal)",
            "fat": f"{int(fat_pct * 100)}% of {target} kcal ÷ 9 = {fat} g ({fat * 9} kcal)",
            "carbs": f"Remaining {target - protein * 4 - fat * 9} kcal ÷ 4 = {carbs} g ({carbs * 4} kcal)",
        },
    }
    cur = weights[-1][1] if weights else w
    if gw and gw >= healthy_min and abs(gw - cur) >= 0.5:
        diff = cur - gw
        t = None
        if goal == "fat_loss" and diff > 0 and weekly:
            t = {"weekly_kg": r1(weekly), "weeks": [math.ceil(diff / (weekly * 1.25)), math.ceil(diff / (weekly * 0.75))],
                 "lo_rate": weekly * 1.25, "hi_rate": weekly * 0.75, "dir": -1}
        elif goal == "muscle_gain" and diff < 0:
            mlo, mhi = GAIN_MONTH[rate]
            t = {"weekly_kg": r1((mlo + mhi) / 2 / 4.345), "weeks": [math.ceil(-diff / mhi * 4.345), math.ceil(-diff / mlo * 4.345)],
                 "lo_rate": mhi / 4.345, "hi_rate": mlo / 4.345, "dir": 1}
        if t:
            months = min(12, math.ceil(t["weeks"][1] / 4.345))
            ms = []
            for m in range(1, months + 1):
                a = cur + t["dir"] * t["lo_rate"] * 4.345 * m
                b = cur + t["dir"] * t["hi_rate"] * 4.345 * m
                clamp = (lambda x: max(gw, x)) if t["dir"] < 0 else (lambda x: min(gw, x))
                ms.append({"month": m, "range": sorted([r1(clamp(a)), r1(clamp(b))])})
            now = datetime.utcnow().date()
            res["timeline"] = {
                "current_kg": r1(cur), "goal_kg": gw, "difference_kg": r1(abs(diff)), "weekly_kg": t["weekly_kg"],
                "weeks_range": t["weeks"], "date_range": [(now + timedelta(weeks=t["weeks"][0])).isoformat(), (now + timedelta(weeks=t["weeks"][1])).isoformat()],
                "milestones": ms, "observed": None,
            }
            if len(weights) >= 2:
                (d0, w0), (d1, w1) = weights[0], weights[-1]
                days = (Date.fromisoformat(d1) - Date.fromisoformat(d0)).days
                if days >= 14:
                    slope = (w1 - w0) / days * 7
                    if slope * t["dir"] > 0.02:
                        wk = abs(diff) / abs(slope)
                        res["timeline"]["observed"] = {"weekly_kg": r1(slope), "weeks_range": [math.ceil(wk * 0.8), math.ceil(wk * 1.25)]}
    elif goal == "recomp":
        res["timeline"] = {"recomp": True}
    return res


# ---------------- request models ----------------
class NutritionProfileIn(BaseModel):
    metabolic_setting: str = "unsure"
    activity_level: str
    daily_steps: Optional[int] = Field(default=None, ge=0, le=60000)
    workout_frequency: int = Field(default=0, ge=0, le=14)
    workout_minutes: int = Field(default=0, ge=0, le=300)
    training_types: List[str] = []
    goal: str
    rate: str = "moderate"
    diet_types: List[str] = []
    cuisines: List[str] = []
    likes: str = Field(default="", max_length=500)
    dislikes: str = Field(default="", max_length=500)
    allergies: List[str] = []
    intolerances: List[str] = []
    medical_conditions: List[str] = []
    pregnancy: str = "not_applicable"
    ed_concern: bool = False
    protein_sources: List[str] = []
    cooking_time: str = "moderate"
    budget: str = "medium"
    meals_per_day: int = Field(default=4, ge=3, le=5)
    water_goal_ml: Optional[int] = Field(default=None, ge=500, le=6000)


class FoodIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    brand: Optional[str] = Field(default=None, max_length=60)
    category: str = "My foods"
    serving_label: str = Field(default="1 serving", max_length=40)
    serving_g: float = Field(gt=0, le=5000)
    kcal: float = Field(ge=0, le=5000)
    protein: float = Field(ge=0, le=500)
    carbs: float = Field(ge=0, le=1000)
    fat: float = Field(ge=0, le=500)
    fibre: float = Field(default=0, ge=0, le=200)
    diet: str = "vegan"
    allergens: List[str] = []


class EntryIn(BaseModel):
    date: str
    meal: str
    food_id: str
    quantity: float = Field(gt=0, le=5000)
    unit: str = "g"


class EntryUpdate(BaseModel):
    quantity: float = Field(gt=0, le=5000)
    unit: str
    meal: Optional[str] = None


class CopyIn(BaseModel):
    from_date: str
    to_date: str
    meal: Optional[str] = None
    to_meal: Optional[str] = None


class WaterIn(BaseModel):
    date: str
    ml: int = Field(gt=0, le=3000)


class Ingredient(BaseModel):
    food_id: str
    quantity: float = Field(gt=0, le=5000)
    unit: str = "g"


class RecipeIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    servings: float = Field(gt=0, le=50)
    ingredients: List[Ingredient] = Field(min_length=1)


class PlanItem(BaseModel):
    food_id: str
    grams: float = Field(gt=0, le=3000)


class PlanMeal(BaseModel):
    slot: str
    name: str
    items: List[PlanItem]


class PlanIn(BaseModel):
    date: str
    meals: List[PlanMeal]


class AskIn(BaseModel):
    question: str = Field(min_length=1, max_length=300)
    date: Optional[str] = None


# ---------------- food helpers ----------------
def unit_grams(food: dict, unit: str) -> float:
    if unit == "g":
        return 1.0
    d = food.get("density")
    if d and unit in ("ml", "cup", "tbsp", "tsp"):
        return {"ml": 1, "cup": 240, "tbsp": 15, "tsp": 5}[unit] * d
    if unit.startswith("srv"):
        try:
            return food["servings"][int(unit[3:])]["g"]
        except (ValueError, IndexError):
            pass
    raise HTTPException(422, "That unit isn't available for this food")


def nutr(food: dict, grams: float) -> dict:
    k = grams / 100
    return {"grams": r1(grams), "kcal": round(food["kcal"] * k), "protein": r1(food["protein"] * k),
            "carbs": r1(food["carbs"] * k), "fat": r1(food["fat"] * k), "fibre": r1(food.get("fibre", 0) * k)}


def food_out(f: dict) -> dict:
    d = {k: v for k, v in f.items() if k not in ("_id", "search")}
    d["id"] = str(f["_id"])
    return d


def allowed(food: dict, np: Optional[dict]) -> bool:
    if not np:
        return True
    diets = set(np.get("diet_types", []))
    caps = [DIET_MAX[d] for d in diets if d in DIET_MAX]
    if caps and DIET_RANK.get(food.get("diet", "vegan"), 4) > min(caps):
        return False
    if "jain" in diets and not food.get("jain_ok"):
        return False
    avoid = set(np.get("allergies", []))
    if "lactose" in np.get("intolerances", []):
        avoid.add("dairy")
    if "gluten" in np.get("intolerances", []):
        avoid.add("gluten")
    if avoid & set(food.get("allergens", [])):
        return False
    dis = [w.strip().lower() for w in (np.get("dislikes") or "").split(",") if len(w.strip()) > 2]
    return not any(w in food["name"].lower() for w in dis)


def totals(rows: list) -> dict:
    t = {"kcal": 0, "protein": 0.0, "carbs": 0.0, "fat": 0.0, "fibre": 0.0}
    for r in rows:
        for k in t:
            t[k] += r.get(k, 0)
    return {k: (round(v) if k == "kcal" else r1(v)) for k, v in t.items()}


def build_router(db, current_user, admin_user, age_of) -> APIRouter:
    r = APIRouter(prefix="/api")

    async def ctx(user):
        fp = await db.fitness_profiles.find_one({"user_id": user.id})
        np = await db.nutrition_profiles.find_one({"user_id": user.id}, {"_id": 0})
        if np and not np.get("activity_level"):
            np = None
        ms = await db.measurements.find({"user_id": user.id, "weight_kg": {"$ne": None}}).sort([("date", 1), ("created_at", 1)]).to_list(500)
        weights = [(m["date"], m["weight_kg"]) for m in ms]
        return fp, np, compute_targets(fp, np, age_of(fp) if fp else None, weights)

    async def get_food(fid: str, user) -> dict:
        try:
            f = await db.foods.find_one({"_id": ObjectId(fid)})
        except Exception:
            f = None
        if not f or (f.get("owner_id") and f["owner_id"] != user.id):
            raise HTTPException(404, "Food not found")
        return f

    async def snapshot(user, t):
        if not t.get("ready") or t.get("hide_numbers"):
            return
        snap = {"bmr": t["bmr"], "tdee": t["tdee"], "calorie_target": t["calorie_target"], "weight_kg": t["inputs"]["weight_kg"],
                "goal": t["inputs"]["goal"], "activity_level": t["inputs"]["activity_level"],
                "protein_g": (t["macros"] or {}).get("protein_g")}
        last = await db.nutrition_calcs.find_one({"user_id": user.id}, sort=[("created_at", -1)])
        if not last or any(last.get(k) != v for k, v in snap.items()):
            await db.nutrition_calcs.insert_one({**snap, "user_id": user.id, "created_at": datetime.utcnow().isoformat()})

    @r.get("/nutrition/profile")
    async def get_np(user=Depends(current_user)):
        np = await db.nutrition_profiles.find_one({"user_id": user.id}, {"_id": 0})
        return {"exists": bool(np and np.get("activity_level")), **(np or {})}

    @r.put("/nutrition/profile")
    async def put_np(body: NutritionProfileIn, user=Depends(current_user)):
        if body.activity_level not in ACTIVITY:
            raise HTTPException(422, "Choose an activity level")
        if body.metabolic_setting not in ("female", "male", "range", "unsure"):
            raise HTTPException(422, "Invalid calculation setting")
        if body.goal not in ("fat_loss", "muscle_gain", "recomp", "maintain", "performance", "strength", "general"):
            raise HTTPException(422, "Choose a goal")
        if body.rate not in RATE_PCT:
            raise HTTPException(422, "Invalid pace")
        await db.nutrition_profiles.update_one({"user_id": user.id}, {"$set": {**body.model_dump(), "user_id": user.id,
                                                                             "updated_at": datetime.utcnow().isoformat()}}, upsert=True)
        _, _, t = await ctx(user)
        await snapshot(user, t)
        return {"saved": True, "targets": t}

    @r.get("/nutrition/targets")
    async def targets(user=Depends(current_user)):
        _, _, t = await ctx(user)
        await snapshot(user, t)
        hist = await db.nutrition_calcs.find({"user_id": user.id}, {"_id": 0, "user_id": 0}).sort("created_at", -1).to_list(30)
        return {**t, "history": hist}

    # ---- foods ----
    @r.get("/nutrition/foods")
    async def search(q: str = "", category: str = "", user=Depends(current_user)):
        flt = {"$or": [{"owner_id": None}, {"owner_id": user.id}]}
        if q.strip():
            rx = {"$regex": re.escape(q.strip()), "$options": "i"}
            flt = {"$and": [flt, {"$or": [{"name": rx}, {"brand": rx}, {"category": rx}, {"search": rx}]}]}
        if category:
            flt = {"$and": [flt, {"category": category}]}
        docs = await db.foods.find(flt).sort("name", 1).to_list(60)
        return [food_out(d) for d in docs]

    @r.get("/nutrition/foods/quick")
    async def quick(user=Depends(current_user)):
        entries = await db.food_entries.find({"user_id": user.id}).sort("created_at", -1).to_list(300)
        recent, counts = [], {}
        for e in entries:
            if e["food_id"] not in recent:
                recent.append(e["food_id"])
            counts[e["food_id"]] = counts.get(e["food_id"], 0) + 1
        freq = [k for k, _ in sorted(counts.items(), key=lambda x: -x[1])][:10]
        np = await db.nutrition_profiles.find_one({"user_id": user.id}) or {}
        favs = np.get("favourite_foods", [])
        ids = {ObjectId(i) for i in set(recent[:10] + freq + favs) if ObjectId.is_valid(i)}
        found = {str(d["_id"]): food_out(d) for d in await db.foods.find({"_id": {"$in": list(ids)}}).to_list(100)
                 if not d.get("owner_id") or d["owner_id"] == user.id}
        mine = [food_out(d) for d in await db.foods.find({"owner_id": user.id}).sort("name", 1).to_list(100)]
        pick = lambda lst: [found[i] for i in lst if i in found]
        return {"recent": pick(recent[:10]), "frequent": pick(freq), "favourites": pick(favs),
                "custom": [m for m in mine if m["source"] == "custom"], "recipes": [m for m in mine if m["source"] == "recipe"]}

    @r.get("/nutrition/foods/{fid}")
    async def food_detail(fid: str, user=Depends(current_user)):
        f = food_out(await get_food(fid, user))
        np = await db.nutrition_profiles.find_one({"user_id": user.id}) or {}
        f["favourite"] = fid in np.get("favourite_foods", [])
        f["fits_preferences"] = allowed(f, np if np else None)
        return f

    def custom_doc(body: FoodIn, user_id: str, source="custom", category=None) -> dict:
        k = 100 / body.serving_g
        return {"name": body.name.strip(), "brand": body.brand, "category": category or body.category, "state": "custom",
                "kcal": r1(body.kcal * k), "protein": r1(body.protein * k), "carbs": r1(body.carbs * k), "fat": r1(body.fat * k),
                "fibre": r1(body.fibre * k), "diet": body.diet if body.diet in DIET_RANK else "meat", "allergens": body.allergens,
                "jain_ok": False, "servings": [{"label": body.serving_label, "g": body.serving_g}], "density": None,
                "cuisine": "other", "source": source, "owner_id": user_id}

    @r.post("/nutrition/foods")
    async def create_food(body: FoodIn, user=Depends(current_user)):
        res = await db.foods.insert_one(custom_doc(body, user.id, category="My foods"))
        return food_out(await db.foods.find_one({"_id": res.inserted_id}))

    @r.put("/nutrition/foods/{fid}")
    async def update_food(fid: str, body: FoodIn, user=Depends(current_user)):
        f = await get_food(fid, user)
        if f.get("owner_id") != user.id or f["source"] != "custom":
            raise HTTPException(403, "You can only edit your own foods")
        await db.foods.update_one({"_id": f["_id"]}, {"$set": custom_doc(body, user.id, category="My foods")})
        return food_out(await db.foods.find_one({"_id": f["_id"]}))

    @r.delete("/nutrition/foods/{fid}")
    async def delete_food(fid: str, user=Depends(current_user)):
        f = await get_food(fid, user)
        if f.get("owner_id") != user.id:
            raise HTTPException(403, "You can only delete your own foods")
        await db.foods.delete_one({"_id": f["_id"]})
        return {"deleted": True}

    @r.post("/nutrition/favourites/{fid}")
    async def toggle_fav(fid: str, user=Depends(current_user)):
        await get_food(fid, user)
        np = await db.nutrition_profiles.find_one({"user_id": user.id}) or {}
        on = fid not in np.get("favourite_foods", [])
        await db.nutrition_profiles.update_one({"user_id": user.id}, {("$addToSet" if on else "$pull"): {"favourite_foods": fid}}, upsert=True)
        return {"favourite": on}

    # ---- recipes ----
    async def recipe_doc(body: RecipeIn, user):
        items, rows, total_g, names = [], [], 0.0, []
        diet_rank, allergens, jain = 0, set(), True
        for ing in body.ingredients:
            f = await get_food(ing.food_id, user)
            g = ing.quantity * unit_grams(f, ing.unit)
            n = nutr(f, g)
            rows.append(n)
            total_g += g
            names.append(f["name"])
            diet_rank = max(diet_rank, DIET_RANK.get(f.get("diet", "meat"), 4))
            allergens |= set(f.get("allergens", []))
            jain = jain and bool(f.get("jain_ok"))
            items.append({"food_id": ing.food_id, "name": f["name"], "quantity": ing.quantity, "unit": ing.unit, **n})
        t = totals(rows)
        k = 100 / total_g
        per = {"kcal": r1(t["kcal"] * k), "protein": r1(t["protein"] * k), "carbs": r1(t["carbs"] * k), "fat": r1(t["fat"] * k), "fibre": r1(t["fibre"] * k)}
        return {"name": body.name.strip(), "brand": None, "category": "Recipes", "state": "recipe", **per,
                "diet": [k for k, v in DIET_RANK.items() if v == diet_rank][0], "allergens": sorted(allergens), "jain_ok": jain,
                "servings": [{"label": "1 serving", "g": r1(total_g / body.servings)}],
                "density": None, "cuisine": "other", "source": "recipe", "owner_id": user.id, "ingredients": items,
                "recipe_servings": body.servings, "recipe_total": t, "search": " ".join(names)}

    @r.post("/nutrition/recipes")
    async def create_recipe(body: RecipeIn, user=Depends(current_user)):
        doc = await recipe_doc(body, user)
        res = await db.foods.insert_one(doc)
        return food_out(await db.foods.find_one({"_id": res.inserted_id}))

    @r.put("/nutrition/recipes/{fid}")
    async def update_recipe(fid: str, body: RecipeIn, user=Depends(current_user)):
        f = await get_food(fid, user)
        if f.get("owner_id") != user.id or f["source"] != "recipe":
            raise HTTPException(403, "You can only edit your own recipes")
        await db.foods.update_one({"_id": f["_id"]}, {"$set": await recipe_doc(body, user)})
        return food_out(await db.foods.find_one({"_id": f["_id"]}))

    # ---- diary ----
    async def entry_doc(user, d, meal, f, qty, unit):
        if meal not in MEALS:
            raise HTTPException(422, "Invalid meal")
        g = qty * unit_grams(f, unit)
        label = "g" if unit == "g" else unit if unit in ("ml", "cup", "tbsp", "tsp") else f["servings"][int(unit[3:])]["label"]
        return {"user_id": user.id, "date": d, "meal": meal, "food_id": str(f["_id"]), "name": f["name"], "brand": f.get("brand"),
                "quantity": qty, "unit": unit, "unit_label": label, **nutr(f, g), "created_at": datetime.utcnow().isoformat()}

    def entry_out(e):
        return {**{k: v for k, v in e.items() if k not in ("_id", "user_id")}, "id": str(e["_id"])}

    @r.get("/nutrition/diary")
    async def diary(date: str = "", user=Depends(current_user)):
        d = check_date(date or today_iso())
        entries = await db.food_entries.find({"user_id": user.id, "date": d}).sort("created_at", 1).to_list(300)
        water = await db.water_logs.find({"user_id": user.id, "date": d}).sort("created_at", 1).to_list(100)
        _, np, t = await ctx(user)
        plan = await db.plans.find_one({"user_id": user.id, "active": True})
        wd = Date.fromisoformat(d).weekday()
        day = next((x for x in (plan or {}).get("days", []) if x["weekday"] == wd), None)
        return {"date": d, "entries": [entry_out(e) for e in entries], "totals": totals(entries),
                "water": [{"id": str(w["_id"]), "ml": w["ml"]} for w in water], "water_total": sum(w["ml"] for w in water),
                "targets": t, "has_profile": bool(np), "training": {"title": day["title"], "focus": day["focus"]} if day else None}

    @r.post("/nutrition/entries")
    async def add_entry(body: EntryIn, user=Depends(current_user)):
        f = await get_food(body.food_id, user)
        doc = await entry_doc(user, check_date(body.date), body.meal, f, body.quantity, body.unit)
        res = await db.food_entries.insert_one(doc)
        return entry_out(await db.food_entries.find_one({"_id": res.inserted_id}))

    async def own_entry(eid, user):
        try:
            e = await db.food_entries.find_one({"_id": ObjectId(eid), "user_id": user.id})
        except Exception:
            e = None
        if not e:
            raise HTTPException(404, "Entry not found")
        return e

    @r.put("/nutrition/entries/{eid}")
    async def update_entry(eid: str, body: EntryUpdate, user=Depends(current_user)):
        e = await own_entry(eid, user)
        f = await get_food(e["food_id"], user)
        doc = await entry_doc(user, e["date"], body.meal or e["meal"], f, body.quantity, body.unit)
        doc["created_at"] = e["created_at"]
        await db.food_entries.update_one({"_id": e["_id"]}, {"$set": doc})
        return entry_out(await db.food_entries.find_one({"_id": e["_id"]}))

    @r.delete("/nutrition/entries/{eid}")
    async def delete_entry(eid: str, user=Depends(current_user)):
        e = await own_entry(eid, user)
        await db.food_entries.delete_one({"_id": e["_id"]})
        return {"deleted": True}

    @r.post("/nutrition/diary/copy")
    async def copy(body: CopyIn, user=Depends(current_user)):
        flt = {"user_id": user.id, "date": check_date(body.from_date)}
        if body.meal:
            flt["meal"] = body.meal
        src = await db.food_entries.find(flt).to_list(300)
        if not src:
            raise HTTPException(404, "Nothing to copy from that day")
        now = datetime.utcnow().isoformat()
        docs = [{**{k: v for k, v in e.items() if k != "_id"}, "date": check_date(body.to_date),
                 "meal": body.to_meal or e["meal"], "created_at": now} for e in src]
        await db.food_entries.insert_many(docs)
        return {"copied": len(docs)}

    @r.post("/nutrition/water")
    async def add_water(body: WaterIn, user=Depends(current_user)):
        res = await db.water_logs.insert_one({"user_id": user.id, "date": check_date(body.date), "ml": body.ml, "created_at": datetime.utcnow().isoformat()})
        return {"id": str(res.inserted_id), "ml": body.ml}

    @r.delete("/nutrition/water/{wid}")
    async def del_water(wid: str, user=Depends(current_user)):
        if not ObjectId.is_valid(wid) or not (await db.water_logs.delete_one({"_id": ObjectId(wid), "user_id": user.id})).deleted_count:
            raise HTTPException(404, "Water entry not found")
        return {"deleted": True}

    # ---- meal plans ----
    async def generate(user, d: str, seed_offset: int = 0, keep: Optional[dict] = None, swap_slot: Optional[str] = None):
        np = await db.nutrition_profiles.find_one({"user_id": user.id})
        if not np or not np.get("activity_level"):
            raise HTTPException(400, "Complete your nutrition setup first")
        _, _, t = await ctx(user)
        foods = {f["key"]: f for f in await db.foods.find({"key": {"$exists": True}, "owner_id": None}).to_list(500)}
        foods_by_id = {str(f["_id"]): f for f in foods.values()}
        cuis = set(np.get("cuisines", []))
        slots = SLOTS[np.get("meals_per_day", 4)]
        share_total = sum(SHARE[s] for s in slots)
        target = t.get("calorie_target")
        meals = []
        seed = sum(ord(c) for c in user.id + d) + seed_offset
        for i, slot in enumerate(slots):
            if keep and swap_slot != slot and slot in keep:
                meals.append(keep[slot])
                continue
            kind = "breakfast" if slot == "breakfast" else "snack" if "snack" in slot else "main"
            opts = [tp for tp in TEMPLATES if tp[0] == kind and all(k in foods and allowed(foods[k], np) for k, _ in tp[3])]
            if not opts:
                continue
            opts.sort(key=lambda tp: (0 if (tp[2] in cuis or (tp[2].endswith("indian") and "indian" in cuis)) else 1, tp[1]))
            pref = [o for o in opts if o[2] in cuis or (o[2].endswith("indian") and "indian" in cuis)] or opts
            cur = keep.get(slot, {}).get("name") if keep else None
            choices = [o for o in pref if o[1] != cur] or pref
            tp = choices[(seed + i * 7) % len(choices)]
            base_kcal = sum(foods[k]["kcal"] * g / 100 for k, g in tp[3])
            scale = 1.0 if not target else max(0.5, min(2.0, target * SHARE[slot] / share_total / base_kcal))
            items = []
            for k, g in tp[3]:
                grams = max(5, round(g * scale / 5) * 5)
                items.append({"food_id": str(foods[k]["_id"]), "name": foods[k]["name"], **nutr(foods[k], grams)})
            meals.append({"slot": slot, "name": tp[1], "items": items, "totals": totals(items)})
        mac = t.get("macros") or {}
        gap = mac.get("protein_g", 0) - totals([m["totals"] for m in meals])["protein"]
        mains = [m for m in meals if m["slot"] in ("lunch", "dinner", "breakfast")]
        if gap > 15 and mains:
            pro = [foods[k] for k in ("chicken_cooked", "paneer", "tofu", "greek_yogurt", "soya_chunks", "egg", "tuna", "chickpeas") if k in foods and allowed(foods[k], np)]
            if pro:
                best = max(pro, key=lambda f: f["protein"] / max(f["kcal"], 1))
                for m in mains:
                    g = min(250, max(20, round(gap / len(mains) / best["protein"] * 100 / 5) * 5))
                    add = nutr(best, g)
                    carbs = [i for i in m["items"] if foods_by_id.get(i["food_id"], {}).get("category") == "Grains & breads"]
                    for c in carbs:  # offset most of the added energy by trimming grains
                        fd = foods_by_id[c["food_id"]]
                        newg = max(40, c["grams"] - add["kcal"] * 0.7 / len(carbs) / fd["kcal"] * 100)
                        c.update(nutr(fd, round(newg / 5) * 5))
                    m["items"].append({"food_id": str(best["_id"]), "name": best["name"] + " (protein boost)", **add})
                    m["totals"] = totals(m["items"])
        return {"date": d, "meals": meals, "totals": totals([m["totals"] for m in meals]), "targets": {"calorie_target": target, "macros": t.get("macros")},
                "tailored": bool(target)}

    async def save_plan(user, plan):
        await db.meal_plans.update_one({"user_id": user.id, "date": plan["date"]}, {"$set": {**plan, "user_id": user.id}}, upsert=True)
        return plan

    @r.get("/nutrition/meal-plan")
    async def get_plan(date: str = "", user=Depends(current_user)):
        d = check_date(date or today_iso())
        p = await db.meal_plans.find_one({"user_id": user.id, "date": d}, {"_id": 0, "user_id": 0})
        return p or await save_plan(user, await generate(user, d))

    @r.post("/nutrition/meal-plan/generate")
    async def regen(body: dict, user=Depends(current_user)):
        d = check_date(body.get("date") or today_iso())
        return await save_plan(user, await generate(user, d, seed_offset=datetime.utcnow().microsecond % 997))

    @r.post("/nutrition/meal-plan/replace")
    async def replace(body: dict, user=Depends(current_user)):
        d = check_date(body.get("date") or today_iso())
        cur = await db.meal_plans.find_one({"user_id": user.id, "date": d}) or {"meals": []}
        keep = {m["slot"]: m for m in cur["meals"]}
        return await save_plan(user, await generate(user, d, seed_offset=datetime.utcnow().microsecond % 991 + 1, keep=keep, swap_slot=body.get("slot")))

    @r.put("/nutrition/meal-plan")
    async def put_plan(body: PlanIn, user=Depends(current_user)):
        d = check_date(body.date)
        cur = await db.meal_plans.find_one({"user_id": user.id, "date": d}) or {}
        meals = []
        for m in body.meals:
            items = []
            for it in m.items:
                f = await get_food(it.food_id, user)
                items.append({"food_id": it.food_id, "name": f["name"], **nutr(f, it.grams)})
            meals.append({"slot": m.slot, "name": m.name, "items": items, "totals": totals(items)})
        plan = {"date": d, "meals": meals, "totals": totals([m["totals"] for m in meals]),
                "targets": cur.get("targets", {}), "tailored": cur.get("tailored", False), "custom": True}
        return await save_plan(user, plan)

    @r.get("/nutrition/foods/{fid}/alternatives")
    async def alternatives(fid: str, user=Depends(current_user)):
        f = await get_food(fid, user)
        np = await db.nutrition_profiles.find_one({"user_id": user.id})
        docs = await db.foods.find({"category": f["category"], "owner_id": None, "_id": {"$ne": f["_id"]}}).to_list(40)
        return [food_out(d) for d in docs if allowed(d, np)]

    @r.post("/nutrition/meal-plan/log")
    async def log_plan_meal(body: dict, user=Depends(current_user)):
        d = check_date(body.get("date") or today_iso())
        p = await db.meal_plans.find_one({"user_id": user.id, "date": d})
        meal = next((m for m in (p or {}).get("meals", []) if m["slot"] == body.get("slot")), None)
        if not meal:
            raise HTTPException(404, "Meal not found in plan")
        docs = []
        for it in meal["items"]:
            f = await get_food(it["food_id"], user)
            docs.append(await entry_doc(user, d, meal["slot"], f, it["grams"], "g"))
        await db.food_entries.insert_many(docs)
        return {"logged": len(docs)}

    # ---- analytics ----
    @r.get("/nutrition/analytics")
    async def analytics(days: int = 7, user=Depends(current_user)):
        days = days if days in (7, 30, 90) else 7
        end = datetime.utcnow().date()
        start = end - timedelta(days=days - 1)
        ents = await db.food_entries.find({"user_id": user.id, "date": {"$gte": start.isoformat()}}).to_list(5000)
        wat = await db.water_logs.find({"user_id": user.id, "date": {"$gte": start.isoformat()}}).to_list(2000)
        series = []
        for i in range(days):
            ds = (start + timedelta(days=i)).isoformat()
            t = totals([e for e in ents if e["date"] == ds])
            series.append({"date": ds, **t, "water": sum(w["ml"] for w in wat if w["date"] == ds)})
        logged = [s for s in series if s["kcal"] > 0]
        avg = {k: (round(sum(s[k] for s in logged) / len(logged), 1) if logged else 0) for k in ("kcal", "protein", "carbs", "fat", "fibre")}
        ms = await db.measurements.find({"user_id": user.id, "date": {"$gte": start.isoformat()}}).sort("date", 1).to_list(500)
        wts = [{"date": m["date"], "kg": m["weight_kg"]} for m in ms if m.get("weight_kg") is not None]
        wk = await db.workouts.count_documents({"user_id": user.id, "completed_at": {"$gte": start.isoformat()}})
        _, _, t = await ctx(user)
        meas_change = {}
        if len(ms) >= 2:
            for k in ("waist_cm", "hip_cm", "chest_cm", "arm_cm", "thigh_cm"):
                vals = [m[k] for m in ms if m.get(k) is not None]
                if len(vals) >= 2:
                    meas_change[k] = r1(vals[-1] - vals[0])
        return {"days": days, "series": series, "averages": avg, "logged_days": len(logged), "weights": wts,
                "weight_change": r1(wts[-1]["kg"] - wts[0]["kg"]) if len(wts) >= 2 else None, "measurement_change": meas_change,
                "workouts": wk, "targets": {"calorie_target": t.get("calorie_target"), "macros": t.get("macros")}}

    # ---- rule-based assistant ----
    @r.post("/nutrition/assistant")
    async def ask(body: AskIn, user=Depends(current_user)):
        q = body.question.lower()
        d = check_date(body.date or today_iso())
        ents = await db.food_entries.find({"user_id": user.id, "date": d}).to_list(300)
        t_all = totals(ents)
        _, np, t = await ctx(user)
        mac = t.get("macros") or {}
        left = {"kcal": (t.get("calorie_target") or 0) - t_all["kcal"], "protein": r1(mac.get("protein_g", 0) - t_all["protein"]),
                "carbs": r1(mac.get("carbs_g", 0) - t_all["carbs"]), "fat": r1(mac.get("fat_g", 0) - t_all["fat"])}
        pub = await db.foods.find({"owner_id": None}).to_list(500)
        ok = [f for f in pub if allowed(f, np)]

        def protein_ideas(goal_g=30):
            rich = sorted([f for f in ok if f["protein"] >= 8 and f["category"] not in ("Supplements",)], key=lambda f: -(f["protein"] / max(f["kcal"], 1)))[:4]
            return [f"{f['name']}: {round(goal_g / f['protein'] * 100 / 5) * 5} g ≈ {goal_g} g protein, {round(f['kcal'] * goal_g / f['protein'])} kcal" for f in rich]

        source = "calculated from your logged food and targets"
        if not mac and any(w in q for w in ("left", "remaining", "reach")):
            ans, lines = "You don't have macro targets yet. Complete your nutrition setup to see what's remaining.", []
        elif "protein" in q and any(w in q for w in ("left", "remaining", "how much")):
            ans = f"You've had {t_all['protein']} g protein today. About {max(0, left['protein'])} g left to reach {mac['protein_g']} g."
            lines = protein_ideas(min(40, max(15, left["protein"]))) if left["protein"] > 5 else ["You've reached your protein target — nice work."]
        elif any(w in q for w in ("remaining", "macros left", "reach my", "left today")):
            ans = f"Remaining today: {max(0, left['kcal'])} kcal · protein {max(0, left['protein'])} g · carbs {max(0, left['carbs'])} g · fat {max(0, left['fat'])} g."
            lines = protein_ideas(25) if left["protein"] > 15 else []
        elif "replace" in q or "instead of" in q or "swap" in q:
            names = [f for f in pub if any(tok in f["name"].lower() for tok in re.findall(r"[a-z]{4,}", q))][:2]
            if len(names) == 2:
                a, b = names
                ans = f"Per 100 g — {a['name']}: {a['kcal']} kcal, {a['protein']} g protein, {a['fat']} g fat. {b['name']}: {b['kcal']} kcal, {b['protein']} g protein, {b['fat']} g fat."
                lines = [f"To match {a['protein']} g protein from 100 g {a['name']}, use about {round(a['protein'] / max(b['protein'], 0.1) * 100 / 5) * 5} g {b['name']}."]
                if not allowed(b, np):
                    lines.append(f"Note: {b['name']} doesn't fit your saved diet or allergy preferences.")
            else:
                ans, lines = "Name two foods, e.g. “Can I replace chicken with paneer?”", []
        elif any(w in q for w in ("breakfast", "lunch", "dinner", "snack")) and any(w in q for w in ("calorie", "kcal", "how many")):
            meal = next(m for m in MEALS if m.split("_")[0] in q or m in q.replace(" ", "_"))
            rows = [e for e in ents if e["meal"] == meal]
            tt = totals(rows)
            ans = f"Your {meal.replace('_', ' ')} today: {tt['kcal']} kcal · {tt['protein']} g protein · {tt['carbs']} g carbs · {tt['fat']} g fat."
            lines = [f"{e['name']} — {e['kcal']} kcal" for e in rows] or ["Nothing logged for that meal yet."]
        elif "protein" in q or "dinner" in q or "suggest" in q or "meal" in q:
            m = re.search(r"(\d{2,3})\s*g", q)
            g = int(m.group(1)) if m else 30
            ans = f"Ideas for about {g} g protein that fit your preferences (database estimates):"
            lines = protein_ideas(g)
        else:
            ans = "I can help with: protein left today, remaining macros, calories in a meal, protein-rich meal ideas, and food swaps."
            lines = ["Try: “How much protein do I have left today?”", "“Suggest a vegetarian meal with 30 g protein”", "“Can I replace chicken with paneer?”"]
            source = "guidance"
        if t.get("hide_numbers"):
            ans, lines = "We've turned off number-based coaching for you. Try meal ideas from the meal plan, or speak with a professional for support.", []
        return {"answer": ans, "details": lines, "source": source,
                "disclaimer": "Rule-based guidance using your logged data and approximate database values — not medical advice."}

    # ---- admin food database (public entries only; never user diaries) ----
    @r.get("/admin/foods")
    async def admin_foods(q: str = "", _=Depends(admin_user)):
        flt = {"owner_id": None}
        if q:
            flt["name"] = {"$regex": re.escape(q), "$options": "i"}
        return [food_out(d) for d in await db.foods.find(flt).sort("name", 1).to_list(300)]

    @r.post("/admin/foods")
    async def admin_add(body: FoodIn, _=Depends(admin_user)):
        doc = {**custom_doc(body, None, source="admin"), "owner_id": None, "jain_ok": False}
        res = await db.foods.insert_one(doc)
        return food_out(await db.foods.find_one({"_id": res.inserted_id}))

    @r.put("/admin/foods/{fid}")
    async def admin_edit(fid: str, body: FoodIn, _=Depends(admin_user)):
        f = await db.foods.find_one({"_id": ObjectId(fid), "owner_id": None}) if ObjectId.is_valid(fid) else None
        if not f:
            raise HTTPException(404, "Food not found")
        doc = {**custom_doc(body, None, source=f["source"]), "owner_id": None, "jain_ok": f.get("jain_ok", False)}
        if body.category == "My foods":
            doc["category"] = f["category"]
        if f.get("source") == "curated":
            doc.update({"servings": f["servings"], "density": f.get("density"), "cuisine": f.get("cuisine"), "state": f.get("state")})
        if not body.allergens:
            doc["allergens"] = f.get("allergens", [])
        await db.foods.update_one({"_id": f["_id"]}, {"$set": doc})
        return food_out(await db.foods.find_one({"_id": f["_id"]}))

    @r.delete("/admin/foods/{fid}")
    async def admin_del(fid: str, _=Depends(admin_user)):
        if not ObjectId.is_valid(fid) or not (await db.foods.delete_one({"_id": ObjectId(fid), "owner_id": None})).deleted_count:
            raise HTTPException(404, "Food not found")
        return {"deleted": True}

    async def preview(user, regenerate: bool = False) -> dict:
        """Onboarding snapshot from the user's saved answers: targets plus today's meal plan (saved, so it isn't lost)."""
        _, np, t = await ctx(user)
        if not np:
            return {"targets": t, "meal_plan": None, "profile": None}
        d = today_iso()
        p = None if regenerate else await db.meal_plans.find_one({"user_id": user.id, "date": d}, {"_id": 0, "user_id": 0})
        if not p:
            p = await save_plan(user, await generate(user, d))
            p = {k: v for k, v in p.items() if k not in ("user_id", "_id")}
        await snapshot(user, t)
        return {"targets": t, "meal_plan": p, "profile": {k: np.get(k) for k in ("diet_types", "allergies", "meals_per_day", "goal", "activity_level")}}

    return r, preview


async def seed_foods(db):
    await db.foods.create_index([("owner_id", 1), ("name", 1)])
    await db.food_entries.create_index([("user_id", 1), ("date", 1)])
    await db.water_logs.create_index([("user_id", 1), ("date", 1)])
    await db.nutrition_profiles.create_index("user_id", unique=True)
    for f in curated_foods():
        await db.foods.update_one({"key": f["key"]}, {"$setOnInsert": f}, upsert=True)
