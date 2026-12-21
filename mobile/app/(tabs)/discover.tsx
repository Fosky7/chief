import { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { BillCard } from "@/components/BillCard";
import { ErrorState, LoadingState } from "@/components/RequestState";
import { EmptyState } from "@/components/ui/EmptyState";
import { TextField } from "@/components/ui/TextField";
import { fetchBillRaised, fetchBills } from "@/lib/backend";
import { tapFeedback } from "@/lib/device/haptics";
import { CONTENT_MAX_WIDTH, useLayout } from "@/lib/layout";
import { categoryTint, spacing, usePalette } from "@/lib/theme";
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
  const [category, setCategory] = useState("All");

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

  const categories = useMemo(() => {
    const seen: string[] = [];
    bills.forEach((bill) => {
      const name = (bill.category ?? "").trim();
      if (name && !seen.includes(name)) seen.push(name);
    });
    return seen.sort((a, b) => a.localeCompare(b));
  }, [bills]);

  const visible = useMemo(() => {
    return bills.filter((bill) => {
      if (category !== "All" && (bill.category ?? "").trim() !== category) return false;
      if (!needle) return true;
      const haystack = [bill.title, bill.story, bill.billerName, bill.category].join(" ").toLowerCase();
      return haystack.includes(needle);
    });
  }, [bills, needle, category]);

  const clearFilters = () => {
    setQuery("");
    setCategory("All");
  };

  const header = (
    <View style={styles.header}>
      <Text style={[styles.eyebrow, { color: palette.primary }]}>COMMUNITY BILLS</Text>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
        Discover bills
      </Text>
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
      {categories.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          <CategoryChip label="All" active={category === "All"} onPress={() => setCategory("All")} />
          {categories.map((name) => (
            <CategoryChip
              key={name}
              label={name}
              active={category === name}
              onPress={() => setCategory(name)}
            />
          ))}
        </ScrollView>
      ) : null}
      {!loading && !failed && bills.length > 0 ? (
        <View style={styles.countRow}>
          <Ionicons name="receipt-outline" size={15} color={palette.muted} />
          <Text style={[styles.countLabel, { color: palette.muted }]}>
            {visible.length} {visible.length === 1 ? "bill" : "bills"} shown
          </Text>
        </View>
      ) : null}
    </View>
  );

  const column = isTablet ? styles.column : null;

  const empty = loading ? (
    <LoadingState label="Loading bills…" />
  ) : failed ? (
    <ErrorState message="Could not load bills right now." onRetry={() => void load("initial")} />
  ) : bills.length === 0 ? (
    <EmptyState
      icon="receipt-outline"
      title="No bills yet"
      message="New bills will appear here as soon as they are approved."
      actionLabel="Refresh"
      onAction={() => void load("refresh")}
    />
  ) : (
    <EmptyState
      icon="search-outline"
      title="No matching bills"
      message="Try a different search word or clear your filters."
      actionLabel="Clear filters"
      onAction={clearFilters}
    />
  );

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: palette.background }]} edges={["top", "left", "right"]}>
      <View pointerEvents="none" style={styles.decor}>
        <View style={[styles.wash, styles.washTop, { backgroundColor: palette.primary }]} />
        <View style={[styles.wash, styles.washBottom, { backgroundColor: palette.accent }]} />
      </View>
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

/** A tinted pill used to filter the bill list by category. */
function CategoryChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  const palette = usePalette();
  const tint = label === "All" ? null : categoryTint(label, palette.mode);
  const bg = active ? (tint ? tint.bg : palette.surface) : palette.background;
  const border = active ? (tint ? tint.border : palette.primary) : palette.border;
  const text = active ? (tint ? tint.text : palette.primary) : palette.muted;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`Filter by ${label}`}
      onPress={() => {
        tapFeedback();
        onPress();
      }}
      style={({ pressed }) => [
        styles.chip,
        { backgroundColor: bg, borderColor: border },
        pressed && styles.chipPressed,
      ]}
    >
      <Text style={[styles.chipLabel, { color: text }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  decor: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, overflow: "hidden" },
  wash: { position: "absolute", borderRadius: 999, opacity: 0.07 },
  washTop: { width: 320, height: 320, top: -140, right: -100 },
  washBottom: { width: 260, height: 260, bottom: -150, left: -110 },
  content: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
  column: { width: "100%", maxWidth: CONTENT_MAX_WIDTH, alignSelf: "center" },
  header: { gap: spacing.sm, marginBottom: spacing.xs },
  eyebrow: { fontSize: 12, fontWeight: "800", letterSpacing: 1.4 },
  title: { fontSize: 26, fontWeight: "800" },
  subtitle: { fontSize: 15, lineHeight: 21 },
  chips: { gap: spacing.sm, paddingVertical: spacing.xs, paddingRight: spacing.md },
  chip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  chipPressed: { opacity: 0.86, transform: [{ scale: 0.97 }] },
  chipLabel: { fontSize: 13, fontWeight: "700", letterSpacing: 0.2 },
  countRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing.xs },
  countLabel: { fontSize: 13, fontWeight: "600" },
  gap: { height: spacing.md },
});
