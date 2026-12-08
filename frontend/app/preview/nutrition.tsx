import { useRouter } from "expo-router";
import { ScrollView, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { JourneyProgress } from "@/src/components/JourneyProgress";
import { Button, Card, ErrorState, Icon, Loading, Tag } from "@/src/components/ui";
import { usePreview } from "@/src/onboarding";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

const DIET: Record<string, string> = {
  vegetarian: "Vegetarian", eggetarian: "Eggetarian", non_veg: "Non-vegetarian", vegan: "Vegan", pescatarian: "Pescatarian", jain: "Jain",
};
const SLOT: Record<string, string> = {
  breakfast: "Breakfast", morning_snack: "Morning snack", lunch: "Lunch", evening_snack: "Evening snack", dinner: "Dinner",
};
const GOAL: Record<string, string> = {
  fat_loss: "lose fat steadily", muscle_gain: "build muscle", strength: "get stronger", general: "stay healthy and energetic", performance: "fuel your training", recomp: "recompose", maintain: "maintain",
};

export default function NutritionPreview() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const q = usePreview();

  if (q.isLoading) return <Loading label="Preparing your nutrition plan…" />;
  if (q.error || !q.data) return <ErrorState message={(q.error as any)?.message || "Unable to load your nutrition plan"} onRetry={q.refetch} />;
  const { targets: t, meal_plan: mp, profile: p } = q.data.nutrition;
  const showNumbers = t?.ready && !t.hide_numbers && t.calorie_target;
  const m = t?.macros;

  return (
    <View style={s.root}>
      <ScrollView contentContainerStyle={[s.content, { paddingTop: insets.top + spacing.lg }]}>
        <JourneyProgress current={3} />
        <Animated.View entering={FadeInDown} style={s.gap}>
          <Tag label="Your nutrition plan" />
          <Text style={s.title} testID="preview-nutrition-title">YOUR PERSONAL NUTRITION PLAN IS READY.</Text>
          <Text style={s.lead}>Your nutrition plan has been designed to support your fitness goals.</Text>
        </Animated.View>

        {!t?.ready ? (
          <Card testID="preview-nutrition-missing">
            <Text style={s.body}>We need a few more details (your body and activity answers) to calculate your targets.</Text>
            <Button title="Complete my answers" small onPress={() => router.push("/onboarding")} style={{ marginTop: spacing.md }} />
          </Card>
        ) : null}

        {showNumbers ? (
          <Card style={s.hero} testID="preview-nutrition-calories">
            <Text style={s.label}>DAILY CALORIE TARGET</Text>
            <Text style={s.big}>{t.calorie_target.toLocaleString("en-IN")} <Text style={s.unit}>kcal / day</Text></Text>
            <Text style={s.caption}>
              Your body uses about {t.maintenance.toLocaleString("en-IN")} kcal a day. This target helps you {GOAL[t.inputs.goal] ?? "reach your goal"}. A calorie (kcal) is simply a unit of energy from food.
            </Text>
          </Card>
        ) : null}

        {showNumbers && m ? (
          <View style={s.macros} testID="preview-nutrition-macros">
            {[
              ["Protein", m.protein_g, "builds and repairs muscle"],
              ["Carbs", m.carbs_g, "your main energy source"],
              ["Fat", m.fat_g, "for hormones and health"],
            ].map(([k, v, d]) => (
              <View key={k as string} style={s.macro}>
                <Text style={s.macroValue}>{v} g</Text>
                <Text style={s.macroName}>{k}</Text>
                <Text style={s.macroDesc}>{d}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {t?.safety?.length || t?.notes?.length ? (
          <Card style={s.why} testID="preview-nutrition-safety">
            {[...(t.safety || []), ...(t.notes || [])].map((n: string) => (
              <View key={n} style={s.tip}>
                <Icon name="information-circle-outline" size={18} color={colors.brandTertiary} />
                <Text style={s.body}>{n}</Text>
              </View>
            ))}
          </Card>
        ) : null}

        {p ? (
          <Card testID="preview-nutrition-structure">
            <Text style={s.cardTitle}>How you&apos;ll eat</Text>
            <View style={s.tip}>
              <Icon name="leaf-outline" size={18} color={colors.brandPrimary} />
              <Text style={s.body}>Food preference: {p.diet_types.map((d) => DIET[d] ?? d).join(", ") || "No preference"}{p.allergies.length ? ` · avoiding ${p.allergies.join(", ")}` : ""}</Text>
            </View>
            <View style={s.tip}>
              <Icon name="restaurant-outline" size={18} color={colors.brandPrimary} />
              <Text style={s.body}>{p.meals_per_day} meals a day: {(mp?.meals ?? []).map((x) => SLOT[x.slot] ?? x.slot).join(" · ")}</Text>
            </View>
          </Card>
        ) : null}

        {mp?.meals?.length ? (
          <>
            <Text style={s.section}>Example day of eating</Text>
            {mp.meals.map((meal, i) => (
              <Animated.View key={meal.slot} entering={FadeInDown.delay(80 * i)}>
                <Card style={s.meal} testID={`preview-nutrition-meal-${meal.slot}`}>
                  <View style={s.mealHead}>
                    <Text style={s.label}>{(SLOT[meal.slot] ?? meal.slot).toUpperCase()}</Text>
                    {showNumbers ? <Text style={s.caption}>{Math.round(meal.totals.kcal)} kcal · {Math.round(meal.totals.protein)} g protein</Text> : null}
                  </View>
                  <Text style={s.mealName}>{meal.name}</Text>
                  <Text style={s.caption}>{meal.items.map((it) => `${it.name} (${it.grams} g)`).join(", ")}</Text>
                </Card>
              </Animated.View>
            ))}
            <Text style={s.caption}>These meals come from the Project SELF food library and match your preferences. Members get a fresh plan every day and can swap any meal.</Text>
          </>
        ) : null}
      </ScrollView>
      <View style={[s.footer, { paddingBottom: insets.bottom + spacing.lg }]}>
        <Button title="Continue" icon="arrow-forward" onPress={() => router.push("/preview/journey")} testID="preview-nutrition-continue" />
        <Button title="Back to my workout plan" variant="ghost" small onPress={() => (router.canGoBack() ? router.back() : router.replace("/preview/workout"))} testID="preview-nutrition-back" />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: spacing.xl, gap: spacing.lg, paddingBottom: spacing.xxxl, maxWidth: 640, width: "100%", alignSelf: "center" },
  gap: { gap: spacing.sm },
  title: { color: c.onSurface, fontSize: 28, lineHeight: 34, fontWeight: "500" },
  lead: { color: c.muted, fontSize: font.lg, lineHeight: 24 },
  hero: { backgroundColor: c.brandPrimarySoft, borderColor: c.brandPrimary, gap: spacing.xs },
  label: { color: c.muted, fontSize: 11, letterSpacing: 1.5 },
  big: { color: c.onSurface, fontSize: 36, fontWeight: "500" },
  unit: { color: c.muted, fontSize: font.base },
  caption: { color: c.muted, fontSize: font.sm, lineHeight: 18 },
  macros: { flexDirection: "row", gap: spacing.sm },
  macro: { flex: 1, backgroundColor: c.surfaceSecondary, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: c.border, gap: 2 },
  macroValue: { color: c.brandPrimary, fontSize: font.xl, fontWeight: "500" },
  macroName: { color: c.onSurface, fontSize: font.base, fontWeight: "500" },
  macroDesc: { color: c.muted, fontSize: 12, lineHeight: 16 },
  why: { backgroundColor: c.brandTertiarySoft, borderColor: c.brandTertiary, gap: spacing.xs },
  tip: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start", paddingVertical: 4 },
  body: { color: c.onSurface, fontSize: font.base, lineHeight: 22, flex: 1 },
  cardTitle: { color: c.onSurface, fontSize: font.lg, fontWeight: "500", marginBottom: spacing.sm },
  section: { color: c.onSurface, fontSize: font.xl, fontWeight: "500" },
  meal: { gap: 4 },
  mealHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: spacing.xs },
  mealName: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  footer: { paddingHorizontal: spacing.xl, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.surface, gap: spacing.xs },
}));
