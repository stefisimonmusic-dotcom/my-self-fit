import { useQuery } from "@tanstack/react-query";

import { api } from "@/src/api";

export type PreviewDay = {
  index: number;
  weekday_name: string;
  title: string;
  focus: string;
  duration_min: number;
  exercise_count: number;
  exercises: { exercise_id: string; name: string; sets: number; reps: string; rest_sec: number }[];
};

export type Preview = {
  is_pro: boolean;
  workout: {
    name: string;
    why: string;
    days_per_week: number;
    goal: string;
    experience: string;
    environment: string;
    safety_flag: boolean;
    session_minutes: number | null;
    days: PreviewDay[];
  };
  nutrition: {
    targets: any;
    meal_plan: { meals: { slot: string; name: string; items: { name: string; grams: number }[]; totals: { kcal: number; protein: number } }[] } | null;
    profile: { diet_types: string[]; allergies: string[]; meals_per_day: number; goal: string; activity_level: string } | null;
  };
};

export const usePreview = () => useQuery({ queryKey: ["onboarding-preview"], queryFn: () => api<Preview>("/onboarding/preview"), retry: false });
