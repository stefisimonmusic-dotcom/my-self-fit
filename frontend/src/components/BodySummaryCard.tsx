import { useRouter } from "expo-router";
import { Pressable, Text, View } from "react-native";

import { formatDate, formatLength, formatWeight, GOAL_META, MEASURE_FIELDS, useFitnessProfile, useMeasurements } from "@/src/body";
import { BodySilhouette } from "@/src/components/BodySilhouette";
import { Button, Icon } from "@/src/components/ui";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

/** Dashboard card: goal, current/goal weight, latest measurements, links to body profile and edit form. */
export function BodySummaryCard() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const { data: p } = useFitnessProfile();
  const { data: ms } = useMeasurements();
  if (!p) return null;

  if (!p.exists)
    return (
      <View style={s.card} testID="home-body-profile-cta">
        <View style={s.row}>
          <View style={s.iconWrap}>
            <Icon name="body-outline" size={22} color={colors.brandPrimary} />
          </View>
          <View style={s.flex}>
            <Text style={s.title}>Complete your fitness profile</Text>
            <Text style={s.sub}>Add height, weight and goals to unlock your body profile and progress tracking.</Text>
          </View>
        </View>
        <Button title="Set up profile" small icon="arrow-forward" onPress={() => router.push("/fitness-profile")} testID="home-body-setup-button" />
      </View>
    );

  const latest = ms?.length ? ms[ms.length - 1] : null;
  const latestVals = latest ? MEASURE_FIELDS.filter((f) => f.key !== "weight_kg" && latest[f.key] != null) : [];

  return (
    <Pressable style={({ pressed }) => [s.card, pressed && { opacity: 0.92 }]} onPress={() => router.push("/body-profile")} testID="home-body-summary-card">
      <View style={s.row}>
        <BodySilhouette variant={p.illustration} view="front" height={96} />
        <View style={s.flex}>
          <Text style={s.kicker}>BODY PROFILE</Text>
          <Text style={s.title} testID="home-body-goal">{GOAL_META[p.primary_goal ?? ""]?.label ?? "No goal set"}</Text>
          <View style={s.stats}>
            <View>
              <Text style={s.statVal} testID="home-body-weight">{formatWeight(p.weight_kg, p.weight_unit)}</Text>
              <Text style={s.sub}>Current</Text>
            </View>
            <View>
              <Text style={s.statVal} testID="home-body-goal-weight">{formatWeight(p.goal_weight_kg, p.weight_unit)}</Text>
              <Text style={s.sub}>Goal</Text>
            </View>
          </View>
        </View>
        <Icon name="chevron-forward" size={18} color={colors.muted} />
      </View>
      {latest ? (
        <Text style={s.latest} testID="home-body-latest-measurement">
          Last logged {formatDate(latest.date)}
          {latestVals.length ? " · " + latestVals.slice(0, 3).map((f) => `${f.label} ${formatLength(latest[f.key] as number, p.height_unit)}`).join(" · ") : ""}
        </Text>
      ) : (
        <Text style={s.latest}>No measurements yet — tap to log your first one.</Text>
      )}
      <View style={s.actions}>
        <Button title="Log measurement" small variant="secondary" icon="add" onPress={() => router.push("/measurement")} testID="home-body-log-button" style={s.flex} />
        <Button title="Edit profile" small variant="ghost" icon="create-outline" onPress={() => router.push("/fitness-profile")} testID="home-body-edit-button" style={s.flex} />
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  flex: { flex: 1 },
  card: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, gap: spacing.md, marginTop: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  iconWrap: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: c.brandPrimarySoft, alignItems: "center", justifyContent: "center" },
  kicker: { color: c.brandPrimary, fontSize: 11, letterSpacing: 1.5 },
  title: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  sub: { color: c.muted, fontSize: font.sm, lineHeight: 18 },
  stats: { flexDirection: "row", gap: spacing.xl, marginTop: spacing.sm },
  statVal: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  latest: { color: c.muted, fontSize: font.sm, lineHeight: 18 },
  actions: { flexDirection: "row", gap: spacing.sm },
}));
