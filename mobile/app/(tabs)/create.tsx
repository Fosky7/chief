import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { Screen } from "@/components/ui/Screen";
import { TextField } from "@/components/ui/TextField";
import { EmptyState, LoadingState, SignInPrompt } from "@/components/RequestState";
import { createBill } from "@/lib/backend";
import { useSession } from "@/lib/session";
import { categoryTint, radius, spacing, usePalette } from "@/lib/theme";
import { BILL_CATEGORIES, parseNairaAmount } from "@/lib/types";

export default function CreateScreen() {
  const palette = usePalette();
  const router = useRouter();
  const { session, loading, accountsAvailable } = useSession();

  const [title, setTitle] = useState("");
  const [billerName, setBillerName] = useState("");
  const [category, setCategory] = useState<string>(BILL_CATEGORIES[0]);
  const [amountText, setAmountText] = useState("");
  const [story, setStory] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (busy) return;
    setError(null);

    const cleanTitle = title.trim();
    const cleanStory = story.trim();
    const cleanBiller = billerName.trim();
    const amount = parseNairaAmount(amountText);

    if (!session) {
      setError("Please sign in to submit a bill.");
      return;
    }
    if (cleanTitle.length < 3) {
      setError("Please enter a title of at least 3 characters.");
      return;
    }
    if (!cleanBiller) {
      setError("Please enter who the bill is paid to.");
      return;
    }
    if (!Number.isFinite(amount) || !Number.isInteger(amount) || amount <= 0) {
      setError("Enter the bill amount as a whole naira figure.");
      return;
    }
    if (cleanStory.length < 10) {
      setError("Please describe the bill in a little more detail.");
      return;
    }

    const cleanDue = dueDate.trim();
    setBusy(true);
    try {
      await createBill(
        {
          title: cleanTitle,
          story: cleanStory,
          category,
          billerName: cleanBiller,
          amount,
          dueDate: cleanDue.length > 0 ? cleanDue : null,
        },
        session.user.id,
      );
      setTitle("");
      setBillerName("");
      setAmountText("");
      setStory("");
      setDueDate("");
      router.replace("/(tabs)/dashboard");
    } catch {
      setError("Could not save your bill. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!accountsAvailable) {
    return (
      <Screen>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>Create a bill</Text>
        <EmptyState title="Accounts are not available" message="Bills cannot be submitted right now. Please try again later." />
      </Screen>
    );
  }

  if (loading) {
    return (
      <Screen>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>Create a bill</Text>
        <LoadingState label="Checking your account…" />
      </Screen>
    );
  }

  if (!session) {
    return (
      <Screen>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>Create a bill</Text>
        <SignInPrompt
          message="Sign in with your Chief account to submit a bill. It will appear in your Dashboard while it is reviewed."
          onSignIn={() => router.push("/sign-in")}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>Create a bill</Text>
      <Text style={[styles.subtitle, { color: palette.muted }]}>
        Tell Chief what needs paying. Your bill is reviewed before it appears publicly.
      </Text>

      <TextField
        label="Bill title"
        value={title}
        onChangeText={setTitle}
        placeholder="e.g. School fees for Aisha"
        editable={!busy}
      />

      <TextField
        label="Paid to (biller)"
        value={billerName}
        onChangeText={setBillerName}
        placeholder="e.g. Unity College"
        editable={!busy}
      />

      <View style={styles.group}>
        <Text style={[styles.label, { color: palette.text }]}>Category</Text>
        <View style={styles.chips}>
          {BILL_CATEGORIES.map((option) => {
            const selected = option === category;
            return (
              <Pressable
                key={option}
                accessibilityRole="button"
                accessibilityLabel={option}
                accessibilityState={{ selected }}
                disabled={busy}
                onPress={() => setCategory(option)}
                style={[
                  styles.chip,
                  {
                    borderColor: selected ? palette.primary : palette.border,
                    backgroundColor: selected ? palette.primary : palette.surface,
                  },
                ]}
              >
                <Text style={[styles.chipLabel, { color: selected ? palette.onPrimary : palette.text }]}>
                  {option}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <TextField
        label="Amount (naira)"
        value={amountText}
        onChangeText={setAmountText}
        keyboardType="number-pad"
        placeholder="e.g. 120000"
        editable={!busy}
      />

      <TextField
        label="Due date (optional)"
        value={dueDate}
        onChangeText={setDueDate}
        placeholder="e.g. 2026-03-31"
        autoCapitalize="none"
        editable={!busy}
      />

      <TextField
        label="Description"
        value={story}
        onChangeText={setStory}
        placeholder="Explain why this bill matters and how it will be paid."
        multiline
        numberOfLines={5}
        editable={!busy}
        style={styles.multiline}
      />

      {error ? <Notice text={error} tone="error" /> : null}

      <Button label="Submit bill" onPress={() => void submit()} busy={busy} />
      <Button
        label="Cancel"
        variant="secondary"
        onPress={() => router.replace("/(tabs)/dashboard")}
        disabled={busy}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 28, fontWeight: "700" },
  subtitle: { fontSize: 15, lineHeight: 21 },
  group: { gap: spacing.xs },
  label: { fontSize: 14, fontWeight: "600" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  chipLabel: { fontSize: 15, fontWeight: "600" },
  multiline: { minHeight: 120, textAlignVertical: "top", paddingTop: spacing.sm },
});
