import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { tapFeedback } from "@/lib/device/haptics";
import { formatNaira, progressPercent, type Bill } from "@/lib/types";
import { radius, spacing, useCategoryTint, usePalette } from "@/lib/theme";

interface Props {
  bill: Bill;
  onPress: () => void;
}

/** The shared bill summary card used by list and detail screens. */
export function BillCard({ bill, onPress }: Props) {
  const palette = usePalette();
  const tint = useCategoryTint(bill.category);
  const raised = bill.raised;
  const goal = bill.goalAmount > 0 ? bill.goalAmount : bill.amount;
  const pct = progressPercent(raised, goal);
  const status = bill.status;
  const statusTone = statusToneFor(status, palette);
  const funded = status === "paid" || status === "funded";

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${bill.title}, ${formatNaira(raised)} raised of ${formatNaira(goal)}`}
      onPress={() => {
        tapFeedback();
        onPress();
      }}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: palette.background,
          borderColor: palette.border,
          shadowColor: palette.shadow,
        },
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.topRow}>
        <View style={[styles.pill, { backgroundColor: tint.bg, borderColor: tint.border }]}>
          <View style={[styles.dot, { backgroundColor: tint.text }]} />
          <Text style={[styles.pillLabel, { color: tint.text }]} numberOfLines={1}>
            {bill.category}
          </Text>
        </View>
        <View style={[styles.statusPill, { backgroundColor: statusTone.bg, borderColor: statusTone.border }]}>
          <Text style={[styles.statusLabel, { color: statusTone.text }]} numberOfLines={1}>
            {status}
          </Text>
        </View>
      </View>

      <Text style={[styles.title, { color: palette.text }]} numberOfLines={2}>
        {bill.title}
      </Text>

      {bill.billerName ? (
        <View style={styles.billerRow}>
          <Ionicons name="business-outline" size={14} color={palette.muted} />
          <Text style={[styles.biller, { color: palette.muted }]} numberOfLines={1}>
            {bill.billerName}
          </Text>
        </View>
      ) : null}

      <View style={styles.progressBlock}>
        <View style={[styles.track, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          <View
            style={[
              styles.fill,
              { backgroundColor: funded ? palette.primary : palette.accent ?? palette.primary, width: `${pct}%` },
            ]}
          />
        </View>
        <View style={styles.bottomRow}>
          <Text style={[styles.raised, { color: palette.text }]}>{formatNaira(raised)}</Text>
          <Text style={[styles.goal, { color: palette.muted }]} numberOfLines={1}>
            of {formatNaira(goal)}
          </Text>
          <Text style={[styles.pct, { color: funded ? palette.primary : palette.accent ?? palette.primary }]}>
            {pct}%
          </Text>
        </View>
      </View>

      <View style={[styles.footer, { borderTopColor: palette.border }]}>
        <Text style={[styles.footerLabel, { color: palette.muted }]}>View bill</Text>
        <Ionicons name="chevron-forward" size={16} color={palette.primary} />
      </View>
    </Pressable>
  );
}

function statusToneFor(status: string, palette: ReturnType<typeof usePalette>) {
  const key = (status ?? "").trim().toLowerCase();
  if (key.includes("paid") || key.includes("funded") || key.includes("settled") || key.includes("completed")) {
    return { bg: "#E4F7EE", text: "#0B6B4A", border: "#BFE9D8" };
  }
  if (key.includes("reject") || key.includes("flagged") || key.includes("decline")) {
    return { bg: "#FDECE6", text: "#A63A1F", border: "#F8CFC0" };
  }
  if (key.includes("pending") || key.includes("review")) {
    return { bg: "#FDF3E1", text: "#8A5A0B", border: "#F3DEB5" };
  }
  if (key.includes("approved") || key.includes("open") || key.includes("active")) {
    return { bg: "#EFE8FB", text: "#4B1E9E", border: "#DBCFF6" };
  }
  return { bg: palette.surface, text: palette.primary, border: palette.border };
}

const styles = StyleSheet.create({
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
  pressed: { opacity: 0.94, transform: [{ scale: 0.985 }] },
  topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.sm },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    maxWidth: "60%",
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  pillLabel: { fontSize: 12, fontWeight: "700", letterSpacing: 0.2 },
  statusPill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  statusLabel: { fontSize: 12, fontWeight: "700", textTransform: "capitalize", letterSpacing: 0.2 },
  title: { fontSize: 18, fontWeight: "800", lineHeight: 24 },
  billerRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  biller: { fontSize: 13, flex: 1 },
  progressBlock: { gap: spacing.xs, marginTop: spacing.xs },
  track: { height: 10, borderRadius: 999, borderWidth: 1, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 999 },
  bottomRow: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  raised: { fontSize: 16, fontWeight: "800" },
  goal: { fontSize: 13, flex: 1 },
  pct: { fontSize: 14, fontWeight: "800" },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    paddingTop: spacing.sm,
  },
  footerLabel: { fontSize: 13, fontWeight: "600" },
});
