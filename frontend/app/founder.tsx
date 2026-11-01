import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, Header } from "@/src/components/ui";
import { IMAGES } from "@/src/navigation";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

const VALUES = [
  ["Inclusive by design", "Every body, every starting point. No intimidation, no ego."],
  ["Explain the WHY", "Understanding builds confidence. Confidence builds consistency."],
  ["Independence is the goal", "We coach you towards not needing us."],
];

export default function Founder() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  return (
    <View style={s.root}>
      <Header title="Our vision" />
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xl }}>
        <View style={s.hero}>
          <Image source={{ uri: IMAGES.academy }} style={s.fill} contentFit="cover" />
          <LinearGradient colors={[colors.scrimStart, colors.scrimEnd]} style={s.fill} />
          <View style={s.heroBody}>
            <Text style={s.kicker}>FROM THE FOUNDER</Text>
            <Text style={s.title} testID="founder-title">A little guidance.{"\n"}A lot of growth.</Text>
          </View>
        </View>
        <View style={s.body}>
          <Text style={s.p}>
            Hi, I&apos;m Stefi Simon. For years I watched friends walk into gyms, feel lost, copy a random routine — and quit within weeks. Not because they lacked discipline, but because nobody explained the why.
          </Text>
          <Text style={s.p}>
            Project SELF is the coach I wish everyone had at the start: one that meets you where you are, builds a plan around your real life, and teaches you along the way.
          </Text>
          <Text style={s.p}>
            Our mission is simple — help beginners understand their bodies, train with structure, track honest progress and reflect every week, until they can confidently become their own fitness coach.
          </Text>
          {VALUES.map(([t, b]) => (
            <View key={t} style={s.value}>
              <Text style={s.valueTitle}>{t}</Text>
              <Text style={s.valueBody}>{b}</Text>
            </View>
          ))}
          <View style={s.beta}>
            <Text style={s.betaTitle}>You&apos;re a Founding Beta member</Text>
            <Text style={s.valueBody}>Your feedback directly shapes what we build next. Thank you for being here early.</Text>
            <Button title="Share feedback" variant="peach" small onPress={() => router.push("/feedback")} testID="founder-feedback-button" />
          </View>
          <Text style={s.sign}>— Stefi</Text>
        </View>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  fill: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  hero: { height: 280, justifyContent: "flex-end" },
  heroBody: { padding: spacing.xl, gap: spacing.sm },
  kicker: { color: c.brandTertiary, fontSize: font.sm, letterSpacing: 2 },
  title: { color: c.onSurface, fontSize: 32, lineHeight: 38, fontWeight: "500" },
  body: { padding: spacing.xl, gap: spacing.lg },
  p: { color: c.onSurface, fontSize: font.lg, lineHeight: 26 },
  value: { paddingLeft: spacing.lg, borderLeftWidth: 2, borderLeftColor: c.brandPrimary, gap: 4 },
  valueTitle: { color: c.brandPrimary, fontSize: font.lg, fontWeight: "500" },
  valueBody: { color: c.muted, fontSize: font.base, lineHeight: 21 },
  beta: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: c.brandTertiarySoft, gap: spacing.sm, alignItems: "flex-start" },
  betaTitle: { color: c.brandTertiary, fontSize: font.lg, fontWeight: "500" },
  sign: { color: c.brandTertiary, fontSize: font.xl, fontStyle: "italic" },
}));
