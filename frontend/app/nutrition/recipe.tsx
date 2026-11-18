import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { Button, Card, Field, Header, Icon, useToast } from "@/src/components/ui";
import { calc, Food, isoDay } from "@/src/nutrition";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type Ing = { food: Food; grams: string };

export default function RecipeBuilder() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [servings, setServings] = useState("1");
  const [ings, setIngs] = useState<Ing[]>([]);
  const [q, setQ] = useState("");
  const [saving, setSaving] = useState(false);
  const results = useQuery({ queryKey: ["food-search", q, ""], queryFn: () => api<Food[]>(`/nutrition/foods?q=${encodeURIComponent(q)}`), enabled: q.trim().length > 1 });
  const mine = useQuery({ queryKey: ["foods-quick"], queryFn: () => api<any>("/nutrition/foods/quick") });

  const rows = ings.map((i) => calc(i.food, parseFloat(i.grams) || 0));
  const total = rows.reduce((a, r) => ({ kcal: a.kcal + r.kcal, protein: a.protein + r.protein, carbs: a.carbs + r.carbs, fat: a.fat + r.fat }), { kcal: 0, protein: 0, carbs: 0, fat: 0 });
  const sv = parseFloat(servings) || 1;
  const r1 = (n: number) => Math.round(n * 10) / 10;

  const save = async () => {
    if (!name.trim()) return toast.show("Name your recipe", "error");
    if (!ings.length || ings.some((i) => !(parseFloat(i.grams) > 0))) return toast.show("Add ingredients with quantities", "error");
    setSaving(true);
    try {
      await api("/nutrition/recipes", { method: "POST", body: { name, servings: sv, ingredients: ings.map((i) => ({ food_id: i.food.id, quantity: parseFloat(i.grams), unit: "g" })) } });
      await qc.invalidateQueries({ queryKey: ["foods-quick"] });
      toast.show("Recipe saved", "success");
      setName(""); setIngs([]); setServings("1");
    } catch (e: any) { toast.show(e.message, "error"); } finally { setSaving(false); }
  };

  return (
    <View style={s.root}>
      <Header title="Recipe builder" subtitle="Nutrition is calculated from each ingredient" />
      <KeyboardAwareScrollView bottomOffset={96} contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]} keyboardShouldPersistTaps="handled">
        <Field label="Recipe name" value={name} onChangeText={setName} placeholder="e.g. Chicken rice bowl" testID="recipe-name" />
        <Field label="Number of servings" value={servings} onChangeText={(t) => setServings(t.replace(/[^0-9.]/g, ""))} keyboardType="decimal-pad" testID="recipe-servings" />
        {ings.map((i, idx) => (
          <View key={i.food.id + idx} style={s.ing} testID={`recipe-ingredient-${idx}`}>
            <View style={s.flex}><Text style={s.name}>{i.food.name}</Text><Text style={s.muted}>{rows[idx].kcal} kcal · P {rows[idx].protein} g</Text></View>
            <View style={s.gInput}><Field label="grams" value={i.grams} onChangeText={(t) => setIngs(ings.map((x, j) => (j === idx ? { ...x, grams: t.replace(/[^0-9.]/g, "") } : x)))} keyboardType="decimal-pad" testID={`recipe-grams-${idx}`} /></View>
            <Pressable onPress={() => setIngs(ings.filter((_, j) => j !== idx))} style={s.del} testID={`recipe-remove-${idx}`}><Icon name="close" size={18} color={colors.muted} /></Pressable>
          </View>
        ))}
        <Field label="Add ingredient" value={q} onChangeText={setQ} placeholder="Search e.g. chicken, rice, oil" testID="recipe-search" />
        {(results.data ?? []).slice(0, 8).map((f) => (
          <Pressable key={f.id} style={s.result} onPress={() => { setIngs([...ings, { food: f, grams: "100" }]); setQ(""); }} testID={`recipe-result-${f.id}`}>
            <Text style={[s.name, s.flex]}>{f.name}</Text><Icon name="add" size={20} color={colors.brandPrimary} />
          </Pressable>
        ))}
        <Card testID="recipe-totals">
          <Text style={s.label}>WHOLE RECIPE</Text>
          <Text style={s.big}>{Math.round(total.kcal)} kcal</Text>
          <Text style={s.muted}>P {r1(total.protein)} g · C {r1(total.carbs)} g · F {r1(total.fat)} g</Text>
          <Text style={[s.label, { marginTop: spacing.md }]}>PER SERVING ({sv})</Text>
          <Text style={s.big} testID="recipe-per-serving-kcal">{Math.round(total.kcal / sv)} kcal</Text>
          <Text style={s.muted}>P {r1(total.protein / sv)} g · C {r1(total.carbs / sv)} g · F {r1(total.fat / sv)} g</Text>
        </Card>
        <Button title="Save recipe" icon="checkmark" onPress={save} loading={saving} testID="recipe-save" />
        {mine.data?.recipes?.length ? <Text style={s.section}>My recipes</Text> : null}
        {mine.data?.recipes?.map((r: Food) => (
          <View key={r.id} style={s.ing} testID={`recipe-saved-${r.id}`}>
            <View style={s.flex}><Text style={s.name}>{r.name}</Text><Text style={s.muted}>{Math.round(r.kcal * r.servings[0].g / 100)} kcal per serving · {r.recipe_servings} servings</Text></View>
            <Button title="Log" small onPress={() => router.push({ pathname: "/nutrition/add", params: { date: isoDay(), meal: "lunch", food: r.id, qty: "1", unit: "srv0" } })} testID={`recipe-log-${r.id}`} />
          </View>
        ))}
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md },
  ing: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: c.surfaceSecondary },
  gInput: { width: 90 },
  del: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  result: { flexDirection: "row", alignItems: "center", padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, minHeight: 48 },
  name: { color: c.onSurface, fontSize: font.base },
  muted: { color: c.muted, fontSize: font.sm },
  label: { color: c.muted, fontSize: 11, letterSpacing: 1.5 },
  big: { color: c.brandPrimary, fontSize: font.xl, fontWeight: "500" },
  section: { color: c.onSurface, fontSize: font.lg, fontWeight: "500", marginTop: spacing.md },
}));
