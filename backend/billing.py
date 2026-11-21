"""SELF Pro membership: Razorpay Subscriptions, entitlements, complimentary grants and admin tools.

Pro access is only ever granted by the server, from (a) a Razorpay subscription whose status was
fetched from Razorpay's API, (b) an admin/system complimentary grant, or (c) the admin role.
"""
import base64
import hashlib
import hmac
import json
import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

import httpx
from bson import ObjectId
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

log = logging.getLogger("billing")
RZP = "https://api.razorpay.com/v1"

PLANS = {
    "monthly": {"name": "SELF Pro Monthly", "amount": 39900, "period": "monthly", "interval": 1, "total_count": 120,
                "price_label": "₹399", "per": "month", "billing": "Billed ₹399 every month"},
    "annual": {"name": "SELF Pro Annual", "amount": 299900, "period": "yearly", "interval": 1, "total_count": 10,
               "price_label": "₹2,999", "per": "year", "billing": "Billed ₹2,999 every year"},
}
# Razorpay statuses that keep Pro on. "pending" = renewal failed and Razorpay is still retrying.
PRO_STATUSES = {"authenticated", "active", "pending"}
OPEN_STATUSES = PRO_STATUSES | {"created", "halted"}
LAUNCH_GRANT_DAYS = 30

FREE_LESSONS = {"how-to-start", "progressive-overload", "recovery-basics", "soreness-vs-pain", "calories-explained"}

STARTER_FEATURES = ["Account, fitness profile and body assessment", "A basic 3-day workout plan",
                    "Workout logging and session history", "Body measurements and progress photos",
                    "The first lesson of every SELF Academy topic"]
PRO_FEATURES = ["A personalised plan built around your goal, schedule and equipment",
                "Progress insights: consistency heatmap, weekly volume and best lifts",
                "Nutrition: calorie & macro targets, food diary, water and recipes",
                "Meal planning and nutrition analytics", "Weekly progress reviews with coaching insights",
                "Full SELF Academy library"]
TERMS = ["Prices are in Indian Rupees. The amount shown is the total you are charged, including applicable taxes.",
         "Your subscription renews automatically each billing period until you cancel.",
         "Cancel any time from this screen. You keep SELF Pro until the end of the period you have paid for; no partial refunds.",
         "If a renewal payment fails, Razorpay retries it and you keep SELF Pro while it retries. If all retries fail, your plan returns to SELF Starter.",
         "Your workouts, nutrition logs and progress history are never deleted when a plan ends."]


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def iso(dt: Optional[datetime]) -> Optional[str]:
    return dt.isoformat() if dt else None


def ts(epoch) -> Optional[str]:
    return iso(datetime.fromtimestamp(int(epoch), timezone.utc)) if epoch else None


# Test-mode keys saved by an admin in the app (encrypted at rest). Environment secrets always win.
_stored: dict = {}


def _fernet():
    from cryptography.fernet import Fernet
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(("rzp-cfg:" + os.environ["JWT_SECRET"]).encode()).digest()))


def _dec(v: Optional[str]) -> str:
    if not v:
        return ""
    try:
        return _fernet().decrypt(v.encode()).decode()
    except Exception:  # encryption key changed: treat as not set up (admin can re-save)
        log.warning("Saved Razorpay settings could not be decrypted; re-save them in Admin → Members")
        return ""


def _creds() -> tuple:
    if os.environ.get("RAZORPAY_KEY_ID"):
        return os.environ["RAZORPAY_KEY_ID"].strip(), os.environ.get("RAZORPAY_KEY_SECRET", "").strip(), "environment"
    if os.environ.get("RAZORPAY_TEST_KEY_ID"):
        return os.environ["RAZORPAY_TEST_KEY_ID"].strip(), os.environ.get("RAZORPAY_TEST_KEY_SECRET", "").strip(), "environment"
    if _stored.get("key_id"):
        return _stored["key_id"], _dec(_stored.get("secret_enc")), "admin"
    return "", "", None


def key_id() -> str:
    return _creds()[0]


def key_secret() -> str:
    return _creds()[1]


def webhook_secret() -> str:
    return os.environ.get("RAZORPAY_WEBHOOK_SECRET", "").strip() or _dec(_stored.get("webhook_enc"))


def mode() -> str:
    kid = key_id()
    return "live" if kid.startswith("rzp_live_") else "test" if kid.startswith("rzp_test_") else "unconfigured"


def checkout_block_reason() -> Optional[str]:
    if not (key_id() and key_secret()):
        return "Payments are not set up yet."
    if mode() == "live" and os.environ.get("PAYMENTS_LIVE_APPROVED", "").lower() != "true":
        return "Live payments have not been switched on yet."
    return None


class RazorpayError(Exception):
    pass


async def rzp(method: str, path: str, body: Optional[dict] = None, params: Optional[dict] = None) -> dict:
    try:
        async with httpx.AsyncClient(timeout=20) as c:
            r = await c.request(method, f"{RZP}{path}", json=body, params=params,
                                auth=(key_id(), key_secret()))
    except httpx.HTTPError as e:
        raise RazorpayError(f"network: {type(e).__name__}")
    if r.status_code >= 400:
        try:
            desc = r.json().get("error", {}).get("description", "")
        except ValueError:
            desc = ""
        raise RazorpayError(f"{r.status_code}: {desc[:160]}")
    return r.json()


_plan_ids: dict = {}


async def plan_id(kind: str) -> str:
    """Resolve the Razorpay plan id. Uses RAZORPAY_PLAN_<KIND>_ID if set (required in live mode, never created).
    In test mode, finds the matching test plan or creates it once. Always checks amount and period."""
    if kind in _plan_ids:
        return _plan_ids[kind]
    p = PLANS[kind]
    pid = os.environ.get(f"RAZORPAY_PLAN_{kind.upper()}_ID", "").strip()
    if pid:
        plan = await rzp("GET", f"/plans/{pid}")
    elif mode() == "test":
        found = (await rzp("GET", "/plans", params={"count": 100})).get("items", [])
        plan = next((x for x in found if x["item"]["name"] == p["name"] and x["item"]["amount"] == p["amount"]
                     and x["period"] == p["period"] and x["interval"] == p["interval"]), None)
        if not plan:
            plan = await rzp("POST", "/plans", {"period": p["period"], "interval": p["interval"],
                                                "item": {"name": p["name"], "amount": p["amount"], "currency": "INR",
                                                         "description": f"{p['name']} (test mode)"}})
            log.info("Created Razorpay TEST plan %s for %s", plan["id"], kind)
    else:
        raise RazorpayError(f"RAZORPAY_PLAN_{kind.upper()}_ID is not set")
    if plan["item"]["amount"] != p["amount"] or plan["period"] != p["period"] or plan["interval"] != p["interval"]:
        raise RazorpayError(f"Plan {plan['id']} does not match {p['name']} ({p['price_label']}/{p['per']})")
    _plan_ids[kind] = plan["id"]
    return plan["id"]


def sub_gives_pro(s: dict, now: datetime) -> bool:
    if s.get("status") in PRO_STATUSES:
        return True
    end = s.get("current_end")
    return s.get("status") == "cancelled" and bool(end) and datetime.fromisoformat(end) > now


def build_router(db, current_user, admin_user) -> tuple:
    r = APIRouter(prefix="/api")

    async def refresh_settings():
        saved = await db.app_settings.find_one({"_id": "razorpay_test"})
        _stored.clear()
        if saved:
            _stored.update(saved)

    async def compute(user) -> dict:
        now = utcnow()
        subs = await db.subscriptions.find({"user_id": user.id}).sort("created_at", -1).to_list(50)
        paying = next((s for s in subs if sub_gives_pro(s, now)), None)
        grant = await db.pro_grants.find_one({"user_id": user.id, "revoked_at": None, "ends_at": {"$gt": iso(now)}},
                                             sort=[("ends_at", -1)])
        latest = next((s for s in subs if s.get("status") != "created"), None)
        out = {"tier": "starter", "source": None, "plan": None, "status": None, "renews_at": None, "ends_at": None,
               "cancel_at_cycle_end": False, "grant": None, "subscription_id": None,
               "last_status": latest.get("status") if latest else None}
        if grant:
            out.update(tier="pro", source="complimentary", ends_at=grant["ends_at"],
                       grant={"starts_at": grant["starts_at"], "ends_at": grant["ends_at"], "reason": grant.get("reason", "")})
        if paying:
            cancelling = paying["status"] == "cancelled" or paying.get("cancel_at_cycle_end")
            out.update(tier="pro", source="subscription", plan=paying["plan"], status=paying["status"],
                       subscription_id=paying["rzp_id"], cancel_at_cycle_end=bool(cancelling),
                       renews_at=None if cancelling else paying.get("charge_at") or paying.get("current_end"),
                       ends_at=paying.get("current_end") if cancelling else None)
        if user.role == "admin" and out["tier"] != "pro":
            out.update(tier="pro", source="admin")
        out["is_pro"] = out["tier"] == "pro"
        return out

    async def is_pro(user) -> bool:
        return (await compute(user))["is_pro"]

    async def pro_user(user=Depends(current_user)):
        if not await is_pro(user):
            raise HTTPException(402, "This is a SELF Pro feature. Upgrade to unlock it.")
        return user

    async def sync_sub(rzp_id: str, entity: Optional[dict] = None) -> Optional[dict]:
        """Store the subscription state as reported by Razorpay's API (never by the client)."""
        local = await db.subscriptions.find_one({"rzp_id": rzp_id})
        if not local:
            return None
        e = entity if entity and entity.get("id") == rzp_id else await rzp("GET", f"/subscriptions/{rzp_id}")
        upd = {"status": e["status"], "current_start": ts(e.get("current_start")), "current_end": ts(e.get("current_end")),
               "charge_at": ts(e.get("charge_at")), "ended_at": ts(e.get("ended_at")), "paid_count": e.get("paid_count", 0),
               "remaining_count": e.get("remaining_count"), "synced_at": iso(utcnow())}
        if e.get("status") == "cancelled":
            upd["cancel_at_cycle_end"] = True
        if e["status"] != local.get("status"):
            upd["history"] = (local.get("history") or []) + [{"status": e["status"], "at": iso(utcnow())}]
        await db.subscriptions.update_one({"_id": local["_id"]}, {"$set": upd})
        return {**local, **upd}

    async def record_payment(p: dict, sub: dict, source: str):
        if not p.get("id"):
            return
        doc = {"payment_id": p["id"], "user_id": sub["user_id"], "rzp_sub_id": sub["rzp_id"], "plan": sub["plan"],
               "amount": p.get("amount", 0), "currency": p.get("currency", "INR"), "status": p.get("status"),
               "method": p.get("method"), "error": (p.get("error_description") or None), "mode": sub.get("mode"),
               "created_at": ts(p.get("created_at")) or iso(utcnow()), "source": source}
        await db.payments.update_one({"payment_id": p["id"]}, {"$set": doc}, upsert=True)

    async def audit(action: str, admin, target: Optional[str], details: dict):
        await db.billing_audit.insert_one({"action": action, "admin_id": admin.id if admin else "system",
                                           "admin_email": admin.email if admin else "system", "target_user_id": target,
                                           "details": details, "at": iso(utcnow())})

    # ---------------- Customer ----------------
    @r.get("/billing/plans")
    async def plans():
        await refresh_settings()
        return {"mode": mode(), "checkout_available": checkout_block_reason() is None, "unavailable_reason": checkout_block_reason(),
                "key_id": key_id() if checkout_block_reason() is None else None,
                "plans": [{"id": k, "name": v["name"], "price_label": v["price_label"], "per": v["per"], "billing": v["billing"],
                           "amount": v["amount"]} for k, v in PLANS.items()],
                "starter_features": STARTER_FEATURES, "pro_features": PRO_FEATURES, "terms": TERMS}

    @r.get("/billing/me")
    async def me(user=Depends(current_user)):
        stale = iso(utcnow() - timedelta(minutes=10))
        for s in await db.subscriptions.find({"user_id": user.id, "status": {"$in": list(OPEN_STATUSES | {"cancelled"})},
                                               "synced_at": {"$lt": stale}}).to_list(10):
            try:
                await sync_sub(s["rzp_id"])
            except RazorpayError as e:
                log.warning("Subscription refresh failed: %s", e)
        m = await compute(user)
        subs = await db.subscriptions.find({"user_id": user.id, "status": {"$ne": "created"}}).sort("created_at", -1).to_list(20)
        pays = await db.payments.find({"user_id": user.id}).sort("created_at", -1).to_list(50)
        m["history"] = [{"id": s["rzp_id"], "plan": s["plan"], "status": s["status"], "created_at": s["created_at"],
                         "current_end": s.get("current_end")} for s in subs]
        m["payments"] = [{"id": p["payment_id"], "amount": p["amount"], "status": p["status"], "plan": p["plan"],
                          "created_at": p["created_at"]} for p in pays]
        return m

    class SubscribeIn(BaseModel):
        plan: Literal["monthly", "annual"]

    @r.post("/billing/subscribe")
    async def subscribe(body: SubscribeIn, user=Depends(current_user)):
        await refresh_settings()
        reason = checkout_block_reason()
        if reason:
            raise HTTPException(503, reason)
        m = await compute(user)
        if m["source"] == "subscription" and not m["cancel_at_cycle_end"]:
            raise HTTPException(409, "You already have an active SELF Pro subscription.")
        try:
            pid = await plan_id(body.plan)
            recent = await db.subscriptions.find_one({"user_id": user.id, "plan_id": pid, "status": "created", "mode": mode(),
                                                       "created_at": {"$gt": iso(utcnow() - timedelta(hours=1))}})
            if recent:
                sub_id = recent["rzp_id"]
            else:
                p = PLANS[body.plan]
                e = await rzp("POST", "/subscriptions", {"plan_id": pid, "total_count": p["total_count"], "quantity": 1,
                                                          "customer_notify": 1, "notes": {"app_user_id": user.id, "plan": body.plan}})
                sub_id = e["id"]
                await db.subscriptions.insert_one({
                    "rzp_id": sub_id, "user_id": user.id, "email": user.email, "plan": body.plan, "plan_id": pid,
                    "amount": p["amount"], "mode": mode(), "status": e["status"], "created_at": iso(utcnow()),
                    "synced_at": iso(utcnow()), "history": [{"status": e["status"], "at": iso(utcnow())}]})
        except RazorpayError as e:
            log.warning("Subscription create failed: %s", e)
            raise HTTPException(502, "We couldn't start checkout. Please try again in a moment.")
        return {"subscription_id": sub_id, "key_id": key_id(), "plan": body.plan,
                "name": user.name, "email": user.email, "description": PLANS[body.plan]["billing"], "mode": mode()}

    class VerifyIn(BaseModel):
        razorpay_payment_id: str = Field(min_length=4, max_length=64)
        razorpay_subscription_id: str = Field(min_length=4, max_length=64)
        razorpay_signature: str = Field(min_length=10, max_length=200)

    @r.post("/billing/verify")
    async def verify(body: VerifyIn, user=Depends(current_user)):
        await refresh_settings()
        local = await db.subscriptions.find_one({"rzp_id": body.razorpay_subscription_id, "user_id": user.id})
        if not local:
            raise HTTPException(404, "Subscription not found")
        msg = f"{body.razorpay_payment_id}|{local['rzp_id']}".encode()
        expected = hmac.new(key_secret().encode(), msg, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected, body.razorpay_signature):
            log.warning("Invalid payment signature for user %s", user.id)
            raise HTTPException(400, "Payment could not be verified")
        try:
            sub = await sync_sub(local["rzp_id"])
            pay = await rzp("GET", f"/payments/{body.razorpay_payment_id}")
            await record_payment(pay, sub, "checkout")
        except RazorpayError as e:
            log.warning("Verify sync failed: %s", e)
            raise HTTPException(502, "Payment received. Your membership will update in a moment.")
        await db.subscriptions.update_one({"_id": local["_id"]}, {"$set": {"verified_payment_id": body.razorpay_payment_id}})
        return await compute(user)

    @r.post("/billing/cancel")
    async def cancel(user=Depends(current_user)):
        await refresh_settings()
        m = await compute(user)
        if m["source"] != "subscription" or m["cancel_at_cycle_end"]:
            raise HTTPException(400, "There is no active subscription to cancel.")
        local = await db.subscriptions.find_one({"rzp_id": m["subscription_id"], "user_id": user.id})
        try:
            at_end = 1 if local.get("status") == "active" else 0  # no billing cycle yet -> cancel now
            e = await rzp("POST", f"/subscriptions/{local['rzp_id']}/cancel", {"cancel_at_cycle_end": at_end})
            await db.subscriptions.update_one({"_id": local["_id"]}, {"$set": {"cancel_at_cycle_end": True,
                                                                                "cancel_requested_at": iso(utcnow())}})
            await sync_sub(local["rzp_id"], e)
        except RazorpayError as e:
            log.warning("Cancel failed: %s", e)
            raise HTTPException(502, "We couldn't cancel right now. Please try again.")
        return await compute(user)

    # ---------------- Webhook ----------------
    @r.post("/razorpay/webhook")
    async def webhook(request: Request, x_razorpay_signature: str = Header(""), x_razorpay_event_id: str = Header("")):
        await refresh_settings()
        secret = webhook_secret()
        raw = await request.body()
        expected = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest() if secret else ""
        if not secret or not hmac.compare_digest(expected, x_razorpay_signature):
            raise HTTPException(400, "Invalid signature")
        try:
            event = json.loads(raw)
        except ValueError:
            raise HTTPException(400, "Invalid payload")
        event_id = x_razorpay_event_id or hashlib.sha256(raw).hexdigest()
        try:
            await db.webhook_events.insert_one({"event_id": event_id, "event": event.get("event"), "received_at": iso(utcnow()),
                                                "processed": False})
        except DuplicateKeyError:
            seen = await db.webhook_events.find_one({"event_id": event_id})
            if seen and seen.get("processed"):
                return {"ok": True, "duplicate": True}
            # an earlier delivery failed mid-way: processing is idempotent, so retry it
        try:
            name = event.get("event", "")
            payload = event.get("payload", {})
            sub_e = payload.get("subscription", {}).get("entity", {})
            pay_e = payload.get("payment", {}).get("entity", {})
            sub = None
            if sub_e.get("id"):
                # Always re-fetch: webhooks can arrive out of order, the API holds the current truth.
                sub = await sync_sub(sub_e["id"])
            if sub and pay_e.get("id"):
                await record_payment(pay_e, sub, name)
            elif name == "payment.failed" and pay_e.get("id"):
                await db.payment_failures.update_one({"payment_id": pay_e["id"]}, {"$set": {
                    "payment_id": pay_e["id"], "amount": pay_e.get("amount"), "error": pay_e.get("error_description"),
                    "invoice_id": pay_e.get("invoice_id"), "email": pay_e.get("email"), "at": iso(utcnow())}}, upsert=True)
            await db.webhook_events.update_one({"event_id": event_id}, {"$set": {"processed": True,
                                                                                  "subscription_id": sub_e.get("id")}})
        except Exception as e:
            await db.webhook_events.update_one({"event_id": event_id}, {"$set": {"error": type(e).__name__}})
            log.warning("Webhook processing failed (%s): %s", event.get("event"), type(e).__name__)
            raise HTTPException(500, "Processing failed")
        return {"ok": True}

    # ---------------- Admin ----------------
    @r.get("/admin/billing/summary")
    async def summary(_=Depends(admin_user)):
        now = utcnow()
        subs = await db.subscriptions.find({"status": {"$ne": "created"}}).to_list(5000)
        latest = {}
        for s in sorted(subs, key=lambda x: x["created_at"]):
            latest[s["user_id"]] = s
        by_status = {}
        for s in subs:
            by_status[s["status"]] = by_status.get(s["status"], 0) + 1
        paying = [s for s in subs if sub_gives_pro(s, now)]
        grants = await db.pro_grants.count_documents({"revoked_at": None, "ends_at": {"$gt": iso(now)}})
        pays = await db.payments.find({"status": "captured"}).to_list(10000)
        months = {}
        for p in pays:
            k = p["created_at"][:7]
            months[k] = months.get(k, 0) + p["amount"]
        return {"mode": mode(), "checkout_available": checkout_block_reason() is None,
                "users": await db.users.count_documents({}),
                "pro_monthly": sum(1 for s in paying if s["plan"] == "monthly"),
                "pro_annual": sum(1 for s in paying if s["plan"] == "annual"),
                "complimentary": grants, "by_status": by_status,
                "revenue_total": sum(p["amount"] for p in pays) / 100,
                "revenue_by_month": [{"month": k, "amount": v / 100} for k, v in sorted(months.items(), reverse=True)][:12],
                "failed_payments": await db.payments.count_documents({"status": "failed"}) + await db.payment_failures.count_documents({})}

    @r.get("/admin/billing/users")
    async def users(_=Depends(admin_user)):
        out = []
        for d in await db.users.find({}).sort("created_at", -1).to_list(1000):
            u = type("U", (), {"id": str(d["_id"]), "role": d.get("role", "user")})
            m = await compute(u)
            last = await db.payments.find_one({"user_id": u.id}, sort=[("created_at", -1)])
            out.append({"id": u.id, "name": d.get("name"), "email": d.get("email"), "tier": m["tier"], "source": m["source"],
                        "plan": m["plan"], "status": m["status"] or m["last_status"], "renews_at": m["renews_at"],
                        "ends_at": m["ends_at"], "last_payment": {"status": last["status"], "amount": last["amount"],
                                                                  "at": last["created_at"]} if last else None})
        return out

    class GrantIn(BaseModel):
        user_id: str
        days: int = Field(ge=1, le=730)
        reason: str = Field(min_length=3, max_length=200)

    @r.post("/admin/billing/grant")
    async def grant(body: GrantIn, admin=Depends(admin_user)):
        if not ObjectId.is_valid(body.user_id) or not await db.users.find_one({"_id": ObjectId(body.user_id)}):
            raise HTTPException(404, "User not found")
        now = utcnow()
        g = {"user_id": body.user_id, "starts_at": iso(now), "ends_at": iso(now + timedelta(days=body.days)),
             "reason": body.reason.strip(), "granted_by": admin.id, "granted_by_email": admin.email,
             "created_at": iso(now), "revoked_at": None}
        res = await db.pro_grants.insert_one(g)
        await audit("grant_pro", admin, body.user_id, {"days": body.days, "reason": g["reason"], "ends_at": g["ends_at"]})
        return {"id": str(res.inserted_id), "ends_at": g["ends_at"]}

    @r.post("/admin/billing/revoke-grants/{user_id}")
    async def revoke(user_id: str, admin=Depends(admin_user)):
        if not ObjectId.is_valid(user_id) or not await db.users.find_one({"_id": ObjectId(user_id)}):
            raise HTTPException(404, "User not found")
        res = await db.pro_grants.update_many({"user_id": user_id, "revoked_at": None},
                                              {"$set": {"revoked_at": iso(utcnow()), "revoked_by": admin.email}})
        await audit("revoke_pro_grants", admin, user_id, {"revoked": res.modified_count})
        return {"revoked": res.modified_count}

    @r.get("/admin/billing/audit")
    async def audit_log(_=Depends(admin_user)):
        docs = await db.billing_audit.find({}).sort("at", -1).to_list(200)
        return [{k: v for k, v in d.items() if k != "_id"} for d in docs]

    class ConfigIn(BaseModel):
        key_id: str = Field("", max_length=64)
        key_secret: str = Field("", max_length=128)
        webhook_secret: str = Field("", max_length=128)

    def config_out(request: Optional[Request] = None) -> dict:
        kid, sec, source = _creds()
        return {"mode": mode(), "source": source, "key_id_hint": f"{kid[:9]}…{kid[-4:]}" if kid else None,
                "has_secret": bool(sec), "has_webhook_secret": bool(webhook_secret()),
                "checkout_available": checkout_block_reason() is None, "unavailable_reason": checkout_block_reason(),
                "env_locked": bool(os.environ.get("RAZORPAY_KEY_ID") or os.environ.get("RAZORPAY_TEST_KEY_ID")),
                "webhook_path": "/api/razorpay/webhook",
                "updated_at": _stored.get("updated_at"), "updated_by": _stored.get("updated_by")}

    @r.get("/admin/billing/config")
    async def get_config(_=Depends(admin_user)):
        await refresh_settings()
        return config_out()

    @r.post("/admin/billing/config")
    async def save_config(body: ConfigIn, admin=Depends(admin_user)):
        """Save Razorpay TEST keys. Live keys are refused here; they belong in Emergent's secure secrets."""
        if os.environ.get("RAZORPAY_KEY_ID") or os.environ.get("RAZORPAY_TEST_KEY_ID"):
            raise HTTPException(409, "Keys are already managed in Emergent's secure settings.")
        kid, sec, wh = body.key_id.strip(), body.key_secret.strip(), body.webhook_secret.strip()
        if kid.startswith("rzp_live_"):
            raise HTTPException(422, "Live keys can't be saved here. Live payments stay off until you approve them.")
        if kid and not kid.startswith("rzp_test_"):
            raise HTTPException(422, "That doesn't look like a Razorpay Test Key ID (it starts with rzp_test_).")
        new_kid = kid or _stored.get("key_id", "")
        new_sec = sec or (_dec(_stored.get("secret_enc")) if kid in ("", _stored.get("key_id")) else "")
        if (kid or sec) and not (new_kid and new_sec):
            raise HTTPException(422, "Enter both the Test Key ID and the Test Key Secret.")
        if kid or sec:
            try:
                async with httpx.AsyncClient(timeout=20) as c:
                    resp = await c.get(f"{RZP}/plans", params={"count": 1}, auth=(new_kid, new_sec))
            except httpx.HTTPError:
                raise HTTPException(502, "Couldn't reach Razorpay to check the keys. Please try again.")
            if resp.status_code in (401, 403):
                raise HTTPException(422, "Razorpay rejected these keys. Check the Test Key ID and Secret.")
            if resp.status_code >= 400:
                raise HTTPException(502, "Razorpay couldn't confirm the keys right now. Please try again.")
        doc = {"_id": "razorpay_test", "key_id": new_kid, "updated_at": iso(utcnow()), "updated_by": admin.email,
               "secret_enc": _fernet().encrypt(new_sec.encode()).decode() if new_sec else _stored.get("secret_enc"),
               "webhook_enc": _fernet().encrypt(wh.encode()).decode() if wh else _stored.get("webhook_enc")}
        await db.app_settings.replace_one({"_id": "razorpay_test"}, doc, upsert=True)
        _stored.clear()
        _stored.update(doc)
        _plan_ids.clear()
        await audit("update_payment_settings", admin, None, {"key_id_hint": f"{new_kid[:9]}…{new_kid[-4:]}" if new_kid else None,
                                                             "keys_changed": bool(kid or sec), "webhook_changed": bool(wh)})
        return config_out()

    async def startup():
        saved = await db.app_settings.find_one({"_id": "razorpay_test"})
        if saved:
            _stored.update(saved)
        await db.subscriptions.create_index("rzp_id", unique=True)
        await db.subscriptions.create_index([("user_id", 1), ("created_at", -1)])
        await db.webhook_events.create_index("event_id", unique=True)
        await db.payments.create_index("payment_id", unique=True)
        await db.pro_grants.create_index([("user_id", 1), ("ends_at", -1)])
        # One-time launch gift: every account that existed before payments launched gets 30 days of Pro.
        if not await db.migrations.find_one({"_id": "launch_pro_grant_v1"}):
            now = utcnow()
            users_ = await db.users.find({}, {"_id": 1, "email": 1}).to_list(10000)
            for u in users_:
                await db.pro_grants.insert_one({"user_id": str(u["_id"]), "starts_at": iso(now),
                                                "ends_at": iso(now + timedelta(days=LAUNCH_GRANT_DAYS)),
                                                "reason": "Founding member: complimentary SELF Pro at launch",
                                                "granted_by": "system", "granted_by_email": "system",
                                                "created_at": iso(now), "revoked_at": None})
            await db.migrations.insert_one({"_id": "launch_pro_grant_v1", "at": iso(now), "users": len(users_)})
            await audit("launch_grant", None, None, {"users": [u["email"] for u in users_], "days": LAUNCH_GRANT_DAYS})

    return r, pro_user, is_pro, startup
