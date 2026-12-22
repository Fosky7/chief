import { ActivityIndicator, Pressable, StyleSheet, Text } from "react-native";
import { tapFeedback } from "@/lib/device/haptics";
import { radius, spacing, usePalette } from "@/lib/theme";

interface Props {
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "ghost";
  /** `sm` is for compact inline actions such as remove/retry on a file row. */
  size?: "md" | "sm";
  busy?: boolean;
  disabled?: boolean;
}

export function Button({
  label,
  onPress,
  variant = "primary",
  size = "md",
  busy = false,
  disabled = false,
}: Props) {
  const palette = usePalette();
  const primary = variant === "primary";
  const ghost = variant === "ghost";
  const inactive = busy || disabled;
  const textColor = primary ? palette.onPrimary : ghost ? palette.primary : palette.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy }}
      disabled={inactive}
      onPress={() => { tapFeedback(); onPress(); }}
      style={({ pressed }) => [
        styles.base,
        size === "sm" ? styles.compact : null,
        primary ? [styles.primary, { shadowColor: palette.shadow ?? "#4C1D95" }] : null,
        {
          backgroundColor: primary ? palette.primary : ghost ? "transparent" : palette.surface,
          borderColor: primary ? palette.primary : ghost ? "transparent" : palette.border,
        },
        pressed ? (primary ? styles.pressed : styles.pressedSoft) : null,
        inactive && styles.dimmed,
      ]}
    >
      {busy
        ? <ActivityIndicator color={textColor} />
        : <Text style={[styles.label, size === "sm" ? styles.compactLabel : null, { color: textColor }]}>{label}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 52,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
  },
  primary: {
    shadowColor: "#4C1D95",
    shadowOpacity: 0.28,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  compact: { minHeight: 40, paddingHorizontal: spacing.md, borderRadius: radius.sm },
  compactLabel: { fontSize: 14 },
  pressed: { opacity: 0.94, transform: [{ scale: 0.98 }] },
  pressedSoft: { opacity: 0.86, transform: [{ scale: 0.99 }] },
  dimmed: { opacity: 0.6 },
  label: { fontSize: 16, fontWeight: "700", letterSpacing: 0.2 },
});
