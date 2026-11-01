# Project SELF — PRD

## Original problem statement
Project SELF: a premium, beginner-friendly fitness coaching mobile app. Tagline "A little guidance. A lot of growth." Founder Stefi Simon, Founding Beta. It helps beginners understand their bodies, follow structured training, log workouts, track progress and do weekly reviews until they can coach themselves.

## User choices
- Email/password login with JWT (MongoDB)
- Emergent-managed Resend emails
- Rule-based plans built from curated templates
- Seeded admin and demo accounts
- Design agent's refined dark botanical palette

## Architecture
- Backend (FastAPI + Motor):
  - `server.py`: auth, onboarding/plan, workouts, progress, reviews, lessons, feedback, preferences, admin, seeding
  - `planner.py`: rule-based plan generator
  - `content.py`: 28 exercises and 6 lessons
  - `emails.py`: Resend proxy, guardrail gate and templates
- Frontend (Expo Router):
  - Screens: welcome, login, register, forgot, verify, onboarding, plan-preview
  - 4 tabs: Home, Plan, Progress, Profile
  - Other screens: `workout/[day]`, `exercise/[id]`, review, academy, founder, feedback, settings, admin
  - Shared code: theme in `src/theme.ts`; UI kit in `src/components/ui.tsx`; AuthGate in the root layout

## Implemented (2026-11-01)
- Auth:
  - Register, login, me
  - 6-digit email verification code and 6-digit password reset code, both limited to 5 attempts
  - Welcome email after verification
- Assessment: 8 steps (goal, experience, environment, equipment, days, minutes, limitations, PAR-Q readiness). A "yes" on readiness requires an acknowledgement and caps effort at RPE 6.
- Plans:
  - 2–3 days per week gives full body; 4–5 days gives upper/lower
  - Exercises are swapped for injuries and filtered by available equipment
  - Each plan and each day explains why it was chosen
- Home "My Week": day pills, a hero card for today (or a rest-day card), quick links, founder quote, a reminder to verify email
- Workout tracker: weight and reps steppers, set ticks, RPE per exercise, rest timer, elapsed time, summary sheet, a confirmation before leaving
- Progress: totals, weekly streak, 28-day heatmap, workouts-per-week and volume charts, best lifts, recent sessions
- Weekly review: 4 ratings and 3 written answers, a rule-based insight, an email recap, past reviews
- Other screens: Academy lessons with mark-complete, founder story, beta feedback, settings (preferences and a test reminder email)
- Admin: stats, users and feedback

## Backlog
- P1: Scheduled reminder emails at the user's chosen time (currently only preferences are saved, plus a manual test send)
- P1: Edit or delete logged workouts; exercise swap during a workout
- P2: Exercise demo videos; custom fonts (Satoshi/Geist); user timezone for week boundaries; plan progression (auto-increase load)
