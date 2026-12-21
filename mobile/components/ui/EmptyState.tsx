import type { ComponentProps } from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Button } from "@/components/ui/Button";
import { radius, spacing, usePalette } from "@/lib/theme";

type IconName = ComponentProps<typeof Ionicons>["name"];

export function EmptyState({
  icon = "information-circle-outline",
  title,
  message,
  actionLabel,
  onAction,
  style,
}: {
  icon?: IconName;
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const palette = usePalette();
  return (
    <View
      style={[
        styles.wrap,
        { backgroundColor: palette.surface, borderColor: palette.border, shadowColor: palette.shadow },
        style,
      ]}
    >
      <View style={[styles.iconRing, { backgroundColor: palette.background, borderColor: palette.border }]}>
        <Ionicons name={icon} size={30} color={palette.primary} />
      </View>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
        {title}
      </Text>
      <Text style={[styles.message, { color: palette.muted }]}>{message}</Text>
      {actionLabel && onAction ? <Button label={actionLabel} onPress={onAction} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
    shadowOpacity: 0.08,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  iconRing: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.xs,
  },
  title: { fontSize: 18, fontWeight: "800", textAlign: "center" },
  message: { fontSize: 15, lineHeight: 22, textAlign: "center" },
});
