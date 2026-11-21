import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { Pressable, ScrollView, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { ErrorState, Header, Icon, Loading } from "@/src/components/ui";
import { IMAGES } from "@/src/navigation";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

const COVERS = [IMAGES.academy, IMAGES.mats, IMAGES.hero];

export default function Academy() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["lessons"], queryFn: () => api<any[]>("/lessons") });

  const done = data?.filter((l) => l.completed).length ?? 0;
  return (
    <View style={s.root}>
      <Header title="SELF Academy" subtitle={data ? `${done} of ${data.length} lessons complete` : undefined} />
      {isLoading ? (
        <Loading />
      ) : error || !data ? (
        <ErrorState message="Unable to load lessons" onRetry={refetch} />
      ) : (
        <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]}>
          <Text style={s.intro}>Short, honest lessons to help you understand the why — so one day you won&apos;t need a coach.</Text>
          {data.map((l, i) => (
            <Animated.View key={l.id} entering={FadeInDown.delay(i * 60)}>
              <Pressable style={({ pressed }) => [s.card, pressed && { opacity: 0.9 }]} onPress={() => router.push(l.locked ? "/membership" : `/academy/${l.id}`)} testID={`academy-lesson-${l.id}`}>
                <Image source={{ uri: COVERS[i % COVERS.length] }} style={s.fill} contentFit="cover" transition={300} />
                <LinearGradient colors={[colors.scrimStart, colors.scrimEnd]} locations={[0, 0.8]} style={s.fill} />
                <View style={s.cardBody}>
                  <View style={s.metaRow}>
                    <Text style={s.cat}>{l.category.toUpperCase()} · {l.minutes} MIN</Text>
                    {l.completed ? <Icon name="checkmark-circle" size={20} color={colors.brandPrimary} /> : l.locked ? (
                      <View style={s.lock} testID={`academy-locked-${l.id}`}><Icon name="lock-closed" size={12} color={colors.onBrandPrimary} /><Text style={s.lockText}>PRO</Text></View>
                    ) : null}
                  </View>
                  <Text style={s.title}>{l.title}</Text>
                  <Text style={s.summary}>{l.summary}</Text>
                </View>
              </Pressable>
            </Animated.View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: spacing.lg, gap: spacing.md },
  intro: { color: c.muted, fontSize: font.base, lineHeight: 21 },
  card: { height: 200, borderRadius: radius.lg, overflow: "hidden", justifyContent: "flex-end", borderWidth: 1, borderColor: c.border },
  fill: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  cardBody: { padding: spacing.lg, gap: 4 },
  metaRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  cat: { color: c.brandPrimary, fontSize: 11, letterSpacing: 1.5 },
  lock: { flexDirection: "row", alignItems: "center", gap: 3, backgroundColor: c.brandPrimary, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  lockText: { color: c.onBrandPrimary, fontSize: 10, letterSpacing: 1, fontWeight: "600" },
  title: { color: c.onSurface, fontSize: font.xl, fontWeight: "500" },
  summary: { color: c.onSurface, opacity: 0.8, fontSize: font.base },
}));
