import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { ScrollView, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, Icon, IconName } from "@/src/components/ui";
import { IMAGES } from "@/src/navigation";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

const PILLARS: { icon: IconName; title: string; body: string }[] = [
  { icon: "compass-outline", title: "Understand", body: "A short assessment shapes a plan around your body, schedule and equipment." },
  { icon: "barbell-outline", title: "Train", body: "Clear sessions with the WHY behind every exercise, sets and reps." },
  { icon: "trending-up-outline", title: "Grow", body: "Log, review weekly and learn — until you can coach yourself." },
];

export default function Welcome() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  return (
    <View style={s.root}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 140 }} showsVerticalScrollIndicator={false}>
        <View style={s.hero}>
          <Image source={{ uri: IMAGES.hero }} style={s.heroImg} contentFit="cover" transition={300} />
          <LinearGradient colors={[colors.scrimStart, colors.scrimEnd]} style={s.heroImg} />
          <View style={[s.heroContent, { paddingTop: insets.top + spacing.xl }]}>
            <View style={s.brandRow}>
              <View style={s.logo}>
                <Text style={s.logoText}>S</Text>
              </View>
              <Text style={s.brand}>PROJECT SELF</Text>
              <View style={s.beta}>
                <Text style={s.betaText}>Founding Beta</Text>
              </View>
            </View>
            <Animated.View entering={FadeInDown.duration(600)} style={s.heroText}>
              <Text style={s.title} testID="welcome-tagline">
                A little guidance.{"\n"}
                <Text style={s.titleAccent}>A lot of growth.</Text>
              </Text>
              <Text style={s.lead}>
                Beginner-friendly coaching that helps you understand your body, train with structure and become your own coach.
              </Text>
            </Animated.View>
          </View>
        </View>

        <View style={s.body}>
          {PILLARS.map((p, i) => (
            <Animated.View key={p.title} entering={FadeInDown.delay(150 + i * 100)} style={s.pillar}>
              <View style={s.pillarIcon}>
                <Icon name={p.icon} size={22} color={colors.brandPrimary} />
              </View>
              <View style={s.flex}>
                <Text style={s.pillarTitle}>{p.title}</Text>
                <Text style={s.pillarBody}>{p.body}</Text>
              </View>
            </Animated.View>
          ))}
          <View style={s.quote}>
            <Text style={s.quoteText}>
              “I built Project SELF for everyone who has ever felt lost in a gym. You don&apos;t need to know everything — you just need to start.”
            </Text>
            <Text style={s.quoteBy}>— Stefi Simon, Founder</Text>
          </View>
        </View>
      </ScrollView>
      <View style={[s.footer, { paddingBottom: insets.bottom + spacing.lg }]}>
        <Button title="Get started — it's free" onPress={() => router.push("/register")} testID="welcome-get-started-button" icon="arrow-forward" />
        <Button title="I already have an account" variant="ghost" onPress={() => router.push("/login")} testID="welcome-login-button" />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  flex: { flex: 1 },
  hero: { height: 520 },
  heroImg: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  heroContent: { flex: 1, paddingHorizontal: spacing.xl, justifyContent: "space-between", paddingBottom: spacing.xl },
  brandRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  logo: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  logoText: { color: c.onBrandPrimary, fontSize: font.xl, fontWeight: "500" },
  brand: { color: c.onSurface, fontSize: font.base, letterSpacing: 3, fontWeight: "500", flex: 1 },
  beta: { borderWidth: 1, borderColor: c.brandTertiary, borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  betaText: { color: c.brandTertiary, fontSize: font.sm },
  heroText: { gap: spacing.lg },
  title: { color: c.onSurface, fontSize: 40, lineHeight: 46, fontWeight: "500", letterSpacing: -0.5 },
  titleAccent: { color: c.brandPrimary },
  lead: { color: c.onSurface, opacity: 0.85, fontSize: font.lg, lineHeight: 24 },
  body: { paddingHorizontal: spacing.xl, gap: spacing.md, paddingTop: spacing.sm },
  pillar: { flexDirection: "row", gap: spacing.lg, padding: spacing.lg, backgroundColor: c.surfaceSecondary, borderRadius: radius.lg, borderWidth: 1, borderColor: c.border },
  pillarIcon: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: c.brandPrimarySoft, alignItems: "center", justifyContent: "center" },
  pillarTitle: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  pillarBody: { color: c.muted, fontSize: font.base, lineHeight: 21, marginTop: 2 },
  quote: { marginTop: spacing.lg, paddingLeft: spacing.lg, borderLeftWidth: 2, borderLeftColor: c.brandTertiary, gap: spacing.sm },
  quoteText: { color: c.onSurface, fontSize: font.lg, lineHeight: 26, fontStyle: "italic" },
  quoteBy: { color: c.brandTertiary, fontSize: font.base },
  footer: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: spacing.xl, paddingTop: spacing.lg, gap: spacing.sm, backgroundColor: c.surface, borderTopWidth: 1, borderTopColor: c.border },
}));
