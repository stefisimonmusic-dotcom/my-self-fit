import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Switch, Text, View } from "react-native";

import { api } from "@/src/api";
import { Button, Card, Chip, Field, Loading, Tag, useToast } from "@/src/components/ui";
import { fmtDate } from "@/src/membership";
import { font, makeStyles, spacing, useTheme } from "@/src/theme";

export function AdminBeta() {
  const s = useStyles();
  const { colors } = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const beta = useQuery({ queryKey: ["admin", "beta"], queryFn: () => api<any>("/admin/beta") });
  const [email, setEmail] = useState("");
  const [days, setDays] = useState(0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const reload = () => qc.invalidateQueries({ queryKey: ["admin"] });

  if (beta.isLoading) return <Loading />;
  const b = beta.data;

  const run = async (fn: () => Promise<any>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.show(ok, "success");
      reload();
    } catch (e: any) {
      toast.show(e.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const approve = () =>
    run(async () => {
      await api("/admin/beta/invites", { method: "POST", body: { email: email.trim(), grant_days: days, note } });
      setEmail("");
      setNote("");
    }, "Email approved");

  return (
    <>
      <Card style={s.card} testID="admin-beta-settings">
        <View style={s.between}>
          <View style={s.flex}>
            <Text style={s.title}>Invite-only sign-up</Text>
            <Text style={s.caption}>{b?.invite_only ? "Only approved emails can create an account." : "Anyone can create a free SELF Starter account."} Existing members are never affected.</Text>
          </View>
          <Switch
            value={!!b?.invite_only}
            onValueChange={(v) => run(() => api("/admin/beta/settings", { method: "POST", body: { invite_only: v } }), v ? "Invite-only is on" : "Sign-up is open to everyone")}
            trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }}
            testID="admin-beta-invite-only"
          />
        </View>
      </Card>

      <Card style={s.card} testID="admin-beta-approve">
        <Text style={s.title}>Approve a member</Text>
        <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="friend@example.com" testID="admin-beta-email" />
        <Text style={s.caption}>Complimentary Pro (optional, separate from paid plans)</Text>
        <View style={s.row}>
          {[0, 30, 90].map((d) => <Chip key={d} label={d ? `${d} days Pro` : "No Pro"} selected={days === d} onPress={() => setDays(d)} testID={`admin-beta-days-${d}`} />)}
        </View>
        <Field label="Note (optional)" value={note} onChangeText={setNote} placeholder="e.g. Gym partner" testID="admin-beta-note" />
        <Button title="Approve email" small onPress={approve} loading={busy} disabled={!/^\S+@\S+\.\S+$/.test(email.trim())} testID="admin-beta-submit" />
      </Card>

      <Text style={s.caption}>{b?.invites?.length ?? 0} approved emails</Text>
      {b?.invites?.map((i: any) => (
        <Card key={i.email} style={s.card} testID={`admin-beta-invite-${i.email}`}>
          <View style={s.between}>
            <Text style={[s.title, s.flex]} numberOfLines={1}>{i.email}</Text>
            <Tag label={i.revoked_at ? "Revoked" : i.used_at || i.account_exists ? "Joined" : "Approved"} tone={i.revoked_at ? "neutral" : "sage"} />
          </View>
          <Text style={s.caption}>
            Approved {fmtDate(i.approved_at)} by {i.approved_by_email}{i.grant_days ? ` · ${i.grant_days} days Pro` : ""}{i.note ? ` · ${i.note}` : ""}
          </Text>
          {!i.revoked_at && !i.used_at ? (
            <Button title="Revoke approval" small variant="ghost" onPress={() => run(() => api(`/admin/beta/invites/${encodeURIComponent(i.email)}/revoke`, { method: "POST" }), "Approval revoked")} testID={`admin-beta-revoke-${i.email}`} />
          ) : null}
        </Card>
      ))}
    </>
  );
}

const useStyles = makeStyles((c) => ({
  card: { gap: spacing.sm },
  flex: { flex: 1 },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.md },
  row: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" },
  title: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  caption: { color: c.muted, fontSize: font.sm, lineHeight: 18 },
}));
