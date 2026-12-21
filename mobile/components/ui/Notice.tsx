import { StyleSheet, Text, View } from "react-native";
import { radius, spacing, usePalette } from "@/lib/theme";

/** A short message box: information by default, or an error. */
export function Notice({ text, tone = "info" }: { text: string; tone?: "info" | "error" }) {
  const palette = usePalette();
  const isError = tone === "error";
  const color = isError ? palette.danger : palette.text;
  const accent = isError ? palette.danger : palette.primary;
  return (
    <View
      accessibilityRole={isError ? "alert" : "text"}
      style={[styles.box, { borderColor: palette.border, backgroundColor: palette.surface }]}
    >
      <View style={[styles.accent, { backgroundColor: accent }]} />
      <Text style={[styles.text, { color }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: "row",
    alignItems: "stretch",
    borderWidth: 1,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
    overflow: "hidden",
  },
  accent: { width: 4, borderRadius: radius.sm },
  text: { flex: 1, fontSize: 15, lineHeight: 21, fontWeight: "500" },
});
