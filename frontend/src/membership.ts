import { useQuery } from "@tanstack/react-query";
import { Platform } from "react-native";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { queryClient } from "@/src/query-client";

export type Membership = {
  tier: "starter" | "pro";
  is_pro: boolean;
  source: "subscription" | "complimentary" | "admin" | null;
  plan: "monthly" | "annual" | null;
  status: string | null;
  last_status: string | null;
  renews_at: string | null;
  ends_at: string | null;
  cancel_at_cycle_end: boolean;
  in_trial?: boolean;
  first_charge_pending?: boolean;
  trial_ends_at?: string | null;
  grant: { starts_at: string; ends_at: string; reason: string } | null;
  history: { id: string; plan: string; status: string; created_at: string; current_end: string | null }[];
  payments: { id: string; amount: number; status: string; plan: string; created_at: string }[];
};

export type BillingPlans = {
  mode: "test" | "live" | "unconfigured";
  checkout_available: boolean;
  unavailable_reason: string | null;
  plans: { id: "monthly" | "annual"; name: string; price_label: string; per: string; billing: string; amount: number }[];
  starter_features: string[];
  pro_features: string[];
  terms: string[];
};

export const useMembership = () => {
  const { user } = useAuth();
  return useQuery({ queryKey: ["membership"], queryFn: () => api<Membership>("/billing/me"), enabled: !!user, staleTime: 30_000 });
};

export const useBillingPlans = () => useQuery({ queryKey: ["billing-plans"], queryFn: () => api<BillingPlans>("/billing/plans") });

export type Offer = {
  mode: string;
  trial_eligible: boolean;
  trial_hours: number;
  trial_shortened_for_qa: boolean;
  plans: { id: "monthly" | "annual"; first_charge_at: string; price_label: string; per: string }[];
};

/** Trial eligibility (one per person) and the exact first billing date, worked out by the server. */
export const useOffer = () => {
  const { user } = useAuth();
  return useQuery({ queryKey: ["membership", "offer"], queryFn: () => api<Offer>("/billing/offer"), enabled: !!user, staleTime: 15_000 });
};

export const fmtDateTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—";

/** Everything that depends on the membership tier. */
export const refreshMembership = () =>
  Promise.all(["membership", "plan", "progress", "lessons", "lesson", "diary", "reviews"].map((k) => queryClient.invalidateQueries({ queryKey: [k] })));

export const fmtDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");

declare global {
  interface Window {
    Razorpay?: any;
  }
}

function loadCheckout(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.Razorpay) return resolve();
    const el = document.createElement("script");
    el.src = "https://checkout.razorpay.com/v1/checkout.js";
    el.onload = () => resolve();
    el.onerror = () => reject(new Error("Couldn't load the secure checkout. Check your connection and try again."));
    document.head.appendChild(el);
  });
}

export type CheckoutResult = "verified" | "dismissed" | "failed";

/** Opens Razorpay Checkout (web only). Pro is granted only after the server verifies the payment. */
export async function startCheckout(plan: "monthly" | "annual", brandColor: string, onFail: (msg: string) => void): Promise<CheckoutResult> {
  if (Platform.OS !== "web") throw new Error("Checkout is available on the web app.");
  await loadCheckout();
  const s = await api<any>("/billing/subscribe", { method: "POST", body: { plan } });
  return new Promise((resolve) => {
    let settled = false;
    const done = (r: CheckoutResult) => {
      if (!settled) {
        settled = true;
        resolve(r);
      }
    };
    const rzp = new window.Razorpay({
      key: s.key_id,
      subscription_id: s.subscription_id,
      name: "Project SELF",
      description: s.description,
      prefill: { name: s.name, email: s.email },
      notes: { plan },
      theme: { color: brandColor },
      handler: async (resp: any) => {
        try {
          await api("/billing/verify", { method: "POST", body: resp });
          done("verified");
        } catch (e: any) {
          onFail(e.message);
          done("failed");
        }
      },
      modal: { ondismiss: () => done("dismissed"), confirm_close: true },
    });
    rzp.on("payment.failed", (e: any) => onFail(e?.error?.description || "Payment failed. You have not been charged for SELF Pro."));
    rzp.open();
  });
}
