import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";

import { api } from "@/src/api";
import { Button, Card, Chip, useToast } from "@/src/components/ui";
import { font, makeStyles, spacing } from "@/src/theme";

type Qa = { minutes: number | null; mode: string; production_hours: number };
const OPTIONS: [number | null, string][] = [[null, "7 days (normal)"], [15, "15 minutes"], [60, "1 hour"], [1440, "1 day"]];

/** Admin, Test Mode only: shorten the 7-day intro trial so trial expiry and the first recurring charge can be QA'd. */
export function QaTrial() {
  const s = useStyles();
  const toast = useToast();
  const q = useQuery({ queryKey: ["qa-trial"], queryFn: () => api<Qa>("/admin/billing/qa-trial") });
  const [busy, setBusy] = useState(false);
  if (!q.data) return null;
  const live = q.data.mode === "live";

  const set = async (minutes: number | null) => {
    setBusy(true);
    try {
      await api("/admin/billing/qa-trial", { method: "POST", body: { minutes } });
      await q.refetch();
      toast.show(minutes ? "QA trial length saved (Test Mode only)" : "Trial back to the normal 7 days", "success");
    } catch (e: any) {
      toast.show(e.message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card testID="admin-qa-trial">
      <Text style={s.title}>Free-trial length for testing</Text>
      <Text style={s.body}>
        {live
          ? "Live payments are on, so every new member gets exactly 7 days."
          : "Test Mode only. A shorter trial lets you check trial expiry and the first test charge without waiting 7 days. Live checkout always uses exactly 7 days."}
      </Text>
      {!live ? (
        <View style={s.chips}>
          {OPTIONS.map(([m, l]) => (
            <Chip key={l} label={l} selected={q.data.minutes === m || (!q.data.minutes && m === null)} onPress={() => !busy && set(m)} testID={`admin-qa-trial-${m ?? "normal"}`} />
          ))}
        </View>
      ) : null}
      {q.data.minutes && !live ? <Button title="Back to 7 days" small variant="ghost" onPress={() => set(null)} loading={busy} /> : null}
    </Card>
  );
}

const useStyles = makeStyles((c) => ({
  title: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  body: { color: c.muted, fontSize: font.sm, lineHeight: 19, marginTop: spacing.xs },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.md },
}));
