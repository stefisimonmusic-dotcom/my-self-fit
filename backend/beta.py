"""Private beta: while invite-only is on, only emails approved by an admin can create an account.
Beta access is separate from paid subscriptions; an invite can optionally include complimentary Pro."""
from datetime import datetime, timedelta, timezone


from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field
from pymongo.errors import DuplicateKeyError


def iso(dt: datetime) -> str:
    return dt.isoformat()


def build_router(db, admin_user):
    r = APIRouter(prefix="/api")

    async def invite_only() -> bool:
        doc = await db.app_settings.find_one({"_id": "beta"})
        return True if doc is None else bool(doc.get("invite_only", True))

    async def audit(action: str, admin, details: dict):
        await db.billing_audit.insert_one({"action": action, "admin_id": admin.id, "admin_email": admin.email,
                                           "target_user_id": None, "details": details, "at": iso(datetime.now(timezone.utc))})

    async def check_signup(email: str):
        """Called by /auth/register before creating the account."""
        if not await invite_only():
            return None
        inv = await db.beta_invites.find_one({"email": email, "revoked_at": None})
        if not inv:
            raise HTTPException(403, "Project SELF is in private beta. Sign-up is by invitation only — ask the SELF team to approve your email.")
        return inv

    async def on_registered(email: str, user_id: str):
        inv = await db.beta_invites.find_one({"email": email, "revoked_at": None})
        if not inv:
            return
        now = datetime.now(timezone.utc)
        await db.beta_invites.update_one({"_id": inv["_id"]}, {"$set": {"used_at": iso(now), "user_id": user_id}})
        if inv.get("grant_days"):
            await db.pro_grants.insert_one({"user_id": user_id, "starts_at": iso(now), "ends_at": iso(now + timedelta(days=inv["grant_days"])),
                                            "reason": "Private beta invite", "granted_by": inv["approved_by"],
                                            "granted_by_email": inv["approved_by_email"], "created_at": iso(now), "revoked_at": None})

    @r.get("/beta/status")
    async def status():
        return {"invite_only": await invite_only()}

    @r.get("/admin/beta")
    async def overview(_=Depends(admin_user)):
        docs = await db.beta_invites.find({}).sort("approved_at", -1).to_list(1000)
        return {"invite_only": await invite_only(),
                "invites": [{k: v for k, v in d.items() if k != "_id"} for d in docs]}

    class SettingsIn(BaseModel):
        invite_only: bool

    @r.post("/admin/beta/settings")
    async def settings(body: SettingsIn, admin=Depends(admin_user)):
        await db.app_settings.update_one({"_id": "beta"}, {"$set": {"invite_only": body.invite_only, "updated_by": admin.email,
                                                                     "updated_at": iso(datetime.now(timezone.utc))}}, upsert=True)
        await audit("beta_invite_only_on" if body.invite_only else "beta_invite_only_off", admin, {})
        return {"invite_only": body.invite_only}

    class InviteIn(BaseModel):
        email: EmailStr
        grant_days: int = Field(0, ge=0, le=365)
        note: str = Field("", max_length=200)

    @r.post("/admin/beta/invites")
    async def invite(body: InviteIn, admin=Depends(admin_user)):
        email = str(body.email).lower().strip()
        doc = {"email": email, "grant_days": body.grant_days, "note": body.note.strip(), "approved_by": admin.id,
               "approved_by_email": admin.email, "approved_at": iso(datetime.now(timezone.utc)), "revoked_at": None,
               "used_at": None, "user_id": None, "account_exists": bool(await db.users.find_one({"email": email}))}
        try:
            await db.beta_invites.insert_one(dict(doc))
        except DuplicateKeyError:
            existing = await db.beta_invites.find_one({"email": email})
            if existing and existing.get("revoked_at") is None:
                raise HTTPException(409, "This email is already approved.")
            await db.beta_invites.update_one({"email": email}, {"$set": doc})
        await audit("beta_approve", admin, {"email": email, "grant_days": body.grant_days, "note": doc["note"]})
        return {k: v for k, v in doc.items()}

    @r.post("/admin/beta/invites/{email}/revoke")
    async def revoke(email: str, admin=Depends(admin_user)):
        email = email.lower().strip()
        res = await db.beta_invites.update_one({"email": email, "revoked_at": None},
                                               {"$set": {"revoked_at": iso(datetime.now(timezone.utc)), "revoked_by": admin.email}})
        if not res.modified_count:
            raise HTTPException(404, "No active approval for this email")
        await audit("beta_revoke", admin, {"email": email})
        return {"revoked": True}

    async def startup():
        await db.beta_invites.create_index("email", unique=True)

    return r, check_signup, on_registered, startup



