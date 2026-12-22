import { useCallback, useEffect, useState } from "react";
import {
  Image,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Card, CategoryBadge, GlossyBanner, ProgressBar, StatusBadge } from "@/components/ui/Card";
import { BillStatusBanners } from "@/components/BillCard";
import { ProofCard } from "@/components/ProofCard";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { TextField } from "@/components/ui/TextField";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PermissionState,
  SignInPrompt,
} from "@/components/RequestState";
import { fetchBillById, fetchBillRaised, requireBackend } from "@/lib/backend";
import { CONTENT_MAX_WIDTH, useLayout } from "@/lib/layout";
import { useSession } from "@/lib/session";
import { radius, spacing, usePalette } from "@/lib/theme";
import { formatNaira, parseNairaAmount, progressPercent, type Bill } from "@/lib/types";

/** Minimum donation the backend accepts, in naira. */
const MIN_DONATION = 100;

/** Friendly message for a failed edge-function call; never raw backend text. */
function friendlyPaymentError(error: unknown, fallback: string): string {
  const err = error as { message?: string; context?: Response } | null;
  const message = err?.message ?? "";
  if (/not\s+configured|not_configured/i.test(message)) {
    return "Payments are not configured. Please try again later.";
  }
  if (err?.context?.status === 503) {
    return "Payments are not configured. Please try again later.";
  }
  return fallback;
}

function formatDueDate(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  try {
    return d.toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" });
  } catch {
    return value;
  }
}

/**
 * The glossy Chief Violet banner at the top of a bill: the bill's real cover
 * image when it has one, a branded violet fallback otherwise, with the
 * category and status badges sitting on top of it.
 */
function BillBanner({ bill }: { bill: Bill }) {
  const [imageFailed, setImageFailed] = useState(false);
  const cover = (bill.imageUrl ?? "").trim();
  const showImage = cover.length > 0 && !imageFailed;
  const goal = bill.goalAmount > 0 ? bill.goalAmount : bill.amount;
  const pct = progressPercent(bill.raised, goal);

  return (
    <GlossyBanner style={styles.bannerPad} accessibilityLabel={`${bill.title} banner`}>
      {showImage ? (
        <View style={styles.bannerImageWrap}>
          <Image
            source={{ uri: cover }}
            accessibilityLabel={`${bill.title} cover image`}
            style={styles.bannerImage}
            resizeMode="cover"
            onError={() => setImageFailed(true)}
          />
        </View>
      ) : null}

      <View style={styles.bannerBadges}>
        <CategoryBadge category={bill.category} style={styles.bannerChip} />
        <StatusBadge status={bill.status} style={styles.bannerChip} />
      </View>

      <Text style={styles.bannerTitle} numberOfLines={2}>
        {bill.title}
      </Text>

      <ProgressBar
        percent={pct}
        accessibilityLabel={`${bill.title} funding progress`}
        style={styles.bannerTrack}
      />
      <View style={styles.bannerProgressRow}>
        <Text style={styles.bannerRaised}>{formatNaira(bill.raised)}</Text>
        <Text style={styles.bannerGoal} numberOfLines={1}>
          of {formatNaira(goal)}
        </Text>
        <Text style={styles.bannerPct}>{pct}%</Text>
      </View>
    </GlossyBanner>
  );
}


export default function BillDetailScreen() {
  const palette = usePalette();
  const router = useRouter();
  const { isTablet } = useLayout();
  const params = useLocalSearchParams<{ id?: string }>();
  const billId = typeof params.id === "string" ? params.id : Array.isArray(params.id) ? params.id[0] : "";
  const { session, loading: sessionLoading, accountsAvailable } = useSession();

  const [bill, setBill] = useState<Bill | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);

  const [amountText, setAmountText] = useState("");
  const [starting, setStarting] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: "info" | "error" } | null>(null);
  const [pendingRef, setPendingRef] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const load = useCallback(
    async (mode: "initial" | "refresh") => {
      if (!billId) {
        setLoading(false);
        setFailed(false);
        setBill(null);
        return;
      }
      if (mode === "refresh") setRefreshing(true);
      else setLoading(true);
      setFailed(false);
      try {
        const found = await fetchBillById(billId);
        if (!found) {
          setBill(null);
          return;
        }
        let raised = found.raised;
        if (raised <= 0) {
          try {
            raised = await fetchBillRaised(found.id);
          } catch {
            raised = found.raised;
          }
        }
        setBill({ ...found, raised });
      } catch {
        setFailed(true);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [billId],
  );

  useEffect(() => {
    void load("initial");
  }, [load]);

  const goal = bill ? (bill.goalAmount > 0 ? bill.goalAmount : bill.amount) : 0;
  const raised = bill?.raised ?? 0;
  const pct = progressPercent(raised, goal);
  const remaining = Math.max(0, goal - raised);

  async function startDonation() {
    if (!bill || starting) return;
    setNotice(null);
    const amount = parseNairaAmount(amountText);
    if (!Number.isFinite(amount) || !Number.isInteger(amount)) {
      setNotice({ text: "Enter a whole naira amount.", tone: "error" });
      return;
    }
    if (amount < MIN_DONATION) {
      setNotice({ text: `The minimum donation is ${formatNaira(MIN_DONATION)}.`, tone: "error" });
      return;
    }
    if (remaining > 0 && amount > remaining) {
      setNotice({ text: "That's more than this bill still needs.", tone: "error" });
      return;
    }
    if (!session) {
      setNotice({ text: "Sign in to donate.", tone: "error" });
      return;
    }
    setStarting(true);
    try {
      const { data, error } = await requireBackend().functions.invoke("paystack-initialize", {
        body: {
          bill_id: bill.id,
          amount,
          amount_minor: amount * 100,
          currency: "NGN",
        },
      });
      if (error) {
        setNotice({ text: friendlyPaymentError(error, "Could not start checkout. Please try again."), tone: "error" });
        return;
      }
      const payload = (data ?? {}) as Record<string, unknown>;
      const inner = (payload.data && typeof payload.data === "object" ? payload.data : payload) as Record<string, unknown>;
      const url = String(inner.authorization_url ?? inner.authorizationUrl ?? "");
      const reference = String(inner.reference ?? "");
      if (!url || !reference) {
        setNotice({ text: "Could not start checkout. Please try again.", tone: "error" });
        return;
      }
      setPendingRef(reference);
      const opened = await Linking.openURL(url).then(
        () => true,
        () => false,
      );
      if (!opened) {
        setNotice({ text: "Could not open the Paystack checkout. Please try again.", tone: "error" });
        return;
      }
      setNotice({ text: "Complete the payment in the checkout window, then check your payment status here.", tone: "info" });
    } catch (error) {
      setNotice({ text: friendlyPaymentError(error, "Could not start checkout. Please try again."), tone: "error" });
    } finally {
      setStarting(false);
    }
  }

  async function checkPayment() {
    if (!pendingRef || checking) return;
    setChecking(true);
    setNotice(null);
    try {
      const { data, error } = await requireBackend().functions.invoke("paystack-verify", {
        body: { reference: pendingRef },
      });
      if (error) {
        setNotice({ text: friendlyPaymentError(error, "Could not check this payment right now."), tone: "error" });
        return;
      }
      const payload = (data ?? {}) as Record<string, unknown>;
      const verified = payload.verified === true;
      if (verified) {
        setNotice({ text: "Thank you for giving! Your donation was confirmed.", tone: "info" });
        setPendingRef(null);
        setAmountText("");
        void load("refresh");
      } else {
        setNotice({ text: "That payment has not been confirmed yet. Please try again in a moment.", tone: "info" });
      }
    } catch (error) {
      setNotice({ text: friendlyPaymentError(error, "Could not check this payment right now."), tone: "error" });
    } finally {
      setChecking(false);
    }
  }

  const column = isTablet ? styles.column : null;

  const signInBody = (
    <SignInPrompt
      message="Sign in to donate to this bill. Donations are only accepted from a Chief account."
      onSignIn={() => router.push("/sign-in")}
    />
  );

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: palette.background }]} edges={["top", "left", "right"]}>
      <View style={[styles.topBar, { borderBottomColor: palette.border }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={() => router.back()}
          style={({ pressed }) => [
            styles.back,
            { borderColor: palette.border, backgroundColor: palette.surface, shadowColor: palette.shadow },
            pressed ? styles.backPressed : null,
          ]}
        >
          <Ionicons name="chevron-back" size={18} color={palette.primary} />
          <Text style={[styles.backLabel, { color: palette.text }]}>Back</Text>
        </Pressable>
        <Text accessibilityRole="header" style={[styles.topTitle, { color: palette.text }]} numberOfLines={1}>
          Bill details
        </Text>
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, column]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void load("refresh")} tintColor={palette.primary} />
        }
      >
        {loading ? (
          <LoadingState label="Loading this bill…" />
        ) : failed ? (
          <ErrorState message="Could not load this bill right now." onRetry={() => void load("initial")} />
        ) : !bill ? (
          <EmptyState title="Bill not found" message="This bill may have been removed or is not yet approved." />
        ) : (
          <>
            <BillStatusBanners bill={bill} />

            <BillBanner bill={bill} />

            <View style={styles.header}>
              <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
                {bill.title}
              </Text>
              <View style={styles.metaRow}>
                {bill.dueDate ? (
                  <View style={styles.metaChip}>
                    <Ionicons name="calendar-outline" size={14} color={palette.muted} />
                    <Text style={[styles.metaChipLabel, { color: palette.muted }]}>
                      Due {formatDueDate(bill.dueDate)}
                    </Text>
                  </View>
                ) : null}
                {bill.city ? (
                  <View style={styles.metaChip}>
                    <Ionicons name="location-outline" size={14} color={palette.muted} />
                    <Text style={[styles.metaChipLabel, { color: palette.muted }]}>{bill.city}</Text>
                  </View>
                ) : null}
                {bill.requesterName ? (
                  <View style={styles.metaChip}>
                    <Ionicons name="person-outline" size={14} color={palette.muted} />
                    <Text style={[styles.metaChipLabel, { color: palette.muted }]} numberOfLines={1}>
                      {bill.requesterName}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>

            <Card style={styles.card}>
              <View style={styles.amountRow}>
                <View style={styles.amountText}>
                  <Text style={[styles.amount, { color: palette.text }]}>{formatNaira(bill.amount)}</Text>
                  <Text style={[styles.amountLabel, { color: palette.muted }]}>Amount requested</Text>
                </View>
                <View style={[styles.amountWell, { backgroundColor: palette.surface, borderColor: palette.border }]}>
                  <Ionicons name="wallet-outline" size={20} color={palette.primary} />
                </View>
              </View>

              <ProgressBar
                percent={pct}
                accessibilityLabel={`${formatNaira(raised)} raised of ${formatNaira(goal)}`}
                style={styles.track}
              />

              <View style={styles.progressRow}>
                <Text style={[styles.raised, { color: palette.text }]}>{formatNaira(raised)} raised</Text>
                <Text style={[styles.goal, { color: palette.muted }]}>of {formatNaira(goal)}</Text>
                <Text style={[styles.pct, { color: palette.accent }]}>{pct}%</Text>
              </View>
              {remaining > 0 ? (
                <Text style={[styles.remaining, { color: palette.muted }]}>
                  {formatNaira(remaining)} still needed
                </Text>
              ) : (
                <Text style={[styles.remaining, { color: palette.accent }]}>Goal reached</Text>
              )}
            </Card>

            <View style={styles.infoRow}>
              <View
                style={[
                  styles.infoCard,
                  { backgroundColor: palette.surface, borderColor: palette.border, shadowColor: palette.shadow },
                ]}
              >
                <Text style={[styles.infoLabel, { color: palette.muted }]}>Biller</Text>
                <Text style={[styles.infoValue, { color: palette.text }]} numberOfLines={2}>
                  {bill.billerName || "Not stated"}
                </Text>
              </View>
              <View
                style={[
                  styles.infoCard,
                  { backgroundColor: palette.surface, borderColor: palette.border, shadowColor: palette.shadow },
                ]}
              >
                <Text style={[styles.infoLabel, { color: palette.muted }]}>Due date</Text>
                <Text style={[styles.infoValue, { color: palette.text }]} numberOfLines={2}>
                  {bill.dueDate ? formatDueDate(bill.dueDate) : "Not set"}
                </Text>
              </View>
            </View>

            <View
              style={[
                styles.panel,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                  shadowColor: palette.shadow,
                },
              ]}
            >
              <Text style={[styles.sectionTitle, { color: palette.text }]}>Story</Text>
              <Text style={[styles.story, { color: palette.muted }]}>
                {bill.story && bill.story.trim().length > 0
                  ? bill.story
                  : "The requester hasn't added a story yet."}
              </Text>
            </View>

            <View
              style={[
                styles.panel,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                  shadowColor: palette.shadow,
                },
              ]}
            >
              <Text accessibilityRole="header" style={[styles.sectionTitle, { color: palette.text }]}>
                Proof of bill
              </Text>
              <Text style={[styles.proofHint, { color: palette.muted }]}>
                {bill.proofFiles.length === 0
                  ? "Proof documents are private. They open through short-lived secure links for the bill owner and the review team only."
                  : `${
                      bill.proofFiles.length === 1
                        ? "1 proof file attached to this bill."
                        : `${bill.proofFiles.length} proof files attached to this bill.`
                    } Evidence is private and opens through short-lived secure links for the bill owner and the review team only.`}
              </Text>

              {bill.proofFiles.length === 0 ? (
                <View
                  style={[
                    styles.proofEmpty,
                    { borderColor: palette.border, backgroundColor: palette.background },
                  ]}
                >
                  <Ionicons name="document-outline" size={20} color={palette.muted} />
                  <Text style={[styles.proofEmptyText, { color: palette.muted }]}>
                    No proof documents are attached to this bill.
                  </Text>
                </View>
              ) : !accountsAvailable ? (
                <Notice tone="error" text="Accounts are not available right now, so private proofs cannot be opened." />
              ) : sessionLoading ? (
                <LoadingState label="Checking your account…" />
              ) : !session ? (
                <PermissionState
                  title="Proof is private"
                  message="Sign in as the bill owner or a reviewer to open the proof attached to this bill."
                />
              ) : (
                <View style={styles.proofList}>
                  {bill.proofFiles.map((file, index) => (
                    <ProofCard key={`${file.path ?? file.url}-${index}`} file={file} />
                  ))}
                </View>
              )}
            </View>

            <View
              style={[
                styles.panel,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                  shadowColor: palette.shadow,
                },
              ]}
            >
              <Text style={[styles.sectionTitle, { color: palette.text }]}>Donate</Text>
              {!accountsAvailable ? (
                <Notice text="Accounts are not available right now. Please try again later." tone="error" />
              ) : sessionLoading ? (
                <LoadingState label="Checking your account…" />
              ) : !session ? (
                signInBody
              ) : (
                <>
                  <TextField
                    label="Amount (naira)"
                    value={amountText}
                    onChangeText={setAmountText}
                    keyboardType="number-pad"
                    placeholder="e.g. 5000"
                    editable={!starting}
                  />
                  {notice ? <Notice text={notice.text} tone={notice.tone} /> : null}
                  <Button label="Donate" onPress={() => void startDonation()} busy={starting} />
                  {pendingRef ? (
                    <Button
                      label="I've paid — check status"
                      variant="secondary"
                      onPress={() => void checkPayment()}
                      busy={checking}
                    />
                  ) : null}
                </>
              )}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bannerPad: { padding: spacing.md, gap: spacing.sm },
  bannerImageWrap: {
    borderRadius: radius.md,
    overflow: "hidden",
    backgroundColor: "rgba(255, 255, 255, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.24)",
  },
  bannerImage: { width: "100%", height: 168 },

  bannerBadges: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: spacing.sm,
  },
  bannerChip: { maxWidth: "52%" },
  bannerTitle: { color: "#FFFFFF", fontSize: 20, fontWeight: "800", lineHeight: 26 },
  bannerTrack: { backgroundColor: "rgba(255,255,255,0.28)", borderColor: "rgba(255,255,255,0.34)" },
  bannerProgressRow: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  bannerRaised: { color: "#FFFFFF", fontSize: 16, fontWeight: "800" },
  bannerGoal: { color: "rgba(255,255,255,0.82)", fontSize: 13, flex: 1 },
  bannerPct: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  metaRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm },
  metaChip: { flexDirection: "row", alignItems: "center", gap: 5 },
  metaChipLabel: { fontSize: 13 },
  infoRow: { flexDirection: "row", gap: spacing.sm },
  infoCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: 4,
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  infoLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 0.6, textTransform: "uppercase" },
  infoValue: { fontSize: 15, fontWeight: "700" },
  proofHint: { fontSize: 13, lineHeight: 19 },
  bannerStack: { gap: spacing.sm },
  proofEmpty: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  proofEmptyText: { fontSize: 14, flex: 1 },
  proofList: { gap: spacing.sm },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
  },
  back: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  backPressed: { opacity: 0.9, transform: [{ scale: 0.97 }] },
  backLabel: { fontSize: 15, fontWeight: "700" },
  topTitle: { fontSize: 17, fontWeight: "700", flex: 1 },
  content: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
  column: { width: "100%", maxWidth: CONTENT_MAX_WIDTH, alignSelf: "center" },
  header: { gap: spacing.sm },
  badgeRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.xs },
  title: { fontSize: 25, fontWeight: "800", lineHeight: 32, letterSpacing: -0.3 },
  billerRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  biller: { fontSize: 14, flex: 1 },
  amountRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  amountText: { flex: 1, gap: 2 },
  amountWell: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.sm,
    shadowOpacity: 0.1,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  panel: {
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.sm,
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  amount: { fontSize: 28, fontWeight: "800" },
  amountLabel: { fontSize: 13 },
  track: { marginTop: spacing.xs },
  progressHeading: { fontSize: 16, fontWeight: "800" },
  progressSummary: { fontSize: 14 },
  progressRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.xs },
  raised: { fontSize: 15, fontWeight: "700" },
  goal: { fontSize: 13 },
  pct: { fontSize: 14, fontWeight: "800" },
  remaining: { fontSize: 14 },
  sectionTitle: { fontSize: 18, fontWeight: "700" },
  story: { fontSize: 15, lineHeight: 22 },
});
