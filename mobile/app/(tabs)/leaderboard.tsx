import { useCallback, useEffect, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { EmptyState, ErrorState, LoadingState } from "@/components/RequestState";
import { fetchTopGivers } from "@/lib/backend";
import { CONTENT_MAX_WIDTH, useLayout } from "@/lib/layout";
import { radius, spacing, usePalette } from "@/lib/theme";
import { formatNaira, type LeaderboardEntry } from "@/lib/types";

export default function LeaderboardScreen() {
  const palette = usePalette();
  const { isTablet } = useLayout();

  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async (mode: "initial" | "refresh") => {
    if (mode === "refresh") setRefreshing(true);
    else setLoading(true);
    setFailed(false);
    try {
      const next = await fetchTopGivers(100);
      setEntries(next);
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
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>Leaderboard</Text>
      <Text style={[styles.subtitle, { color: palette.muted }]}>
        Top givers ranked by total settled donations.
      </Text>
    </View>
  );

  const column = isTablet ? styles.column : null;

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: palette.background }]} edges={["top", "left", "right"]}>
      <FlatList
        data={entries}
        keyExtractor={(entry) => entry.donorId}
        contentContainerStyle={[styles.content, column]}
        ListHeaderComponent={header}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void load("refresh")} tintColor={palette.primary} />
        }
        renderItem={({ item }) => (
          <View style={[styles.row, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            <View
              style={[
                styles.rankBadge,
                {
                  backgroundColor: item.rank <= 3 ? palette.primary : palette.background,
                  borderColor: palette.border,
                },
              ]}
            >
              <Text style={[styles.rankText, { color: item.rank <= 3 ? palette.onPrimary : palette.text }]}>
                {item.rank}
              </Text>
            </View>
            <View style={styles.info}>
              <Text style={[styles.name, { color: palette.text }]} numberOfLines={1}>
                {item.name}
              </Text>
              <Text style={[styles.gifts, { color: palette.muted }]}>
                {item.gifts === 1 ? "1 gift" : `${item.gifts} gifts`}
              </Text>
            </View>
            <Text style={[styles.total, { color: palette.primary }]}>{formatNaira(item.total)}</Text>
          </View>
        )}
        ListEmptyComponent={
          loading ? (
            <LoadingState label="Loading leaderboard…" />
          ) : failed ? (
            <ErrorState message="Could not load the leaderboard right now." onRetry={() => void load("initial")} />
          ) : (
            <EmptyState title="No givers yet" message="Gifts will appear here as soon as they are settled." />
          )
        }
        ItemSeparatorComponent={() => <View style={styles.gap} />}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: spacing.md, paddingBottom: spacing.xl },
  column: { width: "100%", maxWidth: CONTENT_MAX_WIDTH, alignSelf: "center" },
  header: { gap: spacing.xs, marginBottom: spacing.md },
  title: { fontSize: 24, fontWeight: "700" },
  subtitle: { fontSize: 15, lineHeight: 21 },
  headerAccent: { width: 40, height: 4, borderRadius: 2, marginTop: spacing.xs },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  rankBadge: {
    minWidth: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.xs,
  },
  rankText: { fontSize: 15, fontWeight: "800" },
  info: { flex: 1, gap: 2 },
  name: { fontSize: 16, fontWeight: "700" },
  gifts: { fontSize: 13 },
  total: { fontSize: 16, fontWeight: "800" },
  gap: { height: spacing.sm },
});
