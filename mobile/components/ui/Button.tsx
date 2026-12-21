import { ActivityIndicator, Pressable, StyleSheet, Text } from "react-native";
import { tapFeedback } from "@/lib/device/haptics";
import { radius, spacing, usePalette } from "@/lib/theme";

interface Props {
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary";
  busy?: boolean;
  disabled?: boolean;
}

export function Button({ label, onPress, variant = "primary", busy = false, disabled = false }: Props) {
  const palette = usePalette();
  const primary = variant === "primary";
  const inactive = busy || disabled;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy }}
      disabled={inactive}
      onPress={() => { tapFeedback(); onPress(); }}
      style={({ pressed }) => [
        styles.base,
        primary ? styles.primary : null,
        { backgroundColor: primary ? palette.primary : palette.surface, borderColor: primary ? palette.primary : palette.border },
        pressed && styles.pressed,
        inactive && styles.dimmed,
      ]}
    >
      {busy
        ? <ActivityIndicator color={primary ? palette.onPrimary : palette.text} />
        : <Text style={[styles.label, { color: primary ? palette.onPrimary : palette.text }]}>{label}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { minHeight: 52, borderRadius: radius.md, borderWidth: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.lg },
  primary: {
    shadowColor: "#4C1D95",
    shadowOpacity: 0.28,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  pressed: { opacity: 0.9, transform: [{ scale: 0.99 }] },
  dimmed: { opacity: 0.6 },
  label: { fontSize: 16, fontWeight: "700", letterSpacing: 0.2 },
});
