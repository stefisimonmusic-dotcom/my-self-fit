import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { Button, Chip, Field, Header, useToast } from "@/src/components/ui";
import { Food } from "@/src/nutrition";
import { makeStyles, spacing } from "@/src/theme";

const NUM = ["serving_g", "kcal", "protein", "carbs", "fat", "fibre"] as const;
const DIETS = [["vegan", "Plant-based"], ["veg", "Vegetarian (dairy)"], ["egg", "Contains egg"], ["fish", "Fish/seafood"], ["meat", "Meat"]];

export default function FoodForm() {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const { id, admin } = useLocalSearchParams<{ id?: string; admin?: string }>();
  const [f, setF] = useState<Record<string, string>>({ name: "", brand: "", serving_label: "1 serving", serving_g: "100", kcal: "", protein: "", carbs: "", fat: "", fibre: "0", diet: "vegan" });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (id) api<Food>(`/nutrition/foods/${id}`).then((d) => {
      const sv = d.servings[0] ?? { label: "100 g", g: 100 };
      const k = sv.g / 100;
      const r = (n: number) => String(Math.round(n * k * 10) / 10);
      setF({ name: d.name, brand: d.brand ?? "", serving_label: sv.label, serving_g: String(sv.g), kcal: r(d.kcal), protein: r(d.protein), carbs: r(d.carbs), fat: r(d.fat), fibre: r(d.fibre), diet: d.diet });
    });
  }, [id]);

  const save = async () => {
    if (!f.name.trim()) return toast.show("Enter a food name", "error");
    const body: any = { name: f.name, brand: f.brand || null, serving_label: f.serving_label || "1 serving", diet: f.diet };
    for (const k of NUM) {
      const n = parseFloat(f[k]);
      if (!(n >= 0) || (k === "serving_g" && !(n > 0))) return toast.show(`Enter a valid ${k.replace("_g", " size (g)")}`, "error");
      body[k] = n;
    }
    setSaving(true);
    try {
      const base = admin ? "/admin/foods" : "/nutrition/foods";
      await api(id ? `${base}/${id}` : base, { method: id ? "PUT" : "POST", body });
      qc.invalidateQueries({ queryKey: ["foods-quick"] });
      qc.invalidateQueries({ queryKey: ["admin-foods"] });
      toast.show("Food saved", "success");
      router.back();
    } catch (e: any) { toast.show(e.message, "error"); } finally { setSaving(false); }
  };

  const del = async () => {
    try { await api(`${admin ? "/admin/foods" : "/nutrition/foods"}/${id}`, { method: "DELETE" }); qc.invalidateQueries({ queryKey: ["foods-quick"] }); qc.invalidateQueries({ queryKey: ["admin-foods"] }); toast.show("Food deleted", "success"); router.back(); }
    catch (e: any) { toast.show(e.message, "error"); }
  };

  const num = (k: string, label: string) => (
    <View style={s.cell}><Field label={label} value={f[k]} onChangeText={(t) => setF({ ...f, [k]: t.replace(/[^0-9.]/g, "") })} keyboardType="decimal-pad" testID={`cf-${k}`} /></View>
  );
  return (
    <View style={s.root}>
      <Header title={id ? "Edit food" : admin ? "Add database food" : "Create food"} subtitle="Enter values per serving from the label" />
      <KeyboardAwareScrollView bottomOffset={96} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Field label="Food name" value={f.name} onChangeText={(t) => setF({ ...f, name: t })} testID="cf-name" />
        <Field label="Brand (optional)" value={f.brand} onChangeText={(t) => setF({ ...f, brand: t })} testID="cf-brand" />
        <View style={s.grid}>
          <View style={s.cell}><Field label="Serving name" value={f.serving_label} onChangeText={(t) => setF({ ...f, serving_label: t })} testID="cf-serving_label" /></View>
          {num("serving_g", "Serving size (g)")}{num("kcal", "Calories")}{num("protein", "Protein (g)")}{num("carbs", "Carbs (g)")}{num("fat", "Fat (g)")}{num("fibre", "Fibre (g)")}
        </View>
        <View style={s.wrap}>{DIETS.map(([v, l]) => <Chip key={v} label={l} selected={f.diet === v} onPress={() => setF({ ...f, diet: v })} testID={`cf-diet-${v}`} />)}</View>
        {id ? <Button title="Delete food" variant="ghost" icon="trash-outline" onPress={del} testID="cf-delete" /> : null}
      </KeyboardAwareScrollView>
      <View style={[s.footer, { paddingBottom: insets.bottom + spacing.md }]}><Button title="Save food" icon="checkmark" onPress={save} loading={saving} testID="cf-save" /></View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: spacing.lg, gap: spacing.md },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: spacing.md },
  cell: { width: "48.5%" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.surface },
}));
