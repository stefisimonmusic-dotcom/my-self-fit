import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import {
  EQUIPMENT_LABEL,
  EXPERIENCE_LABEL,
  formatDate,
  formatHeight,
  formatLength,
  formatWeight,
  GENDER_LABEL,
  GOAL_META,
  Illustration,
  kgTo,
  MEASURE_FIELDS,
  useFitnessProfile,
  useMeasurements,
} from "@/src/body";
import { BodyProgressChart } from "@/src/components/BodyProgress";
import { BodySilhouette, BodyView } from "@/src/components/BodySilhouette";
import { ProgressPhotos } from "@/src/components/ProgressPhotos";
import { Button, Card, Chip, ErrorState, Header, Icon, Loading, useToast } from "@/src/components/ui";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export default function BodyProfile() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const profile = useFitnessProfile();
  const measures = useMeasurements();
  const [view, setView] = useState<BodyView>("front");
  const p = profile.data;
  const ms = measures.data ?? [];

  const setIllustration = async (v: Illustration) => {
    qc.setQueryData(["fitness-profile"], { ...p, illustration: v });
    try {
      await api("/fitness-profile/illustration", { method: "PUT", body: { illustration: v } });
    } catch (e: any) {
      toast.show(e.message, "error");
      profile.refetch();
    }
  };

  const remove = async (id: string) => {
    try {
      await api(`/measurements/${id}`, { method: "DELETE" });
      await qc.invalidateQueries({ queryKey: ["measurements"] });
      toast.show("Entry deleted", "success");
    } catch (e: any) {
      toast.show(e.message, "error");
    }
  };

  const editBtn = (
    <Pressable style={s.iconBtn} onPress={() => router.push("/fitness-profile")} testID="body-edit-button" hitSlop={8}>
      <Icon name="create-outline" size={20} />
    </Pressable>
  );

  if (profile.isLoading || measures.isLoading) return <Loading />;
  if (profile.error || !p) return <ErrorState message="Unable to load your body profile" onRetry={profile.refetch} />;

  if (!p.exists)
    return (
      <View style={s.root}>
        <Header title="Body profile" />
        <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]}>
          <View style={s.empty} testID="body-empty-state">
            <BodySilhouette variant="neutral" view="front" height={220} />
            <Text style={s.emptyTitle}>Create your fitness profile</Text>
            <Text style={s.muted}>Add your height, weight and goals. Your body profile and progress history will appear here.</Text>
            <Button title="Create profile" icon="arrow-forward" onPress={() => router.push("/fitness-profile")} testID="body-create-profile-button" />
          </View>
          <ProgressPhotos />
        </ScrollView>
      </View>
    );

  const goal = GOAL_META[p.primary_goal ?? ""];
  const second = p.secondary_goal ? GOAL_META[p.secondary_goal] : null;
  const toGo = p.weight_kg != null && p.goal_weight_kg != null ? Math.round((kgTo(p.goal_weight_kg, p.weight_unit) - kgTo(p.weight_kg, p.weight_unit)) * 10) / 10 : null;
  const latest = [...ms].reverse();
  const latestOf = (key: (typeof MEASURE_FIELDS)[number]["key"]) => latest.find((m) => m[key] != null);

  return (
    <View style={s.root}>
      <Header title="Body profile" subtitle="Private to you" right={editBtn} />
      <ScrollView
        contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]}
        refreshControl={<RefreshControl refreshing={profile.isRefetching} onRefresh={() => Promise.all([profile.refetch(), measures.refetch()])} tintColor={colors.brandPrimary} />}
      >
        <Card style={s.figureCard} testID="body-figure-card">
          <View style={s.toggles}>
            {(["front", "side", "back"] as BodyView[]).map((v) => (
              <Chip key={v} label={v[0].toUpperCase() + v.slice(1)} selected={view === v} onPress={() => setView(v)} testID={`body-view-${v}`} />
            ))}
          </View>
          <View style={s.figureRow}>
            <View style={s.ruler}>
              <Text style={s.rulerText}>{formatHeight(p.height_cm, p.height_unit)}</Text>
              <View style={s.rulerLine} />
            </View>
            <BodySilhouette variant={p.illustration} view={view} height={300} testID="body-silhouette" />
            <View style={s.stats}>
              <Stat label="Height" value={formatHeight(p.height_cm, p.height_unit)} testID="body-stat-height" />
              <Stat label="Weight" value={formatWeight(p.weight_kg, p.weight_unit)} testID="body-stat-weight" />
              <Stat label="Goal weight" value={formatWeight(p.goal_weight_kg, p.weight_unit)} testID="body-stat-goal-weight" />
              <Stat label="Age" value={p.age_display ? String(p.age_display) : "—"} testID="body-stat-age" />
              {p.gender ? <Stat label="Gender" value={GENDER_LABEL[p.gender]} testID="body-stat-gender" /> : null}
            </View>
          </View>
          <Text style={s.label}>DISPLAY ILLUSTRATION</Text>
          <View style={s.toggles}>
            {(["female", "male", "neutral"] as Illustration[]).map((v) => (
              <Chip key={v} label={v[0].toUpperCase() + v.slice(1)} selected={p.illustration === v} onPress={() => setIllustration(v)} testID={`body-illustration-${v}`} />
            ))}
          </View>
          <Text style={s.disclaimer}>This illustration is for display only. Project SELF doesn&apos;t estimate body fat, body type, health or body composition from it.</Text>
        </Card>

        <Card style={s.goalCard} testID="body-goal-card">
          <View style={s.goalRow}>
            <View style={s.goalIcon}>
              <Icon name={goal?.icon ?? "flag-outline"} size={26} color={colors.onBrandPrimary} />
            </View>
            <View style={s.flex}>
              <Text style={s.label}>PRIMARY GOAL</Text>
              <Text style={s.goalTitle} testID="body-primary-goal">{goal?.label ?? "Not set"}</Text>
              {second ? <Text style={s.muted} testID="body-secondary-goal">Also: {second.label}</Text> : null}
            </View>
          </View>
          {toGo !== null ? (
            <Text style={s.target} testID="body-target-text">
              {toGo === 0 ? "You're at your goal weight." : `Target: ${formatWeight(p.goal_weight_kg, p.weight_unit)} · ${Math.abs(toGo)} ${p.weight_unit} ${toGo < 0 ? "to lose" : "to gain"}`}
            </Text>
          ) : (
            <Text style={s.muted}>No goal weight set — that&apos;s completely fine.</Text>
          )}
        </Card>

        <Card testID="body-latest-card">
          <View style={s.headRow}>
            <Text style={s.cardTitle}>Latest measurements</Text>
            <Button title="Log" small icon="add" onPress={() => router.push("/measurement")} testID="body-log-measurement-button" />
          </View>
          {ms.length ? (
            <View style={s.grid}>
              {MEASURE_FIELDS.map((f) => {
                const m = latestOf(f.key);
                return (
                  <View key={f.key} style={s.cell} testID={`body-latest-${f.key.split("_")[0]}`}>
                    <Text style={s.cellVal}>{m ? (f.kind === "weight" ? formatWeight(m[f.key] as number, p.weight_unit) : formatLength(m[f.key] as number, p.height_unit)) : "—"}</Text>
                    <Text style={s.muted}>{f.label}</Text>
                    {m ? <Text style={s.cellDate}>{formatDate(m.date)}</Text> : null}
                  </View>
                );
              })}
            </View>
          ) : (
            <Text style={s.muted} testID="body-no-measurements">No measurements recorded yet. Log your first entry to start tracking.</Text>
          )}
        </Card>

        {ms.length ? (
          <Card testID="body-progress-card">
            <Text style={s.cardTitle}>Progress history</Text>
            <BodyProgressChart profile={p} measurements={ms} testIDPrefix="body-progress" />
            <View style={s.history}>
              {latest.map((m) => (
                <View key={m.id} style={s.histRow} testID={`body-history-${m.id}`}>
                  <View style={s.flex}>
                    <Text style={s.histDate}>{formatDate(m.date)}</Text>
                    <Text style={s.muted} numberOfLines={2}>
                      {MEASURE_FIELDS.filter((f) => m[f.key] != null)
                        .map((f) => `${f.label} ${f.kind === "weight" ? formatWeight(m[f.key] as number, p.weight_unit) : formatLength(m[f.key] as number, p.height_unit)}`)
                        .join(" · ")}
                    </Text>
                  </View>
                  <Pressable onPress={() => router.push({ pathname: "/measurement", params: { id: m.id } })} style={s.delBtn} hitSlop={6} testID={`body-history-edit-${m.id}`}>
                    <Icon name="create-outline" size={18} color={colors.muted} />
                  </Pressable>
                  <Pressable onPress={() => remove(m.id)} style={s.delBtn} hitSlop={6} testID={`body-history-delete-${m.id}`}>
                    <Icon name="trash-outline" size={18} color={colors.muted} />
                  </Pressable>
                </View>
              ))}
            </View>
          </Card>
        ) : null}

        <ProgressPhotos />

        <Card testID="body-training-card">
          <View style={s.headRow}>
            <Text style={s.cardTitle}>Training preferences</Text>
          </View>
          {[
            ["Experience", EXPERIENCE_LABEL[p.experience ?? ""] ?? "—"],
            ["Environment", p.environment === "gym" ? "Gym" : p.environment === "home" ? "Home" : "—"],
            ["Equipment", p.environment === "gym" ? "Full gym" : ["Bodyweight", ...p.equipment.map((e) => EQUIPMENT_LABEL[e])].join(", ")],
            ["Days per week", p.days_per_week ? String(p.days_per_week) : "—"],
            ["Duration", p.session_minutes ? `${p.session_minutes} min` : "—"],
          ].map(([k, v]) => (
            <View key={k} style={s.prefRow}>
              <Text style={s.muted}>{k}</Text>
              <Text style={s.prefVal}>{v}</Text>
            </View>
          ))}
          <Button title="Edit fitness profile" variant="ghost" icon="create-outline" small onPress={() => router.push("/fitness-profile")} testID="body-edit-profile-button" style={s.editBtn} />
        </Card>
      </ScrollView>
    </View>
  );
}

function Stat({ label, value, testID }: { label: string; value: string; testID: string }) {
  const s = useStyles();
  return (
    <View testID={testID}>
      <Text style={s.statVal}>{value}</Text>
      <Text style={s.statLabel}>{label}</Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md },
  iconBtn: { width: 44, height: 44, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: c.surfaceSecondary },
  empty: { flex: 1, padding: spacing.xl, alignItems: "center", justifyContent: "center", gap: spacing.md },
  emptyTitle: { color: c.onSurface, fontSize: font.xxl, fontWeight: "500", textAlign: "center" },
  muted: { color: c.muted, fontSize: font.sm, lineHeight: 18 },
  figureCard: { gap: spacing.md },
  toggles: { flexDirection: "row", gap: spacing.sm },
  figureRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  ruler: { alignItems: "center", alignSelf: "stretch", width: 24 },
  rulerText: { color: c.brandPrimary, fontSize: 10, marginBottom: 4, width: 48, textAlign: "center" },
  rulerLine: { flex: 1, width: 2, backgroundColor: c.brandPrimary, opacity: 0.5, borderRadius: 1 },
  stats: { flex: 1, gap: spacing.md, paddingLeft: spacing.sm },
  statVal: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  statLabel: { color: c.muted, fontSize: 11, letterSpacing: 0.5 },
  label: { color: c.muted, fontSize: 11, letterSpacing: 1.5 },
  disclaimer: { color: c.muted, fontSize: 11, lineHeight: 16 },
  goalCard: { gap: spacing.md, borderColor: c.brandPrimary },
  goalRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  goalIcon: { width: 56, height: 56, borderRadius: radius.lg, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  goalTitle: { color: c.onSurface, fontSize: font.xl, fontWeight: "500" },
  target: { color: c.brandTertiary, fontSize: font.base },
  headRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.md },
  cardTitle: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: spacing.md },
  cell: { width: "33.33%", gap: 2 },
  cellVal: { color: c.onSurface, fontSize: font.base, fontWeight: "500" },
  cellDate: { color: c.muted, fontSize: 10 },
  history: { marginTop: spacing.md },
  histRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: c.divider },
  histDate: { color: c.onSurface, fontSize: font.base },
  delBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  prefRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: c.divider, gap: spacing.md },
  prefVal: { color: c.onSurface, fontSize: font.base, flexShrink: 1, textAlign: "right" },
  editBtn: { marginTop: spacing.md },
}));
