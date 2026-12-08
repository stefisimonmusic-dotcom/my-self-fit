import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { JourneyProgress } from "@/src/components/JourneyProgress";
import { Button, Field, Header } from "@/src/components/ui";
import { font, makeStyles, spacing } from "@/src/theme";

/** Step 1: email address. Works for new and existing members — we email a one-time code either way. */
export default function EmailStep() {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    setError("");
    const e = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(e)) return setError("Enter a valid email address, like you@gmail.com");
    setLoading(true);
    try {
      await api("/auth/email/start", { method: "POST", body: { email: e } });
      router.push({ pathname: "/auth/code", params: { email: e } });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={s.root}>
      <Header title="Your email" onBack={() => (router.canGoBack() ? router.back() : router.replace("/welcome"))} />
      <KeyboardAwareScrollView bottomOffset={24} contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]} keyboardShouldPersistTaps="handled">
        <JourneyProgress current={0} />
        <Text style={s.title}>What&apos;s your email?</Text>
        <Text style={s.lead}>We&apos;ll send you a 6-digit code to confirm it&apos;s you. No password needed. If you already have an account, we&apos;ll find it.</Text>
        <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" placeholder="you@example.com" testID="auth-email-input" returnKeyType="go" onSubmitEditing={submit} autoFocus />
        {error ? <Text style={s.error} testID="auth-email-error">{error}</Text> : null}
        <Button title="Send my code" icon="mail-outline" onPress={submit} loading={loading} testID="auth-email-submit" />
        <Text style={s.fine}>By continuing you agree that Project SELF provides general fitness guidance, not medical advice.</Text>
        <Pressable onPress={() => router.push("/login")} style={s.link} testID="auth-email-password-link">
          <Text style={s.muted}>Prefer your password? <Text style={s.linkText}>Sign in with password</Text></Text>
        </Pressable>
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: spacing.xl, gap: spacing.lg, maxWidth: 560, width: "100%", alignSelf: "center" },
  title: { color: c.onSurface, fontSize: 28, lineHeight: 34, fontWeight: "500" },
  lead: { color: c.muted, fontSize: font.lg, lineHeight: 24 },
  error: { color: c.error, fontSize: font.base },
  fine: { color: c.muted, fontSize: font.sm, lineHeight: 18, textAlign: "center" },
  link: { alignItems: "center", minHeight: 44, justifyContent: "center" },
  linkText: { color: c.brandPrimary, fontSize: font.base },
  muted: { color: c.muted, fontSize: font.base },
}));
