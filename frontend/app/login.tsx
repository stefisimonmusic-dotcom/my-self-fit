import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, User } from "@/src/api";
import { useAuth } from "@/src/auth";
import { Button, Field, Header } from "@/src/components/ui";
import { font, makeStyles, spacing } from "@/src/theme";

export default function Login() {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    setError("");
    if (!email.trim() || !password) return setError("Enter your email and password");
    setLoading(true);
    try {
      const res = await api<{ token: string; user: User }>("/auth/login", { method: "POST", body: { email: email.trim(), password } });
      await signIn(res.token, res.user);
      router.replace("/");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={s.root}>
      <Header title="Welcome back" />
      <KeyboardAwareScrollView bottomOffset={24} contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]} keyboardShouldPersistTaps="handled">
        <Text style={s.lead}>Sign in to continue your week.</Text>
        <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" placeholder="you@example.com" testID="login-email-input" />
        <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry placeholder="Your password" testID="login-password-input" returnKeyType="go" onSubmitEditing={submit} />
        {error ? (
          <Text style={s.error} testID="login-error-text">
            {error}
          </Text>
        ) : null}
        <Button title="Sign in" onPress={submit} loading={loading} testID="login-submit-button" />
        <Pressable onPress={() => router.push("/forgot")} testID="login-forgot-link" style={s.link}>
          <Text style={s.linkText}>Forgot password?</Text>
        </Pressable>
        <Pressable onPress={() => router.replace("/auth/email")} testID="login-register-link" style={s.link}>
          <Text style={s.muted}>
            New here, or no password? <Text style={s.linkText}>Continue with an email code</Text>
          </Text>
        </Pressable>
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: spacing.xl, gap: spacing.lg },
  lead: { color: c.muted, fontSize: font.lg },
  error: { color: c.error, fontSize: font.base },
  link: { alignItems: "center", paddingVertical: spacing.sm, minHeight: 44, justifyContent: "center" },
  linkText: { color: c.brandPrimary, fontSize: font.base },
  muted: { color: c.muted, fontSize: font.base },
}));
