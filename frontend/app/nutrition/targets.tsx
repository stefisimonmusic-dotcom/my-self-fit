import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, Card, ErrorState, Header, Loading } from "@/src/components/ui";
import { useTargets } from "@/src/nutrition";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

const fmtDate = (d: string) => new Date(d + "T00:00").toLocaleDateString(undefined, { month: "short", year: "numeric" });

export default function Targets() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { data: t, isLoading, error, refetch } = useTargets();
  const [showMath, setShowMath] = useState(false);

  if (isLoading) return <Loading />;
  if (error || !t) return <ErrorState message="Unable to calculate targets" onRetry={refetch} />;

  if (!t.ready)
    return (
      <View style={s.root}>
        <Header title="Your targets" />
        <View style={s.content}>
          <Text style={s.muted}>We need a little more information: {t.missing.join(", ").replace("nutrition_setup", "nutrition setup")}.</Text>
          {t.missing.some((m: string) => m !== "nutrition_setup") ? <Button title="Complete fitness profile" onPress={() => router.push("/fitness-profile")} testID="targets-fitness-button" /> : null}
          <Button title="Nutrition setup" variant="secondary" onPress={() => router.push("/nutrition/setup")} testID="targets-setup-button" />
        </View>
      </View>
    );

  const m = t.macros;
  const range = t.inputs.setting === "range" || t.inputs.setting === "unsure";
  const tl = t.timeline;
  return (
    <View style={s.root}>
      <Header title="Your targets" subtitle="Estimates, not medical measurements" right={<Pressable onPress={() => router.push("/nutrition/setup")} testID="targets-edit-button" hitSlop={8}><Text style={s.link}>Edit</Text></Pressable>} />
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]}>
        {t.safety.map((x: string) => <Card key={x} style={s.safety}><Text style={s.body}>{x}</Text></Card>)}
        {!t.hide_numbers ? (
          <>
            <Card testID="targets-energy-card">
              <Text style={s.label}>YOUR ESTIMATED DAILY ENERGY</Text>
              <View style={s.grid}>
                <Stat k="BMI estimate" v={String(t.bmi)} id="targets-bmi" />
                <Stat k="BMR" v={range ? `${t.bmr_range[0]}–${t.bmr_range[1]}` : `${t.bmr}`} u="kcal" id="targets-bmr" />
                <Stat k="TDEE / maintenance" v={range ? `${t.tdee_range[0]}–${t.tdee_range[1]}` : `${t.tdee}`} u="kcal" id="targets-tdee" />
                <Stat k="Daily target" v={t.calorie_target ? `${t.calorie_target}` : "—"} u="kcal" id="targets-calories" accent />
              </View>
              {range ? <Text style={s.muted} testID="targets-range-note">Female equation: {t.bmr_female} kcal · Male equation: {t.bmr_male} kcal. Your targets use the midpoint ({t.bmr} kcal BMR).</Text> : null}
              <Text style={s.body}><Text style={s.b}>BMR</Text> is the energy your body uses at complete rest. <Text style={s.b}>TDEE</Text> adds everyday movement and exercise (BMR × {t.inputs.factor} for your activity level). Eating around your TDEE roughly maintains your weight.</Text>
            </Card>
            {m ? (
              <Card testID="targets-macro-card">
                <Text style={s.label}>DAILY MACROS</Text>
                <View style={s.grid}>
                  <Stat k="Protein" v={`${m.protein_g}`} u="g" id="targets-protein" />
                  <Stat k="Carbs" v={`${m.carbs_g}`} u="g" id="targets-carbs" />
                  <Stat k="Fat" v={`${m.fat_g}`} u="g" id="targets-fat" />
                  <Stat k="Fibre" v={`${m.fibre_g}`} u="g" id="targets-fibre" />
                  <Stat k="Water" v={`${(m.water_ml / 1000).toFixed(1)}`} u="L" id="targets-water" />
                  <Stat k="Macro total" v={`${m.macro_kcal}`} u="kcal" id="targets-macro-total" />
                </View>
                <Pressable onPress={() => setShowMath(!showMath)} testID="targets-show-math"><Text style={s.link}>{showMath ? "Hide" : "Show"} how we calculated this</Text></Pressable>
                {showMath ? (
                  <View style={s.math} testID="targets-math">
                    <Text style={s.body}>BMR (Mifflin-St Jeor): 10 × {t.inputs.weight_kg} kg + 6.25 × {t.inputs.height_cm} cm − 5 × {t.inputs.age} {t.inputs.setting === "male" ? "+ 5" : t.inputs.setting === "female" ? "− 161" : "(+5 male / −161 female, midpoint)"} = {t.bmr} kcal</Text>
                    <Text style={s.body}>TDEE: {t.bmr} × {t.inputs.factor} = {t.tdee} kcal</Text>
                    <Text style={s.body}>Protein: {m.explain.protein}</Text>
                    <Text style={s.body}>Fat: {m.explain.fat}</Text>
                    <Text style={s.body}>Carbs: {m.explain.carbs}</Text>
                    <Text style={s.muted}>Protein & carbs = 4 kcal/g, fat = 9 kcal/g. {m.rounding_diff ? `Rounding leaves a ${m.rounding_diff} kcal difference.` : "Macros add up exactly to your target."}</Text>
                  </View>
                ) : null}
              </Card>
            ) : null}
            {t.exercise_estimate_week ? <Text style={s.muted}>Your workouts burn roughly {t.exercise_estimate_week} kcal/week (estimate). This is already part of your activity level, so it isn&apos;t added again.</Text> : null}
          </>
        ) : null}
        {t.notes.map((x: string) => <Text key={x} style={s.note}>• {x}</Text>)}

        {tl && !tl.recomp && !t.hide_numbers ? (
          <Card testID="targets-timeline-card">
            <Text style={s.label}>ESTIMATED TIMELINE</Text>
            <Text style={s.big} testID="targets-timeline-weeks">About {tl.weeks_range[0]}–{tl.weeks_range[1]} weeks</Text>
            <Text style={s.muted}>{tl.current_kg} kg → {tl.goal_kg} kg ({tl.difference_kg} kg) at ~{Math.abs(tl.weekly_kg)} kg/week · roughly {fmtDate(tl.date_range[0])} – {fmtDate(tl.date_range[1])}</Text>
            <View style={s.timeline}>
              <Node label="Start" sub={`${tl.current_kg} kg`} on />
              {tl.milestones.slice(0, 6).map((ms: any) => <Node key={ms.month} label={`Month ${ms.month}`} sub={`${ms.range[0]}–${ms.range[1]} kg`} />)}
              <Node label="Goal range" sub={`${tl.goal_kg} kg`} accent />
            </View>
            {tl.observed ? <Text style={s.body} testID="targets-observed">Based on your logged weights (~{tl.observed.weekly_kg} kg/week), you may get there in about {tl.observed.weeks_range[0]}–{tl.observed.weeks_range[1]} weeks.</Text> : null}
            <Text style={s.muted}>This is a range, not a deadline. Water, adherence, training, sleep and metabolic adaptation all affect progress.</Text>
          </Card>
        ) : tl?.recomp ? <Card><Text style={s.body}>Recomposition doesn&apos;t have a set end date. Track strength, measurements and how clothes fit alongside weight.</Text></Card> : null}

        {t.history?.length > 1 && !t.hide_numbers ? (
          <Card testID="targets-history">
            <Text style={s.label}>CALCULATION HISTORY</Text>
            {t.history.slice(0, 8).map((h: any) => (
              <View key={h.created_at} style={s.hist}><Text style={s.body}>{new Date(h.created_at).toLocaleDateString()}</Text><Text style={s.muted}>{h.weight_kg} kg · TDEE {h.tdee} · target {h.calorie_target ?? "—"}</Text></View>
            ))}
          </Card>
        ) : null}
        <Button title="Open meal plan" icon="restaurant-outline" onPress={() => router.push("/nutrition/meal-plan")} testID="targets-meal-plan-button" />
      </ScrollView>
    </View>
  );

  function Stat({ k, v, u, id, accent }: { k: string; v: string; u?: string; id: string; accent?: boolean }) {
    return <View style={s.stat} testID={id}><Text style={[s.statV, accent && { color: colors.brandPrimary }]}>{v}<Text style={s.unit}>{u ? ` ${u}` : ""}</Text></Text><Text style={s.muted}>{k}</Text></View>;
  }
  function Node({ label, sub, on, accent }: { label: string; sub: string; on?: boolean; accent?: boolean }) {
    return <View style={s.node}><View style={[s.dot, (on || accent) && { backgroundColor: accent ? colors.brandTertiary : colors.brandPrimary }]} /><View><Text style={s.body}>{label}</Text><Text style={s.muted}>{sub}</Text></View></View>;
  }
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: spacing.lg, gap: spacing.md },
  safety: { backgroundColor: c.brandTertiarySoft, borderColor: c.brandTertiary },
  label: { color: c.muted, fontSize: 11, letterSpacing: 1.5, marginBottom: spacing.sm },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: spacing.md, marginBottom: spacing.md },
  stat: { width: "50%" },
  statV: { color: c.onSurface, fontSize: font.xl, fontWeight: "500" },
  unit: { color: c.muted, fontSize: font.sm },
  body: { color: c.onSurface, fontSize: font.sm, lineHeight: 20 },
  b: { fontWeight: "500", color: c.brandPrimary },
  muted: { color: c.muted, fontSize: font.sm, lineHeight: 18 },
  note: { color: c.brandTertiary, fontSize: font.sm, lineHeight: 19 },
  link: { color: c.brandPrimary, fontSize: font.base, paddingVertical: spacing.sm },
  math: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: c.surfaceTertiary },
  big: { color: c.brandPrimary, fontSize: font.xxl, fontWeight: "500" },
  timeline: { marginVertical: spacing.md, borderLeftWidth: 2, borderLeftColor: c.border, marginLeft: 6, gap: spacing.md },
  node: { flexDirection: "row", gap: spacing.md, alignItems: "center", marginLeft: -7 },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: c.surfaceTertiary, borderWidth: 2, borderColor: c.brandPrimary },
  hist: { flexDirection: "row", justifyContent: "space-between", paddingVertical: spacing.xs, borderBottomWidth: 1, borderBottomColor: c.divider },
}));
