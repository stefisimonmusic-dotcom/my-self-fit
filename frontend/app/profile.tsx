import { useRouter } from "expo-router";
import { ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/src/auth";
import { Card, Header, ListRow, Tag } from "@/src/components/ui";
import { useMembership } from "@/src/membership";
import { font, makeStyles, radius, spacing } from "@/src/theme";

export default function Profile() {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, signOut } = useAuth();
  const membership = useMembership();

  return (
    <View style={s.root}>
      <Header title="Profile" />
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]}>
        <Card style={s.me}>
          <View style={s.avatar}>
            <Text style={s.avatarText}>{user?.name?.[0]?.toUpperCase()}</Text>
          </View>
          <View style={s.flex}>
            <Text style={s.name} testID="profile-name">{user?.name}</Text>
            <Text style={s.email} testID="profile-email">{user?.email}</Text>
            <View style={s.tags}>
              <Tag label="Founding Beta" tone="peach" />
              <Tag label={membership.data?.is_pro ? "SELF Pro" : "SELF Starter"} tone={membership.data?.is_pro ? "sage" : "neutral"} />
              {user?.verified ? <Tag label="Verified" /> : <Tag label="Unverified" tone="neutral" />}
              {user?.role === "admin" ? <Tag label="Admin" /> : null}
            </View>
          </View>
        </Card>

        <Text style={s.group}>GROW</Text>
        <Card style={s.list}>
          <ListRow icon="body-outline" label="Body profile" sub="Silhouette, goals and measurements" onPress={() => router.push("/body-profile")} testID="profile-body-row" />
          <ListRow icon="create-outline" label="Edit fitness profile" sub="Age, height, weight, goals and training" onPress={() => router.push("/fitness-profile")} testID="profile-fitness-row" />
          <ListRow icon="nutrition-outline" label="Nutrition setup" sub="Activity, diet, allergies & targets" onPress={() => router.push("/nutrition/setup")} testID="profile-nutrition-row" />
          <ListRow icon="clipboard-outline" label="Weekly review" sub="Reflect, rate and set next week's focus" onPress={() => router.push("/review")} testID="profile-review-row" />
          <ListRow icon="school-outline" label="SELF Academy" sub="Short lessons from Stefi" onPress={() => router.push("/academy")} testID="profile-academy-row" />
          <ListRow icon="refresh-outline" label="Retake assessment" sub="Regenerate your plan" onPress={() => router.push("/onboarding")} testID="profile-retake-row" />
        </Card>

        <Text style={s.group}>ACCOUNT</Text>
        <Card style={s.list}>
          <ListRow icon="sparkles-outline" label="Membership" sub={membership.data?.is_pro ? "SELF Pro · manage your plan" : "SELF Starter · upgrade to SELF Pro"} onPress={() => router.push("/membership")} testID="profile-membership-row" />
          {!user?.verified ? <ListRow icon="mail-unread-outline" label="Verify email" onPress={() => router.push("/verify")} testID="profile-verify-row" /> : null}
          <ListRow icon="notifications-outline" label="Notifications & settings" onPress={() => router.push("/settings")} testID="profile-settings-row" />
          <ListRow icon="chatbubble-ellipses-outline" label="Send beta feedback" onPress={() => router.push("/feedback")} testID="profile-feedback-row" />
          <ListRow icon="heart-outline" label="Our vision" sub="Founder story" onPress={() => router.push("/founder")} testID="profile-founder-row" />
          {user?.role === "admin" ? <ListRow icon="shield-checkmark-outline" label="Admin dashboard" onPress={() => router.push("/admin")} testID="profile-admin-row" /> : null}
        </Card>

        <Card style={s.list}>
          <ListRow
            icon="log-out-outline"
            label="Sign out"
            tone="danger"
            onPress={async () => {
              await signOut();
              router.replace("/welcome");
            }}
            testID="profile-signout-row"
          />
        </Card>
        <Text style={s.foot}>Project SELF · Founding Beta · General fitness guidance, not medical advice.</Text>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  flex: { flex: 1 },
  header: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, borderBottomWidth: 1, borderBottomColor: c.divider, backgroundColor: c.surface },
  title: { color: c.onSurface, fontSize: font.xxl, fontWeight: "500" },
  content: { padding: spacing.lg, gap: spacing.md },
  me: { flexDirection: "row", gap: spacing.lg, alignItems: "center" },
  avatar: { width: 64, height: 64, borderRadius: radius.pill, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  avatarText: { color: c.onBrandPrimary, fontSize: font.xxl, fontWeight: "500" },
  name: { color: c.onSurface, fontSize: font.xl, fontWeight: "500" },
  email: { color: c.muted, fontSize: font.base, marginTop: 2 },
  tags: { flexDirection: "row", gap: spacing.xs, marginTop: spacing.sm, flexWrap: "wrap" },
  group: { color: c.muted, fontSize: font.sm, letterSpacing: 1.5, marginTop: spacing.sm },
  list: { padding: 0, overflow: "hidden" },
  foot: { color: c.muted, fontSize: font.sm, textAlign: "center", marginTop: spacing.md },
}));
