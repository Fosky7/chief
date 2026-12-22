/**
 * Shared website backend service — bills, gifts and private proof evidence.
 *
 * Mirrors the phone app's `mobile/lib/backend.ts` so both apps read and write
 * the same tables, the same `bill-proofs` bucket and the same ownership paths.
 * Everything talks to the managed backend through the one shared client in
 * `@/integrations/supabase/client`; no address or key is written here.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import {
  BILL_PROOFS_BUCKET,
  firstNumber,
  firstText,
  isPublicBill,
  MAX_PROOF_BYTES,
  normalizeProofFiles,
  normalizeStatus,
  rowToBill,
  type Bill,
  type LeaderboardEntry,
  type ProofFileRef,
  type Row,
} from "@/lib/types";

/** False when no backend is configured: callers show an honest empty state. */
export const hasBackend = isSupabaseConfigured;

/** The shared backend connection, or null when none is configured. */
export const backend: SupabaseClient | null = hasBackend ? supabase : null;

/** The shared backend connection; throws a readable error when there is none. */
export function requireBackend(): SupabaseClient {
  if (!backend) throw new Error("This app has no backend configured yet.");
  return backend;
}

/* ---------------------------------------------------------------------------
 * Bills
 * ------------------------------------------------------------------------- */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

/** Only settled money counts toward a bill's progress. */
const PAID_STATUSES = new Set(["paid", "succeeded", "successful", "completed", "confirmed", "settled"]);

function isCountableGift(row: Row): boolean {
  const status = firstText(row, ["status", "payment_status", "state"]);
  if (!status) return true;
  return PAID_STATUSES.has(status.toLowerCase());
}

/** Public bills (approved, funded or paid), newest first. */
export async function fetchBills(limit = 100): Promise<Bill[]> {
  if (!backend) return [];
  const { data, error } = await db.from("bills").select("*").limit(limit);
  if (error) throw new Error("Could not load bills right now.");
  const rows = Array.isArray(data) ? (data as Row[]) : [];
  return rows
    .filter(isPublicBill)
    .map(rowToBill)
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

/** One bill by id, or null when it is missing or not visible. */
export async function fetchBillById(id: string): Promise<Bill | null> {
  if (!backend || !id) return null;
  const { data, error } = await db.from("bills").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error("Could not load this bill right now.");
  if (!data) return null;
  return rowToBill(data as Row);
}

/** Bills owned by the signed-in user, newest first (includes pending/rejected). */
export async function fetchMyBills(userId: string): Promise<Bill[]> {
  if (!backend || !userId) return [];
  const { data, error } = await db.from("bills").select("*").limit(200);
  if (error) throw new Error("Could not load your bills right now.");
  const rows = Array.isArray(data) ? (data as Row[]) : [];
  return rows
    .map(rowToBill)
    .filter((bill) => bill.ownerId === userId)
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

export interface NewBillInput {
  title: string;
  story: string;
  category: string;
  billerName: string;
  amount: number;
  dueDate: string | null;
  proofUrl?: string | null;
  proofFiles?: ProofFileRef[];
}

/**
 * Submit a new bill through the same insert the website performs. Proof files
 * must already be uploaded (see `uploadProofBytes`); the insert retries while
 * the table rejects unknown optional columns, exactly like the form path.
 */
export async function createBill(input: NewBillInput, userId: string): Promise<void> {
  const client = requireBackend();
  if (!userId) throw new Error("Please sign in to submit a bill.");
  const title = input.title.trim();
  const story = input.story.trim();
  const billerName = input.billerName.trim();
  const amount = input.amount;

  const row: Record<string, unknown> = {
    title,
    story,
    description: story,
    category: input.category,
    biller_name: billerName,
    biller: billerName,
    amount,
    goal: amount,
    goal_amount: amount,
    due_date: input.dueDate,
    proof_url: input.proofUrl ?? "",
    status: "pending",
    user_id: userId,
    requester_id: userId,
  };

  if (input.proofFiles && input.proofFiles.length > 0) {
    row.proof_files = input.proofFiles;
    row.proof_path = input.proofFiles[0].url;
  }

  let lastMessage = "Unknown error";
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const { error } = await client.from("bills").insert(row);
    if (!error) return;
    lastMessage = error.message ?? lastMessage;
    const missing = /could not find the '([^']+)' column/i.exec(lastMessage);
    if (missing) {
      const col = missing[1];
      if (col in row && col !== "title") {
        delete row[col];
        continue;
      }
      break;
    }
    break;
  }
  throw new Error("Could not save your bill. Please try again.");
}

/** Total settled donations for one bill, read from the readable gift table. */
export async function fetchBillRaised(billId: string): Promise<number> {
  if (!backend || !billId) return 0;
  for (const table of ["donations", "contributions", "payments"]) {
    const { data, error } = await db.from(table).select("*").limit(2000);
    if (error || !Array.isArray(data)) continue;
    let total = 0;
    for (const raw of data as Row[]) {
      const rowBillId = firstText(raw, ["bill_id", "billId"]);
      if (rowBillId !== billId) continue;
      if (!isCountableGift(raw)) continue;
      const amount = firstNumber(raw, ["amount", "total_amount", "amount_paid", "value"]) ?? 0;
      if (amount > 0) total += amount;
    }
    return total;
  }
  return 0;
}

const AMOUNT_KEYS = ["amount", "total_amount", "amount_paid", "value"];
const DONOR_KEYS = ["user_id", "donor_id", "contributor_id", "supporter_id", "profile_id", "backer_id"];
const NAME_KEYS = ["donor_name", "contributor_name", "supporter_name", "display_name", "name", "full_name"];

/** Read every gift row we can see, using the first readable gift table. */
async function loadGiftRows(): Promise<Row[]> {
  if (!backend) return [];
  let fallback: Row[] = [];
  for (const table of ["contributions", "donations", "payments"]) {
    const { data, error } = await db.from(table).select("*").limit(5000);
    if (error || !Array.isArray(data)) continue;
    if (data.length > 0) return data as Row[];
    fallback = data as Row[];
  }
  return fallback;
}

/** Resolve display names for donors whose gift rows only carry a user id. */
async function loadProfileNames(ids: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (!backend || ids.length === 0) return names;
  try {
    const { data, error } = await db.from("profiles").select("*").in("id", ids);
    if (error || !Array.isArray(data)) return names;
    for (const row of data as Row[]) {
      const id = firstText(row, ["id"]);
      const name = firstText(row, ["display_name", "full_name", "name", "username"]);
      if (id && name) names.set(id, name);
    }
  } catch {
    // Names are a nice-to-have: a missing profile never blocks the ranking.
  }
  return names;
}

/** Top givers by total settled amount, highest first. */
export async function fetchTopGivers(limit = 100): Promise<LeaderboardEntry[]> {
  if (!backend || limit <= 0) return [];
  const rows = await loadGiftRows();
  if (rows.length === 0) return [];

  const totals = new Map<string, { name: string | null; total: number; gifts: number }>();
  rows.forEach((row, index) => {
    if (!isCountableGift(row)) return;
    const amount = firstNumber(row, AMOUNT_KEYS) ?? 0;
    if (!(amount > 0)) return;
    const donorId = firstText(row, DONOR_KEYS);
    const key = donorId ?? `anonymous:${firstText(row, ["id"]) ?? index}`;
    const name = firstText(row, NAME_KEYS);
    const current = totals.get(key);
    if (current) {
      current.total += amount;
      current.gifts += 1;
      if (!current.name && name) current.name = name;
    } else {
      totals.set(key, { name, total: amount, gifts: 1 });
    }
  });

  const idsNeedingNames = [...totals.entries()]
    .filter(([key, value]) => !value.name && !key.startsWith("anonymous:"))
    .map(([key]) => key);
  const profileNames = await loadProfileNames(idsNeedingNames);

  return [...totals.entries()]
    .map(([donorId, value]) => ({
      donorId,
      name: value.name ?? profileNames.get(donorId) ?? "Anonymous giver",
      total: value.total,
      gifts: value.gifts,
    }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

/* ---------------------------------------------------------------------------
 * Private proof evidence — the `bill-proofs` bucket.
 * Proofs stay private: they are read through short-lived signed links minted
 * for the signed-in viewer, never through a public bucket URL.
 * ------------------------------------------------------------------------- */

const SIGNED_PROOF_TTL_SECONDS = 10 * 60;
const PROOF_OWNER_FALLBACK = "anonymous";

/** Extract the object path inside `bill-proofs` from a stored reference. */
export function proofStoragePath(reference: string | null | undefined): string | null {
  const raw = (reference ?? "").trim();
  if (!raw || raw.startsWith("data:")) return null;
  if (/^https?:\/\//i.test(raw)) {
    const marker = `/${BILL_PROOFS_BUCKET}/`;
    const idx = raw.indexOf(marker);
    if (idx === -1) return null;
    const path = raw.slice(idx + marker.length).split("?")[0];
    try {
      return decodeURIComponent(path) || null;
    } catch {
      return path || null;
    }
  }
  return raw.replace(/^\/+/, "") || null;
}

export interface SignedProofUrl {
  url: string | null;
  error: string | null;
  permissionDenied?: boolean;
}

function isProofPermissionError(message: string): boolean {
  return /not\s+authori[sz]ed|permission|denied|forbidden|not\s+allowed|row-level|policy|\b401\b|\b403\b/i.test(
    message,
  );
}

/** Mint a short-lived signed URL for one private proof reference. */
export async function signProofUrl(reference: string | null | undefined): Promise<SignedProofUrl> {
  if (!backend) return { url: null, error: "This app has no backend configured yet.", permissionDenied: false };
  const path = proofStoragePath(reference);
  if (!path) return { url: null, error: "This proof has no stored file.", permissionDenied: false };
  try {
    const { data, error } = await backend.storage
      .from(BILL_PROOFS_BUCKET)
      .createSignedUrl(path, SIGNED_PROOF_TTL_SECONDS);
    if (error) {
      const message = error.message || "Could not create a signed link.";
      return { url: null, error: message, permissionDenied: isProofPermissionError(message) };
    }
    if (!data?.signedUrl) return { url: null, error: "Signed link unavailable.", permissionDenied: false };
    return { url: data.signedUrl, error: null, permissionDenied: false };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Could not create a signed link.";
    return { url: null, error: message, permissionDenied: isProofPermissionError(message) };
  }
}

/** A proof file waiting to be uploaded (a browser File satisfies this). */
export interface ProofUploadCandidate {
  name: string;
  size: number;
  type: string;
  bytes: Blob | ArrayBuffer | Uint8Array;
}

/**
 * Upload one proof file into the private `bill-proofs` bucket under the
 * submitter's own ownership path, matching the phone app's upload path. The
 * returned reference is the bucket object path (never a public URL).
 */
export async function uploadProofBytes(
  file: ProofUploadCandidate,
  userId: string | null,
): Promise<ProofFileRef> {
  const client = requireBackend();
  if (file.size > MAX_PROOF_BYTES) {
    throw new Error(`${file.name} is larger than 5 MB — each file must be 5 MB or smaller.`);
  }

  const owner = userId || PROOF_OWNER_FALLBACK;
  const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "") || "bin";
  const path = `${owner}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;

  const { error } = await client.storage
    .from(BILL_PROOFS_BUCKET)
    .upload(path, file.bytes as never, { contentType: file.type || undefined, upsert: false });
  if (error) throw new Error(`Proof upload failed: ${error.message}`);

  return { url: path, name: file.name, size: file.size, type: file.type || "" };
}

/** Delete proof objects we uploaded (failed save, cancelled submit). */
export async function removeProofObjects(paths: string[]): Promise<void> {
  if (!backend) return;
  const unique = Array.from(new Set(paths.map(proofStoragePath).filter((p): p is string => Boolean(p))));
  if (unique.length === 0) return;
  const { error } = await backend.storage.from(BILL_PROOFS_BUCKET).remove(unique);
  if (error) throw new Error(error.message || "Could not remove the uploaded proof.");
}

/** Mint signed preview links for the evidence already attached to a loaded bill. */
export async function loadBillProofEvidence(bill: Bill | null): Promise<ProofFileRef[]> {
  if (!bill) return [];
  return bill.proofFiles.length > 0 ? bill.proofFiles : normalizeProofFiles(bill.proofUrl || bill.proofPath);
}

/** One proof attachment together with a link that is safe to render. */
export interface SignedProofPreview extends ProofFileRef {
  /** Short-lived signed link (private evidence) or the original public URL. */
  previewUrl: string | null;
  /** Why this attachment could not be previewed, when applicable. */
  error: string | null;
}

const DIRECT_PROOF_URL = /^(https?:\/\/|data:|blob:)/i;

/**
 * Resolves renderable preview links for a loaded bill's proof evidence.
 *
 * Private `bill-proofs` objects are signed for the signed-in viewer only;
 * already-public image URLs are used as-is. Never throws — a single
 * unresolvable attachment carries its own `error` so the remaining evidence
 * still previews on the bill-detail screen.
 */
export async function resolveBillProofPreviews(bill: Bill | null): Promise<SignedProofPreview[]> {
  const files = await loadBillProofEvidence(bill);
  return Promise.all(
    files.map(async (file) => {
      const reference = (file.url ?? "").trim();
      if (DIRECT_PROOF_URL.test(reference) && !reference.includes(`/${BILL_PROOFS_BUCKET}/`)) {
        return { ...file, previewUrl: reference, error: null };
      }
      try {
        const signed = await signProofUrl(reference);
        return {
          ...file,
          previewUrl: signed.url,
          error: signed.url ? null : (signed.error ?? "Preview unavailable."),
        };
      } catch (e) {
        return {
          ...file,
          previewUrl: null,
          error: e instanceof Error ? e.message : "Preview unavailable.",
        };
      }
    }),
  );
}

/** Lowercase status for display badges. */
export { normalizeStatus };
