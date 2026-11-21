import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { Button, Card, ErrorState, Icon, IconName, Loading, useToast } from "@/src/components/ui";
import { ProGate } from "@/src/components/ProGate";
import { usesNativeTabs } from "@/src/navigation";
import { Entry, MEAL_LABEL, MEALS, shiftDay, isoDay, useDiary } from "@/src/nutrition";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

function Bar({ label, value, target, unit, testID, color }: { label: string; value: number; target?: number; unit: string; testID: string; color: string }) {
  const s = useStyles();
  const pct = target ? Math.min(1, value / target) : 0;
  return (
    <View style={s.barWrap} testID={testID}>
      <View style={s.barHead}>
        <Text style={s.barLabel}>{label}</Text>
        <Text style={s.barVal}>{Math.round(value)}{target ? ` / ${target}` : ""} {unit}</Text>
      </View>
      <View style={s.track}><View style={[s.fill, { width: `${pct * 100}%`, backgroundColor: color }]} /></View>
    </View>
  );
}

export default function Nutrition() {
  return (
    <ProGate header="Nutrition" back={false} title="Nutrition is part of SELF Pro" message="Get personalised calorie and macro targets, a food diary, water tracking, recipes, meal plans and nutrition analytics.">
      <NutritionDiary />
    </ProGate>
  );
}

function NutritionDiary() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const [date, setDate] = useState(isoDay());
  const { data, isLoading, error, refetch, isRefetching } = useDiary(date);
  const bottomChrome = usesNativeTabs ? insets.bottom : 0;
  const isToday = date === isoDay();

  const refresh = () => qc.invalidateQueries({ queryKey: ["diary", date] });
  const run = async (fn: () => Promise<any>, ok: string) => {
    try { await fn(); await refresh(); toast.show(ok, "success"); } catch (e: any) { toast.show(e.message, "error"); }
  };

  const header = (
    <View style={[s.header, { paddingTop: insets.top + spacing.md }]}>
      <View style={s.headRow}>
        <Text style={s.title}>Nutrition</Text>
        <Pressable style={s.iconBtn} onPress={() => router.push("/nutrition/assistant")} testID="nutrition-assistant-button"><Icon name="chatbubbles-outline" size={20} /></Pressable>
      </View>
      <View style={s.dateRow}>
        <Pressable style={s.iconBtn} onPress={() => setDate(shiftDay(date, -1))} testID="nutrition-prev-day"><Icon name="chevron-back" size={20} /></Pressable>
        <Pressable onPress={() => setDate(isoDay())} testID="nutrition-date-label"><Text style={s.date}>{isToday ? "Today" : new Date(date + "T00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</Text></Pressable>
        <Pressable style={s.iconBtn} onPress={() => setDate(shiftDay(date, 1))} disabled={isToday} testID="nutrition-next-day"><Icon name="chevron-forward" size={20} color={isToday ? colors.border : colors.onSurface} /></Pressable>
      </View>
    </View>
  );

  if (isLoading) return <View style={s.root}>{header}<Loading /></View>;
  if (error || !data) return <View style={s.root}>{header}<ErrorState message="Unable to load your food diary" onRetry={refetch} /></View>;

  const t = data.targets;
  const mac = t?.macros;
  const target = t?.calorie_target;
  const hide = t?.hide_numbers;
  const tot = data.totals;
  const waterGoal = mac?.water_ml ?? 2000;
  const links: { icon: IconName; label: string; href: any; id: string }[] = [
    { icon: "calculator-outline", label: "Targets", href: "/nutrition/targets", id: "nutrition-link-targets" },
    { icon: "restaurant-outline", label: "Meal plan", href: "/nutrition/meal-plan", id: "nutrition-link-plan" },
    { icon: "analytics-outline", label: "Insights", href: "/nutrition/analytics", id: "nutrition-link-analytics" },
    { icon: "book-outline", label: "Recipes", href: "/nutrition/recipe", id: "nutrition-link-recipe" },
  ];

  return (
    <View style={s.root}>
      {header}
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: bottomChrome + spacing.xl }]} refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.brandPrimary} />}>
        {!data.has_profile || !t?.ready ? (
          <Card style={s.setup} testID="nutrition-setup-cta">
            <Text style={s.cardTitle}>Personalise your nutrition</Text>
            <Text style={s.muted}>{t?.missing?.includes("height") || t?.missing?.includes("weight") || t?.missing?.includes("age") ? "Add your age, height and weight in your fitness profile, then answer a few questions about activity and food preferences." : "Answer a few questions about your activity, goal and food preferences to get your calorie and macro targets."}</Text>
            <Button title="Start nutrition setup" small icon="arrow-forward" onPress={() => router.push(t?.missing?.some((m: string) => m !== "nutrition_setup") ? "/fitness-profile" : "/nutrition/setup")} testID="nutrition-setup-button" />
          </Card>
        ) : null}
        {t?.safety?.length ? <Card style={s.safety} testID="nutrition-safety-card">{t.safety.map((m: string) => <Text key={m} style={s.safetyText}>{m}</Text>)}</Card> : null}

        {!hide ? (
          <Card testID="nutrition-summary-card">
            <View style={s.kcalRow}>
              <View style={s.kcalCol}><Text style={s.kcalNum} testID="nutrition-kcal-target">{target ?? "—"}</Text><Text style={s.muted}>Goal</Text></View>
              <Text style={s.op}>−</Text>
              <View style={s.kcalCol}><Text style={s.kcalNum} testID="nutrition-kcal-consumed">{tot.kcal}</Text><Text style={s.muted}>Food</Text></View>
              <Text style={s.op}>=</Text>
              <View style={s.kcalCol}><Text style={[s.kcalNum, { color: colors.brandPrimary }]} testID="nutrition-kcal-remaining">{target ? target - tot.kcal : "—"}</Text><Text style={s.muted}>Remaining</Text></View>
            </View>
            <View style={s.track}><View style={[s.fill, { width: `${target ? Math.min(1, tot.kcal / target) * 100 : 0}%`, backgroundColor: colors.brandPrimary }]} /></View>
            <View style={s.bars}>
              <Bar label="Protein" value={tot.protein} target={mac?.protein_g} unit="g" color={colors.brandPrimary} testID="nutrition-bar-protein" />
              <Bar label="Carbs" value={tot.carbs} target={mac?.carbs_g} unit="g" color={colors.brandSecondary} testID="nutrition-bar-carbs" />
              <Bar label="Fat" value={tot.fat} target={mac?.fat_g} unit="g" color={colors.brandTertiary} testID="nutrition-bar-fat" />
              <Bar label="Fibre" value={tot.fibre} target={mac?.fibre_g} unit="g" color={colors.info} testID="nutrition-bar-fibre" />
            </View>
            {target && tot.kcal > 0 ? <Text style={s.encourage}>You&apos;re building awareness of your nutrition. Keep going.</Text> : null}
          </Card>
        ) : null}

        <Card testID="nutrition-water-card">
          <View style={s.headRow}><Text style={s.cardTitle}>Water</Text><Text style={s.barVal} testID="nutrition-water-total">{data.water_total} / {waterGoal} ml</Text></View>
          <View style={s.track}><View style={[s.fill, { width: `${Math.min(1, data.water_total / waterGoal) * 100}%`, backgroundColor: colors.info }]} /></View>
          <View style={s.waterRow}>
            {[150, 250, 500].map((ml) => <Button key={ml} title={`+${ml}`} small variant="secondary" onPress={() => run(() => api("/nutrition/water", { method: "POST", body: { date, ml } }), `${ml} ml added`)} testID={`nutrition-water-add-${ml}`} style={s.flex} />)}
            {data.water.length ? <Button title="Undo" small variant="ghost" onPress={() => run(() => api(`/nutrition/water/${data.water[data.water.length - 1].id}`, { method: "DELETE" }), "Removed last entry")} testID="nutrition-water-undo" /> : null}
          </View>
        </Card>

        {data.training ? (
          <Card style={s.train} testID="nutrition-training-card">
            <Text style={s.cardTitle}>Training day · {data.training.title}</Text>
            <Text style={s.muted}>Pre-workout (1–2 h before): a carb-based snack like a banana, toast or poha. After: protein + carbs, e.g. curd with fruit, dal-rice or a protein shake. Your targets already include your usual training, so workout calories aren&apos;t added on top.</Text>
          </Card>
        ) : null}

        <View style={s.links}>
          {links.map((l) => (
            <Pressable key={l.id} style={s.link} onPress={() => router.push(l.href)} testID={l.id}>
              <Icon name={l.icon} size={20} color={colors.brandPrimary} /><Text style={s.linkText}>{l.label}</Text>
            </Pressable>
          ))}
        </View>

        {MEALS.map((meal) => {
          const rows: Entry[] = data.entries.filter((e: Entry) => e.meal === meal);
          const kcal = rows.reduce((a, e) => a + e.kcal, 0);
          return (
            <Card key={meal} style={s.meal} testID={`diary-meal-${meal}`}>
              <View style={s.headRow}>
                <Text style={s.cardTitle}>{MEAL_LABEL[meal]}</Text>
                <Text style={s.barVal}>{kcal} kcal</Text>
              </View>
              {rows.map((e) => (
                <Pressable key={e.id} style={s.entry} onPress={() => router.push({ pathname: "/nutrition/add", params: { entry: e.id, date, meal, food: e.food_id, qty: String(e.quantity), unit: e.unit } })} testID={`diary-entry-${e.id}`}>
                  <View style={s.flex}>
                    <Text style={s.entryName} numberOfLines={1}>{e.name}</Text>
                    <Text style={s.muted}>{e.unit === "g" ? `${e.quantity} g` : `${e.quantity} × ${e.unit_label}`} · P {e.protein} · C {e.carbs} · F {e.fat}</Text>
                  </View>
                  <Text style={s.entryKcal}>{e.kcal}</Text>
                </Pressable>
              ))}
              <View style={s.mealActions}>
                <Button title="Add food" small icon="add" variant="secondary" onPress={() => router.push({ pathname: "/nutrition/add", params: { date, meal } })} testID={`diary-add-${meal}`} style={s.flex} />
                {rows.length ? <Button title="Copy to tomorrow" small variant="ghost" onPress={() => run(() => api("/nutrition/diary/copy", { method: "POST", body: { from_date: date, to_date: shiftDay(date, 1), meal } }), "Meal copied to the next day")} testID={`diary-dup-${meal}`} /> : null}
              </View>
            </Card>
          );
        })}
        <Button title="Copy yesterday's food to this day" variant="ghost" icon="copy-outline" onPress={() => run(() => api("/nutrition/diary/copy", { method: "POST", body: { from_date: shiftDay(date, -1), to_date: date } }), "Copied yesterday's meals")} testID="diary-copy-yesterday" />
        <Text style={s.fine}>Food values are approximate and vary by brand, recipe and preparation. You can create your own foods with verified label values.</Text>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  flex: { flex: 1 },
  header: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm, borderBottomWidth: 1, borderBottomColor: c.divider, backgroundColor: c.surface, gap: spacing.sm },
  headRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  title: { color: c.onSurface, fontSize: font.xxl, fontWeight: "500" },
  iconBtn: { width: 44, height: 44, borderRadius: radius.pill, backgroundColor: c.surfaceSecondary, alignItems: "center", justifyContent: "center" },
  dateRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  date: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  content: { padding: spacing.lg, gap: spacing.md },
  setup: { gap: spacing.sm, borderColor: c.brandPrimary },
  safety: { gap: spacing.sm, backgroundColor: c.brandTertiarySoft, borderColor: c.brandTertiary },
  safetyText: { color: c.onSurface, fontSize: font.sm, lineHeight: 19 },
  cardTitle: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  muted: { color: c.muted, fontSize: font.sm, lineHeight: 18 },
  kcalRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.md },
  kcalCol: { alignItems: "center" },
  kcalNum: { color: c.onSurface, fontSize: font.xxl, fontWeight: "500" },
  op: { color: c.muted, fontSize: font.xl },
  track: { height: 8, borderRadius: radius.pill, backgroundColor: c.surfaceTertiary, overflow: "hidden" },
  fill: { height: 8, borderRadius: radius.pill },
  bars: { gap: spacing.md, marginTop: spacing.lg },
  barWrap: { gap: 6 },
  barHead: { flexDirection: "row", justifyContent: "space-between" },
  barLabel: { color: c.onSurface, fontSize: font.base },
  barVal: { color: c.muted, fontSize: font.sm },
  encourage: { color: c.brandPrimary, fontSize: font.sm, marginTop: spacing.md },
  waterRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  train: { gap: spacing.xs, borderLeftWidth: 3, borderLeftColor: c.brandPrimary },
  links: { flexDirection: "row", gap: spacing.sm },
  link: { flex: 1, alignItems: "center", gap: 4, paddingVertical: spacing.md, borderRadius: radius.lg, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border },
  linkText: { color: c.onSurface, fontSize: 12 },
  meal: { gap: spacing.sm },
  entry: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: c.divider, minHeight: 48 },
  entryName: { color: c.onSurface, fontSize: font.base },
  entryKcal: { color: c.onSurface, fontSize: font.base, fontWeight: "500" },
  mealActions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.xs },
  fine: { color: c.muted, fontSize: 11, lineHeight: 16, textAlign: "center" },
}));
