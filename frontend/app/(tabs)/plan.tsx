import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ApiError } from "@/src/api";
import { Button, Card, ErrorState, Icon, Loading, Tag, tap } from "@/src/components/ui";
import { usePlan } from "@/src/hooks";
import { usesNativeTabs } from "@/src/navigation";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export default function PlanTab() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { data: plan, isLoading, error, refetch, isRefetching } = usePlan();
  const [open, setOpen] = useState<number | null>(0);
  const bottomChrome = usesNativeTabs ? insets.bottom : 0;

  const header = (
    <View style={[s.header, { paddingTop: insets.top + spacing.md }]}>
      <Text style={s.title}>Your plan</Text>
      {plan ? <Text style={s.sub}>{plan.name}</Text> : null}
    </View>
  );

  if (isLoading) return <Loading />;
  if (error && (error as ApiError).status === 404)
    return (
      <View style={s.root}>
        {header}
        <View style={s.empty}>
          <Text style={s.sub}>No plan yet. Complete the assessment to get started.</Text>
          <Button title="Start assessment" onPress={() => router.push("/onboarding")} testID="plan-start-assessment-button" />
        </View>
      </View>
    );
  if (error || !plan) return <ErrorState message="Unable to load your plan" onRetry={refetch} />;

  return (
    <View style={s.root}>
      {header}
      <ScrollView
        contentContainerStyle={[s.content, { paddingBottom: bottomChrome + spacing.xl }]}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.brandPrimary} />}
      >
        {plan.safety_flag ? (
          <View style={s.safety} testID="plan-safety-flag">
            <Icon name="medkit-outline" size={18} color={colors.brandTertiary} />
            <Text style={s.safetyText}>Lower-intensity plan. Check with a professional before progressing.</Text>
          </View>
        ) : null}
        <Card style={s.why} testID="plan-why-card">
          <Text style={s.whyLabel}>WHY THIS PLAN</Text>
          <Text style={s.whyText}>{plan.why}</Text>
        </Card>
        {plan.days.map((d) => {
          const isOpen = open === d.index;
          return (
            <Card key={d.index} style={s.day} testID={`plan-day-card-${d.index}`}>
              <Pressable
                style={s.dayHead}
                onPress={() => {
                  tap();
                  setOpen(isOpen ? null : d.index);
                }}
                testID={`plan-day-toggle-${d.index}`}
              >
                <View style={[s.badge, d.completed_this_week && s.badgeDone]}>
                  {d.completed_this_week ? <Icon name="checkmark" size={20} color={colors.onBrandPrimary} /> : <Text style={s.badgeText}>{d.weekday_name}</Text>}
                </View>
                <View style={s.flex}>
                  <Text style={s.dayTitle}>{d.title}</Text>
                  <Text style={s.dayMeta}>
                    {d.weekday_name} · {d.exercises.length} exercises · {d.duration_min} min
                  </Text>
                </View>
                <Icon name={isOpen ? "chevron-up" : "chevron-down"} size={20} color={colors.muted} />
              </Pressable>
              {isOpen ? (
                <View style={s.exList}>
                  <Text style={s.dayWhy}>{d.why}</Text>
                  {d.exercises.map((e, i) => (
                    <Pressable key={e.exercise_id} style={({ pressed }) => [s.exRow, pressed && { backgroundColor: colors.surfaceTertiary }]} onPress={() => router.push(`/exercise/${e.exercise_id}`)} testID={`plan-exercise-${d.index}-${e.exercise_id}`}>
                      <Text style={s.exNum}>{i + 1}</Text>
                      <View style={s.flex}>
                        <Text style={s.exName}>{e.name}</Text>
                        <Text style={s.exMeta}>
                          {e.sets} sets × {e.reps} · rest {e.rest_sec}s
                        </Text>
                      </View>
                      <Tag label={`RPE ${e.rpe_target}`} tone="neutral" />
                      <Icon name="information-circle-outline" size={20} color={colors.muted} />
                    </Pressable>
                  ))}
                  <Button title="Start this workout" icon="play" small onPress={() => router.push(`/workout/${d.index}`)} testID={`plan-start-workout-${d.index}`} />
                </View>
              ) : null}
            </Card>
          );
        })}
        <Button title="Retake assessment" variant="ghost" icon="refresh" onPress={() => router.push("/onboarding")} testID="plan-retake-button" />
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  flex: { flex: 1 },
  header: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, borderBottomWidth: 1, borderBottomColor: c.divider, backgroundColor: c.surface },
  title: { color: c.onSurface, fontSize: font.xxl, fontWeight: "500" },
  sub: { color: c.muted, fontSize: font.base, marginTop: 2 },
  empty: { padding: spacing.xl, gap: spacing.lg },
  content: { padding: spacing.lg, gap: spacing.md },
  safety: { flexDirection: "row", gap: spacing.sm, alignItems: "center", padding: spacing.md, borderRadius: radius.md, backgroundColor: c.brandTertiarySoft },
  safetyText: { color: c.onSurface, fontSize: font.sm, flex: 1 },
  why: { gap: spacing.sm, borderLeftWidth: 3, borderLeftColor: c.brandTertiary },
  whyLabel: { color: c.brandTertiary, fontSize: font.sm, letterSpacing: 1.5, fontWeight: "500" },
  whyText: { color: c.onSurface, fontSize: font.base, lineHeight: 22 },
  day: { padding: 0, overflow: "hidden" },
  dayHead: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.lg },
  badge: { width: 48, height: 48, borderRadius: radius.md, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
  badgeDone: { backgroundColor: c.brandPrimary },
  badgeText: { color: c.brandPrimary, fontSize: font.base, fontWeight: "500" },
  dayTitle: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  dayMeta: { color: c.muted, fontSize: font.sm, marginTop: 2 },
  exList: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: spacing.xs },
  dayWhy: { color: c.muted, fontSize: font.sm, lineHeight: 19, marginBottom: spacing.sm },
  exRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm, paddingHorizontal: spacing.xs, borderRadius: radius.md, minHeight: 52 },
  exNum: { color: c.muted, fontSize: font.base, width: 18 },
  exName: { color: c.onSurface, fontSize: font.base },
  exMeta: { color: c.muted, fontSize: font.sm, marginTop: 2 },
}));
