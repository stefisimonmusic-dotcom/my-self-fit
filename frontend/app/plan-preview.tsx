import { useRouter } from "expo-router";
import { ScrollView, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, Card, ErrorState, Icon, Loading, Tag } from "@/src/components/ui";
import { usePlan } from "@/src/hooks";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export default function PlanPreview() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { data: plan, isLoading, error, refetch } = usePlan();

  if (isLoading) return <Loading label="Building your plan…" />;
  if (error || !plan) return <ErrorState message="Unable to load your plan" onRetry={refetch} />;

  return (
    <View style={s.root}>
      <ScrollView contentContainerStyle={[s.content, { paddingTop: insets.top + spacing.xl }]}>
        <Animated.View entering={FadeInDown}>
          <Tag label="Your personalised plan" />
          <Text style={s.title} testID="plan-preview-name">{plan.name}</Text>
        </Animated.View>
        <Animated.View entering={FadeInDown.delay(100)}>
          <Card style={s.why} testID="plan-preview-why">
            <View style={s.whyHead}>
              <Icon name="bulb-outline" size={20} color={colors.brandTertiary} />
              <Text style={s.whyLabel}>WHY THIS PLAN</Text>
            </View>
            <Text style={s.whyText}>{plan.why}</Text>
          </Card>
        </Animated.View>
        {plan.days.map((d, i) => (
          <Animated.View key={d.index} entering={FadeInDown.delay(200 + i * 80)}>
            <Card style={s.day} testID={`plan-preview-day-${d.index}`}>
              <View style={s.dayHead}>
                <View style={s.dayBadge}>
                  <Text style={s.dayBadgeText}>{d.weekday_name}</Text>
                </View>
                <View style={s.flex}>
                  <Text style={s.dayTitle}>{d.title}</Text>
                  <Text style={s.dayFocus}>{d.focus} · {d.duration_min} min</Text>
                </View>
              </View>
              {d.exercises.map((e) => (
                <View key={e.exercise_id} style={s.exRow}>
                  <View style={s.dot} />
                  <Text style={s.exName}>{e.name}</Text>
                  <Text style={s.exMeta}>{e.sets} × {e.reps}</Text>
                </View>
              ))}
            </Card>
          </Animated.View>
        ))}
      </ScrollView>
      <View style={[s.footer, { paddingBottom: insets.bottom + spacing.lg }]}>
        <Button title="Start my week" icon="arrow-forward" onPress={() => router.dismissTo("/(tabs)")} testID="plan-preview-start-button" />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  flex: { flex: 1 },
  content: { padding: spacing.xl, gap: spacing.lg, paddingBottom: spacing.xxxl },
  title: { color: c.onSurface, fontSize: 30, lineHeight: 36, fontWeight: "500", marginTop: spacing.md },
  why: { backgroundColor: c.brandTertiarySoft, borderColor: c.brandTertiary, gap: spacing.sm },
  whyHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  whyLabel: { color: c.brandTertiary, fontSize: font.sm, letterSpacing: 1.5, fontWeight: "500" },
  whyText: { color: c.onSurface, fontSize: font.base, lineHeight: 22 },
  day: { gap: spacing.sm },
  dayHead: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginBottom: spacing.xs },
  dayBadge: { width: 48, height: 48, borderRadius: radius.md, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  dayBadgeText: { color: c.onBrandPrimary, fontSize: font.base, fontWeight: "500" },
  dayTitle: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  dayFocus: { color: c.muted, fontSize: font.sm, marginTop: 2 },
  exRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: 2 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.brandPrimary },
  exName: { color: c.onSurface, fontSize: font.base, flex: 1 },
  exMeta: { color: c.muted, fontSize: font.sm },
  footer: { paddingHorizontal: spacing.xl, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.surface },
}));
