import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import Animated, { FadeInRight } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { Button, Icon, IconName, OptionCard, tap, useToast } from "@/src/components/ui";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type Opt = { value: string | number; label: string; description?: string; icon?: IconName };

const GOALS: Opt[] = [
  { value: "general", label: "Get fitter overall", description: "Feel stronger, move better, more energy", icon: "leaf-outline" },
  { value: "fat_loss", label: "Lose fat", description: "Higher reps, shorter rests, steady progress", icon: "flame-outline" },
  { value: "muscle", label: "Build muscle", description: "Moderate reps with gradual overload", icon: "body-outline" },
  { value: "strength", label: "Get stronger", description: "Lower reps, longer rests, heavier lifts", icon: "barbell-outline" },
  { value: "confidence", label: "Feel confident training", description: "Learn the basics without pressure", icon: "happy-outline" },
];
const EXPERIENCE: Opt[] = [
  { value: "new", label: "Brand new", description: "I've never followed a training plan", icon: "sparkles-outline" },
  { value: "some", label: "Some experience", description: "I've trained on and off before", icon: "walk-outline" },
  { value: "experienced", label: "Experienced", description: "I train regularly and know the main lifts", icon: "trophy-outline" },
];
const ENVIRONMENT: Opt[] = [
  { value: "home", label: "At home", description: "Living room, garage or outdoors", icon: "home-outline" },
  { value: "gym", label: "At a gym", description: "Access to machines, barbells and dumbbells", icon: "business-outline" },
];
const EQUIPMENT: Opt[] = [
  { value: "dumbbells", label: "Dumbbells", icon: "barbell-outline" },
  { value: "bands", label: "Resistance bands", icon: "git-commit-outline" },
  { value: "kettlebell", label: "Kettlebell", icon: "fitness-outline" },
  { value: "bench", label: "Bench or sturdy box", icon: "remove-outline" },
];
const DAYS: Opt[] = [2, 3, 4, 5].map((d) => ({ value: d, label: `${d} days a week`, description: d === 2 ? "A gentle, sustainable start" : d === 3 ? "Most popular for beginners" : d === 4 ? "More frequent, shorter recovery" : "For a committed routine" }));
const MINUTES: Opt[] = [20, 30, 45, 60].map((m) => ({ value: m, label: `${m} minutes`, description: m === 20 ? "Quick and focused" : m === 30 ? "Efficient" : m === 45 ? "Balanced" : "Room for extras" }));
const LIMITS: Opt[] = [
  { value: "knee", label: "Knees", icon: "bandage-outline" },
  { value: "back", label: "Lower back", icon: "bandage-outline" },
  { value: "shoulder", label: "Shoulders", icon: "bandage-outline" },
];
const READINESS = [
  { key: "heart", q: "Has a doctor ever said you have a heart condition, or do you feel chest pain during activity?" },
  { key: "dizzy", q: "Do you lose balance due to dizziness, or have you lost consciousness in the past year?" },
  { key: "joint", q: "Do you have a bone or joint problem that could be made worse by exercise?" },
  { key: "medical", q: "Are you pregnant, recovering from surgery, or has a doctor advised against exercise?" },
];

export default function Onboarding() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const { refresh, user } = useAuth();
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [a, setA] = useState({
    goal: "",
    experience: "",
    environment: "",
    equipment: [] as string[],
    days_per_week: 0,
    session_minutes: 0,
    limitations: [] as string[],
    readiness: {} as Record<string, boolean>,
    safety_acknowledged: false,
  });

  const steps = useMemo(() => {
    const list = ["goal", "experience", "environment", ...(a.environment === "home" ? ["equipment"] : []), "days", "minutes", "limits", "readiness"];
    return list;
  }, [a.environment]);
  const current = steps[step];
  const flagged = Object.values(a.readiness).some(Boolean);

  const canContinue = (() => {
    switch (current) {
      case "goal": return !!a.goal;
      case "experience": return !!a.experience;
      case "environment": return !!a.environment;
      case "days": return !!a.days_per_week;
      case "minutes": return !!a.session_minutes;
      case "readiness": return READINESS.every((r) => r.key in a.readiness) && (!flagged || a.safety_acknowledged);
      default: return true;
    }
  })();

  const toggle = (key: "equipment" | "limitations", v: string) =>
    setA((p) => ({ ...p, [key]: p[key].includes(v) ? p[key].filter((x) => x !== v) : [...p[key], v] }));

  const submit = async () => {
    setLoading(true);
    try {
      await api("/onboarding", { method: "POST", body: a });
      await refresh();
      await qc.invalidateQueries({ queryKey: ["plan"] });
      router.replace("/plan-preview");
    } catch (e: any) {
      toast.show(e.message, "error");
    } finally {
      setLoading(false);
    }
  };

  const next = () => (step === steps.length - 1 ? submit() : setStep(step + 1));
  const back = () => (step === 0 ? (router.canGoBack() ? router.back() : null) : setStep(step - 1));

  const single = (opts: Opt[], key: "goal" | "experience" | "environment" | "days_per_week" | "session_minutes") =>
    opts.map((o) => (
      <OptionCard key={String(o.value)} label={o.label} description={o.description} icon={o.icon} selected={a[key] === o.value} onPress={() => setA((p) => ({ ...p, [key]: o.value }))} testID={`onboarding-option-${key}-${o.value}`} />
    ));

  const TITLES: Record<string, [string, string]> = {
    goal: ["What brings you here?", "Pick the goal that matters most right now. You can change it later."],
    experience: ["How familiar is training?", "There's no wrong answer — this sets your starting point."],
    environment: ["Where will you train?", "We'll only include exercises you can actually do."],
    equipment: ["What equipment do you have?", "Bodyweight is always included. Select all that apply."],
    days: ["How many days can you train?", "Pick what's realistic, not ideal. Consistency wins."],
    minutes: ["How long per session?", "Including warm-up and rest between sets."],
    limits: ["Anything we should be gentle with?", "We'll swap movements that commonly aggravate these. Skip if none."],
    readiness: ["Quick safety check", "Based on the PAR-Q readiness questionnaire. Answer honestly."],
  };

  return (
    <View style={s.root}>
      <View style={[s.top, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable onPress={back} style={s.backBtn} testID="onboarding-back-button" hitSlop={8}>
          <Icon name="chevron-back" size={22} />
        </Pressable>
        <View style={s.progressTrack}>
          <View style={[s.progressFill, { width: `${((step + 1) / steps.length) * 100}%` }]} testID="onboarding-progress-bar" />
        </View>
        <Text style={s.stepText}>
          {step + 1}/{steps.length}
        </Text>
      </View>
      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <Animated.View key={current} entering={FadeInRight.duration(300)} style={s.gap}>
          {step === 0 && user?.name ? <Text style={s.hello}>Hi {user.name},</Text> : null}
          <Text style={s.title} testID="onboarding-question-title">{TITLES[current][0]}</Text>
          <Text style={s.sub}>{TITLES[current][1]}</Text>
          <View style={s.options}>
            {current === "goal" && single(GOALS, "goal")}
            {current === "experience" && single(EXPERIENCE, "experience")}
            {current === "environment" && single(ENVIRONMENT, "environment")}
            {current === "days" && single(DAYS, "days_per_week")}
            {current === "minutes" && single(MINUTES, "session_minutes")}
            {current === "equipment" &&
              EQUIPMENT.map((o) => (
                <OptionCard key={String(o.value)} multi label={o.label} icon={o.icon} selected={a.equipment.includes(String(o.value))} onPress={() => toggle("equipment", String(o.value))} testID={`onboarding-option-equipment-${o.value}`} />
              ))}
            {current === "limits" &&
              LIMITS.map((o) => (
                <OptionCard key={String(o.value)} multi label={o.label} icon={o.icon} selected={a.limitations.includes(String(o.value))} onPress={() => toggle("limitations", String(o.value))} testID={`onboarding-option-limit-${o.value}`} />
              ))}
            {current === "readiness" && (
              <>
                {READINESS.map((r) => (
                  <View key={r.key} style={s.qCard}>
                    <Text style={s.qText}>{r.q}</Text>
                    <View style={s.yesNo}>
                      {[false, true].map((v) => (
                        <Pressable
                          key={String(v)}
                          testID={`readiness-${r.key}-${v ? "yes" : "no"}`}
                          onPress={() => {
                            tap();
                            setA((p) => ({ ...p, readiness: { ...p.readiness, [r.key]: v }, safety_acknowledged: false }));
                          }}
                          style={[s.ynBtn, a.readiness[r.key] === v && (v ? s.ynYes : s.ynNo)]}
                        >
                          <Text style={[s.ynText, a.readiness[r.key] === v && s.ynTextOn]}>{v ? "Yes" : "No"}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                ))}
                {flagged ? (
                  <View style={s.notice} testID="safety-notice">
                    <Icon name="medkit-outline" size={22} color={colors.brandTertiary} />
                    <View style={s.flex}>
                      <Text style={s.noticeTitle}>Please check with a professional</Text>
                      <Text style={s.noticeBody}>
                        Based on your answers, we recommend speaking with a doctor or physiotherapist before starting. We&apos;ll build a lower-intensity plan, capped at a comfortable effort.
                      </Text>
                      <Pressable
                        testID="safety-acknowledge-checkbox"
                        style={s.ack}
                        onPress={() => {
                          tap();
                          setA((p) => ({ ...p, safety_acknowledged: !p.safety_acknowledged }));
                        }}
                      >
                        <Icon name={a.safety_acknowledged ? "checkbox" : "square-outline"} size={22} color={colors.brandTertiary} />
                        <Text style={s.ackText}>I understand and will train within my limits</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : null}
              </>
            )}
          </View>
        </Animated.View>
      </ScrollView>
      <View style={[s.footer, { paddingBottom: insets.bottom + spacing.lg }]}>
        <Button
          title={step === steps.length - 1 ? "Build my plan" : current === "limits" && a.limitations.length === 0 ? "No limitations — continue" : "Continue"}
          onPress={next}
          disabled={!canContinue}
          loading={loading}
          icon={step === steps.length - 1 ? "sparkles" : "arrow-forward"}
          testID="onboarding-continue-button"
        />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  flex: { flex: 1 },
  top: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  backBtn: { width: 44, height: 44, borderRadius: radius.pill, backgroundColor: c.surfaceSecondary, alignItems: "center", justifyContent: "center" },
  progressTrack: { flex: 1, height: 6, borderRadius: radius.pill, backgroundColor: c.surfaceTertiary, overflow: "hidden" },
  progressFill: { height: 6, borderRadius: radius.pill, backgroundColor: c.brandPrimary },
  stepText: { color: c.muted, fontSize: font.sm, width: 32, textAlign: "right" },
  content: { padding: spacing.xl, paddingBottom: spacing.xxxl },
  gap: { gap: spacing.sm },
  hello: { color: c.brandTertiary, fontSize: font.lg },
  title: { color: c.onSurface, fontSize: 28, lineHeight: 34, fontWeight: "500" },
  sub: { color: c.muted, fontSize: font.lg, lineHeight: 24 },
  options: { gap: spacing.md, marginTop: spacing.lg },
  qCard: { backgroundColor: c.surfaceSecondary, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md, borderWidth: 1, borderColor: c.border },
  qText: { color: c.onSurface, fontSize: font.base, lineHeight: 21 },
  yesNo: { flexDirection: "row", gap: spacing.sm },
  ynBtn: { flex: 1, height: 44, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center", backgroundColor: c.surfaceTertiary },
  ynNo: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  ynYes: { backgroundColor: c.brandTertiary, borderColor: c.brandTertiary },
  ynText: { color: c.onSurface, fontSize: font.base },
  ynTextOn: { color: c.onBrandPrimary, fontWeight: "500" },
  notice: { flexDirection: "row", gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: c.brandTertiarySoft, borderWidth: 1, borderColor: c.brandTertiary },
  noticeTitle: { color: c.brandTertiary, fontSize: font.lg, fontWeight: "500" },
  noticeBody: { color: c.onSurface, fontSize: font.base, lineHeight: 21, marginTop: spacing.xs },
  ack: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.md, minHeight: 44 },
  ackText: { color: c.onSurface, fontSize: font.base, flex: 1 },
  footer: { paddingHorizontal: spacing.xl, paddingTop: spacing.md, backgroundColor: c.surface, borderTopWidth: 1, borderTopColor: c.border },
}));
