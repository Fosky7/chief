import { useCallback, useEffect, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { BillCard } from "@/components/BillCard";
import { ErrorState, LoadingState, SignInPrompt } from "@/components/RequestState";
import { Card, InnerPanel, StatusBadge } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { fetchBillRaised, fetchMyBills } from "@/lib/backend";
import { CONTENT_MAX_WIDTH, useLayout } from "@/lib/layout";
import { useSession } from "@/lib/session";
import { radius, spacing, usePalette } from "@/lib/theme";
import { formatNaira, progressPercent, type Bill } from "@/lib/types";

/** Load the signed-in user's own bills and attach each one's settled total. */
async function loadMyBills(userId: string): Promise<Bill[]> {
  const bills = await fetchMyBills(userId);
  return Promise.all(
    bills.map(async (bill) => {
      if (bill.raised > 0) return bill;
      try {
        const raised = await fetchBillRaised(bill.id);
        return { ...bill, raised };
      } catch {
        return bill;
      }
    }),
  );
}

export default function DashboardScreen() {
  const palette = usePalette();
  const router = useRouter();
  const { isTablet } = useLayout();
  const { session, loading: sessionLoading, accountsAvailable } = useSession();
  const userId = session?.user?.id ?? "";

  const [bills, setBills] = useState<Bill[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(
    async (mode: "initial" | "refresh") => {
      if (!userId) {
        setBills([]);
        setLoading(false);
        setRefreshing(false);
        setFailed(false);
        return;
      }
      if (mode === "refresh") setRefreshing(true);
      else setLoading(true);
      setFailed(false);
      try {
        const next = await loadMyBills(userId);
        setBills(next);
      } catch {
        setFailed(true);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [userId],
  );

  useEffect(() => {
    void load("initial");
  }, [load]);

  const column = isTablet ? styles.column : null;

  const totalRaised = bills.reduce((sum, bill) => sum + (bill.raised ?? 0), 0);
  const totalGoal = bills.reduce(
    (sum, bill) => sum + (bill.goalAmount > 0 ? bill.goalAmount : bill.amount),
    0,
  );
  const overallPct = progressPercent(totalRaised, totalGoal);
  const openCount = bills.filter((bill) => {
    const key = (bill.status ?? "").toLowerCase();
    return !key.includes("paid") && !key.includes("settled") && !key.includes("completed");
  }).length;

  const header = (
    <View style={styles.header}>
      <View style={styles.heroRow}>
        <View style={[styles.iconWell, { backgroundColor: palette.primary, shadowColor: palette.shadow }]}>
          <Ionicons name="briefcase" size={24} color={palette.onPrimary} />
        </View>
        <View style={styles.heroText}>
          <Text style={[styles.eyebrow, { color: palette.primary }]}>CHIEF</Text>
          <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>Dashboard</Text>
        </View>
      </View>
      <Text style={[styles.subtitle, { color: palette.muted }]}>
        Bills you have submitted and their progress.
      </Text>
      {userId && bills.length > 0 ? (
        <Card style={styles.statsCard}>
          <View style={styles.statsRow}>
            <InnerPanel style={styles.statTile}>
              <Text style={[styles.statValue, { color: palette.primary }]}>{bills.length}</Text>
              <Text style={[styles.statLabel, { color: palette.muted }]}>
                {bills.length === 1 ? "bill submitted" : "bills submitted"}
              </Text>
            </InnerPanel>
            <InnerPanel style={styles.statTile}>
              <Text style={[styles.statValue, { color: palette.text }]}>{formatNaira(totalRaised)}</Text>
              <Text style={[styles.statLabel, { color: palette.muted }]}>raised in total</Text>
            </InnerPanel>
          </View>
          <View style={styles.statsFoot}>
            <StatusBadge status="open" label={`${openCount} still open`} />
            <Text style={[styles.statPct, { color: palette.muted }]}>{overallPct}% funded</Text>
          </View>
        </Card>
      ) : null}
    </View>
  );

  const signedOutBody = !accountsAvailable ? (
    <EmptyState
      icon="cloud-offline-outline"
      title="Accounts are not available right now"
      message="Please try again later."
    />
  ) : sessionLoading ? (
    <LoadingState label="Checking your account…" />
  ) : (
    <SignInPrompt
      message="Sign in with your Chief account to see the bills you have submitted."
      onSignIn={() => router.push("/sign-in")}
    />
  );

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: palette.background }]} edges={["top", "left", "right"]}>
      {!userId ? (
        <View style={[styles.signedOut, column]}>
          {header}
          {signedOutBody}
        </View>
      ) : (
        <FlatList
          data={bills}
          keyExtractor={(bill) => bill.id}
          contentContainerStyle={[styles.content, column]}
          ListHeaderComponent={header}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void load("refresh")} tintColor={palette.primary} />
          }
          renderItem={({ item }) => (
            <BillCard bill={item} onPress={() => router.push(`/bill/${item.id}`)} />
          )}
          ListEmptyComponent={
            loading ? (
              <LoadingState label="Loading your bills…" />
            ) : failed ? (
              <ErrorState message="Could not load your bills right now." onRetry={() => void load("initial")} />
            ) : (
              <EmptyState
                icon="receipt-outline"
                title="No bills yet"
                message="Bills you submit will appear here. Start by adding the first one."
                actionLabel="Create a bill"
                onAction={() => router.push("/(tabs)/create")}
              />
            )
          }
          ItemSeparatorComponent={() => <View style={styles.gap} />}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
  signedOut: { padding: spacing.md, gap: spacing.md },
  column: { width: "100%", maxWidth: CONTENT_MAX_WIDTH, alignSelf: "center" },
  header: { gap: spacing.xs, marginBottom: spacing.xs },
  eyebrow: { fontSize: 12, fontWeight: "800", letterSpacing: 1.6 },
  title: { fontSize: 26, fontWeight: "800" },
  rule: { width: 48, height: 4, borderRadius: 2, marginTop: spacing.xs },
  subtitle: { fontSize: 15, lineHeight: 21, marginTop: spacing.xs },
  summary: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    alignSelf: "flex-start",
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    marginTop: spacing.sm,
    shadowOpacity: 0.08,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  heroRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm + 4 },
  iconWell: {
    width: 52,
    height: 52,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    shadowOpacity: 0.22,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 4,
  },
  heroText: { flex: 1, gap: 2 },
  statsCard: { gap: spacing.sm, marginTop: spacing.sm },
  statsRow: { flexDirection: "row", gap: spacing.sm },
  statTile: { flex: 1, gap: 2 },
  statValue: { fontSize: 20, fontWeight: "800", letterSpacing: -0.2 },
  statLabel: { fontSize: 12.5, fontWeight: "600" },
  statsFoot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  statPct: { fontSize: 13, fontWeight: "700" },
  gap: { height: spacing.md },
});
