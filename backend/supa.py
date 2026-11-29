"""Supabase integration: Postgres mirror of MongoDB, Supabase Auth, and private photo storage.

MongoDB stays the live store the app reads/writes. Every collection is continuously copied
into typed Supabase tables (see supabase_schema.sql). All calls use the server key and stay
server-side; nothing here is ever sent to the app.
"""
import asyncio
import hashlib
import json
import logging
import os
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Optional

import asyncpg
import httpx

log = logging.getLogger("supabase")

SUPA_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SRK = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
PHOTO_BUCKET = "progress-photos"
SYNC_EVERY_SEC = 60
SCHEMA_FILE = Path(__file__).parent / "supabase_schema.sql"

SECRET_KEYS = {"password_hash", "verify_hash", "verify_expires", "verify_attempts",
               "reset_hash", "reset_expires", "reset_attempts"}

# collection -> (table, {column: (type, source_field)}); user column first if any
T, I, N, B, TS, D = "text", "int", "num", "bool", "ts", "date"
SPEC = {
    "users": ("profiles", {"email": (T, "email"), "name": (T, "name"), "role": (T, "role"), "verified": (B, "verified"),
                           "onboarded": (B, "onboarded"), "created_at": (TS, "created_at"), "auth_user_id": ("uuid", "supabase_user_id")}),
    "fitness_profiles": ("fitness_profiles", {"user_id": (T, "user_id"), "age": (I, "age"), "dob": (D, "dob"), "gender": (T, "gender"),
                         "height_cm": (N, "height_cm"), "weight_kg": (N, "weight_kg"), "goal_weight_kg": (N, "goal_weight_kg"),
                         "primary_goal": (T, "primary_goal"), "experience": (T, "experience"), "environment": (T, "environment"),
                         "updated_at": (TS, "updated_at")}),
    "plans": ("plans", {"user_id": (T, "user_id"), "name": (T, "name"), "goal": (T, "goal"), "days_per_week": (I, "days_per_week"),
              "active": (B, "active"), "created_at": (TS, "created_at")}),
    "workouts": ("workouts", {"user_id": (T, "user_id"), "title": (T, "title"), "duration_sec": (I, "duration_sec"),
                 "total_sets": (I, "total_sets"), "total_reps": (I, "total_reps"), "volume": (N, "volume"),
                 "avg_rpe": (N, "avg_rpe"), "completed_at": (TS, "completed_at")}),
    "reviews": ("weekly_reviews", {"user_id": (T, "user_id"), "week_start": (D, "week_start"), "energy": (I, "energy"),
                "sleep": (I, "sleep"), "stress": (I, "stress"), "confidence": (I, "confidence"),
                "sessions_done": (I, "sessions_done"), "sessions_planned": (I, "sessions_planned"), "created_at": (TS, "created_at")}),
    "feedback": ("feedback", {"user_id": (T, "user_id"), "rating": (I, "rating"), "category": (T, "category"),
                 "message": (T, "message"), "created_at": (TS, "created_at")}),
    "measurements": ("measurements", {"user_id": (T, "user_id"), "date": (D, "date"), "weight_kg": (N, "weight_kg"),
                     "waist_cm": (N, "waist_cm"), "hip_cm": (N, "hip_cm"), "chest_cm": (N, "chest_cm"),
                     "arm_cm": (N, "arm_cm"), "thigh_cm": (N, "thigh_cm"), "created_at": (TS, "created_at")}),
    "progress_photos": ("progress_photos", {"user_id": (T, "user_id"), "date": (D, "date"), "angle": (T, "angle"),
                        "storage_path": (T, "path"), "created_at": (TS, "created_at")}),
    "nutrition_profiles": ("nutrition_profiles", {"user_id": (T, "user_id"), "goal": (T, "goal"), "activity_level": (T, "activity_level"),
                           "meals_per_day": (I, "meals_per_day"), "updated_at": (TS, "updated_at")}),
    "nutrition_calcs": ("nutrition_calcs", {"user_id": (T, "user_id"), "bmr": (I, "bmr"), "tdee": (I, "tdee"),
                        "calorie_target": (I, "calorie_target"), "protein_g": (I, "protein_g"), "goal": (T, "goal"),
                        "created_at": (TS, "created_at")}),
    "foods": ("foods", {"owner_id": (T, "owner_id"), "name": (T, "name"), "brand": (T, "brand"), "category": (T, "category"),
              "source": (T, "source"), "kcal": (N, "kcal"), "protein": (N, "protein"), "carbs": (N, "carbs"),
              "fat": (N, "fat"), "fibre": (N, "fibre")}),
    "food_entries": ("food_entries", {"user_id": (T, "user_id"), "date": (D, "date"), "meal": (T, "meal"), "name": (T, "name"),
                     "grams": (N, "grams"), "kcal": (N, "kcal"), "protein": (N, "protein"), "carbs": (N, "carbs"),
                     "fat": (N, "fat"), "created_at": (TS, "created_at")}),
    "water_logs": ("water_logs", {"user_id": (T, "user_id"), "date": (D, "date"), "ml": (I, "ml"), "created_at": (TS, "created_at")}),
    "meal_plans": ("meal_plans", {"user_id": (T, "user_id"), "date": (D, "date")}),
}
USER_COLS = ("user_id", "owner_id")

_pool: Optional[asyncpg.Pool] = None
_lock = asyncio.Lock()
status = {"connected": False, "schema_applied": False, "last_sync": None, "last_error": None, "tables": {}}


class Unavailable(Exception):
    """Supabase could not be reached (network/server error)."""


def enabled() -> bool:
    return bool(SUPA_URL and SRK)


# ---------------- Postgres ----------------
def _db_params() -> dict:
    """Parse SUPABASE_DB_URL tolerantly (raw special characters, leftover [brackets]) and route
    the IPv6-only direct host through the IPv4 connection pooler."""
    url = os.environ["SUPABASE_DB_URL"].split("://", 1)[1]
    cred, hostpart = url.rsplit("@", 1)
    user, pw = cred.split(":", 1)
    hostport, _, dbname = hostpart.partition("/")
    host, _, port = hostport.partition(":")
    pw = pw[1:-1] if pw.startswith("[") and pw.endswith("]") else pw
    pooler = os.environ.get("SUPABASE_DB_POOLER_HOST")
    if pooler and host.startswith("db.") and host.endswith(".supabase.co"):
        ref = host.split(".")[1]
        host, port, user = pooler, "6543", f"postgres.{ref}"
    return {"host": host, "port": int(port or 5432), "user": user, "password": pw,
            "database": (dbname.split("?")[0] or "postgres")}


async def pool() -> asyncpg.Pool:
    global _pool
    if _pool is None:
        _pool = await asyncpg.create_pool(**_db_params(), min_size=1, max_size=4, timeout=15,
                                          statement_cache_size=0, command_timeout=60)
        status["connected"] = True
    return _pool


async def apply_schema():
    p = await pool()
    async with p.acquire() as c:
        await c.execute(SCHEMA_FILE.read_text())
    status["schema_applied"] = True


def _conv(kind: str, v):
    if v is None or v == "":
        return None
    try:
        if kind == I:
            return int(round(float(v)))
        if kind == N:
            return float(v)
        if kind == B:
            return bool(v)
        if kind == TS:
            dt = v if isinstance(v, datetime) else datetime.fromisoformat(str(v).replace("Z", "+00:00"))
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        if kind == D:
            return v if isinstance(v, date) else date.fromisoformat(str(v)[:10])
        return str(v)
    except (TypeError, ValueError):
        return None


def _jsonable(o):
    if isinstance(o, (datetime, date)):
        return o.isoformat()
    return str(o)


def _row(doc: dict, cols: dict):
    data = {k: v for k, v in doc.items() if k != "_id" and k not in SECRET_KEYS}
    payload = json.dumps(data, default=_jsonable, sort_keys=True)
    vals = [_conv(kind, doc.get(src)) for kind, src in cols.values()]
    h = hashlib.md5((payload + repr(vals)).encode()).hexdigest()
    return [str(doc["_id"]), *vals, payload, h]


async def _sync_collection(c: asyncpg.Connection, mdb, coll: str, user_ids: set) -> dict:
    table, cols = SPEC[coll]
    docs = await mdb[coll].find({}).to_list(None)
    ucol = next((k for k in cols if k in USER_COLS), None)
    if ucol:  # skip orphans whose owner no longer exists
        docs = [d for d in docs if (d.get(ucol) is None and ucol == "owner_id") or str(d.get(ucol)) in user_ids]
    rows = [_row(d, cols) for d in docs]
    existing = {r["id"]: r["row_hash"] for r in await c.fetch(f"select id, row_hash from public.{table}")}
    changed = [r for r in rows if existing.get(r[0]) != r[-1]]
    names = ["id", *cols.keys(), "data", "row_hash"]
    ph = ", ".join(f"${i + 1}" + ("::jsonb" if n == "data" else "::uuid" if n == "auth_user_id" else "") for i, n in enumerate(names))
    upd = ", ".join(f"{n} = excluded.{n}" for n in names[1:]) + ", synced_at = now()"
    if changed:
        await c.executemany(f"insert into public.{table} ({', '.join(names)}) values ({ph}) on conflict (id) do update set {upd}", changed)
    ids = [r[0] for r in rows]
    gone = [i for i in existing if i not in set(ids)]
    if gone:
        await c.execute(f"delete from public.{table} where id = any($1::text[])", gone)
    return {"rows": len(rows), "upserted": len(changed), "deleted": len(gone)}


async def sync_all(mdb) -> dict:
    """Copy every MongoDB collection into Supabase. Idempotent; only changed rows are written.
    MongoDB data is never modified or deleted."""
    async with _lock:
        p = await pool()
        async with p.acquire() as c:
            async with c.transaction():
                user_ids = {str(u["_id"]) for u in await mdb.users.find({}, {"_id": 1}).to_list(None)}
                result = {}
                # deletes in child tables first is handled by FK cascade; upsert parents first
                for coll in SPEC:
                    result[SPEC[coll][0]] = await _sync_collection(c, mdb, coll, user_ids)
        status.update(last_sync=datetime.now(timezone.utc).isoformat(), last_error=None, tables=result)
        return result


async def table_counts() -> dict:
    p = await pool()
    tables = [t for t, _ in SPEC.values()]
    sql = "select " + ", ".join(f"(select count(*) from public.{t}) as {t}" for t in tables)
    return dict(await p.fetchrow(sql))


async def sync_loop(mdb):
    first = True
    while True:
        try:
            if first:
                await apply_schema()
            await sync_all(mdb)
            if first:
                log.info("Supabase sync ready: %s", {k: v["rows"] for k, v in status["tables"].items()})
            first = False
        except Exception as e:  # keep the app running if Supabase is unreachable
            status["last_error"] = f"{type(e).__name__}: {str(e)[:200]}"
            log.warning("Supabase sync failed: %s", status["last_error"])
        await asyncio.sleep(SYNC_EVERY_SEC)


# ---------------- Auth (GoTrue) ----------------
def _h(extra: Optional[dict] = None) -> dict:
    return {"apikey": SRK, "Authorization": f"Bearer {SRK}", **(extra or {})}


async def _req(method: str, path: str, **kw) -> httpx.Response:
    try:
        async with httpx.AsyncClient(timeout=15) as c:
            r = await c.request(method, f"{SUPA_URL}{path}", **kw)
    except httpx.HTTPError as e:
        raise Unavailable(str(e))
    if r.status_code >= 500:
        raise Unavailable(f"{r.status_code}")
    return r


async def sign_in(email: str, password: str) -> Optional[str]:
    """Verify a password with Supabase Auth. Returns the Supabase user id, or None if rejected."""
    r = await _req("POST", "/auth/v1/token?grant_type=password", headers=_h({"Content-Type": "application/json"}),
                   json={"email": email, "password": password})
    return r.json().get("user", {}).get("id") if r.status_code == 200 else None


async def create_user(email: str, password: str, name: str, app_user_id: str) -> Optional[str]:
    """Create the Supabase Auth user. If it already exists, resolve its id via the password."""
    r = await _req("POST", "/auth/v1/admin/users", headers=_h({"Content-Type": "application/json"}),
                   json={"email": email, "password": password, "email_confirm": True,
                         "user_metadata": {"name": name}, "app_metadata": {"app_user_id": app_user_id}})
    if r.status_code in (200, 201):
        return r.json().get("id")
    if r.status_code in (400, 422) and ("already" in r.text.lower() or "exists" in r.text.lower()):
        return await sign_in(email, password)
    log.warning("Supabase create user failed: %s", r.status_code)
    return None


async def set_password(auth_id: str, password: str) -> bool:
    r = await _req("PUT", f"/auth/v1/admin/users/{auth_id}", headers=_h({"Content-Type": "application/json"}),
                   json={"password": password})
    return r.status_code == 200


async def update_login(auth_id: str, email: str, password: str) -> bool:
    r = await _req("PUT", f"/auth/v1/admin/users/{auth_id}", headers=_h({"Content-Type": "application/json"}),
                   json={"email": email, "password": password, "email_confirm": True})
    return r.status_code == 200


# ---------------- Storage ----------------
async def upload(path: str, data: bytes, content_type: str):
    r = await _req("POST", f"/storage/v1/object/{PHOTO_BUCKET}/{path}",
                   headers=_h({"Content-Type": content_type, "x-upsert": "false", "cache-control": "0"}), content=data)
    if r.status_code not in (200, 201):
        raise Unavailable(f"upload {r.status_code}")


async def sign_urls(paths: list, expires: int = 3600) -> dict:
    if not paths:
        return {}
    r = await _req("POST", f"/storage/v1/object/sign/{PHOTO_BUCKET}", headers=_h({"Content-Type": "application/json"}),
                   json={"expiresIn": expires, "paths": paths})
    if r.status_code != 200:
        raise Unavailable(f"sign {r.status_code}")
    out = {}
    for x in r.json():
        u = x.get("signedURL")
        if u:
            out[x["path"]] = f"{SUPA_URL}/storage/v1{u}" if u.startswith("/") else u
    return out


async def delete_objects(paths: list):
    if paths:
        await _req("DELETE", f"/storage/v1/object/{PHOTO_BUCKET}", headers=_h({"Content-Type": "application/json"}),
                   json={"prefixes": paths})
