import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { Button, Chip, Field, Header, Scale, useToast } from "@/src/components/ui";
import { font, makeStyles, spacing } from "@/src/theme";

const CATS = ["General", "Workout plan", "Tracking", "Academy", "Bug", "Idea"];

export default function Feedback() {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const [rating, setRating] = useState(0);
  const [category, setCategory] = useState("General");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    setSaving(true);
    try {
      const res = await api<{ message: string }>("/feedback", { method: "POST", body: { rating, category, message: message.trim() } });
      toast.show(res.message, "success");
      router.back();
    } catch (e: any) {
      toast.show(e.message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={s.root}>
      <Header title="Beta feedback" subtitle="Help shape Project SELF" />
      <KeyboardAwareScrollView bottomOffset={24} contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]} keyboardShouldPersistTaps="handled">
        <Text style={s.q}>How&apos;s your experience so far?</Text>
        <Scale value={rating} onChange={setRating} testIDPrefix="feedback-rating" low="Needs work" high="Love it" />
        <Text style={s.q}>What&apos;s it about?</Text>
        <View style={s.chips}>
          {CATS.map((c) => (
            <Chip key={c} label={c} selected={category === c} onPress={() => setCategory(c)} testID={`feedback-category-${c.toLowerCase().replace(" ", "-")}`} />
          ))}
        </View>
        <Field label="Your thoughts" multiline value={message} onChangeText={setMessage} placeholder="What's working, what's confusing, what would you love to see?" testID="feedback-message-input" />
        <Button title="Send feedback" icon="send" onPress={submit} loading={saving} disabled={!rating || message.trim().length < 3} testID="feedback-submit-button" />
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: spacing.lg, gap: spacing.md },
  q: { color: c.onSurface, fontSize: font.lg, marginTop: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
}));
