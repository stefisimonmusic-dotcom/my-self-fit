import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { Button, Card, Field } from "@/src/components/ui";
import { font, makeStyles, spacing } from "@/src/theme";

/** Public page (Link A): apply for the admin-approved 7-day free trial. */
export default function TrialApply() {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const [error, setError] = useState("");
  const valid = name.trim().length > 0 && /^\S+@\S+\.\S+$/.test(email.trim());

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ message: string }>("/trial/apply", { method: "POST", body: { name: name.trim(), email: email.trim() } });
      setDone(r.message);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={s.root} contentContainerStyle={[s.content, { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.xl }]} keyboardShouldPersistTaps="handled">
      <Text style={s.brand}>PROJECT SELF</Text>
      <Text style={s.title}>Apply for a free 7-day trial</Text>
      <Text style={s.lead}>Full SELF Pro access for 7 days. Places are limited and every application is reviewed by the SELF team. No payment details needed.</Text>
      <Card style={s.card}>
        {done ? (
          <Text style={s.done} testID="trial-apply-done">{done}</Text>
        ) : (
          <>
            <Field label="Your name" value={name} onChangeText={setName} autoComplete="name" testID="trial-apply-name" />
            <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" testID="trial-apply-email" />
            {error ? <Text style={s.error} testID="trial-apply-error">{error}</Text> : null}
            <Button title="Apply for my free trial" onPress={submit} loading={busy} disabled={!valid} testID="trial-apply-submit" />
          </>
        )}
      </Card>
      <View style={s.links}>
        <Button title="Get SELF Pro now instead" variant="ghost" small onPress={() => router.push("/join")} testID="trial-apply-join" />
        <Button title="I already have an account" variant="ghost" small onPress={() => router.push("/login")} testID="trial-apply-login" />
      </View>
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: spacing.lg, gap: spacing.md, maxWidth: 520, width: "100%", alignSelf: "center" },
  brand: { color: c.brandPrimary, fontSize: font.sm, letterSpacing: 3 },
  title: { color: c.onSurface, fontSize: 30, fontWeight: "500" },
  lead: { color: c.muted, fontSize: font.base, lineHeight: 22 },
  card: { gap: spacing.md },
  done: { color: c.onSurface, fontSize: font.base, lineHeight: 22 },
  error: { color: c.error, fontSize: font.sm },
  links: { alignItems: "center" },
}));
