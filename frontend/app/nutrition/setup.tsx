import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { ReactNode, useEffect, useState } from "react";
import { Switch, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { Button, Chip, ErrorState, Field, Header, Loading, OptionCard, useToast } from "@/src/components/ui";
import { useNutritionProfile } from "@/src/nutrition";
import { font, makeStyles, spacing, useTheme } from "@/src/theme";

const O = (s: string) => s.split("|").map((x) => x.split(":") as [string, string]);
const SETTINGS = O("female:Female equation|male:Male equation|range:Show me an estimated range|unsure:I'm not sure");
const ACT = O("sedentary:Sedentary — mostly sitting, little exercise|light:Lightly active — light exercise 1–3 days/week|moderate:Moderately active — moderate exercise 3–5 days/week|very:Very active — hard exercise 6–7 days/week|extreme:Extremely active — physical work or intensive training");
const TRAIN = O("weights:Weight training|cardio:Cardio|crossfit:CrossFit|sports:Sports|pilates:Pilates|yoga:Yoga|home:Home workouts|combo:Combination");
const GOALS = O("fat_loss:Fat loss|muscle_gain:Muscle gain|recomp:Body recomposition|maintain:Maintain current weight|performance:Improve fitness & performance|strength:Improve strength|general:General health & fitness");
const RATES = O("conservative:Conservative — slow & steady|moderate:Moderate — recommended|faster:Faster — still within safe limits");
const DIETS = O("vegetarian:Vegetarian|vegan:Vegan|eggetarian:Eggetarian|non_veg:Non-vegetarian|pescatarian:Pescatarian|jain:Jain|mediterranean:Mediterranean|high_protein:High-protein|balanced:Balanced|low_carb:Low-carbohydrate|other:Other");
const CUIS = O("indian:Indian|north_indian:North Indian|south_indian:South Indian|bengali:Bengali|punjabi:Punjabi|gujarati:Gujarati|maharashtrian:Maharashtrian|thai:Thai|japanese:Japanese|continental:Continental|mediterranean:Mediterranean|other:Other");
const ALLERGY = O("dairy:Dairy|gluten:Gluten|nuts:Tree nuts|peanut:Peanuts|soy:Soy|egg:Egg|fish:Fish|shellfish:Shellfish|sesame:Sesame");
const INTOL = O("lactose:Lactose|gluten:Gluten");
const MED = O("diabetes:Diabetes|kidney:Kidney disease|heart:Heart condition|hypertension:High blood pressure|thyroid:Thyroid|pcos:PCOS|other:Other");
const PREG = O("not_applicable:Not applicable|none:No|pregnant:Pregnant|breastfeeding:Breastfeeding");
const PROT = O("dairy:Dairy|eggs:Eggs|chicken:Chicken|fish:Fish|meat:Red meat|legumes:Dal & legumes|soy:Soy & tofu|supplements:Protein powder");

export default function NutritionSetup() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = useNutritionProfile();
  const [f, setF] = useState<any>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data && !f) setF({ metabolic_setting: "unsure", activity_level: "", workout_frequency: 3, workout_minutes: 45, training_types: [], goal: "", rate: "moderate", diet_types: [], cuisines: [], likes: "", dislikes: "", allergies: [], intolerances: [], medical_conditions: [], pregnancy: "not_applicable", ed_concern: false, protein_sources: [], cooking_time: "moderate", budget: "medium", meals_per_day: 4, daily_steps: null, water_goal_ml: null, ...data });
  }, [data, f]);

  if (isLoading || (data && !f)) return <Loading />;
  if (error || !f) return <ErrorState message="Unable to load setup" onRetry={refetch} />;

  const set = (k: string, v: any) => setF((p: any) => ({ ...p, [k]: v }));
  const tog = (k: string, v: string) => set(k, f[k].includes(v) ? f[k].filter((x: string) => x !== v) : [...f[k], v]);
  const multi = (k: string, opts: [string, string][]) => <View style={s.wrap}>{opts.map(([v, l]) => <Chip key={v} label={l} selected={f[k].includes(v)} onPress={() => tog(k, v)} testID={`ns-${k}-${v}`} />)}</View>;
  const single = (k: string, opts: [string, string][]) => opts.map(([v, l]) => <OptionCard key={v} label={l} selected={f[k] === v} onPress={() => set(k, v)} testID={`ns-${k}-${v}`} />);

  const save = async () => {
    if (!f.activity_level) return toast.show("Choose your activity level", "error");
    if (!f.goal) return toast.show("Choose your goal", "error");
    setSaving(true);
    try {
      const { exists: _e, favourite_foods: _f, user_id: _u, updated_at: _t, ...body } = f;
      body.daily_steps = body.daily_steps ? Number(body.daily_steps) : null;
      body.water_goal_ml = body.water_goal_ml ? Number(body.water_goal_ml) : null;
      await api("/nutrition/profile", { method: "PUT", body });
      ["nutrition-profile", "targets", "diary", "meal-plan"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast.show("Saved — your targets are updated", "success");
      router.replace("/nutrition/targets");
    } catch (e: any) { toast.show(e.message, "error"); } finally { setSaving(false); }
  };

  return (
    <View style={s.root}>
      <Header title="Nutrition setup" subtitle="Private · used only to personalise your targets" />
      <KeyboardAwareScrollView bottomOffset={96} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Text style={s.muted}>Age, height, weight and goal weight come from your fitness profile.</Text>
        <Sec t="Which metabolic calculation setting would you prefer?" sub="Metabolic equations use different coefficients. This is separate from your gender identity — you can change it anytime.">{single("metabolic_setting", SETTINGS)}</Sec>
        <Sec t="Normal activity level">{single("activity_level", ACT)}</Sec>
        <Sec t="Training">
          <View style={s.row}>
            <View style={s.flex}><Field label="Workouts / week" value={String(f.workout_frequency ?? "")} onChangeText={(t) => set("workout_frequency", Number(t.replace(/\D/g, "")) || 0)} keyboardType="number-pad" testID="ns-workout-frequency" /></View>
            <View style={s.flex}><Field label="Minutes each" value={String(f.workout_minutes ?? "")} onChangeText={(t) => set("workout_minutes", Number(t.replace(/\D/g, "")) || 0)} keyboardType="number-pad" testID="ns-workout-minutes" /></View>
          </View>
          <Field label="Average daily steps (optional)" value={f.daily_steps ? String(f.daily_steps) : ""} onChangeText={(t) => set("daily_steps", t.replace(/\D/g, ""))} keyboardType="number-pad" placeholder="e.g. 6000" testID="ns-steps" />
          {multi("training_types", TRAIN)}
        </Sec>
        <Sec t="What do you want to achieve?">{single("goal", GOALS)}</Sec>
        {["fat_loss", "muscle_gain"].includes(f.goal) ? <Sec t="Preferred pace">{single("rate", RATES)}</Sec> : null}
        <Sec t="Diet preferences" sub="Select all that apply.">{multi("diet_types", DIETS)}</Sec>
        <Sec t="Cuisines you enjoy">{multi("cuisines", CUIS)}</Sec>
        <Sec t="Preferred protein sources">{multi("protein_sources", PROT)}</Sec>
        <Sec t="Food likes & dislikes">
          <Field label="Foods you enjoy" value={f.likes} onChangeText={(t) => set("likes", t)} placeholder="e.g. dosa, paneer, fruit" testID="ns-likes" />
          <Field label="Foods to avoid (comma separated)" value={f.dislikes} onChangeText={(t) => set("dislikes", t)} placeholder="e.g. bhindi, mushroom" testID="ns-dislikes" />
        </Sec>
        <Sec t="Allergies">{multi("allergies", ALLERGY)}</Sec>
        <Sec t="Intolerances">{multi("intolerances", INTOL)}</Sec>
        <Sec t="Medical conditions relevant to nutrition (optional)" sub="Some conditions need individual clinical care, so we limit automated targets.">{multi("medical_conditions", MED)}</Sec>
        <Sec t="Pregnancy or breastfeeding">{single("pregnancy", PREG)}</Sec>
        <View style={s.switchRow}>
          <View style={s.flex}><Text style={s.q}>I have current or past concerns about eating or body image</Text><Text style={s.muted}>If yes, we won&apos;t show calorie or weight targets. Completely private.</Text></View>
          <Switch value={f.ed_concern} onValueChange={(v) => set("ed_concern", v)} trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }} thumbColor={colors.onSurface} testID="ns-ed-concern" />
        </View>
        <Sec t="Everyday details">
          <Text style={s.label}>MEALS PER DAY</Text>
          <View style={s.wrap}>{[3, 4, 5].map((n) => <Chip key={n} label={`${n}`} selected={f.meals_per_day === n} onPress={() => set("meals_per_day", n)} testID={`ns-meals-${n}`} />)}</View>
          <Text style={s.label}>COOKING TIME</Text>
          <View style={s.wrap}>{O("quick:Under 15 min|moderate:15–30 min|any:Happy to cook").map(([v, l]) => <Chip key={v} label={l} selected={f.cooking_time === v} onPress={() => set("cooking_time", v)} testID={`ns-cook-${v}`} />)}</View>
          <Text style={s.label}>FOOD BUDGET</Text>
          <View style={s.wrap}>{O("low:Budget|medium:Moderate|high:Flexible").map(([v, l]) => <Chip key={v} label={l} selected={f.budget === v} onPress={() => set("budget", v)} testID={`ns-budget-${v}`} />)}</View>
          <Field label="Daily water goal in ml (optional)" value={f.water_goal_ml ? String(f.water_goal_ml) : ""} onChangeText={(t) => set("water_goal_ml", t.replace(/\D/g, ""))} keyboardType="number-pad" placeholder="Auto" testID="ns-water-goal" />
        </Sec>
      </KeyboardAwareScrollView>
      <View style={[s.footer, { paddingBottom: insets.bottom + spacing.md }]}><Button title="Save & calculate" icon="calculator-outline" onPress={save} loading={saving} testID="ns-save-button" /></View>
    </View>
  );
}

function Sec({ t, sub, children }: { t: string; sub?: string; children: ReactNode }) {
  const s = useStyles();
  return <View style={s.sec}><Text style={s.q}>{t}</Text>{sub ? <Text style={s.muted}>{sub}</Text> : null}{children}</View>;
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.xl, paddingBottom: spacing.xxl },
  sec: { gap: spacing.sm },
  q: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  muted: { color: c.muted, fontSize: font.sm, lineHeight: 18 },
  label: { color: c.muted, fontSize: font.sm },
  row: { flexDirection: "row", gap: spacing.sm },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  switchRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.surface },
}));
