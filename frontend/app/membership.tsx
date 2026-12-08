import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Linking, Platform, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { JourneyProgress } from "@/src/components/JourneyProgress";
import { Button, Card, ErrorState, Header, Icon, Loading, Tag, useToast } from "@/src/components/ui";
import { fmtDate, fmtDateTime, refreshMembership, startCheckout, useBillingPlans, useMembership, useOffer } from "@/src/membership";
import { font, makeStyles, radius, spacing, useTheme } from "@/src/theme";

type PlanId = "monthly" | "annual";

function confirmCancel(msg: string, onOk: () => void) {
  if (Platform.OS === "web") {
    if (window.confirm(`Cancel SELF Pro?\n\n${msg}`)) onOk();
    return;
  }
  Alert.alert("Cancel SELF Pro?", msg, [{ text: "Keep SELF Pro", style: "cancel" }, { text: "Cancel subscription", style: "destructive", onPress: onOk }]);
}

const STATUS_LABEL: Record<string, string> = {
  authenticated: "Starting", active: "Active", pending: "Payment retrying", halted: "Payment failed",
  cancelled: "Cancelled", completed: "Completed", expired: "Expired",
};

function Feature({ text, on }: { text: string; on?: boolean }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.feature}>
      <Icon name={on ? "checkmark-circle" : "checkmark"} size={18} color={on ? colors.brandPrimary : colors.muted} />
      <Text style={s.featureText}>{text}</Text>
    </View>
  );
}

export default function MembershipScreen() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const m = useMembership();
  const { user } = useAuth();
  const plans = useBillingPlans();
  const offer = useOffer();
  const [choice, setChoice] = useState<PlanId>("annual");
  const [busy, setBusy] = useState(false);

  if (m.isLoading || plans.isLoading || offer.isLoading) return <View style={s.root}><Header title="Membership" /><Loading /></View>;
  if (!m.data || !plans.data) return <View style={s.root}><Header title="Membership" /><ErrorState message="Unable to load membership" onRetry={() => { m.refetch(); plans.refetch(); offer.refetch(); }} /></View>;

  const me = m.data;
  const cfg = plans.data;
  const byId = Object.fromEntries(cfg.plans.map((p) => [p.id, p]));
  const paying = me.source === "subscription";
  const canBuy = !paying || me.cancel_at_cycle_end;
  const selected = byId[choice];
  const saving = byId.monthly && byId.annual ? Math.round((byId.monthly.amount * 12 - byId.annual.amount) / 100) : 0;
  const trial = !!offer.data?.trial_eligible;
  const firstCharge = offer.data?.plans.find((p) => p.id === choice)?.first_charge_at;
  const trialLabel = offer.data && offer.data.trial_hours < 168 ? `${Math.round(offer.data.trial_hours * 60)}-minute QA trial` : "7-day free trial";
  const NAME: Record<PlanId, string> = { monthly: "MONTHLY MEMBERSHIP", annual: "ANNUAL MEMBERSHIP" };

  const upgrade = async () => {
    if (Platform.OS !== "web") {
      Linking.openURL(`${process.env.EXPO_PUBLIC_BACKEND_URL}/membership`);
      return;
    }
    setBusy(true);
    try {
      const r = await startCheckout(choice, colors.brandPrimary, (msg) => toast.show(msg, "error"));
      if (r === "verified") {
        await refreshMembership();
        toast.show(trial ? "Your free trial has started — everything is unlocked" : "Welcome to SELF Pro — everything is unlocked", "success");
        router.replace("/");
      }
    } catch (e: any) {
      toast.show(e.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const cancel = () =>
    confirmCancel(
      me.in_trial
        ? `Your free trial stays on until ${fmtDateTime(me.trial_ends_at)}. You won't be charged.`
        : `You'll keep SELF Pro until the end of your paid period${me.renews_at ? ` (${fmtDate(me.renews_at)})` : ""}. You won't be charged again.`,
      async () => {
        setBusy(true);
        try {
          await api("/billing/cancel", { method: "POST" });
          await refreshMembership();
          toast.show("Subscription cancelled. You won't be charged.", "success");
        } catch (e: any) {
          toast.show(e.message, "error");
        } finally {
          setBusy(false);
        }
      },
    );

  const current = me.is_pro
    ? me.source === "subscription"
      ? `${byId[me.plan ?? "monthly"]?.name ?? "SELF Pro"}${me.in_trial ? " · free trial" : ""}`
      : me.source === "complimentary" ? (me.grant?.reason === "7-day free trial" ? "SELF Pro · 7-day free trial" : "SELF Pro · Complimentary") : "SELF Pro · Team access"
    : "No active plan";

  return (
    <View style={s.root}>
      <Header title={me.is_pro ? "Membership" : "Choose your membership"} subtitle="SELF Pro" />
      <ScrollView
        contentContainerStyle={[s.content, { paddingBottom: insets.bottom + spacing.xl }]}
        refreshControl={<RefreshControl refreshing={m.isRefetching} onRefresh={() => { m.refetch(); offer.refetch(); }} tintColor={colors.brandPrimary} />}
      >
        {!me.is_pro && user?.onboarded ? <JourneyProgress current={4} /> : null}
        {cfg.mode === "test" ? (
          <View style={s.testBanner} testID="membership-test-banner">
            <Icon name="flask-outline" size={16} color={colors.onBrandTertiary} />
            <Text style={s.testText}>Test mode, no real money. Use card 4718 6091 0820 4366, any future expiry and any CVV. Tick Save card → Skip OTP → Pay on bank&apos;s page → Success.</Text>
          </View>
        ) : null}

        <Card testID="membership-current">
          <Text style={s.label}>YOUR PLAN</Text>
          <Text style={s.current} testID="membership-current-plan">{current}</Text>
          <View style={s.tags}>
            <Tag label={me.is_pro ? "Pro features unlocked" : "Pro features locked"} tone={me.is_pro ? "sage" : "neutral"} />
            {me.status ? <Tag label={STATUS_LABEL[me.status] ?? me.status} tone={me.status === "pending" ? "peach" : "sage"} /> : null}
          </View>
          {paying && !me.cancel_at_cycle_end && me.in_trial ? <Text style={s.info} testID="membership-trial-status">Free trial until {fmtDateTime(me.trial_ends_at)}. Your first charge of {byId[me.plan!]?.price_label} is on {fmtDate(me.renews_at)}, then it renews every {byId[me.plan!]?.per}. Cancel before then and you won&apos;t be charged.</Text> : null}
          {paying && me.first_charge_pending ? <Text style={s.info} testID="membership-first-charge-pending">Your free trial has ended. Your first payment of {byId[me.plan!]?.price_label} is being processed by Razorpay. SELF Pro stays on meanwhile.</Text> : null}
          {paying && !me.cancel_at_cycle_end && !me.in_trial && !me.first_charge_pending && me.renews_at ? <Text style={s.info} testID="membership-renews">Renews on {fmtDate(me.renews_at)} · {selected && byId[me.plan!]?.billing}</Text> : null}
          {paying && me.cancel_at_cycle_end ? <Text style={s.info} testID="membership-ends">Cancelled. SELF Pro stays on until {me.in_trial ? fmtDateTime(me.ends_at) : fmtDate(me.ends_at)}, then Pro features lock (your data is kept). You won&apos;t be charged.</Text> : null}
          {me.status === "pending" ? <Text style={s.warn}>Your last renewal payment failed. Razorpay is retrying it; SELF Pro stays on meanwhile. Check your payment method in the Razorpay email.</Text> : null}
          {me.source === "complimentary" && !paying ? <Text style={s.info} testID="membership-grant">{me.grant?.reason === "7-day free trial" ? "Free trial" : "Complimentary SELF Pro"} until {new Date(me.ends_at!).toLocaleString()}. You won&apos;t be charged; after that Pro features lock unless you choose a plan. Your data is kept.</Text> : null}
          {!me.is_pro && me.last_status && ["halted", "expired", "completed", "cancelled"].includes(me.last_status) ? <Text style={s.info}>Your previous subscription has ended. Your history and data are safe.</Text> : null}
          {paying && !me.cancel_at_cycle_end ? <Button title="Cancel subscription" variant="ghost" small icon="close-circle-outline" onPress={cancel} loading={busy} testID="membership-cancel-button" style={s.manage} /> : null}
        </Card>

        {canBuy ? (
          <>
            <Text style={s.group}>CHOOSE YOUR MEMBERSHIP</Text>
            {trial ? (
              <View style={s.trialBox} testID="membership-trial-offer">
                <Icon name="gift-outline" size={20} color={colors.brandPrimary} />
                <View style={s.flex}>
                  <Text style={s.trialTitle}>{offer.data?.trial_shortened_for_qa ? trialLabel : "Your first 7 days are free"}</Text>
                  <Text style={s.caption}>Both memberships start with a {trialLabel}. One free trial per person.</Text>
                </View>
              </View>
            ) : null}
            {(["monthly", "annual"] as PlanId[]).map((id) => {
              const p = byId[id];
              if (!p) return null;
              const on = choice === id;
              return (
                <Pressable key={id} onPress={() => setChoice(id)} style={[s.plan, on && s.planOn]} testID={`membership-plan-${id}`} accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on}>
                  <View style={[s.radio, on && s.radioOn]}>{on ? <View style={s.radioDot} /> : null}</View>
                  <View style={s.flex}>
                    <View style={s.planHead}>
                      <Text style={s.planName}>{NAME[id]}</Text>
                      {id === "annual" ? <View style={s.best}><Text style={s.bestText}>BEST VALUE</Text></View> : null}
                    </View>
                    <Text style={s.planPrice}>{p.price_label}<Text style={s.per}> per {p.per}</Text></Text>
                    <Text style={s.caption}>{trial ? `${offer.data?.trial_shortened_for_qa ? trialLabel.replace(" QA trial", " free") : "7 days free"}, then ` : ""}{p.billing.toLowerCase().replace(/^billed/, trial ? "billed" : "Billed")}{id === "annual" && saving > 0 ? ` · save ₹${saving.toLocaleString("en-IN")} vs monthly` : ""}</Text>
                  </View>
                </Pressable>
              );
            })}
            <Card testID="membership-trial-terms">
              <Text style={s.cardTitle}>How it works</Text>
              {(trial
                ? [
                    offer.data?.trial_shortened_for_qa ? `This ${trialLabel} is free. Everything in SELF Pro unlocks straight away.` : "The first seven days are free. Everything in SELF Pro unlocks straight away.",
                    `After the trial, ${selected?.price_label} is charged on ${fmtDateTime(firstCharge)}.`,
                    `It then renews automatically every ${selected?.per} until you cancel.`,
                    "Cancel any time before the trial ends and you won't be charged anything.",
                    "To set up automatic payments, Razorpay may take a ₹5 verification payment that is refunded automatically.",
                  ]
                : [
                    `${selected?.price_label} is charged today (${fmtDate(firstCharge)}). You've already used your free trial.`,
                    `It renews automatically every ${selected?.per} until you cancel.`,
                    "Cancel any time; you keep SELF Pro until the end of the period you paid for.",
                  ]
              ).map((t) => (
                <View key={t} style={s.feature}>
                  <Icon name="checkmark-circle" size={18} color={colors.brandPrimary} />
                  <Text style={s.featureText}>{t}</Text>
                </View>
              ))}
            </Card>
          </>
        ) : null}

        <Card testID="membership-pro-features">
          <Text style={s.cardTitle}>SELF Pro includes</Text>
          {cfg.pro_features.map((f) => <Feature key={f} text={f} on />)}
        </Card>

        {cfg.starter_features.length ? <Card testID="membership-starter-features">
          <Text style={s.cardTitle}>SELF Starter · Free</Text>
          {cfg.starter_features.map((f) => <Feature key={f} text={f} />)}
        </Card> : null}

        <Card testID="membership-terms">
          <Text style={s.cardTitle}>Billing & cancellation</Text>
          {cfg.terms.map((t) => (
            <Text key={t} style={s.term}>• {t}</Text>
          ))}
          <Text style={s.term}>• Payments are processed securely by Razorpay. Project SELF never sees or stores your card details.</Text>
        </Card>

        {canBuy ? (
          <View style={s.cta}>
            {cfg.checkout_available ? (
              <>
                <Button
                  title={Platform.OS === "web" ? (trial ? (offer.data?.trial_shortened_for_qa ? `Start my ${trialLabel}` : "Start my 7-day free trial") : `Subscribe · ${selected?.price_label}/${selected?.per}`) : "Continue on the web"}
                  icon={Platform.OS === "web" ? "lock-closed-outline" : "open-outline"}
                  onPress={upgrade}
                  loading={busy}
                  testID="membership-upgrade-button"
                />
                <Text style={s.consent} testID="membership-consent">
                  {Platform.OS === "web"
                    ? trial
                      ? `By starting your trial you authorise ${selected?.price_label} on ${fmtDateTime(firstCharge)} and every ${selected?.per} after that until you cancel. Razorpay's checkout shows ₹5: a card-setup check that is refunded automatically, not a charge for the trial.`
                      : `By subscribing you agree to be charged ${selected?.price_label} now and every ${selected?.per} until you cancel.`
                    : "Memberships are purchased on the Project SELF web app. Your membership then unlocks here automatically."}
                </Text>
              </>
            ) : (
              <Text style={s.consent} testID="membership-unavailable">{cfg.unavailable_reason} Please check back soon.</Text>
            )}
          </View>
        ) : null}

        {me.payments.length ? (
          <Card testID="membership-history">
            <Text style={s.cardTitle}>Payment history</Text>
            {me.payments.map((p) => (
              <View key={p.id} style={s.payRow}>
                <View style={s.flex}>
                  <Text style={s.featureText}>{p.plan === "annual" ? "SELF Pro Annual" : "SELF Pro Monthly"}</Text>
                  <Text style={s.caption}>{fmtDate(p.created_at)}</Text>
                </View>
                <Text style={[s.featureText, p.status === "failed" && { color: colors.error }]}>₹{(p.amount / 100).toLocaleString("en-IN")} · {p.status === "captured" ? "Paid" : p.status}</Text>
              </View>
            ))}
          </Card>
        ) : null}

        {me.is_pro ? (
          <Button title="Back to training" variant="ghost" small onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)"))} testID="membership-back" />
        ) : (
          <>
            {user?.onboarded ? <Button title="View my workout & nutrition previews" variant="secondary" small onPress={() => router.push("/preview/workout")} testID="membership-previews" /> : null}
            <Button title="Account & settings" variant="ghost" small onPress={() => router.push("/profile")} testID="membership-account" />
          </>
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md },
  testBanner: { flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: c.brandTertiary, borderRadius: radius.md, padding: spacing.md },
  testText: { color: c.onBrandTertiary, fontSize: font.sm, flex: 1 },
  label: { color: c.muted, fontSize: 11, letterSpacing: 1.5 },
  current: { color: c.onSurface, fontSize: font.xl, fontWeight: "500", marginTop: 4 },
  tags: { flexDirection: "row", gap: spacing.xs, marginTop: spacing.sm, flexWrap: "wrap" },
  info: { color: c.onSurface, opacity: 0.85, fontSize: font.base, lineHeight: 21, marginTop: spacing.md },
  warn: { color: c.brandTertiary, fontSize: font.base, lineHeight: 21, marginTop: spacing.md },
  manage: { marginTop: spacing.md, alignSelf: "flex-start" },
  group: { color: c.muted, fontSize: font.sm, letterSpacing: 1.5, marginTop: spacing.sm },
  plan: { flexDirection: "row", gap: spacing.md, alignItems: "center", padding: spacing.lg, borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary, minHeight: 88 },
  planOn: { borderColor: c.brandPrimary, borderWidth: 2, backgroundColor: c.brandPrimarySoft },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: c.muted, alignItems: "center", justifyContent: "center" },
  radioOn: { borderColor: c.brandPrimary },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: c.brandPrimary },
  planHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm, flexWrap: "wrap" },
  planName: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
  best: { backgroundColor: c.brandPrimary, borderRadius: 999, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  bestText: { color: c.onBrandPrimary, fontSize: 10, letterSpacing: 1.2, fontWeight: "600" },
  planPrice: { color: c.brandPrimary, fontSize: font.xxl, fontWeight: "500", marginTop: 2 },
  per: { color: c.muted, fontSize: font.base },
  caption: { color: c.muted, fontSize: font.sm, lineHeight: 18 },
  gap: { marginTop: spacing.sm },
  cardTitle: { color: c.onSurface, fontSize: font.lg, fontWeight: "500", marginBottom: spacing.sm },
  feature: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start", paddingVertical: 5 },
  featureText: { color: c.onSurface, fontSize: font.base, lineHeight: 21, flexShrink: 1 },
  term: { color: c.muted, fontSize: font.sm, lineHeight: 19, marginBottom: 6 },
  cta: { gap: spacing.sm },
  consent: { color: c.muted, fontSize: font.sm, lineHeight: 18, textAlign: "center" },
  payRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: c.divider },
  trialBox: { flexDirection: "row", gap: spacing.md, alignItems: "center", padding: spacing.md, borderRadius: radius.lg, backgroundColor: c.brandPrimarySoft, borderWidth: 1, borderColor: c.brandPrimary },
  trialTitle: { color: c.onSurface, fontSize: font.lg, fontWeight: "500" },
}));
