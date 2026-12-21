import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Screen } from "@/components/ui/Screen";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { tapFeedback } from "@/lib/device/haptics";
import { CONTENT_MAX_WIDTH, useLayout } from "@/lib/layout";
import { radius, spacing, usePalette } from "@/lib/theme";

/** The brand tile: Chief violet square with the graduation-cap mark. */
function BrandMark({ size = 64 }: { size?: number }) {
  const palette = usePalette();
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="Chief logo"
      style={[
        styles.mark,
        {
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.3),
          backgroundColor: palette.primary,
          borderColor: palette.border,
          shadowColor: palette.shadow,
        },
      ]}
    >
      <Ionicons name="school" size={Math.round(size * 0.52)} color={palette.onPrimary} />
    </View>
  );
}

/** A small, tappable feature panel that explains what Chief does. */
function FeatureCard({
  icon,
  title,
  body,
  tint,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  title: string;
  body: string;
  tint: { bg: string; text: string; border: string };
}) {
  const palette = usePalette();
  return (
    <View
      style={[
        styles.feature,
        { backgroundColor: palette.background, borderColor: palette.border, shadowColor: palette.shadow },
      ]}
    >
      <View style={[styles.featureIcon, { backgroundColor: tint.bg, borderColor: tint.border }]}>
        <Ionicons name={icon} size={22} color={tint.text} />
      </View>
      <Text style={[styles.featureTitle, { color: palette.text }]}>{title}</Text>
      <Text style={[styles.featureBody, { color: palette.muted }]}>{body}</Text>
    </View>
  );
}

/** A single numbered step in the "how it works" strip. */
function StepRow({ step, title, body }: { step: number; title: string; body: string }) {
  const palette = usePalette();
  return (
    <View style={styles.stepRow}>
      <View style={[styles.stepBadge, { backgroundColor: palette.primary }]}>
        <Text style={[styles.stepNumber, { color: palette.onPrimary }]}>{step}</Text>
      </View>
      <View style={styles.stepText}>
        <Text style={[styles.stepTitle, { color: palette.text }]}>{title}</Text>
        <Text style={[styles.stepBody, { color: palette.muted }]}>{body}</Text>
      </View>
    </View>
  );
}

export default function HomeScreen() {
  const palette = usePalette();
  const router = useRouter();
  const { isTablet } = useLayout();

  const emerald = { bg: "#E4F7EE", text: "#0B6B4A", border: "#BFE9D8" };
  const amber = { bg: "#FDF3E1", text: "#8A5A0B", border: "#F3DEB5" };
  const blue = { bg: "#E8F1FC", text: "#1A4FA8", border: "#C8DCF7" };

  const column = isTablet ? styles.column : null;

  return (
    <Screen>
      <View style={[styles.frame, column]}>
        {/* Hero */}
        <View style={styles.hero}>
          <BrandMark size={72} />
          <Text accessibilityRole="header" style={[styles.brand, { color: palette.primary }]}>
            Chief
          </Text>
          <Text style={[styles.tagline, { color: palette.muted }]}>
            Help neighbours settle bills that matter — one community at a time.
          </Text>
        </View>

        {/* Primary calls to action */}
        <View style={styles.ctaBlock}>
          <Button label="Browse bills" onPress={() => router.push("/discover")} />
          <View style={styles.ctaRow}>
            <View style={styles.ctaCell}>
              <Button label="Create a bill" variant="secondary" onPress={() => router.push("/create")} />
            </View>
            <View style={styles.ctaCell}>
              <Button label="Sign in" variant="ghost" onPress={() => router.push("/sign-in")} />
            </View>
          </View>
        </View>

        {/* Features */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: palette.text }]}>Why Chief</Text>
          <View style={styles.featureGrid}>
            <FeatureCard
              icon="heart-outline"
              title="Give with confidence"
              body="Every contribution is tracked against a real, verified bill."
              tint={emerald}
            />
            <FeatureCard
              icon="shield-checkmark-outline"
              title="Verified bills"
              body="Bills are reviewed before they go live so support lands where it's needed."
              tint={blue}
            />
            <FeatureCard
              icon="trophy-outline"
              title="Community leaders"
              body="See the neighbours and groups making the biggest difference."
              tint={amber}
            />
          </View>
        </View>

        {/* How it works */}
        <Card tone="default">
          <Text style={[styles.sectionTitle, { color: palette.text }]}>How it works</Text>
          <View style={styles.steps}>
            <StepRow step={1} title="Discover a bill" body="Browse bills from neighbours in your community." />
            <StepRow step={2} title="Contribute" body="Give what you can, directly to the bill that needs it." />
            <StepRow step={3} title="See the impact" body="Follow the progress until the bill is fully settled." />
          </View>
        </Card>

        {/* Secondary prompt */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Explore the leaderboard"
          onPress={() => {
            tapFeedback();
            router.push("/leaderboard");
          }}
          style={({ pressed }) => [
            styles.banner,
            { backgroundColor: palette.surface, borderColor: palette.border, shadowColor: palette.shadow },
            pressed && styles.pressed,
          ]}
        >
          <View style={[styles.bannerIcon, { backgroundColor: palette.primary }]}>
            <Ionicons name="trophy" size={20} color={palette.onPrimary} />
          </View>
          <View style={styles.bannerText}>
            <Text style={[styles.bannerTitle, { color: palette.text }]}>See who's giving</Text>
            <Text style={[styles.bannerBody, { color: palette.muted }]}>
              Check the leaderboard of top supporters.
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={palette.primary} />
        </Pressable>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  frame: { gap: spacing.lg },
  column: { width: "100%", maxWidth: CONTENT_MAX_WIDTH, alignSelf: "center" },
  hero: { alignItems: "center", gap: spacing.sm, paddingTop: spacing.lg },
  mark: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    shadowOpacity: 0.28,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  brand: { fontSize: 34, fontWeight: "800", letterSpacing: 1.2 },
  tagline: { fontSize: 16, lineHeight: 23, textAlign: "center", paddingHorizontal: spacing.md },
  ctaBlock: { gap: spacing.sm },
  ctaRow: { flexDirection: "row", gap: spacing.sm },
  ctaCell: { flex: 1 },
  section: { gap: spacing.sm },
  sectionTitle: { fontSize: 18, fontWeight: "800", marginBottom: spacing.xs },
  featureGrid: { gap: spacing.sm },
  feature: {
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.xs,
    shadowOpacity: 0.08,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  featureIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.xs,
  },
  featureTitle: { fontSize: 16, fontWeight: "800" },
  featureBody: { fontSize: 14, lineHeight: 20 },
  steps: { gap: spacing.md, marginTop: spacing.xs },
  stepRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  stepBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  stepNumber: { fontSize: 14, fontWeight: "800" },
  stepText: { flex: 1, gap: 2 },
  stepTitle: { fontSize: 15, fontWeight: "700" },
  stepBody: { fontSize: 13.5, lineHeight: 19 },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
    shadowOpacity: 0.08,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  pressed: { opacity: 0.94, transform: [{ scale: 0.985 }] },
  bannerIcon: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  bannerText: { flex: 1, gap: 2 },
  bannerTitle: { fontSize: 15, fontWeight: "800" },
  bannerBody: { fontSize: 13, lineHeight: 18 },
});
