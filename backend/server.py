from fastapi import FastAPI, APIRouter, HTTPException, Depends
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
import asyncio
import hashlib
import hmac
import re
import secrets
from pathlib import Path
from pydantic import BaseModel, Field, EmailStr, BeforeValidator, ConfigDict
from typing import List, Optional, Annotated, Any
from datetime import datetime, timezone, timedelta
from bson import ObjectId
from pymongo.errors import DuplicateKeyError
import bcrypt
import jwt

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

from content import EXERCISES, EX_BY_ID, LESSONS, LESSON_BY_ID  # noqa: E402
from planner import generate_plan  # noqa: E402
import emails  # noqa: E402
import nutrition  # noqa: E402
import supa  # noqa: E402
import billing  # noqa: E402
import beta  # noqa: E402
import trial  # noqa: E402
from fastapi import File, Form, UploadFile  # noqa: E402
import uuid  # noqa: E402

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]
JWT_SECRET = os.environ['JWT_SECRET']
JWT_DAYS = 30
MAX_CODE_ATTEMPTS = 5

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

app = FastAPI()


@app.get("/health", include_in_schema=False)
@app.head("/health", include_in_schema=False)
async def health():
    return {"status": "ok"}

api = APIRouter(prefix="/api")
bearer = HTTPBearer(auto_error=False)


# ---------------- Mongo base model ----------------
PyObjectId = Annotated[str, BeforeValidator(lambda v: str(v) if isinstance(v, ObjectId) else v)]


class BaseDocument(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="ignore")
    id: Optional[PyObjectId] = Field(default=None, alias="_id")

    @classmethod
    def from_mongo(cls, doc: dict):
        return cls.model_validate(doc) if doc else None

    def to_mongo(self) -> dict:
        d = self.model_dump(by_alias=True, exclude_none=False)
        if d.get("_id") is None:
            d.pop("_id", None)
        return d

    def public(self) -> dict:
        return self.model_dump(by_alias=False)


def now():
    return datetime.now(timezone.utc)


def iso(dt: datetime) -> str:
    return dt.isoformat()


class Preferences(BaseModel):
    workout_reminders: bool = True
    weekly_review_email: bool = True
    reminder_time: str = "08:00"


class User(BaseDocument):
    email: str
    name: str
    password_hash: str = ""
    role: str = "user"
    verified: bool = False
    onboarded: bool = False
    journey_seen: bool = False
    assessment: Optional[dict] = None
    preferences: Preferences = Field(default_factory=Preferences)
    lessons_completed: List[str] = Field(default_factory=list)
    created_at: str = Field(default_factory=lambda: iso(now()))

    def safe(self) -> dict:
        d = self.public()
        d.pop("password_hash", None)
        return d


class Plan(BaseDocument):
    user_id: str
    name: str
    days_per_week: int
    goal: str
    experience: str
    environment: str
    safety_flag: bool = False
    why: str
    days: List[dict]
    tier: str = "pro"
    active: bool = True
    created_at: str = Field(default_factory=lambda: iso(now()))


class Workout(BaseDocument):
    user_id: str
    plan_day_index: Optional[int] = None
    title: str
    duration_sec: int = 0
    exercises: List[dict] = Field(default_factory=list)
    notes: str = ""
    total_sets: int = 0
    total_reps: int = 0
    volume: float = 0
    avg_rpe: Optional[float] = None
    completed_at: str = Field(default_factory=lambda: iso(now()))


class Review(BaseDocument):
    user_id: str
    week_start: str
    energy: int
    sleep: int
    stress: int
    confidence: int
    wins: str = ""
    challenges: str = ""
    next_focus: str = ""
    sessions_done: int = 0
    sessions_planned: int = 0
    insight: str = ""
    created_at: str = Field(default_factory=lambda: iso(now()))


class Feedback(BaseDocument):
    user_id: str
    user_email: str
    rating: int
    category: str
    message: str
    created_at: str = Field(default_factory=lambda: iso(now()))


# ---------------- Auth helpers ----------------
def hash_pw(p: str) -> str:
    return bcrypt.hashpw(p.encode(), bcrypt.gensalt(rounds=12)).decode()


def check_pw(p: str, h: str) -> bool:
    try:
        return bcrypt.checkpw(p.encode(), h.encode())
    except (ValueError, UnicodeError):
        return False


DUMMY_HASH = hash_pw(secrets.token_hex(8))


def make_token(user_id: str) -> str:
    return jwt.encode({"sub": user_id, "exp": now() + timedelta(days=JWT_DAYS), "type": "access"}, JWT_SECRET, algorithm="HS256")


def code_hash(c: str) -> str:
    return hashlib.sha256(c.encode()).hexdigest()


def new_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


async def current_user(cred: Optional[HTTPAuthorizationCredentials] = Depends(bearer)) -> User:
    if not cred:
        raise HTTPException(401, "Not authenticated")
    try:
        payload = jwt.decode(cred.credentials, JWT_SECRET, algorithms=["HS256"])
        uid = ObjectId(payload["sub"])
    except Exception:
        raise HTTPException(401, "Invalid or expired token")
    doc = await db.users.find_one({"_id": uid})
    if not doc or doc.get("closed_at"):
        raise HTTPException(401, "User not found")
    return User.from_mongo(doc)


async def admin_user(user: User = Depends(current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(403, "Admin access required")
    return user


def fire(coro):
    asyncio.create_task(coro)


billing_router, pro_user, is_pro, billing_startup, is_founder, billing_audit = billing.build_router(db, current_user, admin_user)
beta_router, beta_check_signup, beta_on_registered, beta_startup = beta.build_router(db, admin_user)
trial_router, trial_is_approved, trial_startup = trial.build_router(db, current_user, admin_user, billing_audit,
                                                                   emails.send_email, emails.tpl_trial_invite, emails.tpl_trial_ending)


def starter_assessment(a: dict) -> dict:
    """SELF Starter gets a basic 3-day general plan that still respects equipment and safety answers."""
    return {**a, "days_per_week": 3, "goal": "general", "session_minutes": min(int(a.get("session_minutes", 45)), 45)}


def plan_for(a: dict, pro: bool) -> dict:
    data = generate_plan(a if pro else starter_assessment(a))
    if not pro:
        data["name"] = "SELF Starter 3-Day Plan"
        data["why"] = "A simple full-body plan to build the habit. Upgrade to SELF Pro for a plan personalised to your goal, schedule and equipment."
    return {**data, "tier": "pro" if pro else "starter"}


async def send_verification(user_doc: dict):
    code = new_code()
    await db.users.update_one({"_id": user_doc["_id"]}, {"$set": {
        "verify_hash": code_hash(code), "verify_expires": iso(now() + timedelta(hours=24)), "verify_attempts": 0}})
    subj, html = emails.tpl_verify(user_doc["name"], code)
    fire(emails.send_email(to=user_doc["email"], subject=subj, html=html))


# ---------------- Auth routes ----------------
class LoginIn(BaseModel):
    email: EmailStr
    password: str


class CodeIn(BaseModel):
    code: str


class ForgotIn(BaseModel):
    email: EmailStr


class ResetIn(BaseModel):
    email: EmailStr
    code: str
    password: str = Field(min_length=8, max_length=72)


async def link_supabase(doc: dict, password: str) -> Optional[str]:
    """Create (or find) the user's Supabase Auth account and store its id on the Mongo user."""
    sid = await supa.create_user(doc["email"], password, doc.get("name", ""), str(doc["_id"]))
    if sid:
        await db.users.update_one({"_id": doc["_id"]}, {"$set": {"supabase_user_id": sid}})
    return sid


async def verify_login(doc: dict, password: str) -> bool:
    """Supabase Auth verifies passwords. Existing users are moved over on their first successful
    login (their current password keeps working). The bcrypt copy is kept as a backup and is
    used only if Supabase is unreachable or still needs the password re-synced."""
    legacy_ok = lambda: check_pw(password, doc.get("password_hash", ""))  # noqa: E731
    if not supa.enabled():
        return legacy_ok()
    try:
        sid = doc.get("supabase_user_id")
        if sid:
            if await supa.sign_in(doc["email"], password):
                return True
            if legacy_ok():  # Supabase copy out of date (e.g. reset while it was down): re-sync it
                await supa.set_password(sid, password)
                return True
            return False
        if not legacy_ok():
            return False
        await link_supabase(doc, password)
        return True
    except supa.Unavailable:
        logger.warning("Supabase Auth unreachable; using backup password check")
        return legacy_ok()


async def sync_supabase_password(doc: dict, password: str):
    if not supa.enabled():
        return
    try:
        if doc.get("supabase_user_id"):
            await supa.set_password(doc["supabase_user_id"], password)
        else:
            await link_supabase(doc, password)
    except supa.Unavailable:
        logger.warning("Supabase Auth unreachable; password will re-sync on next login")


@api.post("/auth/register")
async def register():
    # New members sign up with an email code (/auth/email/start); password sign-up is closed.
    raise HTTPException(410, "Sign-up now uses a one-time email code. Tap Get started and enter your email.")


@api.post("/auth/login")
async def login(body: LoginIn):
    email = str(body.email).lower().strip()
    doc = await db.users.find_one({"email": email})
    if not doc:
        check_pw(body.password, DUMMY_HASH)  # equal timing for unknown emails
        raise HTTPException(401, "Incorrect email or password")
    if not await verify_login(doc, body.password):
        raise HTTPException(401, "Incorrect email or password")
    doc = await db.users.find_one({"_id": doc["_id"]})
    return {"token": make_token(str(doc["_id"])), "user": User.from_mongo(doc).safe()}


@api.get("/auth/me")
async def me(user: User = Depends(current_user)):
    return user.safe()


@api.post("/auth/verify-email")
async def verify_email(body: CodeIn, user: User = Depends(current_user)):
    doc = await db.users.find_one({"_id": ObjectId(user.id)})
    if doc.get("verified"):
        return {"verified": True}
    if doc.get("verify_attempts", 0) >= MAX_CODE_ATTEMPTS:
        raise HTTPException(429, "Too many attempts. Request a new code.")
    if not doc.get("verify_hash") or doc["verify_hash"] != code_hash(body.code.strip()) or doc.get("verify_expires", "") < iso(now()):
        await db.users.update_one({"_id": doc["_id"]}, {"$inc": {"verify_attempts": 1}})
        raise HTTPException(400, "Invalid or expired code")
    await db.users.update_one({"_id": doc["_id"]}, {"$set": {"verified": True}, "$unset": {"verify_hash": "", "verify_expires": ""}})
    subj, html = emails.tpl_welcome(doc["name"])
    fire(emails.send_email(to=doc["email"], subject=subj, html=html))
    return {"verified": True}


@api.post("/auth/resend-verification")
async def resend_verification(user: User = Depends(current_user)):
    doc = await db.users.find_one({"_id": ObjectId(user.id)})
    if doc.get("verified"):
        return {"message": "Already verified"}
    await send_verification(doc)
    return {"message": "Verification code sent"}


@api.post("/auth/forgot-password")
async def forgot_password(body: ForgotIn):
    doc = await db.users.find_one({"email": str(body.email).lower().strip()})
    if doc:
        code = new_code()
        await db.users.update_one({"_id": doc["_id"]}, {"$set": {
            "reset_hash": code_hash(code), "reset_expires": iso(now() + timedelta(minutes=30)), "reset_attempts": 0}})
        subj, html = emails.tpl_reset(doc["name"], code)
        fire(emails.send_email(to=doc["email"], subject=subj, html=html))
    return {"message": "If that email exists, a reset code was sent."}


@api.post("/auth/reset-password")
async def reset_password(body: ResetIn):
    doc = await db.users.find_one({"email": str(body.email).lower().strip()})
    if doc and doc.get("reset_attempts", 0) >= MAX_CODE_ATTEMPTS:
        raise HTTPException(429, "Too many attempts. Request a new code.")
    if not doc or doc.get("reset_hash") != code_hash(body.code.strip()) or doc.get("reset_expires", "") < iso(now()):
        if doc:
            await db.users.update_one({"_id": doc["_id"]}, {"$inc": {"reset_attempts": 1}})
        raise HTTPException(400, "Invalid or expired code")
    await db.users.update_one({"_id": doc["_id"]}, {"$set": {"password_hash": hash_pw(body.password)},
                                                   "$unset": {"reset_hash": "", "reset_expires": ""}})
    await sync_supabase_password(doc, body.password)
    return {"message": "Password updated. Please sign in."}


# ---------------- Email code sign-in (new members; existing members may still use their password) ----------------
OTP_MINUTES = 10
OTP_COOLDOWN_SEC = 30
OTP_MAX_PER_HOUR = 5


class EmailStartIn(BaseModel):
    email: EmailStr


class EmailVerifyIn(BaseModel):
    email: EmailStr
    code: str = Field(min_length=4, max_length=10)


@api.post("/auth/email/start")
async def email_start(body: EmailStartIn):
    email = str(body.email).lower().strip()
    if await retired_founder_email(email) or email.endswith("@" + RETIRED_DOMAIN):
        raise HTTPException(403, "This address is no longer used for Project SELF.")
    existing = await db.users.find_one({"email": email}, {"name": 1})
    if not existing and not await trial_is_approved(email):
        await beta_check_signup(email)  # private beta: only approved emails may create an account
    t = now()
    rec = await db.email_otps.find_one({"email": email}) or {}
    if rec.get("last_sent_at") and rec["last_sent_at"] > iso(t - timedelta(seconds=OTP_COOLDOWN_SEC)):
        wait = OTP_COOLDOWN_SEC - int((t - datetime.fromisoformat(rec["last_sent_at"])).total_seconds())
        raise HTTPException(429, f"Please wait {max(wait, 1)} seconds before asking for another code.")
    sends = [s for s in rec.get("sends", []) if s > iso(t - timedelta(hours=1))]
    if len(sends) >= OTP_MAX_PER_HOUR:
        raise HTTPException(429, "Too many codes requested. Please try again in an hour.")
    code = new_code()
    await db.email_otps.update_one({"email": email}, {"$set": {
        "code_hash": code_hash(code), "expires_at": iso(t + timedelta(minutes=OTP_MINUTES)), "attempts": 0,
        "last_sent_at": iso(t), "sends": sends + [iso(t)]}}, upsert=True)
    subj, html = emails.tpl_login_code((existing or {}).get("name") or "", code, OTP_MINUTES)
    if not await emails.send_email(to=email, subject=subj, html=html):
        await db.email_otps.update_one({"email": email}, {"$set": {"last_sent_at": None}})
        raise HTTPException(503, "We couldn't send the code right now. Check the email address and try again in a minute.")
    return {"sent": True, "expires_minutes": OTP_MINUTES, "resend_after_sec": OTP_COOLDOWN_SEC}


@api.post("/auth/email/verify")
async def email_verify(body: EmailVerifyIn):
    email = str(body.email).lower().strip()
    rec = await db.email_otps.find_one({"email": email})
    if not rec or not rec.get("code_hash"):
        raise HTTPException(400, "Request a new code to continue.")
    if rec.get("attempts", 0) >= MAX_CODE_ATTEMPTS:
        raise HTTPException(429, "Too many attempts. Request a new code.")
    if not hmac.compare_digest(rec["code_hash"], code_hash(body.code.strip())) or rec.get("expires_at", "") < iso(now()):
        await db.email_otps.update_one({"_id": rec["_id"]}, {"$inc": {"attempts": 1}})
        raise HTTPException(400, "That code is incorrect or has expired.")
    await db.email_otps.update_one({"_id": rec["_id"]}, {"$unset": {"code_hash": "", "expires_at": ""}, "$set": {"attempts": 0}})
    doc = await db.users.find_one({"email": email})
    is_new = doc is None
    if is_new:
        # New accounts are always normal members; admin rights are never granted through sign-up.
        user = User(email=email, name="", role="user", verified=True)
        try:
            res = await db.users.insert_one(user.to_mongo())
        except DuplicateKeyError:  # created by a parallel request: use that account
            res = None
        doc = await db.users.find_one({"_id": res.inserted_id} if res else {"email": email})
        await beta_on_registered(email, str(doc["_id"]))
        if supa.enabled():
            try:  # mirror the account in Supabase Auth (no password: sign-in is by email code)
                await link_supabase(doc, secrets.token_urlsafe(24))
            except supa.Unavailable:
                logger.warning("Supabase Auth unreachable; account will link on a later sign-in")
    elif not doc.get("verified"):
        await db.users.update_one({"_id": doc["_id"]}, {"$set": {"verified": True}, "$unset": {"verify_hash": "", "verify_expires": ""}})
    doc = await db.users.find_one({"_id": doc["_id"]})
    return {"token": make_token(str(doc["_id"])), "user": User.from_mongo(doc).safe(), "is_new": is_new}


# ---------------- Onboarding & plan ----------------
NUTRITION_GOAL = {"fat_loss": "fat_loss", "muscle": "muscle_gain", "strength": "strength", "general": "general",
                  "endurance": "performance", "athletic": "performance", "confidence": "general"}


class AssessmentIn(BaseModel):
    goal: str
    experience: str
    environment: str
    equipment: List[str] = []
    days_per_week: int = Field(ge=2, le=5)
    session_minutes: int
    limitations: List[str] = []
    readiness: dict = {}
    safety_acknowledged: bool = False
    # Beginner onboarding also collects what the nutrition engine needs (all optional for older clients).
    name: Optional[str] = Field(default=None, max_length=60)
    age: Optional[int] = Field(default=None, ge=13, le=100)
    sex: Optional[str] = None  # female / male / unsure
    height_cm: Optional[float] = Field(default=None, ge=90, le=250)
    weight_kg: Optional[float] = Field(default=None, ge=25, le=400)
    activity_level: Optional[str] = None
    diet_type: Optional[str] = None
    allergies: List[str] = []
    meals_per_day: Optional[int] = Field(default=None, ge=3, le=5)
    medical_conditions: List[str] = []
    pregnancy: str = "not_applicable"
    ed_concern: bool = False


class DraftIn(BaseModel):
    answers: dict
    step: int = Field(default=0, ge=0, le=50)


def verified_user(user: User = Depends(current_user)) -> User:
    if not user.verified:
        raise HTTPException(403, "Please verify your email first.")
    return user


@api.get("/onboarding/draft")
async def get_draft(user: User = Depends(verified_user)):
    """Saved answers so the assessment resumes where the member left off (pre-filled from existing profiles)."""
    doc = await db.users.find_one({"_id": ObjectId(user.id)}, {"assessment_draft": 1, "assessment": 1})
    if doc.get("assessment_draft"):
        return doc["assessment_draft"]
    a = dict(doc.get("assessment") or {})
    fp = await db.fitness_profiles.find_one({"user_id": user.id}) or {}
    np = await db.nutrition_profiles.find_one({"user_id": user.id}) or {}
    age = age_from_dob(fp["dob"]) if fp.get("dob") else fp.get("age")
    diet = next((d for d in np.get("diet_types", []) if d in ("vegetarian", "vegan", "eggetarian", "non_veg", "pescatarian", "jain")), None)
    pre = {**a, "name": user.name or None, "age": age, "sex": np.get("metabolic_setting") if np.get("metabolic_setting") in ("female", "male") else None,
           "height_cm": fp.get("height_cm"), "weight_kg": fp.get("weight_kg"), "activity_level": np.get("activity_level"),
           "diet_type": diet, "allergies": np.get("allergies", []), "meals_per_day": np.get("meals_per_day"),
           "medical_conditions": np.get("medical_conditions", []), "pregnancy": np.get("pregnancy", "not_applicable"),
           "ed_concern": np.get("ed_concern", False)}
    return {"answers": {k: v for k, v in pre.items() if v is not None and k != "safety_flag"}, "step": 0}


@api.put("/onboarding/draft")
async def put_draft(body: DraftIn, user: User = Depends(verified_user)):
    if len(str(body.answers)) > 8000:
        raise HTTPException(413, "Too much data")
    await db.users.update_one({"_id": ObjectId(user.id)}, {"$set": {"assessment_draft": {**body.model_dump(), "saved_at": iso(now())}}})
    return {"saved": True}


@api.post("/onboarding")
async def onboarding(body: AssessmentIn, user: User = Depends(verified_user)):
    """Saves the assessment and builds the personal plan. Available before membership so members can see their
    previews; using the plan (logging, tracking, full nutrition) still needs SELF Pro."""
    a = body.model_dump(include=set(AssessmentIn.model_fields) - {"name", "age", "sex", "height_cm", "weight_kg", "activity_level",
                                                                   "diet_type", "allergies", "meals_per_day", "medical_conditions",
                                                                   "pregnancy", "ed_concern"})
    a["safety_flag"] = any(bool(v) for v in body.readiness.values())
    if a["safety_flag"] and not body.safety_acknowledged:
        raise HTTPException(400, "Please acknowledge the safety notice to continue")
    plan_data = plan_for(a, True)
    await db.plans.update_many({"user_id": user.id, "active": True}, {"$set": {"active": False}})
    plan = Plan(user_id=user.id, **plan_data)
    res = await db.plans.insert_one(plan.to_mongo())
    user_set = {"onboarded": True, "assessment": a}
    if body.name and body.name.strip():
        user_set["name"] = body.name.strip()
    await db.users.update_one({"_id": ObjectId(user.id)}, {"$set": user_set, "$unset": {"assessment_draft": ""}})
    training = {"primary_goal": body.goal, "experience": body.experience, "environment": body.environment,
                "equipment": [] if body.environment == "gym" else body.equipment, "days_per_week": body.days_per_week,
                "session_minutes": body.session_minutes}
    if body.height_cm and body.weight_kg and body.age:
        body_set = {**training, "height_cm": body.height_cm, "weight_kg": body.weight_kg, "age": body.age, "dob": None,
                    "updated_at": iso(now())}
        if body.sex in ("female", "male"):
            body_set["gender"] = body.sex
        await db.fitness_profiles.update_one({"user_id": user.id}, {"$set": body_set,
                                                                    "$setOnInsert": {"illustration": "neutral", "height_unit": "cm", "weight_unit": "kg"}},
                                             upsert=True)
    else:  # older clients: keep the fitness profile's training answers in sync (only updates an existing profile)
        await db.fitness_profiles.update_one({"user_id": user.id}, {"$set": training})
    if body.activity_level in nutrition.ACTIVITY:
        diets = [body.diet_type] if body.diet_type else []
        await db.nutrition_profiles.update_one({"user_id": user.id}, {"$set": {
            "user_id": user.id, "metabolic_setting": body.sex if body.sex in ("female", "male") else "unsure",
            "activity_level": body.activity_level, "goal": NUTRITION_GOAL.get(body.goal, "general"),
            "diet_types": diets, "allergies": body.allergies, "meals_per_day": body.meals_per_day or 4,
            "medical_conditions": body.medical_conditions, "pregnancy": body.pregnancy, "ed_concern": body.ed_concern,
            "workout_frequency": body.days_per_week, "workout_minutes": body.session_minutes, "updated_at": iso(now())},
            "$setOnInsert": {"rate": "moderate"}}, upsert=True)
        await nutrition_preview(user, regenerate=True)
    saved = await db.plans.find_one({"_id": res.inserted_id})
    return Plan.from_mongo(saved).public()


@api.get("/onboarding/preview")
async def onboarding_preview(user: User = Depends(verified_user)):
    """Workout + nutrition snapshot built from the member's own saved answers (no generic placeholders)."""
    plan = await active_plan(user.id)
    if not plan:
        raise HTTPException(404, "Complete your assessment first")
    pro = await is_pro(user)
    days = [{"index": d["index"], "weekday_name": d["weekday_name"], "title": d["title"], "focus": d["focus"],
             "duration_min": d["duration_min"], "exercise_count": len(d["exercises"]),
             "exercises": [{k: e[k] for k in ("exercise_id", "name", "sets", "reps", "rest_sec")} for e in (d["exercises"] if pro else d["exercises"][:3])]}
            for d in plan["days"]]
    a = (await db.users.find_one({"_id": ObjectId(user.id)}, {"assessment": 1}) or {}).get("assessment") or {}
    return {"is_pro": pro, "workout": {"name": plan["name"], "why": plan["why"], "days_per_week": plan["days_per_week"],
                                       "goal": plan["goal"], "experience": plan["experience"], "environment": plan["environment"],
                                       "safety_flag": plan.get("safety_flag", False), "session_minutes": a.get("session_minutes"),
                                       "days": days},
            "nutrition": await nutrition_preview(user)}


@api.post("/onboarding/journey-seen")
async def journey_seen(user: User = Depends(verified_user)):
    await db.users.update_one({"_id": ObjectId(user.id)}, {"$set": {"journey_seen": True}})
    return {"ok": True}


def week_start(d: datetime) -> datetime:
    d = d.astimezone(timezone.utc)
    return (d - timedelta(days=d.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)


async def active_plan(user_id: str) -> Optional[dict]:
    doc = await db.plans.find_one({"user_id": user_id, "active": True}, sort=[("created_at", -1)])
    return Plan.from_mongo(doc).public() if doc else None


async def tier_plan(user: User) -> Optional[dict]:
    """Return the active plan for the user's membership. When membership changes, a matching plan is
    generated from their saved assessment; earlier plans and all workout history are kept."""
    plan = await active_plan(user.id)
    assessment = (await db.users.find_one({"_id": ObjectId(user.id)}, {"assessment": 1}) or {}).get("assessment")
    want = "pro" if await is_pro(user) else "starter"
    if plan and plan.get("tier", "pro") != want and assessment:
        await db.plans.update_many({"user_id": user.id, "active": True}, {"$set": {"active": False}})
        res = await db.plans.insert_one(Plan(user_id=user.id, **plan_for(assessment, want == "pro")).to_mongo())
        plan = Plan.from_mongo(await db.plans.find_one({"_id": res.inserted_id})).public()
    return plan


@api.get("/plan/current")
async def plan_current(user: User = Depends(pro_user)):
    plan = await tier_plan(user)
    if not plan:
        raise HTTPException(404, "No plan yet")
    ws = week_start(now())
    docs = await db.workouts.find({"user_id": user.id, "completed_at": {"$gte": iso(ws)}}).to_list(100)
    done = {d.get("plan_day_index") for d in docs if d.get("plan_day_index") is not None}
    for day in plan["days"]:
        day["completed_this_week"] = day["index"] in done
    plan["week_start"] = iso(ws)
    plan["today_weekday"] = now().weekday()
    plan["sessions_done"] = len(done)
    return plan


@api.get("/exercises")
async def list_exercises():
    return EXERCISES


@api.get("/exercises/{ex_id}")
async def get_exercise(ex_id: str):
    ex = EX_BY_ID.get(ex_id)
    if not ex:
        raise HTTPException(404, "Exercise not found")
    out = dict(ex)
    if ex.get("easier") and ex["easier"] in EX_BY_ID:
        out["easier_name"] = EX_BY_ID[ex["easier"]]["name"]
    return out


# ---------------- Workouts ----------------
class SetIn(BaseModel):
    reps: int = 0
    weight: float = 0
    rpe: Optional[float] = None
    completed: bool = False


class WorkoutExIn(BaseModel):
    exercise_id: str
    name: str
    sets: List[SetIn]


class WorkoutIn(BaseModel):
    plan_day_index: Optional[int] = None
    title: str
    duration_sec: int = 0
    exercises: List[WorkoutExIn]
    notes: str = ""


@api.post("/workouts")
async def log_workout(body: WorkoutIn, user: User = Depends(pro_user)):
    exs = [e.model_dump() for e in body.exercises]
    done_sets = [s for e in exs for s in e["sets"] if s["completed"]]
    if not done_sets:
        raise HTTPException(400, "Complete at least one set before finishing")
    rpes = [s["rpe"] for s in done_sets if s.get("rpe")]
    w = Workout(user_id=user.id, plan_day_index=body.plan_day_index, title=body.title,
                duration_sec=body.duration_sec, exercises=exs, notes=body.notes,
                total_sets=len(done_sets), total_reps=sum(s["reps"] for s in done_sets),
                volume=round(sum(s["reps"] * s["weight"] for s in done_sets), 1),
                avg_rpe=round(sum(rpes) / len(rpes), 1) if rpes else None)
    res = await db.workouts.insert_one(w.to_mongo())
    return Workout.from_mongo(await db.workouts.find_one({"_id": res.inserted_id})).public()


@api.get("/workouts")
async def list_workouts(user: User = Depends(pro_user)):
    docs = await db.workouts.find({"user_id": user.id}).sort("completed_at", -1).to_list(200)
    return [Workout.from_mongo(d).public() for d in docs]


@api.get("/workouts/{wid}")
async def get_workout(wid: str, user: User = Depends(pro_user)):
    try:
        doc = await db.workouts.find_one({"_id": ObjectId(wid), "user_id": user.id})
    except Exception:
        doc = None
    if not doc:
        raise HTTPException(404, "Workout not found")
    return Workout.from_mongo(doc).public()


@api.get("/progress")
async def progress(user: User = Depends(pro_user)):
    docs = await db.workouts.find({"user_id": user.id}).sort("completed_at", 1).to_list(1000)
    plan = await active_plan(user.id)
    planned = plan["days_per_week"] if plan else 3
    n = now()
    ws = week_start(n)
    weeks = []
    for i in range(7, -1, -1):
        start = ws - timedelta(weeks=i)
        end = start + timedelta(weeks=1)
        wk = [d for d in docs if iso(start) <= d["completed_at"] < iso(end)]
        weeks.append({"week_start": iso(start)[:10], "label": start.strftime("%d %b"), "workouts": len(wk),
                      "volume": round(sum(d.get("volume", 0) for d in wk), 1), "sets": sum(d.get("total_sets", 0) for d in wk)})
    # weekly streak: consecutive weeks (ending this or last week) with >= 1 workout
    streak = 0
    for wk in reversed(weeks):
        if wk["workouts"] > 0:
            streak += 1
        elif wk is weeks[-1]:
            continue
        else:
            break
    day0 = n.replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=27)
    heat = []
    for i in range(28):
        d = day0 + timedelta(days=i)
        key = iso(d)[:10]
        heat.append({"date": key, "count": sum(1 for x in docs if x["completed_at"][:10] == key)})
    best = {}
    for d in docs:
        for e in d.get("exercises", []):
            for s in e.get("sets", []):
                if s.get("completed") and s.get("weight", 0) > best.get(e["exercise_id"], {}).get("weight", -1):
                    best[e["exercise_id"]] = {"exercise_id": e["exercise_id"], "name": e["name"], "weight": s["weight"], "reps": s["reps"]}
    bests = sorted([b for b in best.values() if b["weight"] > 0], key=lambda b: -b["weight"])[:6]
    recent = [Workout.from_mongo(d).public() for d in reversed(docs[-5:])]
    base = {"total_workouts": len(docs), "total_volume": round(sum(d.get("volume", 0) for d in docs), 1),
            "total_sets": sum(d.get("total_sets", 0) for d in docs), "weekly_streak": streak,
            "this_week": weeks[-1]["workouts"], "planned_per_week": planned, "recent": recent}
    if not await is_pro(user):  # insights & analytics are SELF Pro
        return {**base, "locked": True, "weeks": [], "heatmap": [], "best_lifts": []}
    return {**base, "locked": False, "weeks": weeks, "heatmap": heat, "best_lifts": bests}


# ---------------- Weekly review ----------------
class ReviewIn(BaseModel):
    energy: int = Field(ge=1, le=5)
    sleep: int = Field(ge=1, le=5)
    stress: int = Field(ge=1, le=5)
    confidence: int = Field(ge=1, le=5)
    wins: str = Field(default="", max_length=1000)
    challenges: str = Field(default="", max_length=1000)
    next_focus: str = Field(default="", max_length=500)


def build_insight(done, planned, r: ReviewIn):
    if planned and done >= planned:
        msg = f"You hit all {planned} planned sessions — that's what consistency looks like."
    elif done > 0:
        msg = f"You completed {done} of {planned} sessions. Every one counts; aim for one more next week."
    else:
        msg = "No sessions logged this week — that's okay. Pick one day and protect it next week."
    if r.sleep <= 2:
        msg += " Your sleep was low; prioritising rest may lift your energy and performance."
    elif r.energy >= 4 and done >= planned:
        msg += " Energy is high — consider adding a rep or a little weight next week."
    if r.stress >= 4:
        msg += " Stress was high; it's fine to keep effort around RPE 6-7 until things settle."
    return msg


@api.post("/reviews")
async def create_review(body: ReviewIn, user: User = Depends(pro_user)):
    ws = week_start(now())
    plan = await active_plan(user.id)
    planned = plan["days_per_week"] if plan else 0
    days_done = await db.workouts.distinct("plan_day_index", {"user_id": user.id, "completed_at": {"$gte": iso(ws)}})
    done = len([d for d in days_done if d is not None])
    insight = build_insight(done, planned, body)
    rev = Review(user_id=user.id, week_start=iso(ws)[:10], sessions_done=done, sessions_planned=planned,
                 insight=insight, **body.model_dump())
    await db.reviews.update_one({"user_id": user.id, "week_start": rev.week_start}, {"$set": rev.to_mongo()}, upsert=True)
    saved = await db.reviews.find_one({"user_id": user.id, "week_start": rev.week_start})
    if user.preferences.weekly_review_email:
        subj, html = emails.tpl_review(user.name, done, planned, insight, body.next_focus)
        fire(emails.send_email(to=user.email, subject=subj, html=html))
    return Review.from_mongo(saved).public()


@api.get("/reviews")
async def list_reviews(user: User = Depends(pro_user)):
    docs = await db.reviews.find({"user_id": user.id}).sort("week_start", -1).to_list(52)
    return [Review.from_mongo(d).public() for d in docs]


# ---------------- Academy ----------------
@api.get("/lessons")
async def lessons(user: User = Depends(pro_user)):
    pro = await is_pro(user)
    return [{**{k: v for k, v in l.items() if k != "body"}, "completed": l["id"] in user.lessons_completed,
             "locked": not pro and l["id"] not in billing.FREE_LESSONS} for l in LESSONS]


async def lesson_access(lid: str, user: User) -> dict:
    l = LESSON_BY_ID.get(lid)
    if not l:
        raise HTTPException(404, "Lesson not found")
    if lid not in billing.FREE_LESSONS and not await is_pro(user):
        raise HTTPException(402, "This lesson is part of SELF Pro. Upgrade to unlock the full Academy.")
    return l


@api.get("/lessons/{lid}")
async def lesson(lid: str, user: User = Depends(pro_user)):
    l = await lesson_access(lid, user)
    return {**l, "completed": lid in user.lessons_completed}


@api.post("/lessons/{lid}/complete")
async def complete_lesson(lid: str, user: User = Depends(pro_user)):
    await lesson_access(lid, user)
    await db.users.update_one({"_id": ObjectId(user.id)}, {"$addToSet": {"lessons_completed": lid}})
    return {"completed": True}


# ---------------- Feedback & preferences ----------------
class FeedbackIn(BaseModel):
    rating: int = Field(ge=1, le=5)
    category: str
    message: str = Field(min_length=3, max_length=2000)


@api.post("/feedback")
async def feedback(body: FeedbackIn, user: User = Depends(current_user)):
    f = Feedback(user_id=user.id, user_email=user.email, **body.model_dump())
    await db.feedback.insert_one(f.to_mongo())
    return {"message": "Thank you for shaping Project SELF!"}


@api.put("/me/preferences")
async def update_prefs(body: Preferences, user: User = Depends(current_user)):
    await db.users.update_one({"_id": ObjectId(user.id)}, {"$set": {"preferences": body.model_dump()}})
    return body.model_dump()


class ProfileIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)


@api.put("/me/profile")
async def update_profile(body: ProfileIn, user: User = Depends(current_user)):
    await db.users.update_one({"_id": ObjectId(user.id)}, {"$set": {"name": body.name.strip()}})
    return {"name": body.name.strip()}


@api.post("/me/send-reminder")
async def send_reminder(user: User = Depends(current_user)):
    plan = await active_plan(user.id)
    if not plan:
        raise HTTPException(400, "Complete your assessment first")
    wd = now().weekday()
    day = next((d for d in plan["days"] if d["weekday"] >= wd), plan["days"][0])
    subj, html = emails.tpl_reminder(user.name, day["title"], day["focus"], len(day["exercises"]))
    ok = await emails.send_email(to=user.email, subject=subj, html=html)
    if not ok:
        raise HTTPException(503, "Email is temporarily unavailable")
    return {"message": f"Reminder sent to {user.email}"}


# ---------------- Admin ----------------
@api.get("/admin/stats")
async def admin_stats(_: User = Depends(admin_user)):
    fb = await db.feedback.find({}).to_list(1000)
    week_ago = iso(now() - timedelta(days=7))
    active = await db.workouts.distinct("user_id", {"completed_at": {"$gte": week_ago}})
    return {"users": await db.users.count_documents({}), "verified": await db.users.count_documents({"verified": True}),
            "onboarded": await db.users.count_documents({"onboarded": True}),
            "workouts": await db.workouts.count_documents({}), "reviews": await db.reviews.count_documents({}),
            "feedback": len(fb), "active_7d": len(active),
            "avg_rating": round(sum(f["rating"] for f in fb) / len(fb), 1) if fb else None}


@api.get("/admin/users")
async def admin_users(_: User = Depends(admin_user)):
    docs = await db.users.find({}).sort("created_at", -1).to_list(500)
    out = []
    for d in docs:
        u = User.from_mongo(d)
        out.append({"id": u.id, "name": u.name, "email": u.email, "role": u.role, "verified": u.verified,
                    "onboarded": u.onboarded, "created_at": u.created_at,
                    "workouts": await db.workouts.count_documents({"user_id": u.id})})
    return out


@api.get("/admin/feedback")
async def admin_feedback(_: User = Depends(admin_user)):
    docs = await db.feedback.find({}).sort("created_at", -1).to_list(500)
    return [Feedback.from_mongo(d).public() for d in docs]


# ---------------- Fitness profile & body measurements ----------------
GOALS = {"fat_loss", "muscle", "strength", "general", "endurance", "athletic", "confidence"}
EXPERIENCES = {"new", "some", "experienced"}
ENVIRONMENTS = {"home", "gym"}
EQUIPMENT = {"dumbbells", "bands", "kettlebell", "bench"}
GENDERS = {"female", "male", "non_binary", "prefer_not", "self_describe"}
ILLUSTRATIONS = {"female", "male", "neutral"}
TRAINING_KEYS = ("primary_goal", "experience", "environment", "equipment", "days_per_week", "session_minutes")
MEASURE_KEYS = ("weight_kg", "waist_cm", "hip_cm", "chest_cm", "arm_cm", "thigh_cm")


class FitnessProfile(BaseDocument):
    user_id: str
    age: Optional[int] = None
    dob: Optional[str] = None
    gender: Optional[str] = None
    gender_self: Optional[str] = None
    height_cm: Optional[float] = None
    height_unit: str = "cm"
    weight_kg: Optional[float] = None
    weight_unit: str = "kg"
    goal_weight_kg: Optional[float] = None
    primary_goal: Optional[str] = None
    secondary_goal: Optional[str] = None
    experience: Optional[str] = None
    environment: Optional[str] = None
    equipment: List[str] = Field(default_factory=list)
    days_per_week: Optional[int] = None
    session_minutes: Optional[int] = None
    illustration: str = "neutral"
    updated_at: str = Field(default_factory=lambda: iso(now()))


class Measurement(BaseDocument):
    user_id: str
    date: str
    weight_kg: Optional[float] = None
    waist_cm: Optional[float] = None
    hip_cm: Optional[float] = None
    chest_cm: Optional[float] = None
    arm_cm: Optional[float] = None
    thigh_cm: Optional[float] = None
    created_at: str = Field(default_factory=lambda: iso(now()))


def age_from_dob(dob: str) -> int:
    d = datetime.strptime(dob, "%Y-%m-%d").date()
    t = now().date()
    return t.year - d.year - ((t.month, t.day) < (d.month, d.day))


class FitnessProfileIn(BaseModel):
    age: Optional[int] = Field(default=None, ge=13, le=100)
    dob: Optional[str] = None
    gender: Optional[str] = None
    gender_self: Optional[str] = Field(default=None, max_length=40)
    height_cm: float = Field(ge=90, le=250)
    height_unit: str = "cm"
    weight_kg: float = Field(ge=25, le=400)
    weight_unit: str = "kg"
    goal_weight_kg: Optional[float] = Field(default=None, ge=25, le=400)
    primary_goal: str
    secondary_goal: Optional[str] = None
    experience: str
    environment: str
    equipment: List[str] = []
    days_per_week: int = Field(ge=2, le=5)
    session_minutes: int
    illustration: str = "neutral"
    regenerate_plan: bool = False


def validate_profile(b: FitnessProfileIn):
    if b.dob:
        try:
            a = age_from_dob(b.dob)
        except ValueError:
            raise HTTPException(422, "Date of birth must be a valid date")
        if not 13 <= a <= 100:
            raise HTTPException(422, "Age must be between 13 and 100")
    elif b.age is None:
        raise HTTPException(422, "Enter your age or date of birth")
    checks = [
        (b.gender is None or b.gender in GENDERS, "Invalid gender"),
        (b.height_unit in ("cm", "ft"), "Invalid height unit"),
        (b.weight_unit in ("kg", "lbs"), "Invalid weight unit"),
        (b.primary_goal in GOALS, "Choose a primary goal"),
        (b.secondary_goal is None or (b.secondary_goal in GOALS and b.secondary_goal != b.primary_goal), "Secondary goal must differ from primary goal"),
        (b.experience in EXPERIENCES, "Choose an experience level"),
        (b.environment in ENVIRONMENTS, "Choose a training environment"),
        (set(b.equipment) <= EQUIPMENT, "Invalid equipment"),
        (b.session_minutes in (20, 30, 45, 60), "Choose a workout duration"),
        (b.illustration in ILLUSTRATIONS, "Invalid illustration"),
    ]
    for ok, msg in checks:
        if not ok:
            raise HTTPException(422, msg)


def profile_out(p: FitnessProfile, exists: bool = True) -> dict:
    d = p.public()
    d["exists"] = exists
    d["age_display"] = age_from_dob(p.dob) if p.dob else p.age
    return d


@api.get("/fitness-profile")
async def get_fitness_profile(user: User = Depends(pro_user)):
    doc = await db.fitness_profiles.find_one({"user_id": user.id})
    if doc:
        return profile_out(FitnessProfile.from_mongo(doc))
    a = user.assessment or {}
    # No saved profile yet: prefill only training answers the user already gave in the assessment.
    p = FitnessProfile(user_id=user.id, primary_goal=a.get("goal"), experience=a.get("experience"),
                       environment=a.get("environment"), equipment=a.get("equipment", []),
                       days_per_week=a.get("days_per_week"), session_minutes=a.get("session_minutes"))
    return profile_out(p, exists=False)


@api.put("/fitness-profile")
async def put_fitness_profile(body: FitnessProfileIn, user: User = Depends(pro_user)):
    validate_profile(body)
    data = body.model_dump(exclude={"regenerate_plan"})
    if body.dob:
        data["age"] = None
    if body.environment == "gym":
        data["equipment"] = []
    p = FitnessProfile(user_id=user.id, **data)
    doc = p.to_mongo()
    await db.fitness_profiles.update_one({"user_id": user.id}, {"$set": doc}, upsert=True)
    regenerated = False
    if body.regenerate_plan or not await db.plans.find_one({"user_id": user.id, "active": True}):
        a = dict(user.assessment or {})
        a.update({"goal": body.primary_goal, "experience": body.experience, "environment": body.environment,
                  "equipment": data["equipment"], "days_per_week": body.days_per_week, "session_minutes": body.session_minutes})
        a.setdefault("limitations", [])
        a.setdefault("readiness", {})
        a["safety_flag"] = bool(a.get("safety_flag"))
        await db.plans.update_many({"user_id": user.id, "active": True}, {"$set": {"active": False}})
        await db.plans.insert_one(Plan(user_id=user.id, **generate_plan(a)).to_mongo())
        await db.users.update_one({"_id": ObjectId(user.id)}, {"$set": {"assessment": a, "onboarded": True}})
        regenerated = True
    saved = await db.fitness_profiles.find_one({"user_id": user.id})
    return {"profile": profile_out(FitnessProfile.from_mongo(saved)), "plan_regenerated": regenerated}


class IllustrationIn(BaseModel):
    illustration: str


@api.put("/fitness-profile/illustration")
async def put_illustration(body: IllustrationIn, user: User = Depends(pro_user)):
    if body.illustration not in ILLUSTRATIONS:
        raise HTTPException(422, "Invalid illustration")
    res = await db.fitness_profiles.update_one({"user_id": user.id}, {"$set": {"illustration": body.illustration}})
    if not res.matched_count:
        raise HTTPException(404, "Create your fitness profile first")
    return {"illustration": body.illustration}


class MeasurementIn(BaseModel):
    date: str
    weight_kg: Optional[float] = Field(default=None, ge=25, le=400)
    waist_cm: Optional[float] = Field(default=None, ge=20, le=300)
    hip_cm: Optional[float] = Field(default=None, ge=20, le=300)
    chest_cm: Optional[float] = Field(default=None, ge=20, le=300)
    arm_cm: Optional[float] = Field(default=None, ge=5, le=150)
    thigh_cm: Optional[float] = Field(default=None, ge=10, le=200)


@api.post("/measurements")
async def add_measurement(body: MeasurementIn, user: User = Depends(pro_user)):
    try:
        d = datetime.strptime(body.date, "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(422, "Date must be a valid date")
    if d > (now() + timedelta(days=1)).date():
        raise HTTPException(422, "Date cannot be in the future")
    if all(getattr(body, k) is None for k in MEASURE_KEYS):
        raise HTTPException(422, "Enter at least one measurement")
    m = Measurement(user_id=user.id, **body.model_dump())
    res = await db.measurements.insert_one(m.to_mongo())
    if body.weight_kg is not None:
        latest = await db.measurements.find_one({"user_id": user.id, "weight_kg": {"$ne": None}}, sort=[("date", -1), ("created_at", -1)])
        if latest and str(latest["_id"]) == str(res.inserted_id):
            await db.fitness_profiles.update_one({"user_id": user.id}, {"$set": {"weight_kg": body.weight_kg}})
    return Measurement.from_mongo(await db.measurements.find_one({"_id": res.inserted_id})).public()


@api.get("/measurements")
async def list_measurements(user: User = Depends(pro_user)):
    docs = await db.measurements.find({"user_id": user.id}).sort([("date", 1), ("created_at", 1)]).to_list(1000)
    return [Measurement.from_mongo(d).public() for d in docs]


@api.delete("/measurements/{mid}")
async def delete_measurement(mid: str, user: User = Depends(pro_user)):
    try:
        oid = ObjectId(mid)
    except Exception:
        raise HTTPException(404, "Measurement not found")
    res = await db.measurements.delete_one({"_id": oid, "user_id": user.id})
    if not res.deleted_count:
        raise HTTPException(404, "Measurement not found")
    await sync_profile_weight(user.id)
    return {"deleted": True}


async def sync_profile_weight(user_id: str):
    latest = await db.measurements.find_one({"user_id": user_id, "weight_kg": {"$ne": None}}, sort=[("date", -1), ("created_at", -1)])
    if latest:
        await db.fitness_profiles.update_one({"user_id": user_id}, {"$set": {"weight_kg": latest["weight_kg"]}})


@api.put("/measurements/{mid}")
async def update_measurement(mid: str, body: MeasurementIn, user: User = Depends(pro_user)):
    if not ObjectId.is_valid(mid):
        raise HTTPException(404, "Measurement not found")
    if all(getattr(body, k) is None for k in MEASURE_KEYS):
        raise HTTPException(422, "Enter at least one measurement")
    try:
        d = datetime.strptime(body.date, "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(422, "Date must be a valid date")
    if d > (now() + timedelta(days=1)).date():
        raise HTTPException(422, "Date cannot be in the future")
    res = await db.measurements.update_one({"_id": ObjectId(mid), "user_id": user.id}, {"$set": body.model_dump()})
    if not res.matched_count:
        raise HTTPException(404, "Measurement not found")
    await sync_profile_weight(user.id)
    return Measurement.from_mongo(await db.measurements.find_one({"_id": ObjectId(mid)})).public()


# ---------------- Progress photos (private Supabase Storage) ----------------
PHOTO_ANGLES = {"front", "side", "back"}
PHOTO_TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic"}
MAX_PHOTO_BYTES = 10 * 1024 * 1024


def photo_out(d: dict, urls: dict) -> dict:
    return {"id": str(d["_id"]), "date": d["date"], "angle": d["angle"], "note": d.get("note", ""),
            "created_at": d["created_at"], "url": urls.get(d["path"])}


@api.post("/progress-photos")
async def upload_photo(file: UploadFile = File(...), date: str = Form(...), angle: str = Form("front"),
                       note: str = Form(""), user: User = Depends(pro_user)):
    try:
        d = datetime.strptime(date, "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(422, "Date must be a valid date")
    if d > (now() + timedelta(days=1)).date():
        raise HTTPException(422, "Date cannot be in the future")
    if angle not in PHOTO_ANGLES:
        raise HTTPException(422, "Choose front, side or back")
    ctype = (file.content_type or "").lower()
    if ctype not in PHOTO_TYPES:
        raise HTTPException(415, "Please upload a JPEG, PNG, WebP or HEIC photo")
    data = await file.read()
    if not data:
        raise HTTPException(422, "The photo is empty")
    if len(data) > MAX_PHOTO_BYTES:
        raise HTTPException(413, "Photo is too large (max 10 MB)")
    path = f"{user.id}/{uuid.uuid4().hex}.{PHOTO_TYPES[ctype]}"
    try:
        await supa.upload(path, data, ctype)
        urls = await supa.sign_urls([path])
    except supa.Unavailable:
        raise HTTPException(503, "Photo storage is temporarily unavailable. Please try again.")
    doc = {"user_id": user.id, "date": date, "angle": angle, "note": note.strip()[:200], "path": path,
           "content_type": ctype, "size": len(data), "created_at": iso(now())}
    res = await db.progress_photos.insert_one(doc)
    return photo_out({**doc, "_id": res.inserted_id}, urls)


@api.get("/progress-photos")
async def list_photos(user: User = Depends(pro_user)):
    docs = await db.progress_photos.find({"user_id": user.id}).sort([("date", -1), ("created_at", -1)]).to_list(500)
    try:
        urls = await supa.sign_urls([d["path"] for d in docs])
    except supa.Unavailable:
        urls = {}
    return [photo_out(d, urls) for d in docs]


@api.delete("/progress-photos/{pid}")
async def delete_photo(pid: str, user: User = Depends(pro_user)):
    doc = await db.progress_photos.find_one({"_id": ObjectId(pid), "user_id": user.id}) if ObjectId.is_valid(pid) else None
    if not doc:
        raise HTTPException(404, "Photo not found")
    try:
        await supa.delete_objects([doc["path"]])
    except supa.Unavailable:
        raise HTTPException(503, "Photo storage is temporarily unavailable. Please try again.")
    await db.progress_photos.delete_one({"_id": doc["_id"]})
    return {"deleted": True}


# ---------------- Supabase admin ----------------
@api.get("/admin/supabase")
async def supabase_status(_: User = Depends(admin_user)):
    out = {k: v for k, v in supa.status.items() if k != "tables"}
    try:
        out["supabase_rows"] = await supa.table_counts()
    except Exception as e:
        out["supabase_rows"] = None
        out["last_error"] = out["last_error"] or type(e).__name__
    out["users_on_supabase_auth"] = await db.users.count_documents({"supabase_user_id": {"$exists": True}})
    out["users_total"] = await db.users.count_documents({})
    return out


@api.post("/admin/supabase/sync")
async def supabase_sync_now(_: User = Depends(admin_user)):
    try:
        return {"tables": await supa.sync_all(db), "last_sync": supa.status["last_sync"]}
    except Exception as e:
        raise HTTPException(503, f"Supabase sync failed: {type(e).__name__}")


# ---------------- Founder account (verified email change) ----------------
class FounderEmailStart(BaseModel):
    new_email: EmailStr
    current_password: str = Field(min_length=1, max_length=128)


class FounderEmailConfirm(BaseModel):
    code: str = Field(min_length=6, max_length=6)
    new_password: Optional[str] = Field(default=None, min_length=10, max_length=128)


RETIRED_DOMAIN = "retired.projectself.invalid"


async def retired_founder_email(email: str) -> bool:
    f = await db.app_settings.find_one({"_id": "founder"}) or {}
    return email in f.get("retired_emails", [])


@api.get("/admin/founder")
async def founder_info(admin: User = Depends(admin_user)):
    f = await db.app_settings.find_one({"_id": "founder"})
    doc = await db.users.find_one({"_id": ObjectId(admin.id)}, {"email_change": 1})
    pending = (doc or {}).get("email_change")
    return {"is_founder": await is_founder(admin), "email": admin.email, "moved": bool(f), "moved_at": f and f.get("at"),
            "pending_email": pending["new_email"] if pending and pending["expires"] > iso(now()) else None,
            "pending_transfer": bool(pending and pending.get("transfer_to"))}


@api.post("/admin/founder/email/start")
async def founder_email_start(body: FounderEmailStart, admin: User = Depends(admin_user)):
    if not await is_founder(admin):
        raise HTTPException(403, "Only the founder account can do this.")
    doc = await db.users.find_one({"_id": ObjectId(admin.id)})
    if not await verify_login(doc, body.current_password):
        raise HTTPException(401, "Current password is incorrect")
    new_email = str(body.new_email).lower().strip()
    if new_email == doc["email"]:
        raise HTTPException(422, "That's already the founder email.")
    target = await db.users.find_one({"email": new_email})
    if target and target.get("role") != "user":
        raise HTTPException(409, "Another admin account already uses this email.")
    last = (doc.get("email_change") or {}).get("sent_at")
    if last and last > iso(now() - timedelta(seconds=60)):
        raise HTTPException(429, "Please wait a minute before requesting another code.")
    code = new_code()
    # If the email already has a member account, the founder role moves to that account (one email = one account).
    await db.users.update_one({"_id": doc["_id"]}, {"$set": {"email_change": {
        "new_email": new_email, "code_hash": code_hash(code), "expires": iso(now() + timedelta(minutes=15)),
        "attempts": 0, "sent_at": iso(now()), "transfer_to": str(target["_id"]) if target else None}}})
    subj, html = emails.tpl_email_change(doc["name"], code)
    if not await emails.send_email(to=new_email, subject=subj, html=html):
        await db.users.update_one({"_id": doc["_id"]}, {"$unset": {"email_change": ""}})
        raise HTTPException(503, "We couldn't send the code to that address. Check it and try again.")
    await billing_audit("founder_email_change_requested", admin, admin.id, {"email": new_email, "existing_member": bool(target)})
    return {"sent_to": new_email, "expires_in_minutes": 15, "existing_member": bool(target)}


async def transfer_founder(admin: User, doc: dict, target_id: str) -> dict:
    """Verified move of the founder admin role to the member account that owns the new email.
    The member keeps all their data; the old admin account is closed (its email retired, sign-in disabled)."""
    target = await db.users.find_one({"_id": ObjectId(target_id)})
    if not target or target["email"] != doc["email_change"]["new_email"] or target.get("role") != "user":
        raise HTTPException(409, "That account has changed. Request a new code.")
    old = doc["email"]
    retired = f"founder-{doc['_id']}@{RETIRED_DOMAIN}"
    # A closed account must not keep paying: cancel its open Razorpay subscriptions first.
    for s in await db.subscriptions.find({"user_id": str(doc["_id"]), "status": {"$in": list(billing.OPEN_STATUSES)}}).to_list(50):
        try:
            if s["status"] != "created":
                await billing.rzp("POST", f"/subscriptions/{s['rzp_id']}/cancel", {"cancel_at_cycle_end": 0}, m=s.get("mode"))
            await db.subscriptions.update_one({"_id": s["_id"]}, {"$set": {"status": "cancelled", "cancel_at_cycle_end": True,
                                                                          "cancel_requested_at": iso(now())}})
        except billing.RazorpayError as e:
            logger.warning("Founder transfer: couldn't cancel %s: %s", s["rzp_id"], e)
            raise HTTPException(503, "Couldn't cancel this account's subscription. Nothing was changed; please try again.")
    if doc.get("supabase_user_id") and supa.enabled():
        try:  # free the old address in Supabase Auth too, and make its password unusable
            if not await supa.update_login(doc["supabase_user_id"], retired, secrets.token_urlsafe(32)):
                raise HTTPException(502, "Couldn't update the login service. Nothing was changed; please try again.")
        except supa.Unavailable:
            raise HTTPException(503, "The login service is unreachable. Nothing was changed; please try again.")
    await db.users.update_one({"_id": target["_id"]}, {"$set": {"role": "admin", "verified": True}})
    await db.users.update_one({"_id": doc["_id"]}, {"$set": {"email": retired, "role": "user", "password_hash": "", "closed_at": iso(now()),
                                                             "closed_reason": f"Founder admin moved to {target['email']}"},
                                                    "$unset": {"email_change": "", "reset_hash": "", "reset_expires": ""}})
    await db.app_settings.update_one({"_id": "founder"}, {"$set": {"user_id": str(target["_id"]), "email": target["email"], "previous_email": old,
                                                                   "previous_user_id": str(doc["_id"]), "at": iso(now())},
                                                          "$addToSet": {"retired_emails": old}}, upsert=True)
    await billing_audit("founder_transferred", admin, str(target["_id"]), {"email": target["email"], "previous": old, "previous_user_id": str(doc["_id"])})
    fresh = await db.users.find_one({"_id": target["_id"]})
    return {"user": User.from_mongo(fresh).safe(), "transferred": True, "token": make_token(str(target["_id"]))}


@api.post("/admin/founder/email/confirm")
async def founder_email_confirm(body: FounderEmailConfirm, admin: User = Depends(admin_user)):
    if not await is_founder(admin):
        raise HTTPException(403, "Only the founder account can do this.")
    doc = await db.users.find_one({"_id": ObjectId(admin.id)})
    ch = doc.get("email_change")
    if not ch or ch["expires"] < iso(now()):
        raise HTTPException(400, "The code has expired. Request a new one.")
    if ch.get("attempts", 0) >= 5:
        raise HTTPException(429, "Too many attempts. Request a new code.")
    if not hmac.compare_digest(code_hash(body.code), ch["code_hash"]):
        await db.users.update_one({"_id": doc["_id"]}, {"$inc": {"email_change.attempts": 1}})
        raise HTTPException(400, "That code isn't right.")
    if ch.get("transfer_to"):
        return await transfer_founder(admin, doc, ch["transfer_to"])
    pw = body.new_password or ""
    if not (len(pw) >= 10 and re.search(r"[A-Za-z]", pw) and re.search(r"\d", pw)):
        raise HTTPException(422, "Use at least 10 characters with letters and numbers.")
    if await db.users.find_one({"email": ch["new_email"], "_id": {"$ne": doc["_id"]}}):
        raise HTTPException(409, "Another account already uses this email.")
    if doc.get("supabase_user_id") and supa.enabled():
        try:
            if not await supa.update_login(doc["supabase_user_id"], ch["new_email"], pw):
                raise HTTPException(502, "Couldn't update the login service. Nothing was changed; please try again.")
        except supa.Unavailable:
            raise HTTPException(503, "The login service is unreachable. Nothing was changed; please try again.")
    old = doc["email"]
    await db.users.update_one({"_id": doc["_id"]}, {"$set": {"email": ch["new_email"], "password_hash": hash_pw(pw), "verified": True},
                                                   "$unset": {"email_change": "", "reset_hash": "", "reset_expires": ""}})
    await db.app_settings.update_one({"_id": "founder"}, {"$set": {"user_id": admin.id, "email": ch["new_email"], "previous_email": old,
                                                                   "at": iso(now())}}, upsert=True)
    if not doc.get("supabase_user_id"):
        fire(sync_supabase_password({**doc, "email": ch["new_email"]}, pw))
    admin.email = ch["new_email"]
    await billing_audit("founder_email_changed", admin, admin.id, {"email": ch["new_email"], "previous": old})
    fresh = await db.users.find_one({"_id": doc["_id"]})
    return {"user": User.from_mongo(fresh).safe()}


app.include_router(api)
app.include_router(billing_router)
app.include_router(beta_router)
app.include_router(trial_router)
nutrition_router, nutrition_preview = nutrition.build_router(
    db, pro_user, admin_user, lambda fp: age_from_dob(fp["dob"]) if fp.get("dob") else fp.get("age"))
app.include_router(nutrition_router)
app.add_middleware(CORSMiddleware, allow_credentials=True, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


# ---------------- Seeding ----------------
async def upsert_user(email, password, name, role):
    doc = await db.users.find_one({"email": email})
    if not doc:
        u = User(email=email, name=name, password_hash=hash_pw(password), role=role, verified=True)
        await db.users.insert_one(u.to_mongo())
        doc = await db.users.find_one({"email": email})
    elif not check_pw(password, doc.get("password_hash", "")) or doc.get("role") != role:
        await db.users.update_one({"_id": doc["_id"]}, {"$set": {"password_hash": hash_pw(password), "role": role, "verified": True}})
        if doc.get("supabase_user_id"):
            fire(sync_supabase_password(doc, password))
    return doc


async def seed_demo(doc):
    uid = str(doc["_id"])
    if not await db.plans.find_one({"user_id": uid}):
        a = {"goal": "general", "experience": "new", "environment": "home", "equipment": ["dumbbells", "bands"],
             "days_per_week": 3, "session_minutes": 45, "limitations": [], "readiness": {}, "safety_flag": False}
        await db.plans.insert_one(Plan(user_id=uid, **generate_plan(a)).to_mongo())
        await db.users.update_one({"_id": doc["_id"]}, {"$set": {"onboarded": True, "assessment": a}})
    if await db.workouts.count_documents({"user_id": uid}) == 0:
        plan = await active_plan(uid)
        n = now()
        for k, days_ago in enumerate([20, 18, 15, 13, 11, 8, 6, 4]):
            day = plan["days"][k % len(plan["days"])]
            exs = []
            for e in day["exercises"]:
                base = 8 + k if e["pattern"] not in ("core",) and "dumbbells" in EX_BY_ID[e["exercise_id"]]["equipment"] else 0
                exs.append({"exercise_id": e["exercise_id"], "name": e["name"],
                            "sets": [{"reps": 10, "weight": float(base), "rpe": 7, "completed": True} for _ in range(e["sets"])]})
            done = [s for e in exs for s in e["sets"]]
            w = Workout(user_id=uid, plan_day_index=day["index"], title=day["title"], duration_sec=2400 + k * 60, exercises=exs,
                        total_sets=len(done), total_reps=sum(s["reps"] for s in done),
                        volume=sum(s["reps"] * s["weight"] for s in done), avg_rpe=7,
                        completed_at=iso(n - timedelta(days=days_ago)))
            await db.workouts.insert_one(w.to_mongo())


@app.on_event("startup")
async def startup():
    await db.users.create_index("email", unique=True)
    await db.workouts.create_index([("user_id", 1), ("completed_at", -1)])
    await db.fitness_profiles.create_index("user_id", unique=True)
    await db.measurements.create_index([("user_id", 1), ("date", 1)])
    # Once the founder has moved the admin account to their own email, stop re-creating the default admin.
    if not await db.app_settings.find_one({"_id": "founder"}):
        await upsert_user(os.environ["ADMIN_EMAIL"], os.environ["ADMIN_PASSWORD"], "Stefi Simon", "admin")
    demo = await upsert_user(os.environ["DEMO_EMAIL"], os.environ["DEMO_PASSWORD"], "Alex Demo", "user")
    await seed_demo(demo)
    await nutrition.seed_foods(db)
    await db.users.create_index("supabase_user_id", unique=True, sparse=True)
    await db.progress_photos.create_index([("user_id", 1), ("date", -1)])
    await billing_startup()
    await beta_startup()
    await trial_startup()
    if os.environ.get("SUPABASE_DB_URL"):
        fire(supa.sync_loop(db))


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
