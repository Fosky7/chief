import { Pressable, StyleSheet, Text, View } from "react-native";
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
  const statusColor =
    status === "paid" || status === "funded"
      ? palette.primary
      : status === "rejected"
        ? palette.danger
        : palette.muted;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${bill.title}, ${formatNaira(raised)} raised of ${formatNaira(goal)}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: palette.surface, borderColor: palette.border, shadowColor: palette.shadow },
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.topRow}>
        <View style={[styles.pill, { backgroundColor: tint.bg, borderColor: tint.border }]}>
          <Text style={[styles.pillLabel, { color: tint.text }]} numberOfLines={1}>
            {bill.category}
          </Text>
        </View>
        <Text style={[styles.status, { color: statusColor }]}>{status}</Text>
      </View>

      <Text style={[styles.title, { color: palette.text }]} numberOfLines={2}>
        {bill.title}
      </Text>

      {bill.billerName ? (
        <Text style={[styles.biller, { color: palette.muted }]} numberOfLines={1}>
          {bill.billerName}
        </Text>
      ) : null}

      <View style={[styles.track, { backgroundColor: palette.border }]}>
        <View style={[styles.fill, { backgroundColor: palette.accent, width: `${pct}%` }]} />
      </View>

      <View style={styles.bottomRow}>
        <Text style={[styles.raised, { color: palette.text }]}>{formatNaira(raised)}</Text>
        <Text style={[styles.goal, { color: palette.muted }]}>of {formatNaira(goal)}</Text>
        <Text style={[styles.pct, { color: palette.accent }]}>{pct}%</Text>
      </View>
    </Pressable>
  );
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
  pressed: { opacity: 0.85, transform: [{ scale: 0.995 }] },
  topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.sm },
  pill: { borderWidth: 1, borderRadius: radius.lg, paddingHorizontal: 10, paddingVertical: 4, maxWidth: "65%" },
  pillLabel: { fontSize: 12, fontWeight: "700", letterSpacing: 0.3 },
  status: { fontSize: 12, fontWeight: "700", textTransform: "capitalize" },
  title: { fontSize: 18, fontWeight: "700", lineHeight: 24 },
  biller: { fontSize: 13 },
  track: { height: 8, borderRadius: 4, overflow: "hidden", marginTop: spacing.xs },
  fill: { height: 8, borderRadius: 4 },
  bottomRow: { flexDirection: "row", alignItems: "center", gap: spacing.xs, marginTop: spacing.xs },
  raised: { fontSize: 16, fontWeight: "800" },
  goal: { fontSize: 13, flex: 1 },
  pct: { fontSize: 14, fontWeight: "800" },
});
