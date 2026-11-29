import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Platform, Text, View } from "react-native";

import { api } from "@/src/api";
import { Button, Card, Chip, Field, Loading, Tag, useToast } from "@/src/components/ui";
import { fmtDate } from "@/src/membership";
import { font, makeStyles, radius, spacing } from "@/src/theme";

export const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

/** Verified membership numbers for the Overview tab. */
export function MembershipStats() {
  const s = useStyles();
  const summary = useQuery({ queryKey: ["admin", "billing-summary"], queryFn: () => api<any>("/admin/billing/summary") });
  const sm = summary.data;
  if (!sm) return null;
  const thisMonth = sm.revenue_by_month?.[0]?.month === new Date().toISOString().slice(0, 7) ? sm.revenue_by_month[0].amount : 0;
  return (
    <>
      <View style={s.between}>
        <Text style={s.itemTitle}>Membership</Text>
        <Tag label={sm.mode === "live" ? "Razorpay LIVE" : sm.mode === "test" ? "Razorpay TEST mode" : "Payments not set up"} tone={sm.mode === "live" ? "peach" : "neutral"} />
      </View>
      <View style={s.grid}>
        {[
          ["Starter members", sm.starter],
          ["Pro members", sm.pro_total],
          ["Pro monthly", sm.pro_monthly],
          ["Pro annual", sm.pro_annual],
          ["Complimentary", sm.complimentary],
          ["Failed payments", sm.failed_payments],
          [sm.mode === "live" ? "Revenue (net)" : "Test revenue (net)", inr(sm.revenue_total)],
          ["This month", inr(thisMonth)],
        ].map(([k, v]) => (
          <View key={String(k)} style={s.stat} testID={`admin-billing-${String(k).toLowerCase().replace(/[^a-z]/g, "")}`}>
            <Text style={s.statVal}>{v}</Text>
            <Text style={s.caption}>{k}</Text>
          </View>
        ))}
      </View>
      <Text style={s.caption}>
        Subscriptions by status: {Object.entries(sm.by_status ?? {}).map(([k, v]) => `${k} ${v}`).join(" · ") || "none yet"}
        {sm.refunded_total ? ` · refunded ${inr(sm.refunded_total)}` : ""}
      </Text>
    </>
  );
}

function GrantForm({ userId, onDone }: { userId: string; onDone: () => void }) {
  const s = useStyles();
  const toast = useToast();
  const [days, setDays] = useState(30);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      const r = await api<any>("/admin/billing/grant", { method: "POST", body: { user_id: userId, days, reason } });
      toast.show(`Complimentary Pro until ${fmtDate(r.ends_at)}`, "success");
      onDone();
    } catch (e: any) {
      toast.show(e.message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={s.form} testID={`admin-grant-form-${userId}`}>
      <View style={s.row}>
        {[30, 90, 365].map((d) => <Chip key={d} label={`${d} days`} selected={days === d} onPress={() => setDays(d)} testID={`admin-grant-days-${d}`} />)}
      </View>
      <Field label="Reason (saved in the audit log)" value={reason} onChangeText={setReason} placeholder="e.g. Ambassador, support goodwill" testID="admin-grant-reason" />
      <Button title="Grant complimentary Pro" small onPress={submit} loading={busy} disabled={reason.trim().length < 3} testID="admin-grant-submit" />
    </View>
  );
}

export function AdminMembers() {
  const s = useStyles();
  const qc = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "pro" | "starter">("all");
  const users = useQuery({ queryKey: ["admin", "billing-users"], queryFn: () => api<any[]>("/admin/billing/users") });
  const reload = () => qc.invalidateQueries({ queryKey: ["admin"] });

  if (users.isLoading) return <Loading />;
  const needle = q.trim().toLowerCase();
  const list = (users.data ?? []).filter(
    (u) => (filter === "all" || u.tier === filter) && (!needle || `${u.name} ${u.email}`.toLowerCase().includes(needle)),
  );

  const doRevoke = async (id: string) => {
    try {
      const r = await api<any>(`/admin/billing/revoke-grants/${id}`, { method: "POST" });
      toast.show(`${r.revoked} grant(s) revoked`, "success");
      reload();
    } catch (e: any) {
      toast.show(e.message, "error");
    }
  };
  const revoke = (id: string) => {
    const msg = "Revoke this member's complimentary Pro now?";
    if (Platform.OS === "web") {
      if (window.confirm(msg)) doRevoke(id);
    } else {
      Alert.alert("Revoke Pro?", msg, [{ text: "Cancel", style: "cancel" }, { text: "Revoke", style: "destructive", onPress: () => doRevoke(id) }]);
    }
  };

  return (
    <>
      <Field label="Search members" value={q} onChangeText={setQ} placeholder="Name or email" autoCapitalize="none" testID="admin-member-search" />
      <View style={s.row}>
        {(["all", "pro", "starter"] as const).map((f) => (
          <Chip key={f} label={f === "all" ? "All" : f === "pro" ? "SELF Pro" : "Starter"} selected={filter === f} onPress={() => setFilter(f)} testID={`admin-member-filter-${f}`} />
        ))}
      </View>
      <Text style={s.caption}>{list.length} of {users.data?.length ?? 0} members</Text>
      {list.map((u) => (
        <Card key={u.id} style={s.item} testID={`admin-member-${u.id}`}>
          <View style={s.between}>
            <Text style={s.itemTitle}>{u.name}</Text>
            <Tag label={u.tier === "pro" ? "SELF Pro" : "Starter"} tone={u.tier === "pro" ? "sage" : "neutral"} />
          </View>
          <Text style={s.caption}>{u.email}</Text>
          <Text style={s.caption}>
            {u.source === "subscription" ? `${u.plan} · ${u.status}${u.renews_at ? ` · renews ${fmtDate(u.renews_at)}` : ""}${u.ends_at ? ` · ends ${fmtDate(u.ends_at)}` : ""}`
              : u.source === "complimentary" ? `Complimentary until ${fmtDate(u.ends_at)}`
              : u.source === "admin" ? "Admin access" : u.status ? `Last subscription: ${u.status}` : "No subscription"}
            {u.last_payment ? ` · last payment ${inr(u.last_payment.amount / 100)} ${u.last_payment.status}` : ""}
          </Text>
          <View style={s.row}>
            <Button title={open === u.id ? "Close" : "Grant Pro"} small variant="secondary" onPress={() => setOpen(open === u.id ? null : u.id)} testID={`admin-grant-${u.id}`} />
            {u.source === "complimentary" ? <Button title="Revoke grant" small variant="ghost" onPress={() => revoke(u.id)} testID={`admin-revoke-${u.id}`} /> : null}
          </View>
          {open === u.id ? <GrantForm userId={u.id} onDone={() => { setOpen(null); reload(); }} /> : null}
        </Card>
      ))}
    </>
  );
}

export function AdminAudit() {
  const s = useStyles();
  const audit = useQuery({ queryKey: ["admin", "billing-audit"], queryFn: () => api<any[]>("/admin/billing/audit") });
  if (audit.isLoading) return <Loading />;
  return (
    <Card testID="admin-billing-audit">
      <Text style={s.itemTitle}>Audit log</Text>
      <Text style={s.caption}>Membership, beta and payment-setting changes. Secrets are never recorded.</Text>
      {audit.data?.length ? audit.data.map((a, i) => (
        <View key={i} style={s.auditRow}>
          <Text style={s.auditText}>{a.action.replace(/_/g, " ")}</Text>
          <Text style={s.caption}>
            {fmtDate(a.at)} · {a.admin_email}
            {a.details?.email ? ` · ${a.details.email}` : ""}
            {a.details?.reason ? ` · "${a.details.reason}"` : ""}{a.details?.days ? ` · ${a.details.days} days` : ""}
            {a.details?.mode ? ` · ${a.details.mode} ${a.details.ok ? "passed" : "failed"}` : ""}
          </Text>
        </View>
      )) : <Text style={s.caption}>No actions yet.</Text>}
    </Card>
  );
}

const useStyles = makeStyles((c) => ({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  stat: { width: "48.5%", padding: spacing.lg, borderRadius: radius.lg, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, gap: 2 },
  statVal: { color: c.brandPrimary, fontSize: 24, fontWeight: "500" },
  caption: { color: c.muted, fontSize: font.sm, lineHeight: 18 },
  item: { gap: spacing.xs },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  row: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap", marginTop: spacing.xs },
  itemTitle: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  form: { gap: spacing.sm, marginTop: spacing.sm },
  auditRow: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: c.divider },
  auditText: { color: c.onSurface, fontSize: font.base, textTransform: "capitalize" },
}));
