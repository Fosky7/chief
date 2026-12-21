import { useCallback, useEffect, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { EmptyState } from "@/components/ui/EmptyState";
import { RankBadge } from "@/components/ui/Badge";
import { ErrorState, LoadingState } from "@/components/RequestState";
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

  const column = isTablet ? styles.column : null;

  const header = (
    <View style={styles.header}>
      <View style={[styles.heroCard, { backgroundColor: palette.surface, borderColor: palette.border, shadowColor: palette.shadow }]}>
        <View style={[styles.heroIcon, { backgroundColor: palette.primary }]}>
          <Ionicons name="trophy" size={22} color={palette.onPrimary} />
        </View>
        <Text style={[styles.eyebrow, { color: palette.primary }]}>COMMUNITY LEADERS</Text>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
          Leaderboard
        </Text>
        <Text style={[styles.subtitle, { color: palette.muted }]}>
          Top givers ranked by total settled donations.
        </Text>
        {!loading && !failed && entries.length > 0 ? (
          <View style={[styles.countPill, { backgroundColor: palette.background, borderColor: palette.border }]}>
            <Ionicons name="people-outline" size={14} color={palette.primary} />
            <Text style={[styles.countLabel, { color: palette.muted }]}>
              {entries.length} {entries.length === 1 ? "giver" : "givers"} ranked
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: palette.background }]} edges={["top", "left", "right"]}>
      <View pointerEvents="none" style={styles.decor}>
        <View style={[styles.wash, styles.washTop, { backgroundColor: palette.primary }]} />
        <View style={[styles.wash, styles.washBottom, { backgroundColor: palette.accent }]} />
      </View>
      <FlatList
        data={entries}
        keyExtractor={(entry) => entry.donorId}
        contentContainerStyle={[styles.content, column]}
        ListHeaderComponent={header}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void load("refresh")} tintColor={palette.primary} />
        }
        renderItem={({ item }) => {
          const podium = item.rank <= 3;
          return (
            <View
              style={[
                styles.row,
                {
                  backgroundColor: podium ? palette.surface : palette.background,
                  borderColor: podium ? palette.primary + "33" : palette.border,
                  shadowColor: palette.shadow,
                },
              ]}
            >
              <RankBadge rank={item.rank} style={styles.rankBadge} />
              <View style={styles.info}>
                <Text style={[styles.name, { color: palette.text }]} numberOfLines={1}>
                  {item.name}
                </Text>
                <View style={styles.giftRow}>
                  <Ionicons name="gift-outline" size={13} color={palette.muted} />
                  <Text style={[styles.gifts, { color: palette.muted }]}>
                    {item.gifts === 1 ? "1 gift" : `${item.gifts} gifts`}
                  </Text>
                </View>
              </View>
              <View style={styles.totalBlock}>
                <Text style={[styles.total, { color: palette.primary }]}>{formatNaira(item.total)}</Text>
                {podium ? (
                  <View style={[styles.podiumTag, { backgroundColor: palette.primary }]}>
                    <Text style={[styles.podiumText, { color: palette.onPrimary }]}>
                      TOP {item.rank}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>
          );
        }}
        ListEmptyComponent={
          loading ? (
            <LoadingState label="Loading leaderboard…" />
          ) : failed ? (
            <ErrorState message="Could not load the leaderboard right now." onRetry={() => void load("initial")} />
          ) : (
            <EmptyState
              icon="trophy-outline"
              title="No givers yet"
              message="Gifts will appear here as soon as they are settled."
              actionLabel="Refresh"
              onAction={() => void load("refresh")}
            />
          )
        }
        ItemSeparatorComponent={() => <View style={styles.gap} />}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  decor: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, overflow: "hidden" },
  wash: { position: "absolute", borderRadius: 999, opacity: 0.07 },
  washTop: { width: 320, height: 320, top: -140, right: -100 },
  washBottom: { width: 260, height: 260, bottom: -150, left: -110 },
  content: { padding: spacing.md, paddingBottom: spacing.xl },
  column: { width: "100%", maxWidth: CONTENT_MAX_WIDTH, alignSelf: "center" },
  header: { marginBottom: spacing.md },
  heroCard: {
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.xs,
    alignItems: "flex-start",
    shadowOpacity: 0.1,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  heroIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.xs,
  },
  eyebrow: { fontSize: 12, fontWeight: "800", letterSpacing: 1.4 },
  title: { fontSize: 28, fontWeight: "800", letterSpacing: -0.3 },
  subtitle: { fontSize: 15, lineHeight: 21 },
  countPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginTop: spacing.sm,
  },
  countLabel: { fontSize: 13, fontWeight: "600" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm + 4,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  rankBadge: { width: 40, height: 40, borderRadius: 20 },
  info: { flex: 1, gap: 3 },
  name: { fontSize: 16, fontWeight: "800" },
  giftRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  gifts: { fontSize: 13, fontWeight: "600" },
  totalBlock: { alignItems: "flex-end", gap: 4 },
  total: { fontSize: 16, fontWeight: "800" },
  podiumTag: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  podiumText: { fontSize: 10, fontWeight: "800", letterSpacing: 0.6 },
  gap: { height: spacing.sm + 2 },
});
