"""Billing state-machine tests: real billing router + real MongoDB (isolated test DB), Razorpay API simulated.
Run: cd /app/backend && python -m pytest tests/test_billing_flow.py -q
"""
import asyncio
import hashlib
import hmac
import json
import os
import time

import pytest
from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))
os.environ.update(RAZORPAY_KEY_ID="rzp_test_fake", RAZORPAY_KEY_SECRET="secret_fake", RAZORPAY_WEBHOOK_SECRET="whsec_fake")
os.environ.pop("PAYMENTS_LIVE_APPROVED", None)

from bson import ObjectId  # noqa: E402
from fastapi import Depends, FastAPI, Header, HTTPException  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from motor.motor_asyncio import AsyncIOMotorClient  # noqa: E402

import billing  # noqa: E402

DBNAME = "billing_test_" + str(int(time.time()))
NOW = int(time.time())
FAKE = {"subs": {}, "plans": [], "payments": {}}


async def fake_rzp(method, path, body=None, params=None, m=None):
    if path == "/plans" and method == "GET":
        return {"items": FAKE["plans"]}
    if path == "/plans" and method == "POST":
        p = {"id": f"plan_{len(FAKE['plans'])}", "period": body["period"], "interval": body["interval"], "item": body["item"]}
        FAKE["plans"].append(p)
        return p
    if path.startswith("/plans/"):
        return next(p for p in FAKE["plans"] if p["id"] == path.split("/")[2])
    if path == "/subscriptions" and method == "POST":
        sid = f"sub_{len(FAKE['subs'])}"
        FAKE["subs"][sid] = {"id": sid, "status": "created", "paid_count": 0}
        return FAKE["subs"][sid]
    if path.endswith("/cancel"):
        sid = path.split("/")[2]
        FAKE["subs"][sid]["status"] = "cancelled"
        return FAKE["subs"][sid]
    if path.startswith("/subscriptions/"):
        return FAKE["subs"][path.split("/")[2]]
    if path.startswith("/payments/"):
        return FAKE["payments"][path.split("/")[2]]
    raise AssertionError(path)


billing.rzp = fake_rzp
mongo = AsyncIOMotorClient(os.environ["MONGO_URL"])
db = mongo[DBNAME]


class U:
    def __init__(self, d):
        self.id, self.email, self.name, self.role = str(d["_id"]), d["email"], d["name"], d.get("role", "user")


async def current_user(x_user: str = Header("")):
    d = await db.users.find_one({"_id": ObjectId(x_user)}) if ObjectId.is_valid(x_user) else None
    if not d:
        raise HTTPException(401, "Not authenticated")
    return U(d)


async def admin_user(u=Depends(current_user)):
    if u.role != "admin":
        raise HTTPException(403, "Admin access required")
    return u


router, pro_user, is_pro, startup = billing.build_router(db, current_user, admin_user)
app = FastAPI()
app.include_router(router)


@app.get("/api/pro-only")
async def pro_only(u=Depends(pro_user)):
    return {"ok": True}


def sign(pid, sid, key="secret_fake"):
    return hmac.new(key.encode(), f"{pid}|{sid}".encode(), hashlib.sha256).hexdigest()


def hook(client, event, sid, event_id, payment=None, secret="whsec_fake"):
    body = {"event": event, "payload": {"subscription": {"entity": FAKE["subs"][sid]}}}
    if payment:
        body["payload"]["payment"] = {"entity": payment}
    raw = json.dumps(body).encode()
    sig = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    return client.post("/api/razorpay/webhook", content=raw, headers={"x-razorpay-signature": sig, "x-razorpay-event-id": event_id,
                                                                      "content-type": "application/json"})


@pytest.fixture(scope="module")
def ctx():
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    client = TestClient(app)
    run = lambda c: client.portal.call(lambda: c) if False else None  # noqa: E731
    ids = {}
    with client:
        async def seed():
            for k, role in (("old", "user"), ("admin", "admin")):
                r = await db.users.insert_one({"email": f"{k}@t.io", "name": k, "role": role})
                ids[k] = str(r.inserted_id)
            await startup()  # launch grant for existing users
            for k in ("a", "b"):
                r = await db.users.insert_one({"email": f"{k}@t.io", "name": k, "role": "user"})
                ids[k] = str(r.inserted_id)
        client.portal.call(seed)
        yield client, ids, client.portal
        client.portal.call(mongo.drop_database, DBNAME)
    loop.close()


def H(uid):
    return {"x-user": uid}


def test_launch_grant_and_starter(ctx):
    c, ids, _ = ctx
    old = c.get("/api/billing/me", headers=H(ids["old"])).json()
    assert old["tier"] == "pro" and old["source"] == "complimentary" and old["grant"]["ends_at"]
    a = c.get("/api/billing/me", headers=H(ids["a"])).json()
    assert a["tier"] == "starter"
    assert c.get("/api/pro-only", headers=H(ids["a"])).status_code == 402
    assert c.get("/api/billing/me", headers=H(ids["admin"])).json()["tier"] == "pro"


def test_monthly_checkout_verify_and_isolation(ctx):
    c, ids, _ = ctx
    r = c.post("/api/billing/subscribe", headers=H(ids["a"]), json={"plan": "monthly"})
    assert r.status_code == 200, r.text
    sid = r.json()["subscription_id"]
    assert "secret" not in json.dumps(r.json()).lower()
    # same plan within an hour reuses the pending subscription (no duplicates)
    assert c.post("/api/billing/subscribe", headers=H(ids["a"]), json={"plan": "monthly"}).json()["subscription_id"] == sid
    # forged signature rejected, no Pro
    bad = c.post("/api/billing/verify", headers=H(ids["a"]), json={"razorpay_payment_id": "pay_1", "razorpay_subscription_id": sid, "razorpay_signature": "0" * 64})
    assert bad.status_code == 400
    assert c.get("/api/billing/me", headers=H(ids["a"])).json()["tier"] == "starter"
    # another user cannot verify/claim A's subscription
    steal = c.post("/api/billing/verify", headers=H(ids["b"]), json={"razorpay_payment_id": "pay_1", "razorpay_subscription_id": sid, "razorpay_signature": sign("pay_1", sid)})
    assert steal.status_code == 404
    # Razorpay reports the subscription active after the authorisation payment
    FAKE["subs"][sid].update(status="active", current_start=NOW, current_end=NOW + 30 * 86400, charge_at=NOW + 30 * 86400, paid_count=1)
    FAKE["payments"]["pay_1"] = {"id": "pay_1", "amount": 39900, "currency": "INR", "status": "captured", "method": "card", "created_at": NOW}
    ok = c.post("/api/billing/verify", headers=H(ids["a"]), json={"razorpay_payment_id": "pay_1", "razorpay_subscription_id": sid, "razorpay_signature": sign("pay_1", sid)})
    assert ok.status_code == 200 and ok.json()["tier"] == "pro" and ok.json()["plan"] == "monthly" and ok.json()["renews_at"]
    assert c.get("/api/pro-only", headers=H(ids["a"])).status_code == 200
    assert c.get("/api/pro-only", headers=H(ids["b"])).status_code == 402
    assert c.post("/api/billing/subscribe", headers=H(ids["a"]), json={"plan": "annual"}).status_code == 409
    me_b = c.get("/api/billing/me", headers=H(ids["b"])).json()
    assert me_b["payments"] == [] and me_b["history"] == []
    ctx[1]["sid_a"] = sid


def test_webhooks_signature_duplicates_renewal_failure(ctx):
    c, ids, _ = ctx
    sid = ids["sid_a"]
    assert hook(c, "subscription.charged", sid, "evt_x", secret="wrong").status_code == 400
    FAKE["payments"]["pay_2"] = {"id": "pay_2", "amount": 39900, "status": "captured", "created_at": NOW + 1}
    FAKE["subs"][sid].update(paid_count=2, current_end=NOW + 60 * 86400, charge_at=NOW + 60 * 86400)
    assert hook(c, "subscription.charged", sid, "evt_1", FAKE["payments"]["pay_2"]).json() == {"ok": True}
    assert hook(c, "subscription.charged", sid, "evt_1", FAKE["payments"]["pay_2"]).json().get("duplicate") is True
    me = c.get("/api/billing/me", headers=H(ids["a"])).json()
    assert len([p for p in me["payments"] if p["id"] == "pay_2"]) == 1 and len(me["payments"]) == 2
    # renewal fails -> pending: Razorpay retrying, Pro stays on
    FAKE["subs"][sid]["status"] = "pending"
    hook(c, "subscription.pending", sid, "evt_2", {"id": "pay_3", "amount": 39900, "status": "failed", "error_description": "Card declined", "created_at": NOW + 2})
    me = c.get("/api/billing/me", headers=H(ids["a"])).json()
    assert me["tier"] == "pro" and me["status"] == "pending"
    assert any(p["status"] == "failed" for p in me["payments"])
    # retries exhausted -> halted: back to Starter, data untouched
    FAKE["subs"][sid]["status"] = "halted"
    hook(c, "subscription.halted", sid, "evt_3")
    assert c.get("/api/billing/me", headers=H(ids["a"])).json()["tier"] == "starter"
    assert c.get("/api/pro-only", headers=H(ids["a"])).status_code == 402
    # payment recovered -> active again
    FAKE["subs"][sid]["status"] = "active"
    hook(c, "subscription.activated", sid, "evt_4")
    assert c.get("/api/billing/me", headers=H(ids["a"])).json()["tier"] == "pro"


def test_cancel_keeps_access_until_period_end_then_expires(ctx):
    c, ids, portal = ctx
    sid = ids["sid_a"]
    r = c.post("/api/billing/cancel", headers=H(ids["a"]))
    assert r.status_code == 200, r.text
    assert r.json()["tier"] == "pro" and r.json()["cancel_at_cycle_end"] and r.json()["ends_at"]
    assert c.post("/api/billing/cancel", headers=H(ids["a"])).status_code == 400
    # paid period ends -> expiry
    FAKE["subs"][sid].update(status="cancelled", current_end=NOW - 10)
    hook(c, "subscription.cancelled", sid, "evt_5")
    me = c.get("/api/billing/me", headers=H(ids["a"])).json()
    assert me["tier"] == "starter" and me["last_status"] == "cancelled"
    # can subscribe again after expiry
    assert c.post("/api/billing/subscribe", headers=H(ids["a"]), json={"plan": "annual"}).status_code == 200


def test_annual_plan_and_completed(ctx):
    c, ids, _ = ctx
    sid = c.post("/api/billing/subscribe", headers=H(ids["b"]), json={"plan": "annual"}).json()["subscription_id"]
    FAKE["subs"][sid].update(status="active", current_start=NOW, current_end=NOW + 365 * 86400, charge_at=NOW + 365 * 86400)
    FAKE["payments"]["pay_9"] = {"id": "pay_9", "amount": 299900, "status": "captured", "created_at": NOW}
    me = c.post("/api/billing/verify", headers=H(ids["b"]), json={"razorpay_payment_id": "pay_9", "razorpay_subscription_id": sid, "razorpay_signature": sign("pay_9", sid)}).json()
    assert me["tier"] == "pro" and me["plan"] == "annual"
    annual = [p for p in FAKE["plans"] if p["period"] == "yearly"][0]
    assert annual["item"]["amount"] == 299900 and annual["item"]["name"] == "SELF Pro Annual"
    FAKE["subs"][sid]["status"] = "expired"
    hook(c, "subscription.expired", sid, "evt_6")
    assert c.get("/api/billing/me", headers=H(ids["b"])).json()["tier"] == "starter"


def test_admin_grant_audit_and_summary(ctx):
    c, ids, _ = ctx
    assert c.get("/api/admin/billing/summary", headers=H(ids["a"])).status_code == 403
    assert c.post("/api/admin/billing/grant", headers=H(ids["a"]), json={"user_id": ids["b"], "days": 30, "reason": "x" * 5}).status_code == 403
    g = c.post("/api/admin/billing/grant", headers=H(ids["admin"]), json={"user_id": ids["b"], "days": 30, "reason": "Ambassador"})
    assert g.status_code == 200
    assert c.get("/api/billing/me", headers=H(ids["b"])).json()["source"] == "complimentary"
    audit = c.get("/api/admin/billing/audit", headers=H(ids["admin"])).json()
    assert any(a["action"] == "grant_pro" and a["details"]["reason"] == "Ambassador" and a["admin_email"] == "admin@t.io" for a in audit)
    assert c.post(f"/api/admin/billing/revoke-grants/{ids['b']}", headers=H(ids["admin"])).json()["revoked"] == 1
    assert c.get("/api/billing/me", headers=H(ids["b"])).json()["tier"] == "starter"
    s = c.get("/api/admin/billing/summary", headers=H(ids["admin"])).json()
    assert s["revenue_total"] == (39900 * 2 + 299900) / 100 and s["mode"] == "test"
    users = c.get("/api/admin/billing/users", headers=H(ids["admin"])).json()
    assert {u["email"] for u in users} >= {"a@t.io", "b@t.io"}


def test_live_mode_blocked_without_approval(ctx):
    c, ids, _ = ctx
    os.environ["RAZORPAY_KEY_ID"] = "rzp_live_fake"
    try:
        assert c.get("/api/billing/plans").json()["checkout_available"] is False
        assert c.post("/api/billing/subscribe", headers=H(ids["b"]), json={"plan": "monthly"}).status_code == 503
    finally:
        os.environ["RAZORPAY_KEY_ID"] = "rzp_test_fake"
