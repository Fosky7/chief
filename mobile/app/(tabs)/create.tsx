import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Notice } from "@/components/ui/Notice";
import { Screen } from "@/components/ui/Screen";
import { TextField } from "@/components/ui/TextField";
import { EmptyState, LoadingState, SignInPrompt } from "@/components/RequestState";
import { createBill, removeProofObjects, uploadProofBytes } from "@/lib/backend";
import { takePhoto } from "@/lib/device/camera";
import { tapFeedback } from "@/lib/device/haptics";
import { useSession } from "@/lib/session";
import { categoryTint, radius, spacing, usePalette } from "@/lib/theme";
import {
  BILL_CATEGORIES,
  MAX_PROOF_BYTES,
  MAX_PROOF_FILES,
  PROOF_ALLOWANCE_HINT,
  formatFileSize,
  isAcceptedProofType,
  isImageProofType,
  parseNairaAmount,
  proofSelectionError,
  type ProofFileRef,
} from "@/lib/types";

/** Accepted proof extensions, used when a picker does not report a MIME type. */
const EXT_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  bmp: "image/bmp",
  pdf: "application/pdf",
};

/** File name from a picker URI, tolerating invalid percent-encoding. */
function safeFileName(uri: string, fallback: string): string {
  const last = (uri.split("/").pop() || "").split("?")[0];
  if (!last) return fallback;
  try {
    return decodeURIComponent(last) || fallback;
  } catch {
    return last;
  }
}

/** Resolve the real MIME type of a picked file (photo or PDF only). */
function resolveProofType(name: string, declared?: string | null): string {
  const given = (declared ?? "").trim().toLowerCase();
  if (given && given !== "application/octet-stream" && given !== "binary/octet-stream") return given;
  const ext = (name.split(".").pop() ?? "").toLowerCase();
  return EXT_TYPES[ext] ?? "";
}

type ProofStatus = "uploading" | "uploaded" | "failed";

interface PickedProof {
  key: string;
  name: string;
  size: number;
  type: string;
  uri: string;
  isImage: boolean;
  status: ProofStatus;
  error: string | null;
  ref: ProofFileRef | null;
  /** The file's real bytes, read once at pick time so retry never re-reads a
   *  cache URI the OS may already have cleaned up. */
  bytes: ArrayBuffer | null;
}

interface RawAsset {
  uri: string;
  name?: string | null;
  size?: number | null;
  type?: string | null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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
  const [proofs, setProofs] = useState<PickedProof[]>([]);
  const [proofError, setProofError] = useState<string | null>(null);
  const [enlarged, setEnlarged] = useState<PickedProof | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Source of truth for the selected proofs so async uploads never read stale state.
  const proofsRef = useRef<PickedProof[]>([]);
  // One in-flight upload per selected file, so retry/submit never duplicates bytes.
  const inFlightRef = useRef<Map<string, Promise<void>>>(new Map());

  function commit(next: PickedProof[]) {
    proofsRef.current = next;
    setProofs(next);
  }

  function patch(key: string, changes: Partial<PickedProof>) {
    commit(proofsRef.current.map((p) => (p.key === key ? { ...p, ...changes } : p)));
  }

  function uploadedPaths(list: PickedProof[]): string[] {
    const paths: string[] = [];
    for (const p of list) {
      const path = p.ref?.path ?? p.ref?.url;
      if (path) paths.push(path);
    }
    return paths;
  }

  // Leaving the screen without a saved bill must not leave orphaned uploads behind.
  useEffect(
    () => () => {
      const paths = uploadedPaths(proofsRef.current);
      proofsRef.current = [];
      if (paths.length > 0) void removeProofObjects(paths).catch(() => {});
    },
    [],
  );

  async function runUpload(key: string, userId: string) {
    const file = proofsRef.current.find((p) => p.key === key);
    if (!file) return;
    const bytes = file.bytes;
    if (!bytes) {
      patch(key, { status: "failed", error: "This file could not be read. Remove it and pick it again." });
      return;
    }
    patch(key, { status: "uploading", error: null });
    try {
      const ref = await uploadProofBytes(
        { name: file.name, size: file.size, type: file.type, bytes },
        userId,
      );
      // If the row was removed while the bytes were in flight, the file is no
      // longer part of the bill: delete the object instead of orphaning it.
      if (!proofsRef.current.some((p) => p.key === key)) {
        const path = ref.path ?? ref.url;
        if (path) await removeProofObjects([path]).catch(() => {});
        return;
      }
      patch(key, { status: "uploaded", ref, error: null });
    } catch (e) {
      if (!proofsRef.current.some((p) => p.key === key)) return;
      patch(key, {
        status: "failed",
        error: e instanceof Error && e.message ? e.message : "Could not upload this file. Tap retry.",
      });
    }
  }

  function uploadProof(key: string, userId: string): Promise<void> {
    const running = inFlightRef.current.get(key);
    if (running) return running;
    const task = runUpload(key, userId).finally(() => {
      inFlightRef.current.delete(key);
    });
    inFlightRef.current.set(key, task);
    return task;
  }

  async function addAssets(assets: RawAsset[], source: "photo" | "document") {
    if (assets.length === 0 || !session) return;
    setProofError(null);
    const messages: string[] = [];
    const accepted: PickedProof[] = [];
    let room = MAX_PROOF_FILES - proofsRef.current.length;
    const limitMessage = `You can attach up to ${MAX_PROOF_FILES} proof files. Remove one to continue.`;

    for (const asset of assets) {
      const fallbackName = source === "photo" ? "photo.jpg" : "document.pdf";
      const rawName = (asset.name ?? "").trim() || safeFileName(asset.uri, fallbackName);
      const name = rawName;
      const type = resolveProofType(name, asset.type);

      if (!isAcceptedProofType(type)) {
        messages.push(`${name} is not a photo or PDF. Attach an image or a PDF file.`);
        continue;
      }
      if (typeof asset.size === "number" && asset.size > MAX_PROOF_BYTES) {
        messages.push(`${name} is ${formatFileSize(asset.size)} — each file must be 5 MB or smaller.`);
        continue;
      }
      if (room <= 0) {
        if (!messages.includes(limitMessage)) messages.push(limitMessage);
        continue;
      }

      let bytes: ArrayBuffer | null = null;
      try {
        const response = await fetch(asset.uri);
        bytes = await response.arrayBuffer();
      } catch {
        bytes = null;
      }
      if (!bytes || bytes.byteLength === 0) {
        messages.push(`${name} could not be read. Remove it and pick it again.`);
        continue;
      }
      const size = bytes.byteLength > 0 ? bytes.byteLength : (asset.size ?? 0);
      if (size > MAX_PROOF_BYTES) {
        messages.push(`${name} is ${formatFileSize(size)} — each file must be 5 MB or smaller.`);
        continue;
      }

      room -= 1;
      accepted.push({
        key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        name,
        size,
        type,
        uri: asset.uri,
        isImage: isImageProofType(type),
        status: "uploading",
        error: null,
        ref: null,
        bytes,
      });
    }

    if (messages.length > 0) setProofError(messages[0]);
    if (accepted.length === 0) return;

    commit([...proofsRef.current, ...accepted]);
    const userId = session.user.id;
    for (const file of accepted) {
      void uploadProof(file.key, userId);
    }
  }

  async function pickPhotos() {
    if (busy) return;
    const room = MAX_PROOF_FILES - proofsRef.current.length;
    if (room <= 0) {
      setProofError(`You can attach up to ${MAX_PROOF_FILES} proof files. Remove one to continue.`);
      return;
    }
    tapFeedback();
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setProofError(
          "Photo access is turned off. Allow photos for Chief in your device settings, or attach a PDF instead.",
        );
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        allowsMultipleSelection: true,
        selectionLimit: room,
        quality: 1,
      });
      if (result.canceled) return;
      const assets: RawAsset[] = (result.assets ?? []).map((a) => ({
        uri: a.uri,
        name: a.fileName ?? null,
        size: typeof a.fileSize === "number" ? a.fileSize : null,
        type: a.mimeType ?? null,
      }));
      await addAssets(assets, "photo");
    } catch {
      setProofError("Could not open your photos. Check the app's photo permission and try again.");
    }
  }

  async function pickCamera() {
    if (busy) return;
    const room = MAX_PROOF_FILES - proofsRef.current.length;
    if (room <= 0) {
      setProofError(`You can attach up to ${MAX_PROOF_FILES} proof files. Remove one to continue.`);
      return;
    }
    tapFeedback();
    try {
      const shot = await takePhoto();
      if (!shot.ok) {
        if (shot.reason === "denied") {
          setProofError(
            "Camera access is turned off. Allow the camera for Chief in your device settings, or attach a file instead.",
          );
        }
        return;
      }
      await addAssets([{ uri: shot.uri, name: null, size: null, type: shot.mimeType }], "photo");
    } catch {
      setProofError("Could not open the camera. Check the app's camera permission and try again.");
    }
  }

  async function pickDocuments() {
    if (busy) return;
    const room = MAX_PROOF_FILES - proofsRef.current.length;
    if (room <= 0) {
      setProofError(`You can attach up to ${MAX_PROOF_FILES} proof files. Remove one to continue.`);
      return;
    }
    tapFeedback();
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["image/*", "application/pdf"],
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const assets: RawAsset[] = (result.assets ?? []).map((a) => ({
        uri: a.uri,
        name: a.name ?? null,
        size: typeof a.size === "number" ? a.size : null,
        type: a.mimeType ?? null,
      }));
      await addAssets(assets, "document");
    } catch {
      setProofError("Could not open the file browser. Please try again.");
    }
  }

  async function removeProof(key: string) {
    const file = proofsRef.current.find((p) => p.key === key);
    if (!file) return;
    commit(proofsRef.current.filter((p) => p.key !== key));
    setProofError(null);
    const path = file.ref?.path ?? file.ref?.url;
    if (path) {
      try {
        await removeProofObjects([path]);
      } catch {
        // A leftover object is cleaned up later; removing the row still proceeds.
      }
    }
  }

  function resetForm() {
    setTitle("");
    setBillerName("");
    setAmountText("");
    setStory("");
    setDueDate("");
    setProofError(null);
    commit([]);
  }

  async function cancel() {
    if (busy) return;
    const paths = uploadedPaths(proofsRef.current);
    commit([]);
    if (paths.length > 0) await removeProofObjects(paths).catch(() => {});
    router.replace("/(tabs)/dashboard");
  }

  async function submit() {
    if (busy) return;
    setError(null);
    setProofError(null);

    const cleanTitle = title.trim();
    const cleanStory = story.trim();
    const cleanBiller = billerName.trim();
    const amount = parseNairaAmount(amountText);
    const cleanDue = dueDate.trim();

    if (!session) {
      setError("Please sign in to submit a bill.");
      return;
    }
    // Same required-field rules the website form enforces.
    if (!cleanTitle) {
      setError("Title is required");
      return;
    }
    if (!cleanBiller) {
      setError("Biller name is required");
      return;
    }
    if (!Number.isFinite(amount) || !Number.isInteger(amount) || amount <= 0) {
      setError("Amount is required");
      return;
    }
    if (!cleanStory) {
      setError("Story is required");
      return;
    }
    if (!cleanDue) {
      setError("Due date is required");
      return;
    }
    if (!DATE_RE.test(cleanDue) || Number.isNaN(new Date(cleanDue).getTime())) {
      setError("Enter the due date as YYYY-MM-DD, for example 2026-03-31.");
      return;
    }

    const selected = proofsRef.current;
    if (selected.length === 0) {
      setProofError("Proof of bill is required");
      return;
    }
    const allowance = proofSelectionError(selected.map((p) => ({ name: p.name, size: p.size, type: p.type })));
    if (allowance) {
      setProofError(allowance);
      return;
    }

    setBusy(true);
    const userId = session.user.id;
    try {
      // Every proof must be uploaded before the bill is saved.
      for (const file of proofsRef.current) {
        if (file.status !== "uploaded" || !file.ref) {
          await uploadProof(file.key, userId);
        }
      }
      const afterUpload = proofsRef.current;
      const failed = afterUpload.find((p) => p.status !== "uploaded" || !p.ref);
      if (failed) {
        setProofError(
          failed.error
            ? `${failed.name}: ${failed.error}`
            : "A proof file did not finish uploading. Retry or remove it before submitting.",
        );
        return;
      }

      const refs = afterUpload.map((p) => p.ref).filter((r): r is ProofFileRef => Boolean(r));
      try {
        await createBill(
          {
            title: cleanTitle,
            story: cleanStory,
            category,
            billerName: cleanBiller,
            amount,
            dueDate: cleanDue,
            proofUrl: refs[0]?.path ?? refs[0]?.url ?? "",
            proofFiles: refs,
          },
          userId,
        );
      } catch {
        // The bill was not saved: remove the files we just uploaded.
        const paths = uploadedPaths(afterUpload);
        if (paths.length > 0) await removeProofObjects(paths).catch(() => {});
        commit(
          afterUpload.map((p) => ({
            ...p,
            status: "failed" as ProofStatus,
            ref: null,
            error: "Removed because the bill was not saved. Tap retry to upload it again.",
          })),
        );
        setError("Could not save your bill. Please try again.");
        return;
      }

      resetForm();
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
  const atLimit = proofs.length >= MAX_PROOF_FILES;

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
          label="Due date"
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

      <Card style={styles.formCard}>
        <Text style={[styles.label, { color: palette.text }]}>Proof of bill</Text>
        <Text style={[styles.hint, { color: palette.muted }]}>{PROOF_ALLOWANCE_HINT}</Text>

        <View style={styles.pickRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Take photo"
            disabled={busy}
            onPress={() => void pickCamera()}
            style={({ pressed }) => [
              styles.pickButton,
              { borderColor: palette.border, backgroundColor: palette.surface },
              pressed ? styles.chipPressed : null,
              busy ? styles.pickDisabled : null,
            ]}
          >
            <Ionicons name="camera-outline" size={18} color={palette.text} />
            <Text style={[styles.pickLabel, { color: palette.text }]}>Take photo</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add photo"
            disabled={busy}
            onPress={() => void pickPhotos()}
            style={({ pressed }) => [
              styles.pickButton,
              { borderColor: palette.primary, backgroundColor: palette.surface },
              pressed ? styles.chipPressed : null,
              busy ? styles.pickDisabled : null,
            ]}
          >
            <Ionicons name="image-outline" size={18} color={palette.primary} />
            <Text style={[styles.pickLabel, { color: palette.primary }]}>Add photo</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add document"
            disabled={busy}
            onPress={() => void pickDocuments()}
            style={({ pressed }) => [
              styles.pickButton,
              { borderColor: palette.border, backgroundColor: palette.surface },
              pressed ? styles.chipPressed : null,
              busy ? styles.pickDisabled : null,
            ]}
          >
            <Ionicons name="document-text-outline" size={18} color={palette.text} />
            <Text style={[styles.pickLabel, { color: palette.text }]}>Add PDF</Text>
          </Pressable>
        </View>

        {proofs.length > 0 ? (
          <Text
            accessibilityLabel={`${proofs.length} of ${MAX_PROOF_FILES} proof files attached`}
            style={[styles.hint, { color: palette.muted }]}
          >
            {proofs.length} of {MAX_PROOF_FILES} proof files attached. Only you and our review team can open them.
          </Text>
        ) : null}

        {proofs.some((file) => file.status === "failed") ? (
          <Text accessibilityRole="alert" style={[styles.hint, { color: palette.danger }]}>
            Some proof files did not upload. Tap Retry on each one, or remove it before submitting.
          </Text>
        ) : null}

        {atLimit ? (
          <Text style={[styles.hint, { color: palette.muted }]}>
            You've attached the maximum of {MAX_PROOF_FILES} proof files. Remove one to add another.
          </Text>
        ) : null}

        {proofs.length > 0 ? (
          <View style={styles.proofList}>
            {proofs.map((file) => {
              const ext = (file.name.split(".").pop() || (file.isImage ? "img" : "pdf")).toUpperCase().slice(0, 4);
              return (
                <View
                  key={file.key}
                  style={[styles.proofRow, { borderColor: palette.border, backgroundColor: palette.background }]}
                >
                  <Pressable
                    accessibilityRole={file.isImage ? "button" : undefined}
                    accessibilityLabel={file.isImage ? `Enlarge preview of ${file.name}` : undefined}
                    disabled={!file.isImage}
                    onPress={() => {
                      tapFeedback();
                      setEnlarged(file);
                    }}
                    style={[
                      styles.proofThumb,
                      { backgroundColor: palette.surface, borderColor: palette.border },
                    ]}
                  >
                    {file.isImage ? (
                      <Image
                        source={{ uri: file.uri }}
                        accessibilityLabel={`Preview of ${file.name}`}
                        style={styles.proofThumbImage}
                        resizeMode="cover"
                      />
                    ) : (
                      <Text style={[styles.proofThumbGlyph, { color: palette.primary }]}>{ext}</Text>
                    )}
                  </Pressable>

                  <View style={styles.proofBody}>
                    <Text style={[styles.proofName, { color: palette.text }]} numberOfLines={1}>
                      {file.name}
                    </Text>
                    <Text style={[styles.proofMeta, { color: palette.muted }]} numberOfLines={1}>
                      {formatFileSize(file.size)} · {file.isImage ? "Photo" : "PDF"}
                    </Text>

                    {file.status === "uploading" ? (
                      <View style={styles.uploadingRow}>
                        <ActivityIndicator color={palette.primary} />
                        <Text style={[styles.proofMeta, { color: palette.muted }]}>Uploading…</Text>
                      </View>
                    ) : null}

                    {file.status === "uploaded" ? (
                      <View style={styles.uploadingRow}>
                        <Ionicons name="checkmark-circle" size={16} color={palette.primary} />
                        <Text style={[styles.proofMeta, { color: palette.primary }]}>Uploaded</Text>
                      </View>
                    ) : null}

                    {file.status === "failed" && file.error ? (
                      <Text accessibilityRole="alert" style={[styles.proofMeta, { color: palette.danger }]}>
                        {file.error}
                      </Text>
                    ) : null}

                    {file.status === "failed" ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Retry uploading ${file.name}`}
                        disabled={busy}
                        onPress={() => {
                          tapFeedback();
                          void uploadProof(file.key, session.user.id);
                        }}
                        style={({ pressed }) => [
                          styles.retryButton,
                          { borderColor: palette.primary, backgroundColor: palette.surface },
                          pressed ? styles.chipPressed : null,
                        ]}
                      >
                        <Ionicons name="refresh-outline" size={14} color={palette.primary} />
                        <Text style={[styles.retryLabel, { color: palette.primary }]}>Retry</Text>
                      </Pressable>
                    ) : null}
                  </View>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${file.name}`}
                    disabled={busy}
                    onPress={() => {
                      tapFeedback();
                      void removeProof(file.key);
                    }}
                    style={({ pressed }) => [
                      styles.removeButton,
                      { borderColor: palette.border, backgroundColor: palette.surface },
                      pressed ? styles.chipPressed : null,
                    ]}
                  >
                    <Ionicons name="trash-outline" size={16} color={palette.danger} />
                  </Pressable>
                </View>
              );
            })}
          </View>
        ) : (
          <Text style={[styles.hint, { color: palette.muted }]}>
            Attach the invoice or receipt so our review team can verify this bill. Pick from your library, take a
            photo, or attach a PDF — up to {MAX_PROOF_FILES} files, 5 MB each. You can remove one before submitting.
          </Text>
        )}
      </Card>

      {proofError ? <Notice text={proofError} tone="error" /> : null}
      {error ? <Notice text={error} tone="error" /> : null}

      <Button label="Submit bill" onPress={() => void submit()} busy={busy} />
      <Button
        label="Cancel"
        variant="secondary"
        onPress={() => void cancel()}
        disabled={busy}
      />

      <Modal
        visible={enlarged !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setEnlarged(null)}
      >
        <View style={styles.previewBackdrop}>
          {enlarged ? (
            <>
              <Image
                source={{ uri: enlarged.uri }}
                accessibilityLabel={`Large preview of ${enlarged.name}`}
                style={styles.previewImage}
                resizeMode="contain"
              />
              <Text style={styles.previewName} numberOfLines={2}>
                {enlarged.name}
              </Text>
            </>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close preview"
            onPress={() => setEnlarged(null)}
            style={[styles.previewClose, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <Ionicons name="close" size={18} color={palette.text} />
            <Text style={[styles.pickLabel, { color: palette.text }]}>Close</Text>
          </Pressable>
        </View>
      </Modal>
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
  pickRow: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" },
  pickButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: spacing.md,
    minHeight: 44,
  },
  pickLabel: { fontSize: 14, fontWeight: "700" },
  pickDisabled: { opacity: 0.6 },
  proofList: { gap: spacing.sm },
  proofRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  proofThumb: {
    width: 56,
    height: 56,
    borderRadius: radius.sm,
    borderWidth: 1,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  proofThumbImage: { width: "100%", height: "100%" },
  proofThumbGlyph: { fontSize: 12, fontWeight: "800", letterSpacing: 0.5 },
  proofBody: { flex: 1, gap: 2 },
  proofName: { fontSize: 15, fontWeight: "700" },
  proofMeta: { fontSize: 12, lineHeight: 17 },
  uploadingRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  retryButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    alignSelf: "flex-start",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    marginTop: spacing.xs,
  },
  retryLabel: { fontSize: 13, fontWeight: "700" },
  removeButton: {
    width: 40,
    height: 40,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  previewBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.88)",
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.md,
  },
  previewImage: { width: "100%", height: "74%" },
  previewName: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "700",
    marginTop: spacing.sm,
    textAlign: "center",
  },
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
