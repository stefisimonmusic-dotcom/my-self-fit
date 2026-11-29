import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";

import { api } from "@/src/api";
import { Button, Card, Field, Icon, Tag, useToast } from "@/src/components/ui";
import { fmtDate } from "@/src/membership";
import { font, makeStyles, spacing, useTheme } from "@/src/theme";

type Check = { name: string; ok: boolean; detail?: string };

function Checks({ list }: { list: Check[] }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.checks} testID="admin-connection-result">
      {list.map((c) => (
        <View key={c.name} style={s.checkRow}>
          <Icon name={c.ok ? "checkmark-circle" : "close-circle"} size={16} color={c.ok ? colors.brandPrimary : colors.brandTertiary} />
          <Text style={s.checkText}>{c.name}{c.detail ? ` · ${c.detail}` : ""}</Text>
        </View>
      ))}
    </View>
  );
}

/** Admin-only payment settings. Secrets are entered once, validated by the server and never shown again. */
export function PaymentSettings() {
  const s = useStyles();
  const qc = useQueryClient();
  const toast = useToast();
  const cfg = useQuery({ queryKey: ["admin", "billing-config"], queryFn: () => api<any>("/admin/billing/config") });
  const [kid, setKid] = useState("");
  const [sec, setSec] = useState("");
  const [wh, setWh] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<Record<string, Check[]>>({});
  const c = cfg.data;
  const t = c?.test;
  const l = c?.live;

  const reload = async () => {
    await qc.invalidateQueries({ queryKey: ["admin"] });
    await qc.invalidateQueries({ queryKey: ["billing-plans"] });
  };
  const run = async (key: string, fn: () => Promise<any>, ok?: string) => {
    setBusy(key);
    try {
      await fn();
      if (ok) toast.show(ok, "success");
      await reload();
    } catch (e: any) {
      toast.show(e.message, "error");
    } finally {
      setBusy(null);
    }
  };

  const save = () =>
    run("save", async () => {
      await api("/admin/billing/config", { method: "POST", body: { key_id: kid, key_secret: sec, webhook_secret: wh } });
      setKid("");
      setSec("");
      setWh("");
    }, "Test payment settings saved");
  const test = (mode: "test" | "live") =>
    run(`check-${mode}`, async () => {
      const r = await api<any>("/admin/billing/test-connection", { method: "POST", body: { mode } });
      setResult((x) => ({ ...x, [mode]: r.checks }));
      toast.show(r.ok ? `${mode === "live" ? "Live" : "Test"} connection passed` : "Some checks need attention", r.ok ? "success" : "error");
    });
  const setLive = (enabled: boolean) =>
    run("live", async () => {
      await api("/admin/billing/live", { method: "POST", body: { enabled, confirm } });
      setConfirm("");
    }, enabled ? "Live payments are ON" : "Live payments are off — test mode active");

  return (
    <>
      <Card style={s.card} testID="admin-payment-settings">
        <View style={s.between}>
          <Text style={s.title}>Payment mode</Text>
          <Tag label={c?.mode === "test" ? "TEST mode" : c?.mode === "live" ? "LIVE" : "Not set up"} tone={c?.mode === "live" ? "peach" : c?.mode === "test" ? "sage" : "neutral"} />
        </View>
        <Text style={s.caption}>Customers check out in this mode. Test mode never charges real money.</Text>
        <Text style={s.caption} selectable testID="admin-webhook-url">Webhook URL: {process.env.EXPO_PUBLIC_BACKEND_URL}{c?.webhook_path ?? "/api/razorpay/webhook"}</Text>
      </Card>

      <Card style={s.card} testID="admin-test-settings">
        <Text style={s.title}>Test mode keys</Text>
        <Text style={s.caption} testID="admin-payment-status">
          {t?.key_id_hint ? `Key ${t.key_id_hint} · secret ${t.has_secret ? "saved" : "missing"} · webhook secret ${t.has_webhook_secret ? "saved" : "not set"}` : "No test keys saved yet."}
          {c?.updated_at && t?.source === "admin" ? ` · updated ${fmtDate(c.updated_at)} by ${c.updated_by}` : ""}
        </Text>
        {t?.env_locked ? (
          <Text style={s.caption}>Test keys come from Emergent&apos;s secure settings.</Text>
        ) : (
          <>
            <Text style={s.caption}>Razorpay Dashboard → switch to Test Mode → Account & Settings → API Keys. Only rzp_test_ keys are accepted. Keys are checked with Razorpay, encrypted, and never shown again. Leave a field empty to keep what&apos;s saved.</Text>
            <Field label="Test Key ID" value={kid} onChangeText={setKid} placeholder="rzp_test_…" autoCapitalize="none" autoCorrect={false} testID="admin-rzp-key-id" />
            <Field label="Test Key Secret" value={sec} onChangeText={setSec} secureTextEntry autoCapitalize="none" autoCorrect={false} testID="admin-rzp-key-secret" />
          </>
        )}
        <Field label="Test Webhook Secret" value={wh} onChangeText={setWh} secureTextEntry autoCapitalize="none" autoCorrect={false} placeholder={t?.has_webhook_secret ? "Saved — enter to replace" : "Same secret you typed in Razorpay"} testID="admin-rzp-webhook-secret" />
        <Button title="Check & save" onPress={save} loading={busy === "save"} disabled={!kid && !sec && !wh} testID="admin-rzp-save" />
        <Button title="Test connection" variant="secondary" icon="pulse-outline" onPress={() => test("test")} loading={busy === "check-test"} testID="admin-test-connection" />
        {result.test ? <Checks list={result.test} /> : null}
      </Card>

      <Card style={s.card} testID="admin-live-settings">
        <View style={s.between}>
          <Text style={s.title}>Live mode</Text>
          <Tag label={l?.enabled ? "ON" : "OFF"} tone={l?.enabled ? "peach" : "neutral"} />
        </View>
        <Text style={s.caption} testID="admin-live-status">
          {l?.key_id_hint ? `Live key ${l.key_id_hint} · secret ${l.has_secret ? "saved" : "missing"}` : "No live keys yet."} · webhook secret {l?.has_webhook_secret ? "saved" : "not set"} · plan IDs {l?.plans_configured ? "set" : "not set"}
          {l?.enabled_at ? ` · last changed ${fmtDate(l.enabled_at)} by ${l.enabled_by}` : ""}
        </Text>
        <Text style={s.caption}>Live keys are never entered here. After publishing, add RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET, RAZORPAY_PLAN_MONTHLY_ID and RAZORPAY_PLAN_ANNUAL_ID in Emergent → Deployment → Secrets, then redeploy. Live can only be switched on after a verified test payment.</Text>
        <Button title="Test live connection" variant="secondary" icon="pulse-outline" onPress={() => test("live")} loading={busy === "check-live"} disabled={!l?.key_id_hint} testID="admin-live-test-connection" />
        {result.live ? <Checks list={result.live} /> : null}
        {l?.enabled ? (
          <Button title="Switch live payments off" variant="ghost" onPress={() => setLive(false)} loading={busy === "live"} testID="admin-live-off" />
        ) : l?.key_id_hint ? (
          <>
            <Field label="Type ENABLE LIVE to confirm" value={confirm} onChangeText={setConfirm} autoCapitalize="characters" testID="admin-live-confirm" />
            <Button title="Switch live payments on" onPress={() => setLive(true)} loading={busy === "live"} disabled={confirm !== "ENABLE LIVE"} testID="admin-live-on" />
          </>
        ) : null}
      </Card>
    </>
  );
}

const useStyles = makeStyles((c) => ({
  card: { gap: spacing.sm },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  title: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  caption: { color: c.muted, fontSize: font.sm, lineHeight: 18 },
  checks: { gap: 6, marginTop: spacing.xs },
  checkRow: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
  checkText: { color: c.onSurface, fontSize: font.sm, lineHeight: 18, flex: 1 },
}));
