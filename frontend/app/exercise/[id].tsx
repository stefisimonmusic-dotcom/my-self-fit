import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { ErrorState, Icon, Loading, Tag } from "@/src/components/ui";
import { IMAGES } from "@/src/navigation";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export default function ExerciseDetail() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: ex, isLoading, error, refetch } = useQuery({ queryKey: ["exercise", id], queryFn: () => api<any>(`/exercises/${id}`) });

  if (isLoading) return <Loading />;
  if (error || !ex) return <ErrorState message="Exercise unavailable" onRetry={refetch} />;

  return (
    <View style={s.root}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xl }} showsVerticalScrollIndicator={false}>
        <View style={s.media}>
          <Image source={{ uri: IMAGES.gym }} style={s.fill} contentFit="cover" transition={300} />
          <LinearGradient colors={[colors.scrimStart, colors.scrimEnd]} style={s.fill} />
          <View style={s.mediaBody}>
            <Text style={s.pattern}>{ex.pattern.replace("_h", " · horizontal").replace("_v", " · vertical").toUpperCase()}</Text>
            <Text style={s.title} testID="exercise-name">{ex.name}</Text>
          </View>
        </View>
        <View style={s.sheet}>
          <Text style={s.label}>TARGET MUSCLES</Text>
          <View style={s.tags}>{ex.muscles.map((m: string) => <Tag key={m} label={m} />)}</View>
          <Text style={s.label}>EQUIPMENT</Text>
          <View style={s.tags}>{ex.equipment.map((m: string) => <Tag key={m} label={m} tone="neutral" />)}</View>
          <Text style={s.label}>HOW TO</Text>
          <View style={s.steps} testID="exercise-steps">
            {ex.steps.map((st: string, i: number) => (
              <View key={i} style={s.step}>
                <View style={s.stepNum}>
                  <Text style={s.stepNumText}>{i + 1}</Text>
                </View>
                <Text style={s.stepText}>{st}</Text>
              </View>
            ))}
          </View>
          <Text style={s.label}>COACHING CUES</Text>
          <View style={s.cues}>
            {ex.cues.map((cue: string) => (
              <View key={cue} style={s.cue}>
                <Icon name="checkmark-circle-outline" size={18} color={colors.brandPrimary} />
                <Text style={s.cueText}>{cue}</Text>
              </View>
            ))}
          </View>
          {ex.easier ? (
            <Pressable style={s.easier} onPress={() => router.push(`/exercise/${ex.easier}`)} testID="exercise-easier-link">
              <Icon name="swap-horizontal" size={20} color={colors.brandTertiary} />
              <View style={s.flex}>
                <Text style={s.easierLabel}>Need it easier or pain-free?</Text>
                <Text style={s.easierName}>Try {ex.easier_name}</Text>
              </View>
              <Icon name="chevron-forward" size={18} color={colors.brandTertiary} />
            </Pressable>
          ) : null}
          <Text style={s.safety}>Stop if you feel sharp pain. Soreness is normal; pain is not.</Text>
        </View>
      </ScrollView>
      <Pressable style={[s.back, { top: insets.top + spacing.sm }]} onPress={() => router.back()} testID="exercise-back-button">
        <Icon name="chevron-back" size={22} />
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  flex: { flex: 1 },
  fill: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  media: { height: 320, justifyContent: "flex-end" },
  mediaBody: { padding: spacing.xl, paddingBottom: spacing.xxl, gap: spacing.xs },
  pattern: { color: c.brandPrimary, fontSize: font.sm, letterSpacing: 1.5 },
  title: { color: c.onSurface, fontSize: 30, fontWeight: "500" },
  sheet: { marginTop: -spacing.lg, backgroundColor: c.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: spacing.xl, gap: spacing.md },
  label: { color: c.muted, fontSize: font.sm, letterSpacing: 1.5, marginTop: spacing.sm },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  steps: { gap: spacing.md },
  step: { flexDirection: "row", gap: spacing.md },
  stepNum: { width: 28, height: 28, borderRadius: radius.pill, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
  stepNumText: { color: c.brandPrimary, fontSize: font.base, fontWeight: "500" },
  stepText: { color: c.onSurface, fontSize: font.lg, lineHeight: 24, flex: 1 },
  cues: { gap: spacing.sm },
  cue: { flexDirection: "row", gap: spacing.sm, alignItems: "center" },
  cueText: { color: c.onSurface, fontSize: font.base },
  easier: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: c.brandTertiarySoft, marginTop: spacing.md },
  easierLabel: { color: c.muted, fontSize: font.sm },
  easierName: { color: c.brandTertiary, fontSize: font.lg, fontWeight: "500" },
  safety: { color: c.muted, fontSize: font.sm, marginTop: spacing.md },
  back: { position: "absolute", left: spacing.lg, width: 44, height: 44, borderRadius: radius.pill, backgroundColor: c.glass, alignItems: "center", justifyContent: "center" },
}));
