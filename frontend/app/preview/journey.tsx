import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { JourneyProgress } from "@/src/components/JourneyProgress";
import { Button, Icon, useToast } from "@/src/components/ui";
import { useMembership } from "@/src/membership";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

const POINTS = [
  { icon: "barbell-outline", text: "Follow your plan, session by session" },
  { icon: "stats-chart-outline", text: "Track your workouts, food and progress" },
  { icon: "school-outline", text: "Learn the why — and become your own coach" },
] as const;

export default function Journey() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const { refresh } = useAuth();
  const m = useMembership();
  const [busy, setBusy] = useState(false);

  const go = async () => {
    setBusy(true);
    try {
      await api("/onboarding/journey-seen", { method: "POST" });
      await refresh();
      router.push(m.data?.is_pro ? "/(tabs)" : "/membership");
    } catch (e: any) {
      toast.show(e.message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[s.root, { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.lg }]}>
      <View style={s.inner}>
        <JourneyProgress current={4} />
        <Animated.View entering={FadeInDown.duration(500)} style={s.center}>
          <View style={s.icon}>
            <Icon name="flag-outline" size={34} color={colors.onBrandPrimary} />
          </View>
          <Text style={s.title} testID="journey-title">YOUR JOURNEY STARTS NOW.</Text>
          <Text style={s.lead}>You now have a personalised workout and nutrition strategy.</Text>
          <Text style={s.lead}>Project SELF helps you follow your plan, track your progress and become your own coach.</Text>
          <View style={s.points}>
            {POINTS.map((p) => (
              <View key={p.text} style={s.point}>
                <Icon name={p.icon} size={20} color={colors.brandPrimary} />
                <Text style={s.pointText}>{p.text}</Text>
              </View>
            ))}
          </View>
        </Animated.View>
        <View style={s.footer}>
          <Button title="GET STARTED WITH YOUR JOURNEY" icon="arrow-forward" onPress={go} loading={busy} testID="journey-start-button" />
          <Button title="Back" variant="ghost" small onPress={() => (router.canGoBack() ? router.back() : router.replace("/preview/nutrition"))} testID="journey-back" />
        </View>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface, paddingHorizontal: spacing.xl },
  inner: { flex: 1, justifyContent: "space-between", maxWidth: 560, width: "100%", alignSelf: "center" },
  center: { gap: spacing.md },
  icon: { width: 72, height: 72, borderRadius: radius.lg, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center", marginBottom: spacing.sm },
  title: { color: c.onSurface, fontSize: 32, lineHeight: 38, fontWeight: "500" },
  lead: { color: c.muted, fontSize: font.lg, lineHeight: 25 },
  points: { gap: spacing.md, marginTop: spacing.md },
  point: { flexDirection: "row", gap: spacing.md, alignItems: "center", backgroundColor: c.surfaceSecondary, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: c.border },
  pointText: { color: c.onSurface, fontSize: font.base, flex: 1 },
  footer: { gap: spacing.xs },
}));
