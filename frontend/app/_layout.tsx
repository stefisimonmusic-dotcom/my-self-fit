import { QueryClientProvider } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import { Stack, useRouter, useSegments } from "expo-router";
import { useEffect } from "react";
import { StatusBar } from "expo-status-bar";
import { LogBox, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { AuthProvider, useAuth } from "@/src/auth";
import { ErrorBoundary } from "@/src/components/error-boundary";
import { ToastProvider } from "@/src/components/ui";
import { useMembership } from "@/src/membership";
import { queryClient } from "@/src/query-client";
import { useTheme } from "@/src/theme";

LogBox.ignoreAllLogs(true);

const PUBLIC_ROUTES = ["welcome", "auth", "login", "register", "forgot", "trial", "join"];
// The assessment and its workout/nutrition previews are open to every verified member; these need SELF Pro.
const PRO_ROUTES = ["(tabs)", "academy", "body-profile", "fitness-profile", "measurement", "plan-preview", "exercise", "workout", "review", "nutrition"];

// Sends signed-out visitors on any protected screen back to the welcome page.
function AuthGate() {
  const { user, ready } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const first = segments[0] as string | undefined;
  const m = useMembership();
  const locked = !!user && user.role !== "admin" && m.data && !m.data.is_pro;
  useEffect(() => {
    if (ready && !user && first && !PUBLIC_ROUTES.includes(first)) router.replace("/welcome");
    // Fitness screens need an active trial or subscription (enforced on the server as well).
    else if (locked && first && PRO_ROUTES.includes(first)) router.replace("/membership");
  }, [ready, user, first, router, locked]);
  return null;
}

export default function RootLayout() {
  const { colors } = useTheme();
  // Prewarm the icon font so icons render on Expo Go (Android) from the first frame.
  const [loaded, error] = useFonts({ Ionicons: require("@react-native-vector-icons/ionicons/fonts/Ionicons.ttf") });

  return (
    <GestureHandlerRootView style={[styles.root, { backgroundColor: colors.surface }]}>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <KeyboardProvider>
            <AuthProvider>
              <ToastProvider>
                <StatusBar style="light" />
                <AuthGate />
                {loaded || error ? (
                  <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.surface } }} />
                ) : (
                  <View style={[styles.root, { backgroundColor: colors.surface }]} />
                )}
              </ToastProvider>
            </AuthProvider>
          </KeyboardProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
