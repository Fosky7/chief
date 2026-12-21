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
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
        Account
      </Text>

      {!accountsAvailable ? (
        <Notice text="This app has no accounts yet. They appear here once the website has a backend." />
      ) : loading ? (
        <Notice text="Checking your session…" />
      ) : session ? (
        <>
          <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            <View style={[styles.badge, { backgroundColor: palette.primary }]}>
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
              { backgroundColor: palette.surface, borderColor: palette.border },
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.linkLabel, { color: palette.text }]}>Your dashboard</Text>
            <Text style={[styles.linkHint, { color: palette.muted }]}>Track your bills</Text>
          </Pressable>

          <Button label="Sign out" variant="secondary" busy={busy} disabled={busy} onPress={() => void handleSignOut()} />
        </>
      ) : (
        <>
          <Text style={[styles.body, { color: palette.muted }]}>
            Sign in or create a Chief account to submit bills, track them and donate.
          </Text>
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
  title: { fontSize: 28, fontWeight: "700" },
  body: { fontSize: 16, lineHeight: 23 },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
  },
  badge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { fontSize: 20, fontWeight: "800" },
  profileText: { flex: 1, gap: spacing.xs },
  name: { fontSize: 16, fontWeight: "700" },
  muted: { fontSize: 14, lineHeight: 20 },
  linkRow: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  pressed: { opacity: 0.75 },
  linkLabel: { fontSize: 16, fontWeight: "700" },
  linkHint: { fontSize: 14 },
});
