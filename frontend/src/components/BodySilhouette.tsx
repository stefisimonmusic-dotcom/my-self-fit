import Svg, { Ellipse, G, Path } from "react-native-svg";

import type { Illustration } from "@/src/body";
import { useTheme } from "@/src/theme";

export type BodyView = "front" | "side" | "back";

// Neutral mannequin proportions (half-widths from the centre line). Display only — never used to estimate anything.
const FRONT = {
  female: { sh: 36, waist: 26, hip: 37, arm: 13, leg: 22, gap: 15 },
  male: { sh: 46, waist: 32, hip: 34, arm: 15, leg: 24, gap: 17 },
  neutral: { sh: 41, waist: 29, hip: 35, arm: 14, leg: 23, gap: 16 },
};
const SIDE = {
  female: { fc: 122, fw: 112, fh: 116, bc: 82, bw: 88, bh: 80 },
  male: { fc: 122, fw: 116, fh: 114, bc: 80, bw: 86, bh: 84 },
  neutral: { fc: 120, fw: 114, fh: 114, bc: 81, bw: 87, bh: 82 },
};

export function BodySilhouette({ variant, view, height = 320, testID }: { variant: Illustration; view: BodyView; height?: number; testID?: string }) {
  const { colors } = useTheme();
  const fill = colors.surfaceTertiary;
  const line = colors.brandPrimary;
  const detail = colors.border;
  const width = (height * 200) / 440;

  const limbs: { d: string; w: number }[] = [];
  let torso = "";
  let neck = "";
  let head = { cx: 100, cy: 40, rx: 21, ry: 25 };
  const details: string[] = [];

  if (view === "side") {
    const p = SIDE[variant];
    const a = FRONT[variant];
    torso = `M 90 90 Q ${p.fc} 96 ${p.fc} 128 Q ${p.fc} 150 ${p.fw} 172 Q ${p.fh} 200 ${p.fh - 2} 232 L ${p.bh + 4} 232 Q ${p.bh} 205 ${p.bw} 172 Q ${p.bc} 140 ${p.bc + 2} 110 Q ${p.bc + 4} 92 90 90 Z`;
    neck = "M 98 62 L 96 92";
    head = { cx: 102, cy: 40, rx: 22, ry: 25 };
    limbs.push({ d: "M 100 228 L 101 330 L 99 412", w: a.leg + 6 });
    limbs.push({ d: "M 99 418 L 116 420", w: 10 });
    limbs.push({ d: "M 100 102 L 103 172 L 106 242", w: a.arm });
  } else {
    const p = FRONT[variant];
    const L = (x: number) => 100 - x;
    const R = (x: number) => 100 + x;
    torso = `M ${L(p.sh)} 96 Q 100 80 ${R(p.sh)} 96 Q ${R(p.sh + 2)} 130 ${R(p.waist)} 170 Q ${R(p.hip + 2)} 200 ${R(p.hip)} 232 L ${L(p.hip)} 232 Q ${L(p.hip + 2)} 200 ${L(p.waist)} 170 Q ${L(p.sh + 2)} 130 ${L(p.sh)} 96 Z`;
    neck = "M 100 62 L 100 88";
    limbs.push({ d: `M ${L(p.sh - 4)} 100 L ${L(p.sh + 8)} 172 L ${L(p.sh + 14)} 246`, w: p.arm });
    limbs.push({ d: `M ${R(p.sh - 4)} 100 L ${R(p.sh + 8)} 172 L ${R(p.sh + 14)} 246`, w: p.arm });
    limbs.push({ d: `M ${L(p.gap)} 224 L ${L(p.gap + 2)} 330 L ${L(p.gap + 3)} 416`, w: p.leg });
    limbs.push({ d: `M ${R(p.gap)} 224 L ${R(p.gap + 2)} 330 L ${R(p.gap + 3)} 416`, w: p.leg });
    if (view === "back") {
      details.push("M 100 96 L 100 214");
      details.push(`M ${L(p.sh - 12)} 112 Q ${L(p.sh - 20)} 132 ${L(10)} 128`);
      details.push(`M ${R(p.sh - 12)} 112 Q ${R(p.sh - 20)} 132 ${R(10)} 128`);
    }
  }

  return (
    <Svg width={width} height={height} viewBox="0 0 200 440" testID={testID}>
      <G strokeLinecap="round" strokeLinejoin="round" fill="none">
        {limbs.map((l, i) => (
          <Path key={`o${i}`} d={l.d} stroke={line} strokeWidth={l.w + 3} />
        ))}
        <Path d={neck} stroke={line} strokeWidth={21} />
      </G>
      <Path d={torso} fill={fill} stroke={line} strokeWidth={1.5} />
      <G strokeLinecap="round" strokeLinejoin="round" fill="none">
        {limbs.map((l, i) => (
          <Path key={`f${i}`} d={l.d} stroke={fill} strokeWidth={l.w} />
        ))}
        <Path d={neck} stroke={fill} strokeWidth={18} />
        {details.map((d, i) => (
          <Path key={`d${i}`} d={d} stroke={detail} strokeWidth={2} />
        ))}
      </G>
      <Ellipse cx={head.cx} cy={head.cy} rx={head.rx} ry={head.ry} fill={fill} stroke={line} strokeWidth={1.5} />
    </Svg>
  );
}
