import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";

import { api } from "@/src/api";
import { Button, Card, Chip, Field, Loading, Tag, useToast } from "@/src/components/ui";
import { fmtDate } from "@/src/membership";
import { font, makeStyles, spacing } from "@/src/theme";

const FILTERS = ["pending", "invited", "active", "expired", "rejected", "revoked", "all"] as const;

export function AdminTrials() {
  const s = useStyles();
  const qc = useQueryClient();
  const toast = useToast();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("pending");
  const [cap, setCap] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["admin", "trials"], queryFn: () => api<any>("/admin/trials") });
  if (q.isLoading) return <Loading />;
  const d = q.data ?? { applications: [], counts: {}, used: 0, max_places: null };
  const list = d.applications.filter((a: any) => filter === "all" || a.state === filter);

  const act = async (key: string, path: string, body?: any, ok = "Done") => {
    setBusy(key);
    try {
      await api(path, { method: "POST", body });
      toast.show(ok, "success");
      await qc.invalidateQueries({ queryKey: ["admin"] });
    } catch (e: any) {
      toast.show(e.message, "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <Card style={s.card} testID="admin-trials-places">
        <Text style={s.title}>Trial places</Text>
        <Text style={s.caption} testID="admin-trials-used">{d.used} approved of {d.max_places ?? "unlimited"} places · trials last exactly 7 days (168 hours) from activation</Text>
        <Field label="Maximum approved trials (leave empty for unlimited)" value={cap} onChangeText={setCap} keyboardType="number-pad" placeholder={d.max_places != null ? String(d.max_places) : "e.g. 10"} testID="admin-trials-cap" />
        <Button title="Save limit" small variant="secondary" loading={busy === "cap"} onPress={() => act("cap", "/admin/trials/settings", { max_places: cap.trim() === "" ? null : Number(cap) }, "Trial limit saved")} testID="admin-trials-cap-save" />
      </Card>
      <View style={s.row}>
        {FILTERS.map((f) => (
          <Chip key={f} label={`${f[0].toUpperCase()}${f.slice(1)}${f !== "all" ? ` (${d.counts[f] ?? 0})` : ""}`} selected={filter === f} onPress={() => setFilter(f)} testID={`admin-trials-filter-${f}`} />
        ))}
      </View>
      {list.length ? list.map((a: any) => (
        <Card key={a.id} style={s.card} testID={`admin-trial-${a.id}`}>
          <View style={s.between}>
            <Text style={[s.title, s.flex]} numberOfLines={1}>{a.name}</Text>
            <Tag label={a.state} tone={a.state === "active" ? "sage" : a.state === "pending" || a.state === "invited" ? "peach" : "neutral"} />
          </View>
          <Text style={s.caption}>{a.email} · applied {fmtDate(a.applied_at)}</Text>
          {a.state === "invited" ? <Text style={s.caption}>Invitation sent {fmtDate(a.invite_sent_at)} ({a.invites_sent}×) · waiting for activation</Text> : null}
          {a.state === "active" ? <Text style={s.caption} testID={`admin-trial-remaining-${a.id}`}>Ends {new Date(a.ends_at).toLocaleString()} · {a.remaining_hours} hours left</Text> : null}
          {a.ending_email_sent_at ? <Text style={s.caption} testID={`admin-trial-ending-email-${a.id}`}>{a.ending_email_skipped ? "Ending reminder not needed (already subscribed)" : `Ending reminder emailed ${fmtDate(a.ending_email_sent_at)}`}</Text> : null}
          {a.state === "expired" ? <Text style={s.caption}>Expired {new Date(a.ends_at).toLocaleString()}</Text> : null}
          <View style={s.row}>
            {a.state === "pending" || a.state === "rejected" ? <Button title="Approve & invite" small loading={busy === `ap-${a.id}`} onPress={() => act(`ap-${a.id}`, `/admin/trials/${a.id}/approve`, undefined, "Approved, invitation sent")} testID={`admin-trial-approve-${a.id}`} /> : null}
            {a.state === "pending" ? <Button title="Reject" small variant="ghost" loading={busy === `rj-${a.id}`} onPress={() => act(`rj-${a.id}`, `/admin/trials/${a.id}/reject`, undefined, "Rejected")} testID={`admin-trial-reject-${a.id}`} /> : null}
            {a.state === "invited" ? <Button title="Resend invite" small variant="secondary" loading={busy === `rs-${a.id}`} onPress={() => act(`rs-${a.id}`, `/admin/trials/${a.id}/resend`, undefined, "Invitation resent")} testID={`admin-trial-resend-${a.id}`} /> : null}
            {a.state === "active" || a.state === "expired" ? <Button title="Extend 24h" small variant="secondary" loading={busy === `ex-${a.id}`} onPress={() => act(`ex-${a.id}`, `/admin/trials/${a.id}/extend`, { hours: 24 }, "Trial extended by 24 hours")} testID={`admin-trial-extend-${a.id}`} /> : null}
            {a.state === "invited" || a.state === "active" ? <Button title="Revoke" small variant="ghost" loading={busy === `rv-${a.id}`} onPress={() => act(`rv-${a.id}`, `/admin/trials/${a.id}/revoke`, undefined, "Access revoked")} testID={`admin-trial-revoke-${a.id}`} /> : null}
          </View>
        </Card>
      )) : <Text style={s.caption} testID="admin-trials-empty">No {filter === "all" ? "" : filter} applications.</Text>}
    </>
  );
}

const useStyles = makeStyles((c) => ({
  card: { gap: spacing.sm },
  flex: { flex: 1 },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.sm },
  row: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" },
  title: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  caption: { color: c.muted, fontSize: font.sm, lineHeight: 18 },
}));
