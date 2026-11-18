import { useQuery } from "@tanstack/react-query";

import { api } from "@/src/api";
import { IconName } from "@/src/components/ui";

export type Illustration = "female" | "male" | "neutral";

export type FitnessProfile = {
  exists: boolean;
  age: number | null;
  dob: string | null;
  age_display: number | null;
  gender: string | null;
  height_cm: number | null;
  height_unit: "cm" | "ft";
  weight_kg: number | null;
  weight_unit: "kg" | "lbs";
  goal_weight_kg: number | null;
  primary_goal: string | null;
  secondary_goal: string | null;
  experience: string | null;
  environment: string | null;
  equipment: string[];
  days_per_week: number | null;
  session_minutes: number | null;
  illustration: Illustration;
  updated_at: string;
};

export type Measurement = {
  id: string;
  date: string;
  weight_kg: number | null;
  waist_cm: number | null;
  hip_cm: number | null;
  chest_cm: number | null;
  arm_cm: number | null;
  thigh_cm: number | null;
};

export const useFitnessProfile = () => useQuery({ queryKey: ["fitness-profile"], queryFn: () => api<FitnessProfile>("/fitness-profile") });
export const useMeasurements = () => useQuery({ queryKey: ["measurements"], queryFn: () => api<Measurement[]>("/measurements") });

export const GOAL_META: Record<string, { label: string; desc: string; icon: IconName }> = {
  fat_loss: { label: "Fat loss", desc: "Higher reps, shorter rests, steady habits", icon: "flame-outline" },
  muscle: { label: "Muscle building", desc: "Moderate reps with gradual overload", icon: "body-outline" },
  strength: { label: "Strength development", desc: "Lower reps, longer rests, heavier lifts", icon: "barbell-outline" },
  general: { label: "General fitness", desc: "Move better and feel more energetic", icon: "leaf-outline" },
  endurance: { label: "Endurance", desc: "Higher reps and short rests for stamina", icon: "pulse-outline" },
  athletic: { label: "Athletic performance", desc: "Power, strength and control for sport", icon: "flash-outline" },
  confidence: { label: "Training confidence", desc: "Learn the basics without pressure", icon: "happy-outline" },
};
export const GOAL_KEYS = ["fat_loss", "muscle", "strength", "general", "endurance", "athletic"];

export const EXPERIENCE_LABEL: Record<string, string> = { new: "Brand new", some: "Some experience", experienced: "Experienced" };
export const GENDER_LABEL: Record<string, string> = { female: "Female", male: "Male", non_binary: "Non-binary", prefer_not: "Prefer not to say", self_describe: "Self-describe" };
export const EQUIPMENT_LABEL: Record<string, string> = { dumbbells: "Dumbbells", bands: "Bands", kettlebell: "Kettlebell", bench: "Bench" };

export const MEASURE_FIELDS: { key: keyof Measurement; label: string; kind: "weight" | "length" }[] = [
  { key: "weight_kg", label: "Weight", kind: "weight" },
  { key: "waist_cm", label: "Waist", kind: "length" },
  { key: "hip_cm", label: "Hips", kind: "length" },
  { key: "chest_cm", label: "Chest", kind: "length" },
  { key: "arm_cm", label: "Arm", kind: "length" },
  { key: "thigh_cm", label: "Thigh", kind: "length" },
];

const trim = (n: number) => String(Math.round(n * 10) / 10);

export const KG_PER_LB = 0.45359237;
export const kgTo = (kg: number, unit: string) => (unit === "lbs" ? kg / KG_PER_LB : kg);
export const toKg = (v: number, unit: string) => (unit === "lbs" ? v * KG_PER_LB : v);
export const cmTo = (cm: number, heightUnit: string) => (heightUnit === "ft" ? cm / 2.54 : cm);
export const toCm = (v: number, heightUnit: string) => (heightUnit === "ft" ? v * 2.54 : v);
export const lengthUnit = (heightUnit: string) => (heightUnit === "ft" ? "in" : "cm");

export function cmToFtIn(cm: number) {
  const total = Math.round(cm / 2.54);
  return { ft: Math.floor(total / 12), inch: total % 12 };
}

export function formatHeight(cm: number | null, unit: string) {
  if (!cm) return "—";
  if (unit === "ft") {
    const { ft, inch } = cmToFtIn(cm);
    return `${ft}′ ${inch}″`;
  }
  return `${Math.round(cm)} cm`;
}

export const formatWeight = (kg: number | null | undefined, unit: string) => (kg == null ? "—" : `${trim(kgTo(kg, unit))} ${unit}`);
export const formatLength = (cm: number | null | undefined, heightUnit: string) => (cm == null ? "—" : `${trim(cmTo(cm, heightUnit))} ${lengthUnit(heightUnit)}`);

export function formatDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export function todayParts() {
  const t = new Date();
  return { d: String(t.getDate()).padStart(2, "0"), m: String(t.getMonth() + 1).padStart(2, "0"), y: String(t.getFullYear()) };
}

/** Returns YYYY-MM-DD for a real calendar date, otherwise null. */
export function toIsoDate(d: string, m: string, y: string): string | null {
  const dd = Number(d), mm = Number(m), yy = Number(y);
  if (!dd || !mm || y.length !== 4) return null;
  const dt = new Date(yy, mm - 1, dd);
  if (dt.getFullYear() !== yy || dt.getMonth() !== mm - 1 || dt.getDate() !== dd) return null;
  return `${yy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

export const parseNum = (s: string) => {
  const n = parseFloat(s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
