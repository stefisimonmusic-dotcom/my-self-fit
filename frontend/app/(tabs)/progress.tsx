import { useRouter } from "expo-router";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useFitnessProfile, useMeasurements } from "@/src/body";
import { BodyProgressChart } from "@/src/components/BodyProgress";
import { Button, Card, ErrorState, Icon, Loading } from "@/src/components/ui";
import { UpgradeCard } from "@/src/components/ProGate";
import { formatDuration, useProgress } from "@/src/hooks";
import { usesNativeTabs } from "@/src/navigation";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

function Bars({ data, valueKey, testID, unit }: { data: any[]; valueKey: string; testID: string; unit?: string }) {
  const s = useStyles();
  const max = Math.max(1, ...data.map((d) => d[valueKey]));
  const last = data[data.length - 1]?.[valueKey] ?? 0;
  return (
    <View testID={testID}>
      <Text style={s.chartValue}>
        {Math.round(last).toLocaleString()}
        {unit ? <Text style={s.chartUnit}> {unit}</Text> : null}
      </Text>
      <Text style={s.caption}>this week</Text>
      <View style={s.bars}>
        {data.map((d, i) => (
          <View key={d.week_start} style={s.barCol}>
            <View style={s.barTrack}>
              <View style={[s.bar, { height: `${(d[valueKey] / max) * 100}%` }, i === data.length - 1 && s.barNow]} />
            </View>
            <Text style={s.barLabel} numberOfLines={1}>
              {i % 2 === 1 || i === data.length - 1 ? d.label.split(" ")[0] : ""}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function BodyProgressSection() {
  const s = useStyles();
  const router = useRouter();
  const { data: p } = useFitnessProfile();
  const { data: ms } = useMeasurements();
  if (!p) return null;
  return (
    <Card testID="progress-body-card">
      <View style={s.bodyHead}>
        <Text style={[s.cardTitle, s.flex]}>Body progress</Text>
        <Button title="Log" small icon="add" onPress={() => router.push(p.exists ? "/measurement" : "/fitness-profile")} testID="progress-body-log-button" />
      </View>
      {p.exists && ms && ms.length ? (
        <BodyProgressChart profile={p} measurements={ms} testIDPrefix="progress-body" />
      ) : (
        <Text style={s.caption}>{p.exists ? "No measurements yet. Log your weight or measurements to see your trend." : "Create your fitness profile to start tracking weight and measurements."}</Text>
      )}
      <Button title="Open body profile" variant="ghost" small onPress={() => router.push("/body-profile")} testID="progress-open-body-button" style={s.bodyBtn} />
    </Card>
  );
}

export default function ProgressTab() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { data, isLoading, error, refetch, isRefetching } = useProgress();
  const bottomChrome = usesNativeTabs ? insets.bottom : 0;

  const header = (
    <View style={[s.header, { paddingTop: insets.top + spacing.md }]}>
      <Text style={s.title}>Progress</Text>
      <Text style={s.sub}>Consistency first. Numbers follow.</Text>
    </View>
  );

  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorState message="Unable to load progress" onRetry={refetch} />;

  if (data.total_workouts === 0)
    return (
      <View style={s.root}>
        {header}
        <View style={s.empty} testID="progress-empty-state">
          <Icon name="barbell-outline" size={48} color={colors.brandPrimary} />
          <Text style={s.emptyTitle}>Complete your first workout to see progress</Text>
          <Text style={s.sub}>Every set you log builds your story here.</Text>
          <Button title="Go to today's plan" onPress={() => router.push("/(tabs)")} testID="progress-go-home-button" />
          <BodyProgressSection />
        </View>
      </View>
    );

  const stats = [
    { label: "Workouts", value: data.total_workouts, id: "progress-total-workouts" },
    { label: "Week streak", value: data.weekly_streak, id: "progress-weekly-streak" },
    { label: "This week", value: `${data.this_week}/${data.planned_per_week}`, id: "progress-this-week" },
  ];

  return (
    <View style={s.root}>
      {header}
      <ScrollView
        contentContainerStyle={[s.content, { paddingBottom: bottomChrome + spacing.xl }]}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.brandPrimary} />}
      >
        <View style={s.statRow}>
          {stats.map((st) => (
            <View key={st.id} style={s.stat} testID={st.id}>
              <Text style={s.statValue}>{st.value}</Text>
              <Text style={s.caption}>{st.label}</Text>
            </View>
          ))}
        </View>

        <BodyProgressSection />

        {data.locked ? (
          <UpgradeCard testID="progress-upgrade" title="Unlock progress insights" message="See your consistency heatmap, weekly sessions and training volume, and your best lifts with SELF Pro." />
        ) : (
          <>
        <Card>
          <Text style={s.cardTitle}>Consistency · last 4 weeks</Text>
          <View style={s.heat} testID="progress-heatmap">
            {data.heatmap.map((h: any) => (
              <View key={h.date} style={[s.cell, h.count > 0 && { backgroundColor: h.count > 1 ? colors.brandSecondary : colors.brandPrimary }]} />
            ))}
          </View>
          <View style={s.legend}>
            <View style={s.cellMini} />
            <Text style={s.caption}>Rest</Text>
            <View style={[s.cellMini, { backgroundColor: colors.brandPrimary }]} />
            <Text style={s.caption}>Trained</Text>
          </View>
        </Card>

        <Card>
          <Text style={s.cardTitle}>Workouts per week</Text>
          <Bars data={data.weeks} valueKey="workouts" testID="progress-workouts-chart" unit="sessions" />
        </Card>

        <Card>
          <Text style={s.cardTitle}>Training volume (reps × kg)</Text>
          <Bars data={data.weeks} valueKey="volume" testID="progress-volume-chart" unit="kg" />
        </Card>

        {data.best_lifts.length ? (
          <Card testID="progress-best-lifts">
            <Text style={s.cardTitle}>Best lifts</Text>
            {data.best_lifts.map((b: any) => (
              <View key={b.exercise_id} style={s.liftRow}>
                <Icon name="trophy-outline" size={16} color={colors.brandTertiary} />
                <Text style={s.liftName}>{b.name}</Text>
                <Text style={s.liftVal}>
                  {b.weight} kg × {b.reps}
                </Text>
              </View>
            ))}
          </Card>
        ) : null}
          </>
        )}

        <Card testID="progress-recent-workouts">
          <Text style={s.cardTitle}>Recent sessions</Text>
          {data.recent.map((w: any) => (
            <View key={w.id} style={s.liftRow}>
              <View style={s.flex}>
                <Text style={s.liftName}>{w.title}</Text>
                <Text style={s.caption}>
                  {new Date(w.completed_at).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })} · {formatDuration(w.duration_sec)} · {w.total_sets} sets
                </Text>
              </View>
              {w.avg_rpe ? <Text style={s.liftVal}>RPE {w.avg_rpe}</Text> : null}
            </View>
          ))}
        </Card>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  flex: { flex: 1 },
  header: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, borderBottomWidth: 1, borderBottomColor: c.divider, backgroundColor: c.surface },
  title: { color: c.onSurface, fontSize: font.xxl, fontWeight: "500" },
  sub: { color: c.muted, fontSize: font.base, marginTop: 2, textAlign: "left" },
  content: { padding: spacing.lg, gap: spacing.md },
  empty: { flex: 1, padding: spacing.xl, gap: spacing.md, justifyContent: "center" },
  emptyTitle: { color: c.onSurface, fontSize: font.xl, fontWeight: "500" },
  statRow: { flexDirection: "row", gap: spacing.sm },
  stat: { flex: 1, padding: spacing.md, borderRadius: radius.lg, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, gap: 2 },
  statValue: { color: c.brandPrimary, fontSize: font.xxl, fontWeight: "500" },
  caption: { color: c.muted, fontSize: font.sm },
  cardTitle: { color: c.onSurface, fontSize: font.lg, fontWeight: "500", marginBottom: spacing.md },
  heat: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  cell: { width: "12.2%", aspectRatio: 1, borderRadius: radius.sm, backgroundColor: c.surfaceTertiary },
  legend: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.md },
  cellMini: { width: 12, height: 12, borderRadius: 3, backgroundColor: c.surfaceTertiary },
  chartValue: { color: c.onSurface, fontSize: 28, fontWeight: "500" },
  chartUnit: { color: c.muted, fontSize: font.base },
  bars: { flexDirection: "row", gap: spacing.sm, height: 120, marginTop: spacing.lg, alignItems: "flex-end" },
  barCol: { flex: 1, height: "100%", gap: 4 },
  barTrack: { flex: 1, justifyContent: "flex-end" },
  bar: { width: "100%", minHeight: 3, borderRadius: radius.sm, backgroundColor: c.brandPrimarySoft, borderTopWidth: 2, borderTopColor: c.brandPrimary },
  barNow: { backgroundColor: c.brandPrimary },
  barLabel: { color: c.muted, fontSize: 10, textAlign: "center" },
  liftRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: c.divider },
  liftName: { color: c.onSurface, fontSize: font.base, flex: 1 },
  liftVal: { color: c.brandPrimary, fontSize: font.base },
  bodyHead: { flexDirection: "row", alignItems: "center", marginBottom: spacing.sm },
  bodyBtn: { marginTop: spacing.md },
}));
