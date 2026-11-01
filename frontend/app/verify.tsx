import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { Button, Field, Header, Icon, useToast } from "@/src/components/ui";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export default function Verify() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const { user, refresh } = useAuth();
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const next = () => router.replace("/");

  const submit = async () => {
    setError("");
    if (code.trim().length !== 6) return setError("Enter the 6-digit code from your email");
    setLoading(true);
    try {
      await api("/auth/verify-email", { method: "POST", body: { code: code.trim() } });
      await refresh();
      toast.show("Email verified — welcome aboard!", "success");
      next();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    try {
      await api("/auth/resend-verification", { method: "POST" });
      toast.show("A new code is on its way", "success");
    } catch (e: any) {
      toast.show(e.message, "error");
    }
  };

  return (
    <View style={s.root}>
      <Header title="Verify your email" onBack={next} />
      <KeyboardAwareScrollView bottomOffset={24} contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]} keyboardShouldPersistTaps="handled">
        <View style={s.iconWrap}>
          <Icon name="mail-open-outline" size={32} color={colors.brandPrimary} />
        </View>
        <Text style={s.lead}>
          We sent a 6-digit code to <Text style={s.email}>{user?.email}</Text>. It expires in 24 hours.
        </Text>
        <Field label="Verification code" value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} placeholder="000000" testID="verify-code-input" style={s.codeInput} />
        {error ? <Text style={s.error} testID="verify-error-text">{error}</Text> : null}
        <Button title="Verify email" onPress={submit} loading={loading} testID="verify-submit-button" />
        <Button title="Resend code" variant="ghost" onPress={resend} testID="verify-resend-button" />
        <Button title="I'll do this later" variant="secondary" onPress={next} testID="verify-skip-button" />
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: spacing.xl, gap: spacing.lg },
  iconWrap: { width: 64, height: 64, borderRadius: radius.lg, backgroundColor: c.brandPrimarySoft, alignItems: "center", justifyContent: "center" },
  lead: { color: c.muted, fontSize: font.lg, lineHeight: 24 },
  email: { color: c.onSurface },
  codeInput: { fontSize: font.xxl, letterSpacing: 8, textAlign: "center" },
  error: { color: c.error, fontSize: font.base },
}));
