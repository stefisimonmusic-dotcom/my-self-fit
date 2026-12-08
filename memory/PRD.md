# Project SELF — PRD

## Original problem statement
Premium beginner-friendly fitness coaching app ("A little guidance. A lot of growth.", founder Stefi Simon, Founding Beta).
- Extended with a complete fitness profile, body profile and measurements (request 2)
- Extended with a nutrition system: TDEE, macros, diet, food tracking, meal plans and analytics (request 3)

## Architecture
- Backend: FastAPI + Motor
  - `server.py` — auth, plans, workouts, reviews, lessons, admin, fitness profile and measurements
  - `nutrition.py` — calculations, food DB, diary, water, recipes, meal plans, analytics, assistant, admin foods
  - `food_data.py` — 86 curated foods and 39 meal templates
  - `planner.py`, `content.py` (lessons, including 5 nutrition lessons), `emails.py`
- MongoDB collections: users, plans, workouts, reviews, feedback, fitness_profiles, measurements, nutrition_profiles, nutrition_calcs (history), foods (curated, admin, custom and recipes via owner_id), food_entries, water_logs, meal_plans.
- Frontend (Expo Router):
  - Tabs: Home, Plan, Nutrition, Progress
  - `/profile` opens from the Home avatar
  - Screens: `/fitness-profile`, `/body-profile`, `/measurement`, `/nutrition/{setup,targets,add,food-form,recipe,meal-plan,analytics,assistant}`

## Implemented
- 2026-11-01: core app (auth, onboarding, plans, workout tracker, progress, review, academy, founder, feedback, settings, admin, emails)
- 2026-11-11: fitness profile with units; body profile with SVG silhouettes (front/side/back; female/male/neutral); goal cards; measurements with charts, edit and delete; Home and Progress cards
- 2026-11-11: nutrition setup and Mifflin-St Jeor BMR/TDEE with an equation range option; goal calories, macros, fibre and water; timeline range with milestones and observed rate; calculation history; safety restrictions (under 18, pregnancy, eating-disorder concern, diabetes/kidney)
- 2026-11-11: food diary (6 meals); search; units g, ml, cup, tbsp, tsp and servings; edit and delete entries; copy a meal or yesterday; favourites, recent and frequent; custom foods; recipe builder; water tracker; meal plans that respect diet and allergies (replace, ±10%, regenerate, log, protein boost); analytics for 7, 30 and 90 days; rule-based Ask SELF assistant; admin food CRUD

## Not implemented / limitations
- Barcode scanning (no product database connected; the button is labelled "planned")
- Progress photos (needs object storage)
- Saved favourite meals and custom meal-plan templates
- Measurement compare-two-dates view
- AI (LLM) assistant — the current assistant is rule-based
- Scheduled reminder emails
- Meal-plan calories vary about ±10% from the target

## Backlog
- P1: barcode scanning via Open Food Facts, progress photos, saved meals, LLM assistant
- P2: compare dates, admin meal templates, scheduled reminders

## Supabase (Iteration 5 — DONE)
- Postgres reached via IPv4 pooler (SUPABASE_DB_POOLER_HOST=aws-0-ap-south-1); DB URL password had leftover [brackets], parser strips them.
- `backend/supabase_schema.sql` (auto-applied on startup, idempotent): 14 mirror tables (typed cols + data jsonb), subscription_plans + user_entitlements (structure only, 'free' plan seeded), RLS on all tables (users read own rows only), private `progress-photos` bucket + storage read-own policy.
- `backend/supa.py`: MongoDB -> Supabase sync every 60s (changed rows only, mirrors deletes, Mongo never modified; secrets like password_hash excluded). Admin: GET /api/admin/supabase, POST /api/admin/supabase/sync.
- Auth: Supabase Auth verifies passwords; existing users linked on first login (same password); register/reset sync to Supabase; bcrypt kept as backup if Supabase unreachable. App still uses its own JWT.
- Progress photos: POST/GET/DELETE /api/progress-photos, signed URLs 1h; UI card in Body Profile (camera + upload, angle chips, viewer, delete).
- MongoDB remains the live store the app reads from.
- Verified (fork 2): all 14 collections match Mongo row-for-row and field-for-field; RLS on 16/16 tables tested with a real user session; cross-device persistence verified; 19 leftover test logins removed from Supabase Auth. 3 real users (stefisimonmusic@, hitesh.rawat@, projectselfinfor@) not yet linked to Supabase Auth - they link on next login.

## SELF Pro membership + Razorpay (Iterations 6-7)
- backend/billing.py: Starter/Pro entitlements (subscription via Razorpay API status, complimentary grants, admin role). PRO statuses: authenticated/active/pending; cancelled keeps Pro until current_end; halted/expired/completed -> Starter.
- Endpoints: /api/billing/plans|me|subscribe|verify|cancel, /api/razorpay/webhook (HMAC, event-id idempotency), admin: /api/admin/billing/summary|users|grant|revoke-grants/{id}|audit|config.
- Gating: nutrition router + reviews use pro_user (402); lessons: first of each category free (FREE_LESSONS); /progress locked analytics; Starter plan = 3-day general plan (tier field on plans, regenerated on tier change).
- Launch grant: 5 pre-existing users got 30-day complimentary Pro (migration launch_pro_grant_v1, audited).
- Keys: env RAZORPAY_KEY_ID/SECRET (live, needs PAYMENTS_LIVE_APPROVED=true) or RAZORPAY_TEST_KEY_ID/SECRET, or admin in-app Payment settings (test keys only, validated, Fernet-encrypted in app_settings). Test plans auto-created in Razorpay test mode by name; live requires RAZORPAY_PLAN_MONTHLY_ID/ANNUAL_ID (never created).
- Frontend: app/membership.tsx, src/membership.ts, ProGate/UpgradeCard, nutrition/_layout gate, AdminMembers + PaymentSettings.
- BLOCKER: no Razorpay test keys saved yet (Emergent key card would not submit). Real checkout untested.

## Admin dashboard + beta (Iteration 8)
- Admin tabs: overview (community + membership stats), members (search/filter, grant/revoke), payments (verified payments, subscriptions, refunds), settings (test keys form, test connection, live switch: founder ADMIN_EMAIL only, typed ENABLE LIVE, requires live keys+plans+webhook secret+a verified test payment), beta, audit.
- Test/Live separation: test creds = RAZORPAY_TEST_KEY_ID/SECRET env or admin form (encrypted); live creds = RAZORPAY_KEY_ID rzp_live_ env only; webhook secrets: RAZORPAY_WEBHOOK_SECRET (live), RAZORPAY_TEST_WEBHOOK_SECRET or admin form (test). Webhook verifies raw body vs either secret. Refunds: refund.* events update payment status/refunded_amount.
- beta.py: invite-only sign-up ON by default (app_settings beta), beta_invites with optional complimentary Pro days.

## Trial + paid access (Iterations 11-12) — Dec 2026
- No permanent free tier: fitness endpoints use pro_user (402); frontend AuthGate PRO_ROUTES + index redirect non-entitled users to /membership.
- trial.py: /api/trial/apply (public), /trial/invite/{token}, /trial/activate (verified email match, 168h pro_grant reason "7-day free trial"), admin /api/admin/trials (+settings max_places, approve/reject/resend/revoke/extend). Invite link base = PUBLIC_APP_URL env (set to preview URL; must be updated to production web URL).
- Pages: app/trial/index.tsx (Link A), app/trial/activate.tsx, app/join.tsx (Link B). Admin Trials tab. REDIRECT_KEY in src/navigation.ts.
- Invite-only beta sign-up switched OFF (paid link open). Approved trial emails can always register.
- Supabase reconnected 2026-12-06 (temporary DNS/pooler outage); auth, storage, sync verified.
- BLOCKER: Emergent mobile deployment has no public web URL; user is asking Emergent support to enable web hosting for this project. Not published yet. Live Razorpay not configured.
- Trial-ending email (Dec 2026): trial.py reminder_loop (every 15 min) emails active trial members once when ≤24h remain (emails.tpl_trial_ending, link PUBLIC_APP_URL/membership). Atomic claim via ending_email_sent_at; released on send failure; skipped if user has an active subscription; reset on admin extend. Admin Trials shows reminder status.

## Beginner onboarding (Iteration 13) — Dec 2026
- Flow: /welcome → /auth/email → /auth/code (email OTP, passwordless; existing members can still use password at /login) → /onboarding (14 steps incl. body, activity, diet, meals, health, PAR-Q; draft saved via /api/onboarding/draft) → /preview/workout → /preview/nutrition → /preview/journey → /membership.
- Password sign-up retired (/api/auth/register 410, /register redirects). Admin trial applications retired (/api/trial/apply 410, /trial redirects); old invites still activate.
- POST /api/onboarding no longer needs Pro (verified only); always builds the personalised plan; writes fitness_profiles + nutrition_profiles; GET /api/onboarding/preview (non-pro sees 3 exercises/day). journey_seen user flag.
- Intro trial: Razorpay subscription start_at = now+7d (₹5 refundable auth), one per person (db.intro_trials unique user_id/email; earlier paid subscribers / old trial grantees not eligible; complimentary grants don't use it). Cancel during trial keeps Pro until trial end, no charge. GET /api/billing/offer. Admin Test-Mode QA trial length (Admin → Payments).
- Email/checkout send failures return 503 (preview gateway masks 502).

## Iteration 14 — Dec 2026
- Founder transfer: Admin → Settings → Founder account; if the new email already has a member account, a code goes there and confirming moves admin+founder to it (data kept), cancels the old admin account's open subscriptions, closes the old account (email retired, sign-in + old tokens disabled), and blocks the old email. PENDING: owner to move admin to stefisimonmusic@gmail.com herself.
- Complimentary Pro grants do NOT use up the intro trial (owner decision).
- Intro-trial reminder: billing.send_trial_reminders (every 5 min) emails plan, price and exact first charge date when ≤24h of trial remain.
- First charge grace: trial ended + not yet charged → Pro for 24h after charge_at, then locks; membership shows "first payment being processed".
- Razorpay TEST mode never auto-charges future-dated subscriptions: use Dashboard → Subscriptions → "Charge this now" (within 3 days). QA test sub: sub_U9ZTYXdhSvuTMB (user delivered+trialqa1e675d0c@resend.dev).
- QA trial result (sub_U9ZTYXdhSvuTMB): first ₹399 captured via Dashboard charge (pay_U9aEvSTtBBWiC9, inv_U9aEtrhkBITjUQ); 2nd manual press failed "Mandate debit not as per frequency" (pay_U9aGK1KOKOi5xe). subscription.activated + subscription.charged webhooks processed. Next charge 2027-01-08 00:00 IST.
- payment.* webhooks now resolve the subscription via invoice_id → sync + record; renews_at uses next_charge() (first future of charge_at/current_start/current_end).
