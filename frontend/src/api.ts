import { storage } from "@/src/utils/storage";

export const TOKEN_KEY = "auth_token";
const BASE = `${process.env.EXPO_PUBLIC_BACKEND_URL}/api`;

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = await storage.secureGet(TOKEN_KEY, "");
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method: opts.method ?? "GET",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError("You seem to be offline. Check your connection and try again.", 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = (data as any)?.detail;
    const msg = typeof d === "string" ? d : Array.isArray(d) ? d.map((x: any) => x.msg).join(", ") : "Something went wrong";
    throw new ApiError(msg, res.status);
  }
  return data as T;
}

export type User = {
  id: string;
  email: string;
  name: string;
  role: "user" | "admin";
  verified: boolean;
  onboarded: boolean;
  journey_seen?: boolean;
  assessment?: any;
  preferences: { workout_reminders: boolean; weekly_review_email: boolean; reminder_time: string };
  lessons_completed: string[];
};

export type PlanExercise = {
  exercise_id: string;
  name: string;
  pattern: string;
  sets: number;
  reps: string;
  rest_sec: number;
  rpe_target: number;
};

export type PlanDay = {
  index: number;
  weekday: number;
  weekday_name: string;
  title: string;
  focus: string;
  why: string;
  duration_min: number;
  exercises: PlanExercise[];
  completed_this_week?: boolean;
};

export type Plan = {
  id: string;
  name: string;
  days_per_week: number;
  goal: string;
  safety_flag: boolean;
  why: string;
  days: PlanDay[];
  week_start: string;
  today_weekday: number;
  sessions_done: number;
};
