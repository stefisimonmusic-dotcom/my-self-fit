import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { Button, Card, ErrorState, Header, Icon, Loading, useToast } from "@/src/components/ui";
import { isoDay, MEAL_LABEL } from "@/src/nutrition";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export default function MealPlan() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const date = isoDay();
  const { data: p, isLoading, error, refetch } = useQuery({ queryKey: ["meal-plan", date], queryFn: () => api<any>(`/nutrition/meal-plan?date=${date}`), retry: false });
  const [busy, setBusy] = useState("");

  const act = async (key: string, fn: () => Promise<any>, ok?: string) => {
    setBusy(key);
    try { const r = await fn(); if (r?.meals) qc.setQueryData(["meal-plan", date], r); if (ok) toast.show(ok, "success"); }
    catch (e: any) { toast.show(e.message, "error"); } finally { setBusy(""); }
  };
  const scale = (slot: string, f: number) => act(`scale-${slot}`, () => api("/nutrition/meal-plan", { method: "PUT", body: { date, meals: p.meals.map((m: any) => ({ slot: m.slot, name: m.name, items: m.items.map((i: any) => ({ food_id: i.food_id, grams: m.slot === slot ? Math.max(5, Math.round((i.grams * f) / 5) * 5) : i.grams })) })) } }));

  if (isLoading) return <Loading label="Building your meals…" />;
  if (error) return (
    <View style={s.root}><Header title="Meal plan" /><View style={s.content}><Text style={s.muted}>{(error as any).message}</Text><Button title="Nutrition setup" onPress={() => router.push("/nutrition/setup")} testID="plan-setup-button" /></View></View>
  );
  if (!p) return <ErrorState message="Unable to load meal plan" onRetry={refetch} />;
  const tgt = p.targets?.calorie_target;
  const mac = p.targets?.macros;

  return (
    <View style={s.root}>
      <Header title="Today's meal plan" subtitle={p.tailored ? "Portions scaled to your targets" : "Standard portions (no calorie target)"} />
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]}>
        <Card testID="mealplan-totals">
          <Text style={s.label}>DAY TOTAL{tgt ? " VS TARGET" : ""}</Text>
          <Text style={s.big}>{p.totals.kcal}{tgt ? ` / ${tgt}` : ""} kcal</Text>
          <Text style={s.muted}>Protein {p.totals.protein}{mac ? `/${mac.protein_g}` : ""} g · Carbs {p.totals.carbs}{mac ? `/${mac.carbs_g}` : ""} g · Fat {p.totals.fat}{mac ? `/${mac.fat_g}` : ""} g · Fibre {p.totals.fibre} g</Text>
          <Text style={s.fine}>Calculated from the food database. Adjust portions or add a snack to close any gap.</Text>
        </Card>
        {p.meals.map((m: any) => (
          <Card key={m.slot} style={s.meal} testID={`mealplan-${m.slot}`}>
            <Text style={s.slot}>{MEAL_LABEL[m.slot]}</Text>
            <Text style={s.name}>{m.name}</Text>
            {m.items.map((i: any) => <View key={i.food_id} style={s.item}><Text style={[s.itemName, s.flex]}>{i.name} · {i.grams} g</Text><Text style={s.muted}>{i.kcal} kcal · P {i.protein}</Text></View>)}
            <Text style={s.mealTot}>{m.totals.kcal} kcal · P {m.totals.protein} g · C {m.totals.carbs} g · F {m.totals.fat} g</Text>
            <View style={s.row}>
              <Pressable style={s.chipBtn} onPress={() => scale(m.slot, 0.9)} testID={`mealplan-less-${m.slot}`}><Icon name="remove" size={16} /><Text style={s.itemName}>10%</Text></Pressable>
              <Pressable style={s.chipBtn} onPress={() => scale(m.slot, 1.1)} testID={`mealplan-more-${m.slot}`}><Icon name="add" size={16} /><Text style={s.itemName}>10%</Text></Pressable>
              <Pressable style={s.chipBtn} onPress={() => act(`rep-${m.slot}`, () => api("/nutrition/meal-plan/replace", { method: "POST", body: { date, slot: m.slot } }), "Meal replaced")} testID={`mealplan-replace-${m.slot}`}><Icon name="shuffle" size={16} color={colors.brandPrimary} /><Text style={s.itemName}>Replace</Text></Pressable>
            </View>
            <Button title="Log this meal" small variant="secondary" icon="add" loading={busy === `log-${m.slot}`} onPress={() => act(`log-${m.slot}`, async () => { await api("/nutrition/meal-plan/log", { method: "POST", body: { date, slot: m.slot } }); qc.invalidateQueries({ queryKey: ["diary"] }); }, "Added to your diary")} testID={`mealplan-log-${m.slot}`} />
          </Card>
        ))}
        <Button title="Generate a new day" icon="refresh" variant="ghost" loading={busy === "gen"} onPress={() => act("gen", () => api("/nutrition/meal-plan/generate", { method: "POST", body: { date } }), "New meals generated")} testID="mealplan-generate" />
        <Text style={s.fine}>Suggestions respect your saved diet, allergies, intolerances and dislikes. Always check labels if you have a serious allergy.</Text>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md },
  label: { color: c.muted, fontSize: 11, letterSpacing: 1.5 },
  big: { color: c.brandPrimary, fontSize: font.xxl, fontWeight: "500" },
  muted: { color: c.muted, fontSize: font.sm, lineHeight: 18 },
  fine: { color: c.muted, fontSize: 11, lineHeight: 16, marginTop: spacing.xs },
  meal: { gap: spacing.sm },
  slot: { color: c.brandPrimary, fontSize: 11, letterSpacing: 1.5 },
  name: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  item: { flexDirection: "row", gap: spacing.sm },
  itemName: { color: c.onSurface, fontSize: font.sm },
  mealTot: { color: c.onSurface, fontSize: font.sm, fontWeight: "500" },
  row: { flexDirection: "row", gap: spacing.sm },
  chipBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: spacing.md, height: 40, borderRadius: radius.pill, borderWidth: 1, borderColor: c.border },
}));
