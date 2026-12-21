import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { usePalette } from "@/lib/theme";

/** Brand-styled funding progress bar. Value is clamped to 0–100. */
export function ProgressBar({
  percent,
  accessibilityLabel = "Funding progress",
  style,
}: {
  percent: number;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const palette = usePalette();
  const safe = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(safe) }}
      style={[styles.track, { backgroundColor: palette.surface, borderColor: palette.border }, style]}
    >
      <View style={[styles.fill, { width: `${safe}%`, backgroundColor: palette.primary }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 10, borderRadius: 999, borderWidth: 1, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 999 },
});
