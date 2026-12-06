"""Free 7-day trial: public application -> admin approval (place-limited) -> invite email -> verified sign-in ->
activation. The trial is a 168-hour Pro grant in the shared entitlement system, so it expires automatically."""
import asyncio
import hashlib
import logging
import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field
from pymongo.errors import DuplicateKeyError

from billing import PRO_STATUSES

TRIAL_HOURS = 168
REMINDER_HOURS = 24
log = logging.getLogger("trial")


def now() -> datetime:
    return datetime.now(timezone.utc)


def iso(dt: datetime) -> str:
    return dt.isoformat()


def thash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def build_router(db, current_user, admin_user, audit, send_email, tpl_invite, tpl_ending):
    r = APIRouter(prefix="/api")

    def state(a: dict) -> str:
        if a["status"] != "approved":
            return a["status"]  # pending / rejected / revoked
        if not a.get("activated_at"):
            return "invited"
        return "active" if a["ends_at"] > iso(now()) else "expired"

    def out(a: dict) -> dict:
        st = state(a)
        rem = (datetime.fromisoformat(a["ends_at"]) - now()).total_seconds() / 3600 if st == "active" else 0
        return {"id": str(a["_id"]), "name": a["name"], "email": a["email"], "state": st, "applied_at": a["applied_at"],
                "approved_at": a.get("approved_at"), "invite_sent_at": a.get("invite_sent_at"), "invites_sent": a.get("invites_sent", 0),
                "activated_at": a.get("activated_at"), "ends_at": a.get("ends_at"), "remaining_hours": round(max(rem, 0), 1),
                "decided_by": a.get("decided_by"), "ending_email_sent_at": a.get("ending_email_sent_at"),
                "ending_email_skipped": a.get("ending_email_skipped")}

    async def places() -> dict:
        s = await db.app_settings.find_one({"_id": "trial"}) or {}
        used = await db.trial_applications.count_documents({"status": "approved"})
        return {"max_places": s.get("max_places"), "used": used}

    def app_url(request: Request) -> str:
        return (os.environ.get("PUBLIC_APP_URL") or request.headers.get("origin") or str(request.base_url)).rstrip("/")

    async def send_invite(a: dict, request: Request, admin):
        token = secrets.token_urlsafe(32)
        link = f"{app_url(request)}/trial/activate?token={token}"
        subj, html = tpl_invite(a["name"], link)
        if not await send_email(to=a["email"], subject=subj, html=html):
            raise HTTPException(502, "The invitation email couldn't be sent. Please try again.")
        await db.trial_applications.update_one({"_id": a["_id"]}, {"$set": {"token_hash": thash(token), "invite_sent_at": iso(now())},
                                                                    "$inc": {"invites_sent": 1}})
        await audit("trial_invite_sent", admin, None, {"email": a["email"]})

    async def get_app(aid: str) -> dict:
        a = await db.trial_applications.find_one({"_id": ObjectId(aid)}) if ObjectId.is_valid(aid) else None
        if not a:
            raise HTTPException(404, "Application not found")
        return a

    # ---------------- Public ----------------
    class ApplyIn(BaseModel):
        name: str = Field(min_length=1, max_length=80)
        email: EmailStr

    @r.post("/trial/apply")
    async def apply(body: ApplyIn):
        email = str(body.email).lower().strip()
        try:
            await db.trial_applications.insert_one({"name": body.name.strip(), "email": email, "status": "pending",
                                                    "applied_at": iso(now())})
        except DuplicateKeyError:
            pass  # one application per email, ever; same reply so nobody learns who applied
        return {"message": "Thanks! Your application is in. If you're approved, we'll email you an invitation."}

    @r.get("/trial/invite/{token}")
    async def invite(token: str):
        a = await db.trial_applications.find_one({"token_hash": thash(token)})
        if not a or a["status"] != "approved":
            raise HTTPException(404, "This invitation isn't valid. It may have been revoked or replaced by a newer email.")
        return {"name": a["name"], "email": a["email"], "state": state(a),
                "account_exists": bool(await db.users.find_one({"email": a["email"]}, {"_id": 1}))}

    class ActivateIn(BaseModel):
        token: str = Field(min_length=10, max_length=100)

    @r.post("/trial/activate")
    async def activate(body: ActivateIn, user=Depends(current_user)):
        a = await db.trial_applications.find_one({"token_hash": thash(body.token)})
        if not a or a["status"] != "approved":
            raise HTTPException(404, "This invitation isn't valid.")
        if a["email"] != user.email:
            raise HTTPException(403, f"This invitation is for {a['email']}. Sign in with that email.")
        if not user.verified:
            raise HTTPException(403, "Please verify your email first.")
        if a.get("activated_at"):
            raise HTTPException(409, "This trial has already been used.")
        start, end = now(), now() + timedelta(hours=TRIAL_HOURS)
        g = await db.pro_grants.insert_one({"user_id": user.id, "starts_at": iso(start), "ends_at": iso(end), "reason": "7-day free trial",
                                            "granted_by": a.get("decided_by_id", "system"), "granted_by_email": a.get("decided_by", "system"),
                                            "created_at": iso(start), "revoked_at": None, "trial_application_id": str(a["_id"])})
        await db.trial_applications.update_one({"_id": a["_id"]}, {"$set": {"activated_at": iso(start), "ends_at": iso(end), "user_id": user.id,
                                                                            "grant_id": str(g.inserted_id)}})
        return {"ends_at": iso(end)}

    # ---------------- Admin ----------------
    @r.get("/admin/trials")
    async def list_trials(_=Depends(admin_user)):
        docs = await db.trial_applications.find({}).sort("applied_at", -1).to_list(2000)
        items = [out(a) for a in docs]
        counts = {}
        for i in items:
            counts[i["state"]] = counts.get(i["state"], 0) + 1
        return {**await places(), "counts": counts, "applications": items}

    class PlacesIn(BaseModel):
        max_places: Optional[int] = Field(None, ge=0, le=100000)

    @r.post("/admin/trials/settings")
    async def set_places(body: PlacesIn, admin=Depends(admin_user)):
        await db.app_settings.update_one({"_id": "trial"}, {"$set": {"max_places": body.max_places}}, upsert=True)
        await audit("trial_places_set", admin, None, {"max_places": body.max_places})
        return await places()

    @r.post("/admin/trials/{aid}/approve")
    async def approve(aid: str, request: Request, admin=Depends(admin_user)):
        a = await get_app(aid)
        if a["status"] not in ("pending", "rejected"):
            raise HTTPException(409, "Only pending or rejected applications can be approved.")
        p = await places()
        if p["max_places"] is not None and p["used"] >= p["max_places"]:
            raise HTTPException(409, f"All {p['max_places']} trial places are taken. Raise the limit to approve more.")
        await db.trial_applications.update_one({"_id": a["_id"]}, {"$set": {"status": "approved", "approved_at": iso(now()),
                                                                            "decided_by": admin.email, "decided_by_id": admin.id}})
        try:
            await send_invite({**a, "status": "approved"}, request, admin)
        except HTTPException:
            await db.trial_applications.update_one({"_id": a["_id"]}, {"$set": {"status": a["status"]}})  # keep the place free
            raise
        await audit("trial_approved", admin, None, {"email": a["email"]})
        return out(await get_app(aid))

    @r.post("/admin/trials/{aid}/reject")
    async def reject(aid: str, admin=Depends(admin_user)):
        a = await get_app(aid)
        if a["status"] != "pending":
            raise HTTPException(409, "Only pending applications can be rejected.")
        await db.trial_applications.update_one({"_id": a["_id"]}, {"$set": {"status": "rejected", "decided_by": admin.email}})
        await audit("trial_rejected", admin, None, {"email": a["email"]})
        return out(await get_app(aid))

    @r.post("/admin/trials/{aid}/resend")
    async def resend(aid: str, request: Request, admin=Depends(admin_user)):
        a = await get_app(aid)
        if a["status"] != "approved" or a.get("activated_at"):
            raise HTTPException(409, "Invitations can only be resent to approved, not-yet-activated applicants.")
        await send_invite(a, request, admin)
        return out(await get_app(aid))

    @r.post("/admin/trials/{aid}/revoke")
    async def revoke(aid: str, admin=Depends(admin_user)):
        a = await get_app(aid)
        if a["status"] != "approved":
            raise HTTPException(409, "Only approved trials can be revoked.")
        await db.trial_applications.update_one({"_id": a["_id"]}, {"$set": {"status": "revoked", "revoked_at": iso(now()), "decided_by": admin.email},
                                                                    "$unset": {"token_hash": ""}})
        if a.get("grant_id"):
            await db.pro_grants.update_one({"_id": ObjectId(a["grant_id"])}, {"$set": {"revoked_at": iso(now()), "revoked_by": admin.email}})
        await audit("trial_revoked", admin, a.get("user_id"), {"email": a["email"]})
        return out(await get_app(aid))

    class ExtendIn(BaseModel):
        hours: int = Field(ge=1, le=24 * 90)

    @r.post("/admin/trials/{aid}/extend")
    async def extend(aid: str, body: ExtendIn, admin=Depends(admin_user)):
        a = await get_app(aid)
        if a["status"] != "approved" or not a.get("activated_at"):
            raise HTTPException(409, "Only activated trials can be extended.")
        base = max(datetime.fromisoformat(a["ends_at"]), now())
        end = iso(base + timedelta(hours=body.hours))
        # New end date -> a fresh "ending soon" email 24h before it
        await db.trial_applications.update_one({"_id": a["_id"]}, {"$set": {"ends_at": end, "ending_email_sent_at": None},
                                                                  "$unset": {"ending_email_skipped": ""}})
        await db.pro_grants.update_one({"_id": ObjectId(a["grant_id"])}, {"$set": {"ends_at": end}})
        await audit("trial_extended", admin, a.get("user_id"), {"email": a["email"], "hours": body.hours, "ends_at": end})
        return out(await get_app(aid))

    async def is_approved(email: str) -> bool:
        return bool(await db.trial_applications.find_one({"email": email, "status": "approved"}))

    async def send_ending_reminders() -> int:
        """Email each active trial member once, ~24h before their trial ends, with a link to choose a plan."""
        base = os.environ.get("PUBLIC_APP_URL", "").rstrip("/")
        if not base:
            log.warning("PUBLIC_APP_URL not set; trial-ending emails skipped")
            return 0
        t = now()
        query = {"status": "approved", "activated_at": {"$ne": None}, "ending_email_sent_at": None,
                 "ends_at": {"$gt": iso(t), "$lte": iso(t + timedelta(hours=REMINDER_HOURS))}}
        sent = 0
        while True:
            # Claim atomically so a reminder can never go out twice
            a = await db.trial_applications.find_one_and_update(query, {"$set": {"ending_email_sent_at": iso(t)}})
            if not a:
                return sent
            if await db.subscriptions.find_one({"user_id": a.get("user_id"), "status": {"$in": list(PRO_STATUSES)}}):
                await db.trial_applications.update_one({"_id": a["_id"]}, {"$set": {"ending_email_skipped": "already subscribed"}})
                continue
            subj, html = tpl_ending(a["name"], f"{base}/membership", datetime.fromisoformat(a["ends_at"]))
            if await send_email(to=a["email"], subject=subj, html=html):
                sent += 1
                log.info("Trial-ending email sent to application %s", a["_id"])
            else:  # release the claim; retried on the next run
                await db.trial_applications.update_one({"_id": a["_id"]}, {"$set": {"ending_email_sent_at": None}})
                query["_id"] = {"$nin": [*query.get("_id", {}).get("$nin", []), a["_id"]]}

    async def reminder_loop():
        while True:
            try:
                await send_ending_reminders()
            except Exception as e:
                log.warning("Trial-ending reminders failed: %s", e)
            await asyncio.sleep(900)

    async def startup():
        await db.trial_applications.create_index("email", unique=True)
        await db.trial_applications.create_index("token_hash", sparse=True)
        asyncio.create_task(reminder_loop())

    return r, is_approved, startup
