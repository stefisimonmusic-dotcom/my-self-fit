# Helper: creates a TEST_ starter user with onboarding + 1 workout for UI testing (prints email)
import os
import sys
import uuid

import requests

B = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
email = f"test_ui_{uuid.uuid4().hex[:8]}@example.com"
r = requests.post(f"{B}/api/auth/register", json={"email": email, "name": "TEST_UI", "password": "Test@12345"}).json()
h = {"Authorization": f"Bearer {r['token']}"}
if "--no-onboard" not in sys.argv:
    requests.post(f"{B}/api/onboarding", headers=h, json={"goal": "muscle", "experience": "beginner", "environment": "gym",
                                                         "equipment": ["dumbbells"], "days_per_week": 5, "session_minutes": 45}).raise_for_status()
    ex = requests.get(f"{B}/api/exercises", headers=h).json()[0]
    requests.post(f"{B}/api/workouts", headers=h, json={"plan_day_index": 0, "title": "TEST_W", "duration_sec": 600, "exercises": [
        {"exercise_id": ex["id"], "name": ex["name"], "sets": [{"reps": 8, "weight": 20, "completed": True}]}]}).raise_for_status()
with open("/tmp/membership_test_users.txt", "a") as f:
    f.write(email + "\n")
print(email, r["user"]["id"])
