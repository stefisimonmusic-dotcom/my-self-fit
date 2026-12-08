import { Text, View } from "react-native";

import { font, makeStyles, radius, spacing } from "@/src/theme";

const STEPS = ["Account", "Assessment", "Workout", "Nutrition", "Membership"];

/** Shows where the member is in the first-time journey: Account → Assessment → Workout → Nutrition → Membership. */
export function JourneyProgress({ current }: { current: number }) {
  const s = useStyles();
  return (
    <View style={s.wrap} testID="journey-progress" accessibilityLabel={`Step ${current + 1} of ${STEPS.length}: ${STEPS[current]}`}>
      <View style={s.bars}>
        {STEPS.map((k, i) => (
          <View key={k} style={[s.bar, i <= current && s.barOn]} />
        ))}
      </View>
      <Text style={s.label}>
        Step {current + 1} of {STEPS.length} · {STEPS[current]}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  wrap: { gap: spacing.xs },
  bars: { flexDirection: "row", gap: 6 },
  bar: { flex: 1, height: 4, borderRadius: radius.pill, backgroundColor: c.surfaceTertiary },
  barOn: { backgroundColor: c.brandPrimary },
  label: { color: c.muted, fontSize: font.sm },
}));
