import { useCallback, useEffect, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { BillCard } from "@/components/BillCard";
import { EmptyState, ErrorState, LoadingState } from "@/components/RequestState";
import { fetchBillRaised, fetchBills } from "@/lib/backend";
import { CONTENT_MAX_WIDTH, useLayout } from "@/lib/layout";
import { radius, spacing, usePalette } from "@/lib/theme";
import type { Bill } from "@/lib/types";

/** Load the public bills and attach each one's settled total. */
async function loadHomeBills(): Promise<Bill[]> {
  const bills = await fetchBills(50);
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

export default function HomeScreen() {
  const palette = usePalette();
  const router = useRouter();
  const { isTablet } = useLayout();

  const [bills, setBills] = useState<Bill[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async (mode: "initial" | "refresh") => {
    if (mode === "refresh") setRefreshing(true);
    else setLoading(true);
    setFailed(false);
    try {
      const next = await loadHomeBills();
      setBills(next);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load("initial");
  }, [load]);

  const header = (
    <View style={styles.header}>
      <Text accessibilityRole="header" style={[styles.brand, { color: palette.primary }]}>Chief</Text>
      <Text style={[styles.tagline, { color: palette.muted }]}>
        Help neighbours settle bills that matter.
      </Text>
      <Text style={[styles.section, { color: palette.text }]}>Bills needing support</Text>
    </View>
  );

  const column = isTablet ? styles.column : null;

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: palette.background }]} edges={["top", "left", "right"]}>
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
            <LoadingState label="Loading bills…" />
          ) : failed ? (
            <ErrorState message="Could not load bills right now." onRetry={() => void load("initial")} />
          ) : (
            <EmptyState title="No bills yet" message="New bills will appear here as soon as they are approved." />
          )
        }
        ItemSeparatorComponent={() => <View style={styles.gap} />}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
  column: { width: "100%", maxWidth: CONTENT_MAX_WIDTH, alignSelf: "center" },
  header: { gap: spacing.xs, marginBottom: spacing.xs },
  brand: { fontSize: 28, fontWeight: "800", letterSpacing: 1 },
  tagline: { fontSize: 15, lineHeight: 21 },
  section: { fontSize: 18, fontWeight: "700", marginTop: spacing.sm },
  gap: { height: spacing.md },
});
