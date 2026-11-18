import { Pressable, Text, View } from "react-native";

import { GOAL_KEYS, GOAL_META } from "@/src/body";
import { Icon, tap } from "@/src/components/ui";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

/** Visual 2-column goal tiles. Tapping the selected tile again clears it when `allowClear` is set. */
export function GoalCards({
  value,
  onChange,
  exclude,
  allowClear,
  compact,
  testIDPrefix,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  exclude?: string | null;
  allowClear?: boolean;
  compact?: boolean;
  testIDPrefix: string;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.grid}>
      {GOAL_KEYS.filter((k) => k !== exclude).map((k) => {
        const g = GOAL_META[k];
        const on = value === k;
        return (
          <Pressable
            key={k}
            testID={`${testIDPrefix}-${k}`}
            onPress={() => {
              tap();
              onChange(on && allowClear ? null : k);
            }}
            style={({ pressed }) => [s.tile, compact && s.tileCompact, on && s.tileOn, pressed && { opacity: 0.9 }]}
          >
            <View style={s.top}>
              <View style={[s.iconWrap, compact && s.iconSmall, on && { backgroundColor: colors.brandPrimary }]}>
                <Icon name={g.icon} size={compact ? 18 : 24} color={on ? colors.onBrandPrimary : colors.brandPrimary} />
              </View>
              {on ? <Icon name="checkmark-circle" size={20} color={colors.brandPrimary} /> : null}
            </View>
            <Text style={s.label}>{g.label}</Text>
            {!compact ? <Text style={s.desc}>{g.desc}</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  tile: { width: "48.8%", minHeight: 138, padding: spacing.md, borderRadius: radius.lg, backgroundColor: c.surfaceSecondary, borderWidth: 1.5, borderColor: c.border, gap: spacing.xs },
  tileCompact: { minHeight: 84 },
  tileOn: { borderColor: c.brandPrimary, backgroundColor: c.brandPrimarySoft },
  top: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: spacing.xs },
  iconWrap: { width: 48, height: 48, borderRadius: radius.md, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
  iconSmall: { width: 36, height: 36 },
  label: { color: c.onSurface, fontSize: font.base, fontWeight: "500" },
  desc: { color: c.muted, fontSize: font.sm, lineHeight: 17 },
}));
