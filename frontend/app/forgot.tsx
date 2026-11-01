import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { Button, Field, Header, useToast } from "@/src/components/ui";
import { font, makeStyles, spacing } from "@/src/theme";

export default function Forgot() {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const [step, setStep] = useState<"email" | "reset">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const sendCode = async () => {
    setError("");
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError("Enter a valid email");
    setLoading(true);
    try {
      await api("/auth/forgot-password", { method: "POST", body: { email: email.trim() } });
      setStep("reset");
      toast.show("If that email exists, a code is on its way", "success");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const reset = async () => {
    setError("");
    if (code.trim().length !== 6) return setError("Enter the 6-digit code");
    if (password.length < 8) return setError("Password must be at least 8 characters");
    setLoading(true);
    try {
      await api("/auth/reset-password", { method: "POST", body: { email: email.trim(), code: code.trim(), password } });
      toast.show("Password updated — please sign in", "success");
      router.replace("/login");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={s.root}>
      <Header title="Reset password" />
      <KeyboardAwareScrollView bottomOffset={24} contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]} keyboardShouldPersistTaps="handled">
        {step === "email" ? (
          <>
            <Text style={s.lead}>Enter your account email and we&apos;ll send you a 6-digit reset code.</Text>
            <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="you@example.com" testID="forgot-email-input" />
            {error ? <Text style={s.error} testID="forgot-error-text">{error}</Text> : null}
            <Button title="Send reset code" onPress={sendCode} loading={loading} testID="forgot-send-button" />
          </>
        ) : (
          <>
            <Text style={s.lead}>Check {email} for your code, then choose a new password.</Text>
            <Field label="6-digit code" value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} placeholder="000000" testID="reset-code-input" />
            <Field label="New password" value={password} onChangeText={setPassword} secureTextEntry placeholder="At least 8 characters" testID="reset-password-input" />
            {error ? <Text style={s.error} testID="reset-error-text">{error}</Text> : null}
            <Button title="Update password" onPress={reset} loading={loading} testID="reset-submit-button" />
            <Button title="Resend code" variant="ghost" onPress={sendCode} testID="reset-resend-button" />
          </>
        )}
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: spacing.xl, gap: spacing.lg },
  lead: { color: c.muted, fontSize: font.lg, lineHeight: 24 },
  error: { color: c.error, fontSize: font.base },
}));
