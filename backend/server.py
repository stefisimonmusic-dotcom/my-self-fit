from fastapi import FastAPI, APIRouter, HTTPException, Depends
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
import asyncio
import hashlib
import secrets
from pathlib import Path
from pydantic import BaseModel, Field, EmailStr, BeforeValidator, ConfigDict
from typing import List, Optional, Annotated, Any
from datetime import datetime, timezone, timedelta
from bson import ObjectId
import bcrypt
import jwt

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

from content import EXERCISES, EX_BY_ID, LESSONS, LESSON_BY_ID  # noqa: E402
from planner import generate_plan  # noqa: E402
import emails  # noqa: E402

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
    if not doc:
        raise HTTPException(401, "User not found")
    return User.from_mongo(doc)


async def admin_user(user: User = Depends(current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(403, "Admin access required")
    return user


def fire(coro):
    asyncio.create_task(coro)


async def send_verification(user_doc: dict):
    code = new_code()
    await db.users.update_one({"_id": user_doc["_id"]}, {"$set": {
        "verify_hash": code_hash(code), "verify_expires": iso(now() + timedelta(hours=24)), "verify_attempts": 0}})
    subj, html = emails.tpl_verify(user_doc["name"], code)
    fire(emails.send_email(to=user_doc["email"], subject=subj, html=html))


# ---------------- Auth routes ----------------
class RegisterIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)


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


@api.post("/auth/register")
async def register(body: RegisterIn):
    email = str(body.email).lower().strip()
    if await db.users.find_one({"email": email}):
        raise HTTPException(409, "An account with this email already exists")
    user = User(email=email, name=body.name.strip(), password_hash=hash_pw(body.password))
    res = await db.users.insert_one(user.to_mongo())
    doc = await db.users.find_one({"_id": res.inserted_id})
    await send_verification(doc)
    return {"token": make_token(str(res.inserted_id)), "user": User.from_mongo(doc).safe()}


@api.post("/auth/login")
async def login(body: LoginIn):
    email = str(body.email).lower().strip()
    doc = await db.users.find_one({"email": email})
    if not doc or not check_pw(body.password, doc.get("password_hash", "")):
        raise HTTPException(401, "Incorrect email or password")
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
    return {"message": "Password updated. Please sign in."}


# ---------------- Onboarding & plan ----------------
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


@api.post("/onboarding")
async def onboarding(body: AssessmentIn, user: User = Depends(current_user)):
    a = body.model_dump()
    a["safety_flag"] = any(bool(v) for v in body.readiness.values())
    if a["safety_flag"] and not body.safety_acknowledged:
        raise HTTPException(400, "Please acknowledge the safety notice to continue")
    plan_data = generate_plan(a)
    await db.plans.update_many({"user_id": user.id, "active": True}, {"$set": {"active": False}})
    plan = Plan(user_id=user.id, **plan_data)
    res = await db.plans.insert_one(plan.to_mongo())
    await db.users.update_one({"_id": ObjectId(user.id)}, {"$set": {"onboarded": True, "assessment": a}})
    saved = await db.plans.find_one({"_id": res.inserted_id})
    return Plan.from_mongo(saved).public()


def week_start(d: datetime) -> datetime:
    d = d.astimezone(timezone.utc)
    return (d - timedelta(days=d.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)


async def active_plan(user_id: str) -> Optional[dict]:
    doc = await db.plans.find_one({"user_id": user_id, "active": True}, sort=[("created_at", -1)])
    return Plan.from_mongo(doc).public() if doc else None


@api.get("/plan/current")
async def plan_current(user: User = Depends(current_user)):
    plan = await active_plan(user.id)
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
async def log_workout(body: WorkoutIn, user: User = Depends(current_user)):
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
async def list_workouts(user: User = Depends(current_user)):
    docs = await db.workouts.find({"user_id": user.id}).sort("completed_at", -1).to_list(200)
    return [Workout.from_mongo(d).public() for d in docs]


@api.get("/workouts/{wid}")
async def get_workout(wid: str, user: User = Depends(current_user)):
    try:
        doc = await db.workouts.find_one({"_id": ObjectId(wid), "user_id": user.id})
    except Exception:
        doc = None
    if not doc:
        raise HTTPException(404, "Workout not found")
    return Workout.from_mongo(doc).public()


@api.get("/progress")
async def progress(user: User = Depends(current_user)):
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
    return {"total_workouts": len(docs), "total_volume": round(sum(d.get("volume", 0) for d in docs), 1),
            "total_sets": sum(d.get("total_sets", 0) for d in docs), "weekly_streak": streak,
            "this_week": weeks[-1]["workouts"], "planned_per_week": planned, "weeks": weeks,
            "heatmap": heat, "best_lifts": bests, "recent": recent}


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
async def create_review(body: ReviewIn, user: User = Depends(current_user)):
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
async def list_reviews(user: User = Depends(current_user)):
    docs = await db.reviews.find({"user_id": user.id}).sort("week_start", -1).to_list(52)
    return [Review.from_mongo(d).public() for d in docs]


# ---------------- Academy ----------------
@api.get("/lessons")
async def lessons(user: User = Depends(current_user)):
    return [{**{k: v for k, v in l.items() if k != "body"}, "completed": l["id"] in user.lessons_completed} for l in LESSONS]


@api.get("/lessons/{lid}")
async def lesson(lid: str, user: User = Depends(current_user)):
    l = LESSON_BY_ID.get(lid)
    if not l:
        raise HTTPException(404, "Lesson not found")
    return {**l, "completed": lid in user.lessons_completed}


@api.post("/lessons/{lid}/complete")
async def complete_lesson(lid: str, user: User = Depends(current_user)):
    if lid not in LESSON_BY_ID:
        raise HTTPException(404, "Lesson not found")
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


app.include_router(api)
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
    await upsert_user(os.environ["ADMIN_EMAIL"], os.environ["ADMIN_PASSWORD"], "Stefi Simon", "admin")
    demo = await upsert_user(os.environ["DEMO_EMAIL"], os.environ["DEMO_PASSWORD"], "Alex Demo", "user")
    await seed_demo(demo)


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
