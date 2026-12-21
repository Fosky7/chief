import { useCallback, useEffect, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { BillCard } from "@/components/BillCard";
import { EmptyState, ErrorState, LoadingState, SignInPrompt } from "@/components/RequestState";
import { fetchBillRaised, fetchMyBills } from "@/lib/backend";
import { CONTENT_MAX_WIDTH, useLayout } from "@/lib/layout";
import { useSession } from "@/lib/session";
import { spacing, usePalette } from "@/lib/theme";
import type { Bill } from "@/lib/types";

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

  const header = (
    <View style={styles.header}>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>Dashboard</Text>
      <Text style={[styles.subtitle, { color: palette.muted }]}>
        Bills you have submitted and their progress.
      </Text>
    </View>
  );

  const signedOutBody = !accountsAvailable ? (
    <EmptyState title="Accounts are not available right now" message="Please try again later." />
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
                title="No bills yet"
                message="Bills you submit will appear here. Use the Create tab to add one."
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
  title: { fontSize: 24, fontWeight: "700" },
  subtitle: { fontSize: 15, lineHeight: 21 },
  gap: { height: spacing.md },
});
