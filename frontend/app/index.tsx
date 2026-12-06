import { Redirect } from "expo-router";
import { useEffect, useState } from "react";

import { useAuth } from "@/src/auth";
import { Loading } from "@/src/components/ui";
import { useMembership } from "@/src/membership";
import { REDIRECT_KEY } from "@/src/navigation";
import { storage } from "@/src/utils/storage";

export default function Index() {
  const { user, ready } = useAuth();
  const m = useMembership();
  const [next, setNext] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (!user) return;
    storage.getItem(REDIRECT_KEY, "").then((v) => {
      setNext(v || null);
      if (v) storage.removeItem(REDIRECT_KEY);
    });
  }, [user]);

  if (!ready) return <Loading />;
  if (!user) return <Redirect href="/welcome" />;
  if (next === undefined || m.isLoading) return <Loading />;
  if (next) return <Redirect href={next as any} />;
  // No active trial or subscription: only the Membership screen (account data is kept).
  if (!m.data?.is_pro && user.role !== "admin") return <Redirect href="/membership" />;
  if (!user.onboarded && user.role !== "admin") return <Redirect href="/onboarding" />;
  return <Redirect href="/(tabs)" />;
}
