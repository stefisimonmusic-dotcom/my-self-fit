import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { ReactNode, useEffect, useState } from "react";
import { Pressable, Switch, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import {
  cmToFtIn,
  EQUIPMENT_LABEL,
  FitnessProfile,
  GENDER_LABEL,
  Illustration,
  kgTo,
  parseNum,
  toIsoDate,
  toKg,
  useFitnessProfile,
} from "@/src/body";
import { BodySilhouette } from "@/src/components/BodySilhouette";
import { GoalCards } from "@/src/components/GoalCards";
import { Button, Chip, ErrorState, Field, Header, Loading, OptionCard, tap, useToast } from "@/src/components/ui";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type Form = {
  ageMode: "age" | "dob";
  age: string;
  dobD: string;
  dobM: string;
  dobY: string;
  gender: string | null;
  gender_self: string;
  heightUnit: "cm" | "ft";
  heightCm: string;
  ft: string;
  inch: string;
  weightUnit: "kg" | "lbs";
  weight: string;
  goalWeight: string;
  primary_goal: string | null;
  secondary_goal: string | null;
  experience: string | null;
  environment: string | null;
  equipment: string[];
  days_per_week: number | null;
  session_minutes: number | null;
  illustration: Illustration;
};

const r1 = (n: number) => String(Math.round(n * 10) / 10);

function initForm(p: FitnessProfile): Form {
  const [y, m, d] = (p.dob ?? "").split("-");
  const fi = p.height_cm ? cmToFtIn(p.height_cm) : null;
  return {
    ageMode: p.dob ? "dob" : "age",
    age: p.age ? String(p.age) : "",
    dobD: d ?? "",
    dobM: m ?? "",
    dobY: y ?? "",
    gender: p.gender,
    gender_self: (p as any).gender_self ?? "",
    heightUnit: p.height_unit ?? "cm",
    heightCm: p.height_cm ? String(Math.round(p.height_cm)) : "",
    ft: fi ? String(fi.ft) : "",
    inch: fi ? String(fi.inch) : "",
    weightUnit: p.weight_unit ?? "kg",
    weight: p.weight_kg ? r1(kgTo(p.weight_kg, p.weight_unit)) : "",
    goalWeight: p.goal_weight_kg ? r1(kgTo(p.goal_weight_kg, p.weight_unit)) : "",
    primary_goal: p.primary_goal,
    secondary_goal: p.secondary_goal,
    experience: p.experience,
    environment: p.environment,
    equipment: p.equipment ?? [],
    days_per_week: p.days_per_week,
    session_minutes: p.session_minutes,
    illustration: p.illustration ?? "neutral",
  };
}

const TRAINING: (keyof Form)[] = ["primary_goal", "experience", "environment", "equipment", "days_per_week", "session_minutes"];

export default function EditFitnessProfile() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const { refresh } = useAuth();
  const { data, isLoading, error, refetch } = useFitnessProfile();
  const [f, setF] = useState<Form | null>(null);
  const [initial, setInitial] = useState<Form | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [regen, setRegen] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data && !f) {
      const init = initForm(data);
      setF(init);
      setInitial(init);
    }
  }, [data, f]);

  if (isLoading || (data && !f)) return <Loading />;
  if (error || !data || !f) return <ErrorState message="Unable to load your profile" onRetry={refetch} />;

  const set = (patch: Partial<Form>) => setF((p) => ({ ...p!, ...patch }));
  const trainingChanged = data.exists && initial ? TRAINING.some((k) => JSON.stringify(f[k]) !== JSON.stringify(initial[k])) : false;

  const switchHeight = (u: "cm" | "ft") => {
    if (u === f.heightUnit) return;
    if (u === "ft") {
      const cm = parseNum(f.heightCm);
      const fi = cm ? cmToFtIn(cm) : null;
      set({ heightUnit: u, ft: fi ? String(fi.ft) : "", inch: fi ? String(fi.inch) : "" });
    } else {
      const ft = parseNum(f.ft) ?? 0;
      const inch = parseNum(f.inch) ?? 0;
      set({ heightUnit: u, heightCm: ft || inch ? String(Math.round(ft * 30.48 + inch * 2.54)) : "" });
    }
  };

  const switchWeight = (u: "kg" | "lbs") => {
    if (u === f.weightUnit) return;
    const conv = (v: string) => {
      const n = parseNum(v);
      return n == null ? "" : r1(kgTo(toKg(n, f.weightUnit), u));
    };
    set({ weightUnit: u, weight: conv(f.weight), goalWeight: conv(f.goalWeight) });
  };

  const save = async () => {
    const e: Record<string, string> = {};
    const body: any = { gender: f.gender, gender_self: f.gender === "self_describe" ? f.gender_self.trim() || null : null, height_unit: f.heightUnit, weight_unit: f.weightUnit, illustration: f.illustration };
    if (f.ageMode === "age") {
      const a = parseNum(f.age);
      if (!a || a < 13 || a > 100 || !Number.isInteger(a)) e.age = "Enter an age between 13 and 100";
      else body.age = a;
      body.dob = null;
    } else {
      const iso = toIsoDate(f.dobD, f.dobM, f.dobY);
      if (!iso) e.age = "Enter a valid date of birth";
      else body.dob = iso;
      body.age = null;
    }
    const cm = f.heightUnit === "cm" ? parseNum(f.heightCm) : (parseNum(f.ft) ?? 0) * 30.48 + (parseNum(f.inch) ?? 0) * 2.54;
    if (!cm || cm < 90 || cm > 250) e.height = "Enter a height between 90–250 cm (2′11″–8′2″)";
    else body.height_cm = Math.round(cm * 10) / 10;
    const w = parseNum(f.weight);
    const wkg = w != null ? toKg(w, f.weightUnit) : null;
    if (!wkg || wkg < 25 || wkg > 400) e.weight = `Enter a weight between ${f.weightUnit === "kg" ? "25–400 kg" : "55–880 lbs"}`;
    else body.weight_kg = Math.round(wkg * 10) / 10;
    if (f.goalWeight.trim()) {
      const g = parseNum(f.goalWeight);
      const gkg = g != null ? toKg(g, f.weightUnit) : null;
      if (!gkg || gkg < 25 || gkg > 400) e.goalWeight = "Enter a realistic goal weight or leave it blank";
      else body.goal_weight_kg = Math.round(gkg * 10) / 10;
    } else body.goal_weight_kg = null;
    if (!f.primary_goal) e.goal = "Choose a primary goal";
    if (!f.experience) e.experience = "Choose your experience level";
    if (!f.environment) e.environment = "Choose where you train";
    if (!f.days_per_week) e.days = "Choose workout days per week";
    if (!f.session_minutes) e.minutes = "Choose a workout duration";
    setErrors(e);
    const first = Object.values(e)[0];
    if (first) return toast.show(first, "error");

    Object.assign(body, {
      primary_goal: f.primary_goal,
      secondary_goal: f.secondary_goal,
      experience: f.experience,
      environment: f.environment,
      equipment: f.environment === "home" ? f.equipment : [],
      days_per_week: f.days_per_week,
      session_minutes: f.session_minutes,
      regenerate_plan: trainingChanged && regen,
    });
    setSaving(true);
    try {
      const res = await api<{ plan_regenerated: boolean }>("/fitness-profile", { method: "PUT", body });
      await Promise.all([qc.invalidateQueries({ queryKey: ["fitness-profile"] }), qc.invalidateQueries({ queryKey: ["plan"] }), refresh()]);
      toast.show(res.plan_regenerated ? "Profile saved — your plan was updated" : "Fitness profile saved", "success");
      if (router.canGoBack()) router.back();
      else router.replace("/body-profile");
    } catch (err: any) {
      toast.show(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={s.root}>
      <Header title={data.exists ? "Edit fitness profile" : "Create fitness profile"} subtitle="Only you can see this information" />
      <KeyboardAwareScrollView bottomOffset={96} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Section title="About you">
          <View style={s.row}>
            <Chip label="Age" selected={f.ageMode === "age"} onPress={() => set({ ageMode: "age" })} testID="fp-age-mode-age" />
            <Chip label="Date of birth" selected={f.ageMode === "dob"} onPress={() => set({ ageMode: "dob" })} testID="fp-age-mode-dob" />
          </View>
          {f.ageMode === "age" ? (
            <Field label="Age" value={f.age} onChangeText={(t) => set({ age: t.replace(/[^0-9]/g, "") })} keyboardType="number-pad" maxLength={3} placeholder="e.g. 29" error={errors.age} testID="fp-age-input" />
          ) : (
            <View style={s.fieldGap}>
              <Text style={s.label}>DATE OF BIRTH</Text>
              <View style={s.row}>
                <Field label="Day" value={f.dobD} onChangeText={(t) => set({ dobD: t.replace(/\D/g, "") })} keyboardType="number-pad" maxLength={2} placeholder="DD" testID="fp-dob-day-input" style={s.dateInput} />
                <Field label="Month" value={f.dobM} onChangeText={(t) => set({ dobM: t.replace(/\D/g, "") })} keyboardType="number-pad" maxLength={2} placeholder="MM" testID="fp-dob-month-input" style={s.dateInput} />
                <Field label="Year" value={f.dobY} onChangeText={(t) => set({ dobY: t.replace(/\D/g, "") })} keyboardType="number-pad" maxLength={4} placeholder="YYYY" testID="fp-dob-year-input" style={s.yearInput} />
              </View>
              {errors.age ? <Text style={s.err}>{errors.age}</Text> : null}
            </View>
          )}
          <Text style={s.label}>GENDER (OPTIONAL)</Text>
          <View style={s.wrap}>
            {Object.entries(GENDER_LABEL).map(([k, v]) => (
              <Chip key={k} label={v} selected={f.gender === k} onPress={() => set({ gender: f.gender === k ? null : k })} testID={`fp-gender-${k}`} />
            ))}
          </View>
          {f.gender === "self_describe" ? <Field label="How do you describe your gender?" value={f.gender_self} onChangeText={(t) => set({ gender_self: t })} maxLength={40} testID="fp-gender-self-input" /> : null}
        </Section>

        <Section title="Body">
          <View style={s.unitRow}>
            <Text style={s.label}>HEIGHT</Text>
            <View style={s.row}>
              <Chip label="cm" selected={f.heightUnit === "cm"} onPress={() => switchHeight("cm")} testID="fp-height-unit-cm" />
              <Chip label="ft / in" selected={f.heightUnit === "ft"} onPress={() => switchHeight("ft")} testID="fp-height-unit-ft" />
            </View>
          </View>
          {f.heightUnit === "cm" ? (
            <Field label="Height (cm)" value={f.heightCm} onChangeText={(t) => set({ heightCm: t.replace(/[^0-9.]/g, "") })} keyboardType="decimal-pad" placeholder="e.g. 168" error={errors.height} testID="fp-height-cm-input" />
          ) : (
            <View style={s.fieldGap}>
              <View style={s.row}>
                <View style={s.flex}>
                  <Field label="Feet" value={f.ft} onChangeText={(t) => set({ ft: t.replace(/\D/g, "") })} keyboardType="number-pad" maxLength={1} placeholder="5" testID="fp-height-ft-input" />
                </View>
                <View style={s.flex}>
                  <Field label="Inches" value={f.inch} onChangeText={(t) => set({ inch: t.replace(/\D/g, "") })} keyboardType="number-pad" maxLength={2} placeholder="7" testID="fp-height-in-input" />
                </View>
              </View>
              {errors.height ? <Text style={s.err}>{errors.height}</Text> : null}
            </View>
          )}
          <View style={s.unitRow}>
            <Text style={s.label}>WEIGHT</Text>
            <View style={s.row}>
              <Chip label="kg" selected={f.weightUnit === "kg"} onPress={() => switchWeight("kg")} testID="fp-weight-unit-kg" />
              <Chip label="lbs" selected={f.weightUnit === "lbs"} onPress={() => switchWeight("lbs")} testID="fp-weight-unit-lbs" />
            </View>
          </View>
          <View style={s.row}>
            <View style={s.flex}>
              <Field label={`Current (${f.weightUnit})`} value={f.weight} onChangeText={(t) => set({ weight: t.replace(/[^0-9.,]/g, "") })} keyboardType="decimal-pad" placeholder={f.weightUnit === "kg" ? "e.g. 68" : "e.g. 150"} testID="fp-weight-input" />
            </View>
            <View style={s.flex}>
              <Field label={`Goal (optional)`} value={f.goalWeight} onChangeText={(t) => set({ goalWeight: t.replace(/[^0-9.,]/g, "") })} keyboardType="decimal-pad" placeholder="—" testID="fp-goal-weight-input" />
            </View>
          </View>
          {errors.weight ? <Text style={s.err}>{errors.weight}</Text> : null}
          {errors.goalWeight ? <Text style={s.err}>{errors.goalWeight}</Text> : null}
        </Section>

        <Section title="Profile illustration" sub="Choose how your body profile is displayed. It's for display only and never used to estimate anything.">
          <View style={s.row}>
            {(["female", "male", "neutral"] as Illustration[]).map((v) => (
              <Pressable
                key={v}
                testID={`fp-illustration-${v}`}
                onPress={() => {
                  tap();
                  set({ illustration: v });
                }}
                style={[s.illus, f.illustration === v && s.illusOn]}
              >
                <BodySilhouette variant={v} view="front" height={110} />
                <Text style={[s.illusText, f.illustration === v && { color: colors.brandPrimary }]}>{v[0].toUpperCase() + v.slice(1)}</Text>
              </Pressable>
            ))}
          </View>
        </Section>

        <Section title="Primary fitness goal">
          <GoalCards value={f.primary_goal} onChange={(v) => set({ primary_goal: v, secondary_goal: f.secondary_goal === v ? null : f.secondary_goal })} testIDPrefix="fp-primary-goal" />
          {errors.goal ? <Text style={s.err}>{errors.goal}</Text> : null}
        </Section>
        <Section title="Secondary goal (optional)" sub="Tap again to clear.">
          <GoalCards value={f.secondary_goal} onChange={(v) => set({ secondary_goal: v })} exclude={f.primary_goal} allowClear compact testIDPrefix="fp-secondary-goal" />
        </Section>

        <Section title="Training">
          <Text style={s.label}>EXPERIENCE LEVEL</Text>
          {[
            ["new", "Brand new", "I've never followed a training plan"],
            ["some", "Some experience", "I've trained on and off before"],
            ["experienced", "Experienced", "I train regularly and know the main lifts"],
          ].map(([k, l, d]) => (
            <OptionCard key={k} label={l} description={d} selected={f.experience === k} onPress={() => set({ experience: k })} testID={`fp-experience-${k}`} />
          ))}
          {errors.experience ? <Text style={s.err}>{errors.experience}</Text> : null}
          <Text style={s.label}>PREFERRED ENVIRONMENT</Text>
          <View style={s.row}>
            <View style={s.flex}>
              <OptionCard label="Home" icon="home-outline" selected={f.environment === "home"} onPress={() => set({ environment: "home" })} testID="fp-environment-home" />
            </View>
            <View style={s.flex}>
              <OptionCard label="Gym" icon="business-outline" selected={f.environment === "gym"} onPress={() => set({ environment: "gym" })} testID="fp-environment-gym" />
            </View>
          </View>
          {errors.environment ? <Text style={s.err}>{errors.environment}</Text> : null}
          {f.environment === "home" ? (
            <>
              <Text style={s.label}>AVAILABLE EQUIPMENT (BODYWEIGHT ALWAYS INCLUDED)</Text>
              <View style={s.wrap}>
                {Object.entries(EQUIPMENT_LABEL).map(([k, v]) => (
                  <Chip
                    key={k}
                    label={v}
                    selected={f.equipment.includes(k)}
                    onPress={() => set({ equipment: f.equipment.includes(k) ? f.equipment.filter((x) => x !== k) : [...f.equipment, k] })}
                    testID={`fp-equipment-${k}`}
                  />
                ))}
              </View>
            </>
          ) : f.environment === "gym" ? (
            <Text style={s.sub}>Gym access includes machines, barbells, dumbbells, benches, bands and kettlebells.</Text>
          ) : null}
          <Text style={s.label}>WORKOUT DAYS PER WEEK</Text>
          <View style={s.row}>
            {[2, 3, 4, 5].map((d) => (
              <Chip key={d} label={`${d} days`} selected={f.days_per_week === d} onPress={() => set({ days_per_week: d })} testID={`fp-days-${d}`} />
            ))}
          </View>
          {errors.days ? <Text style={s.err}>{errors.days}</Text> : null}
          <Text style={s.label}>PREFERRED DURATION</Text>
          <View style={s.row}>
            {[20, 30, 45, 60].map((m) => (
              <Chip key={m} label={`${m} min`} selected={f.session_minutes === m} onPress={() => set({ session_minutes: m })} testID={`fp-minutes-${m}`} />
            ))}
          </View>
          {errors.minutes ? <Text style={s.err}>{errors.minutes}</Text> : null}
          {trainingChanged ? (
            <View style={s.regen} testID="fp-regenerate-row">
              <View style={s.flex}>
                <Text style={s.regenTitle}>Update my workout plan to match</Text>
                <Text style={s.sub}>Your training answers changed. We&apos;ll rebuild your weekly plan.</Text>
              </View>
              <Switch
                testID="fp-regenerate-switch"
                value={regen}
                onValueChange={setRegen}
                trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }}
                thumbColor={colors.onSurface}
                {...({ activeThumbColor: colors.onSurface } as object)}
              />
            </View>
          ) : null}
        </Section>
      </KeyboardAwareScrollView>
      <View style={[s.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Button title="Save fitness profile" icon="checkmark" onPress={save} loading={saving} testID="fp-save-button" />
      </View>
    </View>
  );
}

function Section({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  const s = useStyles();
  return (
    <View style={s.section}>
      <Text style={s.sectionTitle}>{title}</Text>
      {sub ? <Text style={s.sub}>{sub}</Text> : null}
      {children}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.xl, paddingBottom: spacing.xxl },
  section: { gap: spacing.md },
  sectionTitle: { color: c.onSurface, fontSize: font.xl, fontWeight: "500" },
  sub: { color: c.muted, fontSize: font.sm, lineHeight: 18 },
  label: { color: c.muted, fontSize: font.sm, letterSpacing: 0.5 },
  row: { flexDirection: "row", gap: spacing.sm },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  unitRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  fieldGap: { gap: spacing.xs },
  dateInput: { width: 72, textAlign: "center" },
  yearInput: { width: 104, textAlign: "center" },
  err: { color: c.error, fontSize: font.sm },
  illus: { flex: 1, alignItems: "center", paddingVertical: spacing.md, borderRadius: radius.lg, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surfaceSecondary, gap: spacing.xs },
  illusOn: { borderColor: c.brandPrimary, backgroundColor: c.brandPrimarySoft },
  illusText: { color: c.onSurface, fontSize: font.sm },
  regen: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: c.brandTertiarySoft, borderWidth: 1, borderColor: c.brandTertiary },
  regenTitle: { color: c.onSurface, fontSize: font.base, fontWeight: "500" },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.surface },
}));
