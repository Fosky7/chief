import { useEffect, useState } from "react";
import { Link, useRouter } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Notice } from "@/components/ui/Notice";
import { Screen } from "@/components/ui/Screen";
import { TextField } from "@/components/ui/TextField";
import { useSession } from "@/lib/session";
import { radius, spacing, usePalette } from "@/lib/theme";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The brand tile: Chief violet square with the graduation-cap mark. */
function BrandMark() {
  const palette = usePalette();
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="Chief logo"
      style={[
        styles.mark,
        { backgroundColor: palette.primary, borderColor: palette.border, shadowColor: palette.shadow },
      ]}
    >
      <Ionicons name="school" size={30} color={palette.onPrimary} />
    </View>
  );
}

export default function SignInScreen() {
  const palette = usePalette();
  const router = useRouter();
  const { session, loading, accountsAvailable, signIn, signUp } = useSession();

  const [mode, setMode] = useState<"signIn" | "signUp">("signIn");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  // Once a session exists, leave the sign-in screen.
  useEffect(() => {
    if (!loading && session) {
      router.replace("/(tabs)");
    }
  }, [loading, session, router]);

  async function submit() {
    if (busy) return;
    setError(null);
    setInfo(null);
    const cleanEmail = email.trim();
    if (!EMAIL_PATTERN.test(cleanEmail)) {
      setError("Please enter a valid email address.");
      return;
    }
    if (password.length < 6) {
      setError("Please enter a password of at least 6 characters.");
      return;
    }
    if (!accountsAvailable) {
      setError("Accounts are not available right now.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "signIn") {
        const problem = await signIn(cleanEmail, password);
        if (problem) {
          setError("Could not sign you in. Please check your email and password.");
          return;
        }
      } else {
        const problem = await signUp(cleanEmail, password);
        if (problem) {
          setError("Could not create your account. Please try again.");
          return;
        }
        setInfo("Account created. Check your email if confirmation is needed, then sign in.");
        setMode("signIn");
      }
    } catch {
      setError("Something went wrong while connecting. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <View style={styles.header}>
        <BrandMark />
        <Text style={[styles.eyebrow, { color: palette.primary }]}>CHIEF</Text>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
          {mode === "signIn" ? "Sign in to Chief" : "Create your Chief account"}
        </Text>
        <Text style={[styles.subtitle, { color: palette.muted }]}>
          Use the same email and password as the Chief website.
        </Text>
      </View>

      {!accountsAvailable ? (
        <Notice text="Accounts are not available right now. Please try again later." tone="error" />
      ) : null}

      <Card style={styles.formCard}>
        <View style={styles.formHead}>
          <View
            style={[styles.iconWell, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <Ionicons
              name={mode === "signIn" ? "log-in-outline" : "person-add-outline"}
              size={20}
              color={palette.primary}
            />
          </View>
          <View style={styles.formHeadText}>
            <Text style={[styles.formTitle, { color: palette.text }]}>
              {mode === "signIn" ? "Welcome back" : "New here?"}
            </Text>
            <Text style={[styles.formHint, { color: palette.muted }]}>
              {mode === "signIn"
                ? "Sign in to submit bills, track them and donate."
                : "Create an account to submit a bill for review."}
            </Text>
          </View>
        </View>

        <View style={styles.form}>
          <TextField
            label="Email"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="emailAddress"
            placeholder="you@example.com"
            editable={!busy}
          />
          <TextField
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="password"
            placeholder="Your password"
            editable={!busy}
            onSubmitEditing={submit}
            returnKeyType="go"
          />
        </View>
      </Card>

      {error ? <Notice text={error} tone="error" /> : null}
      {info ? <Notice text={info} /> : null}

      <View style={styles.ctaBlock}>
        <Button
          label={mode === "signIn" ? "Sign in" : "Create account"}
          onPress={submit}
          busy={busy}
          disabled={!accountsAvailable}
        />
        <Button
          label={mode === "signIn" ? "Create an account instead" : "I already have an account"}
          variant="secondary"
          onPress={() => {
            setError(null);
            setInfo(null);
            setMode(mode === "signIn" ? "signUp" : "signIn");
          }}
          disabled={busy}
        />
      </View>

      <View style={styles.footer}>
        <Link href="/(tabs)" style={[styles.link, { color: palette.muted }]}>
          Continue without signing in
        </Link>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { alignItems: "center", gap: spacing.xs, paddingTop: spacing.lg, paddingBottom: spacing.xs },
  mark: {
    width: 64,
    height: 64,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.sm,
    shadowOpacity: 0.26,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 5,
  },
  eyebrow: { fontSize: 12, fontWeight: "800", letterSpacing: 1.6 },
  title: { fontSize: 24, fontWeight: "800", letterSpacing: -0.3, textAlign: "center" },
  subtitle: { fontSize: 15, lineHeight: 21, textAlign: "center", paddingHorizontal: spacing.sm },
  formCard: { gap: spacing.md },
  formHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm + 4 },
  iconWell: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  formHeadText: { flex: 1, gap: 2 },
  formTitle: { fontSize: 16, fontWeight: "800" },
  formHint: { fontSize: 13.5, lineHeight: 19 },
  form: { gap: spacing.md },
  ctaBlock: { gap: spacing.sm },
  footer: { alignItems: "center", paddingVertical: spacing.md },
  link: { fontSize: 15, textDecorationLine: "underline" },
});
