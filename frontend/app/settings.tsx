import { useState } from "react";
import { Switch, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { Button, Card, Chip, Field, Header, useToast } from "@/src/components/ui";
import { font, makeStyles, spacing, useTheme } from "@/src/theme";

const TIMES = ["07:00", "12:00", "18:00", "20:00"];

export default function Settings() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { user, refresh } = useAuth();
  const [prefs, setPrefs] = useState(user!.preferences);
  const [name, setName] = useState(user!.name);
  const [sending, setSending] = useState(false);

  const savePrefs = async (next: typeof prefs) => {
    setPrefs(next);
    try {
      await api("/me/preferences", { method: "PUT", body: next });
      await refresh();
      toast.show("Preferences saved", "success");
    } catch (e: any) {
      toast.show(e.message, "error");
    }
  };

  const saveName = async () => {
    try {
      await api("/me/profile", { method: "PUT", body: { name: name.trim() } });
      await refresh();
      toast.show("Name updated", "success");
    } catch (e: any) {
      toast.show(e.message, "error");
    }
  };

  const sendTest = async () => {
    setSending(true);
    try {
      const res = await api<{ message: string }>("/me/send-reminder", { method: "POST" });
      toast.show(res.message, "success");
    } catch (e: any) {
      toast.show(e.message, "error");
    } finally {
      setSending(false);
    }
  };

  const toggle = (label: string, sub: string, key: "workout_reminders" | "weekly_review_email") => (
    <View style={s.row}>
      <View style={s.flex}>
        <Text style={s.rowLabel}>{label}</Text>
        <Text style={s.rowSub}>{sub}</Text>
      </View>
      <Switch
        testID={`settings-toggle-${key}`}
        value={prefs[key]}
        onValueChange={(v) => savePrefs({ ...prefs, [key]: v })}
        trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }}
        thumbColor={colors.onSurface}
        {...({ activeThumbColor: colors.onSurface } as object)}
      />
    </View>
  );

  return (
    <View style={s.root}>
      <Header title="Settings" />
      <KeyboardAwareScrollView bottomOffset={24} contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]} keyboardShouldPersistTaps="handled">
        <Text style={s.group}>EMAIL NOTIFICATIONS</Text>
        <Card style={s.card}>
          {toggle("Workout reminders", "An email on training days with your session", "workout_reminders")}
          <View style={s.divider} />
          {toggle("Weekly review recap", "A summary each time you complete a review", "weekly_review_email")}
        </Card>
        {prefs.workout_reminders ? (
          <>
            <Text style={s.group}>PREFERRED REMINDER TIME</Text>
            <View style={s.chips}>
              {TIMES.map((t) => (
                <Chip key={t} label={t} selected={prefs.reminder_time === t} onPress={() => savePrefs({ ...prefs, reminder_time: t })} testID={`settings-time-${t}`} />
              ))}
            </View>
          </>
        ) : null}
        <Button title="Send me a test reminder" variant="secondary" icon="mail-outline" onPress={sendTest} loading={sending} testID="settings-test-reminder-button" />

        <Text style={s.group}>PROFILE</Text>
        <Field label="First name" value={name} onChangeText={setName} testID="settings-name-input" />
        <Button title="Save name" small variant="ghost" onPress={saveName} disabled={!name.trim() || name.trim() === user?.name} testID="settings-save-name-button" />
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md },
  group: { color: c.muted, fontSize: font.sm, letterSpacing: 1.5, marginTop: spacing.md },
  card: { padding: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.lg },
  rowLabel: { color: c.onSurface, fontSize: font.lg },
  rowSub: { color: c.muted, fontSize: font.sm, marginTop: 2 },
  divider: { height: 1, backgroundColor: c.divider, marginHorizontal: spacing.lg },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
}));
