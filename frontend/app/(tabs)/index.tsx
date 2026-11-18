import { ApiError } from "@/src/api";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/src/auth";
import { BodySummaryCard } from "@/src/components/BodySummaryCard";
import { Button, Card, ErrorState, Icon, IconName, Loading, tap } from "@/src/components/ui";
import { usePlan, WEEKDAYS } from "@/src/hooks";
import { IMAGES, usesNativeTabs } from "@/src/navigation";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export default function Home() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const { data: plan, isLoading, error, refetch, isRefetching } = usePlan();
  const [selected, setSelected] = useState<number | null>(null);
  const bottomChrome = usesNativeTabs ? insets.bottom : 0;

  useEffect(() => {
    if (plan && selected === null) setSelected(plan.today_weekday);
  }, [plan, selected]);

  if (isLoading) return <Loading />;
  if (error && (error as ApiError).status === 404) {
    return (
      <View style={[s.root, s.emptyWrap, { paddingTop: insets.top }]}>
        <Image source={{ uri: IMAGES.mats }} style={s.emptyImg} contentFit="cover" />
        <Text style={s.emptyTitle}>Let&apos;s build your plan</Text>
        <Text style={s.emptyBody}>Answer a few quick questions and we&apos;ll create a week of training made for you.</Text>
        <Button title="Start assessment" icon="arrow-forward" onPress={() => router.push("/onboarding")} testID="home-start-assessment-button" />
      </View>
    );
  }
  if (error || !plan) return <ErrorState message="Unable to load your plan" onRetry={refetch} />;

  const weekStart = new Date(plan.week_start);
  const day = plan.days.find((d) => d.weekday === selected);
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const pct = Math.min(1, plan.sessions_done / plan.days_per_week);

  const quick: { icon: IconName; label: string; sub: string; href: any; id: string }[] = [
    { icon: "clipboard-outline", label: "Weekly review", sub: "Reflect & adjust", href: "/review", id: "home-quick-review" },
    { icon: "school-outline", label: "SELF Academy", sub: "Short lessons", href: "/academy", id: "home-quick-academy" },
  ];

  return (
    <View style={s.root}>
      <View style={[s.header, { paddingTop: insets.top + spacing.md }]}>
        <View style={s.flex}>
          <Text style={s.greet}>{greet},</Text>
          <Text style={s.name} testID="home-user-name">{user?.name}</Text>
        </View>
        <Pressable style={s.avatar} onPress={() => router.push("/profile")} testID="home-profile-button">
          <Text style={s.avatarText}>{user?.name?.[0]?.toUpperCase()}</Text>
        </Pressable>
        <View style={s.ring} testID="home-week-progress">
          <Text style={s.ringNum}>
            {plan.sessions_done}/{plan.days_per_week}
          </Text>
          <Text style={s.ringLabel}>this week</Text>
        </View>
      </View>
      <ScrollView
        contentContainerStyle={[s.content, { paddingBottom: bottomChrome + spacing.xl }]}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.brandPrimary} />}
        showsVerticalScrollIndicator={false}
      >
        {!user?.verified ? (
          <Pressable style={s.banner} onPress={() => router.push("/verify")} testID="home-verify-banner">
            <Icon name="mail-unread-outline" size={20} color={colors.brandTertiary} />
            <Text style={s.bannerText}>Verify your email to secure your account</Text>
            <Icon name="chevron-forward" size={18} color={colors.brandTertiary} />
          </Pressable>
        ) : null}

        <Text style={s.label}>MY WEEK</Text>
        <View style={s.track}>
          <View style={[s.trackFill, { width: `${pct * 100}%` }]} />
        </View>
        <View style={s.days}>
          {WEEKDAYS.map((w, i) => {
            const d = plan.days.find((x) => x.weekday === i);
            const date = new Date(weekStart.getTime() + i * 86400000);
            const isSel = selected === i;
            return (
              <Pressable
                key={w}
                testID={`home-day-pill-${i}`}
                onPress={() => {
                  tap();
                  setSelected(i);
                }}
                style={[s.dayPill, isSel && s.dayPillSel, i === plan.today_weekday && !isSel && s.dayPillToday]}
              >
                <Text style={[s.dayName, isSel && s.daySelText]}>{w}</Text>
                <Text style={[s.dayNum, isSel && s.daySelText]}>{date.getUTCDate()}</Text>
                {d ? (
                  d.completed_this_week ? (
                    <Icon name="checkmark-circle" size={14} color={isSel ? colors.onBrandPrimary : colors.brandPrimary} />
                  ) : (
                    <View style={[s.dotTrain, isSel && { backgroundColor: colors.onBrandPrimary }]} />
                  )
                ) : (
                  <View style={s.dotEmpty} />
                )}
              </Pressable>
            );
          })}
        </View>

        <Animated.View key={selected ?? -1} entering={FadeInDown.duration(350)}>
          {day ? (
            <View style={s.hero} testID="home-today-card">
              <Image source={{ uri: IMAGES.gym }} style={s.heroImg} contentFit="cover" transition={300} />
              <LinearGradient colors={[colors.scrimStart, colors.scrimEnd]} locations={[0, 0.65]} style={s.heroImg} />
              <View style={s.heroBody}>
                <View style={s.heroTags}>
                  <View style={s.heroTag}>
                    <Text style={s.heroTagText}>{selected === plan.today_weekday ? "TODAY" : WEEKDAYS[selected ?? 0].toUpperCase()}</Text>
                  </View>
                  {day.completed_this_week ? (
                    <View style={[s.heroTag, { backgroundColor: colors.brandPrimary }]}>
                      <Text style={[s.heroTagText, { color: colors.onBrandPrimary }]}>COMPLETED</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={s.heroTitle} testID="home-today-title">{day.title}</Text>
                <Text style={s.heroMeta}>
                  {day.exercises.length} exercises · ~{day.duration_min} min · {day.focus}
                </Text>
                <View style={s.whyBox}>
                  <Text style={s.whyLabel}>THE WHY</Text>
                  <Text style={s.whyText}>{day.why}</Text>
                </View>
                <Button
                  title={day.completed_this_week ? "Train again" : "Start workout"}
                  icon="play"
                  onPress={() => router.push(`/workout/${day.index}`)}
                  testID="home-start-workout-button"
                />
              </View>
            </View>
          ) : (
            <Card style={s.rest} testID="home-rest-day-card">
              <Icon name="moon-outline" size={28} color={colors.brandSecondary} />
              <Text style={s.restTitle}>Rest & recover</Text>
              <Text style={s.restBody}>Recovery is where progress happens. A walk, some stretching, good sleep and water all count today.</Text>
              <Button title="Read: Recovery basics" variant="secondary" small onPress={() => router.push("/academy/recovery-basics")} testID="home-rest-lesson-button" />
            </Card>
          )}
        </Animated.View>

        <BodySummaryCard />

        <View style={s.quickRow}>
          {quick.map((q) => (
            <Pressable key={q.id} style={({ pressed }) => [s.quick, pressed && { opacity: 0.85 }]} onPress={() => router.push(q.href)} testID={q.id}>
              <View style={s.quickIcon}>
                <Icon name={q.icon} size={20} color={colors.brandPrimary} />
              </View>
              <Text style={s.quickLabel}>{q.label}</Text>
              <Text style={s.quickSub}>{q.sub}</Text>
            </Pressable>
          ))}
        </View>

        <Pressable style={s.founder} onPress={() => router.push("/founder")} testID="home-founder-card">
          <Text style={s.founderQuote}>“Every rep you log is proof you&apos;re becoming your own coach.”</Text>
          <Text style={s.founderBy}>Stefi Simon · Read the vision →</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  flex: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.lg, paddingBottom: spacing.md, backgroundColor: c.surface },
  greet: { color: c.muted, fontSize: font.base },
  name: { color: c.onSurface, fontSize: font.xxl, fontWeight: "500" },
  avatar: { width: 44, height: 44, borderRadius: radius.pill, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center", marginRight: spacing.sm },
  avatarText: { color: c.onBrandPrimary, fontSize: font.lg, fontWeight: "500" },
  ring: { alignItems: "center", paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.md, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border },
  ringNum: { color: c.brandPrimary, fontSize: font.xl, fontWeight: "500" },
  ringLabel: { color: c.muted, fontSize: 11 },
  content: { paddingHorizontal: spacing.lg, gap: spacing.md },
  banner: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: c.brandTertiarySoft, borderWidth: 1, borderColor: c.brandTertiary, minHeight: 48 },
  bannerText: { color: c.onSurface, fontSize: font.base, flex: 1 },
  label: { color: c.muted, fontSize: font.sm, letterSpacing: 1.5, marginTop: spacing.sm },
  track: { height: 4, borderRadius: radius.pill, backgroundColor: c.surfaceTertiary, overflow: "hidden" },
  trackFill: { height: 4, backgroundColor: c.brandPrimary, borderRadius: radius.pill },
  days: { flexDirection: "row", gap: 6 },
  dayPill: { flex: 1, alignItems: "center", gap: 4, paddingVertical: spacing.sm, borderRadius: radius.pill, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, minHeight: 72, justifyContent: "center" },
  dayPillSel: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  dayPillToday: { borderColor: c.brandTertiary },
  dayName: { color: c.muted, fontSize: 11 },
  dayNum: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  daySelText: { color: c.onBrandPrimary },
  dotTrain: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.brandPrimary, marginVertical: 4 },
  dotEmpty: { width: 6, height: 6, marginVertical: 4 },
  hero: { borderRadius: radius.lg, overflow: "hidden", minHeight: 420, borderWidth: 1, borderColor: c.border, marginTop: spacing.sm },
  heroImg: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  heroBody: { flex: 1, justifyContent: "flex-end", padding: spacing.lg, gap: spacing.sm, paddingTop: 140 },
  heroTags: { flexDirection: "row", gap: spacing.sm },
  heroTag: { backgroundColor: c.glass, borderRadius: radius.pill, paddingHorizontal: spacing.sm + 2, paddingVertical: 4 },
  heroTagText: { color: c.brandPrimary, fontSize: 11, letterSpacing: 1.2, fontWeight: "500" },
  heroTitle: { color: c.onSurface, fontSize: 30, fontWeight: "500" },
  heroMeta: { color: c.onSurface, opacity: 0.8, fontSize: font.base },
  whyBox: { backgroundColor: c.glass, borderRadius: radius.md, padding: spacing.md, gap: 4, marginVertical: spacing.sm, borderLeftWidth: 2, borderLeftColor: c.brandTertiary },
  whyLabel: { color: c.brandTertiary, fontSize: 11, letterSpacing: 1.5, fontWeight: "500" },
  whyText: { color: c.onSurface, fontSize: font.base, lineHeight: 21 },
  rest: { gap: spacing.sm, marginTop: spacing.sm, alignItems: "flex-start" },
  restTitle: { color: c.onSurface, fontSize: font.xl, fontWeight: "500" },
  restBody: { color: c.muted, fontSize: font.base, lineHeight: 21, marginBottom: spacing.sm },
  quickRow: { flexDirection: "row", gap: spacing.md, marginTop: spacing.sm },
  quick: { flex: 1, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, gap: 4 },
  quickIcon: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: c.brandPrimarySoft, alignItems: "center", justifyContent: "center", marginBottom: spacing.sm },
  quickLabel: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  quickSub: { color: c.muted, fontSize: font.sm },
  founder: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: c.brandTertiarySoft, gap: spacing.sm, marginTop: spacing.sm },
  founderQuote: { color: c.onSurface, fontSize: font.lg, lineHeight: 24, fontStyle: "italic" },
  founderBy: { color: c.brandTertiary, fontSize: font.base },
  emptyWrap: { padding: spacing.xl, justifyContent: "center", gap: spacing.md },
  emptyImg: { width: "100%", height: 240, borderRadius: radius.lg },
  emptyTitle: { color: c.onSurface, fontSize: font.xxl, fontWeight: "500" },
  emptyBody: { color: c.muted, fontSize: font.lg, lineHeight: 24, marginBottom: spacing.sm },
}));
