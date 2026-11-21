import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";

import { api } from "@/src/api";
import { Button, Card, Field, Tag, useToast } from "@/src/components/ui";
import { fmtDate } from "@/src/membership";
import { font, makeStyles, spacing } from "@/src/theme";

/** Admin-only: save Razorpay TEST keys (validated with Razorpay, stored encrypted, never shown again). */
export function PaymentSettings() {
  const s = useStyles();
  const qc = useQueryClient();
  const toast = useToast();
  const cfg = useQuery({ queryKey: ["admin", "billing-config"], queryFn: () => api<any>("/admin/billing/config") });
  const [kid, setKid] = useState("");
  const [sec, setSec] = useState("");
  const [wh, setWh] = useState("");
  const [busy, setBusy] = useState(false);
  const c = cfg.data;

  const save = async () => {
    setBusy(true);
    try {
      await api("/admin/billing/config", { method: "POST", body: { key_id: kid, key_secret: sec, webhook_secret: wh } });
      setKid("");
      setSec("");
      setWh("");
      await qc.invalidateQueries({ queryKey: ["admin"] });
      await qc.invalidateQueries({ queryKey: ["billing-plans"] });
      toast.show("Test payment settings saved", "success");
    } catch (e: any) {
      toast.show(e.message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={s.card} testID="admin-payment-settings">
      <View style={s.between}>
        <Text style={s.title}>Payment settings</Text>
        <Tag label={c?.mode === "test" ? "TEST mode" : c?.mode === "live" ? "LIVE" : "Not set up"} tone={c?.mode === "test" ? "sage" : c?.mode === "live" ? "peach" : "neutral"} />
      </View>
      <Text style={s.caption} testID="admin-payment-status">
        {c?.key_id_hint ? `Key ${c.key_id_hint} · secret ${c.has_secret ? "saved" : "missing"} · webhook secret ${c.has_webhook_secret ? "saved" : "not set"}` : "No Razorpay keys saved yet."}
        {c?.updated_at && c?.source === "admin" ? ` · updated ${fmtDate(c.updated_at)} by ${c.updated_by}` : ""}
      </Text>
      {c?.env_locked ? (
        <Text style={s.caption}>Keys are managed in Emergent&apos;s secure settings, which take priority over this form.</Text>
      ) : (
        <>
          <Text style={s.caption}>Enter your Razorpay Test Mode keys. Live keys are refused here, so live payments stay off. Saved keys are encrypted and never shown again; leave a field empty to keep what&apos;s saved.</Text>
          <Field label="Test Key ID" value={kid} onChangeText={setKid} placeholder="rzp_test_…" autoCapitalize="none" autoCorrect={false} testID="admin-rzp-key-id" />
          <Field label="Test Key Secret" value={sec} onChangeText={setSec} secureTextEntry autoCapitalize="none" autoCorrect={false} testID="admin-rzp-key-secret" />
          <Field label="Webhook Secret (optional)" value={wh} onChangeText={setWh} secureTextEntry autoCapitalize="none" autoCorrect={false} testID="admin-rzp-webhook-secret" />
          <Button title="Check & save test keys" small onPress={save} loading={busy} disabled={!kid && !sec && !wh} testID="admin-rzp-save" />
        </>
      )}
      <Text style={s.caption} selectable testID="admin-webhook-url">Webhook URL: {process.env.EXPO_PUBLIC_BACKEND_URL}{c?.webhook_path ?? "/api/razorpay/webhook"}</Text>
    </Card>
  );
}

const useStyles = makeStyles((c) => ({
  card: { gap: spacing.sm },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  title: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  caption: { color: c.muted, fontSize: font.sm, lineHeight: 18 },
}));
