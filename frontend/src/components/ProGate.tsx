import { useRouter } from "expo-router";
import { ReactNode } from "react";
import { Text, View } from "react-native";

import { Button, Card, Header, Icon, Loading } from "@/src/components/ui";
import { useMembership } from "@/src/membership";
import { font, makeStyles, spacing, useTheme } from "@/src/theme";

export function UpgradeCard({ title, message, testID = "upgrade-card" }: { title: string; message: string; testID?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  return (
    <Card style={s.card} testID={testID}>
      <View style={s.badge}>
        <Icon name="sparkles-outline" size={14} color={colors.onBrandPrimary} />
        <Text style={s.badgeText}>SELF PRO</Text>
      </View>
      <Text style={s.title}>{title}</Text>
      <Text style={s.msg}>{message}</Text>
      <Button title="See SELF Pro plans" icon="arrow-forward" onPress={() => router.push("/membership")} testID={`${testID}-button`} />
    </Card>
  );
}

/** Full-screen gate for Pro-only screens. The server enforces access too; this only explains it. */
export function ProGate({ children, title, message, header, back = true }: { children: ReactNode; title: string; message: string; header?: string; back?: boolean }) {
  const s = useStyles();
  const m = useMembership();
  if (m.isLoading) return <Loading />;
  if (m.data?.is_pro) return <>{children}</>;
  return (
    <View style={s.root}>
      {header ? <Header title={header} back={back} /> : null}
      <View style={s.center}>
        <UpgradeCard title={title} message={message} testID="pro-gate" />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  center: { flex: 1, justifyContent: "center", padding: spacing.lg },
  card: { gap: spacing.md, borderColor: c.borderStrong },
  badge: { flexDirection: "row", alignSelf: "flex-start", alignItems: "center", gap: 4, backgroundColor: c.brandPrimary, borderRadius: 999, paddingHorizontal: spacing.sm, paddingVertical: 3 },
  badgeText: { color: c.onBrandPrimary, fontSize: 11, letterSpacing: 1.2, fontWeight: "600" },
  title: { color: c.onSurface, fontSize: font.xl, fontWeight: "500" },
  msg: { color: c.muted, fontSize: font.base, lineHeight: 21 },
}));
