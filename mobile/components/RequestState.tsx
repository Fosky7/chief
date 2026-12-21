import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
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

/** Shown when a fetch succeeded but returned nothing. */
export function EmptyState({ title, message }: { title: string; message?: string }) {
  const palette = usePalette();
  return (
    <View style={styles.center}>
      <Text style={[styles.title, { color: palette.text }]}>{title}</Text>
      {message ? <Text style={[styles.label, { color: palette.muted }]}>{message}</Text> : null}
    </View>
  );
}

/** Shown when a fetch failed. Never renders raw backend error text. */
export function ErrorState({ message, onRetry }: { message?: string; onRetry?: () => void }) {
  const palette = usePalette();
  return (
    <View accessibilityRole="alert" style={[styles.box, { borderColor: palette.danger, backgroundColor: palette.surface }]}>
      <Text style={[styles.title, { color: palette.danger }]}>{message ?? "Something went wrong."}</Text>
      <Text style={[styles.label, { color: palette.muted }]}>Please try again.</Text>
      {onRetry ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Try again"
          onPress={onRetry}
          style={[styles.retry, { borderColor: palette.border, backgroundColor: palette.background }]}
        >
          <Text style={[styles.retryLabel, { color: palette.text }]}>Try again</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Shown on screens that need an account when nobody is signed in. */
export function SignInPrompt({ message, actionLabel = "Sign in", onSignIn }: { message: string; actionLabel?: string; onSignIn: () => void }) {
  const palette = usePalette();
  return (
    <View style={[styles.box, { borderColor: palette.border, backgroundColor: palette.surface }]}>
      <Text style={[styles.title, { color: palette.text }]}>Sign in to continue</Text>
      <Text style={[styles.label, { color: palette.muted }]}>{message}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={actionLabel}
        onPress={onSignIn}
        style={[styles.retry, { borderColor: palette.primary, backgroundColor: palette.primary }]}
      >
        <Text style={[styles.retryLabel, { color: palette.onPrimary }]}>{actionLabel}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center", paddingVertical: spacing.xl, gap: spacing.sm },
  box: { borderWidth: 1, borderRadius: radius.md, padding: spacing.md, gap: spacing.sm },
  title: { fontSize: 16, fontWeight: "700", textAlign: "center" },
  label: { fontSize: 14, lineHeight: 20, textAlign: "center" },
  retry: { minHeight: 44, borderRadius: radius.md, borderWidth: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.md },
  retryLabel: { fontSize: 15, fontWeight: "600" },
});
