import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { Button, Card, Field, Tag, useToast } from "@/src/components/ui";
import { font, makeStyles, spacing } from "@/src/theme";

/** Founder-only: move the admin account to a verified email with a new password. */
export function FounderAccount() {
  const s = useStyles();
  const qc = useQueryClient();
  const toast = useToast();
  const { refresh, signIn } = useAuth();
  const info = useQuery({ queryKey: ["admin", "founder"], queryFn: () => api<any>("/admin/founder") });
  const [email, setEmail] = useState("");
  const [current, setCurrent] = useState("");
  const [code, setCode] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const f = info.data;
  if (!f?.is_founder) return null;
  const sent = !!f.pending_email;
  const transfer = !!f.pending_transfer;
  const strong = pw.length >= 10 && /[A-Za-z]/.test(pw) && /\d/.test(pw);

  const run = async (fn: () => Promise<any>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.show(ok, "success");
      await qc.invalidateQueries({ queryKey: ["admin"] });
    } catch (e: any) {
      toast.show(e.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const start = () =>
    run(async () => {
      await api("/admin/founder/email/start", { method: "POST", body: { new_email: email.trim(), current_password: current } });
      setCurrent("");
    }, "Code sent — check that inbox");

  const confirm = () =>
    run(async () => {
      const r = await api<any>("/admin/founder/email/confirm", { method: "POST", body: { code: code.trim(), ...(transfer ? {} : { new_password: pw }) } });
      setCode("");
      setPw("");
      setPw2("");
      setEmail("");
      // Transfer: the old admin account is closed, so continue signed in as the new admin account.
      if (r.transferred) await signIn(r.token, r.user);
      else await refresh();
    }, transfer ? "Admin moved to your account. Sign in from now on with an email code." : "Founder email and password updated");

  return (
    <Card style={s.card} testID="admin-founder-card">
      <View style={s.between}>
        <Text style={s.title}>Founder account</Text>
        <Tag label="Founder" tone="peach" />
      </View>
      <Text style={s.caption} testID="admin-founder-email">Signed in as {f.email}</Text>
      {!sent ? (
        <>
          <Text style={s.caption}>Move admin to your own email. Your admin rights and audit history stay the same. We&apos;ll send a 6-digit code to the new address to confirm it&apos;s yours. If that email already has a member account, admin moves to that account.</Text>
          <Field label="New founder email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="you@yourdomain.com" testID="admin-founder-new-email" />
          <Field label="Current password" value={current} onChangeText={setCurrent} secureTextEntry testID="admin-founder-current-password" />
          <Button title="Send verification code" small onPress={start} loading={busy} disabled={!/^\S+@\S+\.\S+$/.test(email.trim()) || !current} testID="admin-founder-send-code" />
        </>
      ) : transfer ? (
        <>
          <Text style={s.caption} testID="admin-founder-pending">
            Code sent to {f.pending_email} (valid 15 minutes). That email already has a member account, so admin rights will move to it. It keeps all its data. This admin account will be closed and {f.email} will stop working. Audit history is kept.
          </Text>
          <Field label="6-digit code" value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} testID="admin-founder-code" />
          <Button title="Confirm & move admin" small onPress={confirm} loading={busy} disabled={code.length !== 6} testID="admin-founder-confirm" />
          <Button title="Use a different email" small variant="ghost" onPress={() => qc.setQueryData(["admin", "founder"], { ...f, pending_email: null, pending_transfer: false })} testID="admin-founder-restart" />
        </>
      ) : (
        <>
          <Text style={s.caption} testID="admin-founder-pending">Code sent to {f.pending_email} (valid 15 minutes). Enter it and choose a new password: at least 10 characters with letters and numbers.</Text>
          <Field label="6-digit code" value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} testID="admin-founder-code" />
          <Field label="New password" value={pw} onChangeText={setPw} secureTextEntry testID="admin-founder-new-password" />
          <Field label="Repeat new password" value={pw2} onChangeText={setPw2} secureTextEntry error={pw2 && pw2 !== pw ? "Passwords don't match" : undefined} testID="admin-founder-new-password-2" />
          <Button title="Confirm & switch email" small onPress={confirm} loading={busy} disabled={code.length !== 6 || !strong || pw !== pw2} testID="admin-founder-confirm" />
          <Button title="Use a different email" small variant="ghost" onPress={() => qc.setQueryData(["admin", "founder"], { ...f, pending_email: null })} testID="admin-founder-restart" />
        </>
      )}
    </Card>
  );
}

const useStyles = makeStyles((c) => ({
  card: { gap: spacing.sm },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  title: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  caption: { color: c.muted, fontSize: font.sm, lineHeight: 18 },
}));
