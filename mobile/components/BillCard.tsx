import { Pressable, StyleSheet, Text, View } from "react-native";
import { formatNaira, progressPercent, type Bill } from "@/lib/types";
import { radius, spacing, usePalette } from "@/lib/theme";

interface Props {
  bill: Bill;
  onPress: () => void;
}

/** The shared bill summary card used by list and detail screens. */
export function BillCard({ bill, onPress }: Props) {
  const palette = usePalette();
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
        { backgroundColor: palette.surface, borderColor: palette.border },
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.topRow}>
        <Text style={[styles.category, { color: palette.muted }]}>{bill.category}</Text>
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
        <View style={[styles.fill, { backgroundColor: palette.primary, width: `${pct}%` }]} />
      </View>

      <View style={styles.bottomRow}>
        <Text style={[styles.raised, { color: palette.text }]}>{formatNaira(raised)}</Text>
        <Text style={[styles.goal, { color: palette.muted }]}>of {formatNaira(goal)}</Text>
        <Text style={[styles.pct, { color: palette.primary }]}>{pct}%</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  pressed: { opacity: 0.75 },
  topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  category: { fontSize: 12, fontWeight: "600", textTransform: "uppercase", letterSpacing: 0.5 },
  status: { fontSize: 12, fontWeight: "600", textTransform: "capitalize" },
  title: { fontSize: 18, fontWeight: "700", lineHeight: 24 },
  biller: { fontSize: 13 },
  track: { height: 8, borderRadius: 4, overflow: "hidden", marginTop: spacing.xs },
  fill: { height: 8, borderRadius: 4 },
  bottomRow: { flexDirection: "row", alignItems: "center", gap: spacing.xs, marginTop: spacing.xs },
  raised: { fontSize: 15, fontWeight: "700" },
  goal: { fontSize: 13, flex: 1 },
  pct: { fontSize: 14, fontWeight: "700" },
});
