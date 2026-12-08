import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/src/components/ui";
import { IMAGES } from "@/src/navigation";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

/** First screen for new visitors: one message, one button. */
export default function Welcome() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  return (
    <View style={s.root}>
      <Image source={{ uri: IMAGES.hero }} style={s.bg} contentFit="cover" transition={300} />
      <LinearGradient colors={[colors.scrimStart, colors.scrimEnd]} style={s.bg} />
      <View style={[s.content, { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.xl }]}>
        <View style={s.brandRow}>
          <View style={s.logo}>
            <Text style={s.logoText}>S</Text>
          </View>
          <Text style={s.brand} testID="welcome-brand">PROJECT SELF</Text>
        </View>
        <Animated.View entering={FadeInDown.duration(600)} style={s.text}>
          <Text style={s.title} testID="welcome-tagline">Become your{"\n"}<Text style={s.accent}>own coach.</Text></Text>
          <Text style={s.lead}>Your fitness journey starts with understanding your body, your goals and your lifestyle.</Text>
          <Button title="GET STARTED" icon="arrow-forward" onPress={() => router.push("/auth/email")} testID="welcome-get-started-button" />
          <Text style={s.note}>Already a member? Tap Get started and use the same email.</Text>
        </Animated.View>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  bg: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  content: { flex: 1, paddingHorizontal: spacing.xl, justifyContent: "space-between", maxWidth: 560, width: "100%", alignSelf: "center" },
  brandRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  logo: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  logoText: { color: c.onBrandPrimary, fontSize: font.xl, fontWeight: "500" },
  brand: { color: c.onSurface, fontSize: font.base, letterSpacing: 3, fontWeight: "500" },
  text: { gap: spacing.lg },
  title: { color: c.onSurface, fontSize: 44, lineHeight: 50, fontWeight: "500", letterSpacing: -0.5 },
  accent: { color: c.brandPrimary },
  lead: { color: c.onSurface, opacity: 0.88, fontSize: font.lg, lineHeight: 25, marginBottom: spacing.sm },
  note: { color: c.onSurface, opacity: 0.7, fontSize: font.sm, textAlign: "center" },
}));
