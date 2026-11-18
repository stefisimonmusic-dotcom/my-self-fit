import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { cmTo, kgTo, lengthUnit, MEASURE_FIELDS, useMeasurements, parseNum, toCm, toIsoDate, todayParts, toKg, useFitnessProfile } from "@/src/body";
import { Button, Chip, Field, Header, useToast } from "@/src/components/ui";
import { font, makeStyles, spacing } from "@/src/theme";

export default function LogMeasurement() {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const { data: profile } = useFitnessProfile();
  const wUnit = profile?.weight_unit ?? "kg";
  const hUnit = profile?.height_unit ?? "cm";
  const lUnit = lengthUnit(hUnit);
  const t = todayParts();
  const [date, setDate] = useState(t);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data: all } = useMeasurements();
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const m = id && profile ? all?.find((x) => x.id === id) : null;
    if (!m || loaded) return;
    const [y, mo, d] = m.date.split("-");
    const v: Record<string, string> = {};
    for (const f of MEASURE_FIELDS) {
      const n = m[f.key] as number | null;
      if (n != null) v[f.key] = String(Math.round((f.kind === "weight" ? kgTo(n, wUnit) : cmTo(n, hUnit)) * 10) / 10);
    }
    setDate({ d, m: mo, y });
    setVals(v);
    setLoaded(true);
  }, [id, all, profile, loaded, wUnit, hUnit]);
  const isToday = date.d === t.d && date.m === t.m && date.y === t.y;

  const save = async () => {
    const iso = toIsoDate(date.d, date.m, date.y);
    if (!iso) return toast.show("Enter a valid date", "error");
    if (iso > toIsoDate(t.d, t.m, t.y)!) return toast.show("Date can't be in the future", "error");
    const body: Record<string, any> = { date: iso };
    for (const f of MEASURE_FIELDS) {
      const raw = (vals[f.key] ?? "").trim();
      if (!raw) continue;
      const n = parseNum(raw);
      if (n == null || n <= 0) return toast.show(`${f.label} must be a number`, "error");
      body[f.key] = Math.round((f.kind === "weight" ? toKg(n, wUnit) : toCm(n, hUnit)) * 10) / 10;
    }
    if (Object.keys(body).length === 1) return toast.show("Enter at least one measurement", "error");
    setSaving(true);
    try {
      await api(id ? `/measurements/${id}` : "/measurements", { method: id ? "PUT" : "POST", body });
      await Promise.all([qc.invalidateQueries({ queryKey: ["measurements"] }), qc.invalidateQueries({ queryKey: ["fitness-profile"] })]);
      toast.show("Measurement saved", "success");
      router.back();
    } catch (e: any) {
      toast.show(e.message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={s.root}>
      <Header title={id ? "Edit measurement" : "Log measurement"} subtitle="Record only what you want — every field is optional" />
      <KeyboardAwareScrollView bottomOffset={96} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <View style={s.dateHead}>
          <Text style={s.label}>DATE</Text>
          <Chip label="Today" selected={isToday} onPress={() => setDate(t)} testID="measure-date-today" />
        </View>
        <View style={s.row}>
          <Field label="Day" value={date.d} onChangeText={(v) => setDate({ ...date, d: v.replace(/\D/g, "") })} keyboardType="number-pad" maxLength={2} placeholder="DD" style={s.dateInput} testID="measure-date-day-input" />
          <Field label="Month" value={date.m} onChangeText={(v) => setDate({ ...date, m: v.replace(/\D/g, "") })} keyboardType="number-pad" maxLength={2} placeholder="MM" style={s.dateInput} testID="measure-date-month-input" />
          <Field label="Year" value={date.y} onChangeText={(v) => setDate({ ...date, y: v.replace(/\D/g, "") })} keyboardType="number-pad" maxLength={4} placeholder="YYYY" style={s.yearInput} testID="measure-date-year-input" />
        </View>
        <View style={s.grid}>
          {MEASURE_FIELDS.map((f) => (
            <View key={f.key} style={s.cell}>
              <Field
                label={`${f.label} (${f.kind === "weight" ? wUnit : lUnit})`}
                value={vals[f.key] ?? ""}
                onChangeText={(v) => setVals({ ...vals, [f.key]: v.replace(/[^0-9.,]/g, "") })}
                keyboardType="decimal-pad"
                placeholder="—"
                testID={`measure-${f.key.split("_")[0]}-input`}
              />
            </View>
          ))}
        </View>
        <Text style={s.hint}>Tip: measure at the same time of day, relaxed, with the tape snug but not tight. Units follow your fitness profile.</Text>
      </KeyboardAwareScrollView>
      <View style={[s.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Button title="Save measurement" icon="checkmark" onPress={save} loading={saving} testID="measure-save-button" />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  dateHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  label: { color: c.muted, fontSize: font.sm, letterSpacing: 0.5 },
  row: { flexDirection: "row", gap: spacing.sm },
  dateInput: { width: 72, textAlign: "center" },
  yearInput: { width: 104, textAlign: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: spacing.md, marginTop: spacing.sm },
  cell: { width: "48.5%" },
  hint: { color: c.muted, fontSize: font.sm, lineHeight: 18 },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.surface },
}));
