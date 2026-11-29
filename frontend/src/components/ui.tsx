import Ionicons from "@react-native-vector-icons/ionicons";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { ComponentProps, createContext, ReactNode, useCallback, useContext, useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleProp,
  Text,
  TextInput,
  TextInputProps,
  View,
  ViewStyle,
} from "react-native";
import Animated, { FadeInUp, FadeOutUp } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

export type IconName = ComponentProps<typeof Ionicons>["name"];

export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color?: string }) {
  const { colors } = useTheme();
  return <Ionicons name={name} size={size} color={color ?? colors.onSurface} />;
}

export function tap() {
  if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
}
export function buzz() {
  if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

type BtnVariant = "primary" | "secondary" | "ghost" | "peach";

export function Button({
  title,
  onPress,
  variant = "primary",
  loading,
  disabled,
  icon,
  testID,
  style,
  small,
}: {
  title: string;
  onPress?: () => void;
  variant?: BtnVariant;
  loading?: boolean;
  disabled?: boolean;
  icon?: IconName;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const bg = { primary: colors.brandPrimary, secondary: colors.surfaceTertiary, ghost: "transparent", peach: colors.brandTertiary }[variant];
  const fg = { primary: colors.onBrandPrimary, secondary: colors.onSurfaceTertiary, ghost: colors.brandPrimary, peach: colors.onBrandTertiary }[variant];
  return (
    <Pressable
      testID={testID}
      disabled={disabled || loading}
      onPress={() => {
        tap();
        onPress?.();
      }}
      style={({ pressed }) => [
        s.btn,
        small && s.btnSmall,
        { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
        variant === "ghost" && s.btnGhost,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={small ? 16 : 18} color={fg} /> : null}
          <Text style={[s.btnText, small && s.btnTextSmall, { color: fg }]}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

export function Card({ children, style, testID }: { children: ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  const s = useStyles();
  return (
    <View testID={testID} style={[s.card, style]}>
      {children}
    </View>
  );
}

export function Header({ title, subtitle, back = true, right, onBack }: { title: string; subtitle?: string; back?: boolean; right?: ReactNode; onBack?: () => void }) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  return (
    <View style={[s.header, { paddingTop: insets.top + spacing.sm }]}>
      {back ? (
        <Pressable
          testID="header-back-button"
          hitSlop={8}
          style={s.iconBtn}
          onPress={() => (onBack ? onBack() : router.canGoBack() ? router.back() : router.replace("/"))}
        >
          <Icon name="chevron-back" size={22} />
        </Pressable>
      ) : null}
      <View style={s.flex}>
        <Text style={s.headerTitle} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={s.headerSub} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
    </View>
  );
}

export function Field({ label, error, ...props }: TextInputProps & { label: string; error?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [focus, setFocus] = useState(false);
  return (
    <View style={s.fieldWrap}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.muted}
        selectionColor={colors.brandPrimary}
        {...props}
        onFocus={(e) => {
          setFocus(true);
          props.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocus(false);
          props.onBlur?.(e);
        }}
        style={[s.input, props.multiline && s.inputMulti, focus && s.inputFocus, props.style]}
      />
      {error ? <Text style={s.errText}>{error}</Text> : null}
    </View>
  );
}

export function OptionCard({
  label,
  description,
  icon,
  selected,
  onPress,
  testID,
  multi,
}: {
  label: string;
  description?: string;
  icon?: IconName;
  selected: boolean;
  onPress: () => void;
  testID?: string;
  multi?: boolean;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [s.option, selected && s.optionSelected, pressed && { opacity: 0.9 }]}
    >
      {icon ? (
        <View style={[s.optionIcon, selected && { backgroundColor: colors.brandPrimary }]}>
          <Icon name={icon} size={20} color={selected ? colors.onBrandPrimary : colors.brandPrimary} />
        </View>
      ) : null}
      <View style={s.flex}>
        <Text style={s.optionLabel}>{label}</Text>
        {description ? <Text style={s.optionDesc}>{description}</Text> : null}
      </View>
      <Icon
        name={selected ? (multi ? "checkbox" : "checkmark-circle") : multi ? "square-outline" : "ellipse-outline"}
        size={22}
        color={selected ? colors.brandPrimary : colors.muted}
      />
    </Pressable>
  );
}

export function Chip({ label, selected, onPress, testID }: { label: string; selected?: boolean; onPress?: () => void; testID?: string }) {
  const s = useStyles();
  return (
    <Pressable
      testID={testID}
      onPress={() => {
        tap();
        onPress?.();
      }}
      style={[s.chip, selected && s.chipSelected]}
    >
      <Text style={[s.chipText, selected && s.chipTextSelected]}>{label}</Text>
    </Pressable>
  );
}

export function Tag({ label, tone = "sage" }: { label: string; tone?: "sage" | "peach" | "neutral" }) {
  const s = useStyles();
  const { colors } = useTheme();
  const bg = tone === "sage" ? colors.brandPrimarySoft : tone === "peach" ? colors.brandTertiarySoft : colors.surfaceTertiary;
  const fg = tone === "sage" ? colors.brandPrimary : tone === "peach" ? colors.brandTertiary : colors.onSurfaceTertiary;
  return (
    <View style={[s.tag, { backgroundColor: bg }]}>
      <Text style={[s.tagText, { color: fg }]}>{label}</Text>
    </View>
  );
}

export function Scale({ value, onChange, testIDPrefix, low, high }: { value: number; onChange: (v: number) => void; testIDPrefix: string; low: string; high: string }) {
  const s = useStyles();
  return (
    <View style={s.fieldWrap}>
      <View style={s.scaleRow}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable
            key={n}
            testID={`${testIDPrefix}-${n}`}
            onPress={() => {
              tap();
              onChange(n);
            }}
            style={[s.scaleBtn, value === n && s.scaleBtnOn]}
          >
            <Text style={[s.scaleText, value === n && s.scaleTextOn]}>{n}</Text>
          </Pressable>
        ))}
      </View>
      <View style={s.scaleLabels}>
        <Text style={s.caption}>{low}</Text>
        <Text style={s.caption}>{high}</Text>
      </View>
    </View>
  );
}

export function Loading({ label }: { label?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.center} testID="loading-state">
      <ActivityIndicator color={colors.brandPrimary} size="large" />
      {label ? <Text style={s.caption}>{label}</Text> : null}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.center} testID="error-state">
      <Icon name="cloud-offline-outline" size={40} color={colors.brandTertiary} />
      <Text style={s.emptyTitle}>{message}</Text>
      <Button title="Try again" variant="secondary" onPress={onRetry} testID="error-retry-button" small />
    </View>
  );
}

export function SectionTitle({ title, action, onAction, testID }: { title: string; action?: string; onAction?: () => void; testID?: string }) {
  const s = useStyles();
  return (
    <View style={s.sectionRow}>
      <Text style={s.sectionTitle}>{title}</Text>
      {action ? (
        <Pressable onPress={onAction} hitSlop={8} testID={testID}>
          <Text style={s.sectionAction}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function ListRow({ icon, label, sub, onPress, testID, tone }: { icon: IconName; label: string; sub?: string; onPress: () => void; testID?: string; tone?: "danger" }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable testID={testID} onPress={onPress} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
      <View style={s.rowIcon}>
        <Icon name={icon} size={18} color={tone === "danger" ? colors.error : colors.brandPrimary} />
      </View>
      <View style={s.flex}>
        <Text style={[s.rowLabel, tone === "danger" && { color: colors.error }]}>{label}</Text>
        {sub ? <Text style={s.caption}>{sub}</Text> : null}
      </View>
      <Icon name="chevron-forward" size={18} color={colors.muted} />
    </Pressable>
  );
}

export function HScroll({ children }: { children: ReactNode }) {
  const s = useStyles();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.hscroll} contentContainerStyle={s.hscrollContent}>
      {children}
    </ScrollView>
  );
}

// ---------- Toast ----------
type ToastKind = "success" | "error" | "info";
const ToastCtx = createContext<{ show: (msg: string, kind?: ToastKind) => void }>({ show: () => {} });
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<{ id: number; msg: string; kind: ToastKind } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((msg: string, kind: ToastKind = "info") => {
    if (timer.current) clearTimeout(timer.current);
    setToast({ id: Date.now(), msg, kind });
    timer.current = setTimeout(() => setToast(null), 3000);
  }, []);
  const iconName: IconName = toast?.kind === "success" ? "checkmark-circle" : toast?.kind === "error" ? "alert-circle" : "information-circle";
  const iconColor = toast?.kind === "error" ? colors.error : toast?.kind === "success" ? colors.brandPrimary : colors.brandSecondary;
  return (
    <ToastCtx.Provider value={{ show }}>
      <View style={s.flex}>
        {children}
        {toast ? (
          <Animated.View key={toast.id} entering={FadeInUp} exiting={FadeOutUp} pointerEvents="none" style={[s.toast, { top: insets.top + spacing.sm }]} testID="toast-message">
            <Icon name={iconName} size={20} color={iconColor} />
            <Text style={s.toastText}>{toast.msg}</Text>
          </Animated.View>
        ) : null}
      </View>
    </ToastCtx.Provider>
  );
}

const useStyles = makeStyles((c) => ({
  flex: { flex: 1 },
  btn: {
    minHeight: 52,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.xl,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
  },
  btnSmall: { minHeight: 40, paddingHorizontal: spacing.lg },
  btnGhost: { borderWidth: 1, borderColor: c.border },
  btnText: { fontSize: font.lg, fontWeight: "500" },
  btnTextSmall: { fontSize: font.base },
  card: { backgroundColor: c.surfaceSecondary, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: c.border },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    backgroundColor: c.surface,
    borderBottomWidth: 1,
    borderBottomColor: c.divider,
  },
  iconBtn: { width: 44, height: 44, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: c.surfaceSecondary },
  headerTitle: { color: c.onSurface, fontSize: font.xl, fontWeight: "500" },
  headerSub: { color: c.muted, fontSize: font.sm, marginTop: 2 },
  fieldWrap: { gap: spacing.xs },
  label: { color: c.muted, fontSize: font.sm, letterSpacing: 0.5, textTransform: "uppercase" },
  input: {
    minHeight: 52,
    borderRadius: radius.md,
    backgroundColor: c.surfaceSecondary,
    borderWidth: 1,
    borderColor: c.border,
    paddingHorizontal: spacing.lg,
    color: c.onSurface,
    fontSize: font.lg,
  },
  inputMulti: { minHeight: 96, paddingTop: spacing.md, textAlignVertical: "top" },
  inputFocus: { borderColor: c.borderStrong },
  errText: { color: c.error, fontSize: font.sm },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: c.surfaceSecondary,
    borderWidth: 1.5,
    borderColor: c.border,
    minHeight: 64,
  },
  optionSelected: { borderColor: c.brandPrimary, backgroundColor: c.brandPrimarySoft },
  optionIcon: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
  optionLabel: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  optionDesc: { color: c.muted, fontSize: font.base, marginTop: 2, lineHeight: 20 },
  chip: {
    height: 36,
    flexShrink: 0,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    backgroundColor: c.surfaceSecondary,
    borderWidth: 1,
    borderColor: c.border,
    justifyContent: "center",
  },
  chipSelected: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  chipText: { color: c.onSurface, fontSize: font.base },
  chipTextSelected: { color: c.onBrandPrimary },
  tag: { paddingHorizontal: spacing.sm + 2, paddingVertical: spacing.xs, borderRadius: radius.pill, alignSelf: "flex-start" },
  tagText: { fontSize: font.sm, fontWeight: "500" },
  scaleRow: { flexDirection: "row", gap: spacing.sm },
  scaleBtn: {
    flex: 1,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: c.surfaceSecondary,
    borderWidth: 1,
    borderColor: c.border,
    alignItems: "center",
    justifyContent: "center",
  },
  scaleBtnOn: { backgroundColor: c.brandPrimary, borderColor: c.brandPrimary },
  scaleText: { color: c.onSurface, fontSize: font.lg },
  scaleTextOn: { color: c.onBrandPrimary, fontWeight: "500" },
  scaleLabels: { flexDirection: "row", justifyContent: "space-between" },
  caption: { color: c.muted, fontSize: font.sm },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.md, padding: spacing.xl, backgroundColor: c.surface },
  emptyTitle: { color: c.onSurface, fontSize: font.lg, textAlign: "center" },
  sectionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.md },
  sectionTitle: { color: c.onSurface, fontSize: font.xl, fontWeight: "500" },
  sectionAction: { color: c.brandPrimary, fontSize: font.base },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md, paddingHorizontal: spacing.lg, minHeight: 56 },
  rowIcon: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: c.brandPrimarySoft, alignItems: "center", justifyContent: "center" },
  rowLabel: { color: c.onSurface, fontSize: font.lg },
  hscroll: { flexGrow: 0, flexShrink: 0, height: 56 },
  hscrollContent: { gap: spacing.sm, paddingHorizontal: spacing.lg, alignItems: "center" },
  toast: {
    position: "absolute",
    left: spacing.lg,
    right: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: c.surfaceTertiary,
    borderWidth: 1,
    borderColor: c.border,
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  toastText: { color: c.onSurface, fontSize: font.base, flex: 1 },
}));
