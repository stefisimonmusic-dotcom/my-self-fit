import { useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, Modal, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { buzz, Button, ErrorState, Header, Icon, Loading, tap, useToast } from "@/src/components/ui";
import { formatDuration, usePlan } from "@/src/hooks";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type SetState = { reps: number; weight: number; completed: boolean };
type ExState = { exercise_id: string; name: string; sets: SetState[]; rpe: number; target: string; rest: number; rpeTarget: number };

function Stepper({ value, onChange, step, unit, testID }: { value: number; onChange: (v: number) => void; step: number; unit: string; testID: string }) {
  const s = useStyles();
  return (
    <View style={s.stepper}>
      <Pressable testID={`${testID}-minus`} hitSlop={4} style={s.stepBtn} onPress={() => { tap(); onChange(Math.max(0, +(value - step).toFixed(1))); }}>
        <Icon name="remove" size={18} />
      </Pressable>
      <View style={s.stepVal}>
        <Text style={s.stepNum} testID={`${testID}-value`}>{value}</Text>
        <Text style={s.stepUnit}>{unit}</Text>
      </View>
      <Pressable testID={`${testID}-plus`} hitSlop={4} style={s.stepBtn} onPress={() => { tap(); onChange(+(value + step).toFixed(1)); }}>
        <Icon name="add" size={18} />
      </Pressable>
    </View>
  );
}

export default function Workout() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const { day: dayParam } = useLocalSearchParams<{ day: string }>();
  const { data: plan, isLoading, error, refetch } = usePlan();
  const day = plan?.days.find((d) => d.index === Number(dayParam));

  const [exs, setExs] = useState<ExState[] | null>(null);
  const [startedAt] = useState(Date.now());
  const [nowTs, setNowTs] = useState(Date.now());
  const [restEnd, setRestEnd] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const [summary, setSummary] = useState<any>(null);
  const restDone = useRef(false);

  useEffect(() => {
    if (day && !exs)
      setExs(
        day.exercises.map((e) => ({
          exercise_id: e.exercise_id,
          name: e.name,
          target: `${e.sets} × ${e.reps}`,
          rest: e.rest_sec,
          rpeTarget: e.rpe_target,
          rpe: e.rpe_target,
          sets: Array.from({ length: e.sets }, () => ({ reps: parseInt(e.reps, 10) || 10, weight: 0, completed: false })),
        })),
      );
  }, [day, exs]);

  useEffect(() => {
    const t = setInterval(() => setNowTs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Android hardware back asks before discarding logged sets.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (summary) return false;
      setConfirmExit(true);
      return true;
    });
    return () => sub.remove();
  }, [summary]);

  const restLeft = restEnd ? Math.max(0, Math.round((restEnd - nowTs) / 1000)) : 0;
  useEffect(() => {
    if (restEnd && restLeft === 0 && !restDone.current) {
      restDone.current = true;
      buzz();
      setRestEnd(null);
      toast.show("Rest over — next set when ready", "success");
    }
  }, [restLeft, restEnd, toast]);

  const totals = useMemo(() => {
    const all = exs?.flatMap((e) => e.sets) ?? [];
    return { done: all.filter((x) => x.completed).length, total: all.length };
  }, [exs]);

  if (isLoading || (day && !exs)) return <Loading />;
  if (error || !day || !exs) return <ErrorState message="Unable to load this workout" onRetry={refetch} />;

  const update = (ei: number, si: number, patch: Partial<SetState>) =>
    setExs((prev) => prev!.map((e, i) => (i !== ei ? e : { ...e, sets: e.sets.map((st, j) => (j !== si ? st : { ...st, ...patch })) })));

  const toggleSet = (ei: number, si: number) => {
    const st = exs[ei].sets[si];
    update(ei, si, { completed: !st.completed });
    if (!st.completed) {
      buzz();
      // carry weight/reps forward to the next set
      if (si + 1 < exs[ei].sets.length && !exs[ei].sets[si + 1].completed) update(ei, si + 1, { weight: st.weight, reps: st.reps });
      restDone.current = false;
      setRestEnd(Date.now() + exs[ei].rest * 1000);
    }
  };

  const finish = async () => {
    if (totals.done === 0) return toast.show("Complete at least one set first", "error");
    setSaving(true);
    try {
      const res = await api("/workouts", {
        method: "POST",
        body: {
          plan_day_index: day.index,
          title: day.title,
          duration_sec: Math.round((Date.now() - startedAt) / 1000),
          exercises: exs.map((e) => ({ exercise_id: e.exercise_id, name: e.name, sets: e.sets.map((st) => ({ ...st, rpe: st.completed ? e.rpe : null })) })),
        },
      });
      buzz();
      qc.invalidateQueries({ queryKey: ["plan"] });
      qc.invalidateQueries({ queryKey: ["progress"] });
      setSummary(res);
    } catch (e: any) {
      toast.show(e.message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={s.root}>
      <Stack.Screen options={{ gestureEnabled: false }} />
      <Header title={day.title} subtitle={`${totals.done}/${totals.total} sets done`} onBack={() => setConfirmExit(true)} />
      <View style={s.timerRow}>
        <View>
          <Text style={s.timerLabel}>ELAPSED</Text>
          <Text style={s.timer} testID="workout-elapsed-timer">{formatDuration(Math.round((nowTs - startedAt) / 1000))}</Text>
        </View>
        <View style={s.progressTrack}>
          <View style={[s.progressFill, { width: `${(totals.done / Math.max(1, totals.total)) * 100}%` }]} />
        </View>
      </View>
      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        {exs.map((e, ei) => {
          const allDone = e.sets.every((x) => x.completed);
          return (
            <View key={e.exercise_id} style={[s.exCard, allDone && s.exDone]} testID={`workout-exercise-${ei}`}>
              <Pressable style={s.exHead} onPress={() => router.push(`/exercise/${e.exercise_id}`)} testID={`workout-exercise-info-${ei}`}>
                <View style={s.flex}>
                  <Text style={s.exName}>{e.name}</Text>
                  <Text style={s.exMeta}>
                    Target {e.target} · rest {e.rest}s · RPE {e.rpeTarget}
                  </Text>
                </View>
                <Icon name={allDone ? "checkmark-circle" : "information-circle-outline"} size={22} color={allDone ? colors.brandPrimary : colors.muted} />
              </Pressable>
              {e.sets.map((st, si) => (
                <View key={si} style={[s.setRow, st.completed && s.setRowDone]} testID={`workout-set-${ei}-${si}`}>
                  <Text style={s.setNum}>{si + 1}</Text>
                  <Stepper value={st.weight} step={2.5} unit="kg" onChange={(v) => update(ei, si, { weight: v })} testID={`workout-weight-${ei}-${si}`} />
                  <Stepper value={st.reps} step={1} unit="reps" onChange={(v) => update(ei, si, { reps: v })} testID={`workout-reps-${ei}-${si}`} />
                  <Pressable testID={`workout-complete-set-${ei}-${si}`} onPress={() => toggleSet(ei, si)} style={[s.check, st.completed && s.checkOn]}>
                    <Icon name="checkmark" size={22} color={st.completed ? colors.onBrandPrimary : colors.muted} />
                  </Pressable>
                </View>
              ))}
              <View style={s.rpeRow}>
                <Text style={s.rpeLabel}>How hard? RPE</Text>
                {[6, 7, 8, 9, 10].map((r) => (
                  <Pressable
                    key={r}
                    testID={`workout-rpe-${ei}-${r}`}
                    onPress={() => {
                      tap();
                      setExs((p) => p!.map((x, i) => (i === ei ? { ...x, rpe: r } : x)));
                    }}
                    style={[s.rpeBtn, e.rpe === r && s.rpeOn]}
                  >
                    <Text style={[s.rpeText, e.rpe === r && s.rpeTextOn]}>{r}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          );
        })}
        <Text style={s.hint}>Tip: weight is total load per rep (use 0 for bodyweight). RPE 8 ≈ two reps left in the tank.</Text>
      </ScrollView>

      <View style={[s.bottom, { paddingBottom: insets.bottom + spacing.md }]}>
        {restEnd ? (
          <View style={s.restBar} testID="workout-rest-timer">
            <View style={s.flex}>
              <Text style={s.timerLabel}>REST</Text>
              <Text style={s.restNum}>{formatDuration(restLeft)}</Text>
            </View>
            <Pressable style={s.restBtn} onPress={() => { tap(); setRestEnd((r) => (r ? r + 15000 : r)); }} testID="workout-rest-add-button">
              <Text style={s.restBtnText}>+15s</Text>
            </Pressable>
            <Pressable style={s.restBtn} onPress={() => { tap(); restDone.current = true; setRestEnd(null); }} testID="workout-rest-skip-button">
              <Text style={s.restBtnText}>Skip</Text>
            </Pressable>
          </View>
        ) : null}
        <Button title="Finish workout" icon="flag" onPress={finish} loading={saving} disabled={totals.done === 0} testID="workout-finish-button" />
      </View>

      <Modal visible={confirmExit} transparent animationType="fade" onRequestClose={() => setConfirmExit(false)}>
        <View style={s.backdrop}>
          <View style={[s.sheet, { paddingBottom: insets.bottom + spacing.lg }]} testID="workout-exit-sheet">
            <Text style={s.sheetTitle}>Leave this workout?</Text>
            <Text style={s.sheetBody}>Your logged sets won&apos;t be saved unless you finish the workout.</Text>
            <Button title="Keep training" onPress={() => setConfirmExit(false)} testID="workout-exit-cancel-button" />
            <Button title="Discard and leave" variant="ghost" onPress={() => { setConfirmExit(false); router.back(); }} testID="workout-exit-confirm-button" />
          </View>
        </View>
      </Modal>

      <Modal visible={!!summary} transparent animationType="fade">
        <View style={s.backdrop}>
          <View style={[s.sheet, { paddingBottom: insets.bottom + spacing.lg }]} testID="workout-summary-sheet">
            <View style={s.trophy}>
              <Icon name="trophy" size={32} color={colors.onBrandPrimary} />
            </View>
            <Text style={s.sheetTitle}>Session complete</Text>
            <Text style={s.sheetBody}>That&apos;s another rep for future you. Here&apos;s what you did:</Text>
            <View style={s.sumRow}>
              {[
                ["Time", formatDuration(summary?.duration_sec ?? 0)],
                ["Sets", summary?.total_sets],
                ["Reps", summary?.total_reps],
                ["Volume", `${Math.round(summary?.volume ?? 0)}kg`],
              ].map(([k, v]) => (
                <View key={String(k)} style={s.sumItem}>
                  <Text style={s.sumVal}>{v}</Text>
                  <Text style={s.sumKey}>{k}</Text>
                </View>
              ))}
            </View>
            <Button title="Done" onPress={() => { setSummary(null); router.dismissTo("/(tabs)"); }} testID="workout-summary-done-button" />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  flex: { flex: 1 },
  timerRow: { flexDirection: "row", alignItems: "center", gap: spacing.lg, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: c.surfaceSecondary },
  timerLabel: { color: c.muted, fontSize: 11, letterSpacing: 1.5 },
  timer: { color: c.onSurface, fontSize: 32, fontWeight: "500", fontVariant: ["tabular-nums"] },
  progressTrack: { flex: 1, height: 6, borderRadius: radius.pill, backgroundColor: c.surfaceTertiary, overflow: "hidden" },
  progressFill: { height: 6, backgroundColor: c.brandPrimary },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  exCard: { backgroundColor: c.surfaceSecondary, borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, padding: spacing.md, gap: spacing.sm },
  exDone: { borderColor: c.brandPrimary },
  exHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.xs, minHeight: 44 },
  exName: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  exMeta: { color: c.muted, fontSize: font.sm, marginTop: 2 },
  setRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.sm, borderRadius: radius.md, backgroundColor: c.surfaceTertiary, borderLeftWidth: 3, borderLeftColor: "transparent" },
  setRowDone: { borderLeftColor: c.brandPrimary, opacity: 0.85 },
  setNum: { color: c.muted, fontSize: font.lg, width: 16, textAlign: "center" },
  stepper: { flex: 1, flexDirection: "row", alignItems: "center", backgroundColor: c.surface, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, height: 48 },
  stepBtn: { width: 40, height: 48, alignItems: "center", justifyContent: "center" },
  stepVal: { flex: 1, alignItems: "center" },
  stepNum: { color: c.onSurface, fontSize: font.lg, fontWeight: "500", fontVariant: ["tabular-nums"] },
  stepUnit: { color: c.muted, fontSize: 10 },
  check: { width: 48, height: 48, borderRadius: radius.md, borderWidth: 1.5, borderColor: c.border, alignItems: "center", justifyContent: "center" },
  checkOn: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  rpeRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing.xs },
  rpeLabel: { color: c.muted, fontSize: font.sm, flex: 1 },
  rpeBtn: { width: 44, height: 44, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" },
  rpeOn: { backgroundColor: c.brandTertiary, borderColor: c.brandTertiary },
  rpeText: { color: c.onSurface, fontSize: font.base },
  rpeTextOn: { color: c.onBrandTertiary, fontWeight: "500" },
  hint: { color: c.muted, fontSize: font.sm, lineHeight: 18, textAlign: "center", paddingHorizontal: spacing.lg },
  bottom: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.md, backgroundColor: c.glass, borderTopWidth: 1, borderTopColor: c.border },
  restBar: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: c.surfaceTertiary, borderWidth: 1, borderColor: c.brandPrimary },
  restNum: { color: c.brandPrimary, fontSize: 36, fontWeight: "500", fontVariant: ["tabular-nums"] },
  restBtn: { minWidth: 64, height: 48, borderRadius: radius.md, backgroundColor: c.surface, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: c.border },
  restBtnText: { color: c.onSurface, fontSize: font.base, fontWeight: "500" },
  backdrop: { flex: 1, backgroundColor: c.backdrop, justifyContent: "flex-end" },
  sheet: { backgroundColor: c.surfaceSecondary, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: spacing.xl, gap: spacing.md },
  sheetTitle: { color: c.onSurface, fontSize: font.xxl, fontWeight: "500" },
  sheetBody: { color: c.muted, fontSize: font.base, lineHeight: 21 },
  trophy: { width: 64, height: 64, borderRadius: radius.pill, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  sumRow: { flexDirection: "row", gap: spacing.sm, marginVertical: spacing.sm },
  sumItem: { flex: 1, padding: spacing.md, borderRadius: radius.md, backgroundColor: c.surfaceTertiary, alignItems: "center" },
  sumVal: { color: c.brandPrimary, fontSize: font.xl, fontWeight: "500" },
  sumKey: { color: c.muted, fontSize: font.sm },
}));
