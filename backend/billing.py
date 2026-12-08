"""SELF Pro membership: Razorpay Subscriptions, entitlements, complimentary grants and admin tools.

Pro access is only ever granted by the server, from (a) a Razorpay subscription whose status was
fetched from Razorpay's API, (b) an admin/system complimentary grant, or (c) the admin role.
"""
import asyncio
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

import emails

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
INTRO_TRIAL_HOURS = 168  # production introductory trial: exactly 7 days
QA_TRIAL_MIN_MINUTES = 15  # Test Mode only: shortest trial an admin can set for QA

FREE_LESSONS = {"how-to-start", "progressive-overload", "recovery-basics", "soreness-vs-pain", "calories-explained"}

STARTER_FEATURES: list = []  # no permanent free tier: Project SELF needs a trial or a subscription
PRO_FEATURES = ["Your fitness profile, body assessment, measurements and progress photos",
                "Workout plans, guided sessions, logging and history",
                "A personalised plan built around your goal, schedule and equipment",
                "Progress insights: consistency heatmap, weekly volume and best lifts",
                "Nutrition: calorie & macro targets, food diary, water and recipes",
                "Meal planning and nutrition analytics", "Weekly progress reviews with coaching insights",
                "Full SELF Academy library"]
TERMS = ["Prices are in Indian Rupees. The amount shown is the total you are charged, including applicable taxes.",
         "Your subscription renews automatically each billing period until you cancel.",
         "Cancel any time from this screen. You keep SELF Pro until the end of the period you have paid for; no partial refunds.",
         "If a renewal payment fails, Razorpay retries it and you keep SELF Pro while it retries. If all retries fail, Pro features lock until you subscribe again.",
         "Your workouts, nutrition logs and progress history are never deleted when a plan ends."]


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def iso(dt: Optional[datetime]) -> Optional[str]:
    return dt.isoformat() if dt else None


def ts(epoch) -> Optional[str]:
    return iso(datetime.fromtimestamp(int(epoch), timezone.utc)) if epoch else None


# Test-mode keys saved by an admin in the app (encrypted at rest) and the founder's Live switch.
_stored: dict = {}   # app_settings "razorpay_test"
_switch: dict = {}   # app_settings "payments": {"live_enabled": bool, ...}


def _fernet():
    from cryptography.fernet import Fernet
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(("rzp-cfg:" + os.environ["JWT_SECRET"]).encode()).digest()))


def _dec(v: Optional[str]) -> str:
    if not v:
        return ""
    try:
        return _fernet().decrypt(v.encode()).decode()
    except Exception:  # encryption key changed: treat as not set up (admin can re-save)
        log.warning("Saved Razorpay test settings could not be decrypted; re-save them in Admin → Settings")
        return ""


def _env(name: str) -> str:
    return os.environ.get(name, "").strip()


def test_creds() -> tuple:
    """TEST credentials: RAZORPAY_TEST_KEY_ID/SECRET secrets, a test key in RAZORPAY_KEY_ID, or the admin form."""
    if _env("RAZORPAY_TEST_KEY_ID"):
        return _env("RAZORPAY_TEST_KEY_ID"), _env("RAZORPAY_TEST_KEY_SECRET"), "environment"
    if _env("RAZORPAY_KEY_ID").startswith("rzp_test_"):
        return _env("RAZORPAY_KEY_ID"), _env("RAZORPAY_KEY_SECRET"), "environment"
    if _stored.get("key_id"):
        return _stored["key_id"], _dec(_stored.get("secret_enc")), "admin"
    return "", "", None


def live_creds() -> tuple:
    """LIVE credentials only ever come from the platform secret manager (never the admin form)."""
    kid = _env("RAZORPAY_KEY_ID")
    return (kid, _env("RAZORPAY_KEY_SECRET"), "environment") if kid.startswith("rzp_live_") else ("", "", None)


def mode() -> str:
    if _switch.get("live_enabled") and live_creds()[0]:
        return "live"
    return "test" if test_creds()[0] else "unconfigured"


def creds(m: Optional[str] = None) -> tuple:
    return live_creds() if (m or mode()) == "live" else test_creds()


def key_id(m: Optional[str] = None) -> str:
    return creds(m)[0]


def key_secret(m: Optional[str] = None) -> str:
    return creds(m)[1]


def webhook_secrets() -> list:
    """(mode, secret) pairs. Test and live webhooks may hit the same URL, each signed with its own secret."""
    out = []
    if live_creds()[0] and _env("RAZORPAY_WEBHOOK_SECRET"):
        out.append(("live", _env("RAZORPAY_WEBHOOK_SECRET")))
    test = _env("RAZORPAY_TEST_WEBHOOK_SECRET") or _dec(_stored.get("webhook_enc")) or \
        (_env("RAZORPAY_WEBHOOK_SECRET") if not live_creds()[0] else "")
    if test:
        out.append(("test", test))
    return out


def checkout_block_reason() -> Optional[str]:
    if not (key_id() and key_secret()):
        return "Payments are not set up yet."
    return None


class RazorpayError(Exception):
    pass


async def rzp(method: str, path: str, body: Optional[dict] = None, params: Optional[dict] = None, m: Optional[str] = None) -> dict:
    try:
        async with httpx.AsyncClient(timeout=20) as c:
            r = await c.request(method, f"{RZP}{path}", json=body, params=params, auth=(key_id(m), key_secret(m)))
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


async def plan_id(kind: str, m: Optional[str] = None) -> str:
    """Resolve and validate the Razorpay plan for this mode.
    Live: RAZORPAY_PLAN_<KIND>_ID (your existing live plans; never created).
    Test: RAZORPAY_TEST_PLAN_<KIND>_ID, else the matching test plan is found or created once."""
    m = m or mode()
    if (m, kind) in _plan_ids:
        return _plan_ids[(m, kind)]
    p = PLANS[kind]
    pid = _env(f"RAZORPAY_PLAN_{kind.upper()}_ID") if m == "live" else _env(f"RAZORPAY_TEST_PLAN_{kind.upper()}_ID")
    if pid:
        plan = await rzp("GET", f"/plans/{pid}", m=m)
    elif m == "test":
        found = (await rzp("GET", "/plans", params={"count": 100}, m=m)).get("items", [])
        plan = next((x for x in found if x["item"]["name"] == p["name"] and x["item"]["amount"] == p["amount"]
                     and x["period"] == p["period"] and x["interval"] == p["interval"]), None)
        if not plan:
            plan = await rzp("POST", "/plans", {"period": p["period"], "interval": p["interval"],
                                                "item": {"name": p["name"], "amount": p["amount"], "currency": "INR",
                                                         "description": f"{p['name']} (test mode)"}}, m=m)
            log.info("Created Razorpay TEST plan %s for %s", plan["id"], kind)
    else:
        raise RazorpayError(f"RAZORPAY_PLAN_{kind.upper()}_ID is not set")
    if plan["item"]["amount"] != p["amount"] or plan["period"] != p["period"] or plan["interval"] != p["interval"] \
            or plan["item"].get("currency", "INR") != "INR":
        raise RazorpayError(f"Plan {plan['id']} does not match {p['name']} ({p['price_label']}/{p['per']})")
    _plan_ids[(m, kind)] = plan["id"]
    return plan["id"]


FIRST_CHARGE_GRACE_HOURS = 24  # trial over but Razorpay hasn't charged yet: Pro stays on this long, then locks


def first_charge_pending(s: dict, now: datetime) -> bool:
    return (s.get("status") == "authenticated" and bool(s.get("trial_ends_at")) and s.get("paid_count", 0) == 0
            and datetime.fromisoformat(s["trial_ends_at"]) <= now)


def next_charge(s: dict, now: datetime) -> Optional[str]:
    """Next date money is due. Razorpay's charge_at can lag behind (e.g. after a manual test charge)."""
    for k in ("charge_at", "current_start", "current_end"):
        if s.get(k) and datetime.fromisoformat(s[k]) > now:
            return s[k]
    return s.get("charge_at") or s.get("current_end")


def sub_gives_pro(s: dict, now: datetime) -> bool:
    if first_charge_pending(s, now):
        due = datetime.fromisoformat(s.get("charge_at") or s["trial_ends_at"])
        return now < due + timedelta(hours=FIRST_CHARGE_GRACE_HOURS)
    if s.get("status") in PRO_STATUSES:
        return True
    # Cancelled: Pro stays until the end of the paid period, or of the free trial if cancelled during it.
    ends = [datetime.fromisoformat(x) for x in (s.get("current_end"), s.get("trial_ends_at")) if x]
    return s.get("status") == "cancelled" and bool(ends) and max(ends) > now


def in_trial(s: dict, now: datetime) -> bool:
    return bool(s.get("trial_ends_at")) and s.get("paid_count", 0) == 0 and datetime.fromisoformat(s["trial_ends_at"]) > now


def build_router(db, current_user, admin_user) -> tuple:
    r = APIRouter(prefix="/api")

    async def refresh_settings():
        saved = await db.app_settings.find_one({"_id": "razorpay_test"})
        _stored.clear()
        if saved:
            _stored.update(saved)
        sw = await db.app_settings.find_one({"_id": "payments"})
        _switch.clear()
        if sw:
            _switch.update(sw)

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
        out["in_trial"], out["trial_ends_at"], out["first_charge_pending"] = False, None, False
        if paying:
            cancelling = paying["status"] == "cancelled" or paying.get("cancel_at_cycle_end")
            trial = in_trial(paying, now)
            out["first_charge_pending"] = first_charge_pending(paying, now)
            out.update(tier="pro", source="subscription", plan=paying["plan"], status=paying["status"],
                       subscription_id=paying["rzp_id"], cancel_at_cycle_end=bool(cancelling),
                       renews_at=None if cancelling else next_charge(paying, now),
                       ends_at=(paying.get("trial_ends_at") if trial else paying.get("current_end")) if cancelling else None,
                       in_trial=trial, trial_ends_at=paying.get("trial_ends_at") if trial else None)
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
        e = entity if entity and entity.get("id") == rzp_id else await rzp("GET", f"/subscriptions/{rzp_id}", m=local.get("mode"))
        upd = {"status": e["status"], "current_start": ts(e.get("current_start")), "current_end": ts(e.get("current_end")),
               "charge_at": ts(e.get("charge_at")), "ended_at": ts(e.get("ended_at")), "paid_count": e.get("paid_count", 0),
               "remaining_count": e.get("remaining_count"), "synced_at": iso(utcnow())}
        if e.get("status") == "cancelled":
            upd["cancel_at_cycle_end"] = True
        if e["status"] != local.get("status"):
            upd["history"] = (local.get("history") or []) + [{"status": e["status"], "at": iso(utcnow())}]
        await db.subscriptions.update_one({"_id": local["_id"]}, {"$set": upd})
        if local.get("trial_ends_at") and e["status"] in PRO_STATUSES:
            # The introductory trial is used once the mandate is authorised: one per person, ever.
            try:
                await db.intro_trials.insert_one({"user_id": local["user_id"], "email": local["email"], "rzp_sub_id": rzp_id,
                                                  "plan": local["plan"], "trial_ends_at": local["trial_ends_at"], "at": iso(utcnow())})
            except DuplicateKeyError:
                pass
        return {**local, **upd}

    async def trial_eligible(user) -> bool:
        if await db.intro_trials.find_one({"$or": [{"user_id": user.id}, {"email": user.email}]}):
            return False
        if await db.subscriptions.find_one({"user_id": user.id, "status": {"$ne": "created"}}):
            return False  # earlier members subscribe without a new trial
        return not await db.pro_grants.find_one({"user_id": user.id, "reason": "7-day free trial"})

    def trial_length(m: str) -> timedelta:
        """Live: always exactly 7 days. Test Mode: an admin may shorten it for QA."""
        qa = _switch.get("qa_trial_minutes")
        if m == "test" and qa:
            return timedelta(minutes=int(qa))
        return timedelta(hours=INTRO_TRIAL_HOURS)

    async def record_payment(p: dict, sub: dict, source: str):
        if not p.get("id"):
            return
        doc = {"payment_id": p["id"], "user_id": sub["user_id"], "rzp_sub_id": sub["rzp_id"], "plan": sub["plan"],
               "amount": p.get("amount", 0), "currency": p.get("currency", "INR"), "status": p.get("status"),
               "method": p.get("method"), "error": (p.get("error_description") or None), "mode": sub.get("mode"),
               "created_at": ts(p.get("created_at")) or iso(utcnow()), "source": source}
        prev = await db.payments.find_one({"payment_id": p["id"]}, {"status": 1})
        if prev and prev.get("status") in ("refunded", "partially_refunded"):
            doc.pop("status")
        await db.payments.update_one({"payment_id": p["id"]}, {"$set": doc}, upsert=True)

    async def record_refund(rf: dict, m: str):
        """Refunds are recorded against the payment. Access keeps following the subscription's Razorpay status
        (cancel the subscription as well if the customer should lose Pro)."""
        await db.refunds.update_one({"refund_id": rf["id"]}, {"$set": {
            "refund_id": rf["id"], "payment_id": rf.get("payment_id"), "amount": rf.get("amount", 0), "status": rf.get("status"),
            "mode": m, "created_at": ts(rf.get("created_at")) or iso(utcnow())}}, upsert=True)
        pay = await db.payments.find_one({"payment_id": rf.get("payment_id")})
        if pay:
            total = sum(x["amount"] for x in await db.refunds.find({"payment_id": pay["payment_id"],
                                                                    "status": {"$ne": "failed"}}).to_list(100))
            await db.payments.update_one({"_id": pay["_id"]}, {"$set": {
                "refunded_amount": total, "status": "refunded" if total >= pay["amount"] else "partially_refunded"}})

    async def is_founder(user) -> bool:
        f = await db.app_settings.find_one({"_id": "founder"})
        if f:
            return f["user_id"] == user.id
        return user.email.lower() == os.environ.get("ADMIN_EMAIL", "").strip().lower()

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

    @r.get("/billing/offer")
    async def offer(user=Depends(current_user)):
        """What this person would agree to at checkout: trial eligibility and the exact first billing date."""
        await refresh_settings()
        m = mode()
        eligible = await trial_eligible(user)
        length = trial_length(m) if eligible else timedelta(0)
        first = utcnow() + length
        return {"mode": m, "trial_eligible": eligible, "trial_hours": round(length.total_seconds() / 3600, 2),
                "trial_shortened_for_qa": eligible and m == "test" and length != timedelta(hours=INTRO_TRIAL_HOURS),
                "plans": [{"id": k, "name": v["name"], "price_label": v["price_label"], "per": v["per"],
                           "amount": v["amount"], "first_charge_at": iso(first)} for k, v in PLANS.items()]}

    class SubscribeIn(BaseModel):
        plan: Literal["monthly", "annual"]

    @r.post("/billing/subscribe")
    async def subscribe(body: SubscribeIn, user=Depends(current_user)):
        await refresh_settings()
        reason = checkout_block_reason()
        if reason:
            raise HTTPException(503, reason)
        if not user.verified:
            raise HTTPException(403, "Please verify your email first.")
        m = await compute(user)
        if m["source"] == "subscription" and not m["cancel_at_cycle_end"]:
            raise HTTPException(409, "You already have an active SELF Pro subscription.")
        eligible = await trial_eligible(user)
        try:
            pid = await plan_id(body.plan, mode())
            recent = await db.subscriptions.find_one({"user_id": user.id, "plan_id": pid, "status": "created", "mode": mode(),
                                                       "trial": eligible, "created_at": {"$gt": iso(utcnow() - timedelta(hours=1))}})
            if recent and (not eligible or recent["trial_ends_at"] > iso(utcnow() + timedelta(minutes=10))):
                sub_id, trial_end = recent["rzp_id"], recent.get("trial_ends_at")
            else:
                p = PLANS[body.plan]
                payload = {"plan_id": pid, "total_count": p["total_count"], "quantity": 1, "customer_notify": 1,
                           "notes": {"app_user_id": user.id, "plan": body.plan, "intro_trial": "yes" if eligible else "no"}}
                trial_end = None
                if eligible:  # first charge happens when the trial ends; checkout only authorises the mandate
                    end = utcnow() + trial_length(mode())
                    payload["start_at"] = int(end.timestamp())
                    trial_end = iso(end)
                e = await rzp("POST", "/subscriptions", payload)
                sub_id = e["id"]
                await db.subscriptions.insert_one({
                    "rzp_id": sub_id, "user_id": user.id, "email": user.email, "plan": body.plan, "plan_id": pid,
                    "amount": p["amount"], "mode": mode(), "status": e["status"], "created_at": iso(utcnow()),
                    "trial": eligible, "trial_ends_at": trial_end, "charge_at": ts(e.get("charge_at")) or trial_end,
                    "synced_at": iso(utcnow()), "history": [{"status": e["status"], "at": iso(utcnow())}]})
        except RazorpayError as e:
            log.warning("Subscription create failed: %s", e)
            raise HTTPException(503, "We couldn't start checkout. Please try again in a moment.")
        desc = f"7-day free trial, then {PLANS[body.plan]['billing'].lower()}" if trial_end else PLANS[body.plan]["billing"]
        return {"subscription_id": sub_id, "key_id": key_id(), "plan": body.plan, "trial_ends_at": trial_end,
                "first_charge_at": trial_end or iso(utcnow()),
                "name": user.name, "email": user.email, "description": desc, "mode": mode()}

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
            pay = await rzp("GET", f"/payments/{body.razorpay_payment_id}", m=local.get("mode"))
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
            e = await rzp("POST", f"/subscriptions/{local['rzp_id']}/cancel", {"cancel_at_cycle_end": at_end}, m=local.get("mode"))
            await db.subscriptions.update_one({"_id": local["_id"]}, {"$set": {"cancel_at_cycle_end": True,
                                                                                "cancel_requested_at": iso(utcnow())}})
            await sync_sub(local["rzp_id"], e)
        except RazorpayError as e:
            log.warning("Cancel failed: %s", e)
            raise HTTPException(503, "We couldn't cancel right now. Please try again.")
        return await compute(user)

    # ---------------- Webhook ----------------
    @r.post("/razorpay/webhook")
    async def webhook(request: Request, x_razorpay_signature: str = Header(""), x_razorpay_event_id: str = Header("")):
        await refresh_settings()
        raw = await request.body()
        hook_mode = next((m for m, sec in webhook_secrets()
                          if hmac.compare_digest(hmac.new(sec.encode(), raw, hashlib.sha256).hexdigest(), x_razorpay_signature)), None)
        if not hook_mode:
            raise HTTPException(400, "Invalid signature")
        try:
            event = json.loads(raw)
        except ValueError:
            raise HTTPException(400, "Invalid payload")
        event_id = x_razorpay_event_id or hashlib.sha256(raw).hexdigest()
        try:
            await db.webhook_events.insert_one({"event_id": event_id, "event": event.get("event"), "received_at": iso(utcnow()),
                                                "mode": hook_mode, "processed": False})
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
            ref_e = payload.get("refund", {}).get("entity", {})
            sub = None
            sub_id = sub_e.get("id")
            if not sub_id and pay_e.get("invoice_id"):
                # payment.* events carry no subscription: find it through the invoice so access stays in sync
                try:
                    sub_id = (await rzp("GET", f"/invoices/{pay_e['invoice_id']}", m=hook_mode)).get("subscription_id")
                except RazorpayError as e:
                    log.warning("Invoice lookup failed for %s: %s", pay_e.get("id"), e)
            if sub_id and await db.subscriptions.find_one({"rzp_id": sub_id}):
                # Always re-fetch: webhooks can arrive out of order, the API holds the current truth.
                sub = await sync_sub(sub_id)
            if sub and pay_e.get("id"):
                await record_payment(pay_e, sub, name)
            if name == "payment.failed" and pay_e.get("id"):
                await db.payment_failures.update_one({"payment_id": pay_e["id"]}, {"$set": {
                    "payment_id": pay_e["id"], "amount": pay_e.get("amount"), "error": pay_e.get("error_description"),
                    "invoice_id": pay_e.get("invoice_id"), "email": pay_e.get("email"), "at": iso(utcnow())}}, upsert=True)
            if ref_e.get("id"):
                await record_refund(ref_e, hook_mode)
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
        grants = len(await db.pro_grants.distinct("user_id", {"revoked_at": None, "ends_at": {"$gt": iso(now)}}))
        tiers = {}
        for d in await db.users.find({}, {"role": 1}).to_list(10000):
            t = (await compute(type("U", (), {"id": str(d["_id"]), "role": d.get("role", "user")})))["tier"]
            tiers[t] = tiers.get(t, 0) + 1
        pays = await db.payments.find({"status": {"$in": ["captured", "refunded", "partially_refunded"]},
                                       "mode": mode() if mode() != "unconfigured" else "test"}).to_list(10000)
        months = {}
        for p in pays:
            k = p["created_at"][:7]
            months[k] = months.get(k, 0) + p["amount"] - p.get("refunded_amount", 0)
        return {"mode": mode(), "checkout_available": checkout_block_reason() is None,
                "users": await db.users.count_documents({}),
                "pro_monthly": len({s["user_id"] for s in paying if s["plan"] == "monthly"}),
                "pro_annual": len({s["user_id"] for s in paying if s["plan"] == "annual"}),
                "complimentary": grants, "by_status": by_status,
                "revenue_total": sum(p["amount"] - p.get("refunded_amount", 0) for p in pays) / 100,
                "refunded_total": sum(p.get("refunded_amount", 0) for p in pays) / 100,
                "starter": tiers.get("starter", 0), "pro_total": tiers.get("pro", 0),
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
        target = await db.users.find_one({"_id": ObjectId(body.user_id)}, {"email": 1})
        await audit("grant_pro", admin, body.user_id, {"email": target["email"], "days": body.days, "reason": g["reason"], "ends_at": g["ends_at"]})
        return {"id": str(res.inserted_id), "ends_at": g["ends_at"]}

    @r.post("/admin/billing/revoke-grants/{user_id}")
    async def revoke(user_id: str, admin=Depends(admin_user)):
        if not ObjectId.is_valid(user_id) or not await db.users.find_one({"_id": ObjectId(user_id)}):
            raise HTTPException(404, "User not found")
        res = await db.pro_grants.update_many({"user_id": user_id, "revoked_at": None},
                                              {"$set": {"revoked_at": iso(utcnow()), "revoked_by": admin.email}})
        target = await db.users.find_one({"_id": ObjectId(user_id)}, {"email": 1})
        await audit("revoke_pro_grants", admin, user_id, {"email": target["email"], "revoked": res.modified_count})
        return {"revoked": res.modified_count}

    @r.get("/admin/billing/audit")
    async def audit_log(_=Depends(admin_user)):
        docs = await db.billing_audit.find({}).sort("at", -1).to_list(200)
        return [{k: v for k, v in d.items() if k != "_id"} for d in docs]

    class ConfigIn(BaseModel):
        key_id: str = Field("", max_length=64)
        key_secret: str = Field("", max_length=128)
        webhook_secret: str = Field("", max_length=128)

    def hint(kid: str) -> Optional[str]:
        return f"{kid[:9]}…{kid[-4:]}" if kid else None

    def config_out() -> dict:
        tk, ts_, tsrc = test_creds()
        lk, ls, _ = live_creds()
        secrets_ = dict(webhook_secrets())
        return {"mode": mode(), "checkout_available": checkout_block_reason() is None, "unavailable_reason": checkout_block_reason(),
                "test": {"key_id_hint": hint(tk), "has_secret": bool(ts_), "has_webhook_secret": "test" in secrets_, "source": tsrc,
                         "env_locked": tsrc == "environment", "last_check": _stored.get("last_check")},
                "live": {"key_id_hint": hint(lk), "has_secret": bool(ls), "has_webhook_secret": "live" in secrets_,
                         "plans_configured": bool(_env("RAZORPAY_PLAN_MONTHLY_ID") and _env("RAZORPAY_PLAN_ANNUAL_ID")),
                         "enabled": bool(_switch.get("live_enabled")), "enabled_by": _switch.get("updated_by"),
                         "enabled_at": _switch.get("updated_at"), "last_check": _switch.get("last_check")},
                "webhook_path": "/api/razorpay/webhook",
                "updated_at": _stored.get("updated_at"), "updated_by": _stored.get("updated_by")}

    @r.get("/admin/billing/config")
    async def get_config(_=Depends(admin_user)):
        await refresh_settings()
        return config_out()

    @r.post("/admin/billing/config")
    async def save_config(body: ConfigIn, admin=Depends(admin_user)):
        """Save Razorpay TEST keys. Live keys are refused here; they belong in the platform secret manager."""
        await refresh_settings()
        kid, sec, wh = body.key_id.strip(), body.key_secret.strip(), body.webhook_secret.strip()
        if kid.startswith("rzp_live_"):
            raise HTTPException(422, "Live keys can't be saved here. Add them in Emergent's Deployment → Secrets.")
        if kid and not kid.startswith("rzp_test_"):
            raise HTTPException(422, "That doesn't look like a Razorpay Test Key ID (it starts with rzp_test_).")
        if (kid or sec) and test_creds()[2] == "environment":
            raise HTTPException(409, "Test keys are already managed in Emergent's secure settings.")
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
        _plan_ids.clear()
        await refresh_settings()
        await audit("update_test_payment_settings", admin, None, {"key_id_hint": hint(new_kid),
                                                                  "keys_changed": bool(kid or sec), "webhook_changed": bool(wh)})
        return config_out()

    class CheckIn(BaseModel):
        mode: Literal["test", "live"] = "test"

    @r.post("/admin/billing/test-connection")
    async def test_connection(body: CheckIn, admin=Depends(admin_user)):
        """Confirms keys, plans (amount + interval) and webhook secret on the server. Never returns secrets."""
        await refresh_settings()
        m = body.mode
        kid, sec, _ = creds(m)
        checks = [{"name": "API keys saved", "ok": bool(kid and sec)}]
        if kid and sec:
            try:
                await rzp("GET", "/plans", params={"count": 1}, m=m)
                checks.append({"name": "Razorpay accepted the keys", "ok": True})
                for k in PLANS:
                    try:
                        _plan_ids.pop((m, k), None)
                        pid = await plan_id(k, m)
                        checks.append({"name": f"{PLANS[k]['name']} plan ({PLANS[k]['price_label']}/{PLANS[k]['per']})", "ok": True, "detail": pid})
                    except RazorpayError as e:
                        checks.append({"name": f"{PLANS[k]['name']} plan", "ok": False, "detail": str(e)[:120]})
            except RazorpayError as e:
                checks.append({"name": "Razorpay accepted the keys", "ok": False, "detail": str(e)[:120]})
        checks.append({"name": "Webhook secret saved", "ok": m in dict(webhook_secrets())})
        hooks = await db.webhook_events.count_documents({"mode": m, "processed": True})
        checks.append({"name": "Webhook events received", "ok": hooks > 0, "detail": f"{hooks} processed"})
        if m == "live":
            paid = await db.payments.count_documents({"mode": "test", "status": "captured", "source": "checkout"})
            checks.append({"name": "A verified test payment has passed", "ok": paid > 0, "detail": f"{paid} test payments"})
        result = {"mode": m, "ok": all(c["ok"] for c in checks), "checks": checks, "at": iso(utcnow()), "by": admin.email}
        await db.app_settings.update_one({"_id": "payments" if m == "live" else "razorpay_test"},
                                         {"$set": {"last_check": {"ok": result["ok"], "at": result["at"]}}}, upsert=True)
        await audit("payment_connection_test", admin, None, {"mode": m, "ok": result["ok"]})
        return result

    class LiveIn(BaseModel):
        enabled: bool
        confirm: str = ""

    @r.post("/admin/billing/live")
    async def set_live(body: LiveIn, admin=Depends(admin_user)):
        """Founder-only switch. Live checkout turns on only after live keys, live plans and a passed test flow."""
        if not await is_founder(admin):
            raise HTTPException(403, "Only the founder account can change live payments.")
        await refresh_settings()
        if body.enabled == bool(_switch.get("live_enabled")):
            return config_out()
        if body.enabled:
            if body.confirm != "ENABLE LIVE":
                raise HTTPException(422, "Type ENABLE LIVE to confirm.")
            result = await test_connection(CheckIn(mode="live"), admin)
            if not result["ok"]:
                failed = ", ".join(c["name"] for c in result["checks"] if not c["ok"])
                raise HTTPException(409, f"Live mode can't be switched on yet: {failed}.")
        await db.app_settings.update_one({"_id": "payments"}, {"$set": {"live_enabled": body.enabled, "updated_by": admin.email,
                                                                         "updated_at": iso(utcnow())}}, upsert=True)
        _plan_ids.clear()
        await refresh_settings()
        await audit("live_mode_on" if body.enabled else "live_mode_off", admin, None, {})
        return config_out()

    class QaTrialIn(BaseModel):
        minutes: Optional[int] = Field(default=None, ge=QA_TRIAL_MIN_MINUTES, le=INTRO_TRIAL_HOURS * 60)

    @r.get("/admin/billing/qa-trial")
    async def get_qa_trial(_=Depends(admin_user)):
        await refresh_settings()
        return {"minutes": _switch.get("qa_trial_minutes"), "mode": mode(), "production_hours": INTRO_TRIAL_HOURS}

    @r.post("/admin/billing/qa-trial")
    async def set_qa_trial(body: QaTrialIn, admin=Depends(admin_user)):
        """Test Mode QA only: shorten the intro trial so expiry and the first recurring charge can be tested.
        Live checkout ignores this and always uses exactly 7 days."""
        await refresh_settings()
        if mode() == "live":
            raise HTTPException(409, "Live payments are on. The trial is always exactly 7 days in Live mode.")
        await db.app_settings.update_one({"_id": "payments"}, {"$set": {"qa_trial_minutes": body.minutes}}, upsert=True)
        await refresh_settings()
        await audit("qa_trial_length", admin, None, {"minutes": body.minutes})
        return {"minutes": body.minutes, "mode": mode(), "production_hours": INTRO_TRIAL_HOURS}

    @r.get("/admin/billing/payments")
    async def payments(_=Depends(admin_user)):
        emails = {str(u["_id"]): u["email"] for u in await db.users.find({}, {"email": 1}).to_list(10000)}
        pays = await db.payments.find({}).sort("created_at", -1).to_list(500)
        subs = await db.subscriptions.find({"status": {"$ne": "created"}}).sort("created_at", -1).to_list(500)
        refunds = await db.refunds.find({}).sort("created_at", -1).to_list(200)
        fails = await db.payment_failures.find({}).sort("at", -1).to_list(100)
        return {"payments": [{"id": p["payment_id"], "email": emails.get(p["user_id"]), "subscription_id": p["rzp_sub_id"],
                              "plan": p["plan"], "amount": p["amount"], "refunded_amount": p.get("refunded_amount", 0),
                              "status": p["status"], "method": p.get("method"), "mode": p.get("mode"),
                              "created_at": p["created_at"], "error": p.get("error")} for p in pays],
                "subscriptions": [{"id": x["rzp_id"], "email": emails.get(x["user_id"]), "plan": x["plan"], "status": x["status"],
                                   "mode": x.get("mode"), "current_end": x.get("current_end"), "paid_count": x.get("paid_count", 0),
                                   "created_at": x["created_at"]} for x in subs],
                "refunds": [{k: v for k, v in x.items() if k != "_id"} for x in refunds],
                "unmatched_failures": [{k: v for k, v in x.items() if k not in ("_id", "email")} for x in fails]}

    async def send_trial_reminders() -> int:
        """Email each member once when <=24h of their introductory trial remain: plan, price and first charge date."""
        base = os.environ.get("PUBLIC_APP_URL", "").rstrip("/")
        t = utcnow()
        query = {"status": "authenticated", "trial_ends_at": {"$gt": iso(t), "$lte": iso(t + timedelta(hours=24))},
                 "ending_email_sent_at": None, "cancel_at_cycle_end": {"$ne": True}}
        sent, failed = 0, []
        while True:
            s = await db.subscriptions.find_one_and_update({**query, "_id": {"$nin": failed}}, {"$set": {"ending_email_sent_at": iso(t)}})
            if not s:
                return sent
            u = await db.users.find_one({"_id": ObjectId(s["user_id"])}, {"name": 1, "email": 1, "closed_at": 1}) or {}
            p = PLANS[s["plan"]]
            first = datetime.fromisoformat(s.get("charge_at") or s["trial_ends_at"])
            hours = (datetime.fromisoformat(s["trial_ends_at"]) - datetime.fromisoformat(s["created_at"])).total_seconds() / 3600
            label = "7-day free trial" if hours > 160 else f"{round(hours * 60)}-minute test trial"
            subj, html = emails.tpl_intro_trial_ending(u.get("name") or "", p["name"], p["price_label"], p["per"], first, f"{base}/membership", label)
            if u.get("email") and not u.get("closed_at") and await emails.send_email(to=u["email"], subject=subj, html=html):
                sent += 1
                log.info("Intro-trial reminder sent for %s", s["rzp_id"])
            else:  # release the claim; retried on the next run
                await db.subscriptions.update_one({"_id": s["_id"]}, {"$set": {"ending_email_sent_at": None}})
                failed.append(s["_id"])

    async def reminder_loop():
        while True:
            try:
                await send_trial_reminders()
            except Exception as e:
                log.warning("Intro-trial reminders failed: %s", e)
            await asyncio.sleep(300)

    async def startup():
        await refresh_settings()
        asyncio.create_task(reminder_loop())
        await db.refunds.create_index("refund_id", unique=True)
        await db.subscriptions.create_index("rzp_id", unique=True)
        await db.subscriptions.create_index([("user_id", 1), ("created_at", -1)])
        await db.webhook_events.create_index("event_id", unique=True)
        await db.payments.create_index("payment_id", unique=True)
        await db.pro_grants.create_index([("user_id", 1), ("ends_at", -1)])
        await db.intro_trials.create_index("user_id", unique=True)
        await db.intro_trials.create_index("email", unique=True)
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

    return r, pro_user, is_pro, startup, is_founder, audit
