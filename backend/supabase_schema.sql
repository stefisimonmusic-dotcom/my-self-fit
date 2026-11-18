-- Project SELF — Supabase schema (idempotent: safe to run many times).
-- The backend applies this automatically on startup. You can also paste it into
-- Supabase Dashboard → SQL Editor → Run.
-- Ids are the original MongoDB ids (text), so every row can be traced back to its source.
-- Full source documents are kept in `data` (jsonb); key fields are typed columns for querying.

create table if not exists public.profiles (
  id text primary key,
  auth_user_id uuid unique references auth.users(id) on delete set null,
  email text not null unique,
  name text,
  role text not null default 'user',
  verified boolean not null default false,
  onboarded boolean not null default false,
  created_at timestamptz,
  data jsonb not null default '{}'::jsonb,
  row_hash text,
  synced_at timestamptz not null default now()
);

create table if not exists public.fitness_profiles (
  id text primary key,
  user_id text not null unique references public.profiles(id) on delete cascade,
  age int, dob date, gender text,
  height_cm numeric, weight_kg numeric, goal_weight_kg numeric,
  primary_goal text, experience text, environment text,
  updated_at timestamptz,
  data jsonb not null default '{}'::jsonb, row_hash text, synced_at timestamptz not null default now()
);

create table if not exists public.plans (
  id text primary key,
  user_id text not null references public.profiles(id) on delete cascade,
  name text, goal text, days_per_week int, active boolean, created_at timestamptz,
  data jsonb not null default '{}'::jsonb, row_hash text, synced_at timestamptz not null default now()
);

create table if not exists public.workouts (
  id text primary key,
  user_id text not null references public.profiles(id) on delete cascade,
  title text, duration_sec int, total_sets int, total_reps int, volume numeric, avg_rpe numeric,
  completed_at timestamptz,
  data jsonb not null default '{}'::jsonb, row_hash text, synced_at timestamptz not null default now()
);

create table if not exists public.weekly_reviews (
  id text primary key,
  user_id text not null references public.profiles(id) on delete cascade,
  week_start date, energy int, sleep int, stress int, confidence int,
  sessions_done int, sessions_planned int, created_at timestamptz,
  data jsonb not null default '{}'::jsonb, row_hash text, synced_at timestamptz not null default now()
);

create table if not exists public.feedback (
  id text primary key,
  user_id text not null references public.profiles(id) on delete cascade,
  rating int, category text, message text, created_at timestamptz,
  data jsonb not null default '{}'::jsonb, row_hash text, synced_at timestamptz not null default now()
);

create table if not exists public.measurements (
  id text primary key,
  user_id text not null references public.profiles(id) on delete cascade,
  date date, weight_kg numeric, waist_cm numeric, hip_cm numeric, chest_cm numeric, arm_cm numeric, thigh_cm numeric,
  created_at timestamptz,
  data jsonb not null default '{}'::jsonb, row_hash text, synced_at timestamptz not null default now()
);

create table if not exists public.progress_photos (
  id text primary key,
  user_id text not null references public.profiles(id) on delete cascade,
  date date, angle text, storage_path text not null, created_at timestamptz,
  data jsonb not null default '{}'::jsonb, row_hash text, synced_at timestamptz not null default now()
);

create table if not exists public.nutrition_profiles (
  id text primary key,
  user_id text not null unique references public.profiles(id) on delete cascade,
  goal text, activity_level text, meals_per_day int, updated_at timestamptz,
  data jsonb not null default '{}'::jsonb, row_hash text, synced_at timestamptz not null default now()
);

create table if not exists public.nutrition_calcs (
  id text primary key,
  user_id text not null references public.profiles(id) on delete cascade,
  bmr int, tdee int, calorie_target int, protein_g int, goal text, created_at timestamptz,
  data jsonb not null default '{}'::jsonb, row_hash text, synced_at timestamptz not null default now()
);

create table if not exists public.foods (
  id text primary key,
  owner_id text references public.profiles(id) on delete cascade,  -- null = shared food database
  name text, brand text, category text, source text,
  kcal numeric, protein numeric, carbs numeric, fat numeric, fibre numeric,
  data jsonb not null default '{}'::jsonb, row_hash text, synced_at timestamptz not null default now()
);

create table if not exists public.food_entries (
  id text primary key,
  user_id text not null references public.profiles(id) on delete cascade,
  date date, meal text, name text, grams numeric,
  kcal numeric, protein numeric, carbs numeric, fat numeric, created_at timestamptz,
  data jsonb not null default '{}'::jsonb, row_hash text, synced_at timestamptz not null default now()
);

create table if not exists public.water_logs (
  id text primary key,
  user_id text not null references public.profiles(id) on delete cascade,
  date date, ml int, created_at timestamptz,
  data jsonb not null default '{}'::jsonb, row_hash text, synced_at timestamptz not null default now()
);

create table if not exists public.meal_plans (
  id text primary key,
  user_id text not null references public.profiles(id) on delete cascade,
  date date,
  data jsonb not null default '{}'::jsonb, row_hash text, synced_at timestamptz not null default now()
);

-- Subscriptions (structure only — no payments are taken yet)
create table if not exists public.subscription_plans (
  id text primary key,
  name text not null,
  description text,
  price_cents int not null default 0,
  currency text not null default 'USD',
  billing_interval text not null default 'month' check (billing_interval in ('month', 'year', 'lifetime')),
  features jsonb not null default '[]'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.user_entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references public.profiles(id) on delete cascade,
  plan_id text not null references public.subscription_plans(id),
  status text not null default 'active' check (status in ('trialing', 'active', 'past_due', 'cancelled', 'expired')),
  provider text,
  provider_ref text,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_at timestamptz not null default now()
);

insert into public.subscription_plans (id, name, description, price_cents, billing_interval, features)
values ('free', 'Free', 'Core training, body and nutrition tracking', 0, 'lifetime',
        '["workout_plans", "body_profile", "food_diary"]'::jsonb)
on conflict (id) do nothing;

-- Indexes
create index if not exists workouts_user_idx on public.workouts (user_id, completed_at desc);
create index if not exists measurements_user_idx on public.measurements (user_id, date);
create index if not exists food_entries_user_idx on public.food_entries (user_id, date);
create index if not exists water_logs_user_idx on public.water_logs (user_id, date);
create index if not exists plans_user_idx on public.plans (user_id, active);
create index if not exists photos_user_idx on public.progress_photos (user_id, date);
create index if not exists entitlements_user_idx on public.user_entitlements (user_id, status);

-- Helper: the app user id (profiles.id) of the signed-in Supabase user
create or replace function public.current_profile_id() returns text
language sql stable security definer set search_path = public as $$
  select id from public.profiles where auth_user_id = auth.uid()
$$;

-- Row Level Security: every table is locked down. Signed-in users may only READ their own rows.
-- All writes go through the Project SELF backend (server key), never directly from the app.
do $$
declare t text;
begin
  foreach t in array array['profiles','fitness_profiles','plans','workouts','weekly_reviews','feedback',
    'measurements','progress_photos','nutrition_profiles','nutrition_calcs','foods','food_entries',
    'water_logs','meal_plans','subscription_plans','user_entitlements']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "read own rows" on public.%I', t);
  end loop;

  create policy "read own rows" on public.profiles for select to authenticated using (auth_user_id = auth.uid());
  create policy "read own rows" on public.foods for select to authenticated using (owner_id is null or owner_id = public.current_profile_id());
  create policy "read own rows" on public.subscription_plans for select to authenticated using (active);

  foreach t in array array['fitness_profiles','plans','workouts','weekly_reviews','feedback','measurements',
    'progress_photos','nutrition_profiles','nutrition_calcs','food_entries','water_logs','meal_plans','user_entitlements']
  loop
    execute format('create policy "read own rows" on public.%I for select to authenticated using (user_id = public.current_profile_id())', t);
  end loop;
end $$;

-- Private photo storage: each user may only read files inside their own folder.
insert into storage.buckets (id, name, public) values ('progress-photos', 'progress-photos', false)
on conflict (id) do update set public = false;

do $$
begin
  drop policy if exists "progress photos: read own" on storage.objects;
  create policy "progress photos: read own" on storage.objects for select to authenticated
    using (bucket_id = 'progress-photos' and (storage.foldername(name))[1] = public.current_profile_id());
exception when insufficient_privilege then
  raise notice 'Skipped storage policy (not permitted for this role); bucket stays private.';
end $$;
