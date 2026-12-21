import { useState } from "react";
import { StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { radius, spacing, usePalette } from "@/lib/theme";

export function TextField({ label, style, onFocus, onBlur, ...input }: TextInputProps & { label: string }) {
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.group}>
      <Text style={[styles.label, { color: focused ? palette.primary : palette.text }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={palette.muted}
        onFocus={(e) => { setFocused(true); onFocus?.(e); }}
        onBlur={(e) => { setFocused(false); onBlur?.(e); }}
        style={[
          styles.input,
          {
            color: palette.text,
            borderColor: focused ? palette.primary : palette.border,
            backgroundColor: focused ? palette.background : palette.surface,
            shadowColor: palette.shadow ?? "#4C1D95",
          },
          focused ? styles.glow : null,
          style,
        ]}
        {...input}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.xs },
  label: { fontSize: 14, fontWeight: "600" },
  input: {
    minHeight: 54,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    fontSize: 16,
  },
  glow: {
    borderWidth: 1.5,
    shadowOpacity: 0.3,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 0 },
    elevation: 2,
  },
});
