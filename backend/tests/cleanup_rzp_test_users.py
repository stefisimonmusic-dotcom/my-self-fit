# Cleanup for test_razorpay_test_mode_checkout: cancels the TEST user's active Razorpay TEST subscription via the app API,
# then deletes ONLY that user's docs (by exact email/user_id/subscription ids) + its beta invite. Never touches app_settings.
import requests
from dotenv import dotenv_values
from pymongo import MongoClient

fe = dotenv_values("/app/frontend/.env")
BASE = fe["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
c = dotenv_values("/app/backend/.env")
db = MongoClient(c["MONGO_URL"])[c["DB_NAME"]]
emails = [e.strip() for e in open("/tmp/rzp_test_users.txt").read().split() if e.strip().startswith("test_rzp_")]
for email in emails:
    u = db.users.find_one({"email": email})
    if u:
        tok = requests.post(f"{BASE}/api/auth/login", json={"email": email, "password": "Test@12345"}, timeout=30).json().get("token")
        r = requests.post(f"{BASE}/api/billing/cancel", headers={"Authorization": f"Bearer {tok}"}, timeout=60)
        print("cancel", email, r.status_code, r.json().get("status") if r.ok else r.text[:120])
        uid = str(u["_id"])
        sub_ids = [s["rzp_id"] for s in db.subscriptions.find({"user_id": uid}, {"rzp_id": 1})]
        print("webhook_events", db.webhook_events.delete_many({"subscription_id": {"$in": sub_ids}}).deleted_count)
        for col in ["fitness_profiles", "nutrition_profiles", "plans", "workouts", "measurements", "reviews", "pro_grants",
                    "subscriptions", "payments"]:
            print(col, db[col].delete_many({"user_id": uid}).deleted_count)
        print("billing_audit", db.billing_audit.delete_many({"target_user_id": uid}).deleted_count)
        print("users", db.users.delete_one({"_id": u["_id"]}).deleted_count, email)
    print("beta_invites", db.beta_invites.delete_many({"email": email}).deleted_count)
