import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { Button, Card, Chip, Field, Header, HScroll, Icon, Loading, Tag, useToast } from "@/src/components/ui";
import { calc, Food, MEAL_LABEL, MEALS, unitOptions } from "@/src/nutrition";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

const TABS = ["recent", "frequent", "favourites", "custom", "recipes"] as const;
const CATS = ["Indian dishes", "Grains & breads", "Pulses & legumes", "Dairy & alternatives", "Eggs", "Meat & poultry", "Fish & seafood", "Vegetables", "Fruits", "Nuts & seeds", "Snacks", "Beverages"];

export default function AddFood() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const p = useLocalSearchParams<{ date: string; meal: string; entry?: string; food?: string; qty?: string; unit?: string; pick?: string }>();
  const pickMode = p.pick === "1"; // used by the recipe builder to choose an ingredient
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [tab, setTab] = useState<(typeof TABS)[number]>("recent");
  const [food, setFood] = useState<Food | null>(null);
  const [qty, setQty] = useState(p.qty ?? "100");
  const [unit, setUnit] = useState(p.unit ?? "g");
  const [meal, setMeal] = useState(p.meal ?? "breakfast");
  const [saving, setSaving] = useState(false);

  const search = useQuery({ queryKey: ["food-search", q, cat], queryFn: () => api<Food[]>(`/nutrition/foods?q=${encodeURIComponent(q)}&category=${encodeURIComponent(cat)}`), enabled: !!(q.trim() || cat) });
  const quick = useQuery({ queryKey: ["foods-quick"], queryFn: () => api<any>("/nutrition/foods/quick") });

  useEffect(() => {
    if (p.food) api<Food>(`/nutrition/foods/${p.food}`).then(setFood).catch((e) => toast.show(e.message, "error"));
  }, [p.food, toast]);

  const choose = async (f: Food) => {
    try {
      const full = await api<Food>(`/nutrition/foods/${f.id}`);
      setFood(full);
      if (full.servings.length) { setUnit("srv0"); setQty("1"); } else { setUnit("g"); setQty("100"); }
    } catch (e: any) { toast.show(e.message, "error"); }
  };

  const opts = food ? unitOptions(food) : [];
  const grams = (parseFloat(qty) || 0) * (opts.find((o) => o.unit === unit)?.g ?? 1);
  const n = food ? calc(food, grams) : null;

  const save = async () => {
    if (!food || !(parseFloat(qty) > 0)) return toast.show("Enter a quantity", "error");
    if (pickMode) {
      router.back();
      router.setParams({ addFood: food.id, addName: food.name, addQty: qty, addUnit: unit });
      return;
    }
    setSaving(true);
    try {
      if (p.entry) await api(`/nutrition/entries/${p.entry}`, { method: "PUT", body: { quantity: parseFloat(qty), unit, meal } });
      else await api("/nutrition/entries", { method: "POST", body: { date: p.date, meal, food_id: food.id, quantity: parseFloat(qty), unit } });
      await Promise.all([qc.invalidateQueries({ queryKey: ["diary"] }), qc.invalidateQueries({ queryKey: ["foods-quick"] })]);
      toast.show(p.entry ? "Entry updated" : `Added to ${MEAL_LABEL[meal]}`, "success");
      router.back();
    } catch (e: any) { toast.show(e.message, "error"); } finally { setSaving(false); }
  };

  const del = async () => {
    try { await api(`/nutrition/entries/${p.entry}`, { method: "DELETE" }); await qc.invalidateQueries({ queryKey: ["diary"] }); toast.show("Entry deleted", "success"); router.back(); }
    catch (e: any) { toast.show(e.message, "error"); }
  };

  const fav = async () => {
    if (!food) return;
    const r = await api<{ favourite: boolean }>(`/nutrition/favourites/${food.id}`, { method: "POST" });
    setFood({ ...food, favourite: r.favourite });
    qc.invalidateQueries({ queryKey: ["foods-quick"] });
  };

  if (food) {
    return (
      <View style={s.root}>
        <Header title={p.entry ? "Edit entry" : pickMode ? "Add ingredient" : "Add food"} onBack={p.food ? undefined : () => setFood(null)} right={!pickMode ? <Pressable onPress={fav} style={s.iconBtn} testID="food-favourite-toggle"><Icon name={food.favourite ? "heart" : "heart-outline"} size={20} color={food.favourite ? colors.brandTertiary : colors.onSurface} /></Pressable> : undefined} />
        <KeyboardAwareScrollView bottomOffset={96} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <Text style={s.foodName} testID="food-detail-name">{food.name}</Text>
          <View style={s.row}><Tag label={food.category} tone="neutral" /><Tag label={food.state} /></View>
          {food.fits_preferences === false ? <Text style={s.warn} testID="food-preference-warning">This food doesn&apos;t match your saved diet or allergy settings.</Text> : null}
          <Field label="Quantity" value={qty} onChangeText={(t) => setQty(t.replace(/[^0-9.]/g, ""))} keyboardType="decimal-pad" testID="food-quantity-input" />
          <Text style={s.label}>UNIT</Text>
          <View style={s.wrap}>{opts.map((o) => <Chip key={o.unit} label={o.label} selected={unit === o.unit} onPress={() => { setUnit(o.unit); setQty(o.unit === "g" || o.unit === "ml" ? "100" : "1"); }} testID={`food-unit-${o.unit}`} />)}</View>
          {n ? (
            <Card style={s.nutr} testID="food-nutrition-preview">
              <Text style={s.kcal} testID="food-preview-kcal">{n.kcal} kcal</Text>
              <Text style={s.muted}>{Math.round(grams)} g · Protein {n.protein} g · Carbs {n.carbs} g · Fat {n.fat} g · Fibre {n.fibre} g</Text>
              <Text style={s.fine}>Per 100 g: {food.kcal} kcal · P {food.protein} · C {food.carbs} · F {food.fat}. Approximate values.</Text>
            </Card>
          ) : null}
          {!pickMode ? (<><Text style={s.label}>MEAL</Text><View style={s.wrap}>{MEALS.map((m) => <Chip key={m} label={MEAL_LABEL[m]} selected={meal === m} onPress={() => setMeal(m)} testID={`food-meal-${m}`} />)}</View></>) : null}
          {p.entry ? <Button title="Delete entry" variant="ghost" icon="trash-outline" onPress={del} testID="food-delete-entry" /> : null}
        </KeyboardAwareScrollView>
        <View style={[s.footer, { paddingBottom: insets.bottom + spacing.md }]}>
          <Button title={p.entry ? "Save changes" : pickMode ? "Use ingredient" : "Add to diary"} icon="checkmark" onPress={save} loading={saving} testID="food-save-button" />
        </View>
      </View>
    );
  }

  const list: Food[] = q.trim() || cat ? search.data ?? [] : quick.data?.[tab] ?? [];
  return (
    <View style={s.root}>
      <Header title={pickMode ? "Choose ingredient" : `Add to ${MEAL_LABEL[p.meal ?? "breakfast"]}`} />
      <View style={s.searchBox}><Field label="Search foods" value={q} onChangeText={setQ} placeholder="e.g. roti, dal, paneer, chicken" autoFocus testID="food-search-input" /></View>
      <HScroll>
        {q.trim() || cat
          ? CATS.map((c) => <Chip key={c} label={c} selected={cat === c} onPress={() => setCat(cat === c ? "" : c)} testID={`food-cat-${c}`} />)
          : [...TABS.map((t) => <Chip key={t} label={t[0].toUpperCase() + t.slice(1)} selected={tab === t} onPress={() => setTab(t)} testID={`food-tab-${t}`} />), <Chip key="browse" label="Browse categories" onPress={() => setCat(CATS[0])} testID="food-browse" />]}
      </HScroll>
      <ScrollView contentContainerStyle={[s.list, { paddingBottom: insets.bottom + spacing.xl }]} keyboardShouldPersistTaps="handled">
        {search.isFetching || quick.isLoading ? <Loading /> : null}
        {list.map((f) => (
          <Pressable key={f.id} style={({ pressed }) => [s.item, pressed && { backgroundColor: colors.surfaceTertiary }]} onPress={() => choose(f)} testID={`food-result-${f.id}`}>
            <View style={s.flex}><Text style={s.itemName}>{f.name}</Text><Text style={s.muted}>{f.brand ? `${f.brand} · ` : ""}{f.category} · {f.kcal} kcal / 100 g · P {f.protein} g</Text></View>
            <Icon name="add-circle-outline" size={22} color={colors.brandPrimary} />
          </Pressable>
        ))}
        {!list.length && !search.isFetching && !quick.isLoading ? <Text style={s.empty} testID="food-empty">{q.trim() ? "No matches. Try another word, or create your own food." : "Nothing here yet. Search above to find foods."}</Text> : null}
        {!pickMode ? (
          <View style={s.row}>
            <Button title="Create food" small variant="secondary" icon="create-outline" onPress={() => router.push("/nutrition/food-form")} testID="food-create-custom" style={s.flex} />
            <Button title="Barcode (planned)" small variant="ghost" disabled testID="food-barcode-unavailable" style={s.flex} />
          </View>
        ) : null}
        {!pickMode ? <Text style={s.fine}>Barcode scanning isn&apos;t connected to a product database yet. Use “Create food” to enter label values manually.</Text> : null}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md },
  iconBtn: { width: 44, height: 44, borderRadius: radius.pill, backgroundColor: c.surfaceSecondary, alignItems: "center", justifyContent: "center" },
  foodName: { color: c.onSurface, fontSize: font.xxl, fontWeight: "500" },
  row: { flexDirection: "row", gap: spacing.sm, alignItems: "center" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  label: { color: c.muted, fontSize: font.sm, letterSpacing: 0.5 },
  warn: { color: c.brandTertiary, fontSize: font.sm },
  nutr: { gap: 4 },
  kcal: { color: c.brandPrimary, fontSize: 28, fontWeight: "500" },
  muted: { color: c.muted, fontSize: font.sm, lineHeight: 18 },
  fine: { color: c.muted, fontSize: 11, lineHeight: 16 },
  searchBox: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  list: { paddingHorizontal: spacing.lg, gap: spacing.xs },
  item: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: c.surfaceSecondary, minHeight: 56 },
  itemName: { color: c.onSurface, fontSize: font.base },
  empty: { color: c.muted, fontSize: font.base, textAlign: "center", padding: spacing.xl },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.surface },
}));
