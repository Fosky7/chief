import { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { BillCard } from "@/components/BillCard";
import { EmptyState, ErrorState, LoadingState } from "@/components/RequestState";
import { TextField } from "@/components/ui/TextField";
import { fetchBillRaised, fetchBills } from "@/lib/backend";
import { CONTENT_MAX_WIDTH, useLayout } from "@/lib/layout";
import { spacing, usePalette } from "@/lib/theme";
import type { Bill } from "@/lib/types";

/** Load the public bills and attach each one's settled total. */
async function loadDiscoverBills(): Promise<Bill[]> {
  const bills = await fetchBills(100);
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

export default function DiscoverScreen() {
  const palette = usePalette();
  const router = useRouter();
  const { isTablet } = useLayout();

  const [bills, setBills] = useState<Bill[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");

  const load = useCallback(async (mode: "initial" | "refresh") => {
    if (mode === "refresh") setRefreshing(true);
    else setLoading(true);
    setFailed(false);
    try {
      const next = await loadDiscoverBills();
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

  const needle = query.trim().toLowerCase();

  const visible = useMemo(() => {
    if (!needle) return bills;
    return bills.filter((bill) => {
      const haystack = [bill.title, bill.story, bill.billerName, bill.category].join(" ").toLowerCase();
      return haystack.includes(needle);
    });
  }, [bills, needle]);

  const header = (
    <View style={styles.header}>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>Discover</Text>
      <Text style={[styles.subtitle, { color: palette.muted }]}>
        Search bills by title, story, biller or category.
      </Text>
      <TextField
        label="Search bills"
        value={query}
        onChangeText={setQuery}
        placeholder="e.g. school fees, health, rent"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
      />
    </View>
  );

  const column = isTablet ? styles.column : null;

  const empty = loading ? (
    <LoadingState label="Loading bills…" />
  ) : failed ? (
    <ErrorState message="Could not load bills right now." onRetry={() => void load("initial")} />
  ) : bills.length === 0 ? (
    <EmptyState title="No bills yet" message="New bills will appear here as soon as they are approved." />
  ) : (
    <EmptyState title="No matching bills" message="Try a different search word." />
  );

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: palette.background }]} edges={["top", "left", "right"]}>
      <FlatList
        data={visible}
        keyExtractor={(bill) => bill.id}
        contentContainerStyle={[styles.content, column]}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={header}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void load("refresh")} tintColor={palette.primary} />
        }
        renderItem={({ item }) => (
          <BillCard bill={item} onPress={() => router.push(`/bill/${item.id}`)} />
        )}
        ListEmptyComponent={empty}
        ItemSeparatorComponent={() => <View style={styles.gap} />}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
  column: { width: "100%", maxWidth: CONTENT_MAX_WIDTH, alignSelf: "center" },
  header: { gap: spacing.sm, marginBottom: spacing.xs },
  eyebrow: { fontSize: 12, fontWeight: "800", letterSpacing: 1.4 },
  title: { fontSize: 26, fontWeight: "800" },
  subtitle: { fontSize: 15, lineHeight: 21 },
  gap: { height: spacing.md },
});
