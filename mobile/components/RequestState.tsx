import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { tapFeedback } from "@/lib/device/haptics";
import { radius, spacing, usePalette } from "@/lib/theme";

/** Shown while a screen is fetching its data. */
export function LoadingState({ label = "Loading…" }: { label?: string }) {
  const palette = usePalette();
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={label} style={styles.center}>
      <ActivityIndicator color={palette.primary} />
      <Text style={[styles.label, { color: palette.muted }]}>{label}</Text>
    </View>
  );
}

/** Soft placeholder block shown while a bill banner or section loads. */
export function BannerSkeleton({ height = 200 }: { height?: number }) {
  const palette = usePalette();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.skeleton, { height, backgroundColor: palette.surface, borderColor: palette.border }]}
    />
  );
}

/** Shown when a fetch succeeded but returned nothing. */
export function EmptyState({
  title,
  message,
  icon = "✦",
}: {
  title: string;
  message?: string;
  icon?: string;
}) {
  const palette = usePalette();
  const glyph = icon && icon.length <= 2 && /[^\w\s]/.test(icon) ? icon : null;
  return (
    <View
      style={[
        styles.emptyCard,
        { backgroundColor: palette.background, borderColor: palette.border, shadowColor: palette.shadow },
      ]}
    >
      <View style={[styles.iconWell, { backgroundColor: palette.surface, borderColor: palette.border }]}>
        {glyph ? (
          <Text style={[styles.iconGlyph, { color: palette.primary }]}>{glyph}</Text>
        ) : (
          <Ionicons name="sparkles-outline" size={26} color={palette.primary} />
        )}
      </View>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
        {title}
      </Text>
      {message ? <Text style={[styles.label, { color: palette.muted }]}>{message}</Text> : null}
    </View>
  );
}

/** Shown when a fetch failed. Never renders raw backend error text. */
export function ErrorState({
  message,
  hint,
  onRetry,
}: {
  message?: string;
  hint?: string;
  onRetry?: () => void;
}) {
  const palette = usePalette();
  return (
    <View
      accessibilityRole="alert"
      style={[
        styles.box,
        { borderColor: palette.danger, backgroundColor: palette.background, shadowColor: palette.shadow },
      ]}
    >
      <View style={[styles.iconWell, styles.iconWellSmall, { backgroundColor: "#FDECE6", borderColor: "#F8CFC0" }]}>
        <Ionicons name="cloud-offline-outline" size={24} color={palette.danger} />
      </View>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.danger }]}>
        {message ?? "Something went wrong."}
      </Text>
      <Text style={[styles.label, { color: palette.muted }]}>
        {hint ?? "Check your connection and try again."}
      </Text>
      {onRetry ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Try again"
          onPress={() => {
            tapFeedback();
            onRetry();
          }}
          style={({ pressed }) => [
            styles.retry,
            { borderColor: palette.primary, backgroundColor: palette.primary },
            pressed && styles.retryPressed,
          ]}
        >
          <Text style={[styles.retryLabel, { color: palette.onPrimary }]}>Try again</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Shown on screens that need an account when nobody is signed in. */
export function SignInPrompt({
  message,
  actionLabel = "Sign in",
  onSignIn,
}: {
  message: string;
  actionLabel?: string;
  onSignIn: () => void;
}) {
  const palette = usePalette();
  return (
    <View
      style={[
        styles.box,
        { borderColor: palette.border, backgroundColor: palette.background, shadowColor: palette.shadow },
      ]}
    >
      <View style={[styles.iconWell, styles.iconWellSmall, { backgroundColor: palette.surface, borderColor: palette.border }]}>
        <Ionicons name="person-circle-outline" size={26} color={palette.primary} />
      </View>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
        Sign in to continue
      </Text>
      <Text style={[styles.label, { color: palette.muted }]}>{message}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={actionLabel}
        onPress={() => {
          tapFeedback();
          onSignIn();
        }}
        style={({ pressed }) => [
          styles.retry,
          { borderColor: palette.primary, backgroundColor: palette.primary },
          pressed && styles.retryPressed,
        ]}
      >
        <Text style={[styles.retryLabel, { color: palette.onPrimary }]}>{actionLabel}</Text>
      </Pressable>
    </View>
  );
}

/**
 * Shown when the viewer is signed in but is not allowed to see something —
 * for example private proof evidence that belongs to another account. It
 * never pretends the content is missing and never offers a retry that
 * cannot succeed.
 */
export function PermissionState({
  title = "You don't have access to this",
  message,
  icon = "lock-closed-outline",
}: {
  title?: string;
  message: string;
  icon?: keyof typeof Ionicons.glyphMap;
}) {
  const palette = usePalette();
  return (
    <View
      accessibilityRole="alert"
      style={[
        styles.box,
        { borderColor: palette.border, backgroundColor: palette.surface, shadowColor: palette.shadow },
      ]}
    >
      <View style={[styles.iconWell, styles.iconWellSmall, { backgroundColor: palette.background, borderColor: palette.border }]}>
        <Ionicons name={icon} size={24} color={palette.primary} />
      </View>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
        {title}
      </Text>
      <Text style={[styles.label, { color: palette.muted }]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center", paddingVertical: spacing.xl, gap: spacing.sm },
  skeleton: { borderRadius: radius.lg, borderWidth: 1 },
  emptyCard: {
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
    alignItems: "center",
    gap: spacing.sm,
    shadowOpacity: 0.08,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  iconWell: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.xs,
  },
  iconWellSmall: { width: 52, height: 52, borderRadius: 26 },
  selfCenter: { alignSelf: "center" },
  iconGlyph: { fontSize: 26, fontWeight: "800" },
  box: {
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
    alignItems: "stretch",
    shadowOpacity: 0.08,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  title: { fontSize: 17, fontWeight: "800", textAlign: "center" },
  label: { fontSize: 14, lineHeight: 20, textAlign: "center" },
  retry: {
    minHeight: 50,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
    marginTop: spacing.xs,
  },
  retryPressed: { opacity: 0.9, transform: [{ scale: 0.985 }] },
  retryLabel: { fontSize: 15, fontWeight: "700", letterSpacing: 0.2 },
});
