import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { categoryTint, usePalette } from "@/lib/theme";

/** Soft category pill with a coloured dot, matching the website's category hues. */
export function CategoryBadge({ category, style }: { category: string; style?: StyleProp<ViewStyle> }) {
  const palette = usePalette();
  const tint = categoryTint(category ?? "", palette.mode);
  return (
    <View style={[styles.badge, { backgroundColor: tint.bg, borderColor: tint.border }, style]}>
      <View style={[styles.dot, { backgroundColor: tint.text }]} />
      <Text style={[styles.badgeText, { color: tint.text }]}>{category}</Text>
    </View>
  );
}

const statusTones: Record<string, { bg: string; text: string; border: string }> = {
  pending: { bg: "#FDF3E1", text: "#8A5A0B", border: "#F3DEB5" },
  review: { bg: "#FDF3E1", text: "#8A5A0B", border: "#F3DEB5" },
  approved: { bg: "#EFE8FB", text: "#4B1E9E", border: "#DBCFF6" },
  open: { bg: "#EFE8FB", text: "#4B1E9E", border: "#DBCFF6" },
  active: { bg: "#EFE8FB", text: "#4B1E9E", border: "#DBCFF6" },
  paid: { bg: "#E4F7EE", text: "#0B6B4A", border: "#BFE9D8" },
  funded: { bg: "#E4F7EE", text: "#0B6B4A", border: "#BFE9D8" },
  completed: { bg: "#E4F7EE", text: "#0B6B4A", border: "#BFE9D8" },
  settled: { bg: "#E4F7EE", text: "#0B6B4A", border: "#BFE9D8" },
  rejected: { bg: "#FDECE6", text: "#A63A1F", border: "#F8CFC0" },
  declined: { bg: "#FDECE6", text: "#A63A1F", border: "#F8CFC0" },
  flagged: { bg: "#FDECE6", text: "#A63A1F", border: "#F8CFC0" },
  closed: { bg: "#F1F0F4", text: "#5B6470", border: "#DDD9E8" },
};

/** Clean pill for a bill or record status, toned by meaning. */
export function StatusBadge({
  status,
  label,
  style,
}: {
  status: string;
  label?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const palette = usePalette();
  const key = (status ?? "").trim().toLowerCase();
  const match = Object.keys(statusTones).find((name) => key.includes(name));
  const tone = match ? statusTones[match] : null;
  const bg = tone ? tone.bg : palette.surface;
  const text = tone ? tone.text : palette.primary;
  const border = tone ? tone.border : palette.border;
  return (
    <View style={[styles.badge, { backgroundColor: bg, borderColor: border }, style]}>
      <Text style={[styles.badgeText, { color: text }]}>{label ?? status}</Text>
    </View>
  );
}

const rankTones: Record<number, { bg: string; text: string; border: string }> = {
  1: { bg: "#FFF4CC", text: "#8A5A0B", border: "#F3DEB5" },
  2: { bg: "#EEF1F6", text: "#495468", border: "#D6DDE8" },
  3: { bg: "#FDECE2", text: "#A2541F", border: "#F5CDB3" },
};

/** Circular rank marker used on leaderboard rows. */
export function RankBadge({ rank, style }: { rank: number; style?: StyleProp<ViewStyle> }) {
  const palette = usePalette();
  const tone = rankTones[rank];
  const bg = tone ? tone.bg : palette.background;
  const text = tone ? tone.text : palette.primary;
  const border = tone ? tone.border : palette.border;
  return (
    <View style={[styles.rank, { backgroundColor: bg, borderColor: border }, style]}>
      <Text style={[styles.rankText, { color: text }]}>{rank}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  badgeText: { fontSize: 12, fontWeight: "700", letterSpacing: 0.2 },
  rank: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  rankText: { fontSize: 14, fontWeight: "800" },
});
