# Prints subscriptions/payments/webhook events for the TEST razorpay users listed in /tmp/rzp_test_users.txt (read-only)
from dotenv import dotenv_values
from pymongo import MongoClient

c = dotenv_values("/app/backend/.env")
db = MongoClient(c["MONGO_URL"])[c["DB_NAME"]]
emails = [e.strip() for e in open("/tmp/rzp_test_users.txt").read().split() if e.strip()]
for u in db.users.find({"email": {"$in": emails}}, {"_id": 1, "email": 1}):
    uid = str(u["_id"])
    print("USER", u["email"], uid)
    subs = list(db.subscriptions.find({"user_id": uid}, {"_id": 0, "rzp_id": 1, "plan": 1, "plan_id": 1, "mode": 1, "status": 1, "verified_payment_id": 1}))
    for s in subs:
        print("  SUB", s)
    for p in db.payments.find({"user_id": uid}, {"_id": 0, "payment_id": 1, "amount": 1, "status": 1, "mode": 1, "method": 1, "source": 1}):
        print("  PAY", p)
    ids = [s["rzp_id"] for s in subs]
    for w in db.webhook_events.find({"subscription_id": {"$in": ids}}, {"_id": 0, "event": 1, "mode": 1, "processed": 1, "error": 1}):
        print("  HOOK", w)
