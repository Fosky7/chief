/**
 * Public shared type module.
 *
 * The canonical domain types live in `src/types/index.ts`; this module
 * re-exports them so imports from `@/types` and `@/types/index` agree, and
 * adds the proof-evidence summary shared by the bill submission and detail
 * flows.
 */
export * from "./types/index";

import type { ProofFileRef } from "./types/index";

/** Compact summary of the proof files attached to a bill. */
export interface ProofEvidenceSummary {
  count: number;
  names: string[];
  hasProof: boolean;
}

/** Derives a summary from stored proof-file references. */
export function summarizeProofEvidence(files: ProofFileRef[]): ProofEvidenceSummary {
  return {
    count: files.length,
    names: files.map((file) => file.name),
    hasProof: files.length > 0,
  };
}

/** How a stored proof file should be previewed on a bill-detail screen. */
export type ProofAttachmentKind = "image" | "document";

/** Readable label for a proof attachment (file name, or a sensible fallback). */
export function proofAttachmentLabel(file: Pick<ProofFileRef, "name" | "url">): string {
  const name = (file.name ?? "").trim();
  if (name) return name;
  const tail = (file.url ?? "").split("?")[0].split("#")[0].split("/").pop() ?? "";
  return tail.trim() || "Proof file";
}

/** A proof attachment that also carries a resolved preview link. */
export interface ProofPreview extends ProofAttachment {
  /** Thumbnail src (image) or link href (document); null when unavailable. */
  previewUrl: string | null;
  /** Reason a preview link could not be resolved, when applicable. */
  error: string | null;
}

/** A stored proof file together with the preview kind derived from its type. */
export interface ProofAttachment extends ProofFileRef {
  kind: ProofAttachmentKind;
}

/**
 * Decides whether a stored proof file is a photo or a document (PDF).
 * Falls back to the file extension when the stored MIME type is missing,
 * which is the case for older bills that only kept a URL.
 */
export function proofAttachmentKind(
  file: Pick<ProofFileRef, "type" | "url" | "name">,
): ProofAttachmentKind {
  const type = (file.type ?? "").trim().toLowerCase();
  if (type.startsWith("image/")) return "image";
  if (type === "application/pdf") return "document";
  const reference = `${file.url ?? ""} ${file.name ?? ""}`
    .toLowerCase()
    .split("?")[0]
    .split("#")[0];
  if (/\.(png|jpe?g|gif|webp|bmp|heic|heif|avif|svg)$/.test(reference)) return "image";
  return "document";
}

/** Wraps stored proof files with the preview kind used by detail screens. */
export function toProofAttachments(files: ProofFileRef[]): ProofAttachment[] {
  return files.map((file) => ({ ...file, kind: proofAttachmentKind(file) }));
}
