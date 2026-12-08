import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import Animated, { FadeInRight } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { GoalCards } from "@/src/components/GoalCards";
import { JourneyProgress } from "@/src/components/JourneyProgress";
import { Button, Chip, Field, Icon, IconName, Loading, OptionCard, tap, useToast } from "@/src/components/ui";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type Opt = { value: string | number; label: string; description?: string; icon?: IconName };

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
const SEX: Opt[] = [
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
  { value: "unsure", label: "Prefer not to say", description: "We'll use the average of both formulas" },
];
const ACTIVITY: Opt[] = [
  { value: "sedentary", label: "Mostly sitting", description: "Desk job, little walking (under ~5,000 steps a day)", icon: "desktop-outline" },
  { value: "light", label: "Lightly active", description: "On your feet some of the day, short walks", icon: "walk-outline" },
  { value: "moderate", label: "Moderately active", description: "Regular walking or an active job most days", icon: "bicycle-outline" },
  { value: "very", label: "Very active", description: "Physical work or lots of walking every day", icon: "flash-outline" },
];
const DIETS: Opt[] = [
  { value: "vegetarian", label: "Vegetarian", description: "No meat, fish or eggs (dairy is fine)" },
  { value: "eggetarian", label: "Eggetarian", description: "Vegetarian, plus eggs" },
  { value: "non_veg", label: "Non-vegetarian", description: "I eat meat, fish and eggs" },
  { value: "vegan", label: "Vegan", description: "No animal products at all, including dairy" },
  { value: "pescatarian", label: "Pescatarian", description: "Vegetarian, plus fish and seafood" },
  { value: "jain", label: "Jain", description: "Vegetarian without root vegetables" },
];
const ALLERGIES = [["dairy", "Dairy"], ["gluten", "Gluten"], ["nuts", "Tree nuts"], ["peanut", "Peanuts"], ["soy", "Soy"], ["egg", "Egg"], ["fish", "Fish"], ["shellfish", "Shellfish"], ["sesame", "Sesame"]];
const MEALS: Opt[] = [
  { value: 3, label: "3 meals", description: "Breakfast, lunch and dinner" },
  { value: 4, label: "3 meals + 1 snack", description: "Adds an evening snack — most popular" },
  { value: 5, label: "3 meals + 2 snacks", description: "Adds a morning and an evening snack" },
];
const MEDICAL = [["diabetes", "Diabetes"], ["kidney", "Kidney disease"], ["heart", "Heart condition"], ["hypertension", "High blood pressure"], ["thyroid", "Thyroid"], ["pcos", "PCOS"]];
const PREGNANCY: Opt[] = [
  { value: "none", label: "No" },
  { value: "pregnant", label: "I'm pregnant" },
  { value: "breastfeeding", label: "I'm breastfeeding" },
];
const READINESS = [
  { key: "heart", q: "Has a doctor ever said you have a heart condition, or do you feel chest pain during activity?" },
  { key: "dizzy", q: "Do you lose balance due to dizziness, or have you lost consciousness in the past year?" },
  { key: "joint", q: "Do you have a bone or joint problem that could be made worse by exercise?" },
  { key: "medical", q: "Are you pregnant, recovering from surgery, or has a doctor advised against exercise?" },
];

const EMPTY = {
  name: "",
  goal: "",
  experience: "",
  environment: "",
  equipment: [] as string[],
  days_per_week: 0,
  session_minutes: 0,
  limitations: [] as string[],
  age: "",
  sex: "",
  height_cm: "",
  weight_kg: "",
  activity_level: "",
  diet_type: "",
  allergies: [] as string[],
  meals_per_day: 0,
  medical_conditions: [] as string[],
  pregnancy: "not_applicable",
  ed_concern: false,
  readiness: {} as Record<string, boolean>,
  safety_acknowledged: false,
};
type Answers = typeof EMPTY;

const TITLES: Record<string, [string, string, string?]> = {
  name: ["What should we call you?", "Your coach likes to know your name. Just your first name is fine."],
  goal: ["What brings you here?", "Pick the goal that matters most right now. You can change it later."],
  experience: ["How familiar is training?", "There's no wrong answer — this sets your starting point."],
  environment: ["Where will you train?", "We'll only include exercises you can actually do."],
  equipment: ["What equipment do you have?", "Bodyweight exercises are always included. Select all that apply, or skip if you have none."],
  days: ["How many days can you train?", "Pick what's realistic, not ideal. Consistency wins.", "A “session” is one workout. Rest days in between help your muscles recover and get stronger."],
  minutes: ["How long per session?", "Including warm-up and rest between exercises."],
  limits: ["Anything we should be gentle with?", "We'll swap movements that commonly aggravate these. Skip if none."],
  body: ["About your body", "We use these to estimate how much energy (calories) your body uses each day. Only you can see them.", "Not sure of your exact weight or height? A close estimate is fine — you can update it later."],
  activity: ["How active is your day?", "Think about your normal day outside of workouts — your job, walking and chores."],
  diet: ["How do you eat?", "We'll only suggest meals that fit your food preference.", "Allergies: tap any foods you must avoid. Skip if none."],
  meals: ["How many times a day do you like to eat?", "There's no best number — choose what suits your routine."],
  health: ["Anything that affects your food?", "Some conditions need personal advice, so we adjust what we show. Skip anything that doesn't apply."],
  readiness: ["Quick safety check", "Four yes/no questions trainers use before anyone starts exercising (the PAR-Q). Answer honestly."],
};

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
  const [loaded, setLoaded] = useState(false);
  const [a, setA] = useState<Answers>(EMPTY);

  // Resume saved answers (or pre-fill from an existing profile).
  useEffect(() => {
    api<{ answers: Partial<Answers> & Record<string, any>; step: number }>("/onboarding/draft")
      .then((d) => {
        const v = d.answers || {};
        setA((p) => ({
          ...p,
          ...v,
          name: v.name ?? (user?.name || ""),
          age: v.age != null ? String(v.age) : "",
          height_cm: v.height_cm != null ? String(v.height_cm) : "",
          weight_kg: v.weight_kg != null ? String(v.weight_kg) : "",
        }));
        setStep(d.step || 0);
      })
      .catch(() => setA((p) => ({ ...p, name: user?.name || "" })))
      .finally(() => setLoaded(true));
  }, [user?.name]);

  const steps = useMemo(
    () => ["name", "goal", "experience", "environment", ...(a.environment === "home" ? ["equipment"] : []), "days", "minutes", "limits", "body", "activity", "diet", "meals", "health", "readiness"],
    [a.environment],
  );
  const idx = Math.min(step, steps.length - 1);
  const current = steps[idx];
  const flagged = Object.values(a.readiness).some(Boolean);
  const num = (v: string) => Number(v.replace(",", "."));
  const bodyErr = (() => {
    if (current !== "body") return "";
    if (a.age && !(num(a.age) >= 13 && num(a.age) <= 100)) return "Age must be between 13 and 100";
    if (a.height_cm && !(num(a.height_cm) >= 90 && num(a.height_cm) <= 250)) return "Height should be in centimetres, between 90 and 250";
    if (a.weight_kg && !(num(a.weight_kg) >= 25 && num(a.weight_kg) <= 400)) return "Weight should be in kilograms, between 25 and 400";
    return "";
  })();

  const canContinue = (() => {
    switch (current) {
      case "name": return !!a.name.trim();
      case "goal": return !!a.goal;
      case "experience": return !!a.experience;
      case "environment": return !!a.environment;
      case "days": return !!a.days_per_week;
      case "minutes": return !!a.session_minutes;
      case "body": return !!a.sex && !!a.age && !!a.height_cm && !!a.weight_kg && !bodyErr;
      case "activity": return !!a.activity_level;
      case "diet": return !!a.diet_type;
      case "meals": return !!a.meals_per_day;
      case "health": return a.sex !== "female" || a.pregnancy !== "not_applicable";
      case "readiness": return READINESS.every((r) => r.key in a.readiness) && (!flagged || a.safety_acknowledged);
      default: return true;
    }
  })();

  const save = (nextStep: number, answers = a) => api("/onboarding/draft", { method: "PUT", body: { answers, step: nextStep } }).catch(() => undefined);

  const toggle = (key: "equipment" | "limitations" | "allergies" | "medical_conditions", v: string) =>
    setA((p) => ({ ...p, [key]: p[key].includes(v) ? p[key].filter((x) => x !== v) : [...p[key], v] }));

  const submit = async () => {
    setLoading(true);
    try {
      await api("/onboarding", {
        method: "POST",
        body: {
          ...a,
          name: a.name.trim(),
          equipment: a.environment === "gym" ? [] : a.equipment,
          age: Math.round(num(a.age)),
          height_cm: num(a.height_cm),
          weight_kg: num(a.weight_kg),
          pregnancy: a.sex === "female" ? a.pregnancy : "not_applicable",
        },
      });
      await refresh();
      await Promise.all(["plan", "onboarding-preview", "nutrition-targets"].map((k) => qc.invalidateQueries({ queryKey: [k] })));
      router.replace("/preview/workout");
    } catch (e: any) {
      toast.show(e.message, "error");
    } finally {
      setLoading(false);
    }
  };

  const next = () => {
    if (idx === steps.length - 1) return submit();
    setStep(idx + 1);
    save(idx + 1);
  };
  const back = () => {
    if (idx === 0) return router.canGoBack() ? router.back() : null;
    setStep(idx - 1);
    save(idx - 1);
  };

  const single = (opts: Opt[], key: "goal" | "experience" | "environment" | "days_per_week" | "session_minutes" | "sex" | "activity_level" | "diet_type" | "meals_per_day" | "pregnancy") =>
    opts.map((o) => (
      <OptionCard key={String(o.value)} label={o.label} description={o.description} icon={o.icon} selected={a[key] === o.value} onPress={() => setA((p) => ({ ...p, [key]: o.value }))} testID={`onboarding-option-${key}-${o.value}`} />
    ));

  if (!loaded) return <Loading label="Loading your answers…" />;

  const [title, sub, help] = TITLES[current];
  return (
    <View style={s.root}>
      <View style={[s.top, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable onPress={back} style={s.backBtn} testID="onboarding-back-button" hitSlop={8} accessibilityLabel="Back">
          <Icon name="chevron-back" size={22} />
        </Pressable>
        <View style={s.progressTrack}>
          <View style={[s.progressFill, { width: `${((idx + 1) / steps.length) * 100}%` }]} testID="onboarding-progress-bar" />
        </View>
        <Text style={s.stepText} testID="onboarding-step-count">
          {idx + 1}/{steps.length}
        </Text>
      </View>
      <KeyboardAwareScrollView bottomOffset={24} contentContainerStyle={s.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <JourneyProgress current={1} />
        <Animated.View key={current} entering={FadeInRight.duration(300)} style={[s.gap, { marginTop: spacing.lg }]}>
          {current !== "name" && a.name ? <Text style={s.hello}>{a.name.trim()},</Text> : null}
          <Text style={s.title} testID="onboarding-question-title">{title}</Text>
          <Text style={s.sub}>{sub}</Text>
          {help ? (
            <View style={s.help} testID="onboarding-help">
              <Icon name="information-circle-outline" size={18} color={colors.brandPrimary} />
              <Text style={s.helpText}>{help}</Text>
            </View>
          ) : null}
          <View style={s.options}>
            {current === "name" && <Field label="First name" value={a.name} onChangeText={(v) => setA((p) => ({ ...p, name: v }))} placeholder="Your name" autoComplete="given-name" testID="onboarding-name-input" maxLength={60} returnKeyType="next" onSubmitEditing={() => canContinue && next()} />}
            {current === "goal" && <GoalCards value={a.goal || null} onChange={(v) => setA((p) => ({ ...p, goal: v ?? "" }))} testIDPrefix="onboarding-option-goal" />}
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
            {current === "body" && (
              <>
                <Text style={s.groupLabel}>Sex (used in the calorie formula)</Text>
                {single(SEX, "sex")}
                <Field label="Age (years)" value={a.age} onChangeText={(v) => setA((p) => ({ ...p, age: v.replace(/\D/g, "") }))} keyboardType="number-pad" maxLength={3} placeholder="e.g. 28" testID="onboarding-age-input" />
                <Field label="Height (cm)" value={a.height_cm} onChangeText={(v) => setA((p) => ({ ...p, height_cm: v.replace(/[^\d.,]/g, "") }))} keyboardType="decimal-pad" maxLength={5} placeholder="e.g. 165 (5 ft 5 in)" testID="onboarding-height-input" />
                <Field label="Weight (kg)" value={a.weight_kg} onChangeText={(v) => setA((p) => ({ ...p, weight_kg: v.replace(/[^\d.,]/g, "") }))} keyboardType="decimal-pad" maxLength={5} placeholder="e.g. 70" testID="onboarding-weight-input" />
                {bodyErr ? <Text style={s.error} testID="onboarding-body-error">{bodyErr}</Text> : null}
              </>
            )}
            {current === "activity" && single(ACTIVITY, "activity_level")}
            {current === "diet" && (
              <>
                {single(DIETS, "diet_type")}
                <Text style={s.groupLabel}>Food allergies</Text>
                <View style={s.chips}>
                  {ALLERGIES.map(([k, l]) => <Chip key={k} label={l} selected={a.allergies.includes(k)} onPress={() => toggle("allergies", k)} testID={`onboarding-allergy-${k}`} />)}
                </View>
              </>
            )}
            {current === "meals" && single(MEALS, "meals_per_day")}
            {current === "health" && (
              <>
                <Text style={s.groupLabel}>Health conditions</Text>
                <View style={s.chips}>
                  {MEDICAL.map(([k, l]) => <Chip key={k} label={l} selected={a.medical_conditions.includes(k)} onPress={() => toggle("medical_conditions", k)} testID={`onboarding-medical-${k}`} />)}
                </View>
                {a.sex === "female" ? (
                  <>
                    <Text style={s.groupLabel}>Are you pregnant or breastfeeding?</Text>
                    {single(PREGNANCY, "pregnancy")}
                  </>
                ) : null}
                <OptionCard
                  multi
                  label="I've had a difficult relationship with food"
                  description="If yes, we won't show calorie numbers — just balanced meal ideas."
                  selected={a.ed_concern}
                  onPress={() => setA((p) => ({ ...p, ed_concern: !p.ed_concern }))}
                  testID="onboarding-ed-concern"
                />
              </>
            )}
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
      </KeyboardAwareScrollView>
      <View style={[s.footer, { paddingBottom: insets.bottom + spacing.lg }]}>
        <Button
          title={
            idx === steps.length - 1
              ? "Build my plan"
              : (current === "limits" && a.limitations.length === 0) || (current === "equipment" && a.equipment.length === 0) || (current === "health" && !a.medical_conditions.length && !a.ed_concern && a.sex !== "female")
                ? "None of these — continue"
                : "Continue"
          }
          onPress={next}
          disabled={!canContinue}
          loading={loading}
          icon={idx === steps.length - 1 ? "sparkles" : "arrow-forward"}
          testID="onboarding-continue-button"
        />
        <Text style={s.saved}>Your answers are saved as you go.</Text>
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
  stepText: { color: c.muted, fontSize: font.sm, width: 40, textAlign: "right" },
  content: { padding: spacing.xl, paddingBottom: spacing.xxxl, maxWidth: 640, width: "100%", alignSelf: "center" },
  gap: { gap: spacing.sm },
  hello: { color: c.brandTertiary, fontSize: font.lg },
  title: { color: c.onSurface, fontSize: 28, lineHeight: 34, fontWeight: "500" },
  sub: { color: c.muted, fontSize: font.lg, lineHeight: 24 },
  help: { flexDirection: "row", gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: c.brandPrimarySoft, marginTop: spacing.xs },
  helpText: { color: c.onSurface, fontSize: font.sm, lineHeight: 19, flex: 1 },
  options: { gap: spacing.md, marginTop: spacing.lg },
  groupLabel: { color: c.muted, fontSize: font.sm, letterSpacing: 0.5, marginTop: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  error: { color: c.error, fontSize: font.base },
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
  footer: { paddingHorizontal: spacing.xl, paddingTop: spacing.md, backgroundColor: c.surface, borderTopWidth: 1, borderTopColor: c.border, gap: spacing.xs },
  saved: { color: c.muted, fontSize: font.sm, textAlign: "center" },
}));
