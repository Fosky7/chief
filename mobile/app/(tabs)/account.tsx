import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Button } from "@/components/ui/Button";
import { Card, InnerPanel, StatusBadge } from "@/components/ui/Card";
import { Notice } from "@/components/ui/Notice";
import { Screen } from "@/components/ui/Screen";
import { EmptyState, LoadingState, SignInPrompt } from "@/components/RequestState";
import { resultFeedback, tapFeedback } from "@/lib/device/haptics";
import { useSession } from "@/lib/session";
import { radius, spacing, usePalette } from "@/lib/theme";

/** First letter of the signed-in email, for the profile badge. */
function initialFor(email: string | undefined): string {
  const text = (email ?? "").trim();
  return text ? text[0].toUpperCase() : "C";
}

/** A tappable settings row with a tinted icon well and chevron. */
function SettingsRow({
  icon,
  label,
  hint,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  hint: string;
  onPress: () => void;
}) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        tapFeedback();
        onPress();
      }}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: palette.background, borderColor: palette.border, shadowColor: palette.shadow },
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.rowIcon, { backgroundColor: palette.surface, borderColor: palette.border }]}>
        <Ionicons name={icon} size={20} color={palette.primary} />
      </View>
      <View style={styles.rowText}>
        <Text style={[styles.rowLabel, { color: palette.text }]}>{label}</Text>
        <Text style={[styles.rowHint, { color: palette.muted }]}>{hint}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={palette.primary} />
    </Pressable>
  );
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

  const header = (
    <View style={styles.header}>
      <View style={styles.heroRow}>
        <View style={[styles.iconWell, { backgroundColor: palette.primary, shadowColor: palette.shadow }]}>
          <Ionicons name="person" size={24} color={palette.onPrimary} />
        </View>
        <View style={styles.heroText}>
          <Text style={[styles.eyebrow, { color: palette.primary }]}>CHIEF</Text>
          <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
            Account
          </Text>
        </View>
      </View>
      <Text style={[styles.subtitle, { color: palette.muted }]}>
        Your Chief profile and settings, shared with the website.
      </Text>
    </View>
  );

  return (
    <Screen>
      {header}

      {!accountsAvailable ? (
        <EmptyState
          icon="cloud-offline-outline"
          title="Accounts are not available"
          message="They appear here once the website has a backend."
        />
      ) : loading ? (
        <LoadingState label="Checking your session…" />
      ) : session ? (
        <>
          <Card style={styles.profileCard}>
            <View style={styles.profileTop}>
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
            <InnerPanel style={styles.profilePanel}>
              <StatusBadge status="approved" label="Signed in" />
              <Text style={[styles.panelHint, { color: palette.muted }]}>
                You can submit bills, track them and donate.
              </Text>
            </InnerPanel>
          </Card>

          {message ? <Notice text={message} tone="error" /> : null}

          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: palette.text }]}>Shortcuts</Text>
            <SettingsRow
              icon="briefcase-outline"
              label="Your dashboard"
              hint="Track your bills"
              onPress={() => router.push("/dashboard")}
            />
            <SettingsRow
              icon="receipt-outline"
              label="Discover bills"
              hint="Browse community bills"
              onPress={() => router.push("/discover")}
            />
            <SettingsRow
              icon="podium-outline"
              label="Leaderboard"
              hint="See top supporters"
              onPress={() => router.push("/leaderboard")}
            />
          </View>

          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: palette.text }]}>Session</Text>
            <Card tone="muted" style={styles.sessionCard}>
              <Text style={[styles.sessionBody, { color: palette.muted }]}>
                Signing out ends this session on this device. You can sign back in with the same
                account any time.
              </Text>
              <Button
                label="Sign out"
                variant="secondary"
                busy={busy}
                disabled={busy}
                onPress={() => void handleSignOut()}
              />
            </Card>
          </View>
        </>
      ) : (
        <>
          <Card style={styles.signedOutCard}>
            <View style={[styles.iconCircle, { backgroundColor: palette.surface, borderColor: palette.border }]}>
              <Ionicons name="person-circle-outline" size={30} color={palette.primary} />
            </View>
            <Text style={[styles.signedOutTitle, { color: palette.text }]}>You are signed out</Text>
            <Text style={[styles.signedOutBody, { color: palette.muted }]}>
              Sign in or create a Chief account to submit bills, track them and donate.
            </Text>
          </Card>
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
  heroRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm + 4 },
  iconWell: {
    width: 52,
    height: 52,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    shadowOpacity: 0.22,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 4,
  },
  heroText: { flex: 1, gap: 2 },
  eyebrow: { fontSize: 12, fontWeight: "800", letterSpacing: 1.6 },
  title: { fontSize: 26, fontWeight: "800" },
  subtitle: { fontSize: 15, lineHeight: 21, marginTop: spacing.xs },
  profileCard: { gap: spacing.md },
  profileTop: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  profileText: { flex: 1, gap: spacing.xs },
  name: { fontSize: 17, fontWeight: "800" },
  muted: { fontSize: 14, lineHeight: 20 },
  profilePanel: { gap: spacing.sm },
  panelHint: { fontSize: 13.5, lineHeight: 19 },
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
  linkLabel: { fontSize: 16, fontWeight: "700" },
  linkHint: { fontSize: 13.5, lineHeight: 19 },
  chevron: { fontSize: 24, fontWeight: "700" },
  pressed: { opacity: 0.94, transform: [{ scale: 0.985 }] },
  section: { gap: spacing.sm },
  sectionTitle: { fontSize: 16, fontWeight: "800", letterSpacing: -0.2 },
  row: {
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
  rowIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  rowText: { flex: 1, gap: 2 },
  rowLabel: { fontSize: 16, fontWeight: "700" },
  rowHint: { fontSize: 13.5, lineHeight: 19 },
  sessionCard: { gap: spacing.md },
  sessionBody: { fontSize: 14, lineHeight: 20 },
  signedOutCard: { alignItems: "center", gap: spacing.sm, paddingVertical: spacing.lg },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.xs,
  },
  signedOutTitle: { fontSize: 17, fontWeight: "800", textAlign: "center" },
  signedOutBody: { fontSize: 14, lineHeight: 20, textAlign: "center" },
});
