import { useState } from "react";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { Button, Card, Chip, Field, Header, useToast } from "@/src/components/ui";
import { isoDay } from "@/src/nutrition";
import { font, makeStyles, spacing } from "@/src/theme";

const PRESETS = ["How much protein do I have left today?", "How can I reach my remaining macros?", "Suggest a vegetarian meal with 30 g protein", "How many calories are in my lunch?", "Can I replace chicken with paneer?"];

export default function Assistant() {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [log, setLog] = useState<{ q: string; a: any }[]>([]);

  const ask = async (question: string) => {
    if (!question.trim()) return;
    setLoading(true);
    try {
      const a = await api("/nutrition/assistant", { method: "POST", body: { question, date: isoDay() } });
      setLog([{ q: question, a }, ...log]);
      setQ("");
    } catch (e: any) { toast.show(e.message, "error"); } finally { setLoading(false); }
  };

  return (
    <View style={s.root}>
      <Header title="Ask SELF" subtitle="Nutrition guidance from your own data" />
      <KeyboardAwareScrollView bottomOffset={24} contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]} keyboardShouldPersistTaps="handled">
        <View style={s.wrap}>{PRESETS.map((p, i) => <Chip key={p} label={p} onPress={() => ask(p)} testID={`assistant-preset-${i}`} />)}</View>
        <Field label="Your question" value={q} onChangeText={setQ} placeholder="e.g. protein left today" returnKeyType="send" onSubmitEditing={() => ask(q)} testID="assistant-input" />
        <Button title="Ask" icon="send" onPress={() => ask(q)} loading={loading} testID="assistant-ask-button" />
        {log.map((m, i) => (
          <Card key={i} style={s.card} testID={`assistant-answer-${i}`}>
            <Text style={s.q}>{m.q}</Text>
            <Text style={s.a}>{m.a.answer}</Text>
            {m.a.details.map((d: string) => <Text key={d} style={s.d}>• {d}</Text>)}
            <Text style={s.fine}>{m.a.source === "guidance" ? "" : `Source: ${m.a.source}. `}{m.a.disclaimer}</Text>
          </Card>
        ))}
        <Text style={s.fine}>Learn the basics in SELF Academy: calories, BMR & TDEE, macros, food labels and portion sizes.</Text>
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: spacing.lg, gap: spacing.md },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  card: { gap: spacing.sm },
  q: { color: c.brandTertiary, fontSize: font.sm },
  a: { color: c.onSurface, fontSize: font.lg, lineHeight: 24 },
  d: { color: c.onSurface, fontSize: font.sm, lineHeight: 20 },
  fine: { color: c.muted, fontSize: 11, lineHeight: 16 },
}));
