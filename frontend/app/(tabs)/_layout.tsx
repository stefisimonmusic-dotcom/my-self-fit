import { Redirect, Tabs } from "expo-router";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { Platform } from "react-native";

import { Icon, IconName } from "@/src/components/ui";
import { useMembership } from "@/src/membership";
import { usesNativeTabs } from "@/src/navigation";
import { useTheme } from "@/src/theme";

const TABS: { name: string; title: string; icon: IconName; iconOn: IconName; sf: string }[] = [
  { name: "index", title: "Home", icon: "home-outline", iconOn: "home", sf: "house.fill" },
  { name: "plan", title: "Plan", icon: "calendar-outline", iconOn: "calendar", sf: "calendar" },
  { name: "nutrition", title: "Nutrition", icon: "nutrition-outline", iconOn: "nutrition", sf: "fork.knife" },
  { name: "progress", title: "Progress", icon: "stats-chart-outline", iconOn: "stats-chart", sf: "chart.bar.fill" },
];

export default function TabsLayout() {
  const { colors } = useTheme();
  const m = useMembership();
  // The app requires an active trial or subscription (checked on the server too).
  if (m.data && !m.data.is_pro) return <Redirect href="/membership" />;

  if (usesNativeTabs) {
    return (
      <NativeTabs tintColor={colors.brandPrimary}>
        {TABS.map((t) => (
          <NativeTabs.Trigger key={t.name} name={t.name}>
            <NativeTabs.Trigger.Icon sf={t.sf as any} />
            <NativeTabs.Trigger.Label>{t.title}</NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>
        ))}
      </NativeTabs>
    );
  }

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.brandPrimary,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.surfaceSecondary,
          borderTopColor: colors.border,
          ...(Platform.OS === "web" ? { height: 64 } : {}),
        },
        tabBarItemStyle: { alignSelf: "center" },
        tabBarLabelStyle: { fontSize: 11, fontWeight: "500" },
        sceneStyle: { backgroundColor: colors.surface },
      }}
    >
      {TABS.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{
            title: t.title,
            tabBarButtonTestID: `tab-${t.name}`,
            tabBarIcon: ({ color, focused }) => <Icon name={focused ? t.iconOn : t.icon} size={22} color={color} />,
          }}
        />
      ))}
    </Tabs>
  );
}
