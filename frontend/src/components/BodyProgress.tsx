import { useState } from "react";
import { Text, View } from "react-native";

import { formatDate, FitnessProfile, kgTo, cmTo, lengthUnit, Measurement, MEASURE_FIELDS } from "@/src/body";
import { LineChart } from "@/src/components/LineChart";
import { Chip, HScroll } from "@/src/components/ui";
import { font, makeStyles, spacing } from "@/src/theme";

/** Metric picker + line chart over the user's own recorded measurements. Renders nothing if there's no data. */
export function BodyProgressChart({ profile, measurements, testIDPrefix }: { profile: FitnessProfile; measurements: Measurement[]; testIDPrefix: string }) {
  const s = useStyles();
  const available = MEASURE_FIELDS.filter((f) => measurements.some((m) => m[f.key] != null));
  const [metric, setMetric] = useState<string | null>(null);
  if (!available.length) return null;
  const field = available.find((f) => f.key === metric) ?? available[0];
  const unit = field.kind === "weight" ? profile.weight_unit : lengthUnit(profile.height_unit);
  const points = measurements
    .filter((m) => m[field.key] != null)
    .map((m) => {
      const v = m[field.key] as number;
      return { label: formatDate(m.date), value: field.kind === "weight" ? kgTo(v, profile.weight_unit) : cmTo(v, profile.height_unit) };
    });
  const first = points[0].value;
  const last = points[points.length - 1].value;
  const diff = Math.round((last - first) * 10) / 10;

  return (
    <View style={s.wrap}>
      <View style={s.bleed}>
        <HScroll>
          {available.map((f) => (
            <Chip key={f.key} label={f.label} selected={field.key === f.key} onPress={() => setMetric(f.key)} testID={`${testIDPrefix}-metric-${f.key.split("_")[0]}`} />
          ))}
        </HScroll>
      </View>
      <Text style={s.change} testID={`${testIDPrefix}-change`}>
        {points.length > 1 ? `${diff > 0 ? "+" : ""}${diff} ${unit} since ${points[0].label}` : `${Math.round(last * 10) / 10} ${unit} · first entry`}
      </Text>
      <LineChart points={points} unit={unit} testID={`${testIDPrefix}-chart`} />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  wrap: { gap: spacing.xs },
  bleed: { marginHorizontal: -spacing.lg },
  change: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
}));
