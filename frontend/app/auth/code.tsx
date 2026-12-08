import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, User } from "@/src/api";
import { useAuth } from "@/src/auth";
import { JourneyProgress } from "@/src/components/JourneyProgress";
import { Button, Field, Header, Icon, useToast } from "@/src/components/ui";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

const RESEND_SEC = 30;

/** Step 1b: enter the one-time code. Creates the account (normal member) or signs into the existing one. */
export default function CodeStep() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const { signIn } = useAuth();
  const { email = "" } = useLocalSearchParams<{ email: string }>();
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [wait, setWait] = useState(RESEND_SEC);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const submit = async (value = code) => {
    setError("");
    if (value.trim().length !== 6) return setError("Enter the 6-digit code from your email");
    setLoading(true);
    try {
      const r = await api<{ token: string; user: User; is_new: boolean }>("/auth/email/verify", { method: "POST", body: { email, code: value.trim() } });
      await signIn(r.token, r.user);
      toast.show(r.is_new ? "Email confirmed — let's get to know you" : "Welcome back!", "success");
      router.replace("/");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    setError("");
    try {
      await api("/auth/email/start", { method: "POST", body: { email } });
      setWait(RESEND_SEC);
      toast.show("A new code is on its way", "success");
    } catch (e: any) {
      setError(e.message);
    }
  };

  return (
    <View style={s.root}>
      <Header title="Check your email" />
      <KeyboardAwareScrollView bottomOffset={24} contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]} keyboardShouldPersistTaps="handled">
        <JourneyProgress current={0} />
        <View style={s.iconWrap}>
          <Icon name="mail-open-outline" size={32} color={colors.brandPrimary} />
        </View>
        <Text style={s.lead}>
          We sent a 6-digit code to <Text style={s.email} testID="auth-code-email">{email}</Text>. It expires in 10 minutes. Can&apos;t see it? Check your spam folder.
        </Text>
        <Field
          label="6-digit code"
          value={code}
          onChangeText={(v) => {
            const d = v.replace(/\D/g, "").slice(0, 6);
            setCode(d);
            if (d.length === 6) submit(d);
          }}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          maxLength={6}
          placeholder="000000"
          testID="auth-code-input"
          style={s.codeInput}
          autoFocus
        />
        {error ? <Text style={s.error} testID="auth-code-error">{error}</Text> : null}
        <Button title="Confirm" onPress={() => submit()} loading={loading} testID="auth-code-submit" />
        <Button title={wait > 0 ? `Resend code in ${wait}s` : "Resend code"} variant="ghost" disabled={wait > 0} onPress={resend} testID="auth-code-resend" />
        <Button title="Use a different email" variant="secondary" onPress={() => router.back()} testID="auth-code-change-email" />
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: spacing.xl, gap: spacing.lg, maxWidth: 560, width: "100%", alignSelf: "center" },
  iconWrap: { width: 64, height: 64, borderRadius: radius.lg, backgroundColor: c.brandPrimarySoft, alignItems: "center", justifyContent: "center" },
  lead: { color: c.muted, fontSize: font.lg, lineHeight: 24 },
  email: { color: c.onSurface },
  codeInput: { fontSize: font.xxl, letterSpacing: 8, textAlign: "center" },
  error: { color: c.error, fontSize: font.base },
}));
