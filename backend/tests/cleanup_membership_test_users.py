# Deletes ONLY the membership-test users listed (exact emails) and their related docs from Mongo
import sys
from pymongo import MongoClient
from dotenv import dotenv_values

c = dotenv_values("/app/backend/.env")
db = MongoClient(c["MONGO_URL"])[c["DB_NAME"]]
emails = [e.strip() for e in open("/tmp/membership_test_users.txt").read().split() if e.strip()] + sys.argv[1:]
emails = [e for e in emails if e.startswith("test_") and e.endswith("@example.com")]
users = list(db.users.find({"email": {"$in": emails}}, {"_id": 1, "email": 1}))
ids = [str(u["_id"]) for u in users]
for col in ["fitness_profiles", "nutrition_profiles", "plans", "workouts", "measurements", "reviews", "pro_grants", "subscriptions", "payments"]:
    print(col, db[col].delete_many({"user_id": {"$in": ids}}).deleted_count)
print("billing_audit", db.billing_audit.delete_many({"target_user_id": {"$in": ids}}).deleted_count)
print("users", db.users.delete_many({"_id": {"$in": [u["_id"] for u in users]}}).deleted_count, [u["email"] for u in users])
