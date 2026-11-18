import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { Card, Chip, ErrorState, Header, HScroll, Loading } from "@/src/components/ui";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export default function Analytics() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [days, setDays] = useState(7);
  const [metric, setMetric] = useState("kcal");
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["analytics", days], queryFn: () => api<any>(`/nutrition/analytics?days=${days}`) });

  const tgtFor = (k: string) => (k === "kcal" ? data?.targets?.calorie_target : data?.targets?.macros?.[`${k}_g`] ?? (k === "water" ? data?.targets?.macros?.water_ml : undefined));
  return (
    <View style={s.root}>
      <Header title="Nutrition insights" />
      <HScroll>
        {[7, 30, 90].map((d) => <Chip key={d} label={`${d} days`} selected={days === d} onPress={() => setDays(d)} testID={`analytics-range-${d}`} />)}
      </HScroll>
      {isLoading ? <Loading /> : error || !data ? <ErrorState message="Unable to load insights" onRetry={refetch} /> : (
        <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]}>
          <Text style={s.encourage}>{data.logged_days ? `You logged food on ${data.logged_days} of ${days} days. You're building awareness of your nutrition — keep going.` : "No food logged in this period yet. Every entry helps you learn."}</Text>
          <View style={s.grid}>
            {[["kcal", "Avg calories", "kcal"], ["protein", "Avg protein", "g"], ["carbs", "Avg carbs", "g"], ["fat", "Avg fat", "g"]].map(([k, l, u]) => (
              <View key={k} style={s.stat} testID={`analytics-avg-${k}`}><Text style={s.statV}>{data.averages[k]}<Text style={s.unit}> {u}</Text></Text><Text style={s.muted}>{l}{tgtFor(k) ? ` · target ${tgtFor(k)}` : ""}</Text></View>
            ))}
          </View>
          <Card testID="analytics-chart">
            <View style={s.bleed}><HScroll>{[["kcal", "Calories"], ["protein", "Protein"], ["carbs", "Carbs"], ["fat", "Fat"], ["fibre", "Fibre"], ["water", "Water"]].map(([k, l]) => <Chip key={k} label={l} selected={metric === k} onPress={() => setMetric(k)} testID={`analytics-metric-${k}`} />)}</HScroll></View>
            <View style={s.bars}>
              {(() => {
                const tg = tgtFor(metric);
                const max = Math.max(1, tg ?? 0, ...data.series.map((d: any) => d[metric]));
                return data.series.map((d: any) => <View key={d.date} style={s.barCol}><View style={[s.bar, { height: `${(d[metric] / max) * 100}%`, backgroundColor: tg && d[metric] > tg ? colors.brandTertiary : colors.brandPrimary }]} /></View>);
              })()}
            </View>
            <Text style={s.muted}>{data.series[0].date} → {data.series[data.series.length - 1].date}{tgtFor(metric) ? ` · target ${tgtFor(metric)}` : ""}</Text>
          </Card>
          <Card testID="analytics-body">
            <Text style={s.title}>Body & training</Text>
            <Text style={s.body}>Weight change: {data.weight_change != null ? `${data.weight_change > 0 ? "+" : ""}${data.weight_change} kg` : "log at least two weights to see a trend"}</Text>
            {Object.entries(data.measurement_change).map(([k, v]: any) => <Text key={k} style={s.body}>{k.replace("_cm", "")}: {v > 0 ? "+" : ""}{v} cm</Text>)}
            <Text style={s.body}>Workouts completed: {data.workouts}</Text>
            <Text style={s.muted}>Nutrition supports recovery and performance — protein and enough total energy help you get more from each session.</Text>
          </Card>
        </ScrollView>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: spacing.lg, gap: spacing.md },
  encourage: { color: c.brandPrimary, fontSize: font.base, lineHeight: 21 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  stat: { width: "48.5%", padding: spacing.md, borderRadius: radius.lg, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border },
  statV: { color: c.onSurface, fontSize: font.xl, fontWeight: "500" },
  unit: { color: c.muted, fontSize: font.sm },
  muted: { color: c.muted, fontSize: font.sm, lineHeight: 18 },
  bleed: { marginHorizontal: -spacing.lg },
  bars: { flexDirection: "row", gap: 2, height: 140, alignItems: "flex-end", marginVertical: spacing.md },
  barCol: { flex: 1, height: "100%", justifyContent: "flex-end" },
  bar: { width: "100%", minHeight: 2, borderRadius: 2 },
  title: { color: c.onSurface, fontSize: font.lg, fontWeight: "500", marginBottom: spacing.sm },
  body: { color: c.onSurface, fontSize: font.base, lineHeight: 22 },
}));
