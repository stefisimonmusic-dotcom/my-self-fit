import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { Button, Card, Chip, ErrorState, Header, HScroll, Loading, Tag } from "@/src/components/ui";
import { AdminAudit, AdminMembers, MembershipStats } from "@/src/components/AdminMembers";
import { AdminBeta } from "@/src/components/AdminBeta";
import { AdminTrials } from "@/src/components/AdminTrials";
import { AdminPayments } from "@/src/components/AdminPayments";
import { PaymentSettings } from "@/src/components/PaymentSettings";
import { QaTrial } from "@/src/components/QaTrial";
import { FounderAccount } from "@/src/components/FounderAccount";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

const TABS = ["overview", "trials", "members", "payments", "settings", "beta", "audit", "users", "feedback", "foods"] as const;

export default function Admin() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const router = useRouter();
  const [tab, setTab] = useState<(typeof TABS)[number]>("overview");
  const stats = useQuery({ queryKey: ["admin", "stats"], queryFn: () => api<any>("/admin/stats"), enabled: user?.role === "admin" });
  const users = useQuery({ queryKey: ["admin", "users"], queryFn: () => api<any[]>("/admin/users"), enabled: user?.role === "admin" });
  const foods = useQuery({ queryKey: ["admin-foods"], queryFn: () => api<any[]>("/admin/foods"), enabled: user?.role === "admin" });
  const feedback = useQuery({ queryKey: ["admin", "feedback"], queryFn: () => api<any[]>("/admin/feedback"), enabled: user?.role === "admin" });

  if (user?.role !== "admin")
    return (
      <View style={s.root}>
        <Header title="Admin" />
        <ErrorState message="Admin access required" onRetry={() => {}} />
      </View>
    );

  const refetchAll = () => Promise.all([stats.refetch(), users.refetch(), feedback.refetch()]);
  const loading = stats.isLoading || users.isLoading || feedback.isLoading;

  return (
    <View style={s.root}>
      <Header title="Admin dashboard" subtitle="Founding Beta overview" />
      <HScroll>
        {TABS.map((t) => (
          <Chip key={t} label={t[0].toUpperCase() + t.slice(1)} selected={tab === t} onPress={() => setTab(t)} testID={`admin-tab-${t}`} />
        ))}
      </HScroll>
      {loading ? (
        <Loading />
      ) : stats.error ? (
        <ErrorState message="Unable to load admin data" onRetry={refetchAll} />
      ) : (
        <ScrollView
          contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]}
          refreshControl={<RefreshControl refreshing={stats.isRefetching} onRefresh={refetchAll} tintColor={colors.brandPrimary} />}
        >
          {tab === "overview" ? <Text style={s.section}>Community</Text> : null}
          {tab === "overview" ? (
            <View style={s.grid}>
              {[
                ["Users", stats.data.users],
                ["Verified", stats.data.verified],
                ["Onboarded", stats.data.onboarded],
                ["Active (7d)", stats.data.active_7d],
                ["Workouts", stats.data.workouts],
                ["Reviews", stats.data.reviews],
                ["Feedback", stats.data.feedback],
                ["Avg rating", stats.data.avg_rating ?? "—"],
              ].map(([k, v]) => (
                <View key={String(k)} style={s.stat} testID={`admin-stat-${String(k).toLowerCase().replace(/[^a-z]/g, "")}`}>
                  <Text style={s.statVal}>{v}</Text>
                  <Text style={s.caption}>{k}</Text>
                </View>
              ))}
            </View>
          ) : null}
          {tab === "overview" ? <MembershipStats /> : null}
          {tab === "trials" ? <AdminTrials /> : null}
          {tab === "members" ? <AdminMembers /> : null}
          {tab === "payments" ? <AdminPayments /> : null}
          {tab === "payments" ? <QaTrial /> : null}
          {tab === "settings" ? <FounderAccount /> : null}
          {tab === "settings" ? <PaymentSettings /> : null}
          {tab === "beta" ? <AdminBeta /> : null}
          {tab === "audit" ? <AdminAudit /> : null}
          {tab === "users"
            ? users.data?.map((u) => (
                <Card key={u.id} style={s.item} testID={`admin-user-${u.id}`}>
                  <View style={s.row}>
                    <Text style={s.itemTitle}>{u.name}</Text>
                    <Text style={s.caption}>{u.workouts} workouts</Text>
                  </View>
                  <Text style={s.caption}>{u.email}</Text>
                  <View style={s.tags}>
                    {u.role === "admin" ? <Tag label="Admin" tone="peach" /> : null}
                    <Tag label={u.verified ? "Verified" : "Unverified"} tone={u.verified ? "sage" : "neutral"} />
                    <Tag label={u.onboarded ? "Onboarded" : "No plan"} tone={u.onboarded ? "sage" : "neutral"} />
                  </View>
                </Card>
              ))
            : null}
          {tab === "foods" ? (
            <>
              <Text style={s.caption}>Public food database ({foods.data?.length ?? 0}). User diaries, health details and photos are never shown here.</Text>
              <Button title="Add food" small icon="add" onPress={() => router.push({ pathname: "/nutrition/food-form", params: { admin: "1" } })} testID="admin-add-food" />
              {foods.data?.map((f) => (
                <Pressable key={f.id} onPress={() => router.push({ pathname: "/nutrition/food-form", params: { admin: "1", id: f.id } })} testID={`admin-food-${f.id}`}>
                  <Card style={s.item}><Text style={s.itemTitle}>{f.name}</Text><Text style={s.caption}>{f.category} · {f.kcal} kcal · P {f.protein} · C {f.carbs} · F {f.fat} per 100 g</Text></Card>
                </Pressable>
              ))}
            </>
          ) : null}
          {tab === "feedback" ? (
            feedback.data?.length ? (
              feedback.data.map((f) => (
                <Card key={f.id} style={s.item} testID={`admin-feedback-${f.id}`}>
                  <View style={s.row}>
                    <Tag label={f.category} />
                    <Text style={s.rating}>{"★".repeat(f.rating)}{"☆".repeat(5 - f.rating)}</Text>
                  </View>
                  <Text style={s.msg}>{f.message}</Text>
                  <Text style={s.caption}>
                    {f.user_email} · {new Date(f.created_at).toLocaleDateString()}
                  </Text>
                </Card>
              ))
            ) : (
              <Text style={s.caption}>No feedback yet.</Text>
            )
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: spacing.lg, gap: spacing.md },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  stat: { width: "48.5%", padding: spacing.lg, borderRadius: radius.lg, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, gap: 2 },
  statVal: { color: c.brandPrimary, fontSize: 28, fontWeight: "500" },
  caption: { color: c.muted, fontSize: font.sm },
  section: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  item: { gap: spacing.xs },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  itemTitle: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  tags: { flexDirection: "row", gap: spacing.xs, marginTop: spacing.xs, flexWrap: "wrap" },
  rating: { color: c.brandTertiary, fontSize: font.base },
  msg: { color: c.onSurface, fontSize: font.base, lineHeight: 21, marginVertical: spacing.xs },
}));
