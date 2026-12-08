# Inspect a real 15-minute QA intro trial: API state, DB records and Razorpay's own subscription status.
import os, sys, json, requests
from dotenv import dotenv_values
from pymongo import MongoClient

sys.path.insert(0, "/app/backend")
c = dotenv_values("/app/backend/.env")
for k, v in c.items():
    os.environ.setdefault(k, v)
db = MongoClient(c["MONGO_URL"])[c["DB_NAME"]]
BASE = dotenv_values("/app/frontend/.env")["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
E = open("/tmp/trialqa_email.txt").read().strip()
TOK = open("/tmp/trialqa_tok").read().strip()
H = {"Authorization": f"Bearer {TOK}"}
u = db.users.find_one({"email": E})
uid = str(u["_id"])
me = requests.get(f"{BASE}/api/billing/me", headers=H).json()
print("billing/me:", json.dumps({k: me.get(k) for k in ["is_pro", "in_trial", "status", "renews_at", "trial_ends_at", "source", "plan", "subscription_id"]}))
print("payments(me):", me.get("payments"))
print("plan/current:", requests.get(f"{BASE}/api/plan/current", headers=H).status_code)
off = requests.get(f"{BASE}/api/billing/offer", headers=H).json()
print("offer trial_eligible:", off.get("trial_eligible"))
for s in db.subscriptions.find({"user_id": uid}).sort("created_at", 1):
    print("SUB", s["rzp_id"], s["status"], "trial_ends", s.get("trial_ends_at"), "charge_at", s.get("charge_at"), "paid", s.get("paid_count"),
          "ending_email_sent_at", s.get("ending_email_sent_at"), "synced", s.get("synced_at"))
print("intro_trials:", [{k: v for k, v in t.items() if k != "_id"} for t in db.intro_trials.find({"user_id": uid})])
sid = me.get("subscription_id")
if sid:
    print("payments db:", [{k: p.get(k) for k in ["payment_id", "amount", "status", "source", "created_at"]} for p in db.payments.find({"rzp_sub_id": sid})])
    print("webhooks:", [(w.get("event"), w.get("processed"), w.get("received_at"), w.get("error")) for w in db.webhook_events.find({"subscription_id": sid})])
    try:
        import billing
        st = db.app_settings.find_one({"_id": "razorpay_test"}) or {}
        billing._stored.update(st)
        kid, sec, _src = billing.creds("test")
        r = requests.get(f"https://api.razorpay.com/v1/subscriptions/{sid}", auth=(kid, sec)).json()
        print("RAZORPAY:", {k: r.get(k) for k in ["status", "start_at", "charge_at", "current_start", "current_end", "paid_count", "auth_attempts"]})
        inv = requests.get("https://api.razorpay.com/v1/invoices", params={"subscription_id": sid}, auth=(kid, sec)).json()
        print("RZP invoices:", [(i.get("id"), i.get("status"), i.get("amount"), i.get("payment_id")) for i in inv.get("items", [])])
    except Exception as e:
        print("razorpay direct check failed:", type(e).__name__, e)
print("recent webhooks (any):", [(w.get("event"), w.get("received_at"), w.get("subscription_id")) for w in db.webhook_events.find().sort("received_at", -1).limit(5)])
