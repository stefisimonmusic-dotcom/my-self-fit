import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, User } from "@/src/api";
import { useAuth } from "@/src/auth";
import { Button, Field, Header } from "@/src/components/ui";
import { font, makeStyles, spacing } from "@/src/theme";

export default function Register() {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { signIn } = useAuth();
  const [name, setName] = useState("");
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(params.email ?? "");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const beta = useQuery({ queryKey: ["beta-status"], queryFn: () => api<{ invite_only: boolean }>("/beta/status") });

  const submit = async () => {
    setError("");
    if (!name.trim()) return setError("Tell us your first name");
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError("Enter a valid email");
    if (password.length < 8) return setError("Password must be at least 8 characters");
    setLoading(true);
    try {
      const res = await api<{ token: string; user: User }>("/auth/register", { method: "POST", body: { name: name.trim(), email: email.trim(), password } });
      await signIn(res.token, res.user);
      router.replace("/verify");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={s.root}>
      <Header title="Join the Founding Beta" />
      <KeyboardAwareScrollView bottomOffset={24} contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]} keyboardShouldPersistTaps="handled">
        <Text style={s.lead}>Create your account. We&apos;ll email you a code to confirm it&apos;s you.</Text>
        {beta.data?.invite_only ? (
          <Text style={s.lead} testID="register-invite-note">Project SELF is in private beta: use the email address the SELF team approved.</Text>
        ) : null}
        <Field label="First name" value={name} onChangeText={setName} placeholder="Your name" autoComplete="given-name" testID="register-name-input" />
        <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" placeholder="you@example.com" testID="register-email-input" />
        <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry placeholder="At least 8 characters" testID="register-password-input" returnKeyType="go" onSubmitEditing={submit} />
        {error ? (
          <Text style={s.error} testID="register-error-text">
            {error}
          </Text>
        ) : null}
        <Button title="Create account" onPress={submit} loading={loading} testID="register-submit-button" />
        <Text style={s.fine}>By continuing you agree that Project SELF provides general fitness guidance, not medical advice.</Text>
        <Pressable onPress={() => router.replace("/login")} testID="register-login-link" style={s.link}>
          <Text style={s.muted}>
            Already a member? <Text style={s.linkText}>Sign in</Text>
          </Text>
        </Pressable>
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: spacing.xl, gap: spacing.lg },
  lead: { color: c.muted, fontSize: font.lg, lineHeight: 24 },
  error: { color: c.error, fontSize: font.base },
  fine: { color: c.muted, fontSize: font.sm, lineHeight: 18, textAlign: "center" },
  link: { alignItems: "center", minHeight: 44, justifyContent: "center" },
  linkText: { color: c.brandPrimary, fontSize: font.base },
  muted: { color: c.muted, fontSize: font.base },
}));
