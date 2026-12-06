import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, Text } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { Button, Card, Loading, useToast } from "@/src/components/ui";
import { refreshMembership } from "@/src/membership";
import { REDIRECT_KEY } from "@/src/navigation";
import { font, makeStyles, spacing } from "@/src/theme";
import { storage } from "@/src/utils/storage";

/** Invitation link from the approval email: sign up/in with the invited email, verify, then start the 168-hour trial. */
export default function TrialActivate() {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const { user, signOut } = useAuth();
  const { token = "" } = useLocalSearchParams<{ token?: string }>();
  const [busy, setBusy] = useState(false);
  const inv = useQuery({ queryKey: ["trial-invite", token], queryFn: () => api<any>(`/trial/invite/${token}`), enabled: !!token });
  const here = `/trial/activate?token=${token}`;

  const go = async (path: string) => {
    await storage.setItem(REDIRECT_KEY, here);
    router.push(path as any);
  };
  const start = async () => {
    setBusy(true);
    try {
      await api("/trial/activate", { method: "POST", body: { token } });
      await refreshMembership();
      toast.show("Your 7-day SELF Pro trial has started", "success");
      router.replace("/");
    } catch (e: any) {
      toast.show(e.message, "error");
    } finally {
      setBusy(false);
    }
  };

  if (inv.isLoading) return <Loading />;
  const i = inv.data;
  const mismatch = user && i && user.email !== i.email;

  return (
    <ScrollView style={s.root} contentContainerStyle={[s.content, { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.xl }]}>
      <Text style={s.brand}>PROJECT SELF</Text>
      <Text style={s.title}>Your free 7-day trial</Text>
      <Card style={s.card} testID="trial-activate-card">
        {!i ? (
          <Text style={s.body} testID="trial-activate-invalid">{(inv.error as any)?.message ?? "This invitation isn't valid."}</Text>
        ) : i.state !== "invited" ? (
          <>
            <Text style={s.body} testID="trial-activate-used">This trial has already been activated.</Text>
            <Button title="Open Project SELF" onPress={() => router.replace("/")} testID="trial-activate-open" />
          </>
        ) : !user ? (
          <>
            <Text style={s.body}>Hi {i.name}, you&apos;re approved. Use <Text style={s.strong}>{i.email}</Text> to {i.account_exists ? "sign in" : "create your account"}, verify your email, then start your trial.</Text>
            <Button title={i.account_exists ? "Sign in" : "Create my account"} onPress={() => go(i.account_exists ? "/login" : `/register?email=${encodeURIComponent(i.email)}`)} testID="trial-activate-auth" />
          </>
        ) : mismatch ? (
          <>
            <Text style={s.body} testID="trial-activate-mismatch">This invitation is for {i.email}, but you&apos;re signed in as {user.email}.</Text>
            <Button title="Sign out and switch account" variant="secondary" onPress={async () => { await storage.setItem(REDIRECT_KEY, here); await signOut(); }} testID="trial-activate-signout" />
          </>
        ) : !user.verified ? (
          <>
            <Text style={s.body}>Please verify your email first. We sent a 6-digit code to {user.email}.</Text>
            <Button title="Verify my email" onPress={() => go("/verify")} testID="trial-activate-verify" />
          </>
        ) : (
          <>
            <Text style={s.body}>Your 7 days (168 hours) of full SELF Pro start the moment you tap below. No payment details, no automatic charge. After the trial, your data stays safe and you can choose a plan.</Text>
            <Button title="Start my 7-day trial" onPress={start} loading={busy} testID="trial-activate-start" />
          </>
        )}
      </Card>
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: spacing.lg, gap: spacing.md, maxWidth: 520, width: "100%", alignSelf: "center" },
  brand: { color: c.brandPrimary, fontSize: font.sm, letterSpacing: 3 },
  title: { color: c.onSurface, fontSize: 30, fontWeight: "500" },
  card: { gap: spacing.md },
  body: { color: c.onSurface, fontSize: font.base, lineHeight: 22 },
  strong: { fontWeight: "600" },
}));
