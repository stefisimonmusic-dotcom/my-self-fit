import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { Button, Card, Field, Header, Icon, Scale, useToast } from "@/src/components/ui";
import { ProGate } from "@/src/components/ProGate";
import { usePlan } from "@/src/hooks";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export default function ReviewScreen() {
  return (
    <ProGate header="Weekly review" title="Weekly reviews are part of SELF Pro" message="Reflect on your week, rate energy, sleep and stress, and get a coaching insight for next week.">
      <Review />
    </ProGate>
  );
}

function Review() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  const { data: plan } = usePlan();
  const { data: history } = useQuery({ queryKey: ["reviews"], queryFn: () => api<any[]>("/reviews") });
  const [r, setR] = useState({ energy: 0, sleep: 0, stress: 0, confidence: 0, wins: "", challenges: "", next_focus: "" });
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<any>(null);

  const ready = r.energy && r.sleep && r.stress && r.confidence;

  const submit = async () => {
    setSaving(true);
    try {
      const res = await api("/reviews", { method: "POST", body: r });
      setResult(res);
      qc.invalidateQueries({ queryKey: ["reviews"] });
      toast.show("Review saved", "success");
    } catch (e: any) {
      toast.show(e.message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={s.root}>
      <Header title="Weekly review" subtitle="Five minutes to coach yourself" />
      <KeyboardAwareScrollView bottomOffset={24} contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]} keyboardShouldPersistTaps="handled">
        <Card style={s.summary} testID="review-week-summary">
          <Text style={s.big}>
            {plan?.sessions_done ?? 0}
            <Text style={s.bigOf}> / {plan?.days_per_week ?? 0}</Text>
          </Text>
          <Text style={s.muted}>planned sessions completed this week</Text>
        </Card>

        {result ? (
          <Card style={s.insight} testID="review-insight-card">
            <View style={s.row}>
              <Icon name="sparkles" size={20} color={colors.brandTertiary} />
              <Text style={s.insightLabel}>YOUR COACHING INSIGHT</Text>
            </View>
            <Text style={s.insightText}>{result.insight}</Text>
            {result.next_focus ? <Text style={s.muted}>Next focus: {result.next_focus}</Text> : null}
          </Card>
        ) : null}

        <Text style={s.q}>How was your energy?</Text>
        <Scale value={r.energy} onChange={(v) => setR({ ...r, energy: v })} testIDPrefix="review-energy" low="Drained" high="Energised" />
        <Text style={s.q}>How did you sleep?</Text>
        <Scale value={r.sleep} onChange={(v) => setR({ ...r, sleep: v })} testIDPrefix="review-sleep" low="Poorly" high="Great" />
        <Text style={s.q}>Stress level</Text>
        <Scale value={r.stress} onChange={(v) => setR({ ...r, stress: v })} testIDPrefix="review-stress" low="Calm" high="Very high" />
        <Text style={s.q}>Confidence in training</Text>
        <Scale value={r.confidence} onChange={(v) => setR({ ...r, confidence: v })} testIDPrefix="review-confidence" low="Unsure" high="Confident" />

        <Field label="What went well?" multiline value={r.wins} onChangeText={(t) => setR({ ...r, wins: t })} placeholder="e.g. I showed up even when I was tired" testID="review-wins-input" />
        <Field label="What was hard?" multiline value={r.challenges} onChangeText={(t) => setR({ ...r, challenges: t })} placeholder="e.g. Skipped Friday because of work" testID="review-challenges-input" />
        <Field label="Focus for next week" value={r.next_focus} onChangeText={(t) => setR({ ...r, next_focus: t })} placeholder="e.g. Train Friday mornings" testID="review-focus-input" />

        <Button title={result ? "Update review" : "Complete review"} onPress={submit} loading={saving} disabled={!ready} testID="review-submit-button" icon="checkmark" />

        {history && history.length ? (
          <View style={s.hist}>
            <Text style={s.histTitle}>Past reviews</Text>
            {history.map((h) => (
              <Card key={h.id} style={s.histCard} testID={`review-history-${h.week_start}`}>
                <View style={s.row}>
                  <Text style={s.histWeek}>Week of {new Date(h.week_start).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</Text>
                  <Text style={s.histScore}>
                    {h.sessions_done}/{h.sessions_planned}
                  </Text>
                </View>
                <Text style={s.muted} numberOfLines={3}>{h.insight}</Text>
              </Card>
            ))}
          </View>
        ) : null}
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: spacing.lg, gap: spacing.md },
  summary: { alignItems: "flex-start", gap: 2 },
  big: { color: c.brandPrimary, fontSize: 44, fontWeight: "500" },
  bigOf: { color: c.muted, fontSize: font.xxl },
  muted: { color: c.muted, fontSize: font.base, lineHeight: 20 },
  q: { color: c.onSurface, fontSize: font.lg, marginTop: spacing.sm },
  insight: { backgroundColor: c.brandTertiarySoft, borderColor: c.brandTertiary, gap: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, justifyContent: "space-between" },
  insightLabel: { color: c.brandTertiary, fontSize: font.sm, letterSpacing: 1.5, flex: 1 },
  insightText: { color: c.onSurface, fontSize: font.lg, lineHeight: 24 },
  hist: { gap: spacing.sm, marginTop: spacing.lg },
  histTitle: { color: c.onSurface, fontSize: font.xl, fontWeight: "500" },
  histCard: { gap: spacing.xs, borderRadius: radius.md },
  histWeek: { color: c.onSurface, fontSize: font.base, fontWeight: "500" },
  histScore: { color: c.brandPrimary, fontSize: font.base },
}));
