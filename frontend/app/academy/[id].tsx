import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { Button, Card, ErrorState, Header, Icon, Loading, useToast } from "@/src/components/ui";
import { UpgradeCard } from "@/src/components/ProGate";
import { font, makeStyles, spacing, useTheme } from "@/src/theme";

export default function Lesson() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  const { refresh } = useAuth();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: l, isLoading, error, refetch } = useQuery({ queryKey: ["lesson", id], queryFn: () => api<any>(`/lessons/${id}`) });
  const [saving, setSaving] = useState(false);

  const complete = async () => {
    setSaving(true);
    try {
      await api(`/lessons/${id}/complete`, { method: "POST" });
      await Promise.all([refetch(), qc.invalidateQueries({ queryKey: ["lessons"] }), refresh()]);
      toast.show("Lesson complete — nice work", "success");
    } catch (e: any) {
      toast.show(e.message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={s.root}>
      <Header title={l?.category ?? "Lesson"} subtitle={l ? `${l.minutes} min read` : undefined} />
      {isLoading ? (
        <Loading />
      ) : (error as any)?.status === 402 ? (
        <View style={s.content}>
          <UpgradeCard testID="lesson-upgrade" title="This lesson is part of SELF Pro" message="Upgrade to unlock the full SELF Academy library. The first lesson of every topic stays free." />
        </View>
      ) : error || !l ? (
        <ErrorState message="Unable to load this lesson" onRetry={refetch} />
      ) : (
        <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]}>
          <Text style={s.title} testID="lesson-title">{l.title}</Text>
          <Text style={s.by}>By Stefi Simon</Text>
          {l.body.map((p: string, i: number) => (
            <Text key={i} style={s.p}>{p}</Text>
          ))}
          <Card style={s.take} testID="lesson-takeaways">
            <Text style={s.takeLabel}>KEY TAKEAWAYS</Text>
            {l.takeaways.map((t: string) => (
              <View key={t} style={s.takeRow}>
                <Icon name="leaf-outline" size={16} color={colors.brandPrimary} />
                <Text style={s.takeText}>{t}</Text>
              </View>
            ))}
          </Card>
          {l.completed ? (
            <View style={s.done} testID="lesson-completed-badge">
              <Icon name="checkmark-circle" size={20} color={colors.brandPrimary} />
              <Text style={s.doneText}>Completed</Text>
            </View>
          ) : (
            <Button title="Mark as complete" icon="checkmark" onPress={complete} loading={saving} testID="lesson-complete-button" />
          )}
        </ScrollView>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: spacing.xl, gap: spacing.lg },
  title: { color: c.onSurface, fontSize: 28, lineHeight: 34, fontWeight: "500" },
  by: { color: c.brandTertiary, fontSize: font.base, marginTop: -spacing.sm },
  p: { color: c.onSurface, fontSize: font.lg, lineHeight: 26 },
  take: { gap: spacing.sm },
  takeLabel: { color: c.brandPrimary, fontSize: font.sm, letterSpacing: 1.5 },
  takeRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  takeText: { color: c.onSurface, fontSize: font.base },
  done: { flexDirection: "row", alignItems: "center", gap: spacing.sm, justifyContent: "center", minHeight: 52 },
  doneText: { color: c.brandPrimary, fontSize: font.lg },
}));
