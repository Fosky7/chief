import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { tapFeedback } from "@/lib/device/haptics";
import { brand, categoryTint, radius, spacing, usePalette } from "@/lib/theme";

/* ------------------------------------------------------------------ */
/* Card                                                                */
/* ------------------------------------------------------------------ */

type CardTone = "default" | "muted" | "brand";

interface CardProps {
  children: ReactNode;
  onPress?: () => void;
  tone?: CardTone;
  padded?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

/** Rounded, softly elevated card used across the whole app. */
export function Card({ children, onPress, tone = "default", padded = true, style, accessibilityLabel }: CardProps) {
  const palette = usePalette();
  const framed = [
    styles.card,
    padded ? styles.cardPadded : null,
    {
      backgroundColor: tone === "muted" ? palette.surface : palette.background,
      borderColor: palette.border,
      shadowColor: palette.shadow,
    },
    tone === "brand" ? { borderColor: palette.primary } : null,
    style,
  ];
  if (!onPress) {
    return (
      <View accessibilityLabel={accessibilityLabel} style={framed}>
        {children}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={() => {
        tapFeedback();
        onPress();
      }}
      style={({ pressed }) => [framed, pressed ? styles.cardPressed : null]}
    >
      {children}
    </Pressable>
  );
}

/** A lighter, inset panel for content inside a Card. */
export function InnerPanel({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const palette = usePalette();
  return (
    <View style={[styles.inner, { backgroundColor: palette.surface, borderColor: palette.border }, style]}>{children}</View>
  );
}

/* ------------------------------------------------------------------ */
/* Glossy banner                                                       */
/* ------------------------------------------------------------------ */

/**
 * The glossy Chief Violet banner shell used at the top of bill details. It is
 * only the branded frame: the bill's real artwork, chips, title and progress
 * are layered on top by the screen, so it never invents imagery or text.
 */
export function GlossyBanner({
  children,
  style,
  accessibilityLabel,
}: {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  return (
    <View accessibilityLabel={accessibilityLabel} style={[styles.banner, { shadowColor: brand.violet900 }, style]}>
      <View pointerEvents="none" style={[styles.bannerSheen, styles.bannerSheenTop]} />
      <View pointerEvents="none" style={[styles.bannerSheen, styles.bannerSheenBottom]} />
      <View pointerEvents="none" style={styles.bannerGloss} />
      {children}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Badges                                                              */
/* ------------------------------------------------------------------ */

/** Soft category pill with a coloured dot, matching the website's --cat-* hues. */
export function CategoryBadge({ category, style }: { category: string; style?: StyleProp<ViewStyle> }) {
  const palette = usePalette();
  const tint = categoryTint(category ?? "", palette.mode);
  return (
    <View style={[styles.badge, { backgroundColor: tint.bg, borderColor: tint.border }, style]}>
      <View style={[styles.dot, { backgroundColor: tint.text }]} />
      <Text style={[styles.badgeText, { color: tint.text }]}>{category}</Text>
    </View>
  );
}

const statusTones: Record<string, { bg: string; text: string; border: string }> = {
  pending: { bg: "#FDF3E1", text: "#8A5A0B", border: "#F3DEB5" },
  review: { bg: "#FDF3E1", text: "#8A5A0B", border: "#F3DEB5" },
  approved: { bg: "#EFE8FB", text: "#4B1E9E", border: "#DBCFF6" },
  open: { bg: "#EFE8FB", text: "#4B1E9E", border: "#DBCFF6" },
  active: { bg: "#EFE8FB", text: "#4B1E9E", border: "#DBCFF6" },
  paid: { bg: "#E4F7EE", text: "#0B6B4A", border: "#BFE9D8" },
  funded: { bg: "#E4F7EE", text: "#0B6B4A", border: "#BFE9D8" },
  completed: { bg: "#E4F7EE", text: "#0B6B4A", border: "#BFE9D8" },
  settled: { bg: "#E4F7EE", text: "#0B6B4A", border: "#BFE9D8" },
  rejected: { bg: "#FDECE6", text: "#A63A1F", border: "#F8CFC0" },
  declined: { bg: "#FDECE6", text: "#A63A1F", border: "#F8CFC0" },
  flagged: { bg: "#FDECE6", text: "#A63A1F", border: "#F8CFC0" },
  closed: { bg: "#F1F0F4", text: "#5B6470", border: "#DDD9E8" },
};

/** Clean pill for a bill or record status, toned by meaning. */
export function StatusBadge({ status, label, style }: { status: string; label?: string; style?: StyleProp<ViewStyle> }) {
  const palette = usePalette();
  const key = (status ?? "").trim().toLowerCase();
  const match = Object.keys(statusTones).find((name) => key.includes(name));
  const tone = match ? statusTones[match] : null;
  const bg = tone ? tone.bg : palette.surface;
  const text = tone ? tone.text : palette.primary;
  const border = tone ? tone.border : palette.border;
  return (
    <View style={[styles.badge, { backgroundColor: bg, borderColor: border }, style]}>
      <Text style={[styles.badgeText, { color: text }]}>{label ?? status}</Text>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* ProgressBar                                                         */
/* ------------------------------------------------------------------ */

/** Brand-styled funding progress bar. Value is clamped to 0–100. */
export function ProgressBar({
  percent,
  accessibilityLabel = "Funding progress",
  style,
}: {
  percent: number;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const palette = usePalette();
  const safe = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(safe) }}
      style={[styles.track, { backgroundColor: palette.surface, borderColor: palette.border }, style]}
    >
      <View style={[styles.fill, { width: `${safe}%`, backgroundColor: palette.primary }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.lg,
    borderWidth: 1,
    shadowOpacity: 0.1,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  cardPadded: { padding: spacing.md },
  cardPressed: { opacity: 0.94, transform: [{ scale: 0.985 }] },
  inner: { borderRadius: radius.md, borderWidth: 1, padding: spacing.md },
  badge: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  badgeText: { fontSize: 12, fontWeight: "700", letterSpacing: 0.2 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.32)",
    backgroundColor: "rgba(255, 255, 255, 0.18)",
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  chipText: { color: brand.white, fontSize: 12, fontWeight: "700", letterSpacing: 0.2 },
  track: { height: 10, borderRadius: 999, borderWidth: 1, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 999 },
  banner: {
    borderRadius: radius.lg,
    overflow: "hidden",
    backgroundColor: brand.violet700,
    shadowOpacity: 0.28,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 5,
  },
  bannerSheen: {
    position: "absolute",
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.14)",
  },
  bannerSheenTop: { width: 220, height: 220, top: -120, right: -60 },
  bannerSheenBottom: { width: 180, height: 180, bottom: -110, left: -40, backgroundColor: "rgba(244, 63, 94, 0.22)" },
  bannerGloss: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    height: "46%",
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
});
