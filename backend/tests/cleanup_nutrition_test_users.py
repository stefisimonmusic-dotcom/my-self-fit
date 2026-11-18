# Cleanup helper for users created by tests/test_nutrition.py (emails test_nut_*) and the UI test user
import re, sys
from pymongo import MongoClient
from dotenv import dotenv_values
c = dotenv_values("/app/backend/.env"); db = MongoClient(c["MONGO_URL"])[c["DB_NAME"]]
extra = sys.argv[1:]
users = list(db.users.find({"$or": [{"email": {"$regex": "^test_nut_[0-9a-f]{8}@example.com$"}}, {"email": {"$in": extra}}]}, {"_id": 1}))
ids = [str(u["_id"]) for u in users]
for col in ["fitness_profiles", "nutrition_profiles", "nutrition_calcs", "food_entries", "water_logs", "meal_plans", "measurements", "plans", "workouts", "foods"]:
    n = db[col].delete_many({"user_id": {"$in": ids}}).deleted_count if col != "foods" else db.foods.delete_many({"owner_id": {"$in": ids}}).deleted_count
    print(col, n)
print("users", db.users.delete_many({"_id": {"$in": [u["_id"] for u in users]}}).deleted_count)
