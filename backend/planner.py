"""Deterministic rule-based plan generation."""
from content import EXERCISES, EX_BY_ID

WEEKDAY_MAP = {2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 4, 5]}
WEEKDAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

DAY_TEMPLATES = {
    "full_a": ("Full Body A", "Squat · Push · Pull · Core", ["squat", "push_h", "pull_h", "hinge", "core", "arms"]),
    "full_b": ("Full Body B", "Hinge · Press · Row · Core", ["hinge", "push_v", "pull_v", "lunge", "core", "arms"]),
    "full_c": ("Full Body C", "Legs · Push · Pull · Stability", ["lunge", "push_h", "pull_h", "squat", "core", "arms"]),
    "upper": ("Upper Body", "Push · Pull · Shoulders", ["push_h", "pull_h", "push_v", "pull_v", "arms", "core"]),
    "lower": ("Lower Body", "Squat · Hinge · Single-leg", ["squat", "hinge", "lunge", "core", "hinge", "core"]),
}
SPLITS = {2: ["full_a", "full_b"], 3: ["full_a", "full_b", "full_c"], 4: ["upper", "lower", "upper", "lower"], 5: ["upper", "lower", "full_a", "upper", "lower"]}

GOAL_SCHEME = {
    "strength": {"sets": 4, "reps": "5-8", "rest": 120, "label": "build strength"},
    "muscle": {"sets": 3, "reps": "8-12", "rest": 90, "label": "build muscle"},
    "fat_loss": {"sets": 3, "reps": "10-15", "rest": 60, "label": "lose fat and feel fitter"},
    "general": {"sets": 3, "reps": "10-12", "rest": 75, "label": "improve overall fitness"},
    "endurance": {"sets": 3, "reps": "12-15", "rest": 45, "label": "build endurance"},
    "athletic": {"sets": 3, "reps": "6-10", "rest": 90, "label": "improve athletic performance"},
    "confidence": {"sets": 2, "reps": "10-12", "rest": 75, "label": "build confidence with training"},
}
EXP_LEVEL = {"new": 1, "some": 2, "experienced": 3}
COUNT_BY_DURATION = {20: 3, 30: 4, 45: 5, 60: 6}


def _pick(pattern, equipment, max_level, avoid_flags, used):
    candidates = [e for e in EXERCISES if e["pattern"] == pattern
                  and all(q in equipment for q in e["equipment"])
                  and e["level"] <= max_level
                  and not (set(e["flags"]) & avoid_flags)]
    fresh = [e for e in candidates if e["id"] not in used] or candidates
    if not fresh:
        return None
    fresh.sort(key=lambda e: -e["level"])  # hardest allowed first
    return fresh[0]


def generate_plan(a: dict) -> dict:
    days = max(2, min(5, int(a.get("days_per_week", 3))))
    duration = int(a.get("session_minutes", 45))
    goal = a.get("goal", "general")
    exp = a.get("experience", "new")
    env = a.get("environment", "home")
    equipment = set(a.get("equipment", [])) | {"bodyweight"}
    if env == "gym":
        equipment |= {"dumbbells", "machines", "bench", "barbell", "bands", "kettlebell"}
    injuries = set(a.get("limitations", [])) - {"none"}
    safety_flag = bool(a.get("safety_flag"))

    scheme = dict(GOAL_SCHEME.get(goal, GOAL_SCHEME["general"]))
    max_level = EXP_LEVEL.get(exp, 1)
    if exp == "new":
        scheme["sets"] = max(2, scheme["sets"] - 1)
        if goal == "strength":
            scheme["reps"] = "6-10"
    rpe = 7 if exp != "experienced" else 8
    if safety_flag:
        rpe = 6
        max_level = 1
    count = COUNT_BY_DURATION.get(duration, 5)

    plan_days = []
    for i, key in enumerate(SPLITS[days]):
        title, focus, patterns = DAY_TEMPLATES[key]
        used, exs = set(), []
        for p in patterns:
            if len(exs) >= count:
                break
            ex = _pick(p, equipment, max_level, injuries, used)
            if not ex or ex["id"] in used:
                continue
            used.add(ex["id"])
            core = ex["pattern"] in ("core", "arms")
            exs.append({
                "exercise_id": ex["id"], "name": ex["name"], "pattern": ex["pattern"],
                "sets": scheme["sets"] if not core else 2,
                "reps": ("30s hold" if ex["id"] == "plank" else ("10-12" if core else scheme["reps"])),
                "rest_sec": 60 if core else scheme["rest"], "rpe_target": rpe,
            })
        plan_days.append({
            "index": i, "weekday": WEEKDAY_MAP[days][i], "weekday_name": WEEKDAY_NAMES[WEEKDAY_MAP[days][i]],
            "title": title, "focus": focus, "duration_min": duration, "exercises": exs,
            "why": _day_why(key, scheme, rpe),
        })

    return {
        "name": f"{days}-Day {'Full Body' if days <= 3 else 'Upper/Lower'} Foundation",
        "days_per_week": days, "goal": goal, "experience": exp, "environment": env,
        "safety_flag": safety_flag, "days": plan_days,
        "why": _plan_why(days, scheme, exp, env, injuries, safety_flag, duration),
    }


def _day_why(key, scheme, rpe):
    base = {
        "full_a": "Trains every major movement so each muscle gets practice twice or more per week.",
        "full_b": "Balances yesterday's patterns with hinges and vertical pressing for well-rounded strength.",
        "full_c": "Single-leg work improves balance and fixes left/right differences.",
        "upper": "Pairs pushing with pulling so your shoulders stay balanced and healthy.",
        "lower": "Builds the legs and glutes — the biggest muscles, and the biggest return for your effort.",
    }[key]
    return f"{base} Work in the {scheme['reps']} range at about RPE {rpe} — challenging, with ~2-3 reps left."


def _plan_why(days, scheme, exp, env, injuries, safety_flag, duration):
    parts = [f"You told us you want to {scheme['label']} and can train {days} days a week for about {duration} minutes."]
    if days <= 3:
        parts.append("Full-body sessions are the most efficient structure at this frequency — every muscle is trained multiple times per week.")
    else:
        parts.append("An upper/lower split lets you train more often while giving each area 48+ hours to recover.")
    if exp == "new":
        parts.append("Because you're new, we start with fewer sets and simpler movements so you can master form first.")
    parts.append(f"Exercises match your {'gym' if env == 'gym' else 'home'} setup.")
    if injuries:
        parts.append(f"Movements that commonly aggravate {', '.join(sorted(injuries))} issues were swapped for gentler alternatives.")
    if safety_flag:
        parts.append("Based on your readiness answers, intensity is capped at a comfortable level. Please check with a healthcare professional before progressing.")
    return " ".join(parts)


def exercise_public(ex_id):
    return EX_BY_ID.get(ex_id)
