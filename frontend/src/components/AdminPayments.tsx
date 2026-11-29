import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";

import { api } from "@/src/api";
import { inr } from "@/src/components/AdminMembers";
import { Card, Chip, Loading, Tag } from "@/src/components/ui";
import { fmtDate } from "@/src/membership";
import { font, makeStyles, spacing } from "@/src/theme";

const STATUS: Record<string, string> = { captured: "Paid", failed: "Failed", refunded: "Refunded", partially_refunded: "Part refunded", authorized: "Authorised" };

export function AdminPayments() {
  const s = useStyles();
  const [view, setView] = useState<"payments" | "subscriptions">("payments");
  const data = useQuery({ queryKey: ["admin", "billing-payments"], queryFn: () => api<any>("/admin/billing/payments") });
  if (data.isLoading) return <Loading />;
  const d = data.data ?? { payments: [], subscriptions: [], refunds: [], unmatched_failures: [] };

  return (
    <>
      <View style={s.row}>
        <Chip label={`Payments (${d.payments.length})`} selected={view === "payments"} onPress={() => setView("payments")} testID="admin-payments-view-payments" />
        <Chip label={`Subscriptions (${d.subscriptions.length})`} selected={view === "subscriptions"} onPress={() => setView("subscriptions")} testID="admin-payments-view-subscriptions" />
      </View>
      <Text style={s.caption}>Only payments verified with Razorpay (checkout signature or signed webhook) appear here.</Text>

      {view === "payments" ? (
        d.payments.length ? d.payments.map((p: any) => (
          <Card key={p.id} style={s.item} testID={`admin-payment-${p.id}`}>
            <View style={s.between}>
              <Text style={s.title}>{inr(p.amount / 100)} · {p.plan === "annual" ? "Pro Annual" : "Pro Monthly"}</Text>
              <Tag label={STATUS[p.status] ?? p.status} tone={p.status === "captured" ? "sage" : p.status === "failed" ? "peach" : "neutral"} />
            </View>
            <Text style={s.caption}>{p.email ?? "deleted user"} · {fmtDate(p.created_at)} · {p.mode === "live" ? "LIVE" : "TEST"}{p.method ? ` · ${p.method}` : ""}</Text>
            <Text style={s.mono} selectable>{p.id} · {p.subscription_id}</Text>
            {p.refunded_amount ? <Text style={s.caption}>Refunded {inr(p.refunded_amount / 100)}</Text> : null}
            {p.error ? <Text style={s.caption}>{p.error}</Text> : null}
          </Card>
        )) : <Text style={s.caption} testID="admin-payments-empty">No verified payments yet.</Text>
      ) : d.subscriptions.length ? d.subscriptions.map((x: any) => (
        <Card key={x.id} style={s.item} testID={`admin-subscription-${x.id}`}>
          <View style={s.between}>
            <Text style={s.title}>{x.plan === "annual" ? "Pro Annual" : "Pro Monthly"}</Text>
            <Tag label={x.status} tone={["active", "authenticated"].includes(x.status) ? "sage" : x.status === "pending" || x.status === "halted" ? "peach" : "neutral"} />
          </View>
          <Text style={s.caption}>{x.email ?? "deleted user"} · started {fmtDate(x.created_at)} · {x.paid_count} paid · {x.mode === "live" ? "LIVE" : "TEST"}</Text>
          {x.current_end ? <Text style={s.caption}>Current period ends {fmtDate(x.current_end)}</Text> : null}
          <Text style={s.mono} selectable>{x.id}</Text>
        </Card>
      )) : <Text style={s.caption} testID="admin-subscriptions-empty">No subscriptions yet.</Text>}

      {d.unmatched_failures.length ? (
        <Card style={s.item}>
          <Text style={s.title}>Other failed payment attempts</Text>
          {d.unmatched_failures.map((f: any) => (
            <Text key={f.payment_id} style={s.caption}>{fmtDate(f.at)} · {inr((f.amount ?? 0) / 100)} · {f.error ?? "failed"}</Text>
          ))}
        </Card>
      ) : null}
    </>
  );
}

const useStyles = makeStyles((c) => ({
  row: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" },
  item: { gap: spacing.xs },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.sm },
  title: { color: c.onSurface, fontSize: font.lg, fontWeight: "500", flexShrink: 1 },
  caption: { color: c.muted, fontSize: font.sm, lineHeight: 18 },
  mono: { color: c.muted, fontSize: 11, fontFamily: "monospace" },
}));
