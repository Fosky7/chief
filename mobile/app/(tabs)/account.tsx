import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { Screen } from "@/components/ui/Screen";
import { SignInPrompt } from "@/components/RequestState";
import { resultFeedback } from "@/lib/device/haptics";
import { useSession } from "@/lib/session";
import { radius, spacing, usePalette } from "@/lib/theme";

/** First letter of the signed-in email, for the profile badge. */
function initialFor(email: string | undefined): string {
  const text = (email ?? "").trim();
  return text ? text[0].toUpperCase() : "C";
}

export default function AccountScreen() {
  const palette = usePalette();
  const router = useRouter();
  const { session, loading, accountsAvailable, signOut } = useSession();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function handleSignOut() {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await signOut();
      resultFeedback(true);
    } catch {
      resultFeedback(false);
      setMessage("Could not sign you out right now. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <View style={styles.header}>
        <Text style={[styles.eyebrow, { color: palette.primary }]}>CHIEF</Text>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
          Account
        </Text>
        <View style={[styles.rule, { backgroundColor: palette.accent }]} />
      </View>

      {!accountsAvailable ? (
        <Notice text="This app has no accounts yet. They appear here once the website has a backend." />
      ) : loading ? (
        <Notice text="Checking your session…" />
      ) : session ? (
        <>
          <View
            style={[
              styles.card,
              { backgroundColor: palette.surface, borderColor: palette.border, shadowColor: palette.shadow },
            ]}
          >
            <View style={[styles.badge, { backgroundColor: palette.primary, shadowColor: palette.shadow }]}>
              <Text style={[styles.badgeText, { color: palette.onPrimary }]}>
                {initialFor(session.user?.email)}
              </Text>
            </View>
            <View style={styles.profileText}>
              <Text style={[styles.name, { color: palette.text }]} numberOfLines={1}>
                {session.user?.email ?? "Signed in"}
              </Text>
              <Text style={[styles.muted, { color: palette.muted }]}>
                Signed in with the same account as the website.
              </Text>
            </View>
          </View>

          {message ? <Notice text={message} tone="error" /> : null}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go to your dashboard"
            onPress={() => router.push("/dashboard")}
            style={({ pressed }) => [
              styles.linkRow,
              { backgroundColor: palette.surface, borderColor: palette.border, shadowColor: palette.shadow },
              pressed && styles.pressed,
            ]}
          >
            <View style={[styles.linkIcon, { backgroundColor: palette.background, borderColor: palette.border }]}>
              <Text style={[styles.linkGlyph, { color: palette.primary }]}>₦</Text>
            </View>
            <View style={styles.linkText}>
              <Text style={[styles.linkLabel, { color: palette.text }]}>Your dashboard</Text>
              <Text style={[styles.linkHint, { color: palette.muted }]}>Track your bills</Text>
            </View>
            <Text style={[styles.chevron, { color: palette.primary }]}>›</Text>
          </Pressable>

          <Button label="Sign out" variant="secondary" busy={busy} disabled={busy} onPress={() => void handleSignOut()} />
        </>
      ) : (
        <>
          <View style={[styles.panel, { backgroundColor: palette.surface, borderColor: palette.border, shadowColor: palette.shadow }]}>
            <Text style={[styles.panelGlyph, { color: palette.primary }]}>👤</Text>
            <Text style={[styles.body, { color: palette.muted }]}>
              Sign in or create a Chief account to submit bills, track them and donate.
            </Text>
          </View>
          <SignInPrompt
            message="Use the same email and password as the Chief website."
            onSignIn={() => router.push("/sign-in")}
          />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.xs, marginBottom: spacing.xs },
  eyebrow: { fontSize: 12, fontWeight: "800", letterSpacing: 1.6 },
  title: { fontSize: 28, fontWeight: "800" },
  rule: { width: 48, height: 4, borderRadius: 2, marginTop: spacing.xs },
  body: { fontSize: 16, lineHeight: 23, textAlign: "center" },
  panel: {
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
    alignItems: "center",
    gap: spacing.sm,
    shadowOpacity: 0.08,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  panelGlyph: { fontSize: 28, fontWeight: "800" },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
    shadowOpacity: 0.1,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  badge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    shadowOpacity: 0.28,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  badgeText: { fontSize: 22, fontWeight: "800" },
  profileText: { flex: 1, gap: spacing.xs },
  name: { fontSize: 17, fontWeight: "800" },
  muted: { fontSize: 14, lineHeight: 20 },
  linkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
    shadowOpacity: 0.08,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  linkIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  linkGlyph: { fontSize: 18, fontWeight: "800" },
  linkText: { flex: 1, gap: 2 },
  pressed: { opacity: 0.75 },
  linkLabel: { fontSize: 16, fontWeight: "700" },
  linkHint: { fontSize: 14 },
  chevron: { fontSize: 24, fontWeight: "700" },
});
