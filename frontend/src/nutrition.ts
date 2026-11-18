import { useQuery } from "@tanstack/react-query";

import { api } from "@/src/api";

export type Food = {
  id: string; name: string; brand?: string | null; category: string; state: string;
  kcal: number; protein: number; carbs: number; fat: number; fibre: number;
  diet: string; allergens: string[]; servings: { label: string; g: number }[]; density: number | null;
  source: string; owner_id: string | null; favourite?: boolean; fits_preferences?: boolean;
  ingredients?: { food_id: string; name: string; quantity: number; unit: string; grams: number; kcal: number }[];
  recipe_servings?: number;
};
export type Entry = { id: string; date: string; meal: string; food_id: string; name: string; quantity: number; unit: string; unit_label: string; grams: number; kcal: number; protein: number; carbs: number; fat: number; fibre: number };
export type Totals = { kcal: number; protein: number; carbs: number; fat: number; fibre: number };

export const MEAL_LABEL: Record<string, string> = {
  breakfast: "Breakfast", morning_snack: "Morning snack", lunch: "Lunch", evening_snack: "Evening snack", dinner: "Dinner", other: "Other",
};
export const MEALS = Object.keys(MEAL_LABEL);

export const isoDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const shiftDay = (iso: string, n: number) => {
  const [y, m, d] = iso.split("-").map(Number);
  return isoDay(new Date(y, m - 1, d + n));
};

export const useDiary = (date: string) => useQuery({ queryKey: ["diary", date], queryFn: () => api<any>(`/nutrition/diary?date=${date}`) });
export const useTargets = () => useQuery({ queryKey: ["targets"], queryFn: () => api<any>("/nutrition/targets") });
export const useNutritionProfile = () => useQuery({ queryKey: ["nutrition-profile"], queryFn: () => api<any>("/nutrition/profile") });

export function unitOptions(f: Food) {
  const out = [{ unit: "g", label: "grams", g: 1 }];
  if (f.density) out.push({ unit: "ml", label: "ml", g: f.density }, { unit: "cup", label: "cup (240 ml)", g: 240 * f.density }, { unit: "tbsp", label: "tbsp", g: 15 * f.density }, { unit: "tsp", label: "tsp", g: 5 * f.density });
  f.servings.forEach((s, i) => out.push({ unit: `srv${i}`, label: `${s.label} (${s.g} g)`, g: s.g }));
  return out;
}

export function calc(f: Food, grams: number): Totals {
  const k = grams / 100;
  const r = (n: number) => Math.round(n * 10) / 10;
  return { kcal: Math.round(f.kcal * k), protein: r(f.protein * k), carbs: r(f.carbs * k), fat: r(f.fat * k), fibre: r((f.fibre ?? 0) * k) };
}

export const NUTRITION_KEYS = [["diary"], ["targets"], ["nutrition-profile"], ["meal-plan"], ["foods-quick"], ["analytics"]];
