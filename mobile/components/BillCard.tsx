import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { tapFeedback } from "@/lib/device/haptics";
import { formatNaira, progressPercent, type Bill } from "@/lib/types";
import { radius, spacing, usePalette } from "@/lib/theme";
import { CategoryBadge, GlossyBanner, ProgressBar, StatusBadge } from "@/components/ui/Card";

interface Props {
  bill: Bill;
  onPress: () => void;
}

/**
 * The shared bill summary card used by list and detail screens. It sits on the
 * glossy Chief Violet banner shell and layers only the bill's real artwork,
 * category/status chips, title and funding progress on top.
 */
export function BillCard({ bill, onPress }: Props) {
  const palette = usePalette();
  const raised = bill.raised;
  const goal = bill.goalAmount > 0 ? bill.goalAmount : bill.amount;
  const pct = progressPercent(raised, goal);
  const status = bill.status;
  const funded = status === "paid" || status === "funded";
  const imageUrl = (bill.imageUrl ?? "").trim();
  const proofs = Array.isArray(bill.proofFiles) ? bill.proofFiles : [];
  const proofCount = proofs.length > 0 ? proofs.length : bill.proofUrl || bill.proofPath ? 1 : 0;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${bill.title}, ${formatNaira(raised)} raised of ${formatNaira(goal)}`}
      onPress={() => {
        tapFeedback();
        onPress();
      }}
      style={({ pressed }) => [styles.pressable, { shadowColor: palette.shadow }, pressed && styles.pressed]}
    >
      <GlossyBanner style={styles.bannerPad}>
        {imageUrl ? (
          <View style={styles.imageWrap}>
            <Image
              source={{ uri: imageUrl }}
              style={styles.image}
              resizeMode="cover"
              accessibilityIgnoresInvertColors
              accessibilityLabel={`Photo for ${bill.title}`}
            />
          </View>
        ) : null}

        <View style={styles.topRow}>
          <CategoryBadge category={bill.category} style={styles.chip} />
          <StatusBadge status={status} style={styles.chip} />
        </View>

        <Text style={styles.title} numberOfLines={2}>
          {bill.title}
        </Text>

        {bill.billerName ? (
          <View style={styles.billerRow}>
            <Ionicons name="business-outline" size={14} color="rgba(255,255,255,0.82)" />
            <Text style={styles.biller} numberOfLines={1}>
              {bill.billerName}
            </Text>
          </View>
        ) : null}

        {proofCount > 0 ? (
          <View style={styles.billerRow}>
            <Ionicons name="shield-checkmark-outline" size={14} color="rgba(255,255,255,0.82)" />
            <Text style={styles.biller} numberOfLines={1}>
              {proofCount === 1 ? "1 proof file attached" : `${proofCount} proof files attached`}
            </Text>
          </View>
        ) : null}

        <View style={styles.progressBlock}>
          <ProgressBar percent={pct} accessibilityLabel={`${bill.title} funding progress`} style={styles.track} />
          <View style={styles.bottomRow}>
            <Text style={styles.raised}>{formatNaira(raised)}</Text>
            <Text style={styles.goal} numberOfLines={1}>
              of {formatNaira(goal)}
            </Text>
            <Text style={styles.pct}>{pct}%</Text>
          </View>
        </View>

        <View style={styles.footer}>
          <Text style={[styles.footerLabel, funded ? styles.footerStrong : null]}>View bill</Text>
          <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.92)" />
        </View>
      </GlossyBanner>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressable: {
    borderRadius: radius.lg,
    shadowOpacity: 0.22,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 5,
  },
  pressed: { opacity: 0.94, transform: [{ scale: 0.985 }] },
  bannerPad: { padding: spacing.md, gap: spacing.sm },
  imageWrap: {
    borderRadius: radius.md,
    overflow: "hidden",
    backgroundColor: "rgba(255, 255, 255, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.24)",
  },
  image: { width: "100%", height: 148 },
  topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.sm },
  chip: { maxWidth: "56%" },
  title: { fontSize: 18, fontWeight: "800", lineHeight: 24, color: "#FFFFFF" },
  billerRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  biller: { fontSize: 13, flex: 1, color: "rgba(255,255,255,0.82)" },
  progressBlock: { gap: spacing.xs, marginTop: spacing.xs },
  track: { backgroundColor: "rgba(255,255,255,0.28)", borderColor: "rgba(255,255,255,0.34)" },
  bottomRow: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  raised: { fontSize: 16, fontWeight: "800", color: "#FFFFFF" },
  goal: { fontSize: 13, flex: 1, color: "rgba(255,255,255,0.82)" },
  pct: { fontSize: 14, fontWeight: "800", color: "#FFFFFF" },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.24)",
    paddingTop: spacing.sm,
  },
  footerLabel: { fontSize: 13, fontWeight: "600", color: "rgba(255,255,255,0.92)" },
  footerStrong: { color: "#FFFFFF", fontWeight: "800" },
});

/** One banner shown on a bill detail screen for a status that qualifies. */
type StatusBanner = {
  key: string;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  message: string;
  tone: "info" | "danger" | "success";
};

/** The banners a bill qualifies for, derived only from its real status. */
export function billStatusBanners(bill: Pick<Bill, "status">): StatusBanner[] {
  const status = (bill.status ?? "").toLowerCase();
  const banners: StatusBanner[] = [];
  if (status === "pending") {
    banners.push({
      key: "pending",
      icon: "time-outline",
      title: "Pending review",
      message:
        "Our team is verifying the invoice and biller details. Donations open once it's approved.",
      tone: "info",
    });
  }
  if (status === "rejected" || status === "declined") {
    banners.push({
      key: "rejected",
      icon: "close-circle-outline",
      title: "Not approved",
      message:
        "This bill was not approved for donations. If you submitted it, check the review notes and resend it when you can.",
      tone: "danger",
    });
  }
  if (status === "funded") {
    banners.push({
      key: "funded",
      icon: "checkmark-circle-outline",
      title: "Fully funded",
      message: "This bill has reached its goal and is waiting to be paid to the biller.",
      tone: "success",
    });
  }
  if (status === "paid") {
    banners.push({
      key: "paid",
      icon: "shield-checkmark-outline",
      title: "Bill paid",
      message: "The biller has been paid. Thank you to everyone who gave.",
      tone: "success",
    });
  }
  return banners;
}

/**
 * Renders every status banner a bill qualifies for (pending, rejected,
 * funded, paid), in a stable order. Bills with an open/unknown status get no
 * banner at all — never an invented state.
 */
export function BillStatusBanners({ bill }: { bill: Pick<Bill, "status"> }) {
  const palette = usePalette();
  const banners = billStatusBanners(bill);
  if (banners.length === 0) return null;

  const toneStyles = (tone: StatusBanner["tone"]) => {
    if (tone === "danger") return { borderColor: palette.danger, backgroundColor: "#FDECE6", icon: palette.danger };
    if (tone === "success") return { borderColor: palette.accent, backgroundColor: palette.surface, icon: palette.accent };
    return { borderColor: palette.border, backgroundColor: palette.surface, icon: palette.primary };
  };

  return (
    <View style={bannerStyles.stack}>
      {banners.map((banner) => {
        const tone = toneStyles(banner.tone);
        return (
          <View
            key={banner.key}
            accessibilityRole={banner.tone === "danger" ? "alert" : undefined}
            accessibilityLabel={`${banner.title}. ${banner.message}`}
            style={[bannerStyles.banner, { borderColor: tone.borderColor, backgroundColor: tone.backgroundColor }]}
          >
            <Ionicons name={banner.icon} size={20} color={tone.icon} />
            <View style={bannerStyles.bannerBody}>
              <Text style={[bannerStyles.bannerTitle, { color: palette.text }]}>{banner.title}</Text>
              <Text style={[bannerStyles.bannerMessage, { color: palette.muted }]}>{banner.message}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const bannerStyles = StyleSheet.create({
  stack: { gap: spacing.sm },
  banner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  bannerBody: { flex: 1, gap: 2 },
  bannerTitle: { fontSize: 15, fontWeight: "800" },
  bannerMessage: { fontSize: 13, lineHeight: 19 },
});

export default BillCard;
