# Cleanup for iteration 13 UI run: deletes ONLY the exact UI test user(s) by email + their docs by user_id.
from dotenv import dotenv_values
from pymongo import MongoClient
c = dotenv_values("/app/backend/.env"); db = MongoClient(c["MONGO_URL"])[c["DB_NAME"]]
for email in ["delivered+test_onbui_00cc7227@resend.dev"]:
    u = db.users.find_one({"email": email})
    if u:
        uid = str(u["_id"])
        for col in ["fitness_profiles", "nutrition_profiles", "plans", "meal_plans", "subscriptions", "intro_trials", "pro_grants",
                    "workouts", "nutrition_snapshots", "target_snapshots"]:
            n = db[col].delete_many({"user_id": uid}).deleted_count
            if n: print(col, n)
        print("users", db.users.delete_one({"_id": u["_id"]}).deleted_count)
    print("otps", db.email_otps.delete_many({"email": email}).deleted_count, "invites", db.beta_invites.delete_many({"email": email}).deleted_count)
print("leftover test users:", db.users.count_documents({"email": {"$regex": "^delivered\\+test_onb"}}))
print("qa_trial_minutes:", db.app_settings.find_one({"_id": "payments"}).get("qa_trial_minutes"), "live:", db.app_settings.find_one({"_id": "payments"}).get("live_enabled"))
print("leftover otps:", db.email_otps.count_documents({"email": {"$regex": "test_onb"}}))
