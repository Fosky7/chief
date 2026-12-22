/**
 * Web domain types for bills, donations, leaderboard rows and proof evidence.
 *
 * This mirrors `mobile/lib/types.ts` so the website and the phone app read the
 * same backend rows and format them the same way. The proof allowance rules
 * live in `src/types/index.ts` and are re-exported through `@/types` so there
 * is exactly one source of truth — nothing here duplicates them.
 */
export * from "@/types";

import {
  MAX_PROOF_FILES,
  normalizeProofFiles,
  type ProofFileRef,
} from "@/types";
import * as React from "react";

/** Storage bucket that holds private bill proof evidence. */
export const BILL_PROOFS_BUCKET = "bill-proofs";

/** Accepted proof MIME types (photo or PDF, matching `PROOF_ACCEPT`). */
export function isAcceptedProofType(type: string | null | undefined): boolean {
  const t = (type ?? "").trim().toLowerCase();
  if (!t) return false;
  return t.startsWith("image/") || t === "application/pdf";
}

/** True when the MIME type is a photo (image/*). */
export function isImageProofType(type: string | null | undefined): boolean {
  return (type ?? "").trim().toLowerCase().startsWith("image/");
}

/** True when a bill carries any proof evidence. */
export function hasProofFiles(files: ProofFileRef[] | null | undefined): boolean {
  return Array.isArray(files) && files.length > 0;
}

/** A bill row as the website uses it, normalized from the shared backend. */
export interface Bill {
  id: string;
  title: string;
  story: string;
  category: string;
  billerName: string;
  /** Amount requested, in naira. */
  amount: number;
  /** Goal used for progress; same as amount when the row has no separate goal. */
  goalAmount: number;
  /** Amount already raised toward the goal, in naira. */
  raised: number;
  dueDate: string | null;
  /** Legacy single proof reference (may be a storage path or a URL). */
  proofUrl: string;
  /** All stored proof references, read from `proof_files` / `proof_path` / `proof_url`. */
  proofPath: string;
  proofFiles: ProofFileRef[];
  /** Real cover image for the bill banner, when the row has one. */
  imageUrl: string | null;
  city: string;
  requesterName: string | null;
  donorCount: number | null;
  status: string;
  ownerId: string | null;
  createdAt: string | null;
}

/** One row of the public leaderboard. `rank` is 1-based and contiguous. */
export interface LeaderboardEntry {
  rank: number;
  donorId: string;
  name: string;
  total: number;
  gifts: number;
}

/** A single donation recorded against a bill. */
export interface Donation {
  id: string;
  billId: string | null;
  amount: number;
  donorId: string | null;
  donorName: string | null;
  status: string | null;
  createdAt: string | null;
}

export type Row = Record<string, unknown>;

/** Trimmed text from an unknown cell, or null when unusable. */
export function asText(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

/** First non-empty text value among `keys`. */
export function firstText(row: unknown, keys: string[]): string | null {
  if (!row || typeof row !== "object") return null;
  const record = row as Row;
  for (const key of keys) {
    const value = asText(record[key]);
    if (value) return value;
  }
  return null;
}

/** First finite numeric value among `keys` (numeric cells or ₦ strings). */
export function firstNumber(row: unknown, keys: string[]): number | null {
  if (!row || typeof row !== "object") return null;
  const record = row as Row;
  for (const key of keys) {
    const raw = record[key];
    if (typeof raw === "number" && Number.isFinite(raw)) return raw;
    if (typeof raw === "string") {
      const parsed = Number(raw.replace(/[^0-9.-]/g, ""));
      if (raw.trim() !== "" && Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

/** Lowercase status text, defaulting to "pending" when the cell is empty. */
export function normalizeStatus(value: unknown): string {
  const text = asText(value);
  return (text ?? "pending").toLowerCase();
}

/** Statuses a bill may be public under. */
const PUBLIC_BILL_STATUSES = new Set(["approved", "funded", "paid"]);

export function isPublicBill(row: unknown): boolean {
  if (!row || typeof row !== "object") return false;
  return PUBLIC_BILL_STATUSES.has(normalizeStatus((row as Row).status));
}

/** Format naira without relying on locale data being present. */
export function formatNaira(value: number): string {
  const n = Number.isFinite(value) ? Math.max(0, value) : 0;
  const rounded = Math.round(n * 100) / 100;
  const fixed = rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(2);
  const [intPart, decPart] = fixed.split(".");
  const withCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return decPart ? `₦${withCommas}.${decPart}` : `₦${withCommas}`;
}

/** Parse a typed amount, e.g. "₦250,000" -> 250000. NaN when empty. */
export function parseNairaAmount(value: number | string): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
  const cleaned = value.replace(/[^0-9.]/g, "");
  if (!cleaned) return NaN;
  return Number(cleaned);
}

/** Progress toward the goal as a whole percentage clamped to 0–100. */
export function progressPercent(raised: number, goal: number): number {
  if (!Number.isFinite(goal) || goal <= 0) return 0;
  const pct = (Math.max(0, raised) / goal) * 100;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

/** Turn a raw backend row into a Bill, tolerating alternate column names. */
export function rowToBill(input: unknown): Bill {
  const row: Row = input && typeof input === "object" ? (input as Row) : {};
  const amount =
    firstNumber(row, ["goal_amount", "goal", "amount", "amount_needed", "amount_requested", "target_amount"]) ?? 0;
  const goalAmount = firstNumber(row, ["goal_amount", "goal", "target_amount", "amount_goal"]) ?? amount;
  const raised =
    firstNumber(row, ["raised_amount", "raised", "amount_raised", "funded_amount", "collected", "total_donated"]) ?? 0;
  const story = firstText(row, ["story", "description", "summary", "details"]) ?? "";
  const title = firstText(row, ["title", "name"]) ?? "Untitled bill";
  const status = normalizeStatus(row.status);
  const proofUrl = firstText(row, ["proof_url", "proof_path", "proof_image_url"]) ?? "";
  const proofPath = firstText(row, ["proof_path", "proof_url", "proof_image_url"]) ?? proofUrl;
  const proofFiles = normalizeProofFiles(
    row.proof_files ?? firstText(row, ["proof_files", "proof_path", "proof_url", "proof_image_url"]) ?? null,
  ).slice(0, MAX_PROOF_FILES);
  const donorCountRaw = firstNumber(row, ["donor_count", "donors_count", "donations_count"]);
  return {
    id: asText(row.id) ?? "",
    title,
    story,
    category: firstText(row, ["category"]) ?? "Other",
    billerName: firstText(row, ["biller_name", "biller", "payee", "biller_account"]) ?? "",
    amount,
    goalAmount: goalAmount > 0 ? goalAmount : amount,
    raised,
    dueDate: firstText(row, ["due_date", "dueDate"]),
    proofUrl,
    proofPath,
    proofFiles,
    imageUrl: firstText(row, ["image_url", "image", "photo_url", "cover_url"]),
    city: firstText(row, ["city", "location", "state"]) ?? "",
    requesterName: firstText(row, ["requester_name", "submitted_by_name", "requesterName"]),
    donorCount: donorCountRaw !== null && donorCountRaw >= 0 ? Math.round(donorCountRaw) : null,
    status,
    ownerId: firstText(row, ["user_id", "owner_id", "requester_id", "created_by"]),
    createdAt: firstText(row, ["created_at", "submitted_at"]),
  };
}

export { normalizeProofFiles };

// Kept: still used by other files.
export function BILL_CATEGORIES(props: React.ComponentProps<"div">) {
  return <div data-kross-stub="BILL_CATEGORIES" style={{ display: "none" }} {...props} />;
}
