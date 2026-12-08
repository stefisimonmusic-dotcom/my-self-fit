import { useRouter } from "expo-router";
import { useEffect } from "react";
import { ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/src/auth";
import { Button, Card } from "@/src/components/ui";
import { useBillingPlans } from "@/src/membership";
import { REDIRECT_KEY } from "@/src/navigation";
import { font, makeStyles, spacing } from "@/src/theme";
import { storage } from "@/src/utils/storage";

/** Public page (Link B): sign up or sign in, then choose a SELF Pro plan on the Membership screen. */
export default function Join() {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const plans = useBillingPlans();

  useEffect(() => {
    if (user?.verified) router.replace("/membership");
  }, [user, router]);

  const go = async (path: "/auth/email" | "/login") => {
    // Existing members go straight to plans; new members first do the assessment and see their previews.
    if (path === "/login") await storage.setItem(REDIRECT_KEY, "/membership");
    router.push(path);
  };

  return (
    <ScrollView style={s.root} contentContainerStyle={[s.content, { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.xl }]}>
      <Text style={s.brand}>PROJECT SELF</Text>
      <Text style={s.title}>Get SELF Pro</Text>
      <Text style={s.lead}>Personalised training, nutrition, progress insights, weekly reviews and the full SELF Academy.</Text>
      {plans.data?.plans.map((p) => (
        <Card key={p.id} testID={`join-plan-${p.id}`}>
          <View style={s.row}>
            <Text style={s.plan}>{p.name}</Text>
            {p.id === "annual" ? <Text style={s.best}>BEST VALUE</Text> : null}
          </View>
          <Text style={s.price}>{p.price_label}<Text style={s.per}> / {p.per}</Text></Text>
          <Text style={s.lead}>{p.billing}. Renews automatically; cancel anytime.</Text>
        </Card>
      ))}
      <Text style={s.lead}>The first 7 days are free for new members. Cancel before the trial ends and you won&apos;t be charged.</Text>
      <Button title="Get started" onPress={() => go("/auth/email")} testID="join-register" />
      <Button title="Sign in with password" variant="secondary" onPress={() => go("/login")} testID="join-login" />
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: spacing.lg, gap: spacing.md, maxWidth: 520, width: "100%", alignSelf: "center" },
  brand: { color: c.brandPrimary, fontSize: font.sm, letterSpacing: 3 },
  title: { color: c.onSurface, fontSize: 30, fontWeight: "500" },
  lead: { color: c.muted, fontSize: font.base, lineHeight: 22 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  plan: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  best: { color: c.brandPrimary, fontSize: 11, letterSpacing: 1.2 },
  price: { color: c.brandPrimary, fontSize: font.xxl, fontWeight: "500", marginTop: 4 },
  per: { color: c.muted, fontSize: font.base },
}));
