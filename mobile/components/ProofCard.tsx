import { useEffect, useState } from "react";
import { ActivityIndicator, Image, Linking, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { EmptyState, PermissionState } from "@/components/RequestState";
import { signProofUrl } from "@/lib/backend";
import { radius, spacing, usePalette } from "@/lib/theme";
import { formatFileSize, isImageProofType, type ProofFileRef } from "@/lib/types";

type ProofLoadState =
  | { status: "loading" }
  | { status: "ready"; url: string }
  | { status: "denied"; message: string }
  | { status: "error"; message: string };

/** True when a signing failure is about permission rather than transport. */
function looksLikePermissionError(message: string): boolean {
  return /not\s+authori[sz]ed|permission|denied|forbidden|not\s+allowed|row-level|policy|\b401\b|\b403\b/i.test(
    message,
  );
}

/** Guess whether a proof is a photo when the stored MIME type is missing. */
function looksLikeImage(file: ProofFileRef): boolean {
  if (isImageProofType(file.type)) return true;
  if (file.type) return false;
  return /\.(png|jpe?g|gif|webp|heic|heif|bmp)$/i.test(file.name || file.url || file.path || "");
}

/**
 * One private proof row. The stored reference is turned into a short-lived
 * signed URL before anything is rendered or opened, so private evidence is
 * never fetched from a public storage URL. Photos preview in-app; PDFs offer
 * an open/download action where the device supports it.
 */
export function ProofCard({ file }: { file: ProofFileRef }) {
  const palette = usePalette();
  const reference = (file.path ?? file.url ?? "").trim();
  const [state, setState] = useState<ProofLoadState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [opening, setOpening] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    let active = true;
    setState({ status: "loading" });
    setActionError(null);
    setPreviewFailed(false);
    if (!reference) {
      setState({ status: "error", message: "This proof has no stored file." });
      return () => {
        active = false;
      };
    }
    void (async () => {
      const { url, error, permissionDenied } = await signProofUrl(reference);
      if (!active) return;
      if (!url) {
        const message = error ?? "Could not load this proof right now.";
        const denied = permissionDenied === true || looksLikePermissionError(message);
        setState(denied ? { status: "denied", message } : { status: "error", message });
        return;
      }
      setState({ status: "ready", url });
    })();
    return () => {
      active = false;
    };
  }, [reference, attempt]);

  if (state.status === "denied") {
    return (
      <PermissionState
        title="Proof is private"
        message="You don't have permission to view this proof. Only the bill owner and the review team can open it."
      />
    );
  }

  const isImage = looksLikeImage(file);
  const ext = (file.name.split(".").pop() || (isImage ? "img" : "pdf")).toUpperCase().slice(0, 4);
  const sizeLabel = file.size > 0 ? formatFileSize(file.size) : null;

  async function openProof() {
    if (state.status !== "ready" || opening) return;
    if (isImage) {
      // Photos open larger inside the app instead of leaving it.
      setPreviewOpen(true);
      return;
    }
    setOpening(true);
    setActionError(null);
    try {
      const supported = await Linking.canOpenURL(state.url).catch(() => true);
      if (!supported) {
        setActionError("This device cannot open that document type. Open it on a computer instead.");
        return;
      }
      await Linking.openURL(state.url);
    } catch {
      setActionError("This device could not open the file. It may not support this document type.");
    } finally {
      setOpening(false);
    }
  }

  return (
    <View style={[styles.proofCard, { borderColor: palette.border, backgroundColor: palette.background }]}>
      <Pressable
        accessibilityRole={state.status === "ready" && isImage && !previewFailed ? "button" : undefined}
        accessibilityLabel={
          state.status === "ready" && isImage && !previewFailed
            ? `Enlarge proof photo ${file.name || "for this bill"}`
            : undefined
        }
        disabled={!(state.status === "ready" && isImage && !previewFailed)}
        onPress={() => setPreviewOpen(true)}
        style={[styles.proofThumb, { backgroundColor: palette.surface, borderColor: palette.border }]}
      >
        {state.status === "ready" && isImage && !previewFailed ? (
          <Image
            source={{ uri: state.url }}
            accessibilityLabel={`Proof photo ${file.name || "for this bill"}`}
            style={styles.proofThumbImage}
            resizeMode="cover"
            onError={() => setPreviewFailed(true)}
          />
        ) : state.status === "loading" ? (
          <ActivityIndicator color={palette.primary} />
        ) : (
          <Text style={[styles.proofThumbGlyph, { color: palette.primary }]}>{ext}</Text>
        )}
      </Pressable>

      <View style={styles.proofBody}>
        <Text style={[styles.proofName, { color: palette.text }]} numberOfLines={1}>
          {file.name || "Proof file"}
        </Text>
        <Text style={[styles.proofMeta, { color: palette.muted }]} numberOfLines={1}>
          {[isImage ? "Photo" : "PDF", sizeLabel].filter(Boolean).join(" · ")}
        </Text>

        {state.status === "error" || previewFailed ? (
          <>
            <Text accessibilityRole="alert" style={[styles.proofMeta, { color: palette.danger }]}>
              {state.status === "error" ? state.message : "Could not preview this photo."}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Retry loading ${file.name || "proof file"}`}
              onPress={() => {
                setPreviewFailed(false);
                setAttempt((n) => n + 1);
              }}
              style={({ pressed }) => [
                styles.proofAction,
                { borderColor: palette.primary, backgroundColor: palette.surface },
                pressed ? styles.pressed : null,
              ]}
            >
              <Ionicons name="refresh-outline" size={15} color={palette.primary} />
              <Text style={[styles.proofActionLabel, { color: palette.primary }]}>Retry</Text>
            </Pressable>
          </>
        ) : null}
        {actionError ? (
          <Text accessibilityRole="alert" style={[styles.proofMeta, { color: palette.danger }]}>
            {actionError}
          </Text>
        ) : null}

        {state.status === "ready" ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open ${file.name || "proof file"}`}
            onPress={() => void openProof()}
            disabled={opening}
            style={({ pressed }) => [
              styles.proofAction,
              { borderColor: palette.primary, backgroundColor: palette.surface },
              pressed ? styles.pressed : null,
            ]}
          >
            <Ionicons name={isImage ? "expand-outline" : "download-outline"} size={15} color={palette.primary} />
            <Text style={[styles.proofActionLabel, { color: palette.primary }]}>
              {opening ? "Opening…" : isImage ? "View larger photo" : "Open or download PDF"}
            </Text>
          </Pressable>
        ) : null}
      </View>

      <Modal
        visible={previewOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewOpen(false)}
      >
        <View style={styles.previewBackdrop}>
          {state.status === "ready" ? (
            <Image
              source={{ uri: state.url }}
              accessibilityLabel={`Large preview of ${file.name || "proof photo"}`}
              style={styles.previewImage}
              resizeMode="contain"
            />
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close proof preview"
            onPress={() => setPreviewOpen(false)}
            style={[styles.previewClose, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <Ionicons name="close" size={18} color={palette.text} />
            <Text style={[styles.proofActionLabel, { color: palette.text }]}>Close</Text>
          </Pressable>
        </View>
      </Modal>
    </View>
  );
}

/**
 * The proof section of a bill: renders every private proof as its own card, or
 * a clear empty state when the bill carries no proof evidence at all. Evidence
 * is only ever previewed through short-lived signed URLs minted per viewer.
 */
export function ProofSection({
  proofs,
  heading = "Proof of bill",
  emptyTitle = "No proof attached yet",
  emptyMessage = "The requester hasn't attached an invoice or receipt for this bill. Only the owner and the review team can see proof, so it may still be awaiting review.",
}: {
  proofs: ProofFileRef[];
  heading?: string;
  emptyTitle?: string;
  emptyMessage?: string;
}) {
  const palette = usePalette();
  const list = Array.isArray(proofs) ? proofs : [];

  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={[styles.sectionHeading, { color: palette.text }]}>
        {heading}
      </Text>
      {list.length === 0 ? (
        <EmptyState title={emptyTitle} message={emptyMessage} />
      ) : (
        <>
          <Text style={[styles.proofMeta, { color: palette.muted }]}>
            Private evidence · only the bill owner and the review team can open it.
          </Text>
          <View style={styles.sectionList}>
            {list.map((file, index) => (
              <ProofCard key={`${file.path ?? file.url}-${index}`} file={file} />
            ))}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  sectionHeading: { fontSize: 18, fontWeight: "800" },
  sectionList: { gap: spacing.sm },
  pressed: { opacity: 0.9, transform: [{ scale: 0.97 }] },
  proofCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  proofThumb: {
    width: 64,
    height: 64,
    borderRadius: radius.sm,
    borderWidth: 1,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  proofThumbImage: { width: "100%", height: "100%" },
  proofThumbGlyph: { fontSize: 13, fontWeight: "800", letterSpacing: 0.5 },
  proofBody: { flex: 1, gap: 2 },
  proofName: { fontSize: 15, fontWeight: "700" },
  proofMeta: { fontSize: 12, lineHeight: 17 },
  proofAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    marginTop: spacing.xs,
  },
  proofActionLabel: { fontSize: 13, fontWeight: "700" },
  previewBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.88)",
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.md,
  },
  previewImage: { width: "100%", height: "78%" },
  previewClose: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    marginTop: spacing.md,
  },
});

export default ProofCard;
