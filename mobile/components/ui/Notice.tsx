import { StyleSheet, Text, View } from "react-native";
import { brand, radius, spacing, usePalette } from "@/lib/theme";

type NoticeTone = "info" | "error" | "success" | "warning";

/** A short message box: information by default, an error, or a plain outcome. */
export function Notice({
  text,
  tone = "info",
  title,
}: {
  text: string;
  tone?: NoticeTone;
  title?: string;
}) {
  const palette = usePalette();
  const isError = tone === "error";
  const accent =
    tone === "error"
      ? palette.danger
      : tone === "success"
        ? palette.mode === "dark"
          ? "#6FE0B2"
          : brand.emerald.text
        : tone === "warning"
          ? palette.mode === "dark"
            ? "#F5BC6A"
            : brand.amber.text
          : palette.primary;
  return (
    <View
      accessibilityRole={isError ? "alert" : "text"}
      style={[styles.box, { borderColor: palette.border, backgroundColor: palette.surface }]}
    >
      <View style={[styles.accent, { backgroundColor: accent }]} />
      <View style={styles.body}>
        {title ? (
          <Text style={[styles.title, { color: tone === "error" ? palette.danger : palette.text }]}>{title}</Text>
        ) : null}
        <Text style={[styles.text, { color: isError ? palette.danger : palette.text }]}>{text}</Text>
      </View>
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
  body: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: "800", lineHeight: 20 },
  text: { flex: 1, fontSize: 15, lineHeight: 21, fontWeight: "500" },
});
