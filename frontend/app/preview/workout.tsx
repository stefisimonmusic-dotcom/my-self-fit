import { useRouter } from "expo-router";
import { ScrollView, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { JourneyProgress } from "@/src/components/JourneyProgress";
import { Button, Card, ErrorState, Icon, Loading, Tag } from "@/src/components/ui";
import { usePreview } from "@/src/onboarding";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

const GOAL_LABEL: Record<string, string> = {
  fat_loss: "Fat loss", muscle: "Muscle building", strength: "Strength", general: "General fitness",
  endurance: "Endurance", athletic: "Athletic performance", confidence: "Training confidence",
};
const LEVEL: Record<string, string> = { new: "Beginner", some: "Returning", experienced: "Experienced" };

export default function WorkoutPreview() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const q = usePreview();

  if (q.isLoading) return <Loading label="Building your personal plan…" />;
  if (q.error || !q.data) return <ErrorState message={(q.error as any)?.message || "Unable to load your plan"} onRetry={q.refetch} />;
  const w = q.data.workout;
  const type = w.days_per_week <= 3 ? "Full-body training" : "Upper / lower body split";
  const minutes = w.session_minutes ?? w.days[0]?.duration_min;
  const tips = [
    "Start every session with 5 minutes of easy movement, like brisk walking or arm circles, to warm up.",
    "Choose a weight you could lift 2–3 more times at the end of each set. That's the effort level we call RPE 7 — challenging, not exhausting.",
    "Rest between sets as shown. Rest days matter too: that's when your muscles recover and get stronger.",
    "Good form comes before heavier weights. Each exercise in the app has step-by-step instructions.",
  ];

  return (
    <View style={s.root}>
      <ScrollView contentContainerStyle={[s.content, { paddingTop: insets.top + spacing.lg }]}>
        <JourneyProgress current={2} />
        <Animated.View entering={FadeInDown} style={s.gap}>
          <Tag label="Your workout plan" />
          <Text style={s.title} testID="preview-workout-title">YOUR PERSONAL WORKOUT PLAN IS READY.</Text>
          <Text style={s.lead}>We&apos;ve created a workout plan based on your goals, fitness level and lifestyle.</Text>
        </Animated.View>

        <View style={s.stats} testID="preview-workout-stats">
          {[
            ["calendar-outline", `${w.days_per_week} days a week`, "Training frequency"],
            ["time-outline", `About ${minutes} min`, "Per session"],
            ["barbell-outline", type, "Training type"],
            ["trending-up-outline", `${GOAL_LABEL[w.goal] ?? w.goal} · ${LEVEL[w.experience] ?? ""}`, w.environment === "gym" ? "At the gym" : "At home"],
          ].map(([icon, value, label]) => (
            <View key={label} style={s.stat}>
              <Icon name={icon as any} size={20} color={colors.brandPrimary} />
              <Text style={s.statValue}>{value}</Text>
              <Text style={s.statLabel}>{label}</Text>
            </View>
          ))}
        </View>

        <Card style={s.why} testID="preview-workout-why">
          <View style={s.row}>
            <Icon name="bulb-outline" size={20} color={colors.brandTertiary} />
            <Text style={s.whyLabel}>WHY THIS PLAN</Text>
          </View>
          <Text style={s.body}>{w.why}</Text>
        </Card>

        <Text style={s.section}>Your week</Text>
        {w.days.map((d, i) => (
          <Animated.View key={d.index} entering={FadeInDown.delay(80 * i)}>
            <Card style={s.day} testID={`preview-workout-day-${d.index}`}>
              <View style={s.row}>
                <View style={s.badge}><Text style={s.badgeText}>{d.weekday_name}</Text></View>
                <View style={s.flex}>
                  <Text style={s.dayTitle}>{d.title}</Text>
                  <Text style={s.caption}>{d.focus} · {d.duration_min} min · {d.exercise_count} exercises</Text>
                </View>
              </View>
              {d.exercises.map((e) => (
                <View key={e.exercise_id} style={s.exRow}>
                  <View style={s.dot} />
                  <Text style={s.exName}>{e.name}</Text>
                  <Text style={s.caption}>{e.sets} × {e.reps}</Text>
                </View>
              ))}
              {d.exercise_count > d.exercises.length ? (
                <Text style={s.more}>+ {d.exercise_count - d.exercises.length} more with your membership</Text>
              ) : null}
            </Card>
          </Animated.View>
        ))}
        <Text style={s.caption}>The other days of the week are rest days. “3 × 10-12” means 3 sets of 10 to 12 repetitions.</Text>

        <Card testID="preview-workout-tips">
          <Text style={s.cardTitle}>New to training? Start here</Text>
          {tips.map((t) => (
            <View key={t} style={s.tip}>
              <Icon name="checkmark-circle" size={18} color={colors.brandPrimary} />
              <Text style={s.body}>{t}</Text>
            </View>
          ))}
          {w.safety_flag ? <Text style={s.warn}>Because of your safety answers, intensity is kept gentle. Please check with a doctor before pushing harder.</Text> : null}
        </Card>
      </ScrollView>
      <View style={[s.footer, { paddingBottom: insets.bottom + spacing.lg }]}>
        <Button title="See my nutrition plan" icon="arrow-forward" onPress={() => router.push("/preview/nutrition")} testID="preview-workout-continue" />
        <Button title="Change my answers" variant="ghost" small onPress={() => router.push("/onboarding")} testID="preview-workout-edit" />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  flex: { flex: 1 },
  content: { padding: spacing.xl, gap: spacing.lg, paddingBottom: spacing.xxxl, maxWidth: 640, width: "100%", alignSelf: "center" },
  gap: { gap: spacing.sm },
  title: { color: c.onSurface, fontSize: 28, lineHeight: 34, fontWeight: "500" },
  lead: { color: c.muted, fontSize: font.lg, lineHeight: 24 },
  stats: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  stat: { flexBasis: "47%", flexGrow: 1, backgroundColor: c.surfaceSecondary, borderRadius: radius.lg, padding: spacing.md, gap: 4, borderWidth: 1, borderColor: c.border },
  statValue: { color: c.onSurface, fontSize: font.base, fontWeight: "500" },
  statLabel: { color: c.muted, fontSize: font.sm },
  why: { backgroundColor: c.brandTertiarySoft, borderColor: c.brandTertiary, gap: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  whyLabel: { color: c.brandTertiary, fontSize: font.sm, letterSpacing: 1.5, fontWeight: "500" },
  body: { color: c.onSurface, fontSize: font.base, lineHeight: 22, flex: 1 },
  section: { color: c.onSurface, fontSize: font.xl, fontWeight: "500" },
  day: { gap: spacing.sm },
  badge: { width: 48, height: 48, borderRadius: radius.md, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  badgeText: { color: c.onBrandPrimary, fontSize: font.base, fontWeight: "500" },
  dayTitle: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  caption: { color: c.muted, fontSize: font.sm, lineHeight: 18 },
  exRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: 2 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.brandPrimary },
  exName: { color: c.onSurface, fontSize: font.base, flex: 1 },
  more: { color: c.brandPrimary, fontSize: font.sm, marginTop: spacing.xs },
  cardTitle: { color: c.onSurface, fontSize: font.lg, fontWeight: "500", marginBottom: spacing.sm },
  tip: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start", paddingVertical: 4 },
  warn: { color: c.brandTertiary, fontSize: font.base, lineHeight: 21, marginTop: spacing.sm },
  footer: { paddingHorizontal: spacing.xl, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.surface, gap: spacing.xs },
}));
