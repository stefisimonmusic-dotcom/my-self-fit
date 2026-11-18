import { useState } from "react";
import { Text, View } from "react-native";
import Svg, { Circle, Line, Polyline } from "react-native-svg";

import { font, makeStyles, spacing, useTheme } from "@/src/theme";

/** Simple line chart of real data points (oldest → newest). */
export function LineChart({ points, unit, testID, height = 150 }: { points: { label: string; value: number }[]; unit: string; testID?: string; height?: number }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [w, setW] = useState(0);
  const pad = 12;
  const vals = points.map((p) => p.value);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const xy = points.map((p, i) => {
    const x = points.length === 1 ? w / 2 : pad + (i * (w - pad * 2)) / (points.length - 1);
    const y = pad + (1 - (p.value - min) / span) * (height - pad * 2);
    return { x, y: points.length === 1 || max === min ? height / 2 : y };
  });
  const fmt = (n: number) => String(Math.round(n * 10) / 10);

  return (
    <View testID={testID}>
      <View style={s.range}>
        <Text style={s.caption}>
          Low {fmt(min)} {unit}
        </Text>
        <Text style={s.caption}>
          High {fmt(max)} {unit}
        </Text>
      </View>
      <View style={{ height }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        {w > 0 ? (
          <Svg width={w} height={height}>
            <Line x1={0} x2={w} y1={height / 2} y2={height / 2} stroke={colors.divider} strokeDasharray="4 6" />
            {xy.length > 1 ? <Polyline points={xy.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke={colors.brandPrimary} strokeWidth={2.5} strokeLinejoin="round" /> : null}
            {xy.map((p, i) => (
              <Circle key={i} cx={p.x} cy={p.y} r={i === xy.length - 1 ? 5 : 3.5} fill={i === xy.length - 1 ? colors.brandPrimary : colors.surfaceSecondary} stroke={colors.brandPrimary} strokeWidth={2} />
            ))}
          </Svg>
        ) : null}
      </View>
      <View style={s.range}>
        <Text style={s.caption}>{points[0]?.label}</Text>
        {points.length > 1 ? <Text style={s.caption}>{points[points.length - 1].label}</Text> : null}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  range: { flexDirection: "row", justifyContent: "space-between", marginVertical: spacing.xs },
  caption: { color: c.muted, fontSize: font.sm },
}));
