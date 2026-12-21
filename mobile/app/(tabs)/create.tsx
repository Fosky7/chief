import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Notice } from "@/components/ui/Notice";
import { Screen } from "@/components/ui/Screen";
import { TextField } from "@/components/ui/TextField";
import { EmptyState, LoadingState, SignInPrompt } from "@/components/RequestState";
import { createBill } from "@/lib/backend";
import { tapFeedback } from "@/lib/device/haptics";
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

  const header = (
    <View style={styles.header}>
      <View style={[styles.iconWell, { backgroundColor: palette.surface, borderColor: palette.border }]}>
        <Ionicons name="add-circle-outline" size={26} color={palette.primary} />
      </View>
      <View style={styles.headerText}>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
          Create a bill
        </Text>
        <Text style={[styles.subtitle, { color: palette.muted }]}>
          Tell Chief what needs paying. Your bill is reviewed before it appears publicly.
        </Text>
      </View>
    </View>
  );

  if (!accountsAvailable) {
    return (
      <Screen>
        {header}
        <EmptyState
          icon="cloud-offline-outline"
          title="Accounts are not available"
          message="Bills cannot be submitted right now. Please try again later."
        />
      </Screen>
    );
  }

  if (loading) {
    return (
      <Screen>
        {header}
        <LoadingState label="Checking your account…" />
      </Screen>
    );
  }

  if (!session) {
    return (
      <Screen>
        {header}
        <SignInPrompt
          message="Sign in with your Chief account to submit a bill. It will appear in your Dashboard while it is reviewed."
          onSignIn={() => router.push("/sign-in")}
        />
      </Screen>
    );
  }

  const selectedTint = categoryTint(category, palette.mode);

  return (
    <Screen>
      {header}

      <Card style={styles.formCard}>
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
              const tint = categoryTint(option, palette.mode);
              return (
                <Pressable
                  key={option}
                  accessibilityRole="button"
                  accessibilityLabel={option}
                  accessibilityState={{ selected }}
                  disabled={busy}
                  onPress={() => {
                    tapFeedback();
                    setCategory(option);
                  }}
                  style={({ pressed }) => [
                    styles.chip,
                    {
                      borderColor: selected ? palette.primary : tint.border,
                      backgroundColor: selected ? palette.primary : tint.bg,
                      shadowColor: palette.shadow,
                    },
                    selected ? styles.chipSelected : null,
                    pressed ? styles.chipPressed : null,
                  ]}
                >
                  <View
                    style={[
                      styles.chipDot,
                      { backgroundColor: selected ? palette.onPrimary : tint.text },
                    ]}
                  />
                  <Text
                    style={[
                      styles.chipLabel,
                      { color: selected ? palette.onPrimary : tint.text },
                    ]}
                  >
                    {option}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={[styles.hint, { color: palette.muted }]}>
            <Text style={{ color: selectedTint.text, fontWeight: "700" }}>{category}</Text> bills get
            their own tint on cards and badges across the app.
          </Text>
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
      </Card>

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
  header: { flexDirection: "row", alignItems: "center", gap: spacing.sm + 4 },
  iconWell: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  headerText: { flex: 1, gap: 2 },
  title: { fontSize: 26, fontWeight: "800", letterSpacing: -0.3 },
  subtitle: { fontSize: 14, lineHeight: 20 },
  formCard: { gap: spacing.md },
  group: { gap: spacing.xs },
  label: { fontSize: 14, fontWeight: "600" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: spacing.md,
    minHeight: 44,
  },
  chipSelected: {
    shadowOpacity: 0.22,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  chipPressed: { opacity: 0.9, transform: [{ scale: 0.97 }] },
  chipDot: { width: 7, height: 7, borderRadius: 4 },
  chipLabel: { fontSize: 14, fontWeight: "700", letterSpacing: 0.2 },
  hint: { fontSize: 12, lineHeight: 17, marginTop: spacing.xs },
  multiline: { minHeight: 120, textAlignVertical: "top", paddingTop: spacing.sm },
});
