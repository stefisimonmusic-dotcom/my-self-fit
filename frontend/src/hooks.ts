import { useQuery } from "@tanstack/react-query";

import { api, Plan } from "@/src/api";

export function usePlan() {
  return useQuery({ queryKey: ["plan"], queryFn: () => api<Plan>("/plan/current"), retry: false });
}

export function useProgress() {
  return useQuery({ queryKey: ["progress"], queryFn: () => api<any>("/progress") });
}

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function formatDuration(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
