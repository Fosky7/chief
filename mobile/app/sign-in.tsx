import { useEffect, useState } from "react";
import { Link, useRouter } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { Screen } from "@/components/ui/Screen";
import { TextField } from "@/components/ui/TextField";
import { useSession } from "@/lib/session";
import { spacing, usePalette } from "@/lib/theme";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
        <Text style={[styles.brand, { color: palette.primary }]}>Chief</Text>
        <Text style={[styles.title, { color: palette.text }]}>
          {mode === "signIn" ? "Sign in to Chief" : "Create your Chief account"}
        </Text>
        <Text style={[styles.subtitle, { color: palette.muted }]}>
          Use the same email and password as the Chief website.
        </Text>
      </View>

      {!accountsAvailable ? (
        <Notice text="Accounts are not available right now. Please try again later." tone="error" />
      ) : null}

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

      {error ? <Notice text={error} tone="error" /> : null}
      {info ? <Notice text={info} /> : null}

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

      <View style={styles.footer}>
        <Link href="/(tabs)" style={[styles.link, { color: palette.muted }]}>
          Continue without signing in
        </Link>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.xs, paddingTop: spacing.lg },
  brand: { fontSize: 20, fontWeight: "800", letterSpacing: 1 },
  title: { fontSize: 24, fontWeight: "700" },
  subtitle: { fontSize: 15, lineHeight: 21 },
  form: { gap: spacing.md },
  footer: { alignItems: "center", paddingVertical: spacing.md },
  link: { fontSize: 15, textDecorationLine: "underline" },
});
